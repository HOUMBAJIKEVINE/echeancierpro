
import uuid

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q


class FeeCategory(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=120, unique=True)
    description = models.TextField(blank=True)

    # Une seule catégorie peut représenter les frais de scolarité.
    is_tuition = models.BooleanField(default=False)

    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Catégorie de frais"
        verbose_name_plural = "Catégories de frais"
        ordering = ["name"]

        constraints = [
            models.UniqueConstraint(
                fields=["is_tuition"],
                condition=Q(is_tuition=True),
                name="unique_tuition_fee_category",
            ),
        ]

    def __str__(self):
        return self.name


class FeeStructure(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    category = models.ForeignKey(
        FeeCategory,
        on_delete=models.PROTECT,
        related_name="fee_structures",
    )

    academic_year = models.ForeignKey(
        "academics.AcademicYear",
        on_delete=models.PROTECT,
        related_name="fee_structures",
    )

    program_level = models.ForeignKey(
        "academics.ProgramLevel",
        on_delete=models.PROTECT,
        related_name="fee_structures",
    )

    amount = models.PositiveBigIntegerField(
        validators=[MinValueValidator(1)],
    )

    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Barème de frais"
        verbose_name_plural = "Barèmes de frais"

        constraints = [
            models.UniqueConstraint(
                fields=["category", "academic_year", "program_level"],
                name="unique_fee_structure",
            ),
            models.CheckConstraint(
                condition=Q(amount__gt=0),
                name="fee_structure_amount_positive",
            ),
        ]

    def __str__(self):
        return f"{self.category} - {self.amount} FCFA"


class StudentFee(models.Model):

    class Source(models.TextChoices):
        FEE_STRUCTURE = "FEE_STRUCTURE", "Barème général"
        MANUAL = "MANUAL", "Ajout individuel"

    class Status(models.TextChoices):
        PENDING = "PENDING", "En attente"
        PARTIAL = "PARTIAL", "Partiellement payé"
        PAID = "PAID", "Payé"
        CANCELLED = "CANCELLED", "Annulé"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    reference = models.CharField(
        max_length=40,
        unique=True,
    )

    enrollment = models.ForeignKey(
        "enrollments.Enrollment",
        on_delete=models.PROTECT,
        related_name="fees",
    )

    category = models.ForeignKey(
        FeeCategory,
        on_delete=models.PROTECT,
        related_name="student_fees",
    )

    fee_structure = models.ForeignKey(
        FeeStructure,
        on_delete=models.PROTECT,
        related_name="student_fees",
        null=True,
        blank=True,
    )

    source = models.CharField(
        max_length=20,
        choices=Source.choices,
    )

    label = models.CharField(max_length=150)

    initial_amount = models.PositiveBigIntegerField(
        validators=[MinValueValidator(1)],
    )

    discount_amount = models.PositiveBigIntegerField(default=0)

    net_amount = models.PositiveBigIntegerField(
        validators=[MinValueValidator(1)],
    )

    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )

    notes = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Frais étudiant"
        verbose_name_plural = "Frais étudiants"
        ordering = ["-created_at"]

        constraints = [
            models.CheckConstraint(
                condition=Q(initial_amount__gt=0),
                name="student_fee_initial_positive",
            ),
            models.CheckConstraint(
                condition=Q(net_amount__gt=0),
                name="student_fee_net_positive",
            ),
            models.CheckConstraint(
                condition=Q(discount_amount__lte=models.F("initial_amount")),
                name="student_fee_discount_valid",
            ),
            models.CheckConstraint(
                condition=Q(
                    net_amount=models.F("initial_amount")
                    - models.F("discount_amount")
                ),
                name="student_fee_net_consistent",
            ),
        ]

        indexes = [
            models.Index(
                fields=["enrollment", "status"],
                name="student_fee_status_idx",
            ),
        ]

    def __str__(self):
        return f"{self.reference} - {self.label}"


class Scholarship(models.Model):

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=120)

    percentage = models.PositiveSmallIntegerField(
        choices=[
            (50, "Bourse de 50 %"),
            (70, "Bourse de 70 %"),
        ],
    )

    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Bourse"
        verbose_name_plural = "Bourses"
        ordering = ["name"]

        constraints = [
            models.CheckConstraint(
                condition=Q(percentage__in=[50, 70]),
                name="scholarship_percentage_allowed",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.percentage} %)"


class StudentScholarship(models.Model):

    class Status(models.TextChoices):
        PENDING = "PENDING", "En attente"
        APPROVED = "APPROVED", "Approuvée"
        REJECTED = "REJECTED", "Refusée"
        REVOKED = "REVOKED", "Retirée"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    enrollment = models.ForeignKey(
        "enrollments.Enrollment",
        on_delete=models.PROTECT,
        related_name="scholarships",
    )

    scholarship = models.ForeignKey(
        Scholarship,
        on_delete=models.PROTECT,
        related_name="student_assignments",
    )

    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )

    approved_at = models.DateTimeField(null=True, blank=True)

    notes = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Attribution de bourse"
        verbose_name_plural = "Attributions de bourses"

        constraints = [
            models.UniqueConstraint(
                fields=["enrollment"],
                condition=Q(status__in=["PENDING", "APPROVED"]),
                name="one_active_scholarship_per_enrollment",
            ),
        ]

    def __str__(self):
        return f"{self.enrollment} - {self.scholarship}"
