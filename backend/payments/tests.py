
import datetime as dt

from django.core.exceptions import ValidationError
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin
from academics.models import Program
from finance.models import StudentFee
from payments.models import Payment, PaymentAllocation, PaymentCorrection
from payments.services import (
    PaymentError,
    cancel_payment,
    correct_payment,
    paid_for_enrollment,
    paid_for_fee,
    register_payment,
    validate_payment,
)


class PaymentServiceTests(APITestCase, TokenMixin):
    """Règles métier : doublons, plafond, validation, annulation."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']
        self.tuition = self.enrollment.fees.get(category__is_tuition=True)
        self.today = dt.date.today()

    def _register(self, amount=50000, receipt='REC-A', fee=None, **kwargs):
        return register_payment(
            enrollment=self.enrollment,
            student_fee=fee or self.tuition,
            amount=amount,
            payment_date=self.today,
            method='CASH',
            official_receipt_reference=receipt,
            created_by=self.users['COMPTABLE'],
            **kwargs,
        )

    def test_register_then_validate_updates_paid_amount(self):
        payment = self._register(50000)
        self.assertEqual(payment.status, Payment.Status.REGISTERED)
        # Non validé : ne compte pas dans les soldes.
        self.assertEqual(paid_for_fee(self.tuition), 0)

        validate_payment(payment, user=self.users['COMPTABLE'])

        self.assertEqual(paid_for_fee(self.tuition), 50000)
        self.tuition.refresh_from_db()
        self.assertEqual(self.tuition.status, StudentFee.Status.PARTIAL)

    def test_full_payment_marks_fee_paid(self):
        payment = self._register(250000, receipt='REC-FULL')
        validate_payment(payment, user=self.users['COMPTABLE'])
        self.tuition.refresh_from_db()
        self.assertEqual(self.tuition.status, StudentFee.Status.PAID)

    def test_duplicate_receipt_rejected(self):
        self._register(10000, receipt='REC-DUP')
        with self.assertRaises(PaymentError):
            self._register(20000, receipt='REC-DUP')

    def test_overpayment_rejected(self):
        with self.assertRaises(PaymentError):
            self._register(250001, receipt='REC-TOO-MUCH')

    def test_each_fee_has_its_own_ceiling(self):
        """Le plafond est propre à chaque frais (pas de croisement)."""
        annexe = self.enrollment.fees.get(category__is_tuition=False)

        payment = self._register(250000, receipt='REC-ALL')
        payment2 = self._register(15000, receipt='REC-ANNEXE', fee=annexe)

        with self.assertRaises(PaymentError):
            self._register(1000, receipt='REC-EXCEED', fee=annexe)

        validate_payment(payment, user=self.users['COMPTABLE'])
        validate_payment(payment2, user=self.users['COMPTABLE'])

        self.assertEqual(
            paid_for_enrollment(self.enrollment),
            265000,
        )

    def test_cancel_payment_requires_reason_and_reverts_balance(self):
        payment = self._register(50000, receipt='REC-C')
        validate_payment(payment, user=self.users['COMPTABLE'])

        with self.assertRaises(PaymentError):
            cancel_payment(
                payment,
                user=self.users['COMPTABLE'],
                reason='   ',
            )

        cancel_payment(
            payment,
            user=self.users['COMPTABLE'],
            reason="Saisie erronée.",
        )

        payment.refresh_from_db()
        self.assertEqual(payment.status, Payment.Status.CANCELLED)
        self.assertEqual(paid_for_fee(self.tuition), 0)

        self.tuition.refresh_from_db()
        self.assertEqual(self.tuition.status, StudentFee.Status.PENDING)

    def test_cancelled_frees_the_receipt_reference(self):
        payment = self._register(50000, receipt='REC-REUSE')
        cancel_payment(
            payment,
            user=self.users['COMPTABLE'],
            reason="Erreur de saisie.",
        )
        # La même référence peut être réenregistrée après annulation.
        new_payment = self._register(50000, receipt='REC-REUSE')
        self.assertIsNotNone(new_payment.pk)

    def test_correction_before_validation_is_traced(self):
        payment = self._register(50000, receipt='REC-E')

        corrected = correct_payment(
            payment,
            changes={'amount': 75000},
            reason="Montant exact du reçu.",
            user=self.users['COMPTABLE'],
        )

        self.assertEqual(corrected.amount, 75000)
        self.assertEqual(
            PaymentCorrection.objects.filter(payment=payment).count(),
            1,
        )
        correction = PaymentCorrection.objects.get(payment=payment)
        self.assertEqual(
            correction.changes['amount']['before'],
            '50000',
        )

    def test_correction_impossible_after_validation(self):
        payment = self._register(50000, receipt='REC-V')
        validate_payment(payment, user=self.users['COMPTABLE'])

        with self.assertRaises(PaymentError):
            correct_payment(
                payment,
                changes={'amount': 1000},
                reason="Trop tard.",
                user=self.users['COMPTABLE'],
            )

    def test_correction_cannot_exceed_remaining(self):
        payment = self._register(50000, receipt='REC-LIMIT')

        with self.assertRaises(PaymentError):
            correct_payment(
                payment,
                changes={'amount': 999999},
                reason="Dépassement.",
                user=self.users['COMPTABLE'],
            )

    def test_cannot_validate_twice(self):
        payment = self._register(50000, receipt='REC-TWICE')
        validate_payment(payment, user=self.users['COMPTABLE'])
        with self.assertRaises(PaymentError):
            validate_payment(payment, user=self.users['COMPTABLE'])

    def test_negative_amount_rejected(self):
        with self.assertRaises(PaymentError):
            self._register(-5, receipt='REC-NEG')


class PaymentApiTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']
        self.tuition = self.enrollment.fees.get(category__is_tuition=True)

    def _payload(self, **overrides):
        payload = {
            'enrollment': str(self.enrollment.id),
            'student_fee': str(self.tuition.id),
            'amount': 50000,
            'method': 'CASH',
            'payment_date': dt.date.today().isoformat(),
            'official_receipt_reference': 'REC-API-1',
        }
        payload.update(overrides)
        return payload

    def test_comptable_registers_payment_via_api(self):
        self.auth_role('COMPTABLE')
        response = self.client.post(
            '/api/v1/payments/', self._payload(), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['status'], 'REGISTERED')
        self.assertTrue(response.data['reference'].startswith('PAY-'))

    def test_payment_exposes_program_name(self):
        """Le serializer expose la filière (tableau du comptable)."""
        self.auth_role('COMPTABLE')
        self.client.post('/api/v1/payments/', self._payload(), format='json')
        response = self.client.get('/api/v1/payments/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.data['results']
        self.assertGreater(len(results), 0)
        program_name = results[0]['program_name']
        self.assertTrue(program_name)
        self.assertEqual(
            program_name,
            self.enrollment.program_level.program.name,
        )

    def test_missing_receipt_reference_rejected(self):
        self.auth_role('COMPTABLE')
        response = self.client.post(
            '/api/v1/payments/',
            self._payload(official_receipt_reference=''),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_future_payment_date_rejected(self):
        self.auth_role('COMPTABLE')
        response = self.client.post(
            '/api/v1/payments/',
            self._payload(payment_date='2030-01-01'),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_parent_cannot_create_payment(self):
        self.auth_role('PARENT')
        response = self.client.post(
            '/api/v1/payments/', self._payload(), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_parent_sees_only_validated_payments(self):
        self.auth_role('COMPTABLE')
        self.client.post('/api/v1/payments/', self._payload(), format='json')
        payment = Payment.objects.first()

        self.logout()
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/payments/')
        self.assertEqual(response.data['count'], 0)

        self.logout()
        self.auth_role('COMPTABLE')
        self.client.post(
            f'/api/v1/payments/{payment.id}/validate/',
            {},
            format='json',
        )

        self.logout()
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/payments/')
        self.assertEqual(response.data['count'], 1)

    def test_validate_flow_via_api_and_audit(self):
        self.auth_role('COMPTABLE')
        created = self.client.post(
            '/api/v1/payments/', self._payload(), format='json',
        )
        payment_id = created.data['id']

        response = self.client.post(
            f'/api/v1/payments/{payment_id}/validate/', {}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'VALIDATED')
        self.assertIsNotNone(response.data['validated_by'])
        self.assertIsNotNone(response.data['validated_at'])

        from audit.models import AuditLog

        actions = AuditLog.objects.filter(entity='Payment').values_list(
            'action', flat=True,
        )
        self.assertIn('CREATE', list(actions))
        self.assertIn('VALIDATE', list(actions))

    def test_direct_patch_cannot_validate_payment(self):
        """SEC-01 : le statut ne peut pas être changé par PATCH."""
        self.auth_role('COMPTABLE')
        created = self.client.post(
            '/api/v1/payments/', self._payload(), format='json',
        )
        payment_id = created.data['id']

        response = self.client.patch(
            f'/api/v1/payments/{payment_id}/',
            {'status': 'VALIDATED'},
            format='json',
        )
        self.assertEqual(
            response.status_code,
            status.HTTP_405_METHOD_NOT_ALLOWED,
        )

        payment = Payment.objects.get(pk=payment_id)
        self.assertEqual(payment.status, Payment.Status.REGISTERED)
        self.assertIsNone(payment.validated_by)
        self.assertEqual(paid_for_fee(self.tuition), 0)

    def test_direct_patch_cannot_change_payment_amount(self):
        """SEC-01 : le montant d'un paiement existant est figé."""
        self.auth_role('COMPTABLE')
        created = self.client.post(
            '/api/v1/payments/', self._payload(), format='json',
        )
        payment_id = created.data['id']

        response = self.client.patch(
            f'/api/v1/payments/{payment_id}/',
            {'amount': 1},
            format='json',
        )
        self.assertEqual(
            response.status_code,
            status.HTTP_405_METHOD_NOT_ALLOWED,
        )

        payment = Payment.objects.get(pk=payment_id)
        self.assertEqual(payment.amount, 50000)

    def test_cancel_via_api_requires_reason(self):
        self.auth_role('COMPTABLE')
        created = self.client.post(
            '/api/v1/payments/', self._payload(), format='json',
        )
        payment_id = created.data['id']

        response = self.client.post(
            f'/api/v1/payments/{payment_id}/cancel/', {}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            f'/api/v1/payments/{payment_id}/cancel/',
            {'reason': 'Reçu erroné.'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'CANCELLED')

    def test_payment_search_by_matricule_and_receipt(self):
        self.auth_role('COMPTABLE')
        self.client.post('/api/v1/payments/', self._payload(), format='json')

        response = self.client.get(
            f'/api/v1/payments/search/?q={self.scenario["student"].matricule}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)

        response = self.client.get('/api/v1/payments/search/?q=REC-API-1')
        self.assertEqual(response.data['count'], 1)

        response = self.client.get('/api/v1/payments/search/?q=inexistant')
        self.assertEqual(response.data['count'], 0)

    def test_search_forbidden_to_parent(self):
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/payments/search/?q=x')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_summary_accessible_to_parent_of_owner(self):
        self.auth_role('PARENT')
        response = self.client.get(
            f'/api/v1/payments/summary/?enrollment={self.enrollment.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_due'], 265000)
        self.assertEqual(response.data['total_paid'], 0)

    def test_summary_forbidden_to_other_family(self):
        """Un parent sans lien avec l'étudiant est refusé."""
        from students.models import Parent

        other_parent = Parent.objects.create(
            last_name='AUTRE',
            first_name='Parent',
            phone='+229 93 33 33 33',
        )
        from django.contrib.auth import get_user_model

        User = get_user_model()
        outsider = User.objects.create_user(
            email='autre@local.test',
            password='Secret-2026!',
            role='PARENT',
        )
        other_parent.user = outsider
        other_parent.save()

        self.auth(outsider)
        response = self.client.get(
            f'/api/v1/payments/summary/?enrollment={self.enrollment.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def _revoke_financial_right(self):
        """Retire le droit « voir les finances » au lien du scénario."""
        from students.models import StudentParent

        link = StudentParent.objects.get(
            parent=self.scenario['parent'],
            student=self.scenario['student'],
        )
        link.can_view_finances = False
        link.save(update_fields=['can_view_finances'])

    def test_parent_without_financial_right_sees_no_payments(self):
        """Un parent sans droit financier ne voit aucun paiement."""
        self.auth_role('COMPTABLE')
        self.client.post('/api/v1/payments/', self._payload(), format='json')
        payment = Payment.objects.first()
        self.client.post(
            f'/api/v1/payments/{payment.id}/validate/',
            {},
            format='json',
        )

        self._revoke_financial_right()

        self.logout()
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/payments/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 0)

    def test_summary_forbidden_without_financial_right(self):
        """La synthèse est refusée si le lien interdit les finances."""
        self._revoke_financial_right()

        self.auth_role('PARENT')
        response = self.client.get(
            f'/api/v1/payments/summary/?enrollment={self.enrollment.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_summary_forbidden_to_unrelated_student(self):
        """Un étudiant d'une autre famille ne voit rien."""
        self.auth_role('ETUDIANT')
        enrollment2 = self.scenario['enrollment2']
        response = self.client.get(
            f'/api/v1/payments/summary/?enrollment={enrollment2.id}',
        )
        # L'étudiant du scénario n'est pas lié à l'inscription 2.
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class PaymentFilterTests(APITestCase, TokenMixin):
    """Filtres de période et de filière du tableau des paiements."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']
        self.tuition = self.enrollment.fees.get(category__is_tuition=True)
        self.today = dt.date.today()

    def _validated_payment(self, amount, day):
        payment = register_payment(
            enrollment=self.enrollment,
            student_fee=self.tuition,
            amount=amount,
            payment_date=day,
            method='CASH',
            official_receipt_reference=f'REC-FLT-{day.isoformat()}',
            created_by=self.users['COMPTABLE'],
        )
        validate_payment(payment, user=self.users['COMPTABLE'])
        return payment

    def test_date_range_filters_payments(self):
        self._validated_payment(10000, self.today - dt.timedelta(days=10))
        self._validated_payment(20000, self.today)

        self.auth_role('COMPTABLE')
        response = self.client.get(
            '/api/v1/payments/'
            f'?payment_date_after={self.today.isoformat()}'
            f'&payment_date_before={self.today.isoformat()}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)

    def test_program_filter_returns_empty_for_other_program(self):
        self._validated_payment(10000, self.today)

        other_program = Program.objects.create(
            code='DROIT',
            name='Droit',
        )
        self.auth_role('COMPTABLE')
        response = self.client.get(
            f'/api/v1/payments/?program={other_program.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 0)

    def test_program_filter_matches_enrollment_program(self):
        self._validated_payment(10000, self.today)
        program = self.enrollment.program_level.program

        self.auth_role('COMPTABLE')
        response = self.client.get(
            f'/api/v1/payments/?program={program.id}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
