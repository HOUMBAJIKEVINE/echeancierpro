
from rest_framework import serializers

from academics.models import AcademicYear, ProgramLevel
from students.models import Student

from .models import Enrollment


class EnrollmentSerializer(serializers.ModelSerializer):
    student_matricule = serializers.CharField(
        source='student.matricule',
        read_only=True,
    )
    student_name = serializers.CharField(
        source='student.full_name',
        read_only=True,
    )
    academic_year_name = serializers.CharField(
        source='academic_year.name',
        read_only=True,
    )
    program_name = serializers.CharField(
        source='program_level.program.name',
        read_only=True,
    )
    level_name = serializers.CharField(
        source='program_level.level.name',
        read_only=True,
    )
    type_display = serializers.CharField(
        source='get_enrollment_type_display',
        read_only=True,
    )
    status_display = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )
    fee_count = serializers.IntegerField(read_only=True, default=0)
    financial_summary = serializers.SerializerMethodField()

    class Meta:
        model = Enrollment
        fields = [
            'id',
            'reference',
            'student',
            'student_matricule',
            'student_name',
            'academic_year',
            'academic_year_name',
            'program_level',
            'program_name',
            'level_name',
            'enrollment_type',
            'type_display',
            'enrollment_date',
            'status',
            'status_display',
            'validated_at',
            'notes',
            'fee_count',
            'financial_summary',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'reference',
            'validated_at',
            'created_at',
            'updated_at',
        ]

    def get_financial_summary(self, obj) -> dict | None:
        request = self.context.get('request')
        if request is None:
            return None

        user = request.user
        if user.role in ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE'):
            allowed = True
        elif user.role == 'SCOLARITE':
            allowed = False  # la scolarité ne voit pas les finances
        elif user.role == 'ETUDIANT':
            allowed = obj.student.user_id == user.id
        else:
            allowed = False

        if not allowed:
            return None

        due = getattr(obj, 'summary_due', None)
        if due is not None:
            paid = obj.summary_paid or 0
            return {
                'enrollment_id': str(obj.id),
                'total_due': due,
                'total_paid': min(paid, due) if due else paid,
                'remaining': max(0, due - paid),
                'payment_percent': (
                    min(round(paid / due * 100, 1), 100.0)
                    if due else 0.0
                ),
                'fee_count': obj.summary_fee_count or 0,
            }

        from finance.services import enrollment_financial_summary

        return enrollment_financial_summary(obj)

    def validate(self, attrs):
        enrollment_date = attrs.get(
            'enrollment_date',
            self.instance.enrollment_date if self.instance else None,
        )
        academic_year = attrs.get(
            'academic_year',
            self.instance.academic_year if self.instance else None,
        )
        student = attrs.get(
            'student',
            self.instance.student if self.instance else None,
        )
        program_level = attrs.get(
            'program_level',
            self.instance.program_level if self.instance else None,
        )

        if academic_year and not academic_year.is_active:
            raise serializers.ValidationError({
                'academic_year': "Cette année académique est inactive.",
            })

        if program_level and not program_level.is_active:
            raise serializers.ValidationError({
                'program_level': "Cette combinaison filière/niveau est inactive.",
            })

        if student and academic_year:
            qs = Enrollment.objects.filter(
                student=student,
                academic_year=academic_year,
            )
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({
                    'student': (
                        "Cet étudiant est déjà inscrit pour cette "
                        "année académique."
                    ),
                })

        if enrollment_date and academic_year:
            if not (
                academic_year.start_date
                <= enrollment_date
                <= academic_year.end_date
            ):
                raise serializers.ValidationError({
                    'enrollment_date': (
                        "La date d'inscription doit être comprise dans "
                        "l'année académique."
                    ),
                })

        if self.instance and self.instance.status == Enrollment.Status.CANCELLED:
            raise serializers.ValidationError(
                "Une inscription annulée ne peut pas être modifiée."
            )

        return attrs

    def create(self, validated_data):
        import uuid as _uuid
        from django.utils import timezone

        if not validated_data.get('reference'):
            year = timezone.now().year
            validated_data['reference'] = (
                f"INS-{year}-{_uuid.uuid4().hex[:10].upper()}"
            )

        return super().create(validated_data)
