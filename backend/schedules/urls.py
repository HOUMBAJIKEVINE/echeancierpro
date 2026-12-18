
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import PaymentScheduleViewSet, SchedulePolicyViewSet

router = DefaultRouter()
router.register('schedule-policies', SchedulePolicyViewSet, basename='schedule-policy')
router.register('schedules', PaymentScheduleViewSet, basename='schedule')

urlpatterns = [
    path('', include(router.urls)),
]
