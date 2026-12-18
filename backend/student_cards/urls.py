
from django.urls import path

from .views import CardVerifyView, StudentCardView

urlpatterns = [
    path(
        'student-cards/verify/',
        CardVerifyView.as_view(),
        name='student-card-verify',
    ),
    path('student-cards/', StudentCardView.as_view(), name='student-card'),
]
