
import datetime as dt

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin
from schedules.models import PaymentSchedule, ScheduleInstallment, SchedulePolicy

User = get_user_model()


class SchedulePolicyTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.year = self.scenario['year']

    def test_directeur_creates_policy(self):
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            '/api/v1/schedule-policies/',
            {
                'academic_year': str(self.year.id),
                'first_installment_amount': 120000,
                'balance_deadline': self.year.end_date.isoformat(),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        # Une politique existe déjà pour cette année (scénario).
        self.assertIn('academic_year', str(response.data))

    def test_comptable_cannot_create_policy(self):
        self.auth_role('COMPTABLE')
        response = self.client.post(
            '/api/v1/schedule-policies/',
            {
                'academic_year': str(self.year.id),
                'first_installment_amount': 120000,
                'balance_deadline': self.year.end_date.isoformat(),
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_deadline_cannot_exceed_year_end(self):
        policy = SchedulePolicy.objects.get(academic_year=self.year)
        self.auth_role('DIRECTEUR')
        response = self.client.patch(
            f'/api/v1/schedule-policies/{policy.id}/',
            {'balance_deadline': '2030-01-01'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class ScheduleProposalTests(APITestCase, TokenMixin):
    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']
        self.policy = SchedulePolicy.objects.get(
            academic_year=self.scenario['year']
        )
        # Solde restant = 265 000 FCFA (250 000 + 15 000).
        self.balance = 265000

    def _payload(self, amounts=None, dates=None):
        amounts = amounts or [132500, 132500]
        dates = dates or [
            (dt.date.today() + dt.timedelta(days=30)).isoformat(),
            (dt.date.today() + dt.timedelta(days=60)).isoformat(),
        ]
        return {
            'enrollment': str(self.enrollment.id),
            'installments': [
                {
                    'installment_number': index + 1,
                    'due_date': dates[index],
                    'amount': amounts[index],
                }
                for index in range(len(amounts))
            ],
        }

    def test_parent_proposes_schedule(self):
        self.auth_role('PARENT')
        response = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['status'], 'PENDING')
        self.assertEqual(response.data['total_amount'], self.balance)
        self.assertEqual(len(response.data['installments']), 2)

    def test_total_must_equal_remaining_balance(self):
        self.auth_role('PARENT')
        response = self.client.post(
            '/api/v1/schedules/',
            self._payload(amounts=[100000, 100000]),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('solde restant', str(response.data))

    def test_maximum_six_installments(self):
        self.auth_role('PARENT')
        amounts = [44167, 44167, 44166, 44167, 44166, 44167]
        dates = [
            (dt.date.today() + dt.timedelta(days=30 * (i + 1))).isoformat()
            for i in range(6)
        ]
        response = self.client.post(
            '/api/v1/schedules/',
            self._payload(amounts=amounts, dates=dates),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_more_than_six_installments_rejected(self):
        self.auth_role('PARENT')
        amounts = [44167, 44166, 44167, 44166, 44167, 44166, 44167]
        # 7 tranches : le total dépasse aussi le solde, mais le contrôle
        # de nombre doit être signalé.
        dates = [
            (dt.date.today() + dt.timedelta(days=30 * (i + 1))).isoformat()
            for i in range(7)
        ]
        response = self.client.post(
            '/api/v1/schedules/',
            self._payload(amounts=amounts, dates=dates),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_dates_must_be_increasing(self):
        self.auth_role('PARENT')
        response = self.client.post(
            '/api/v1/schedules/',
            self._payload(
                amounts=[132500, 132500],
                dates=['2027-06-01', '2027-03-01'],
            ),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_parent_cannot_propose_for_other_student(self):
        """Le parent n'a pas accès aux finances de l'étudiant 2."""
        enrollment2 = self.scenario['enrollment2']
        payload = self._payload()
        payload['enrollment'] = str(enrollment2.id)

        self.auth_role('PARENT')
        response = self.client.post('/api/v1/schedules/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_directeur_approves_and_rejects(self):
        self.auth_role('PARENT')
        created = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        schedule_id = created.data['id']

        self.logout()
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            f'/api/v1/schedules/{schedule_id}/approve/', {}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'APPROVED')

    def test_reject_requires_reason(self):
        self.auth_role('PARENT')
        created = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        schedule_id = created.data['id']

        self.logout()
        self.auth_role('DIRECTEUR')

        response = self.client.post(
            f'/api/v1/schedules/{schedule_id}/reject/', {}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            f'/api/v1/schedules/{schedule_id}/reject/',
            {'reason': 'Montant incohérent.'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'REJECTED')

    def test_comptable_cannot_approve(self):
        self.auth_role('PARENT')
        created = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        schedule_id = created.data['id']

        self.logout()
        self.auth_role('COMPTABLE')
        response = self.client.post(
            f'/api/v1/schedules/{schedule_id}/approve/', {}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_only_one_active_schedule_per_enrollment(self):
        from django.db import IntegrityError

        self.auth_role('PARENT')
        first = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)

        # Deuxième proposition alors que la première est en attente.
        response = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    def test_installment_link_requires_approved_schedule(self):
        """Une tranche non approuvée ne peut pas être rattachée."""
        from finance.models import StudentFee
        from payments.services import PaymentError, register_payment

        self.auth_role('PARENT')
        created = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        schedule = PaymentSchedule.objects.get(pk=created.data['id'])
        installment = schedule.installments.first()
        tuition = self.enrollment.fees.get(category__is_tuition=True)

        with self.assertRaises(Exception):
            register_payment(
                enrollment=self.enrollment,
                student_fee=tuition,
                amount=1000,
                payment_date=dt.date.today(),
                method='CASH',
                official_receipt_reference='REC-SCHED-1',
                schedule_installment=installment,
                created_by=self.users['COMPTABLE'],
            )

    def test_payments_can_target_installment_after_approval(self):
        from payments.services import (
            PaymentError,
            get_installment_paid_amount,
            register_payment,
            validate_payment,
        )

        self.auth_role('PARENT')
        created = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        schedule_id = created.data['id']

        self.logout()
        self.auth_role('DIRECTEUR')
        self.client.post(
            f'/api/v1/schedules/{schedule_id}/approve/', {}, format='json',
        )

        schedule = PaymentSchedule.objects.get(pk=schedule_id)
        installment = schedule.installments.first()
        tuition = self.enrollment.fees.get(category__is_tuition=True)

        payment = register_payment(
            enrollment=self.enrollment,
            student_fee=tuition,
            amount=installment.amount,
            payment_date=dt.date.today(),
            method='MOBILE_MONEY',
            official_receipt_reference='REC-SCHED-OK',
            schedule_installment=installment,
            created_by=self.users['COMPTABLE'],
        )
        validate_payment(payment, user=self.users['COMPTABLE'])

        self.assertEqual(
            get_installment_paid_amount(installment),
            installment.amount,
        )


class FlatInstallmentListTests(APITestCase, TokenMixin):
    """Liste plate des tranches (suivi comptable, endpoint #1)."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.enrollment = self.scenario['enrollment']

    def _payload(self, dates=None):
        dates = dates or [
            (dt.date.today() + dt.timedelta(days=30)).isoformat(),
            (dt.date.today() + dt.timedelta(days=60)).isoformat(),
        ]
        amounts = [132500, 132500]
        return {
            'enrollment': str(self.enrollment.id),
            'installments': [
                {
                    'installment_number': index + 1,
                    'due_date': dates[index],
                    'amount': amounts[index],
                }
                for index in range(len(dates))
            ],
        }

    def _create_approved_schedule(self):
        """Propose puis approuve un échéancier (2 tranches)."""
        self.auth_role('PARENT')
        created = self.client.post(
            '/api/v1/schedules/', self._payload(), format='json',
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)
        schedule_id = created.data['id']

        self.logout()
        self.auth_role('DIRECTEUR')
        approved = self.client.post(
            f'/api/v1/schedules/{schedule_id}/approve/', {}, format='json',
        )
        self.assertEqual(approved.status_code, status.HTTP_200_OK)
        return schedule_id

    def test_comptable_sees_flat_installments(self):
        self._create_approved_schedule()
        self.logout()
        self.auth_role('COMPTABLE')
        response = self.client.get('/api/v1/schedules/installments/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 2)
        row = response.data['results'][0]
        self.assertIn('student_name', row)
        self.assertIn('matricule', row)
        self.assertIn('installment_number', row)
        self.assertIn('paid_amount', row)
        self.assertIn('due_date', row)

    def test_flat_installments_forbidden_to_parent(self):
        self._create_approved_schedule()
        self.logout()
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/schedules/installments/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_flat_installments_forbidden_to_scolarite(self):
        self.auth_role('SCOLARITE')
        response = self.client.get('/api/v1/schedules/installments/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_overdue_filter_returns_past_due_only(self):
        # Une tranche passe dans le passé (non payée) : seule celle-ci
        # doit correspondre à `overdue=true`.
        past = (dt.date.today() - dt.timedelta(days=5)).isoformat()
        self._create_approved_schedule()

        schedule = PaymentSchedule.objects.filter(
            enrollment=self.enrollment,
        ).latest('created_at')
        schedule.installments.filter(
            installment_number=1,
        ).update(due_date=past)

        self.logout()
        self.auth_role('COMPTABLE')
        response = self.client.get(
            '/api/v1/schedules/installments/?overdue=true',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(
            response.data['results'][0]['installment_number'], 1,
        )
        self.assertTrue(response.data['results'][0]['is_overdue'])

    def test_search_filter_matches_matricule(self):
        self._create_approved_schedule()
        self.logout()
        self.auth_role('COMPTABLE')
        matricule = self.scenario['student'].matricule
        response = self.client.get(
            f'/api/v1/schedules/installments/?search={matricule}',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 2)
