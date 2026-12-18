
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin
from notifications.models import Notification
from notifications.services import notify


class NotificationTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def _seed(self, user, count=3, unread=True):
        for index in range(count):
            Notification.objects.create(
                recipient=user,
                kind='GENERAL',
                title=f'Notification {index}',
                message='Message de test',
                is_read=not unread,
            )

    def test_user_only_sees_own_notifications(self):
        self._seed(self.users['PARENT'], 3)
        self._seed(self.users['COMPTABLE'], 2)

        self.auth_role('PARENT')
        response = self.client.get('/api/v1/notifications/')
        self.assertEqual(response.data['count'], 3)

    def test_unread_count_and_mark_read(self):
        user = self.users['PARENT']
        self._seed(user, 3)

        self.auth_role('PARENT')
        response = self.client.get('/api/v1/notifications/unread_count/')
        self.assertEqual(response.data['unread'], 3)

        notification = Notification.objects.filter(recipient=user).first()
        response = self.client.post(
            f'/api/v1/notifications/{notification.id}/mark-read/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['is_read'])

        response = self.client.get('/api/v1/notifications/unread_count/')
        self.assertEqual(response.data['unread'], 2)

    def test_mark_all_read(self):
        self._seed(self.users['PARENT'], 4)
        self.auth_role('PARENT')
        response = self.client.post(
            '/api/v1/notifications/mark-all-read/',
            {},
            format='json',
        )
        self.assertEqual(response.data['updated'], 4)

    def test_cannot_mark_other_users_notification(self):
        self._seed(self.users['COMPTABLE'], 1)
        other = Notification.objects.filter(
            recipient=self.users['COMPTABLE'],
        ).first()

        self.auth_role('PARENT')
        response = self.client.post(
            f'/api/v1/notifications/{other.id}/mark-read/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_notify_ignores_inactive_users(self):
        inactive = self.users['SCOLARITE']
        inactive.is_active = False
        inactive.save(update_fields=['is_active'])

        created = notify(
            [inactive],
            'GENERAL',
            'Titre',
            'Message',
        )
        self.assertEqual(created, [])


class AuditTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_audit_readable_by_directeur(self):
        self.auth_role('DIRECTEUR')
        response = self.client.get('/api/v1/audit-logs/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_audit_forbidden_to_comptable(self):
        self.auth_role('COMPTABLE')
        response = self.client.get('/api/v1/audit-logs/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_audit_is_read_only(self):
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            '/api/v1/audit-logs/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

    def test_login_is_audited(self):
        from django.contrib.auth import get_user_model

        User = get_user_model()
        self.client.post(
            '/api/v1/auth/login/',
            {
                'email': self.users['COMPTABLE'].email,
                'password': 'Demo-Prov-2026!',
            },
            format='json',
        )
        from audit.models import AuditLog

        self.assertTrue(
            AuditLog.objects.filter(action='LOGIN').exists(),
            "Chaque connexion doit être journalisée.",
        )
