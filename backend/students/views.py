
from django.contrib.auth import get_user_model
from django.db.models import Count, Prefetch, Q
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.models import DataImport
from audit.services import log_action

from .import_service import ImportFileError, commit_file, parse_file
from .models import Parent, Student, StudentParent
from .serializers import (
    ParentAccountSerializer,
    ParentSerializer,
    StudentAccountSerializer,
    StudentImportReportSerializer,
    StudentImportRequestSerializer,
    StudentParentSerializer,
    StudentSerializer,
)

User = get_user_model()


class StudentViewSet(viewsets.ModelViewSet):
    """
    Dossiers étudiants.

    Écriture : SUPERADMIN et SCOLARITÉ.
    Lecture : personnel autorisé, étudiant (le sien) et parents
    (ses enfants uniquement).
    """

    serializer_class = StudentSerializer
    search_fields = ['matricule', 'last_name', 'first_name', 'email', 'phone']
    filterset_fields = ['status', 'gender']
    ordering_fields = ['last_name', 'first_name', 'matricule', 'created_at']
    ordering = ['last_name', 'first_name']
    write_roles = ('SUPERADMIN', 'SCOLARITE')
    http_method_names = ['get', 'post', 'patch', 'put', 'head']

    def get_permissions(self):
        from accounts.permissions import HasRole
        from rest_framework.permissions import IsAuthenticated

        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*self.write_roles)]
        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return Student.objects.none()
        user = self.request.user
        qs = Student.objects.select_related('user').prefetch_related(
            Prefetch('parent_links', queryset=StudentParent.objects.select_related('parent')),
        )
        qs = qs.annotate(enrollment_count=Count('enrollments', distinct=True))

        if user.role == 'ETUDIANT':
            return qs.filter(user=user)
        if user.role == 'PARENT':
            return qs.filter(parent_links__parent__user=user).distinct()
        return qs

    def perform_create(self, serializer):
        student = serializer.save()
        log_action(
            request=self.request,
            action='CREATE',
            entity='Student',
            entity_id=student.id,
            summary=f"Création du dossier {student.matricule}",
        )

    def perform_update(self, serializer):
        student = serializer.save()
        log_action(
            request=self.request,
            action='UPDATE',
            entity='Student',
            entity_id=student.id,
            summary=f"Mise à jour du dossier {student.matricule}",
        )

    @action(detail=True, methods=['post'], url_path='account')
    def create_account(self, request, pk=None):
        """Crée et lie un compte ETUDIANT au dossier étudiant."""
        student = self.get_object()

        if student.user_id:
            return Response(
                {'error': {
                    'code': 'account_exists',
                    'detail': "Ce dossier est déjà lié à un compte.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = StudentAccountSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()

        student.user = user
        student.save(update_fields=['user', 'updated_at'])

        log_action(
            request=request,
            action='CREATE',
            entity='User',
            entity_id=user.id,
            summary=(
                f"Création du compte étudiant {user.email} "
                f"pour {student.matricule}"
            ),
        )

        return Response(
            {
                'detail': "Compte étudiant créé.",
                'email': user.email,
            },
            status=status.HTTP_201_CREATED,
        )


class ParentViewSet(viewsets.ModelViewSet):
    """Parents et tuteurs. Écriture : SUPERADMIN et SCOLARITÉ."""

    serializer_class = ParentSerializer
    search_fields = ['last_name', 'first_name', 'email', 'phone']
    filterset_fields = ['is_active']
    ordering_fields = ['last_name', 'first_name', 'created_at']
    ordering = ['last_name']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']

    def get_permissions(self):
        from accounts.permissions import HasRole
        from rest_framework.permissions import IsAuthenticated

        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole('SUPERADMIN', 'SCOLARITE')]
        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return Parent.objects.none()
        user = self.request.user
        qs = Parent.objects.all().annotate(
            children_count=Count('student_links', distinct=True),
        ).prefetch_related(
            Prefetch(
                'student_links',
                queryset=StudentParent.objects.select_related('student'),
            ),
        )

        if user.role == 'PARENT':
            return qs.filter(user=user)
        if user.role == 'ETUDIANT':
            return qs.filter(students__user=user).distinct()
        return qs

    @action(detail=True, methods=['post'], url_path='account')
    def create_account(self, request, pk=None):
        parent = self.get_object()

        if parent.user_id:
            return Response(
                {'error': {
                    'code': 'account_exists',
                    'detail': "Ce dossier est déjà lié à un compte.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ParentAccountSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()

        parent.user = user
        parent.save(update_fields=['user', 'updated_at'])

        log_action(
            request=request,
            action='CREATE',
            entity='User',
            entity_id=user.id,
            summary=(
                f"Création du compte parent {user.email} "
                f"pour {parent.full_name}"
            ),
        )

        return Response(
            {'detail': "Compte parent créé.", 'email': user.email},
            status=status.HTTP_201_CREATED,
        )


class StudentParentViewSet(viewsets.ModelViewSet):
    """Gestion des relations étudiants / parents (1 n / n)."""

    serializer_class = StudentParentSerializer
    search_fields = [
        'student__matricule',
        'student__last_name',
        'parent__last_name',
        'parent__phone',
    ]
    filterset_fields = ['relationship', 'is_primary', 'parent', 'student']
    ordering_fields = ['created_at']
    ordering = ['created_at']
    http_method_names = ['get', 'post', 'patch', 'put', 'delete', 'head']

    def get_permissions(self):
        from accounts.permissions import HasRole
        from rest_framework.permissions import IsAuthenticated

        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [HasRole('SUPERADMIN', 'SCOLARITE')]
        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return StudentParent.objects.none()
        user = self.request.user
        qs = StudentParent.objects.select_related(
            'student', 'parent',
        )

        if user.role == 'PARENT':
            return qs.filter(parent__user=user)
        if user.role == 'ETUDIANT':
            return qs.filter(student__user=user)
        return qs

    def perform_create(self, serializer):
        link = serializer.save()
        log_action(
            request=self.request,
            action='CREATE',
            entity='StudentParent',
            entity_id=link.id,
            summary=(
                f"Liaison {link.parent.full_name} / {link.student.matricule}"
            ),
        )


class StudentImportView(APIView):
    """
    Import de dossiers étudiants (CSV / Excel).

    - `mode=preview` : aperçu, validation et détection des doublons ;
    - `mode=commit`  : insertion des lignes valides + rapport.
    """

    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def _check_role(self, request):
        return request.user.role in ('SUPERADMIN', 'SCOLARITE')

    @extend_schema(
        request={'multipart/form-data': StudentImportRequestSerializer},
        responses=StudentImportReportSerializer,
    )
    def post(self, request):
        if not self._check_role(request):
            return Response(
                {'error': {
                    'code': 'permission_denied',
                    'detail': "Seuls la scolarité et le superadministrateur "
                              "peuvent importer des étudiants.",
                }},
                status=status.HTTP_403_FORBIDDEN,
            )

        upload = request.FILES.get('file')
        mode = request.data.get('mode', 'preview')

        if mode not in ('preview', 'commit'):
            return Response(
                {'error': {
                    'code': 'invalid_mode',
                    'detail': "Le mode doit être 'preview' ou 'commit'.",
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            if mode == 'preview':
                report = parse_file(upload)
            else:
                report = commit_file(upload)
        except ImportFileError as exc:
            return Response(
                {'error': {
                    'code': 'invalid_file',
                    'detail': str(exc),
                }},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if mode == 'commit':
            DataImport.objects.create(
                kind=DataImport.Kind.STUDENTS,
                status=(
                    DataImport.Status.COMMITTED
                    if report['created'] > 0
                    else DataImport.Status.FAILED
                ),
                filename=report['filename'],
                total_rows=report['total'],
                valid_rows=report['valid'],
                created_rows=report['created'],
                skipped_rows=report['skipped'],
                error_rows=report['errors'],
                report={
                    'duplicates': report['duplicates'],
                    'links_created': report['links_created'],
                    'rows': [
                        {
                            'row': row['row'],
                            'status': row['status'],
                            'errors': row['errors'],
                        }
                        for row in report['rows']
                        if row['status'] != 'valid'
                    ][:200],
                },
                performed_by=request.user,
            )

            log_action(
                request=request,
                action='IMPORT',
                entity='Student',
                summary=(
                    f"Import de {report['filename']} : "
                    f"{report['created']} étudiants créés, "
                    f"{report['skipped']} ignorés"
                ),
            )

        return Response(report, status=status.HTTP_200_OK)


def get_student_queryset_for(user):
    """Réutilisé par les autres applications pour filtrer par propriétaire."""
    if user.role == 'ETUDIANT':
        return Student.objects.filter(user=user)
    if user.role == 'PARENT':
        return Student.objects.filter(
            parent_links__parent__user=user,
        ).distinct()
    return Student.objects.all()
