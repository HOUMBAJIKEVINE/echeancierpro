
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ParentViewSet,
    StudentImportView,
    StudentParentViewSet,
    StudentViewSet,
)

router = DefaultRouter()
router.register('students', StudentViewSet, basename='student')
router.register('parents', ParentViewSet, basename='parent')
router.register(
    'student-parents',
    StudentParentViewSet,
    basename='student-parent',
)

urlpatterns = [
    path(
        'students/import/',
        StudentImportView.as_view(),
        name='students-import',
    ),
    path('', include(router.urls)),
]
