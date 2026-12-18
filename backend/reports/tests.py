
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin


class ReportTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_directeur_sees_overview(self):
        self.auth_role('DIRECTEUR')
        response = self.client.get('/api/v1/reports/overview/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_due'], 530000)
        self.assertEqual(response.data['total_paid'], 0)
        self.assertEqual(response.data['payment_percent'], 0.0)

    def test_overview_forbidden_to_parent(self):
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/reports/overview/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_overview_forbidden_to_scolarite(self):
        self.auth_role('SCOLARITE')
        response = self.client.get('/api/v1/reports/overview/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_collections_by_month(self):
        import datetime as dt

        from payments.services import register_payment, validate_payment

        today = dt.date.today()
        enrollment = self.scenario['enrollment']
        tuition = enrollment.fees.get(category__is_tuition=True)
        payment = register_payment(
            enrollment=enrollment,
            student_fee=tuition,
            amount=20000,
            payment_date=today,
            method='CASH',
            official_receipt_reference='REC-REP-1',
            created_by=self.users['COMPTABLE'],
        )
        validate_payment(payment, user=self.users['COMPTABLE'])

        self.auth_role('COMPTABLE')
        response = self.client.get(
            f'/api/v1/reports/collections/?year={today.year}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total'], 20000)
        self.assertEqual(len(response.data['months']), 12)

    def test_collections_by_day_range(self):
        """Plage from/to : granularité jour avec un total cohérent."""
        import datetime as dt

        from payments.services import register_payment, validate_payment

        today = dt.date.today()
        enrollment = self.scenario['enrollment']
        tuition = enrollment.fees.get(category__is_tuition=True)
        payment = register_payment(
            enrollment=enrollment,
            student_fee=tuition,
            amount=30000,
            payment_date=today,
            method='CASH',
            official_receipt_reference='REC-REP-2',
            created_by=self.users['COMPTABLE'],
        )
        validate_payment(payment, user=self.users['COMPTABLE'])

        start = (today - dt.timedelta(days=2)).isoformat()
        end = today.isoformat()

        self.auth_role('COMPTABLE')
        response = self.client.get(
            f'/api/v1/reports/collections/?from={start}&to={end}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['granularity'], 'day')
        self.assertEqual(len(response.data['days']), 3)
        self.assertEqual(response.data['total'], 30000)

    def test_collections_range_requires_both_bounds(self):
        self.auth_role('COMPTABLE')
        response = self.client.get(
            '/api/v1/reports/collections/?from=2026-01-01',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data['error']['code'], 'missing_bound')

    def test_collections_rejects_bad_date_format(self):
        self.auth_role('COMPTABLE')
        response = self.client.get(
            '/api/v1/reports/collections/?from=panique&to=2026-01-31',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data['error']['code'], 'invalid_date')

    def test_breakdown_by_program(self):
        self.auth_role('DIRECTEUR')
        response = self.client.get(
            '/api/v1/reports/breakdown/?dimension=program',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.data['results']
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]['due'], 530000)
        self.assertEqual(results[0]['percent'], 0.0)

    def test_breakdown_includes_student_count(self):
        """Le tableau par filière affiche l'effectif réel."""
        self.auth_role('DIRECTEUR')
        response = self.client.get(
            '/api/v1/reports/breakdown/?dimension=program',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['results'][0]['students'], 2)

    def test_breakdown_rejects_unknown_dimension(self):
        self.auth_role('DIRECTEUR')
        response = self.client.get(
            '/api/v1/reports/breakdown/?dimension=nimporte',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_outstanding_lists_unpaid_enrollments(self):
        self.auth_role('COMPTABLE')
        response = self.client.get('/api/v1/reports/outstanding/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 2)
        self.assertEqual(response.data['results'][0]['remaining'], 265000)

    def test_finance_dashboard(self):
        self.auth_role('COMPTABLE')
        response = self.client.get('/api/v1/finance/dashboard/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_due'], 530000)
