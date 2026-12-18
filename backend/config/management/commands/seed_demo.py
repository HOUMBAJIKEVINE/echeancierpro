"""
Jeu de données de démonstration ÉchéancierPro.

Les données de démonstration sont clairement identifiables :
  - matricules `DEMO-*` ;
  - adresses e-mail `@demo.echeancierpro.local` ;
  - reçus `REC-DEMO-*`.

Elles sont créées par `python manage.py seed_demo` et supprimées
uniquement (sans toucher aux données réelles) par
`python manage.py seed_demo --delete`.

Aucune de ces données n'est utilisée par l'application en production.
"""

import datetime as dt

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from academics.models import AcademicYear, Level, Program, ProgramLevel
from config import factories
from enrollments.models import Enrollment
from finance.models import FeeCategory, FeeStructure, StudentFee, StudentScholarship
from finance.services import (
    apply_scholarship,
    enrollment_financial_summary,
    generate_fees_for_enrollment,
)
from notifications.models import Notification
from payments.models import Payment, PaymentAllocation, PaymentCorrection
from payments.services import register_payment, validate_payment
from schedules.models import (
    PaymentSchedule,
    ScheduleInstallment,
    SchedulePolicy,
)
from students.models import Parent, Student, StudentParent
from audit.models import AuditLog

User = get_user_model()

DEMO_PREFIX = factories.DEMO_MATRICULE_PREFIX
DEMO_DOMAIN = factories.DEMO_EMAIL_DOMAIN

# (matricule suffixe, nom, prénom, genre, filière/niveau)
STUDENTS = [
    ('0001', 'ZINSOU', 'Amani', 'M', 'INFO_L1'),
    ('0002', 'HOUNKPE', 'Solange', 'F', 'INFO_L1'),
    ('0003', 'AGBOSSOU', 'Kofi', 'M', 'INFO_L1'),
    ('0004', 'DJOSSOU', 'Rachel', 'F', 'INFO_L1'),
    ('0005', 'TAMAKLO', 'Bruno', 'M', 'INFO_L2'),
    ('0006', 'SOSSOU', 'Prisca', 'F', 'INFO_L2'),
    ('0007', 'AHISSOU', 'Éric', 'M', 'INFO_L2'),
    ('0008', 'GBAGUIDI', 'Nadège', 'F', 'INFO_L2'),
    ('0009', 'AKPO', 'Elom', 'M', 'INFO_L1'),
    ('0010', 'LOKO', 'Sédjro', 'M', 'INFO_L1'),
    ('0011', 'ADJOVI', 'Mireille', 'F', 'INFO_L1'),
    ('0012', 'KOUDJO', 'Isaac', 'M', 'INFO_L1'),
]

# Paiements validés : (suffixe matricule, montant)
VALIDATED_PAYMENTS = [
    ('0001', None),   # soldé intégralement
    ('0002', None),   # soldé intégralement
    ('0003', 100000),
    ('0004', 100000),
    ('0005', 150000),
    ('0006', 150000),
]

# Paiement enregistré mais non validé (à valider par le comptable).
REGISTERED_PAYMENTS = [
    ('0007', 50000),
]


