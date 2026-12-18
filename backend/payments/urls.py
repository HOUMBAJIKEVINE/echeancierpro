
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import PaymentSearchView, PaymentViewSet

router = DefaultRouter()
router.register('payments', PaymentViewSet, basename='payment')

urlpatterns = [
    path('payments/search/', PaymentSearchView.as_view(), name='payment-search'),
    path('', include(router.urls)),
]
