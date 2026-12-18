
"""
Fabrique de données de test et de démonstration.

Utilisée par :
  - les tests automatisés (`manage.py test`) ;
  - la commande `seed_demo` qui crée un jeu de données de démonstration
    clairement séparé des données réelles (matricules `DEMO-*`,
    adresses `@demo.echeancierpro.local`).

Aucune de ces fonctions n'est appelée par l'application en production.
"""

import datetime as dt

from django.contrib.auth import get_user_model

from academics.models import AcademicYear, Level, Program, ProgramLevel
from enrollments.models import Enrollment
from finance.models import FeeCategory, FeeStructure, Scholarship
from schedules.models import SchedulePolicy
from students.models import Parent, Student, StudentParent

User = get_user_model()

DEMO_PASSWORD = 'Demo-Prov-2026!'
DEMO_EMAIL_DOMAIN = 'demo.echeancierpro.local'
DEMO_MATRICULE_PREFIX = 'DEMO-'


def create_users(password=DEMO_PASSWORD, domain=DEMO_EMAIL_DOMAIN):
    """Un compte actif par rôle."""
    users = {}
    for role in User.Roles.values:
        email = f"{role.lower()}@{domain}"
        user = User.objects.filter(email=email).first()
        if user is None:
            user = User.objects.create_user(
                email=email,
                password=password,
                role=role,
                first_name=role.capitalize(),
                last_name='Démo',
                phone='+229 90 00 00 00',
            )
        else:
            user.is_active = True
            user.save(update_fields=['is_active'])
        users[role] = user
    return users


def create_academic_year(name='2026-2027', start=None, end=None):
    year, _ = AcademicYear.objects.get_or_create(
        name=name,
        defaults={
            'start_date': start or dt.date(2026, 10, 1),
            'end_date': end or dt.date(2027, 9, 30),
            'is_current': True,
            'is_active': True,
        },
    )
    return year


def create_program_level(program_code='INFO', program_name='Génie Informatique',
                         level_code='L1', level_name='Licence 1', rank=1):
    program, _ = Program.objects.get_or_create(
        code=program_code,
        defaults={'name': program_name},
    )
    level, _ = Level.objects.get_or_create(
        code=level_code,
        defaults={'name': level_name, 'rank': rank},
    )
    program_level, _ = ProgramLevel.objects.get_or_create(
        program=program,
        level=level,
    )
    return program_level


def create_fee_structure(program_level, academic_year, amount=250000,
                         label='Frais de scolarité'):
    category, _ = FeeCategory.objects.get_or_create(
        code='SCOLARITE',
        defaults={
            'name': label,
            'is_tuition': True,
            'description': 'Frais de scolarité annuels',
        },
    )
    structure, _ = FeeStructure.objects.get_or_create(
        category=category,
        academic_year=academic_year,
        program_level=program_level,
        defaults={'amount': amount},
    )
    return structure


def create_annexe_fee_structure(program_level, academic_year, amount=15000):
    category, _ = FeeCategory.objects.get_or_create(
        code='ANNEXE',
        defaults={'name': 'Frais annexes', 'is_tuition': False},
    )
    structure, _ = FeeStructure.objects.get_or_create(
        category=category,
        academic_year=academic_year,
        program_level=program_level,
        defaults={'amount': amount},
    )
    return structure


def create_student(matricule=None, last_name='ZINSOU', first_name='Amani',
                   **kwargs):
    defaults = {
        'last_name': last_name,
        'first_name': first_name,
        'date_of_birth': dt.date(2003, 4, 12),
        'place_of_birth': 'Cotonou',
        'gender': Student.Gender.MALE,
        'email': '',
        'phone': '+229 91 11 11 11',
        'address': 'Cotonou, Bénin',
        'status': Student.Status.ACTIVE,
    }
    defaults.update(kwargs)

    if matricule:
        defaults['matricule'] = matricule

    if 'matricule' in defaults:
        student, _ = Student.objects.get_or_create(
            matricule=defaults.pop('matricule'),
            defaults=defaults,
        )
        return student

    from students.serializers import generate_matricule

    defaults['matricule'] = generate_matricule()
    return Student.objects.create(**defaults)


