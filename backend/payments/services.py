
"""
Services de paiement.

Le paiement n'est jamais encaissé par ÉchéancierPro : il constate un
règlement effectué auprès de l'établissement. Le comptable l'enregistre
puis le valide ; seul un paiement VALIDÉ compte dans les soldes.

Toutes les opérations financières sont atomiques et verrouillent les
lignes concernées pour empêcher les dépassements en cas d'accès
concurrent.
"""

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from audit.services import log_action
from finance.models import StudentFee
from notifications.services import notify, notify_parents_of

from .models import Payment, PaymentAllocation, PaymentCorrection


class PaymentError(ValidationError):
    """Erreur métier renvoyée telle quelle par l'API."""


# ------------------------------------------------------------------
# Lectures
# ------------------------------------------------------------------

def paid_for_fee(student_fee):
    """Montant validé affecté à un frais."""
    return (
        PaymentAllocation.objects.filter(
            student_fee=student_fee,
            payment__status=Payment.Status.VALIDATED,
        ).aggregate(total=Sum('amount'))['total']
        or 0
    )


def paid_for_enrollment(enrollment):
    """Montant validé pour l'ensemble des frais d'une inscription."""
    return (
        PaymentAllocation.objects.filter(
            student_fee__enrollment=enrollment,
            payment__status=Payment.Status.VALIDATED,
        ).aggregate(total=Sum('amount'))['total']
        or 0
    )


def committed_for_fee(student_fee, exclude_payment=None):
    """
    Montant engagé sur un frais : encaissements ENREGISTRÉS + VALIDÉS.

    Les enregistrements consomment le solde restant afin qu'un même
    frais ne puisse pas être sur-engagé avant les validations.
    """
    qs = PaymentAllocation.objects.filter(
        student_fee=student_fee,
        payment__status__in=[
            Payment.Status.REGISTERED,
            Payment.Status.VALIDATED,
        ],
    )
    if exclude_payment is not None:
        qs = qs.exclude(payment=exclude_payment)

    return qs.aggregate(total=Sum('amount'))['total'] or 0


def remaining_for_fee(student_fee):
    if student_fee.status == StudentFee.Status.CANCELLED:
        return 0
    return max(0, student_fee.net_amount - paid_for_fee(student_fee))


def get_installment_paid_amount(installment):
    """Montant validé affecté à une tranche d'échéancier."""
    return (
        PaymentAllocation.objects.filter(
            schedule_installment=installment,
            payment__status=Payment.Status.VALIDATED,
        ).aggregate(total=Sum('amount'))['total']
        or 0
    )


def refresh_fee_status(student_fee):
    """Recalcule PENDING / PARTIAL / PAID d'un frais."""
    if student_fee.status == StudentFee.Status.CANCELLED:
        return student_fee.status

    paid = paid_for_fee(student_fee)

    if paid >= student_fee.net_amount:
        new_status = StudentFee.Status.PAID
    elif paid > 0:
        new_status = StudentFee.Status.PARTIAL
    else:
        new_status = StudentFee.Status.PENDING

    if new_status != student_fee.status:
        student_fee.status = new_status
        student_fee.save(update_fields=['status', 'updated_at'])

    return new_status


def enrollment_breakdown(enrollment):
    """Détail financier par frais, pour les espaces parent/étudiant."""
    fees = enrollment.fees.exclude(
        status=StudentFee.Status.CANCELLED,
    ).select_related('category')

    items = []
    total_due = total_paid = 0

    for fee in fees:
        paid = paid_for_fee(fee)
        due = fee.net_amount
        total_due += due
        total_paid += paid
        items.append({
            'id': str(fee.id),
            'reference': fee.reference,
            'label': fee.label,
            'category': fee.category.name,
            'is_tuition': fee.category.is_tuition,
            'initial_amount': fee.initial_amount,
            'discount_amount': fee.discount_amount,
            'net_amount': due,
            'paid_amount': paid,
            'remaining': max(0, due - paid),
            'status': fee.status,
            'payment_percent': (
                round(min(100.0, paid / due * 100), 1) if due else 0.0
            ),
        })

    remaining = max(0, total_due - total_paid)

    return {
        'enrollment_id': str(enrollment.id),
        'enrollment_reference': enrollment.reference,
        'academic_year': enrollment.academic_year.name,
        'total_due': total_due,
        'total_paid': total_paid,
        'remaining': remaining,
        'payment_percent': (
            round(min(100.0, total_paid / total_due * 100), 1)
            if total_due else 0.0
        ),
        'fees': items,
    }


