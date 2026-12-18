
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework.throttling import ScopedRateThrottle, UserRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken
from unittest import mock

from config.factories import build_scenario

User = get_user_model()


class AuthenticationTests(APITestCase):
    """Connexion JWT et profil utilisateur."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_login_returns_jwt_and_role(self):
        response = self.client.post(
            '/api/v1/auth/login/',
            {
                'email': self.users['COMPTABLE'].email,
                'password': 'Demo-Prov-2026!',
            },
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('access', response.data)
        self.assertIn('refresh', response.data)
        self.assertEqual(response.data['user']['role'], 'COMPTABLE')

    def test_login_with_wrong_password_fails(self):
        response = self.client.post(
            '/api/v1/auth/login/',
            {
                'email': self.users['COMPTABLE'].email,
                'password': 'mauvais-mot-de-passe',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_me_requires_authentication(self):
        response = self.client.get('/api/v1/accounts/me/')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_me_returns_profile(self):
        self.client.credentials(
            HTTP_AUTHORIZATION='Bearer ' + self._token('DIRECTEUR'),
        )
        response = self.client.get('/api/v1/accounts/me/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['role'], 'DIRECTEUR')

    def test_user_management_forbidden_to_non_admin(self):
        self.client.credentials(
            HTTP_AUTHORIZATION='Bearer ' + self._token('DIRECTEUR'),
        )
        response = self.client.get('/api/v1/accounts/users/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_superuser_can_list_users(self):
        admin = User.objects.create_superuser(
            email='root@local.test',
            password='Root-Pass-2026!',
        )
        self.client.credentials(
            HTTP_AUTHORIZATION='Bearer ' + self._token_user(admin),
        )
        response = self.client.get('/api/v1/accounts/users/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(response.data['count'], 7)

    def test_deactivation_via_api(self):
        admin = User.objects.create_superuser(
            email='root2@local.test',
            password='Root-Pass-2026!',
        )
        target = User.objects.create_user(
            email='cible@local.test',
            password='Secret-2026!',
            role='SCOLARITE',
        )

        self.client.credentials(
            HTTP_AUTHORIZATION='Bearer ' + self._token_user(admin),
        )
        response = self.client.delete(
            f'/api/v1/accounts/users/{target.id}/',
        )
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        target.refresh_from_db()
        self.assertFalse(target.is_active)

    def test_role_permissions_isolated(self):
        """Un COMPTABLE ne peut pas créer un étudiant."""
        self.client.credentials(
            HTTP_AUTHORIZATION='Bearer ' + self._token('COMPTABLE'),
        )
        response = self.client.post(
            '/api/v1/students/',
            {
                'last_name': 'TEST',
                'first_name': 'Intrus',
                'date_of_birth': '2004-01-01',
                'place_of_birth': 'Porto-Novo',
                'gender': 'M',
                'address': 'Adresse',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def _token(self, role):
        return self._token_user(self.users[role])

    def _token_user(self, user):
        from rest_framework_simplejwt.tokens import RefreshToken

        return str(RefreshToken.for_user(user).access_token)


class LoginThrottleTests(APITestCase):
    """Limitation des tentatives de connexion (protection force brute)."""

    def setUp(self):
        # Le throttle s'appuie sur le cache : on repart d'un état propre
        # pour ne pas dépendre des tests précédents.
        cache.clear()

    def tearDown(self):
        cache.clear()

    @mock.patch.object(
        ScopedRateThrottle,
        'get_rate',
        return_value='3/min',
    )
    def test_login_is_rate_limited_after_three_attempts(self, _mock_rate):
        """4e tentative en moins d'une minute → 429 au format uniforme."""
        url = '/api/v1/auth/login/'
        payload = {
            'email': 'inconnu@demo.echeancierpro.local',
            'password': 'mauvais-mot-de-passe',
        }

        for _ in range(3):
            response = self.client.post(url, payload, format='json')
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

        response = self.client.post(url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(response.data['error']['code'], 'rate_limited')
        self.assertIn('Réessayez dans', response.data['error']['detail'])


class LogoutTests(APITestCase):
    """SEC-04 : la déconnexion révoque réellement le refresh token."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.url = '/api/v1/auth/logout/'

    def _login(self):
        response = self.client.post(
            '/api/v1/auth/login/',
            {
                'email': self.users['COMPTABLE'].email,
                'password': 'Demo-Prov-2026!',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.client.credentials(
            HTTP_AUTHORIZATION='Bearer ' + response.data['access'],
        )
        return response.data['refresh']

    def test_logout_blacklists_refresh_token(self):
        refresh = self._login()
        response = self.client.post(
            self.url, {'refresh': refresh}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # Le refresh révoqué ne peut plus régénérer d'accès.
        self.client.credentials()
        response = self.client.post(
            '/api/v1/auth/refresh/', {'refresh': refresh}, format='json',
        )
        self.assertEqual(
            response.status_code, status.HTTP_401_UNAUTHORIZED,
        )

    def test_logout_requires_authentication(self):
        response = self.client.post(self.url, {'refresh': 'x'}, format='json')
        self.assertEqual(
            response.status_code, status.HTTP_401_UNAUTHORIZED,
        )

    def test_logout_rejects_foreign_refresh_token(self):
        foreign = self._login()
        self.client.credentials(
            HTTP_AUTHORIZATION='Bearer ' + str(
                RefreshToken.for_user(self.users['DIRECTEUR']).access_token,
            ),
        )
        response = self.client.post(
            self.url, {'refresh': foreign}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        # Le jeton d'autrui n'a pas été révoqué.
        self.client.credentials()
        check = self.client.post(
            '/api/v1/auth/refresh/', {'refresh': foreign}, format='json',
        )
        self.assertEqual(check.status_code, status.HTTP_200_OK)

    def test_logout_is_audited(self):
        from audit.models import AuditLog

        refresh = self._login()
        self.client.post(self.url, {'refresh': refresh}, format='json')
        self.assertTrue(AuditLog.objects.filter(action='LOGOUT').exists())


class ApiDocsPermissionTests(APITestCase):
    """SEC-05 : schéma OpenAPI et Swagger réservés à la direction."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def _auth(self, role):
        token = str(
            RefreshToken.for_user(self.users[role]).access_token,
        )
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def test_anonymous_cannot_access_schema_or_docs(self):
        for url in ('/api/schema/', '/api/docs/'):
            response = self.client.get(url)
            self.assertIn(
                response.status_code,
                (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
            )

    def test_directeur_can_access_schema_and_docs(self):
        self._auth('DIRECTEUR')
        self.assertEqual(
            self.client.get('/api/schema/').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            self.client.get('/api/docs/').status_code,
            status.HTTP_200_OK,
        )

    def test_non_direction_roles_are_forbidden(self):
        for role in ('COMPTABLE', 'SCOLARITE', 'PARENT', 'ETUDIANT'):
            self._auth(role)
            response = self.client.get('/api/schema/')
            self.assertEqual(
                response.status_code, status.HTTP_403_FORBIDDEN,
                msg=f'rôle {role}',
            )


class GlobalThrottleTests(APITestCase):
    """SEC-07 : une rafale authentifiée est limitée (429)."""

    def setUp(self):
        cache.clear()
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        token = str(
            RefreshToken.for_user(self.users['COMPTABLE']).access_token,
        )
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def tearDown(self):
        cache.clear()

    @mock.patch.object(UserRateThrottle, 'get_rate', return_value='3/min')
    def test_authenticated_burst_is_rate_limited(self, _mock_rate):
        url = '/api/v1/fee-categories/'
        for _ in range(3):
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)

        response = self.client.get(url)
        self.assertEqual(
            response.status_code, status.HTTP_429_TOO_MANY_REQUESTS,
        )
        self.assertEqual(response.data['error']['code'], 'rate_limited')


class AccountStatsTests(APITestCase):
    """Statistiques de supervision des comptes (endpoint #3)."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def _auth(self, role):
        from rest_framework_simplejwt.tokens import RefreshToken

        token = str(RefreshToken.for_user(self.users[role]).access_token)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def test_admin_gets_stats(self):
        self._auth('SUPERADMIN')
        response = self.client.get('/api/v1/accounts/users/stats/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['users_total'], 6)
        self.assertEqual(response.data['by_role']['ETUDIANT'], 1)
        self.assertEqual(response.data['by_role']['PARENT'], 1)
        self.assertEqual(response.data['students'], 1)
        self.assertEqual(response.data['parents'], 1)
        self.assertGreaterEqual(response.data['active'], 6)

    def test_stats_forbidden_to_directeur(self):
        """La supervision des comptes reste réservée à l'admin."""
        self._auth('DIRECTEUR')
        response = self.client.get('/api/v1/accounts/users/stats/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_stats_requires_authentication(self):
        response = self.client.get('/api/v1/accounts/users/stats/')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
