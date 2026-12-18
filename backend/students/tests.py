
import datetime as dt

from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APITestCase

from config.factories import build_scenario
from config.test_mixins import TokenMixin
from students.models import Student


class StudentApiTests(APITestCase, TokenMixin):
    """CRUD étudiants, permissions et liaisons parents."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def test_scolarite_can_create_student(self):
        self.auth_role('SCOLARITE')
        response = self.client.post(
            '/api/v1/students/',
            {
                'last_name': 'ADEYEMI',
                'first_name': 'Kofi',
                'date_of_birth': '2003-06-15',
                'place_of_birth': 'Parakou',
                'gender': 'M',
                'address': 'Parakou',
                'phone': '+229 95 55 55 55',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data['matricule'].startswith('ETU-'))

    def test_duplicate_matricule_rejected(self):
        self.auth_role('SCOLARITE')
        payload = {
            'matricule': self.scenario['student'].matricule,
            'last_name': 'DOULAS',
            'first_name': 'Bruno',
            'date_of_birth': '2002-02-02',
            'place_of_birth': 'Lome',
            'gender': 'M',
            'address': 'Lome',
        }
        response = self.client.post('/api/v1/students/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('matricule', str(response.data))

    def test_parent_only_sees_own_children(self):
        self.auth_role('PARENT')
        response = self.client.get('/api/v1/students/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        matricules = [
            item['matricule'] for item in response.data['results']
        ]
        self.assertIn(self.scenario['student'].matricule, matricules)
        self.assertNotIn(self.scenario['student2'].matricule, matricules)

    def test_student_only_sees_own_file(self):
        self.auth_role('ETUDIANT')
        response = self.client.get('/api/v1/students/')
        matricules = [item['matricule'] for item in response.data['results']]
        self.assertEqual(matricules, [self.scenario['student'].matricule])

    def test_student_cannot_register_payment(self):
        self.auth_role('ETUDIANT')
        response = self.client.post(
            '/api/v1/payments/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_student_fee_write_forbidden_to_student(self):
        self.auth_role('ETUDIANT')
        response = self.client.post(
            '/api/v1/student-fees/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_parent_link_created_and_unique_primary(self):
        self.auth_role('SCOLARITE')
        student2 = self.scenario['student2']
        parent = self.scenario['parent']

        response = self.client.post(
            '/api/v1/student-parents/',
            {
                'student': str(student2.id),
                'parent': str(parent.id),
                'relationship': 'MOTHER',
                'is_primary': True,
                'can_view_finances': True,
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        # Le même parent ne peut pas être principal sur deux étudiants ?
        # (la contrainte porte sur un seul principal PAR étudiant)
        response = self.client.post(
            '/api/v1/student-parents/',
            {
                'student': str(student2.id),
                'parent': str(parent.id),
                'relationship': 'OTHER',
                'is_primary': True,
                'can_view_finances': True,
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class StudentImportTests(APITestCase, TokenMixin):
    """Import CSV : aperçu, validation, doublons, commit."""

    def setUp(self):
        self.scenario = build_scenario()
        self.users = self.scenario['users']

    def _csv(self, content):
        return SimpleUploadedFile(
            'etudiants.csv',
            content.encode('utf-8-sig'),
            content_type='text/csv',
        )

    def _preview(self, content, role='SCOLARITE'):
        self.auth_role(role)
        return self.client.post(
            '/api/v1/students/import/',
            {'file': self._csv(content), 'mode': 'preview'},
            format='multipart',
        )

    HEADER = (
        'matricule,last_name,first_name,date_of_birth,gender,email,phone,'
        'parent_last_name,parent_first_name,parent_phone,relationship\n'
    )

    def test_preview_validates_and_flags_duplicates(self):
        content = (
            self.HEADER
            + ',KOUASSI,Rachel,2004-03-03,F,rachel@example.com,90112233,'
              'KOUASSI,Samuel,90445566,Père\n'
            + ',,SansNom,2004-04-04,M,,90778899,,,,\n'
            + f'{self.scenario["student"].matricule},ZINSOU,Amani,'
              '2003-04-12,M,,90998877,,,,\n'
        )

        response = self._preview(content)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total'], 3)
        self.assertEqual(response.data['valid'], 1)
        self.assertEqual(response.data['errors'], 1)
        self.assertEqual(response.data['duplicates'], 1)

    def test_commit_creates_students_and_parents(self):
        content = (
            self.HEADER
            + ',KOUASSI,Rachel,2004-03-03,F,rachel@example.com,90112233,'
              'KOUASSI,Samuel,90445566,Père\n'
            + ',HOUNKPE,Pierre,2005-05-05,M,pierre@example.com,90119988,,,,\n'
        )

        self.auth_role('SCOLARITE')
        response = self.client.post(
            '/api/v1/students/import/',
            {'file': self._csv(content), 'mode': 'commit'},
            format='multipart',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['created'], 2)
        self.assertEqual(response.data['links_created'], 1)

        self.assertTrue(
            Student.objects.filter(last_name='KOUASSI').exists(),
            "L'étudiant importé doit exister après le commit.",
        )

        # Un import identique ne doit rien créer de nouveau.
        self.logout()
        self.auth_role('SCOLARITE')
        response = self.client.post(
            '/api/v1/students/import/',
            {'file': self._csv(content), 'mode': 'commit'},
            format='multipart',
        )
        self.assertEqual(response.data['created'], 0)
        self.assertEqual(response.data['duplicates'], 2)

    def test_import_forbidden_to_comptable(self):
        response = self._preview(
            self.HEADER + 'X,Y,2004-01-01,M,,90112233,,,,\n',
            role='COMPTABLE',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_import_rejects_unknown_headers(self):
        response = self._preview('col1,col2\n1,2\n')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_import_rejects_bad_extension(self):
        self.auth_role('SCOLARITE')
        bad = SimpleUploadedFile(
            'virus.exe', b' contenu ', content_type='application/octet-stream',
        )
        response = self.client.post(
            '/api/v1/students/import/',
            {'file': bad, 'mode': 'preview'},
            format='multipart',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
