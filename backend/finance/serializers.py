
from rest_framework import serializers

from .models import (
    FeeCategory,
    FeeStructure,
    Scholarship,
    StudentFee,
    StudentScholarship,
)


class FeeCategorySerializer(serializers.ModelSerializer):
    fee_structure_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = FeeCategory
        fields = [
            'id',
            'code',
            'name',
            'description',
            'is_tuition',
            'is_active',
            'fee_structure_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate(self, attrs):
        is_tuition = attrs.get(
            'is_tuition',
            self.instance.is_tuition if self.instance else False,
        )

        if is_tuition:
            qs = FeeCategory.objects.filter(is_tuition=True)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({
                    'is_tuition': (
                        "Une seule catégorie peut être déclarée "
                        "comme frais de scolarité."
                    ),
                })

        return attrs


class FeeStructureSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(
        source='category.name',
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

    class Meta:
        model = FeeStructure
        fields = [
            'id',
            'category',
            'category_name',
            'academic_year',
            'academic_year_name',
            'program_level',
            'program_name',
            'level_name',
            'amount',
            'description',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError(
                "Le montant doit être supérieur à zéro."
            )
        return value


class StudentFeeSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    is_tuition = serializers.BooleanField(source='category.is_tuition', read_only=True)
    enrollment_reference = serializers.CharField(
        source='enrollment.reference',
        read_only=True,
    )
    student_matricule = serializers.CharField(
        source='enrollment.student.matricule',
        read_only=True,
    )
    student_name = serializers.CharField(
        source='enrollment.student.full_name',
        read_only=True,
    )
    academic_year = serializers.CharField(
        source='enrollment.academic_year.name',
        read_only=True,
    )
    paid_amount = serializers.SerializerMethodField()
    remaining_amount = serializers.SerializerMethodField()

    class Meta:
        model = StudentFee
        fields = [
            'id',
            'reference',
            'enrollment',
            'enrollment_reference',
            'student_matricule',
            'student_name',
            'academic_year',
            'category',
            'category_name',
            'is_tuition',
            'fee_structure',
            'source',
            'label',
            'initial_amount',
            'discount_amount',
            'net_amount',
            'paid_amount',
            'remaining_amount',
            'status',
            'notes',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'reference',
            'fee_structure',
            'net_amount',
            'status',
            'source',
            'created_at',
            'updated_at',
        ]
        # Le libellé est facultatif : vide, le nom de la catégorie est repris
        # (voir create / update ci-dessous). Sans cette option, DRF refuse
        # une chaîne vide alors que l'interface l'annonce comme facultative.
        extra_kwargs = {
            'label': {'required': False, 'allow_blank': True},
        }

    def get_paid_amount(self, obj) -> int:
        paid_total = getattr(obj, 'paid_total', None)
        if paid_total is not None:
            return paid_total
        from payments.services import paid_for_fee

        return paid_for_fee(obj)

    def get_remaining_amount(self, obj) -> int:
        if obj.status == StudentFee.Status.CANCELLED:
            return 0
        paid_total = getattr(obj, 'paid_total', None)
        if paid_total is not None:
            return max(0, obj.net_amount - paid_total)
        from payments.services import remaining_for_fee

        return remaining_for_fee(obj)

    def validate(self, attrs):
        if self.instance is None:
            if not attrs.get('enrollment'):
                raise serializers.ValidationError({
                    'enrollment': "L'inscription est obligatoire.",
                })
            if not attrs.get('category'):
                raise serializers.ValidationError({
                    'category': "La catégorie est obligatoire.",
                })
        else:
            # Un frais déjà créé ne peut plus changer de dossier ni de
            # catégorie : cela réaffecterait des paiements existants.
            for field in ('enrollment', 'category'):
                new_value = attrs.get(field)
                if new_value is not None and new_value != getattr(
                    self.instance, field,
                ):
                    raise serializers.ValidationError({
                        field: "Ce champ ne peut plus être modifié.",
                    })

        initial = attrs.get(
            'initial_amount',
            self.instance.initial_amount if self.instance else None,
        )
        discount = attrs.get(
            'discount_amount',
            self.instance.discount_amount if self.instance else 0,
        )

        if initial is not None and initial <= 0:
            raise serializers.ValidationError({
                'initial_amount': "Le montant doit être positif.",
            })

        if initial is not None and discount is not None:
            if discount > initial:
                raise serializers.ValidationError({
                    'discount_amount': (
                        "La réduction ne peut pas dépasser le montant initial."
                    ),
                })
            if initial - discount <= 0:
                raise serializers.ValidationError({
                    'discount_amount': (
                        "Le montant net doit rester strictement positif."
                    ),
                })

        return attrs

    def create(self, validated_data):
        from .services import _unique_fee_reference

        validated_data['reference'] = _unique_fee_reference()
        validated_data['source'] = StudentFee.Source.MANUAL

        initial = validated_data['initial_amount']
        discount = validated_data.get('discount_amount', 0)
        validated_data['net_amount'] = initial - discount

        label = (validated_data.get('label') or '').strip()
        validated_data['label'] = label or validated_data['category'].name

        return super().create(validated_data)

    def update(self, instance, validated_data):
        # Le montant net est toujours recalculé : il n'est jamais fourni
        # par le client (read-only) et doit rester cohérent avec le
        # montant initial et la réduction.
        initial = validated_data.get(
            'initial_amount', instance.initial_amount,
        )
        discount = validated_data.get(
            'discount_amount', instance.discount_amount,
        )
        validated_data['net_amount'] = initial - discount

        if 'label' in validated_data:
            label = (validated_data.get('label') or '').strip()
            validated_data['label'] = label or instance.category.name

        return super().update(instance, validated_data)


class FinanceDashboardSerializer(serializers.Serializer):
    """Agrégats du tableau de bord financier."""

    total_due = serializers.IntegerField()
    total_paid = serializers.IntegerField()
    total_remaining = serializers.IntegerField()
    payment_percent = serializers.FloatField()
    fees_by_status_amount = serializers.DictField(
        child=serializers.IntegerField(),
    )
    fees_by_status_count = serializers.DictField(
        child=serializers.IntegerField(),
    )


class ScholarshipSerializer(serializers.ModelSerializer):
    assignment_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Scholarship
        fields = [
            'id',
            'code',
            'name',
            'percentage',
            'description',
            'is_active',
            'assignment_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_percentage(self, value):
        if value not in (50, 70):
            raise serializers.ValidationError(
                "Seules les bourses de 50 % et 70 % sont autorisées."
            )
        return value


class StudentScholarshipSerializer(serializers.ModelSerializer):
    scholarship_name = serializers.CharField(
        source='scholarship.name',
        read_only=True,
    )
    percentage = serializers.IntegerField(
        source='scholarship.percentage',
        read_only=True,
    )
    enrollment_reference = serializers.CharField(
        source='enrollment.reference',
        read_only=True,
    )
    student_matricule = serializers.CharField(
        source='enrollment.student.matricule',
        read_only=True,
    )
    student_name = serializers.CharField(
        source='enrollment.student.full_name',
        read_only=True,
    )

    class Meta:
        model = StudentScholarship
        fields = [
            'id',
            'enrollment',
            'enrollment_reference',
            'student_matricule',
            'student_name',
            'scholarship',
            'scholarship_name',
            'percentage',
            'status',
            'approved_at',
            'notes',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'status',
            'approved_at',
            'created_at',
            'updated_at',
        ]

    def validate(self, attrs):
        enrollment = attrs.get(
            'enrollment',
            self.instance.enrollment if self.instance else None,
        )

        if self.instance is None and enrollment is not None:
            active = enrollment.scholarships.filter(
                status__in=[
                    StudentScholarship.Status.PENDING,
                    StudentScholarship.Status.APPROVED,
                ],
            )
            if active.exists():
                raise serializers.ValidationError({
                    'enrollment': (
                        "Cette inscription possède déjà une bourse "
                        "en attente ou approuvée."
                    ),
                })

        return attrs
