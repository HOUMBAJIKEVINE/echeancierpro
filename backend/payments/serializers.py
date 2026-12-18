
from django.utils import timezone
from rest_framework import serializers

from schedules.models import ScheduleInstallment, PaymentSchedule

from .models import Payment, PaymentAllocation, PaymentCorrection


def validate_installment_link(installment, enrollment):
    """Une tranche doit appartenir à un échéancier de l'inscription."""
    if installment is None:
        return None

    schedule = installment.payment_schedule

    if schedule.enrollment_id != enrollment.id:
        raise serializers.ValidationError(
            "L'échéance n'appartient pas à cette inscription."
        )

    if schedule.status != PaymentSchedule.Status.APPROVED:
        raise serializers.ValidationError(
            "Seules les tranches d'un échéancier approuvé "
            "peuvent être renseignées."
        )

    return installment


class PaymentAllocationSerializer(serializers.ModelSerializer):
    category = serializers.CharField(
        source='student_fee.category.name',
        read_only=True,
    )
    fee_label = serializers.CharField(
        source='student_fee.label',
        read_only=True,
    )
    installment_number = serializers.IntegerField(
        source='schedule_installment.installment_number',
        read_only=True,
        default=None,
    )

    class Meta:
        model = PaymentAllocation
        fields = [
            'id',
            'student_fee',
            'category',
            'fee_label',
            'schedule_installment',
            'installment_number',
            'amount',
            'created_at',
        ]
        read_only_fields = fields


class PaymentCorrectionSerializer(serializers.ModelSerializer):
    corrected_by_email = serializers.EmailField(
        source='corrected_by.email',
        read_only=True,
    )

    class Meta:
        model = PaymentCorrection
        fields = [
            'id',
            'payment',
            'changes',
            'reason',
            'corrected_by',
            'corrected_by_email',
            'created_at',
        ]
        read_only_fields = fields


class PaymentSerializer(serializers.ModelSerializer):
    """Enregistrement de paiement vu par les utilisateurs."""

    student_matricule = serializers.CharField(
        source='enrollment.student.matricule',
        read_only=True,
    )
    student_name = serializers.CharField(
        source='enrollment.student.full_name',
        read_only=True,
    )
    enrollment_reference = serializers.CharField(
        source='enrollment.reference',
        read_only=True,
    )
    program_name = serializers.CharField(
        source='enrollment.program_level.program.name',
        read_only=True,
        default='',
    )
    fee_label = serializers.CharField(source='student_fee.label', read_only=True)
    fee_reference = serializers.CharField(
        source='student_fee.reference',
        read_only=True,
    )
    academic_year = serializers.CharField(
        source='enrollment.academic_year.name',
        read_only=True,
    )
    installment_number = serializers.IntegerField(
        source='schedule_installment.installment_number',
        read_only=True,
        default=None,
    )
    created_by_email = serializers.EmailField(
        source='created_by.email',
        read_only=True,
    )
    validated_by_email = serializers.EmailField(
        source='validated_by.email',
        read_only=True,
        default=None,
    )
    cancelled_by_email = serializers.EmailField(
        source='cancelled_by.email',
        read_only=True,
        default=None,
    )
    paid_on_fee = serializers.SerializerMethodField()
    fee_remaining = serializers.SerializerMethodField()
    method_display = serializers.CharField(
        source='get_method_display',
        read_only=True,
    )
    status_display = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )
    can_validate = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = [
            'id',
            'reference',
            'enrollment',
            'enrollment_reference',
            'student_matricule',
            'student_name',
            'program_name',
            'academic_year',
            'student_fee',
            'fee_reference',
            'fee_label',
            'schedule_installment',
            'installment_number',
            'amount',
            'method',
            'method_display',
            'payment_date',
            'official_receipt_reference',
            'status',
            'status_display',
            'source',
            'created_by',
            'created_by_email',
            'validated_by',
            'validated_by_email',
            'validated_at',
            'cancelled_by',
            'cancelled_by_email',
            'cancelled_at',
            'cancellation_reason',
            'notes',
            'paid_on_fee',
            'fee_remaining',
            'can_validate',
            'can_edit',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'reference',
            'enrollment',
            'student_fee',
            'schedule_installment',
            'amount',
            'method',
            'payment_date',
            'official_receipt_reference',
            'status',
            'source',
            'created_by',
            'validated_by',
            'validated_at',
            'cancelled_by',
            'cancelled_at',
            'cancellation_reason',
            'created_at',
            'updated_at',
        ]

    def get_paid_on_fee(self, obj) -> int:
        paid_total = getattr(obj, 'fee_paid_total', None)
        if paid_total is not None:
            return paid_total
        from .services import paid_for_fee

        return paid_for_fee(obj.student_fee)

    def get_fee_remaining(self, obj) -> int:
        from finance.models import StudentFee

        if obj.student_fee.status == StudentFee.Status.CANCELLED:
            return 0
        paid_total = getattr(obj, 'fee_paid_total', None)
        if paid_total is not None:
            return max(0, obj.student_fee.net_amount - paid_total)
        from .services import remaining_for_fee

        return remaining_for_fee(obj.student_fee)

    def get_can_validate(self, obj) -> bool:
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return False
        return (
            request.user.role in ('COMPTABLE', 'DIRECTEUR', 'SUPERADMIN')
            and obj.status == Payment.Status.REGISTERED
        )

    def get_can_edit(self, obj) -> bool:
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return False
        return (
            request.user.role in ('COMPTABLE', 'SUPERADMIN')
            and obj.status == Payment.Status.REGISTERED
        )

    def validate(self, attrs):
        enrollment = attrs.get(
            'enrollment',
            self.instance.enrollment if self.instance else None,
        )
        student_fee = attrs.get(
            'student_fee',
            self.instance.student_fee if self.instance else None,
        )
        amount = attrs.get(
            'amount',
            self.instance.amount if self.instance else None,
        )
        payment_date = attrs.get(
            'payment_date',
            self.instance.payment_date if self.instance else None,
        )
        receipt = attrs.get(
            'official_receipt_reference',
            self.instance.official_receipt_reference
            if self.instance else None,
        )

        if self.instance and self.instance.status != Payment.Status.REGISTERED:
            raise serializers.ValidationError(
                "Seul un paiement enregistré peut être modifié."
            )

        if enrollment and student_fee:
            if student_fee.enrollment_id != enrollment.id:
                raise serializers.ValidationError({
                    'student_fee': (
                        "Le frais n'appartient pas à cette inscription."
                    ),
                })

        if amount is not None and (not isinstance(amount, int) or amount <= 0):
            raise serializers.ValidationError({
                'amount': "Le montant doit être un entier positif (FCFA).",
            })

        if payment_date and payment_date > timezone.localdate():
            raise serializers.ValidationError({
                'payment_date': "La date ne peut pas être dans le futur.",
            })

        if receipt is not None and len(receipt.strip()) < 3:
            raise serializers.ValidationError({
                'official_receipt_reference': (
                    "La référence du reçu officiel est obligatoire."
                ),
            })

        installment = attrs.get(
            'schedule_installment',
            self.instance.schedule_installment if self.instance else None,
        )
        if installment is not None and enrollment is not None:
            validate_installment_link(installment, enrollment)

        return attrs


