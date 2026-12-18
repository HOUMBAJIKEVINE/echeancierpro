
import uuid

from django.conf import settings
from django.db import models


class Notification(models.Model):
    """Notification interne adressée à un utilisateur."""

    class Kind(models.TextChoices):
        PAYMENT_VALIDATED = "PAYMENT_VALIDATED", "Paiement validé"
        PAYMENT_REGISTERED = "PAYMENT_REGISTERED", "Paiement enregistré"
        PAYMENT_CANCELLED = "PAYMENT_CANCELLED", "Paiement annulé"
        DUE_REMINDER = "DUE_REMINDER", "Rappel d'échéance"
        OVERDUE = "OVERDUE", "Échéance dépassée"
        BALANCE_ALERT = "BALANCE_ALERT", "Alerte de solde"
        SCHEDULE_APPROVED = "SCHEDULE_APPROVED", "Échéancier approuvé"
        SCHEDULE_REJECTED = "SCHEDULE_REJECTED", "Échéancier refusé"
        SCHEDULE_PROPOSED = "SCHEDULE_PROPOSED", "Échéancier proposé"
        ENROLLMENT_VALIDATED = "ENROLLMENT_VALIDATED", "Inscription validée"
        SCHOLARSHIP_APPROVED = "SCHOLARSHIP_APPROVED", "Bourse approuvée"
        SCHOLARSHIP_REJECTED = "SCHOLARSHIP_REJECTED", "Bourse refusée"
        GENERAL = "GENERAL", "Information générale"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )

    kind = models.CharField(
        max_length=30,
        choices=Kind.choices,
        default=Kind.GENERAL,
    )

    title = models.CharField(max_length=150)
    message = models.TextField()

    # Lien interne optionnel (route frontend ou identifiant d'entité).
    link = models.CharField(max_length=255, blank=True)

    entity = models.CharField(max_length=100, blank=True)
    entity_id = models.CharField(max_length=64, blank=True)

    is_read = models.BooleanField(default=False, db_index=False)

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Notification"
        verbose_name_plural = "Notifications"
        indexes = [
            models.Index(
                fields=["recipient", "is_read", "-created_at"],
                name="notif_recipient_read_idx",
            ),
        ]

    def __str__(self):
        return f"{self.title} -> {self.recipient.email}"