class Command(BaseCommand):
    help = (
        "Crée un jeu de données de démonstration (matricules DEMO-*, "
        "e-mails @demo.echeancierpro.local). Utiliser --delete pour "
        "supprimer exclusivement ces données."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--delete',
            action='store_true',
            help="Supprime uniquement les données de démonstration.",
        )

    # ------------------------------------------------------------------
    # Entrée
    # ------------------------------------------------------------------
    def handle(self, *args, **options):
        if options['delete']:
            self.delete_demo()
        else:
            self.seed()

    # ------------------------------------------------------------------
    # Création
    # ------------------------------------------------------------------
    @transaction.atomic
    def seed(self):
        self.stdout.write("Création des données de démonstration...")

        users = factories.create_users()
        year = factories.create_academic_year('2026-2027')

        levels = {
            'L1': Level.objects.get_or_create(
                code='L1',
                defaults={'name': 'Licence 1', 'rank': 1},
            )[0],
            'L2': Level.objects.get_or_create(
                code='L2',
                defaults={'name': 'Licence 2', 'rank': 2},
            )[0],
        }
        program = Program.objects.get_or_create(
            code='INFO',
            defaults={'name': 'Génie Informatique'},
        )[0]

        program_levels = {
            'INFO_L1': ProgramLevel.objects.get_or_create(
                program=program, level=levels['L1'],
            )[0],
            'INFO_L2': ProgramLevel.objects.get_or_create(
                program=program, level=levels['L2'],
            )[0],
        }

        # Barèmes : Licence 1 (250 000) et Licence 2 (300 000).
        # create_fee_structure crée aussi la catégorie « Scolarité ».
        factories.create_fee_structure(
            program_levels['INFO_L1'], year, amount=250000,
        )
        tuition_category = FeeCategory.objects.get(code='SCOLARITE')

        structure_l2, _ = FeeStructure.objects.get_or_create(
            category=tuition_category,
            academic_year=year,
            program_level=program_levels['INFO_L2'],
            defaults={'amount': 300000},
        )
        structure_l2.amount = 300000
        structure_l2.is_active = True
        structure_l2.save(update_fields=['amount', 'is_active'])

        factories.create_annexe_fee_structure(program_levels['INFO_L1'], year)
        factories.create_annexe_fee_structure(program_levels['INFO_L2'], year)

        policy = factories.create_schedule_policy(
            year,
            first_installment=100000,
            configured_by=users['DIRECTEUR'],
        )

        factories.create_scholarship('BOURSE50', 50)
        factories.create_scholarship('BOURSE70', 70)

        parent_user_parent = Parent.objects.filter(
            user=users['PARENT'],
        ).first()
        if parent_user_parent is None:
            parent_user_parent = factories.create_parent(
                user=users['PARENT'],
                last_name='DEMO Famille',
                first_name='Responsable',
            )

        enrollments = {}

        for suffix, last_name, first_name, gender, pl_key in STUDENTS:
            matricule = f"{DEMO_PREFIX}{suffix}"

            student = factories.create_student(
                matricule=matricule,
                last_name=last_name,
                first_name=first_name,
                gender=gender,
                date_of_birth=dt.date(2003, (int(suffix) % 12) + 1, 12),
                place_of_birth='Cotonou',
                phone=f"+229 9{suffix[:2]} {suffix[2:]} {suffix[2:]} {suffix[2:]}",
                address='Cotonou, Bénin',
            )

            # Le compte ETUDIANT est lié au premier dossier étudiant.
            if student.user_id is None and suffix == '0001':
                student.user = users['ETUDIANT']
                student.save(update_fields=['user', 'updated_at'])

            if not student.parent_links.exists():
                parent = factories.create_parent(
                    last_name=last_name,
                    first_name='Parent de ' + first_name,
                    phone=f"+229 95 {suffix[2:]} {suffix[2:]} {suffix[2:]}",
                )
                factories.link_parent(student, parent)
            # Le compte PARENT de démonstration suit plusieurs enfants
            # (dont ceux dotés d'échéanciers).
            if suffix in ('0001', '0002', '0005', '0012'):
                factories.link_parent(
                    student, parent_user_parent, primary=False,
                )

            enrollment = factories.create_enrollment(
                student,
                year,
                program_levels[pl_key],
                status=Enrollment.Status.VALIDATED,
            )
            generate_fees_for_enrollment(enrollment)
            enrollments[suffix] = enrollment

        # --- Bourses -------------------------------------------------
        self._seed_scholarships(enrollments)

        # --- Paiements ------------------------------------------------
        self._seed_payments(enrollments, users)

        # --- Échéanciers ----------------------------------------------
        self._seed_schedules(enrollments, users, policy)

        self.stdout.write(self.style.SUCCESS(
            "Données de démonstration créées : "
            f"{Student.objects.filter(matricule__startswith=DEMO_PREFIX).count()} "
            f"étudiant(s), "
            f"{Enrollment.objects.filter(student__matricule__startswith=DEMO_PREFIX).count()} "
            f"inscription(s), "
            f"{Payment.objects.filter(enrollment__student__matricule__startswith=DEMO_PREFIX).count()} "
            f"paiement(s)."
        ))
        self.stdout.write("Comptes : " + ", ".join(
            f"{role.lower()}@{DEMO_DOMAIN}" for role in User.Roles.values
        ))
        self.stdout.write(f"Mot de passe : {factories.DEMO_PASSWORD}")

    def _seed_scholarships(self, enrollments):
        scholarship_50 = factories.create_scholarship('BOURSE50', 50)
        scholarship_70 = factories.create_scholarship('BOURSE70', 70)

        approved, _ = StudentScholarship.objects.get_or_create(
            enrollment=enrollments['0010'],
            scholarship=scholarship_50,
            defaults={'status': StudentScholarship.Status.APPROVED},
        )
        if approved.status != StudentScholarship.Status.APPROVED:
            approved.status = StudentScholarship.Status.APPROVED
            approved.save(update_fields=['status', 'updated_at'])
        apply_scholarship(approved)

        StudentScholarship.objects.get_or_create(
            enrollment=enrollments['0011'],
            scholarship=scholarship_70,
            defaults={'status': StudentScholarship.Status.PENDING},
        )

    def _seed_payments(self, enrollments, users):
        comptable = users['COMPTABLE']
        today = timezone.localdate()
        sequence = 0

        for suffix, amount in VALIDATED_PAYMENTS:
            enrollment = enrollments[suffix]
            if Payment.objects.filter(enrollment=enrollment).exists():
                continue

            summary = enrollment_financial_summary(enrollment)
            target = amount or summary['remaining']
            if target <= 0:
                continue

            sequence = self._pay_across_fees(
                enrollment=enrollment,
                target=target,
                comptable=comptable,
                first_receipt=sequence,
                payment_date=today - dt.timedelta(days=30 - sequence),
                method='CASH' if sequence % 2 else 'MOBILE_MONEY',
                notes="Données de démonstration.",
                validate=True,
            )

        for suffix, amount in REGISTERED_PAYMENTS:
            enrollment = enrollments[suffix]
            if Payment.objects.filter(enrollment=enrollment).exists():
                continue

            sequence = self._pay_across_fees(
                enrollment=enrollment,
                target=amount,
                comptable=comptable,
                first_receipt=sequence,
                payment_date=today - dt.timedelta(days=2),
                method='BANK_TRANSFER',
                notes="Données de démonstration (à valider).",
                validate=False,
            )

    @staticmethod
    def _pay_across_fees(*, enrollment, target, comptable, first_receipt,
                         payment_date, method, notes, validate):
        """
        Enregistre `target` FCFA en répartissant sur les frais ouverts
        (frais de scolarité d'abord). Retourne la séquence de reçus.
        """
        from finance.models import StudentFee
        from payments.services import committed_for_fee

        sequence = first_receipt
        paid = 0

        fees = enrollment.fees.exclude(
            status=StudentFee.Status.CANCELLED,
        ).order_by('-category__is_tuition')

        for fee in fees:
            if paid >= target:
                break

            remaining = fee.net_amount - committed_for_fee(fee)
            if remaining <= 0:
                continue

            amount = min(target - paid, remaining)
            sequence += 1
            receipt = f"REC-DEMO-{sequence:04d}"

            payment = register_payment(
                enrollment=enrollment,
                student_fee=fee,
                amount=amount,
                payment_date=payment_date,
                method=method,
                official_receipt_reference=receipt,
                notes=notes,
                created_by=comptable,
            )
            if validate:
                validate_payment(payment, user=comptable)

            paid += amount

        return sequence

    def _seed_schedules(self, enrollments, users, policy):
        parent_user = users['PARENT']
        directeur = users['DIRECTEUR']
        deadline = policy.balance_deadline

        # Proposition EN ATTENTE (0012) et échéancier APPROUVÉ (0005).
        plans = [
            ('0012', PaymentSchedule.Status.PENDING, None),
            ('0005', PaymentSchedule.Status.APPROVED, directeur),
        ]

        for suffix, status, reviewer in plans:
            enrollment = enrollments[suffix]

            if PaymentSchedule.objects.filter(
                enrollment=enrollment,
                status__in=[
                    PaymentSchedule.Status.PENDING,
                    PaymentSchedule.Status.APPROVED,
                    PaymentSchedule.Status.COMPLETED,
                ],
            ).exists():
                continue

            summary = enrollment_financial_summary(enrollment)
            total = summary['remaining']
            if total <= 0:
                continue

            count = 3
            base = total // count
            amounts = [base] * count
            amounts[-1] += total - base * count

            schedule = PaymentSchedule.objects.create(
                enrollment=enrollment,
                policy=policy,
                requested_by=parent_user,
                total_amount=total,
                notes="Échéancier de démonstration.",
                status=status,
            )

            step = max(1, (deadline - timezone.localdate()).days // (count + 1))
            for index, amount in enumerate(amounts, start=1):
                ScheduleInstallment.objects.create(
                    payment_schedule=schedule,
                    installment_number=index,
                    due_date=timezone.localdate()
                    + dt.timedelta(days=step * index),
                    amount=amount,
                )

            if status == PaymentSchedule.Status.APPROVED:
                schedule.reviewed_by = reviewer
                schedule.reviewed_at = timezone.now()
                schedule.save(update_fields=[
                    'reviewed_by', 'reviewed_at', 'updated_at',
                ])

            schedule.full_clean()
            schedule.save()

    # ------------------------------------------------------------------
    # Suppression (uniquement les données de démonstration)
    # ------------------------------------------------------------------
    @transaction.atomic
    def delete_demo(self):
        students = Student.objects.filter(
            matricule__startswith=DEMO_PREFIX,
        )
        student_ids = list(students.values_list('id', flat=True))
        enrollments = Enrollment.objects.filter(student_id__in=student_ids)
        enrollment_ids = list(enrollments.values_list('id', flat=True))

        counts = {}

        payments = Payment.objects.filter(enrollment_id__in=enrollment_ids)
        counts['paiements'] = PaymentAllocation.objects.filter(
            payment__in=payments,
        ).count() + PaymentCorrection.objects.filter(
            payment__in=payments,
        ).count()
        PaymentAllocation.objects.filter(payment__in=payments).delete()
        PaymentCorrection.objects.filter(payment__in=payments).delete()
        counts['paiements'] += payments.count()
        payments.delete()

        schedules = PaymentSchedule.objects.filter(
            enrollment_id__in=enrollment_ids,
        )
        counts['échéanciers'] = ScheduleInstallment.objects.filter(
            payment_schedule__in=schedules,
        ).count()
        ScheduleInstallment.objects.filter(
            payment_schedule__in=schedules,
        ).delete()
        counts['échéanciers'] += schedules.count()
        schedules.delete()

        counts['bourses'] = StudentScholarship.objects.filter(
            enrollment_id__in=enrollment_ids,
        ).count()
        StudentScholarship.objects.filter(
            enrollment_id__in=enrollment_ids,
        ).delete()

        counts['frais'] = 0
        for enrollment in enrollments:
            counts['frais'] += enrollment.fees.count()
        StudentFee.objects.filter(enrollment_id__in=enrollment_ids).delete()

        counts['inscriptions'] = len(enrollment_ids)
        enrollments.delete()

        # Parents exclusivement rattachés aux étudiants de démonstration
        # (un parent partagé avec un dossier réel est conservé).
        candidates = Parent.objects.filter(
            student_links__student_id__in=student_ids,
        ).distinct()
        parents = [
            parent for parent in candidates
            if not parent.student_links.exclude(
                student_id__in=student_ids,
            ).exists()
        ]

        counts['liens parentaux'] = StudentParent.objects.filter(
            student_id__in=student_ids,
        ).count()
        StudentParent.objects.filter(student_id__in=student_ids).delete()

        counts['parents'] = len(parents)
        for parent in parents:
            parent.delete()

        counts['étudiants'] = len(student_ids)
        students.delete()

        # Configuration de démonstration : barèmes, politique et année
        # académique, uniquement si aucune donnée réelle ne les utilise.
        used_year = Enrollment.objects.filter(
            academic_year__name='2026-2027',
        ).count()
        if used_year == 0:
            year = AcademicYear.objects.filter(name='2026-2027').first()
            if year is not None:
                structures = FeeStructure.objects.filter(academic_year=year)
                counts['barèmes'] = structures.count()
                structures.delete()

                policies = SchedulePolicy.objects.filter(academic_year=year)
                counts['politiques'] = policies.count()
                policies.delete()

                year.delete()
                counts['années académiques'] = 1

        demo_users = User.objects.filter(email__endswith=f"@{DEMO_DOMAIN}")
        user_ids = list(demo_users.values_list('id', flat=True))

        counts['notifications'] = Notification.objects.filter(
            recipient_id__in=user_ids,
        ).count()
        Notification.objects.filter(recipient_id__in=user_ids).delete()

        counts['journaux audit'] = AuditLog.objects.filter(
            actor_email__endswith=f"@{DEMO_DOMAIN}",
        ).count()
        AuditLog.objects.filter(
            actor_email__endswith=f"@{DEMO_DOMAIN}",
        ).delete()

        counts['comptes'] = len(user_ids)
        demo_users.delete()

        self.stdout.write(
            self.style.SUCCESS(
                "Données de démonstration supprimées : "
                + ", ".join(f"{k}={v}" for k, v in counts.items())
            )
        )