def create_parent(user=None, last_name='ZINSOU', first_name='Rachel',
                  phone='+229 92 22 22 22'):
    parent = Parent.objects.create(
        last_name=last_name,
        first_name=first_name,
        phone=phone,
        email='',
        address='Cotonou, Bénin',
        user=user,
    )
    return parent


def link_parent(student, parent, *, relationship=None, primary=True,
                can_view_finances=True, receives_notifications=True):
    link, _ = StudentParent.objects.get_or_create(
        student=student,
        parent=parent,
        defaults={
            'relationship': relationship or StudentParent.Relationship.MOTHER,
            'is_primary': primary,
            'can_view_finances': can_view_finances,
            'receives_notifications': receives_notifications,
        },
    )
    return link


def create_enrollment(student, academic_year, program_level,
                      enrollment_type=Enrollment.EnrollmentType.NEW,
                      status=Enrollment.Status.PENDING, reference=None):
    defaults = {
        'student': student,
        'academic_year': academic_year,
        'program_level': program_level,
        'enrollment_type': enrollment_type,
        'enrollment_date': academic_year.start_date,
        'status': status,
    }
    if reference:
        defaults['reference'] = reference

    enrollment = Enrollment.objects.filter(
        student=student,
        academic_year=academic_year,
    ).first()

    if enrollment:
        return enrollment

    import uuid as _uuid

    defaults['reference'] = reference or (
        f"INS-DEMO-{_uuid.uuid4().hex[:8].upper()}"
    )
    return Enrollment.objects.create(**defaults)


def create_schedule_policy(academic_year, first_installment=100000,
                           configured_by=None):
    policy, _ = SchedulePolicy.objects.get_or_create(
        academic_year=academic_year,
        defaults={
            'first_installment_amount': first_installment,
            'balance_deadline': academic_year.end_date,
            'configured_by': configured_by or User.objects.filter(
                role='DIRECTEUR',
            ).first() or User.objects.filter(is_superuser=True).first(),
            'is_active': True,
        },
    )
    return policy


def create_scholarship(code='BOURSE50', percentage=50):
    scholarship, _ = Scholarship.objects.get_or_create(
        code=code,
        defaults={
            'name': f'Bourse de {percentage} %',
            'percentage': percentage,
            'is_active': True,
        },
    )
    return scholarship


def build_scenario():
    """
    Scénario complet utilisé par les tests : comptes, année, filière,
    barèmes, étudiants, parents et inscriptions validées.
    """
    users = create_users()
    year = create_academic_year()
    program_level = create_program_level()
    create_fee_structure(program_level, year, amount=250000)
    create_annexe_fee_structure(program_level, year, amount=15000)

    student = create_student(
        matricule=f"{DEMO_MATRICULE_PREFIX}0001",
        last_name='ZINSOU',
        first_name='Amani',
    )
    # Le compte ETUDIANT est lié au dossier étudiant.
    if student.user_id != users['ETUDIANT'].id:
        student.user = users['ETUDIANT']
        student.save(update_fields=['user', 'updated_at'])

    parent = create_parent(user=users['PARENT'])
    link_parent(student, parent)

    enrollment = create_enrollment(
        student,
        year,
        program_level,
        status=Enrollment.Status.VALIDATED,
    )

    student2 = create_student(
        matricule=f"{DEMO_MATRICULE_PREFIX}0002",
        last_name='HOUNKPE',
        first_name='Solange',
        gender=Student.Gender.FEMALE,
    )
    enrollment2 = create_enrollment(
        student2,
        year,
        program_level,
        status=Enrollment.Status.VALIDATED,
    )

    from finance.services import generate_fees_for_enrollment

    generate_fees_for_enrollment(enrollment)
    generate_fees_for_enrollment(enrollment2)

    create_schedule_policy(year, configured_by=users['DIRECTEUR'])

    return {
        'users': users,
        'year': year,
        'program_level': program_level,
        'student': student,
        'student2': student2,
        'parent': parent,
        'enrollment': enrollment,
        'enrollment2': enrollment2,
    }