class PaymentSearchSerializer(serializers.Serializer):
    """Résultats de la recherche multi-critères (25 max)."""

    count = serializers.IntegerField()
    results = PaymentSerializer(many=True)


class PaymentCreateSerializer(serializers.Serializer):
    """
    Création d'un enregistrement de paiement.

    Les soldes et doublons sont recalculés côté serveur dans
    `payments.services.register_payment`.
    """

    enrollment = serializers.UUIDField()
    student_fee = serializers.UUIDField()
    amount = serializers.IntegerField(min_value=1)
    method = serializers.ChoiceField(choices=Payment.Method.choices)
    payment_date = serializers.DateField()
    official_receipt_reference = serializers.CharField(max_length=40)
    schedule_installment = serializers.UUIDField(
        required=False,
        allow_null=True,
    )
    notes = serializers.CharField(required=False, allow_blank=True, default='')

    def validate(self, attrs):
        from enrollments.models import Enrollment
        from finance.models import StudentFee

        try:
            enrollment = Enrollment.objects.select_related(
                'student', 'academic_year',
            ).get(pk=attrs['enrollment'])
        except Enrollment.DoesNotExist:
            raise serializers.ValidationError({
                'enrollment': "Inscription introuvable.",
            })

        try:
            fee = StudentFee.objects.select_related('category').get(
                pk=attrs['student_fee'],
            )
        except StudentFee.DoesNotExist:
            raise serializers.ValidationError({
                'student_fee': "Frais introuvable.",
            })

        installment = None
        if attrs.get('schedule_installment'):
            try:
                installment = ScheduleInstallment.objects.get(
                    pk=attrs['schedule_installment'],
                )
            except ScheduleInstallment.DoesNotExist:
                raise serializers.ValidationError({
                    'schedule_installment': "Échéance introuvable.",
                })

        attrs['_enrollment'] = enrollment
        attrs['_student_fee'] = fee
        attrs['_installment'] = installment
        return attrs


class PaymentActionSerializer(serializers.Serializer):
    """Validation ou annulation d'un paiement."""

    reason = serializers.CharField(
        required=False,
        allow_blank=True,
        default='',
    )

    def validate_reason(self, value):
        return (value or '').strip()


class PaymentCorrectSerializer(serializers.Serializer):
    """Correction d'un paiement enregistré."""

    reason = serializers.CharField()
    changes = serializers.DictField()

    def validate_reason(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError(
                "Le motif de correction est obligatoire."
            )
        return value
