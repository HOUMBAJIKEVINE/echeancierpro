
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin
from django.contrib.auth import get_user_model

User = get_user_model()


class StudentCardTests(APITestCase, TokenMixin):
    """Carte numérique et vérification serveur du QR code."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']

    def _card(self):
        return self.client.get(
            f'/api/v1/student-cards/?enrollment={self.enrollment.id}'
        )

    def test_student_gets_own_card(self):
        self.auth_role('ETUDIANT')
        response = self._card()
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data['student']['matricule'],
            self.scenario['student'].matricule,
        )
        self.assertEqual(response.data['financials']['total_due'], 265000)
        self.assertTrue(response.data['qr']['image'].startswith('data:image/png'))

    def test_parent_with_finance_access_gets_card(self):
        self.auth_role('PARENT')
        response = self._card()
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_student_cannot_get_other_student_card(self):
        self.auth_role('ETUDIANT')
        other = self.scenario['enrollment2']
        response = self.client.get(
            f'/api/v1/student-cards/?enrollment={other.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def _decoded_token(self, token):
        """Décode la charge utile (base64) d'un jeton signé Django."""
        import base64
        import json

        payload = token.split(':')[0]
        payload += '=' * (-len(payload) % 4)
        return json.loads(base64.urlsafe_b64decode(payload))

    def test_qr_contains_no_financial_data(self):
        self.auth_role('ETUDIANT')
        token = self._card().data['qr']['token']

        data = self._decoded_token(token)
        # La charge utile ne contient QUE l'identifiant d'inscription :
        # aucun montant, aucune donnée financière dans le QR.
        self.assertEqual(list(data.keys()), ['enrollment'])
        self.assertNotIn('250000', str(data))
        self.assertNotIn('265000', str(data))

    def test_verify_endpoint_is_public_and_limited(self):
        self.auth_role('ETUDIANT')
        token = self._card().data['qr']['token']
        self.logout()

        response = self.client.get(
            f'/api/v1/student-cards/verify/?token={token}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['valid'])
        self.assertEqual(
            response.data['student']['matricule'],
            self.scenario['student'].matricule,
        )
        self.assertIn('payment_status', response.data)
        # Aucun montant exact n'est exposé publiquement.
        self.assertNotIn('total_due', response.data)
        self.assertNotIn('total_paid', response.data)

    def test_verify_rejects_tampered_token(self):
        self.auth_role('ETUDIANT')
        token = self._card().data['qr']['token']
        self.logout()

        response = self.client.get(
            f'/api/v1/student-cards/verify/?token={token}x',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(response.data['valid'])

    def test_verify_missing_token(self):
        response = self.client.get('/api/v1/student-cards/verify/')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_card_requires_authentication(self):
        response = self._card()
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_card_reflects_validated_payments_only(self):
        import datetime as dt

        from payments.services import register_payment

        tuition = self.enrollment.fees.get(category__is_tuition=True)

        # Paiement enregistré mais non validé : ne doit pas apparaître.
        register_payment(
            enrollment=self.enrollment,
            student_fee=tuition,
            amount=50000,
            payment_date=dt.date.today(),
            method='CASH',
            official_receipt_reference='REC-CARD-1',
            created_by=self.users['COMPTABLE'],
        )

        self.auth_role('ETUDIANT')
        response = self._card()
        self.assertEqual(response.data['financials']['total_paid'], 0)
        self.assertEqual(response.data['financials']['payment_percent'], 0.0)

    def test_parent_without_finance_right_gets_card_without_financials(self):
        """can_view_finances=False : carte visible, bloc financier nul."""
        from students.models import StudentParent

        link = StudentParent.objects.get(
            student=self.scenario['student'],
            parent=self.scenario['parent'],
        )
        link.can_view_finances = False
        link.save(update_fields=['can_view_finances'])

        self.auth_role('PARENT')
        response = self._card()
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIsNone(response.data['financials'])
