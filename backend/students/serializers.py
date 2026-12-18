
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Parent, Student, StudentParent

User = get_user_model()


class StudentParentSerializer(serializers.ModelSerializer):
    """Relation étudiant / parent."""

    parent_name = serializers.CharField(
        source='parent.full_name',
        read_only=True,
    )
    student_name = serializers.CharField(
        source='student.full_name',
        read_only=True,
    )
    parent = serializers.PrimaryKeyRelatedField(queryset=Parent.objects.all())
    student = serializers.PrimaryKeyRelatedField(queryset=Student.objects.all())

    class Meta:
        model = StudentParent
        fields = [
            'id',
            'student',
            'parent',
            'parent_name',
            'student_name',
            'relationship',
            'is_primary',
            'is_legal_guardian',
            'receives_notifications',
            'can_view_finances',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate(self, attrs):
        is_primary = attrs.get(
            'is_primary',
            self.instance.is_primary if self.instance else False,
        )
        student = attrs.get(
            'student',
            self.instance.student if self.instance else None,
        )
        parent = attrs.get(
            'parent',
            self.instance.parent if self.instance else None,
        )
        relationship = attrs.get(
            'relationship',
            self.instance.relationship if self.instance else None,
        )

        if is_primary and relationship == StudentParent.Relationship.OTHER:
            raise serializers.ValidationError({
                'relationship': (
                    "Un parent principal ne peut pas être de catégorie "
                    "'Autre'."
                ),
            })

        # Un seul parent principal par étudiant.
        if is_primary and student:
            others = StudentParent.objects.filter(
                student=student,
                is_primary=True,
            )
            if self.instance:
                others = others.exclude(pk=self.instance.pk)
            if others.exists():
                raise serializers.ValidationError({
                    'is_primary': (
                        "Cet étudiant a déjà un parent principal."
                    ),
                })

        return attrs


class ParentSerializer(serializers.ModelSerializer):
    children = serializers.SerializerMethodField()
    account_email = serializers.EmailField(
        source='user.email',
        read_only=True,
    )

    class Meta:
        model = Parent
        fields = [
            'id',
            'user',
            'account_email',
            'last_name',
            'first_name',
            'other_names',
            'email',
            'phone',
            'secondary_phone',
            'address',
            'is_active',
            'children',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'user', 'created_at', 'updated_at']

    def get_children(self, obj) -> list:
        # Les liens (et leur étudiant) sont chargés en amont par
        # `prefetch_related` dans ParentViewSet.get_queryset.
        links = obj.student_links.all()
        return [
            {
                'id': str(link.student_id),
                'matricule': link.student.matricule,
                'full_name': link.student.full_name,
                'relationship': link.relationship,
                'is_primary': link.is_primary,
                'can_view_finances': link.can_view_finances,
                'receives_notifications': link.receives_notifications,
                'link_id': str(link.id),
            }
            for link in links
        ]

    def validate(self, attrs):
        if not self.instance:
            email = attrs.get('email') or None
            phone = attrs.get('phone')
            if not phone:
                raise serializers.ValidationError({
                    'phone': "Le téléphone est obligatoire.",
                })
            if email and Parent.objects.filter(email=email).exists():
                raise serializers.ValidationError({
                    'email': "Un parent possède déjà cette adresse e-mail.",
                })
        return attrs

    def create(self, validated_data):
        parent = Parent.objects.create(**validated_data)

        account = self.context.get('account')
        if account:
            parent.user = account
            parent.save(update_fields=['user', 'updated_at'])

        return parent


class StudentSerializer(serializers.ModelSerializer):
    parents = serializers.SerializerMethodField()
    photo_url = serializers.SerializerMethodField()
    enrollment_count = serializers.IntegerField(read_only=True, default=0)
    account_email = serializers.EmailField(
        source='user.email',
        read_only=True,
    )

    # Généré automatiquement s'il n'est pas fourni.
    matricule = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=30,
    )

    class Meta:
        model = Student
        fields = [
            'id',
            'matricule',
            'user',
            'account_email',
            'last_name',
            'first_name',
            'other_names',
            'date_of_birth',
            'place_of_birth',
            'gender',
            'email',
            'phone',
            'address',
            'photo',
            'photo_url',
            'status',
            'parents',
            'enrollment_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'user', 'created_at', 'updated_at']

    def get_photo_url(self, obj) -> str | None:
        if not obj.photo:
            return None
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.photo.url)
        return obj.photo.url

    def get_parents(self, obj) -> list:
        links = obj.parent_links.select_related('parent').all()
        return [
            {
                'id': str(link.parent_id),
                'full_name': link.parent.full_name,
                'phone': link.parent.phone,
                'relationship': link.relationship,
                'is_primary': link.is_primary,
                'can_view_finances': link.can_view_finances,
                'receives_notifications': link.receives_notifications,
                'link_id': str(link.id),
            }
            for link in links
        ]

    def validate_matricule(self, value):
        value = value.strip().upper()
        qs = Student.objects.filter(matricule__iexact=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError(
                "Ce matricule est déjà utilisé."
            )
        return value

    def validate_date_of_birth(self, value):
        import datetime as dt

        if value > dt.date.today():
            raise serializers.ValidationError(
                "La date de naissance ne peut pas être dans le futur."
            )
        if value.year < dt.date.today().year - 80:
            raise serializers.ValidationError(
                "Date de naissance invalide."
            )
        return value

    def create(self, validated_data):
        if not validated_data.get('matricule'):
            validated_data['matricule'] = generate_matricule()

        student = Student.objects.create(**validated_data)

        account = self.context.get('account')
        if account:
            student.user = account
            student.save(update_fields=['user', 'updated_at'])

        return student


def generate_matricule():
    """Matricule unique de type ETU-AAAA-0001."""
    import datetime as dt

    year = dt.date.today().year
    prefix = f"ETU-{year}-"

    last = (
        Student.objects.filter(matricule__startswith=prefix)
        .order_by('-matricule')
        .values_list('matricule', flat=True)
        .first()
    )

    sequence = 1
    if last:
        tail = last.rsplit('-', 1)[-1]
        if tail.isdigit():
            sequence = int(tail) + 1

    candidate = f"{prefix}{sequence:04d}"
    while Student.objects.filter(matricule=candidate).exists():
        sequence += 1
        candidate = f"{prefix}{sequence:04d}"

    return candidate


class StudentAccountSerializer(serializers.Serializer):
    """Crée ou lie un compte ETUDIANT à un dossier étudiant."""

    email = serializers.EmailField()
    password = serializers.CharField(min_length=8)
    first_name = serializers.CharField(required=False, allow_blank=True)
    last_name = serializers.CharField(required=False, allow_blank=True)
    phone = serializers.CharField(required=False, allow_blank=True)

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(
                "Un compte existe déjà avec cet e-mail."
            )
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        user = User.objects.create_user(
            email=validated_data['email'],
            password=validated_data['password'],
            role=User.Roles.ETUDIANT,
            first_name=validated_data.get('first_name', ''),
            last_name=validated_data.get('last_name', ''),
            phone=validated_data.get('phone', ''),
        )
        return user


class ParentAccountSerializer(StudentAccountSerializer):
    """Crée un compte PARENT."""

    def create(self, validated_data):
        user = User.objects.create_user(
            email=validated_data['email'],
            password=validated_data['password'],
            role=User.Roles.PARENT,
            first_name=validated_data.get('first_name', ''),
            last_name=validated_data.get('last_name', ''),
            phone=validated_data.get('phone', ''),
        )
        return user


class ImportRowSerializer(serializers.Serializer):
    """Ligne du rapport d'import (aperçu ou commit)."""

    row = serializers.IntegerField()
    status = serializers.CharField()
    errors = serializers.ListField(child=serializers.CharField())
    data = serializers.DictField(required=False)


class StudentImportReportSerializer(serializers.Serializer):
    """
    Rapport d'import de dossiers étudiants.

    `created`, `skipped` et `links_created` ne sont renvoyés qu'en
    mode `commit`.
    """

    filename = serializers.CharField()
    total = serializers.IntegerField()
    valid = serializers.IntegerField()
    duplicates = serializers.IntegerField()
    errors = serializers.IntegerField()
    rows = ImportRowSerializer(many=True)
    created = serializers.IntegerField(required=False)
    skipped = serializers.IntegerField(required=False)
    links_created = serializers.IntegerField(required=False)


class StudentImportRequestSerializer(serializers.Serializer):
    """Fichier CSV / Excel soumis pour l'import."""

    file = serializers.FileField()
    mode = serializers.ChoiceField(
        choices=['preview', 'commit'],
        required=False,
        default='preview',
    )
