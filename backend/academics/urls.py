
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AcademicYearViewSet,
    LevelViewSet,
    ProgramLevelViewSet,
    ProgramViewSet,
)

router = DefaultRouter()
router.register('academic-years', AcademicYearViewSet, basename='academic-year')
router.register('programs', ProgramViewSet, basename='program')
router.register('levels', LevelViewSet, basename='level')
router.register('program-levels', ProgramLevelViewSet, basename='program-level')

urlpatterns = [
    path('', include(router.urls)),
]
