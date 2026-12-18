
from rest_framework import serializers

from .models import AuditLog, DataImport


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = [
            'id',
            'actor',
            'actor_email',
            'action',
            'entity',
            'entity_id',
            'summary',
            'changes',
            'ip_address',
            'created_at',
        ]
        read_only_fields = fields


class DataImportSerializer(serializers.ModelSerializer):
    performed_by_email = serializers.EmailField(
        source='performed_by.email',
        read_only=True,
        default=None,
    )

    class Meta:
        model = DataImport
        fields = [
            'id',
            'kind',
            'status',
            'filename',
            'source',
            'total_rows',
            'valid_rows',
            'created_rows',
            'updated_rows',
            'skipped_rows',
            'error_rows',
            'report',
            'performed_by',
            'performed_by_email',
            'created_at',
        ]
        read_only_fields = fields
