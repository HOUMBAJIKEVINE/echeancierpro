
from rest_framework import viewsets

from accounts.permissions import HasRole
from rest_framework.permissions import IsAuthenticated

from .models import AcademicYear, Level, Program, ProgramLevel
from .serializers import (
    AcademicYearSerializer,
    LevelSerializer,
    ProgramLevelSerializer,
    ProgramSerializer,
)

MANAGE_ROLES = ('SUPERADMIN', 'DIRECTEUR')


class AcademicYearViewSet(viewsets.ModelViewSet):
    serializer_class = AcademicYearSerializer
    search_fields = ['name']
    filterset_fields = ['is_active', 'is_current']
    ordering_fields = ['start_date', 'name']
    ordering = ['-start_date']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*MANAGE_ROLES)]
        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return AcademicYear.objects.none()
        qs = AcademicYear.objects.all()
        if self.request.user.role in ('PARENT', 'ETUDIANT'):
            return qs.filter(is_active=True)
        return qs


class ProgramViewSet(viewsets.ModelViewSet):
    serializer_class = ProgramSerializer
    search_fields = ['code', 'name']
    filterset_fields = ['is_active']
    ordering_fields = ['name', 'code']
    ordering = ['name']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']
    queryset = Program.objects.all()

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*MANAGE_ROLES)]
        return [IsAuthenticated()]


class LevelViewSet(viewsets.ModelViewSet):
    serializer_class = LevelSerializer
    search_fields = ['code', 'name']
    filterset_fields = ['is_active']
    ordering_fields = ['rank', 'name']
    ordering = ['rank']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']
    queryset = Level.objects.all()

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*MANAGE_ROLES)]
        return [IsAuthenticated()]


class ProgramLevelViewSet(viewsets.ModelViewSet):
    serializer_class = ProgramLevelSerializer
    filterset_fields = ['program', 'level', 'is_active']
    ordering_fields = ['program__name', 'level__rank']
    ordering = ['program__name', 'level__rank']
    http_method_names = ['get', 'post', 'patch', 'put', 'head']
    queryset = ProgramLevel.objects.select_related('program', 'level')

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update'):
            return [HasRole(*MANAGE_ROLES)]
        return [IsAuthenticated()]
