
import uuid
from pathlib import Path

from PIL import Image, UnidentifiedImageError

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import FileExtensionValidator
from django.db import models
from django.db.models import Q


# ==========================================================
# VALIDATION DES PHOTOS
# ==========================================================

def validate_student_photo(image):
    max_size = 5 * 1024 * 1024  # 5 Mo

    if image.size > max_size:
        raise ValidationError("La photo ne doit pas dépasser 5 Mo.")

    try:
        image.seek(0)

        with Image.open(image) as img:
            if img.format not in ["JPEG", "PNG"]:
                raise ValidationError(
                    "La photo doit être au format JPEG ou PNG."
                )

            img.verify()

    except (UnidentifiedImageError, OSError, ValueError):
        raise ValidationError("Le fichier fourni n'est pas une image valide.")

    finally:
        image.seek(0)


def student_photo_upload_to(instance, filename):
    extension = Path(filename).suffix.lower()
    return f"students/photos/{instance.id}/{uuid.uuid4().hex}{extension}"


# ==========================================================
# MODÈLE STUDENT
# ==========================================================

class Student(models.Model):

    class Gender(models.TextChoices):
        MALE = "M", "Masculin"
        FEMALE = "F", "Féminin"

    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Actif"
        SUSPENDED = "SUSPENDED", "Suspendu"
        GRADUATED = "GRADUATED", "Diplômé"
        WITHDRAWN = "WITHDRAWN", "Retiré"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    matricule = models.CharField(
        max_length=30,
        unique=True,
    )

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="student_profile",
    )

    parents = models.ManyToManyField(
        "Parent",
        through="StudentParent",
        related_name="students",
        blank=True,
    )

    last_name = models.CharField(max_length=100)
    first_name = models.CharField(max_length=100)
    other_names = models.CharField(max_length=150, blank=True)

    date_of_birth = models.DateField()
    place_of_birth = models.CharField(max_length=150)

    gender = models.CharField(
        max_length=1,
        choices=Gender.choices,
    )

    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=20, blank=True)
    address = models.TextField()

    photo = models.ImageField(
        upload_to=student_photo_upload_to,
        validators=[
            FileExtensionValidator(
                allowed_extensions=["jpg", "jpeg", "png"]
            ),
            validate_student_photo,
        ],
        blank=True,
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["last_name", "first_name"]
        verbose_name = "Étudiant"
        verbose_name_plural = "Étudiants"
        indexes = [
            models.Index(fields=["last_name", "first_name"], name="student_name_idx"),
            models.Index(fields=["status"], name="student_status_idx"),
        ]

    @property
    def full_name(self):
        parts = [self.last_name, self.first_name, self.other_names]
        return " ".join(part for part in parts if part).strip()

    def get_full_name(self):
        return self.full_name

    def __str__(self):
        return f"{self.matricule} - {self.last_name} {self.first_name}"


# ==========================================================
# MODÈLE PARENT
# ==========================================================

class Parent(models.Model):

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="parent_profile",
    )

    last_name = models.CharField(max_length=100)
    first_name = models.CharField(max_length=100)
    other_names = models.CharField(max_length=150, blank=True)

    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=20)
    secondary_phone = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)

    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["last_name", "first_name"]
        verbose_name = "Parent ou tuteur"
        verbose_name_plural = "Parents et tuteurs"

    @property
    def full_name(self):
        parts = [self.last_name, self.first_name, self.other_names]
        return " ".join(part for part in parts if part).strip()

    def get_full_name(self):
        return self.full_name

    def __str__(self):
        return f"{self.last_name} {self.first_name}"


# ==========================================================
# MODÈLE DE LIAISON STUDENT - PARENT
# ==========================================================

class StudentParent(models.Model):

    class Relationship(models.TextChoices):
        FATHER = "FATHER", "Père"
        MOTHER = "MOTHER", "Mère"
        LEGAL_GUARDIAN = "LEGAL_GUARDIAN", "Tuteur légal"
        OTHER = "OTHER", "Autre"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    student = models.ForeignKey(
        Student,
        on_delete=models.PROTECT,
        related_name="parent_links",
    )

    parent = models.ForeignKey(
        Parent,
        on_delete=models.PROTECT,
        related_name="student_links",
    )

    relationship = models.CharField(
        max_length=20,
        choices=Relationship.choices,
    )

    is_primary = models.BooleanField(default=False)
    is_legal_guardian = models.BooleanField(default=False)
    receives_notifications = models.BooleanField(default=True)
    can_view_finances = models.BooleanField(default=False)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["student__last_name", "parent__last_name"]
        verbose_name = "Relation étudiant-parent"
        verbose_name_plural = "Relations étudiants-parents"

        constraints = [
            models.UniqueConstraint(
                fields=["student", "parent"],
                name="unique_student_parent",
            ),
            models.UniqueConstraint(
                fields=["student"],
                condition=Q(is_primary=True),
                name="unique_primary_parent_per_student",
            ),
        ]

    def __str__(self):
        return (
            f"{self.parent} - {self.student} "
            f"({self.get_relationship_display()})"
        )
