
from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated

from accounts.permissions import HasRole

from .models import AuditLog
from .serializers import AuditLogSerializer


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Consultation du journal d'audit.

    Réservé au SUPERADMIN et au DIRECTEUR. Le journal est en lecture
    seule : il ne peut être ni modifié ni supprimé via l'API.
    """

    serializer_class = AuditLogSerializer
    permission_classes = [HasRole('SUPERADMIN', 'DIRECTEUR')]
    search_fields = ['actor_email', 'entity', 'entity_id', 'summary']
    filterset_fields = ['action', 'entity', 'actor']
    ordering_fields = ['created_at']
    ordering = ['-created_at']
    queryset = AuditLog.objects.all()
    http_method_names = ['get', 'head']
