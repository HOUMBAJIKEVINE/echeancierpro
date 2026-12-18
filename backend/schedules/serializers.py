
from django.utils import timezone
from rest_framework import serializers

from .models import PaymentSchedule, ScheduleInstallment, SchedulePolicy


class SchedulePolicySerializer(serializers.ModelSerializer):
    academic_year_name = serializers.CharField(
        source='academic_year.name',
        read_only=True,
    )
    configured_by_email = serializers.EmailField(
        source='configured_by.email',
        read_only=True,
    )

    class Meta:
        model = SchedulePolicy
        fields = [
            'id',
            'academic_year',
            'academic_year_name',
            'first_installment_amount',
            'balance_deadline',
            'configured_by',
            'configured_by_email',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'configured_by',
            'created_at',
            'updated_at',
        ]

    def validate(self, attrs):
        if self.instance is None:
            if not attrs.get('academic_year'):
                raise serializers.ValidationError({
                    'academic_year': "L'année académique est obligatoire.",
                })
            existing = SchedulePolicy.objects.filter(
                academic_year=attrs['academic_year'],
            )
            if existing.exists():
                raise serializers.ValidationError({
                    'academic_year': (
                        "Une politique existe déjà pour cette année. "
                        "Modifiez-la plutôt que d'en créer une autre."
                    ),
                })

        year = attrs.get(
            'academic_year',
            self.instance.academic_year if self.instance else None,
        )
        deadline = attrs.get(
            'balance_deadline',
            self.instance.balance_deadline if self.instance else None,
        )

        if year and deadline:
            if not year.is_active:
                raise serializers.ValidationError({
                    'academic_year': "L'année académique doit être active.",
                })
            if deadline > year.end_date:
                raise serializers.ValidationError({
                    'balance_deadline': (
                        "La date limite ne peut pas dépasser la fin "
                        "de l'année académique."
                    ),
                })

        first_amount = attrs.get(
            'first_installment_amount',
            self.instance.first_installment_amount if self.instance else None,
        )
        if first_amount is not None and first_amount <= 0:
            raise serializers.ValidationError({
                'first_installment_amount': "Le montant doit être positif.",
            })

        return attrs


class InstallmentSerializer(serializers.ModelSerializer):
    paid_amount = serializers.SerializerMethodField()
    remaining_amount = serializers.SerializerMethodField()
    status_display = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = ScheduleInstallment
        fields = [
            'id',
            'installment_number',
            'due_date',
            'amount',
            'status',
            'status_display',
            'paid_amount',
            'remaining_amount',
            'is_overdue',
            'notes',
            'created_at',
        ]
        read_only_fields = fields

    def get_paid_amount(self, obj) -> int:
        paid_total = getattr(obj, 'paid_total', None)
        if paid_total is not None:
            return paid_total
        from payments.services import (
            get_installment_paid_amount,
        )

        return get_installment_paid_amount(obj)

    def get_remaining_amount(self, obj) -> int:
        return max(0, obj.amount - self.get_paid_amount(obj))

    def get_is_overdue(self, obj) -> bool:
        if obj.status == ScheduleInstallment.Status.PAID:
            return False
        return obj.due_date < timezone.localdate()


class FlatInstallmentSerializer(serializers.ModelSerializer):
    """
    Ligne plate d'une tranche pour le suivi comptable :
    l'étudiant, l'échéancier et le solde sur une seule ligne.
    """

    schedule_reference = serializers.CharField(
        source='payment_schedule.reference',
        read_only=True,
    )
    schedule_status = serializers.CharField(
        source='payment_schedule.status',
        read_only=True,
    )
    student_name = serializers.CharField(
        source='payment_schedule.enrollment.student.full_name',
        read_only=True,
    )
    matricule = serializers.CharField(
        source='payment_schedule.enrollment.student.matricule',
        read_only=True,
    )
    enrollment_reference = serializers.CharField(
        source='payment_schedule.enrollment.reference',
        read_only=True,
    )
    status_display = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )
    paid_amount = serializers.IntegerField(source='paid_total')
    remaining_amount = serializers.SerializerMethodField()
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = ScheduleInstallment
        fields = [
            'id',
            'schedule_reference',
            'schedule_status',
            'student_name',
            'matricule',
            'enrollment_reference',
            'installment_number',
            'amount',
            'paid_amount',
            'remaining_amount',
            'due_date',
            'status',
            'status_display',
            'is_overdue',
        ]
        read_only_fields = fields

    def get_remaining_amount(self, obj) -> int:
        return max(0, obj.amount - obj.paid_total)

    def get_is_overdue(self, obj) -> bool:
        if obj.status == ScheduleInstallment.Status.PAID:
            return False
        return obj.due_date < timezone.localdate()


