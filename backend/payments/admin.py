
from django.contrib import admin

from .models import Payment, PaymentAllocation, PaymentCorrection


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = (
        'reference',
        'enrollment',
        'amount',
        'method',
        'payment_date',
        'official_receipt_reference',
        'status',
        'created_at',
    )
    list_filter = ('method', 'status', 'source', 'payment_date')
    search_fields = (
        'reference',
        'official_receipt_reference',
        'enrollment__reference',
        'enrollment__student__matricule',
        'enrollment__student__last_name',
    )
    readonly_fields = (
        'id',
        'reference',
        'created_by',
        'validated_by',
        'validated_at',
        'cancelled_by',
        'cancelled_at',
        'created_at',
        'updated_at',
    )
    ordering = ('-payment_date', '-created_at')
    list_per_page = 25

    def has_delete_permission(self, request, obj=None):
        # Les paiements ne sont jamais supprimés : on annule.
        return False


@admin.register(PaymentAllocation)
class PaymentAllocationAdmin(admin.ModelAdmin):
    list_display = (
        'payment',
        'student_fee',
        'schedule_installment',
        'amount',
        'created_at',
    )
    search_fields = (
        'payment__reference',
        'student_fee__reference',
    )
    readonly_fields = ('id', 'created_at')
    list_per_page = 25


@admin.register(PaymentCorrection)
class PaymentCorrectionAdmin(admin.ModelAdmin):
    list_display = (
        'payment',
        'corrected_by',
        'reason',
        'created_at',
    )
    search_fields = ('payment__reference', 'reason')
    readonly_fields = (
        'id',
        'payment',
        'changes',
        'reason',
        'corrected_by',
        'created_at',
    )
    list_per_page = 25
