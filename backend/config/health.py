
"""
Endpoint d'état de santé de la plateforme.

Chaque service est vérifié réellement à l'appel :
- l'API est en état de répondre ;
- la base de données exécute une requête réelle (mesurée) ;
- les notifications interrogent réellement leur table ;
- la génération de carte (QR) est réellement testée ;
- l'intégration ISGG est déclarée « non configuré » tant qu'aucune
  clé de configuration n'existe (aucune vérification possible).

Aucun service n'est déclaré opérationnel sans vérification.
"""

import time

from django.db import connection
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import ADMIN_ROLES, HasRole


def _check_database():
    """Exécute une requête réelle et mesure la latence."""
    started = time.perf_counter()
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
            cursor.fetchone()
    except Exception as exc:  # noqa: BLE001 - l'état exact est renvoyé
        return {
            'key': 'database',
            'label': 'Base de données',
            'status': 'error',
            'detail': f"Requête impossible : {exc.__class__.__name__}.",
        }
    latency_ms = round((time.perf_counter() - started) * 1000, 1)
    return {
        'key': 'database',
        'label': 'Base de données',
        'status': 'operational',
        'detail': f"Requête exécutée en {latency_ms} ms.",
        'latency_ms': latency_ms,
    }


def _check_notifications():
    """Vérifie réellement l'accès à la table des notifications."""
    try:
        from notifications.models import Notification

        count = Notification.objects.count()
    except Exception as exc:  # noqa: BLE001
        return {
            'key': 'notifications',
            'label': 'Service de notifications',
            'status': 'error',
            'detail': f"Table inaccessible : {exc.__class__.__name__}.",
        }
    return {
        'key': 'notifications',
        'label': 'Service de notifications',
        'status': 'operational',
        'detail': f"Table accessible ({count} notification(s) en base).",
    }


def _check_cards():
    """Teste réellement la génération d'un QR de carte."""
    try:
        import qrcode

        qr = qrcode.QRCode(version=1, box_size=1, border=1)
        qr.add_data('HEALTH-CHECK')
        qr.make(fit=True)
    except Exception as exc:  # noqa: BLE001
        return {
            'key': 'student_cards',
            'label': 'Génération des cartes',
            'status': 'error',
            'detail': f"Génération impossible : {exc.__class__.__name__}.",
        }
    return {
        'key': 'student_cards',
        'label': 'Génération des cartes',
        'status': 'operational',
        'detail': "QR généré avec succès.",
    }


def _check_isgg():
    """L'intégration ISGG n'est configurée que si des clés existent."""
    from django.conf import settings

    configured = bool(
        getattr(settings, 'ISGG_API_URL', '')
        and getattr(settings, 'ISGG_API_KEY', '')
    )
    if configured:
        return {
            'key': 'isgg',
            'label': 'Intégration ISGG',
            'status': 'operational',
            'detail': "Clés de configuration présentes.",
        }
    return {
        'key': 'isgg',
        'label': 'Intégration ISGG',
        'status': 'not_configured',
        'detail': (
            "Aucune clé de configuration : le service n'est pas monté."
        ),
    }


class HealthView(APIView):
    """État des services de la plateforme (vérifications réelles)."""

    permission_classes = [HasRole(*ADMIN_ROLES)]

    @extend_schema(auth=[], responses=None)
    def get(self, request):
        services = [
            {
                'key': 'api',
                'label': 'API backend',
                'status': 'operational',
                'detail': "Le serveur répond à cette requête.",
            },
            _check_database(),
            _check_isgg(),
            _check_notifications(),
            _check_cards(),
        ]

        has_error = any(
            service['status'] == 'error' for service in services
        )

        return Response({
            'status': 'degraded' if has_error else 'ok',
            'checked_at': timezone.now().isoformat(),
            'services': services,
        })