# ------------------------------------------------------------------
# Écritures
# ------------------------------------------------------------------

def _validate_amount_against_remaining(fee, amount, exclude_payment=None):
    already = committed_for_fee(fee, exclude_payment=exclude_payment)
    remaining = max(0, fee.net_amount - already)

    if amount > remaining:
        raise PaymentError(
            f"Le montant ({amount} FCFA) dépasse le solde restant "
            f"du frais ({remaining} FCFA)."
        )


def _check_duplicate_receipt(enrollment, receipt_reference, fee,
                             exclude_payment=None):
    qs = Payment.objects.filter(
        enrollment=enrollment,
        official_receipt_reference__iexact=receipt_reference.strip(),
    ).exclude(status=Payment.Status.CANCELLED)

    if exclude_payment is not None:
        qs = qs.exclude(pk=exclude_payment.pk)

    if qs.exists():
        raise PaymentError(
            "Ce reçu officiel est déjà enregistré pour cette inscription."
        )

    qs_fee = Payment.objects.filter(
        student_fee=fee,
        official_receipt_reference__iexact=receipt_reference.strip(),
    ).exclude(status=Payment.Status.CANCELLED)

    if exclude_payment is not None:
        qs_fee = qs_fee.exclude(pk=exclude_payment.pk)

    if qs_fee.exists():
        raise PaymentError(
            "Ce reçu officiel est déjà affecté à un autre paiement."
        )


@transaction.atomic
def register_payment(*, enrollment, student_fee, amount, payment_date,
                     method, official_receipt_reference,
                     schedule_installment=None, notes='', source=None,
                     created_by, request=None):
    """
    Enregistre un règlement constaté (statut REGISTERED).

    Contrôles : appartenance du frais, doublon de reçu, montant
    n'excédant pas le solde restant.
    """
    from .serializers import validate_installment_link

    # Verrouille la ligne de frais pour éviter les dépassements
    # simultanés.
    locked_fee = (
        StudentFee.objects.select_for_update()
        .select_related('category', 'enrollment')
        .get(pk=student_fee.pk)
    )

    if locked_fee.enrollment_id != enrollment.id:
        raise PaymentError(
            "Le frais n'appartient pas à cette inscription."
        )

    if locked_fee.status == StudentFee.Status.CANCELLED:
        raise PaymentError("Ce frais est annulé et ne peut plus être réglé.")

    if not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
        raise PaymentError("Le montant doit être un entier strictement positif.")

    receipt = (official_receipt_reference or '').strip()
    if len(receipt) < 3:
        raise PaymentError(
            "La référence du reçu officiel est obligatoire "
            "(3 caractères minimum)."
        )

    if payment_date and payment_date > timezone.localdate():
        raise PaymentError(
            "La date de paiement ne peut pas être dans le futur."
        )

    _check_duplicate_receipt(enrollment, receipt, locked_fee)
    _validate_amount_against_remaining(locked_fee, amount)

    if schedule_installment is not None:
        validate_installment_link(schedule_installment, enrollment)

    payment = Payment.objects.create(
        enrollment=enrollment,
        student_fee=locked_fee,
        schedule_installment=schedule_installment,
        amount=amount,
        method=method,
        payment_date=payment_date,
        official_receipt_reference=receipt,
        status=Payment.Status.REGISTERED,
        source=source or Payment.Source.MANUAL,
        created_by=created_by,
        notes=notes or '',
    )

    PaymentAllocation.objects.create(
        payment=payment,
        student_fee=locked_fee,
        schedule_installment=schedule_installment,
        amount=amount,
    )

    log_action(
        request=request,
        user=created_by,
        action='CREATE',
        entity='Payment',
        entity_id=payment.id,
        summary=(
            f"Enregistrement du paiement {payment.reference} "
            f"({amount} FCFA, reçu {receipt})"
        ),
    )

    return payment