class PaymentScheduleSerializer(serializers.ModelSerializer):
    installments = InstallmentSerializer(many=True, read_only=True)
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
    academic_year = serializers.CharField(
        source='enrollment.academic_year.name',
        read_only=True,
    )
    requested_by_email = serializers.EmailField(
        source='requested_by.email',
        read_only=True,
        default=None,
    )
    reviewed_by_email = serializers.EmailField(
        source='reviewed_by.email',
        read_only=True,
        default=None,
    )
    status_display = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )
    balance_remaining = serializers.SerializerMethodField()
    can_review = serializers.SerializerMethodField()
    can_propose_again = serializers.SerializerMethodField()

    class Meta:
        model = PaymentSchedule
        fields = [
            'id',
            'reference',
            'enrollment',
            'enrollment_reference',
            'student_matricule',
            'student_name',
            'academic_year',
            'policy',
            'requested_by',
            'requested_by_email',
            'reviewed_by',
            'reviewed_by_email',
            'reviewed_at',
            'rejection_reason',
            'total_amount',
            'first_installment_amount',
            'deadline',
            'status',
            'status_display',
            'balance_remaining',
            'can_review',
            'can_propose_again',
            'installments',
            'notes',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'reference',
            'requested_by',
            'reviewed_by',
            'reviewed_at',
            'rejection_reason',
            'total_amount',
            'first_installment_amount',
            'deadline',
            'status',
            'created_at',
            'updated_at',
        ]

    def get_balance_remaining(self, obj) -> int:
        balance = getattr(obj, 'balance_remaining_calc', None)
        if balance is not None:
            return max(0, balance)
        from finance.services import enrollment_financial_summary

        return enrollment_financial_summary(obj.enrollment)['remaining']

    def get_can_review(self, obj) -> bool:
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return False
        return (
            request.user.role in ('DIRECTEUR', 'SUPERADMIN')
            and obj.status == PaymentSchedule.Status.PENDING
        )

    def get_can_propose_again(self, obj) -> bool:
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return False
        return (
            request.user.role == 'PARENT'
            and obj.status in (
                PaymentSchedule.Status.REJECTED,
                PaymentSchedule.Status.CANCELLED,
            )
        )


class InstallmentInputSerializer(serializers.Serializer):
    installment_number = serializers.IntegerField(min_value=1, max_value=6)
    due_date = serializers.DateField()
    amount = serializers.IntegerField(min_value=1)
    notes = serializers.CharField(required=False, allow_blank=True, default='')


class PaymentScheduleCreateSerializer(serializers.Serializer):
    """
    Proposition d'échéancier déposée par un parent.

    Les montants sont recalculés et vérifiés côté serveur par rapport
    au solde restant de l'inscription.
    """

    enrollment = serializers.UUIDField()
    installments = InstallmentInputSerializer(many=True, allow_empty=False)
    notes = serializers.CharField(required=False, allow_blank=True, default='')

    def validate(self, attrs):
        from enrollments.models import Enrollment
        from finance.services import enrollment_financial_summary

        request = self.context['request']
        user = request.user

        try:
            enrollment = Enrollment.objects.select_related(
                'student', 'academic_year',
            ).get(pk=attrs['enrollment'])
        except Enrollment.DoesNotExist:
            raise serializers.ValidationError({
                'enrollment': "Inscription introuvable.",
            })

        if enrollment.status != Enrollment.Status.VALIDATED:
            raise serializers.ValidationError({
                'enrollment': (
                    "Seule une inscription validée peut faire l'objet "
                    "d'un échéancier."
                ),
            })

        # Le parent doit avoir accès aux finances de cet étudiant.
        from students.models import StudentParent

        link = StudentParent.objects.filter(
            student=enrollment.student,
            parent__user=user,
            can_view_finances=True,
            parent__is_active=True,
        ).first()
        if link is None:
            raise serializers.ValidationError({
                'enrollment': (
                    "Vous n'êtes pas autorisé à gérer les finances "
                    "de cet étudiant."
                ),
            })

        try:
            policy = SchedulePolicy.objects.get(
                academic_year=enrollment.academic_year,
                is_active=True,
            )
        except SchedulePolicy.DoesNotExist:
            raise serializers.ValidationError(
                "Aucune politique d'échéancier active pour cette "
                "année académique."
            )

        installments = attrs['installments']
        numbers = [item['installment_number'] for item in installments]

        if len(set(numbers)) != len(numbers):
            raise serializers.ValidationError({
                'installments': "Numéros d'échéance en double.",
            })

        if sorted(numbers) != list(range(1, len(numbers) + 1)):
            raise serializers.ValidationError({
                'installments': (
                    "Les échéances doivent être numérotées de 1 à N."
                ),
            })

        if len(installments) < 2 or len(installments) > 6:
            raise serializers.ValidationError({
                'installments': (
                    "Un échéancier doit contenir entre 2 et 6 tranches."
                ),
            })

        ordered = sorted(installments, key=lambda item: item['installment_number'])

        previous_date = None
        for item in ordered:
            if item['due_date'] > policy.balance_deadline:
                raise serializers.ValidationError({
                    'installments': (
                        f"Échéance {item['installment_number']} : la date "
                        f"dépasse la date limite "
                        f"({policy.balance_deadline})."
                    ),
                })

            if previous_date and item['due_date'] <= previous_date:
                raise serializers.ValidationError({
                    'installments': (
                        "Les dates d'échéance doivent être strictement "
                        "croissantes."
                    ),
                })
            previous_date = item['due_date']

        total = sum(item['amount'] for item in ordered)

        if total <= 0:
            raise serializers.ValidationError({
                'installments': "Le montant total doit être positif.",
            })

        summary = enrollment_financial_summary(enrollment)
        remaining = summary['remaining']

        if remaining <= 0:
            raise serializers.ValidationError({
                'enrollment': "Cette inscription est déjà soldée.",
            })

        if total != remaining:
            raise serializers.ValidationError({
                'installments': (
                    f"La somme des tranches ({total} FCFA) doit être "
                    f"exactement égale au solde restant ({remaining} FCFA)."
                ),
            })

        attrs['_enrollment'] = enrollment
        attrs['_policy'] = policy
        attrs['_installments'] = ordered
        attrs['_total'] = total
        return attrs
