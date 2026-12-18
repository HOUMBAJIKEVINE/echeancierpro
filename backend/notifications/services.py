
from django.contrib.auth import get_user_model
from django.utils import timezone

from .models import Notification

User = get_user_model()


def notify(recipients, kind, title, message, *, link='', entity='', entity_id=''):
    """
    Crée une notification pour chaque destinataire authentifié.

    `recipients` accepte un utilisateur, une iterable d'utilisateurs
    ou une queryset. Les comptes inactifs sont ignorés.
    """
    if recipients is None:
        return []

    if hasattr(recipients, 'is_authenticated'):
        recipients = [recipients]

    created = []
    seen = set()

    for user in recipients:
        if user is None or not getattr(user, 'is_authenticated', False):
            continue
        if not user.is_active:
            continue
        if user.pk in seen:
            continue
        seen.add(user.pk)

        created.append(Notification.objects.create(
            recipient=user,
            kind=kind,
            title=title,
            message=message,
            link=link,
            entity=entity,
            entity_id=str(entity_id or ''),
        ))

    return created


def notify_parents_of(student, kind, title, message, **kwargs):
    """Prévient les parents autorisés à voir les finances de l'étudiant."""
    from students.models import StudentParent

    links = StudentParent.objects.filter(
        student=student,
        parent__is_active=True,
        receives_notifications=True,
        can_view_finances=True,
    ).select_related('parent__user')

    users = [
        link.parent.user
        for link in links
        if link.parent.user_id and link.parent.user.is_active
    ]

    return notify(users, kind, title, message, **kwargs)


def mark_read(notification, user):
    """Marque une notification comme lue (uniquement la sienne)."""
    if notification.recipient_id != user.id:
        return False

    if not notification.is_read:
        notification.is_read = True
        notification.read_at = timezone.now()
        notification.save(update_fields=['is_read', 'read_at'])

    return True
