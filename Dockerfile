# syntax=docker/dockerfile:1

# =============================================================================
# ÉchéancierPro — image de production (Render, plan gratuit)
#
# Un seul service web sert :
#   - l'API Django / DRF (/api/v1/, /admin/, /api/docs/) ;
#   - les fichiers statiques Django (WhiteNoise) ;
#   - l'application React compilée (Vite -> /app/spa, fallback SPA côté Django).
#
# Base de données : Supabase PostgreSQL via la variable DATABASE_URL.
# =============================================================================

# --- Étape 1 : compilation du frontend React/Vite ----------------------------
FROM node:24-bookworm-slim AS frontend-build
WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./
RUN npm run build

# --- Étape 2 : runtime Django + Gunicorn + WhiteNoise -------------------------
FROM python:3.13-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY --from=frontend-build /app/frontend/dist ./spa

# Collecte des fichiers statiques Django (admin, DRF) pour WhiteNoise.
# Aucune connexion base nécessaire : SECRET_KEY factice + SQLite le temps du build.
RUN SECRET_KEY=build-only-use-sqlite DEBUG=False USE_SQLITE=True \
    python manage.py collectstatic --noinput --clear

EXPOSE 8000

# Migrations idempotentes au démarrage (ajoute les tables token_blacklist),
# puis Gunicorn : 1 worker, 4 threads (adapté à 512 Mo / 0,1 CPU du plan gratuit).
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn config.wsgi:application --bind 0.0.0.0:${PORT:-8000} --worker-class gthread --workers 1 --threads 4 --timeout 120 --forwarded-allow-ips='*' --access-logfile - --error-logfile -"]
