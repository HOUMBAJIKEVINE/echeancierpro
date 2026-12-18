
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APITestCase

from academics.models import AcademicYear, Program
from audit.models import AuditLog
from config.factories import build_scenario
from config.test_mixins import TokenMixin
from enrollments.models import Enrollment
from finance.models import StudentFee, StudentScholarship
from notifications.models import Notification
from payments.models import Payment
from schedules.models import PaymentSchedule
from students.models import Parent, Student


class SeedDemoTests(TestCase):
    """
    La commande `seed_demo` crée puis supprime un jeu de données de
    démonstration strictement séparé des données réelles.
    """

    def test_seed_creates_demo_data(self):
        call_command('seed_demo')

        students = Student.objects.filter(matricule__startswith='DEMO-')
        self.assertEqual(students.count(), 12)
        self.assertEqual(
            Enrollment.objects.filter(student__in=students).count(), 12,
        )
        self.assertGreater(Payment.objects.count(), 0)
        # 8 paiements validés (répartition sur plusieurs frais) et
        # 1 enregistré en attente de validation comptable.
        self.assertEqual(
            Payment.objects.filter(status='VALIDATED').count(), 8,
        )
        self.assertEqual(
            Payment.objects.filter(status='REGISTERED').count(), 1,
        )
        self.assertGreater(StudentFee.objects.count(), 0)
        self.assertGreaterEqual(StudentScholarship.objects.count(), 2)
        self.assertEqual(PaymentSchedule.objects.filter(
            status='APPROVED',
        ).count(), 1)
        self.assertEqual(PaymentSchedule.objects.filter(
            status='PENDING',
        ).count(), 1)
        self.assertTrue(
            AcademicYear.objects.filter(name='2026-2027').exists(),
        )
        self.assertTrue(
            Program.objects.filter(code='INFO').exists(),
        )
        # Les comptes de démonstration sont identifiables.
        self.assertTrue(
            Student.objects.filter(
                user__email__endswith='@demo.echeancierpro.local',
            ).exists(),
        )

    def test_seed_is_idempotent(self):
        call_command('seed_demo')
        call_command('seed_demo')

        self.assertEqual(
            Student.objects.filter(matricule__startswith='DEMO-').count(),
            12,
        )
        # Aucun paiement dupliqué.
        references = list(
            Payment.objects.values_list('official_receipt_reference',
                                        flat=True),
        )
        self.assertEqual(len(references), len(set(references)))

    def test_delete_removes_only_demo_data(self):
        call_command('seed_demo')

        # Une donnée « réelle » créée avant le seed.
        real_student = Student.objects.create(
            matricule='ETU-2026-9999',
            last_name='REEL',
            first_name='Client',
            date_of_birth='2002-01-01',
            place_of_birth='Cotonou',
            gender='M',
            address='Cotonou',
        )

        call_command('seed_demo', '--delete')

        self.assertFalse(
            Student.objects.filter(matricule__startswith='DEMO-').exists(),
        )
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(StudentFee.objects.exists())
        self.assertFalse(Enrollment.objects.exists())
        self.assertFalse(PaymentSchedule.objects.exists())
        self.assertFalse(StudentScholarship.objects.exists())
        self.assertFalse(Notification.objects.exists())
        self.assertFalse(AuditLog.objects.exists())
        self.assertFalse(
            Parent.objects.filter(student_links__isnull=True).exists(),
        )

        # La donnée réelle est conservée.
        self.assertTrue(Student.objects.filter(pk=real_student.pk).exists())

        real_student.delete()

    def test_delete_removes_demo_configuration(self):
        call_command('seed_demo')
        call_command('seed_demo', '--delete')

        # L'année académique et les barèmes de démonstration ont été
        # supprimés (aucune donnée réelle ne les utilisait).
        self.assertFalse(
            AcademicYear.objects.filter(name='2026-2027').exists(),
        )


class HealthEndpointTests(APITestCase, TokenMixin):
    """État des services mesuré (endpoint #4)."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_health_requires_authentication(self):
        response = self.client.get('/api/v1/health/')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_health_reports_measured_services(self):
        self.auth_role('SUPERADMIN')
        response = self.client.get('/api/v1/health/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        services = {
            service['key']: service
            for service in response.data['services']
        }
        # Vérifications réelles : API en répondant, requête SQL exécutée,
        # table notifications interrogée, QR réellement généré.
        self.assertEqual(services['api']['status'], 'operational')
        self.assertEqual(services['database']['status'], 'operational')
        self.assertEqual(services['notifications']['status'], 'operational')
        self.assertEqual(services['student_cards']['status'], 'operational')
        # L'intégration ISGG n'est jamais déclarée opérationnelle sans
        # configuration réelle.
        self.assertEqual(services['isgg']['status'], 'not_configured')
        self.assertEqual(response.data['status'], 'ok')

    def test_health_forbidden_to_parent(self):
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/health/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
