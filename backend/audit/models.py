
import uuid

from django.conf import settings
from django.db import models


class AuditLog(models.Model):
    """
    Journal d'audit des opérations sensibles.

    Chaque action critique (paiement, bourse, échéancier, compte, import)
    laisse une trace : auteur, date, entité concernée et modifications.
    """

    class Action(models.TextChoices):
        CREATE = "CREATE", "Création"
        UPDATE = "UPDATE", "Modification"
        DELETE = "DELETE", "Suppression"
        VALIDATE = "VALIDATE", "Validation"
        CANCEL = "CANCEL", "Annulation"
        LOGIN = "LOGIN", "Connexion"
        EXPORT = "EXPORT", "Export"
        IMPORT = "IMPORT", "Import"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="audit_logs",
    )

    actor_email = models.CharField(
        max_length=254,
        blank=True,
        help_text="Conservé même si le compte est supprimé.",
    )

    action = models.CharField(max_length=20, choices=Action.choices)

    entity = models.CharField(max_length=100, db_index=True)
    entity_id = models.CharField(max_length=64, blank=True)
    summary = models.CharField(max_length=255, blank=True)

    changes = models.JSONField(default=dict, blank=True)

    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=255, blank=True)

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Entrée d'audit"
        verbose_name_plural = "Journal d'audit"
        indexes = [
            models.Index(
                fields=["entity", "action"],
                name="audit_entity_action_idx",
            ),
        ]

    def __str__(self):
        return f"{self.action} {self.entity} - {self.actor_email}"


class DataImport(models.Model):
    """
    Historique des imports de données.

    Pose la base d'une future synchronisation avec le logiciel de
    l'établissement (API, webhook ou import) sans réécriture majeure.
    """

    class Kind(models.TextChoices):
        STUDENTS = "STUDENTS", "Étudiants"
        ENROLLMENTS = "ENROLLMENTS", "Inscriptions"
        PAYMENTS = "PAYMENTS", "Paiements"
        SYNC = "SYNC", "Synchronisation externe"

    class Status(models.TextChoices):
        PREVIEW = "PREVIEW", "Aperçu"
        COMMITTED = "COMMITTED", "Importé"
        FAILED = "FAILED", "Échec"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    kind = models.CharField(max_length=20, choices=Kind.choices)
    status = models.CharField(max_length=12, choices=Status.choices)

    filename = models.CharField(max_length=255)
    source = models.CharField(
        max_length=20,
        choices=[("MANUAL", "Saisie"), ("IMPORT", "Fichier"), ("API", "API")],
        default="IMPORT",
    )

    total_rows = models.PositiveIntegerField(default=0)
    valid_rows = models.PositiveIntegerField(default=0)
    created_rows = models.PositiveIntegerField(default=0)
    updated_rows = models.PositiveIntegerField(default=0)
    skipped_rows = models.PositiveIntegerField(default=0)
    error_rows = models.PositiveIntegerField(default=0)

    report = models.JSONField(default=dict, blank=True)

    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="data_imports",
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Import de données"
        verbose_name_plural = "Imports de données"

    def __str__(self):
        return f"{self.get_kind_display()} - {self.filename} ({self.status})"
