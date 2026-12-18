
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin
from enrollments.models import Enrollment
from finance.models import StudentFee


class EnrollmentTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_validate_generates_fees(self):
        enrollment = self.scenario['enrollment']
        # build_scenario a déjà généré les frais.
        self.assertEqual(enrollment.fees.count(), 2)

        # Nouvelle inscription à valider.
        from students.serializers import generate_matricule

        student = self.scenario['student2']
        enrollment.status = Enrollment.Status.PENDING
        enrollment.save()
        enrollment.fees.all().delete()

        self.auth_role('SCOLARITE')
        response = self.client.post(
            f'/api/v1/enrollments/{enrollment.id}/validate/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, Enrollment.Status.VALIDATED)
        self.assertEqual(enrollment.fees.count(), 2)

    def test_duplicate_enrollment_same_year_rejected(self):
        self.auth_role('SCOLARITE')
        response = self.client.post(
            '/api/v1/enrollments/',
            {
                'student': str(self.scenario['student'].id),
                'academic_year': str(self.scenario['year'].id),
                'program_level': str(self.scenario['program_level'].id),
                'enrollment_type': 'RENEWAL',
                'enrollment_date': '2026-10-05',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_parent_sees_only_own_enrollments(self):
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/enrollments/')
        ids = {item['id'] for item in response.data['results']}
        self.assertEqual(
            ids,
            {str(self.scenario['enrollment'].id)},
        )

    def test_comptable_cannot_create_enrollment(self):
        self.auth_role('COMPTABLE')
        response = self.client.post(
            '/api/v1/enrollments/',
            {
                'student': str(self.scenario['student2'].id),
                'academic_year': str(self.scenario['year'].id),
                'program_level': str(self.scenario['program_level'].id),
                'enrollment_type': 'NEW',
                'enrollment_date': '2026-10-05',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_enrollment_date_must_fit_academic_year(self):
        self.auth_role('SCOLARITE')
        response = self.client.post(
            '/api/v1/enrollments/',
            {
                'student': str(self.scenario['student2'].id),
                'academic_year': str(self.scenario['year'].id),
                'program_level': str(self.scenario['program_level'].id),
                'enrollment_type': 'NEW',
                'enrollment_date': '2030-01-01',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_scolarite_cannot_read_financial_summary(self):
        enrollment = self.scenario['enrollment']
        self.auth_role('SCOLARITE')
        response = self.client.get(
            f'/api/v1/payments/summary/?enrollment={enrollment.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_cancel_enrollment_blocked_by_payments(self):
        from payments.services import register_payment, validate_payment
        import datetime as dt

        enrollment = self.scenario['enrollment']
        fee = enrollment.fees.first()

        payment = register_payment(
            enrollment=enrollment,
            student_fee=fee,
            amount=1000,
            payment_date=dt.date.today(),
            method='CASH',
            official_receipt_reference='REC-CANCEL-1',
            created_by=self.users['COMPTABLE'],
        )
        validate_payment(payment, user=self.users['COMPTABLE'])

        self.auth_role('SCOLARITE')
        response = self.client.post(
            f'/api/v1/enrollments/{enrollment.id}/cancel/',
            {'reason': 'Dossier incomplet'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_cancel_enrollment_cancels_fees_when_unpaid(self):
        enrollment = self.scenario['enrollment2']

        self.auth_role('SCOLARITE')
        response = self.client.post(
            f'/api/v1/enrollments/{enrollment.id}/cancel/',
            {'reason': 'Abandon des études'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, Enrollment.Status.CANCELLED)
        self.assertTrue(
            enrollment.fees.filter(status=StudentFee.Status.CANCELLED).exists()
        )

    def test_student_filter_returns_only_matching_enrollments(self):
        """Filtre ?student= (comptable, parent : cadrage conservé)."""
        student = self.scenario['student']
        self.auth_role('COMPTABLE')

        response = self.client.get(
            f'/api/v1/enrollments/?student={student.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(
            response.data['results'][0]['id'], str(self.scenario['enrollment'].id),
        )

    def test_student_filter_excludes_other_students(self):
        student = self.scenario['student']
        other = self.scenario['student2']
        self.auth_role('COMPTABLE')

        response = self.client.get(
            f'/api/v1/enrollments/?student={other.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertNotEqual(
            response.data['results'][0]['id'], str(student.id),
        )
