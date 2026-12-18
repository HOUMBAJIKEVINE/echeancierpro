
from django.urls import path

from .views import (
    BreakdownReportView,
    CollectionsReportView,
    OutstandingReportView,
    OverviewReportView,
)

urlpatterns = [
    path('reports/overview/', OverviewReportView.as_view(), name='report-overview'),
    path(
        'reports/collections/',
        CollectionsReportView.as_view(),
        name='report-collections',
    ),
    path(
        'reports/breakdown/',
        BreakdownReportView.as_view(),
        name='report-breakdown',
    ),
    path(
        'reports/outstanding/',
        OutstandingReportView.as_view(),
        name='report-outstanding',
    ),
]
