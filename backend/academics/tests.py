
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin
from academics.models import AcademicYear, Program


class AcademicYearTests(APITestCase, TokenMixin):
    """Années académiques : droits et validations."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']
        self.year = self.scenario['year']

    def _payload(self, **overrides):
        payload = {
            'name': '2027-2028',
            'start_date': '2027-10-01',
            'end_date': '2028-09-30',
            'is_current': False,
            'is_active': True,
        }
        payload.update(overrides)
        return payload

    def test_directeur_creates_year(self):
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            '/api/v1/academic-years/', self._payload(), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            AcademicYear.objects.filter(name='2027-2028').exists(),
        )

    def test_comptable_cannot_create_year(self):
        self.auth_role('COMPTABLE')
        response = self.client.post(
            '/api/v1/academic-years/', self._payload(), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_scolarite_cannot_create_year(self):
        self.auth_role('SCOLARITE')
        response = self.client.post(
            '/api/v1/academic-years/', self._payload(), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_end_date_must_follow_start_date(self):
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            '/api/v1/academic-years/',
            self._payload(start_date='2027-10-01', end_date='2027-01-01'),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('end_date', str(response.data))

    def test_only_one_current_year(self):
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            '/api/v1/academic-years/',
            self._payload(is_current=True),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('is_current', str(response.data))

    def test_student_sees_only_active_years(self):
        AcademicYear.objects.create(
            name='Archive-2020',
            start_date='2020-10-01',
            end_date='2021-09-30',
            is_active=False,
        )

        self.auth_role('ETUDIANT')
        response = self.client.get('/api/v1/academic-years/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        names = [item['name'] for item in response.data['results']]
        self.assertNotIn('Archive-2020', names)
        self.assertIn(self.year.name, names)


class ProgramTests(APITestCase, TokenMixin):
    """Filières, niveaux et associations."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_directeur_creates_program_and_level(self):
        self.auth_role('DIRECTEUR')

        response = self.client.post(
            '/api/v1/programs/',
            {'code': 'GEST', 'name': 'Gestion'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        response = self.client.post(
            '/api/v1/levels/',
            {'code': 'L3', 'name': 'Licence 3', 'rank': 3},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_duplicate_program_code_rejected(self):
        self.auth_role('DIRECTEUR')
        response = self.client.post(
            '/api/v1/programs/',
            {'code': 'INFO', 'name': 'Informatique bis'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_program_list_includes_levels(self):
        self.auth_role('COMPTABLE')
        response = self.client.get('/api/v1/programs/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        info = next(
            item for item in response.data['results']
            if item['code'] == 'INFO'
        )
        self.assertTrue(info['levels'])
        self.assertEqual(info['levels'][0]['code'], 'L1')

    def test_parent_cannot_create_program_level(self):
        self.auth_role('PARENT')
        response = self.client.post(
            '/api/v1/program-levels/',
            {'program': 'x', 'level': 'y'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
