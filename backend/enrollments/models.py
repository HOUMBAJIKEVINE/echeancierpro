
import uuid

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q


class Enrollment(models.Model):

    class EnrollmentType(models.TextChoices):
        NEW = "NEW", "Nouvelle inscription"
        RENEWAL = "RENEWAL", "Réinscription"

    class Status(models.TextChoices):
        PENDING = "PENDING", "En attente"
        VALIDATED = "VALIDATED", "Validée"
        SUSPENDED = "SUSPENDED", "Suspendue"
        CANCELLED = "CANCELLED", "Annulée"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    reference = models.CharField(
        max_length=40,
        unique=True,
    )

    student = models.ForeignKey(
        "students.Student",
        on_delete=models.PROTECT,
        related_name="enrollments",
    )

    academic_year = models.ForeignKey(
        "academics.AcademicYear",
        on_delete=models.PROTECT,
        related_name="enrollments",
    )

    program_level = models.ForeignKey(
        "academics.ProgramLevel",
        on_delete=models.PROTECT,
        related_name="enrollments",
    )

    enrollment_type = models.CharField(
        max_length=10,
        choices=EnrollmentType.choices,
    )

    enrollment_date = models.DateField()

    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )

    validated_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    notes = models.TextField(
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Inscription"
        verbose_name_plural = "Inscriptions"
        ordering = ["-enrollment_date"]
        constraints = [
            models.UniqueConstraint(
                fields=["student", "academic_year"],
                name="unique_student_academic_year",
            ),
        ]
        indexes = [
            models.Index(
                fields=["academic_year", "status"],
                name="enroll_year_status_idx",
            ),
        ]

    def clean(self):
        super().clean()

        if self.program_level_id:
            if not self.program_level.is_active:
                raise ValidationError({
                    "program_level": "Cette combinaison filière/niveau est inactive."
                })

        if self.academic_year_id:
            if not self.academic_year.is_active:
                raise ValidationError({
                    "academic_year": "Cette année académique est inactive."
                })

    def __str__(self):
        return f"{self.reference} - {self.student}"