@transaction.atomic
def validate_payment(payment, *, user, request=None):
    """
    Valide un enregistrement : le montant devient effectif dans les
    soldes. Seuls les paiements REGISTERED peuvent être validés.
    """
    locked = Payment.objects.select_for_update().select_related(
        'student_fee', 'enrollment',
    ).get(pk=payment.pk)

    if locked.status == Payment.Status.VALIDATED:
        raise PaymentError("Ce paiement est déjà validé.")

    if locked.status == Payment.Status.CANCELLED:
        raise PaymentError("Un paiement annulé ne peut pas être validé.")

    locked_fee = (
        StudentFee.objects.select_for_update()
        .get(pk=locked.student_fee_id)
    )

    # Le propre enregistrement consomme déjà le solde : on l'exclut
    # pour ne comparer qu'aux autres engagements.
    _validate_amount_against_remaining(
        locked_fee,
        locked.amount,
        exclude_payment=locked,
    )

    locked.status = Payment.Status.VALIDATED
    locked.validated_by = user
    locked.validated_at = timezone.now()
    locked.save(update_fields=['status', 'validated_by', 'validated_at', 'updated_at'])

    refresh_fee_status(locked_fee)

    # Notifications : étudiant + parents ayant accès aux finances.
    enrollment = locked.enrollment
    student = enrollment.student

    message = (
        f"Un paiement de {locked.amount} FCFA a été validé "
        f"pour la référence {locked.official_receipt_reference} "
        f"({locked_fee.label})."
    )

    recipients = []
    if student.user_id:
        recipients.append(student.user)

    notify(
        recipients,
        'PAYMENT_VALIDATED',
        "Paiement validé",
        message,
        link='/payments',
        entity='Payment',
        entity_id=locked.id,
    )

    notify_parents_of(
        student,
        'PAYMENT_VALIDATED',
        "Paiement validé",
        message,
        link='/payments',
        entity='Payment',
        entity_id=locked.id,
    )

    log_action(
        request=request,
        user=user,
        action='VALIDATE',
        entity='Payment',
        entity_id=locked.id,
        summary=(
            f"Validation du paiement {locked.reference} "
            f"({locked.amount} FCFA)"
        ),
    )

    # Alerte de solde si tout est soldé.
    from finance.services import enrollment_financial_summary

    summary = enrollment_financial_summary(enrollment)
    if summary['total_due'] and summary['remaining'] == 0:
        notify(
            recipients,
            'BALANCE_ALERT',
            "Solde soldé",
            "L'ensemble des frais de cette inscription est soldé.",
            link='/payments',
            entity='Enrollment',
            entity_id=enrollment.id,
        )
        notify_parents_of(
            student,
            'BALANCE_ALERT',
            "Solde soldé",
            "L'ensemble des frais de cette inscription est soldé.",
            link='/payments',
            entity='Enrollment',
            entity_id=enrollment.id,
        )

    return locked


