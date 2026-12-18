
from django.contrib.auth import password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from students.models import Parent, Student

from .models import User


class RoleChoiceSerializer(serializers.Serializer):
    pass


class LoginSerializer(TokenObtainPairSerializer):
    """
    Connexion par e-mail + mot de passe.

    Le jeton embarque le rôle afin que le frontend puisse orienter
    l'utilisateur ; l'autorisation reste toujours vérifiée côté serveur.
    """

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token['role'] = user.role
        token['email'] = user.email
        token['first_name'] = user.first_name
        token['last_name'] = user.last_name
        return token

    def validate(self, attrs):
        data = super().validate(attrs)
        data['user'] = UserSerializer(self.user, context=self.context).data
        return data


class LogoutSerializer(serializers.Serializer):
    """Déconnexion : jeton de rafraîchissement à révoquer."""

    refresh = serializers.CharField(
        help_text="Refresh token JWT à ajouter à la liste de révocation.",
    )


class UserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(
        write_only=True,
        required=False,
        allow_blank=False,
        style={'input_type': 'password'},
        min_length=8,
    )

    student = serializers.UUIDField(
        source='student_profile.id',
        read_only=True,
    )
    parent = serializers.UUIDField(
        source='parent_profile.id',
        read_only=True,
    )

    class Meta:
        model = User
        fields = [
            'id',
            'email',
            'first_name',
            'last_name',
            'role',
            'phone',
            'is_active',
            'password',
            'student',
            'parent',
            'last_login',
            'date_joined',
        ]
        read_only_fields = ['id', 'last_login', 'date_joined']

    def validate_role(self, value):
        if self.instance and self.instance.is_superuser:
            # Le rôle du compte superadmin ne peut être rétrogradé.
            if value != User.Roles.SUPERADMIN:
                raise serializers.ValidationError(
                    "Le rôle du superadministrateur est figé."
                )
        return value

    def validate_password(self, value):
        try:
            password_validation.validate_password(value, self.instance)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                list(exc.messages),
            ) from exc
        return value

    def validate(self, attrs):
        email = attrs.get(
            'email',
            self.instance.email if self.instance else None,
        )

        if not self.instance and not attrs.get('password'):
            raise serializers.ValidationError({
                'password': "Le mot de passe est obligatoire.",
            })

        if email:
            attrs['email'] = email.lower()

        return attrs

    def create(self, validated_data):
        password = validated_data.pop('password', None)
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        return user

    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)

        for attr, value in validated_data.items():
            setattr(instance, attr, value)

        if password:
            instance.set_password(password)

        instance.save()
        return instance


class MeSerializer(serializers.ModelSerializer):
    """Profil de l'utilisateur connecté."""

    student = serializers.SerializerMethodField()
    parent = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'email',
            'first_name',
            'last_name',
            'role',
            'phone',
            'is_active',
            'student',
            'parent',
            'last_login',
            'date_joined',
        ]
        read_only_fields = fields

    def get_student(self, obj) -> dict | None:
        profile = getattr(obj, 'student_profile', None)
        if profile is None:
            return None
        return {
            'id': str(profile.id),
            'matricule': profile.matricule,
            'full_name': profile.get_full_name()
            if hasattr(profile, 'get_full_name')
            else f"{profile.last_name} {profile.first_name}",
        }

    def get_parent(self, obj) -> dict | None:
        profile = getattr(obj, 'parent_profile', None)
        if profile is None:
            return None
        return {
            'id': str(profile.id),
            'full_name': f"{profile.last_name} {profile.first_name}",
        }


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate_current_password(self, value):
        if not self.context['request'].user.check_password(value):
            raise serializers.ValidationError(
                "Le mot de passe actuel est incorrect."
            )
        return value

    def validate_new_password(self, value):
        try:
            password_validation.validate_password(
                value,
                self.context['request'].user,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def save(self, **kwargs):
        user = self.context['request'].user
        user.set_password(self.validated_data['new_password'])
        user.save(update_fields=['password'])
        return user


class LinkProfileSerializer(serializers.Serializer):
    """
    Lie un compte existant à un dossier étudiant ou parent.

    Utilisé par le SUPERADMIN après la création du dossier.
    """

    user = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
    )
    profile_type = serializers.ChoiceField(
        choices=['student', 'parent'],
    )
    profile_id = serializers.UUIDField()

    def validate(self, attrs):
        user = attrs['user']
        profile_type = attrs['profile_type']
        profile_id = attrs['profile_id']

        if profile_type == 'student':
            try:
                profile = Student.objects.get(pk=profile_id)
            except Student.DoesNotExist:
                raise serializers.ValidationError({
                    'profile_id': "Dossier étudiant introuvable.",
                })

            if profile.user_id and profile.user_id != user.id:
                raise serializers.ValidationError({
                    'user': "Ce dossier étudiant est déjà lié à un compte.",
                })

            if Parent.objects.filter(user=user).exists():
                raise serializers.ValidationError({
                    'user': "Ce compte est déjà lié à un dossier parent.",
                })

            attrs['profile'] = profile

        else:
            try:
                profile = Parent.objects.get(pk=profile_id)
            except Parent.DoesNotExist:
                raise serializers.ValidationError({
                    'profile_id': "Dossier parent introuvable.",
                })

            if profile.user_id and profile.user_id != user.id:
                raise serializers.ValidationError({
                    'user': "Ce dossier parent est déjà lié à un compte.",
                })

            attrs['profile'] = profile

        return attrs
