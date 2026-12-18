
from .models import AuditLog


def _client_ip(request):
    if request is None:
        return None

    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if forwarded:
        return forwarded.split(',')[0].strip()

    return request.META.get('REMOTE_ADDR')


def log_action(
    *,
    request=None,
    user=None,
    action,
    entity,
    entity_id='',
    summary='',
    changes=None,
):
    """
    Enregistre une entrée au journal d'audit.

    `request` fournit automatiquement l'auteur, l'adresse IP et le
    user-agent. L'appel est volontairement non bloquant : une erreur
    d'audit ne doit pas faire échouer l'opération métier, mais elle est
    journalisée.
    """
    if user is None and request is not None:
        user = getattr(request, 'user', None)

    actor = user if getattr(user, 'is_authenticated', False) else None

    try:
        return AuditLog.objects.create(
            actor=actor,
            actor_email=actor.email if actor else '',
            action=action,
            entity=entity,
            entity_id=str(entity_id or ''),
            summary=summary[:255],
            changes=changes or {},
            ip_address=_client_ip(request),
            user_agent=(
                request.META.get('HTTP_USER_AGENT', '')[:255]
                if request is not None
                else ''
            ),
        )
    except Exception:  # pragma: no cover - journalisation best effort
        import logging

        logging.getLogger('echeancierpro').exception(
            "Échec d'écriture du journal d'audit (%s %s)",
            entity,
            entity_id,
        )
        return None