@transaction.atomic
def cancel_payment(payment, *, user, reason, request=None):
    """Annule un enregistrement (motif obligatoire, historique conservé)."""
    locked = Payment.objects.select_for_update().select_related(
        'student_fee',
    ).get(pk=payment.pk)

    if locked.status == Payment.Status.CANCELLED:
        raise PaymentError("Ce paiement est déjà annulé.")

    if not (reason or '').strip():
        raise PaymentError("Le motif d'annulation est obligatoire.")

    previous_status = locked.status
    locked.status = Payment.Status.CANCELLED
    locked.cancelled_by = user
    locked.cancelled_at = timezone.now()
    locked.cancellation_reason = reason.strip()
    locked.save(update_fields=[
        'status', 'cancelled_by', 'cancelled_at',
        'cancellation_reason', 'updated_at',
    ])

    refresh_fee_status(locked.student_fee)

    log_action(
        request=request,
        user=user,
        action='CANCEL',
        entity='Payment',
        entity_id=locked.id,
        summary=(
            f"Annulation du paiement {locked.reference} "
            f"(statut précédent : {previous_status})"
        ),
        changes={
            'status': {'before': previous_status, 'after': 'CANCELLED'},
            'amount': locked.amount,
            'reason': reason.strip(),
        },
    )

    notify(
        [user],
        'PAYMENT_CANCELLED',
        "Paiement annulé",
        (
            f"Le paiement {locked.reference} a été annulé. "
            f"Motif : {reason.strip()}"
        ),
        link='/payments',
        entity='Payment',
        entity_id=locked.id,
    )

    return locked


EDITABLE_FIELDS = {
    'amount': 'montant',
    'payment_date': 'date de paiement',
    'method': 'mode de règlement',
    'official_receipt_reference': 'référence du reçu officiel',
    'schedule_installment': 'tranche',
    'notes': 'notes',
}


@transaction.atomic
def correct_payment(payment, *, changes, reason, user, request=None):
    """
    Corrige un paiement ENREGISTRÉ (pas encore validé).

    Chaque changement est journalisé dans `PaymentCorrection` et le
    montant reste contrôlé contre le solde restant.
    """
    locked = Payment.objects.select_for_update().select_related(
        'student_fee',
    ).get(pk=payment.pk)

    if locked.status == Payment.Status.VALIDATED:
        raise PaymentError(
            "Un paiement validé ne peut pas être corrigé : "
            "annulez-le puis enregistrez un nouveau paiement."
        )

    if locked.status == Payment.Status.CANCELLED:
        raise PaymentError("Un paiement annulé ne peut pas être corrigé.")

    if not (reason or '').strip():
        raise PaymentError("Le motif de correction est obligatoire.")

    applied = {}

    for field, value in changes.items():
        if field not in EDITABLE_FIELDS:
            raise PaymentError(f"Le champ '{field}' n'est pas modifiable.")

        before = getattr(locked, field)
        if field == 'schedule_installment':
            if value is not None:
                validate_installment_link(value, locked.enrollment)
            setattr(locked, 'schedule_installment', value)
        elif field == 'amount':
            if not isinstance(value, int) or value <= 0:
                raise PaymentError("Montant invalide.")
            _validate_amount_against_remaining(
                locked.student_fee,
                value,
                exclude_payment=locked,
            )
            setattr(locked, 'amount', value)
        elif field == 'official_receipt_reference':
            value = (value or '').strip()
            if len(value) < 3:
                raise PaymentError("Référence de reçu trop courte.")
            _check_duplicate_receipt(
                locked.enrollment,
                value,
                locked.student_fee,
                exclude_payment=locked,
            )
            setattr(locked, 'official_receipt_reference', value)
        elif field == 'payment_date':
            if value and value > timezone.localdate():
                raise PaymentError(
                    "La date de paiement ne peut pas être dans le futur."
                )
            setattr(locked, 'payment_date', value)
        else:
            setattr(locked, field, value)

        applied[field] = {
            'label': EDITABLE_FIELDS[field],
            'before': str(before),
            'after': str(getattr(locked, field)),
        }

    if not applied:
        raise PaymentError("Aucune modification détectée.")

    locked.save()
    PaymentCorrection.objects.create(
        payment=locked,
        changes=applied,
        reason=reason.strip(),
        corrected_by=user,
    )

    # L'allocation suit le montant et la tranche.
    allocation = locked.allocations.first()
    if allocation:
        allocation.amount = locked.amount
        allocation.schedule_installment = locked.schedule_installment
        allocation.save(update_fields=['amount', 'schedule_installment'])

    log_action(
        request=request,
        user=user,
        action='UPDATE',
        entity='Payment',
        entity_id=locked.id,
        summary=f"Correction du paiement {locked.reference}",
        changes=applied,
    )

    return locked
