
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from django.utils import timezone


class Payment(models.Model):
    """
    Enregistrement d'un paiement DÉJÀ effectué auprès de
    l'établissement.

    ÉchéancierPro n'effectue aucun encaissement : le comptable
    enregistre un règlement constaté, puis le valide pour le suivi
    interne. Cette validation ne remplace jamais la validation
    officielle de l'établissement.
    """

    class Method(models.TextChoices):
        CASH = "CASH", "Espèces"
        BANK_TRANSFER = "BANK_TRANSFER", "Virement bancaire"
        MOBILE_MONEY = "MOBILE_MONEY", "Mobile Money"
        CHEQUE = "CHEQUE", "Chèque"
        OTHER = "OTHER", "Autre mode constaté"

    class Status(models.TextChoices):
        REGISTERED = "REGISTERED", "Enregistré"
        VALIDATED = "VALIDATED", "Validé"
        CANCELLED = "CANCELLED", "Annulé"

    class Source(models.TextChoices):
        MANUAL = "MANUAL", "Saisie comptable"
        IMPORT = "IMPORT", "Import de fichier"
        API = "API", "Synchronisation externe"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    reference = models.CharField(
        max_length=40,
        unique=True,
        editable=False,
    )

    enrollment = models.ForeignKey(
        "enrollments.Enrollment",
        on_delete=models.PROTECT,
        related_name="payments",
    )

    student_fee = models.ForeignKey(
        "finance.StudentFee",
        on_delete=models.PROTECT,
        related_name="payments",
    )

    # Lien optionnel avec la tranche (échéance) réglée.
    schedule_installment = models.ForeignKey(
        "schedules.ScheduleInstallment",
        on_delete=models.PROTECT,
        related_name="payments",
        null=True,
        blank=True,
    )

    # Montant exprimé en FCFA entiers.
    amount = models.PositiveBigIntegerField()

    method = models.CharField(max_length=20, choices=Method.choices)

    # Date effective du règlement auprès de l'établissement.
    payment_date = models.DateField()

    # Référence du reçu délivré par l'établissement (obligatoire).
    official_receipt_reference = models.CharField(max_length=40)

    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.REGISTERED,
        db_index=True,
    )

    source = models.CharField(
        max_length=10,
        choices=Source.choices,
        default=Source.MANUAL,
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_payments",
    )

    validated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="validated_payments",
        null=True,
        blank=True,
    )
    validated_at = models.DateTimeField(null=True, blank=True)

    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="cancelled_payments",
        null=True,
        blank=True,
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.TextField(blank=True)

    notes = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Paiement enregistré"
        verbose_name_plural = "Paiements enregistrés"
        ordering = ["-payment_date", "-created_at"]

        constraints = [
            models.CheckConstraint(
                condition=Q(amount__gt=0),
                name="payment_amount_positive",
            ),
            # Un même reçu officiel ne peut être enregistré qu'une fois
            # pour une inscription (les annulations libèrent la référence).
            models.UniqueConstraint(
                fields=["enrollment", "official_receipt_reference"],
                condition=~Q(status="CANCELLED"),
                name="unique_official_receipt_per_enrollment",
            ),
            models.UniqueConstraint(
                fields=["student_fee", "official_receipt_reference"],
                condition=~Q(status="CANCELLED"),
                name="unique_official_receipt_per_fee",
            ),
        ]

        indexes = [
            models.Index(
                fields=["student_fee", "status"],
                name="payment_fee_status_idx",
            ),
            models.Index(
                fields=["enrollment", "status"],
                name="payment_enroll_status_idx",
            ),
            models.Index(
                fields=["payment_date"],
                name="payment_date_idx",
            ),
            models.Index(
                fields=["official_receipt_reference"],
                name="payment_receipt_ref_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        if not self.reference:
            year = timezone.now().year
            self.reference = (
                f"PAY-{year}-{uuid.uuid4().hex[:12].upper()}"
            )

        super().save(*args, **kwargs)

    def clean(self):
        errors = {}

        if self.status == self.Status.VALIDATED:
            if not self.validated_at:
                errors["validated_at"] = (
                    "La date de validation est obligatoire."
                )
            if not self.validated_by_id:
                errors["validated_by"] = (
                    "Le valideur doit être renseigné."
                )

        if self.status == self.Status.CANCELLED:
            if not self.cancellation_reason.strip():
                errors["cancellation_reason"] = (
                    "Le motif d'annulation est obligatoire."
                )
            if not self.cancelled_at:
                errors["cancelled_at"] = (
                    "La date d'annulation est obligatoire."
                )

        if self.enrollment_id and self.student_fee_id:
            if self.student_fee.enrollment_id != self.enrollment_id:
                errors["student_fee"] = (
                    "Le frais doit appartenir à la même inscription "
                    "que le paiement."
                )

        if self.schedule_installment_id:
            installment_enrollment = (
                self.schedule_installment.payment_schedule.enrollment_id
            )
            if installment_enrollment != self.enrollment_id:
                errors["schedule_installment"] = (
                    "L'échéance doit appartenir à la même inscription "
                    "que le paiement."
                )

        if errors:
            raise ValidationError(errors)

    @property
    def is_effective(self):
        """Un paiement effectif est validé (jamais annulé)."""
        return self.status == self.Status.VALIDATED

    def __str__(self):
        return f"{self.reference} - {self.amount} FCFA"


class PaymentAllocation(models.Model):
    """
    Répartition du montant d'un paiement versé sur un frais étudiant,
    avec lien optionuel vers la tranche réglée.
    """

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    payment = models.ForeignKey(
        Payment,
        on_delete=models.PROTECT,
        related_name="allocations",
    )

    student_fee = models.ForeignKey(
        "finance.StudentFee",
        on_delete=models.PROTECT,
        related_name="payment_allocations",
    )

    schedule_installment = models.ForeignKey(
        "schedules.ScheduleInstallment",
        on_delete=models.PROTECT,
        related_name="payment_allocations",
        null=True,
        blank=True,
    )

    amount = models.PositiveBigIntegerField()

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Répartition de paiement"
        verbose_name_plural = "Répartitions de paiements"

        constraints = [
            models.CheckConstraint(
                condition=Q(amount__gt=0),
                name="allocation_amount_positive",
            ),
            models.UniqueConstraint(
                fields=["payment", "student_fee"],
                name="unique_payment_fee",
            ),
        ]

        indexes = [
            models.Index(
                fields=["payment"],
                name="allocation_payment_idx",
            ),
            models.Index(
                fields=["student_fee"],
                name="allocation_fee_idx",
            ),
        ]

    def clean(self):
        errors = {}

        if self.payment_id and self.student_fee_id:
            if self.student_fee.enrollment_id != self.payment.enrollment_id:
                errors["student_fee"] = (
                    "Les frais doivent appartenir à la même inscription "
                    "que le paiement."
                )

        if self.payment_id and self.schedule_installment_id:
            installment_enrollment_id = (
                self.schedule_installment
                .payment_schedule.enrollment_id
            )

            if installment_enrollment_id != self.payment.enrollment_id:
                errors["schedule_installment"] = (
                    "L'échéance doit appartenir à la même inscription "
                    "que le paiement."
                )

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.payment.reference} - {self.amount} FCFA"


class PaymentCorrection(models.Model):
    """
    Historique des corrections appliquées à un enregistrement
    de paiement avant sa validation.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    payment = models.ForeignKey(
        Payment,
        on_delete=models.PROTECT,
        related_name="corrections",
    )

    changes = models.JSONField(default=dict)
    reason = models.TextField()

    corrected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="payment_corrections",
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Correction de paiement"
        verbose_name_plural = "Corrections de paiements"

    def __str__(self):
        return f"Correction {self.payment.reference} par {self.corrected_by}"
