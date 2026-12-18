
import uuid

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager):
    """Gestion des utilisateurs avec l'adresse e-mail comme identifiant."""

    use_in_migrations = True

    def _create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("L'adresse e-mail est obligatoire.")

        email = self.normalize_email(email).strip().lower()

        # Username technique conservé pour la compatibilité Django.
        if not extra_fields.get("username"):
            extra_fields["username"] = uuid.uuid4().hex

        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)

        return user

    def create_user(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)

        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", "SUPERADMIN")

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Un superutilisateur doit avoir is_staff=True.")

        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Un superutilisateur doit avoir is_superuser=True.")

        return self._create_user(email, password, **extra_fields)


class User(AbstractUser):

    class Roles(models.TextChoices):
        SUPERADMIN = "SUPERADMIN", "Superadmin"
        DIRECTEUR = "DIRECTEUR", "Directeur"
        COMPTABLE = "COMPTABLE", "Comptable"
        SCOLARITE = "SCOLARITE", "Scolarité"
        PARENT = "PARENT", "Parent"
        ETUDIANT = "ETUDIANT", "Étudiant"

    # L'username reste présent uniquement pour la compatibilité Django.
    username = models.CharField(
        max_length=150,
        unique=True,
        blank=True
    )

    # L'adresse e-mail devient l'identifiant de connexion.
    email = models.EmailField(
        unique=True,
        verbose_name="Adresse e-mail"
    )

    role = models.CharField(
        max_length=20,
        choices=Roles.choices,
        default=Roles.PARENT,
        db_index=True
    )

    phone = models.CharField(
        max_length=20,
        blank=True,
        verbose_name="Téléphone"
    )

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    class Meta:
        verbose_name = "Utilisateur"
        verbose_name_plural = "Utilisateurs"
        ordering = ["email"]

    def __str__(self):
        return f"{self.email} ({self.role})"

    @property
    def is_superadmin(self):
        return self.role == self.Roles.SUPERADMIN

    @property
    def is_directeur(self):
        return self.role == self.Roles.DIRECTEUR

    @property
    def is_comptable(self):
        return self.role == self.Roles.COMPTABLE

    @property
    def is_scolarite(self):
        return self.role == self.Roles.SCOLARITE

    @property
    def is_parent(self):
        return self.role == self.Roles.PARENT

    @property
    def is_etudiant(self):
        return self.role == self.Roles.ETUDIANT
