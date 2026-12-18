
"""
Services financiers : génération des frais, bourses et statuts.

Toutes les règles de calcul vivent côté serveur : le frontend n'est
qu'un affichage.
"""

import uuid

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from .models import FeeStructure, StudentFee, StudentScholarship


def _unique_fee_reference():
    year = timezone.now().year
    candidate = f"FRA-{year}-{uuid.uuid4().hex[:10].upper()}"
    while StudentFee.objects.filter(reference=candidate).exists():
        candidate = f"FRA-{year}-{uuid.uuid4().hex[:10].upper()}"
    return candidate


@transaction.atomic
def generate_fees_for_enrollment(enrollment):
    """
    Crée les lignes de frais d'une inscription à partir des barèmes
    actifs de son année académique et de sa filière/niveau.

    Idempotent : une ligne existante liée au même barème n'est pas
    recréée. Retourne la liste des frais créés.
    """
    structures = FeeStructure.objects.filter(
        academic_year=enrollment.academic_year,
        program_level=enrollment.program_level,
        is_active=True,
        category__is_active=True,
    ).select_related('category')

    existing = set(
        enrollment.fees.exclude(status=StudentFee.Status.CANCELLED)
        .values_list('fee_structure_id', flat=True)
    )

    created = []
    for structure in structures:
        if structure.id in existing:
            continue

        fee = StudentFee.objects.create(
            reference=_unique_fee_reference(),
            enrollment=enrollment,
            category=structure.category,
            fee_structure=structure,
            source=StudentFee.Source.FEE_STRUCTURE,
            label=(
                f"{structure.category.name} - "
                f"{enrollment.academic_year.name}"
            ),
            initial_amount=structure.amount,
            discount_amount=0,
            net_amount=structure.amount,
        )
        created.append(fee)

    # Une bourse déjà approuvée s'applique immédiatement.
    scholarship = enrollment.scholarships.filter(
        status=StudentScholarship.Status.APPROVED,
    ).select_related('scholarship').first()
    if scholarship:
        apply_scholarship(scholarship, enforce_payment_limit=False)

    return created


def get_tuition_fees(enrollment):
    """Frais de scolarité non annulés d'une inscription."""
    return enrollment.fees.filter(
        category__is_tuition=True,
    ).exclude(status=StudentFee.Status.CANCELLED)


def _paid_for_fee(fee):
    from payments.services import paid_for_fee

    return paid_for_fee(fee)


@transaction.atomic
def apply_scholarship(student_scholarship, enforce_payment_limit=True):
    """
    Applique la réduction (50 % ou 70 %) sur les frais de scolarité
    d'une inscription. Une seule bourse peut être active.
    """
    if student_scholarship.status != StudentScholarship.Status.APPROVED:
        raise ValidationError("Seule une bourse approuvée peut être appliquée.")

    enrollment = student_scholarship.enrollment
    percentage = student_scholarship.scholarship.percentage

    if percentage not in (50, 70):
        raise ValidationError("Seules les bourses de 50 % et 70 % existent.")

    fees = list(get_tuition_fees(enrollment))

    if not fees:
        raise ValidationError(
            "Aucun frais de scolarité actif pour cette inscription."
        )

    for fee in fees:
        discount = (fee.initial_amount * percentage) // 100
        net = fee.initial_amount - discount

        if net <= 0:
            raise ValidationError("La bourse annulerait entièrement le frais.")

        if enforce_payment_limit:
            from payments.services import paid_for_fee

            if paid_for_fee(fee) > net:
                raise ValidationError(
                    f"Impossible d'appliquer la bourse : les paiements "
                    f"déjà validés ({paid_for_fee(fee)} FCFA) dépasseraient "
                    f"le montant net ({net} FCFA)."
                )

        fee.discount_amount = discount
        fee.net_amount = net
        fee.save(update_fields=['discount_amount', 'net_amount', 'updated_at'])

        from payments.services import refresh_fee_status

        refresh_fee_status(fee)


@transaction.atomic
def remove_scholarship(enrollment):
    """Remet les frais de scolarité à leur montant initial."""
    from payments.services import paid_for_fee, refresh_fee_status

    for fee in get_tuition_fees(enrollment):
        if fee.discount_amount == 0:
            continue

        paid = paid_for_fee(fee)
        if paid > fee.initial_amount:
            raise ValidationError(
                "Impossible de retirer la bourse : les paiements validés "
                "dépasseraient le montant initial."
            )

        fee.discount_amount = 0
        fee.net_amount = fee.initial_amount
        fee.save(
            update_fields=['discount_amount', 'net_amount', 'updated_at'],
        )
        refresh_fee_status(fee)


@transaction.atomic
def cancel_student_fee(fee, reason=''):
    """Annule un frais uniquement s'il n'a reçu aucun paiement validé."""
    from payments.services import paid_for_fee

    if fee.status == StudentFee.Status.CANCELLED:
        return fee

    if paid_for_fee(fee) > 0:
        raise ValidationError(
            "Ce frais a déjà reçu des paiements validés : "
            "annulez d'abord ces paiements."
        )

    fee.status = StudentFee.Status.CANCELLED
    if reason:
        fee.notes = (fee.notes + f"\n[Annulation] {reason}").strip()
    fee.save(update_fields=['status', 'notes', 'updated_at'])
    return fee


def enrollment_financial_summary(enrollment):
    """
    Synthèse financière d'une inscription (tous frais non annulés).

    Retourne : total_du, total_paye, solde, pourcentage.
    """
    from payments.services import paid_for_enrollment

    fees = enrollment.fees.exclude(status=StudentFee.Status.CANCELLED)

    total_due = sum(fee.net_amount for fee in fees)
    total_paid = paid_for_enrollment(enrollment)
    remaining = max(0, total_due - total_paid)
    percent = round((total_paid / total_due) * 100, 1) if total_due else 0.0

    return {
        'enrollment_id': str(enrollment.id),
        'total_due': total_due,
        'total_paid': min(total_paid, total_due) if total_due else total_paid,
        'remaining': remaining,
        'payment_percent': min(percent, 100.0) if total_due else 0.0,
        'fee_count': len(fees),
    }
