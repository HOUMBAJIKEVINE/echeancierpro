
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator, MaxValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone


class SchedulePolicy(models.Model):
    """
    Politique d'échéancier définie par le directeur
    pour une année académique.
    """

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    academic_year = models.OneToOneField(
        "academics.AcademicYear",
        on_delete=models.PROTECT,
        related_name="schedule_policy",
    )

    first_installment_amount = models.PositiveBigIntegerField(
        validators=[MinValueValidator(1)],
    )

    balance_deadline = models.DateField()

    configured_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="configured_schedule_policies",
    )

    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=Q(first_installment_amount__gt=0),
                name="policy_first_amount_positive",
            ),
        ]

    def clean(self):
        errors = {}

        if self.academic_year_id:
            academic_year = self.academic_year

            if not academic_year.is_active:
                errors["academic_year"] = (
                    "L'année académique doit être active."
                )

            if (
                self.balance_deadline
                and self.balance_deadline > academic_year.end_date
            ):
                errors["balance_deadline"] = (
                    "La date limite ne peut pas dépasser "
                    "la fin de l'année académique."
                )

        if self.configured_by_id:
            if self.configured_by.role != "DIRECTEUR":
                errors["configured_by"] = (
                    "Seul un directeur peut configurer cette politique."
                )

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"Politique {self.academic_year.name} "
            f"- Première tranche : {self.first_installment_amount}"
        )


