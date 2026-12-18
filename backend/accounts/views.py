
from django.contrib.auth import get_user_model
from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from audit.services import log_action

from .permissions import ADMIN_ROLES, HasRole
from .serializers import (
    ChangePasswordSerializer,
    LinkProfileSerializer,
    LoginSerializer,
    LogoutSerializer,
    MeSerializer,
    UserSerializer,
)

User = get_user_model()


class LoginView(APIView):
    """Authentification par e-mail et mot de passe (JWT)."""

    permission_classes = []
    authentication_classes = []
    serializer_class = LoginSerializer
    # Protection force brute : au plus `DEFAULT_THROTTLE_RATES['login']`
    # tentatives par minute et par adresse IP sur cet endpoint.
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    @extend_schema(request=LoginSerializer, tags=['Authentification'])
    def post(self, request):
        serializer = LoginSerializer(
            data=request.data,
            context={'request': request},
        )

        try:
            serializer.is_valid(raise_exception=True)
        except (TokenError, AuthenticationFailed):
            # Identifiants invalides ou compte inactif : réponse uniforme
            # (aucune fuite d'information sur l'existence du compte).
            # DRF coercerait AuthenticationFailed en 403 faute
            # d'en-tête d'authentification sur cet endpoint public.
            return Response(
                {'error': {
                    'code': 'invalid_credentials',
                    'detail': "E-mail ou mot de passe incorrect.",
                }},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        data = serializer.validated_data

        log_action(
            request=request,
            user=serializer.user,
            action='LOGIN',
            entity='User',
            entity_id=serializer.user.id,
            summary=f"Connexion de {serializer.user.email}",
        )

        return Response(data, status=status.HTTP_200_OK)


class LogoutView(APIView):
    """Déconnexion : révoque le refresh token côté serveur (blacklist)."""

    permission_classes = [IsAuthenticated]
    serializer_class = LogoutSerializer

    @extend_schema(
        request=LogoutSerializer,
        responses={200: None},
        tags=['Authentification'],
    )
    def post(self, request):
        serializer = LogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            token = RefreshToken(serializer.validated_data['refresh'])
        except TokenError:
            token = None

        # Jeton invalide, déjà révoqué ou appartenant à un autre compte :
        # même réponse uniforme, sans indice exploitable.
        if token is None or str(token['user_id']) != str(request.user.id):
            return Response(
                {'error': {
                    'code': 'invalid_token',
                    'detail': (
                        "Jeton de rafraîchissement invalide ou déjà révoqué."
                    ),
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            token.blacklist()
        except TokenError:
            pass

        log_action(
            request=request,
            action='LOGOUT',
            entity='User',
            entity_id=request.user.id,
            summary=f"Déconnexion de {request.user.email}",
        )

        return Response(
            {'detail': "Déconnexion effectuée."},
            status=status.HTTP_200_OK,
        )


class MeView(APIView):
    """Profil de l'utilisateur connecté."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=MeSerializer, tags=['Comptes'])
    def get(self, request):
        return Response(MeSerializer(request.user).data)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        request=ChangePasswordSerializer,
        responses={200: None},
        tags=['Comptes'],
    )
    def post(self, request):
        serializer = ChangePasswordSerializer(
            data=request.data,
            context={'request': request},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()

        log_action(
            request=request,
            action='UPDATE',
            entity='User',
            entity_id=request.user.id,
            summary="Changement de mot de passe",
        )

        return Response({'detail': "Mot de passe mis à jour."})


class UserViewSet(viewsets.ModelViewSet):
    """
    Administration des comptes (SUPERADMIN uniquement).

    La suppression désactive le compte afin de préserver l'historique
    financier et l'audit.
    """

    serializer_class = UserSerializer
    permission_classes = [HasRole(*ADMIN_ROLES)]
    http_method_names = ['get', 'post', 'patch', 'put', 'delete', 'head']
    search_fields = ['email', 'first_name', 'last_name', 'phone']
    filterset_fields = ['role', 'is_active']
    ordering_fields = ['email', 'date_joined', 'last_login']
    ordering = ['email']
    queryset = User.objects.all()

    def get_queryset(self):
        qs = super().get_queryset()
        search = self.request.query_params.get('search', '').strip()
        if search:
            qs = qs.filter(
                Q(email__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
            )
        return qs

    def perform_create(self, serializer):
        user = serializer.save()
        log_action(
            request=self.request,
            action='CREATE',
            entity='User',
            entity_id=user.id,
            summary=f"Création du compte {user.email} ({user.role})",
        )

    def perform_update(self, serializer):
        before = {
            'role': serializer.instance.role,
            'is_active': serializer.instance.is_active,
            'email': serializer.instance.email,
        }
        user = serializer.save()
        after = {
            'role': user.role,
            'is_active': user.is_active,
            'email': user.email,
        }
        changes = {
            key: {'before': before[key], 'after': after[key]}
            for key in before
            if before[key] != after[key]
        }
        log_action(
            request=self.request,
            action='UPDATE',
            entity='User',
            entity_id=user.id,
            summary=f"Modification du compte {user.email}",
            changes=changes,
        )

    def destroy(self, request, *args, **kwargs):
        user = self.get_object()

        if user.pk == request.user.pk:
            return Response(
                {'error': {
                    'code': 'self_deactivation',
                    'detail': "Vous ne pouvez pas désactiver votre propre compte.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if user.is_superuser and not request.user.is_superuser:
            return Response(
                {'error': {
                    'code': 'protected_account',
                    'detail': "Ce compte ne peut pas être désactivé.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        user.is_active = False
        user.save(update_fields=['is_active'])

        log_action(
            request=request,
            action='DELETE',
            entity='User',
            entity_id=user.id,
            summary=f"Désactivation du compte {user.email}",
        )

        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='reactivate')
    def reactivate(self, request, pk=None):
        user = self.get_object()
        user.is_active = True
        user.save(update_fields=['is_active'])

        log_action(
            request=request,
            action='UPDATE',
            entity='User',
            entity_id=user.id,
            summary=f"Réactivation du compte {user.email}",
        )

        return Response(UserSerializer(user).data)

    @action(
        detail=False,
        methods=['get'],
        url_path='stats',
    )
    def stats(self, request):
        """
        Statistiques de supervision des comptes (dashboard admin) :
        totaux, répartition par rôle, comptes actifs/désactivés,
        comptes créés sur les 30 derniers jours.
        """
        from datetime import timedelta

        from django.db.models import Count
        from django.utils import timezone

        users = User.objects.all()
        recent_limit = timezone.now() - timedelta(days=30)

        role_rows = users.values('role').annotate(total=Count('id'))
        by_role = {row['role']: row['total'] for row in role_rows}

        return Response({
            'users_total': users.count(),
            'by_role': by_role,
            'active': users.filter(is_active=True).count(),
            'inactive': users.filter(is_active=False).count(),
            'recent': users.filter(date_joined__gte=recent_limit).count(),
            'students': by_role.get('ETUDIANT', 0),
            'parents': by_role.get('PARENT', 0),
            'staff': sum(
                by_role.get(role, 0)
                for role in ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE',
                             'SCOLARITE')
            ),
            'generated_at': timezone.now().isoformat(),
        })

    @action(
        detail=False,
        methods=['post'],
        url_path='link-profile',
        permission_classes=[HasRole(*ADMIN_ROLES)],
    )
    def link_profile(self, request):
        """Lie un compte à un dossier étudiant ou parent existant."""
        serializer = LinkProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        profile = data['profile']
        user = data['user']
        profile.user = user
        profile.save(update_fields=['user', 'updated_at'])

        log_action(
            request=request,
            action='UPDATE',
            entity='User',
            entity_id=user.id,
            summary=(
                f"Liaison du compte {user.email} au dossier "
                f"{data['profile_type']} {profile.id}"
            ),
        )

        return Response(
            {
                'detail': "Compte lié au dossier.",
                'profile_type': data['profile_type'],
                'profile_id': str(profile.id),
            },
            status=status.HTTP_200_OK,
        )
