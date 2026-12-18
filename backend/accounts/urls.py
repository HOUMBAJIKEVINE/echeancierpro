
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import ChangePasswordView, MeView, UserViewSet

router = DefaultRouter()
router.register('accounts/users', UserViewSet, basename='user')

urlpatterns = [
    path('accounts/me/', MeView.as_view(), name='me'),
    path(
        'accounts/change-password/',
        ChangePasswordView.as_view(),
        name='change-password',
    ),
    path('', include(router.urls)),
]