class PaymentSchedule(models.Model):
    """
    Proposition d'échéancier faite par un parent
    et soumise à l'approbation du directeur.
    """

    class Status(models.TextChoices):
        PENDING = "PENDING", "En attente"
        APPROVED = "APPROVED", "Approuvé"
        REJECTED = "REJECTED", "Refusé"
        CANCELLED = "CANCELLED", "Annulé"
        COMPLETED = "COMPLETED", "Terminé"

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
        related_name="payment_schedules",
    )

    policy = models.ForeignKey(
        SchedulePolicy,
        on_delete=models.PROTECT,
        related_name="payment_schedules",
    )

    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="requested_payment_schedules",
    )

    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="reviewed_payment_schedules",
        null=True,
        blank=True,
    )

    total_amount = models.PositiveBigIntegerField(
        validators=[MinValueValidator(1)],
    )

    # Valeurs conservées pour l'historique de la proposition.
    first_installment_amount = models.PositiveBigIntegerField(
        validators=[MinValueValidator(1)],
    )

    deadline = models.DateField()

    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.PENDING,
    )

    reviewed_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    rejection_reason = models.TextField(blank=True)
    notes = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

        constraints = [
            models.CheckConstraint(
                condition=Q(total_amount__gt=0),
                name="schedule_total_positive",
            ),
            models.CheckConstraint(
                condition=Q(first_installment_amount__gt=0),
                name="schedule_first_amount_positive",
            ),
            models.UniqueConstraint(
                fields=["enrollment"],
                condition=Q(
                    status__in=[
                        "PENDING",
                        "APPROVED",
                        "COMPLETED",
                    ]
                ),
                name="unique_active_schedule",
            ),
        ]

        indexes = [
            models.Index(
                fields=["enrollment", "status"],
                name="sched_enroll_status_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        if not self.reference:
            year = timezone.now().year
            self.reference = (
                f"ECH-{year}-{uuid.uuid4().hex[:12].upper()}"
            )

        # Copier la politique uniquement à la création.
        if self._state.adding and self.policy_id:
            self.deadline = self.policy.balance_deadline
            self.first_installment_amount = (
                self.policy.first_installment_amount
            )

        super().save(*args, **kwargs)

    def clean(self):
        errors = {}

        if self.enrollment_id and self.policy_id:
            if (
                self.enrollment.academic_year_id
                != self.policy.academic_year_id
            ):
                errors["policy"] = (
                    "La politique doit appartenir à la même "
                    "année académique que l'inscription."
                )

        if self.requested_by_id and self.enrollment_id:
            user = self.requested_by

            if user.role != "PARENT":
                errors["requested_by"] = (
                    "Seul un compte parent peut proposer un échéancier."
                )
            else:
                from students.models import StudentParent

                parent_link = StudentParent.objects.filter(
                    student=self.enrollment.student,
                    parent__user=user,
                    can_view_finances=True,
                ).exists()

                if not parent_link:
                    errors["requested_by"] = (
                        "Ce parent n'est pas autorisé à consulter "
                        "les informations financières de cet étudiant."
                    )

        if self.reviewed_by_id:
            if self.reviewed_by.role != "DIRECTEUR":
                errors["reviewed_by"] = (
                    "Seul un directeur peut examiner un échéancier."
                )

        if self.status == self.Status.REJECTED:
            if not self.rejection_reason.strip():
                errors["rejection_reason"] = (
                    "Le motif du refus est obligatoire."
                )

        if self.status in [
            self.Status.APPROVED,
            self.Status.REJECTED,
        ]:
            if not self.reviewed_by_id:
                errors["reviewed_by"] = (
                    "Un responsable doit être enregistré pour cette décision."
                )

            if not self.reviewed_at:
                errors["reviewed_at"] = (
                    "La date de décision doit être renseignée."
                )

        if self.pk:
            self.validate_installments(errors)

        if errors:
            raise ValidationError(errors)

    def validate_installments(self, errors=None):
        """
        Vérifie le nombre d'échéances, leur somme
        et le respect de la date limite.
        """

        if errors is None:
            errors = {}

        installments = list(self.installments.all())

        if not installments:
            if self.status in [
                self.Status.APPROVED,
                self.Status.COMPLETED,
            ]:
                errors["installments"] = (
                    "Un échéancier doit contenir des échéances."
                )
            return

        count = len(installments)

        if count < 2 or count > 6:
            errors["installments"] = (
                "Un échéancier doit contenir entre 2 et 6 échéances."
            )

        total_installments = sum(
            installment.amount for installment in installments
        )

        if total_installments != self.total_amount:
            errors["total_amount"] = (
                "La somme des échéances doit être exactement égale "
                "au montant total de l'échéancier."
            )

        for installment in installments:
            if installment.due_date > self.deadline:
                errors["installments"] = (
                    "Une échéance ne peut pas dépasser la date limite "
                    "fixée par le directeur."
                )
                break

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.reference} - {self.get_status_display()}"


class ScheduleInstallment(models.Model):
    """
    Échéance individuelle appartenant à une proposition
    d'échéancier.
    """

    class Status(models.TextChoices):
        PENDING = "PENDING", "En attente"
        PARTIAL = "PARTIAL", "Partiellement payé"
        PAID = "PAID", "Payé"
        OVERDUE = "OVERDUE", "En retard"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    payment_schedule = models.ForeignKey(
        PaymentSchedule,
        on_delete=models.PROTECT,
        related_name="installments",
    )

    installment_number = models.PositiveSmallIntegerField(
        validators=[
            MinValueValidator(1),
            MaxValueValidator(6),
        ],
    )

    due_date = models.DateField()

    amount = models.PositiveBigIntegerField(
        validators=[MinValueValidator(1)],
    )

    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
    )

    notes = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["installment_number"]

        constraints = [
            models.UniqueConstraint(
                fields=["payment_schedule", "installment_number"],
                name="unique_schedule_installment_number",
            ),
            models.CheckConstraint(
                condition=Q(
                    installment_number__gte=1,
                    installment_number__lte=6,
                ),
                name="installment_number_1_to_6",
            ),
            models.CheckConstraint(
                condition=Q(amount__gt=0),
                name="installment_amount_positive",
            ),
        ]

        indexes = [
            models.Index(
                fields=["payment_schedule", "status"],
                name="inst_schedule_status_idx",
            ),
            models.Index(
                fields=["due_date", "status"],
                name="inst_due_status_idx",
            ),
        ]

    def clean(self):
        errors = {}

        if self.payment_schedule_id:
            if (
                self.due_date
                and self.due_date > self.payment_schedule.deadline
            ):
                errors["due_date"] = (
                    "La date de cette échéance dépasse "
                    "la date limite fixée par le directeur."
                )

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"{self.payment_schedule.reference} "
            f"- Échéance {self.installment_number}"
        )
