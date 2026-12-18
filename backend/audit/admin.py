
from django.contrib import admin

from .models import AuditLog, DataImport


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = (
        'created_at',
        'action',
        'entity',
        'entity_id',
        'actor_email',
        'summary',
    )
    list_filter = ('action', 'entity', 'created_at')
    search_fields = ('actor_email', 'entity_id', 'summary')
    readonly_fields = (
        'id',
        'actor',
        'actor_email',
        'action',
        'entity',
        'entity_id',
        'summary',
        'changes',
        'ip_address',
        'user_agent',
        'created_at',
    )
    ordering = ('-created_at',)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(DataImport)
class DataImportAdmin(admin.ModelAdmin):
    list_display = (
        'created_at',
        'kind',
        'status',
        'filename',
        'total_rows',
        'created_rows',
        'error_rows',
        'performed_by',
    )
    list_filter = ('kind', 'status', 'created_at')
    search_fields = ('filename', 'performed_by__email')
    readonly_fields = [field.name for field in DataImport._meta.fields]
    ordering = ('-created_at',)

    def has_add_permission(self, request):
        return False
