
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularSwaggerView,
)
from rest_framework_simplejwt.views import (
    TokenObtainPairView,
    TokenRefreshView,
)

from accounts.views import LoginView, LogoutView
from config.health import HealthView

api_v1 = [
    # Authentification
    path('auth/login/', LoginView.as_view(), name='login'),
    path('auth/logout/', LogoutView.as_view(), name='logout'),
    path('auth/refresh/', TokenRefreshView.as_view(), name='token_refresh'),

    # État des services
    path('health/', HealthView.as_view(), name='health'),

    # Applications
    path('', include('accounts.urls')),
    path('', include('students.urls')),
    path('', include('academics.urls')),
    path('', include('enrollments.urls')),
    path('', include('finance.urls')),
    path('', include('payments.urls')),
    path('', include('schedules.urls')),
    path('', include('notifications.urls')),
    path('', include('audit.urls')),
    path('', include('student_cards.urls')),
    path('', include('reports.urls')),
]

urlpatterns = [
    path('admin/', admin.site.urls),

    # Documentation OpenAPI
    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    path(
        'api/docs/',
        SpectacularSwaggerView.as_view(url_name='schema'),
        name='swagger-ui',
    ),

    # API v1
    path('api/v1/', include(api_v1)),

    # Ancienne route conservée pour compatibilité
    path(
        'api/v1/auth/token/',
        TokenObtainPairView.as_view(),
        name='token_obtain_pair_legacy',
    ),
]

if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT,
    )
