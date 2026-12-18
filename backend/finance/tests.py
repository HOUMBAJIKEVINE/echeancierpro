
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario, create_scholarship
from config.test_mixins import TokenMixin
from finance.models import (
    FeeCategory,
    Scholarship,
    StudentFee,
    StudentScholarship,
)
from finance.services import (
    apply_scholarship,
    generate_fees_for_enrollment,
    remove_scholarship,
)
from payments.services import paid_for_fee


class FeeGenerationTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_generated_fees_match_barème(self):
        enrollment = self.scenario['enrollment']
        fees = enrollment.fees.all()

        self.assertEqual(fees.count(), 2)
        labels = {fee.category.code: fee for fee in fees}
        self.assertEqual(labels['SCOLARITE'].net_amount, 250000)
        self.assertEqual(labels['ANNEXE'].net_amount, 15000)

    def test_generation_is_idempotent(self):
        enrollment = self.scenario['enrollment']
        before = enrollment.fees.count()
        generate_fees_for_enrollment(enrollment)
        self.assertEqual(enrollment.fees.count(), before)


class ScholarshipTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']

    def _assign(self, percentage=50):
        scholarship = create_scholarship(
            code=f'BOURSE{percentage}',
            percentage=percentage,
        )
        return StudentScholarship.objects.create(
            enrollment=self.enrollment,
            scholarship=scholarship,
            status=StudentScholarship.Status.PENDING,
        )

    def test_scholarship_50_percent_halves_tuition(self):
        assignment = self._assign(50)
        assignment.status = StudentScholarship.Status.APPROVED
        assignment.save()

        apply_scholarship(assignment)

        tuition = self.enrollment.fees.get(category__is_tuition=True)
        self.assertEqual(tuition.initial_amount, 250000)
        self.assertEqual(tuition.discount_amount, 125000)
        self.assertEqual(tuition.net_amount, 125000)

    def test_scholarship_70_percent(self):
        assignment = self._assign(70)
        assignment.status = StudentScholarship.Status.APPROVED
        assignment.save()

        apply_scholarship(assignment)

        tuition = self.enrollment.fees.get(category__is_tuition=True)
        self.assertEqual(tuition.discount_amount, 175000)
        self.assertEqual(tuition.net_amount, 75000)

    def test_only_one_active_scholarship_per_enrollment(self):
        self._assign(50)

        second = StudentScholarship(
            enrollment=self.enrollment,
            scholarship=create_scholarship(code='BOURSE70', percentage=70),
            status=StudentScholarship.Status.PENDING,
        )
        from django.db import IntegrityError

        with self.assertRaises(IntegrityError):
            second.save()

    def test_only_50_and_70_allowed(self):
        scholarship = Scholarship(
            code='BOURSE30',
            name='Trente pour cent',
            percentage=30,
        )
        from django.core.exceptions import ValidationError

        with self.assertRaises(ValidationError):
            scholarship.full_clean()

    def test_remove_scholarship_restores_initial_amount(self):
        assignment = self._assign(50)
        assignment.status = StudentScholarship.Status.APPROVED
        assignment.save()
        apply_scholarship(assignment)

        remove_scholarship(self.enrollment)

        tuition = self.enrollment.fees.get(category__is_tuition=True)
        self.assertEqual(tuition.discount_amount, 0)
        self.assertEqual(tuition.net_amount, 250000)

    def test_directeur_can_approve_via_api(self):
        assignment = self._assign(50)
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            f'/api/v1/student-scholarships/{assignment.id}/approve/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        assignment.refresh_from_db()
        self.assertEqual(assignment.status, 'APPROVED')

        tuition = self.enrollment.fees.get(category__is_tuition=True)
        self.assertEqual(tuition.net_amount, 125000)

    def test_comptable_cannot_approve_scholarship(self):
        assignment = self._assign(50)
        self.auth_role('COMPTABLE')
        response = self.client.post(
            f'/api/v1/student-scholarships/{assignment.id}/approve/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_reject_requires_reason(self):
        assignment = self._assign(50)
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            f'/api/v1/student-scholarships/{assignment.id}/reject/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            f'/api/v1/student-scholarships/{assignment.id}/reject/',
            {'reason': "Ressources insuffisantes."},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        assignment.refresh_from_db()
        self.assertEqual(assignment.status, 'REJECTED')

    def test_cannot_approve_after_payment_exceeds_net(self):
        from payments.services import register_payment, validate_payment

        assignment = self._assign(70)
        assignment.status = StudentScholarship.Status.APPROVED
        assignment.save()

        # Un paiement de 100 000 FCFA valide d'abord.
        tuition = self.enrollment.fees.get(category__is_tuition=True)
        payment = register_payment(
            enrollment=self.enrollment,
            student_fee=tuition,
            amount=100000,
            payment_date=__import__('datetime').date.today(),
            method='CASH',
            official_receipt_reference='REC-TEST-1',
            created_by=self.users['COMPTABLE'],
        )
        validate_payment(payment, user=self.users['COMPTABLE'])

        # La bourse à 70 % ramènerait le net à 75 000 < 100 000 payés.
        with self.assertRaises(Exception):
            apply_scholarship(assignment)


class FeeApiTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_fee_category_write_forbidden_to_parent(self):
        self.auth_role('PARENT')
        response = self.client.post(
            '/api/v1/fee-categories/',
            {'code': 'X', 'name': 'X'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_tuition_category_unique(self):
        from django.core.exceptions import ValidationError

        category = FeeCategory(
            code='SCOL2',
            name='Scolarité bis',
            is_tuition=True,
        )
        with self.assertRaises(ValidationError):
            category.full_clean()

    def test_parent_sees_only_own_fees(self):
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/student-fees/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        enrollment_ids = {
            str(item['enrollment']) for item in response.data['results']
        }
        self.assertEqual(
            enrollment_ids,
            {str(self.scenario['enrollment'].id)},
        )


class StudentFeeWriteTests(APITestCase, TokenMixin):
    """SEC-02 : les statuts et montants calculés ne sont pas écrivables."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']
        self.fee = self.enrollment.fees.get(category__is_tuition=True)

    def test_status_cannot_be_set_via_api(self):
        self.auth_role('COMPTABLE')
        response = self.client.patch(
            f'/api/v1/student-fees/{self.fee.id}/',
            {'status': 'PAID'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.fee.refresh_from_db()
        self.assertEqual(self.fee.status, StudentFee.Status.PENDING)

    def test_net_amount_is_recomputed_not_accepted(self):
        self.auth_role('COMPTABLE')
        response = self.client.patch(
            f'/api/v1/student-fees/{self.fee.id}/',
            {'initial_amount': 300000, 'net_amount': 1},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.fee.refresh_from_db()
        self.assertEqual(self.fee.net_amount, 300000)

    def test_enrollment_cannot_be_changed(self):
        other = self.scenario['enrollment2']
        self.auth_role('COMPTABLE')
        response = self.client.patch(
            f'/api/v1/student-fees/{self.fee.id}/',
            {'enrollment': str(other.id)},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.fee.refresh_from_db()
        self.assertEqual(self.fee.enrollment_id, self.enrollment.id)

    def test_label_is_optional_on_creation(self):
        """Libellé vide accepté : le nom de la catégorie est repris."""
        self.auth_role('COMPTABLE')
        response = self.client.post(
            '/api/v1/student-fees/',
            {
                'enrollment': str(self.enrollment.id),
                'category': str(self.fee.category_id),
                'initial_amount': 12000,
                'discount_amount': 0,
                'label': '',
                'notes': '',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['label'], self.fee.category.name)
        self.assertEqual(response.data['net_amount'], 12000)

    def test_blank_label_on_update_falls_back_to_category_name(self):
        self.auth_role('COMPTABLE')
        response = self.client.patch(
            f'/api/v1/student-fees/{self.fee.id}/',
            {'label': '   '},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.fee.refresh_from_db()
        self.assertEqual(self.fee.label, self.fee.category.name)


class ScholarshipScopeTests(APITestCase, TokenMixin):
    """SEC-03 : un parent ne voit que les bourses de ses enfants."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.scholarship = create_scholarship(code='SCOPE50', percentage=50)
        self.own = StudentScholarship.objects.create(
            enrollment=self.scenario['enrollment'],
            scholarship=self.scholarship,
            status=StudentScholarship.Status.PENDING,
        )
        self.other = StudentScholarship.objects.create(
            enrollment=self.scenario['enrollment2'],
            scholarship=self.scholarship,
            status=StudentScholarship.Status.PENDING,
        )

    def test_parent_sees_only_own_children_scholarships(self):
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/student-scholarships/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        enrollment_ids = {
            str(item['enrollment']) for item in response.data['results']
        }
        self.assertEqual(
            enrollment_ids,
            {str(self.scenario['enrollment'].id)},
        )

    def test_parent_cannot_read_other_child_scholarship(self):
        self.auth_role('PARENT')
        response = self.client.get(
            f'/api/v1/student-scholarships/{self.other.id}/',
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_parent_filter_on_other_enrollment_returns_nothing(self):
        self.auth_role('PARENT')
        response = self.client.get(
            '/api/v1/student-scholarships/',
            {'enrollment': str(self.scenario['enrollment2'].id)},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 0)

    def test_parent_without_financial_right_sees_no_scholarship(self):
        from students.models import StudentParent

        link = StudentParent.objects.get(
            parent=self.scenario['parent'],
            student=self.scenario['student'],
        )
        link.can_view_finances = False
        link.save(update_fields=['can_view_finances'])

        self.auth_role('PARENT')
        response = self.client.get('/api/v1/student-scholarships/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 0)

    def test_etudiant_sees_only_own_scholarship(self):
        self.auth_role('ETUDIANT')
        response = self.client.get('/api/v1/student-scholarships/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        enrollment_ids = {
            str(item['enrollment']) for item in response.data['results']
        }
        self.assertEqual(
            enrollment_ids,
            {str(self.scenario['enrollment'].id)},
        )

