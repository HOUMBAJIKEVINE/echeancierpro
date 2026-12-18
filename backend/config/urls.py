from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve as serve_media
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
from config.spa import serve_spa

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

# --- Médias (photos étudiantes) ----------------------------------------------
if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT,
    )
else:
    # En production (DEBUG=False), `static()` ne sert rien : on expose
    # explicitement /media/ (fichiers déposés dans MEDIA_ROOT).
    urlpatterns += [
        re_path(
            r'^media/(?P<path>.*)$',
            serve_media,
            {'document_root': settings.MEDIA_ROOT},
        ),
    ]

# --- Application React (SPA) servie sur la même origine que l'API ------------
# Activé uniquement quand le build frontend a été copié dans `backend/spa/`
# (image Docker de production). Les routes API, admin, statiques et médias
# gardent leur comportement normal (404 JSON / HTML côté serveur).
if (settings.SPA_DIST_DIR / 'index.html').exists():
    urlpatterns += [
        re_path(
            r'^(?!api(?:/|$)|admin(?:/|$)|static/|media/|assets/).*$',
            serve_spa,
            name='spa',
        ),
    ]
