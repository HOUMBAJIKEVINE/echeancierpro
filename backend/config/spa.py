"""Sert l'application React (SPA) compilée, sur la même origine que l'API.

En production, le build Vite (`frontend/dist`) est copié dans `backend/spa/`
par le Dockerfile : Django sert alors l'API et l'interface depuis un seul
service (une seule URL publique, aucun CORS à configurer).
"""

from pathlib import Path

from django.conf import settings
from django.http import Http404, HttpResponse
from django.views.decorators.http import require_safe


@require_safe
def serve_spa(request, *args, **kwargs):
    """Renvoie `index.html` pour toute route frontend (fallback BrowserRouter)."""
    index = Path(settings.SPA_DIST_DIR) / 'index.html'
    if not index.is_file():
        raise Http404("Frontend non compilé : dossier `spa/` absent.")
    response = HttpResponse(
        index.read_bytes(),
        content_type='text/html; charset=utf-8',
    )
    # index.html référence des assets hachés : il ne doit jamais être mis en cache.
    response['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    return response
