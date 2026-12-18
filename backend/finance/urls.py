
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    FeeCategoryViewSet,
    FeeStructureViewSet,
    FinanceDashboardView,
    ScholarshipViewSet,
    StudentFeeViewSet,
    StudentScholarshipViewSet,
)

router = DefaultRouter()
router.register('fee-categories', FeeCategoryViewSet, basename='fee-category')
router.register('fee-structures', FeeStructureViewSet, basename='fee-structure')
router.register('student-fees', StudentFeeViewSet, basename='student-fee')
router.register('scholarships', ScholarshipViewSet, basename='scholarship')
router.register(
    'student-scholarships',
    StudentScholarshipViewSet,
    basename='student-scholarship',
)

urlpatterns = [
    path(
        'finance/dashboard/',
        FinanceDashboardView.as_view(),
        name='finance-dashboard',
    ),
    path('', include(router.urls)),
]
