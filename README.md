# ÉchéancierPro

**Application en ligne :** https://echeancierpro.onrender.com

Application de **suivi et de traçabilité des paiements de scolarité** pour un
établissement universitaire au Bénin.

ÉchéancierPro est un **registre interne** : il n'effectue **aucun encaissement
en ligne**. Les versements reçus (espèces, virement, mobile money, chèque…) sont
enregistrés par le personnel autorisé, puis validés selon un circuit de
validation tracé. La connexion API au logiciel de gestion existant est prévue
(architecture prête pour la synchronisation) mais non implémentée à ce stade.

- **Backend** : Django 6 + Django REST Framework + JWT (SimpleJWT), schéma
  OpenAPI généré par drf-spectacular.
- **Frontend** : React 19 + TypeScript + Vite 8 + Tailwind CSS v4,
  composants Radix UI, icônes Lucide et graphiques ECharts.
- **Base de données** : Supabase (PostgreSQL) en base principale,
  SQLite en repli pour le développement hors ligne et les tests.

---

## Table des matières

1. [Fonctionnalités](#fonctionnalités)
2. [Rôles et permissions](#rôles-et-permissions)
3. [Architecture du dépôt](#architecture-du-dépôt)
4. [Prérequis](#prérequis)
5. [Installation du backend](#installation-du-backend)
6. [Base de données : Supabase et repli SQLite](#base-de-données-supabase-et-repli-sqlite)
7. [Données de démonstration](#données-de-démonstration)
8. [Lancement](#lancement)
9. [Tests et qualité](#tests-et-qualité)
10. [Déploiement en ligne (Render)](#déploiement-en-ligne-render)
11. [API REST](#api-rest)
12. [Comptes de démonstration](#comptes-de-démonstration)
13. [Fonctionnalités métier clés](#fonctionnalités-métier-clés)
14. [Limites volontaires](#limites-volontaires)

---

## Fonctionnalités

- **Dossiers étudiants** : création, édition, recherche, photo ;
  import en masse **CSV / Excel** en deux temps (aperçu validé ligne par ligne,
  puis import définitif) avec rapport détaillé (valides, doublons, erreurs).
- **Parents / tuteurs** : dossiers parents, rattachement aux étudiants
  (lien, rôle, accès aux finances, notifications), création de comptes.
- **Inscriptions** : nouvelle inscription / réinscription, validation
  (génération automatique des frais), annulation motivée.
- **Frais scolaires** : catégories, barèmes par année académique et par
  filière/niveau, affectation aux inscriptions, suivi payé / restant.
- **Bourses** : uniquement **50 % ou 70 %**, une seule bourse active par
  inscription, montants nets calculés **côté serveur**, approbation par le
  directeur.
- **Paiements** : registre interne REGISTERED → VALIDATED / CANCELLED,
  correction motivée avec journal des corrections, référence du reçu officiel
  saisi à la main (l'application ne délivre aucun reçu).
- **Échéanciers** : le directeur définit les règles (première tranche, date
  limite) ; le parent **propose** un échéancier de **2 à 6 tranches** dont la
  somme doit être exactement égale au solde restant ; le directeur
  **approuve ou refuse** (avec motif).
- **Carte numérique étudiante** : QR signé vérifiable **côté serveur**,
  sans aucune donnée financière dans le QR (uniquement un jeton signé).
- **Rapports** : vue d'ensemble, encaissements par mois et par mode,
  répartition (filière / niveau / année / catégorie / statut), impayés.
- **Notifications** : boîte de lecture par utilisateur, compteur non lues.
- **Journal d'audit** : toutes les actions sensibles horodatées et traçables.
- **Sécurité** : six rôles, autorisations **toujours revérifiées côté
  serveur**, JWT courte durée + refresh, erreurs normalisées.

---

## Rôles et permissions

| Rôle | Accès principal |
| --- | --- |
| `SUPERADMIN` | Tout (y compris comptes utilisateurs, audit, suppression) |
| `DIRECTEUR` | Validation inscriptions / paiements / échéanciers / bourses, rapports, audit, académique |
| `COMPTABLE` | Paiements (création, correction, validation), frais, rapports |
| `SCOLARITE` | Étudiants, parents, imports, inscriptions (création), académique en lecture |
| `PARENT` | Ses enfants, leurs frais/paiements, proposition d'échéanciers, carte |
| `ETUDIANT` | Son dossier, ses frais/paiements, sa carte |

> Les règles d'affichage côté client ne sont qu'un confort : **chaque
> endpoint revérifie le rôle sur le serveur**.

---

## Architecture du dépôt

```
HOKE/
├── Dockerfile                  # image de production (build Vite + Django/Gunicorn/WhiteNoise)
├── .dockerignore
├── render.yaml                 # Blueprint Render (service web gratuit)
├── backend/                    # API Django
│   ├── config/                 # settings, urls racine, pagination, erreurs, SPA
│   ├── accounts/               # utilisateurs, rôles, JWT (login/refresh)
│   ├── students/               # étudiants, parents, liens, import CSV/Excel
│   ├── enrollments/            # inscriptions
│   ├── academics/              # années, filières, niveaux, associations
│   ├── finance/                # frais, barèmes, bourses
│   ├── payments/               # registre des paiements, corrections
│   ├── schedules/              # règles et échéanciers à tranches
│   ├── student_cards/          # carte numérique + vérification QR
│   ├── notifications/          # notifications par utilisateur
│   ├── audit/                  # journal d'audit, imports
│   ├── reports/                # rapports agrégés
│   ├── schema.yml              # schéma OpenAPI généré
│   ├── .env.example            # modèle de configuration
│   └── requirements.txt
├── frontend/                   # SPA React + TypeScript (Vite)
│   ├── src/
│   │   ├── api/client.ts       # client axios + rotation JWT + erreurs normalisées
│   │   ├── auth/               # contexte d'authentification
│   │   ├── components/         # composants partagés
│   │   ├── layout/             # coque applicative + menu par rôle
│   │   └── pages/              # une page par section
│   ├── e2e/                    # parcours Playwright
│   └── scripts/                # audits responsive, Lighthouse, captures
└── docs/audit/                 # rapports d'audit et captures d'écran
```

---

## Prérequis

- **Python 3.12+** (projet testé avec l'environnement `backend/venv`)
- **Node.js 20+** et npm
- (Optionnel) un projet **Supabase** avec une base PostgreSQL pour la base
  principale ; sinon SQLite suffit pour développer et tester.

---

## Installation du backend

```powershell
cd C:\HOKE\backend

# Environnement virtuel
python -m venv venv
venv\Scripts\activate          # PowerShell ; sur bash : source venv/bin/activate

# Dépendances
pip install -r requirements.txt

# Configuration
copy .env.example .env         # puis éditez SECRET_KEY, DATABASE_URL…
```

Variables principales (voir `backend/.env.example` pour la liste complète) :

| Variable | Rôle |
| --- | --- |
| `SECRET_KEY` | Clé secrète Django (obligatoire) |
| `DEBUG` | `True` en dev uniquement |
| `ALLOWED_HOSTS` | Hôtes autorisés, séparés par des virgules |
| `DATABASE_URL` | URL PostgreSQL Supabase (base principale) |
| `DB_SSL_REQUIRE` | Exiger SSL (défaut `True`) |
| `USE_SQLITE` | `True` force SQLite local (repli dev) |
| `SQLITE_NAME` | Chemin de la base SQLite (défaut `db.sqlite3`) |
| `CORS_ALLOWED_ORIGINS` | Origines frontend autorisées |
| `CARD_SIGNING_SALT` | Sel de signature des QR de carte |

---

## Base de données : Supabase et repli SQLite

**Supabase est la base principale** ; SQLite sert de repli pour le
développement hors ligne et les tests.

```powershell
# 1. Migrations sur Supabase (DATABASE_URL défini dans .env)
venv\Scripts\python.exe manage.py migrate

# 2. Migrations sur SQLite local (repli)
$env:USE_SQLITE='True'
venv\Scripts\python.exe manage.py migrate
```

Règles automatiques :

- `manage.py test` bascule **toujours** sur SQLite (tests isolés, rapides) ;
- `USE_SQLITE=True` force SQLite pour toutes les autres commandes ;
- sans `USE_SQLITE`, la commande cible Supabase (`DATABASE_URL`).

---

## Données de démonstration

Le jeu de démo est **séparé des données réelles** et strictement identifiable
(matricules `DEMO-*`, e-mails `@demo.echeancierpro.local`, reçus
`REC-DEMO-*`).

```powershell
# Alimenter (idempotent : relancer sans risque)
venv\Scripts\python.exe manage.py seed_demo

# Supprimer UNIQUEMENT les données de démo (préserve les données réelles)
venv\Scripts\python.exe manage.py seed_demo --delete
```

---

## Lancement

### Backend

```powershell
cd C:\HOKE\backend
venv\Scripts\python.exe manage.py migrate
venv\Scripts\python.exe manage.py seed_demo        # optionnel
venv\Scripts\python.exe manage.py runserver        # http://localhost:8000
```

Hors ligne (SQLite) :

```powershell
$env:USE_SQLITE='True'
venv\Scripts\python.exe manage.py runserver
```

### Frontend

```powershell
cd C:\HOKE\frontend
npm install
npm run dev                    # http://localhost:5173 (proxy /api → :8000)
```

Le serveur de développement Vite **proxyfie `/api` et `/media`** vers
`http://localhost:8000` (voir `frontend/vite.config.js`) ; le CORS serveur est
également configuré.

### Production (aperçu)

```powershell
# Backend : gunicorn + WhiteNoise avec DEBUG=False (voir « Déploiement en ligne »)
# Frontend :
npm run build                  # génère frontend/dist
npm run preview                # prévisualisation du build
```

---

## Déploiement en ligne (Render)

L'application est hébergée sur **Render** (plan gratuit) via le Blueprint
[`render.yaml`](render.yaml) : un seul service web Docker sert l'API Django,
les fichiers statiques (WhiteNoise) et la SPA React compilée, sur la même
origine.

- **URL publique** : https://echeancierpro.onrender.com
- **Base de données** : Supabase PostgreSQL via `DATABASE_URL` (secret saisi
  dans le dashboard Render, jamais versionné).
- **Image** (`Dockerfile` multi-étapes) : build Vite sur Node 24, puis
  Python 3.13 avec Gunicorn (1 worker, 4 threads) et WhiteNoise.
- **Démarrage** : `manage.py migrate --noinput` (idempotent, applique les
  migrations en attente) puis Gunicorn sur `0.0.0.0:$PORT`.
- **Health check Render** : `/admin/login/` (répond 200 sans accès base).
- **Mise en veille** : le plan gratuit endort le service après 15 min sans
  trafic ; le premier appel suivant prend environ 1 minute (écran de réveil).
- **Disque éphémère** : les photos déposées dans `backend/media/` sont
  perdues à chaque redéploiement ou réveil. Les données métier sont dans
  Supabase (persistant).
- **Même origine** : le frontend appelle `/api/v1` en relatif ; aucune URL
  d'API à configurer ni CORS à ouvrir en ligne (le CORS local reste pour Vite).

### Déployer / redéployer

- **Service actuel** : créé via Render → **New → Blueprint** → section
  **Public Git Repository** (`https://github.com/HOUMBAJIKEVINE/echeancierpro`),
  sans installation de l'app GitHub. Le service est **Blueprint managed**
  (Blueprint `echeancierpro`, ID `exs-dciguqflot8c73aoi42g`) et le secret
  `DATABASE_URL` a été saisi à la création.
- **Redéployer après un push sur `main`** : dashboard Render → service
  `echeancierpro` → **Manual Deploy → Deploy latest commit**. L'auto-deploy
  (présent dans `render.yaml`) nécessite de connecter le dépôt via le bouton
  **Connect** du service, ce qui demande d'autoriser l'app Render sur GitHub.
- **Première création** (si besoin) : Render → **New → Blueprint** → dépôt
  public `HOUMBAJIKEVINE/echeancierpro` → renseigner `DATABASE_URL`
  (pooler Supabase, port 6543, `sslmode=require`) → **Deploy Blueprint**.
- **Vérifier après déploiement** :
  - `GET /admin/login/` → 200 ;
  - `GET /` et `/etudiants` → SPA React ;
  - `POST /api/v1/auth/login/` avec un compte de démo → 200 + JWT.

> Dernier déploiement vérifié le 18/12/2026 : commit `5c7abcc`, statut
> **Live** (base Supabase opérationnelle : 12 étudiants, 10 notifications).

### Variables d'environnement Render

| Variable | Valeur |
| --- | --- |
| `SECRET_KEY` | générée par Render (`generateValue: true`) |
| `DEBUG` | `False` |
| `USE_SQLITE` | `False` |
| `DATABASE_URL` | secret Supabase (saisi dans Render) |
| `DB_SSL_REQUIRE` | `True` |
| `ALLOWED_HOSTS` | `.onrender.com,localhost,127.0.0.1` (+ `RENDER_EXTERNAL_HOSTNAME` ajouté automatiquement) |
| `CSRF_TRUSTED_ORIGINS` | `https://*.onrender.com` |
| `SECURE_SSL_REDIRECT` | `True` |

### Simuler la production en local (sans Docker)

```powershell
cd C:\HOKE\frontend
npm run build
Copy-Item -Recurse -Force dist ..\backend\spa        # SPA servie par Django
cd ..\backend
$env:DEBUG='False'; $env:USE_SQLITE='True'
$env:SECRET_KEY='local-test'; $env:SECURE_SSL_REDIRECT='False'
venv\Scripts\python.exe manage.py collectstatic --noinput
venv\Scripts\python.exe manage.py runserver 8000      # http://127.0.0.1:8000
```

---

## Tests et qualité

```powershell
# Backend — 166 tests (~30 s), toujours en SQLite
$env:USE_SQLITE='True'
venv\Scripts\python.exe manage.py test

# Santé du projet
venv\Scripts\python.exe manage.py check

# Aucune migration non appliquée
venv\Scripts\python.exe manage.py makemigrations --check

# Schéma OpenAPI (0 erreur / 0 avertissement)
venv\Scripts\python.exe manage.py spectacular --file schema.yml

# Frontend
npm run lint                   # oxlint
npm test                       # tests unitaires (Vitest)
npm run build                  # build de production
npm run test:e2e               # parcours Playwright (Chrome)
```

Les rapports d'audit (sécurité, performance, accessibilité, responsive,
captures desktop) sont disponibles dans [`docs/audit/`](docs/audit/).

---

## API REST

- **Base** : `http://localhost:8000/api/v1/`
- **Documentation interactive (Swagger UI)** : `http://localhost:8000/api/docs/`
- **Schéma OpenAPI** : `http://localhost:8000/api/schema/`
  (fichier régénérable : `backend/schema.yml`)

### Authentification

```http
POST /api/v1/auth/login/       {"email": "...", "password": "..."}
→ 200 {"access": "...", "refresh": "...", "user": {...}}

POST /api/v1/auth/refresh/     {"refresh": "..."}
→ 200 {"access": "...", "refresh": "..."}

GET  /api/v1/accounts/me/      Authorization: Bearer <access>
```

Les jetons sont envoyés dans l'en-tête `Authorization: Bearer …`.
Le frontend les stocke dans `localStorage`
(`echeancierpro.access` / `echeancierpro.refresh`) et rafraîchit
automatiquement l'accès sur un 401.

### Conventions

- **Pagination** : `{count, next, previous, results}` avec `?page=` et
  `?page_size=` (max 100, défaut 20).
- **Erreurs** : enveloppe uniforme `{"error": {"code", "detail", "field"}}`.
- **Actions** (exemples) :
  - `POST /payments/{id}/validate/`, `/cancel/`, `/correct/`,
    `GET /payments/{id}/corrections/`, `GET /payments/search/`
  - `POST /enrollments/{id}/validate/`, `/cancel/`
  - `POST /schedules/{id}/approve/`, `/reject/`, `/cancel/`
  - `POST /student-scholarships/{id}/approve/`, `/reject/`, `/revoke/`
  - `POST /notifications/{id}/mark-read/`, `/notifications/mark-all-read/`
  - `GET /student-cards/?enrollment=<uuid>` (ou `student=<uuid>`),
    `GET /student-cards/verify/?token=…` (public)
  - `POST /students/import/` (multipart : `file`, `mode=preview|commit`)
  - Rapports : `/reports/overview/`, `/reports/collections/`,
    `/reports/breakdown/`, `/reports/outstanding/`

### Endpoints principaux

| Section | Préfixe |
| --- | --- |
| Auth / comptes | `/auth/login/`, `/auth/refresh/`, `/accounts/` |
| Étudiants / parents | `/students/`, `/parents/`, `/student-parents/` |
| Inscriptions | `/enrollments/` |
| Académique | `/academic-years/`, `/programs/`, `/levels/`, `/program-levels/` |
| Frais / bourses | `/fee-categories/`, `/fee-structures/`, `/student-fees/`, `/scholarships/`, `/student-scholarships/` |
| Paiements | `/payments/` |
| Échéanciers | `/schedules/`, `/schedule-policies/` |
| Carte | `/student-cards/` |
| Notifications | `/notifications/` |
| Audit | `/audit-logs/` |
| Rapports | `/reports/overview|collections|breakdown|outstanding/` |

---

## Comptes de démonstration

Après `manage.py seed_demo`, mot de passe commun : **`Demo-Prov-2026!`**
(des boutons de remplissage sont présents sur la page de connexion) :

| Rôle | E-mail |
| --- | --- |
| Super administrateur | `superadmin@demo.echeancierpro.local` |
| Directeur | `directeur@demo.echeancierpro.local` |
| Comptable | `comptable@demo.echeancierpro.local` |
| Scolarité | `scolarite@demo.echeancierpro.local` |
| Parent | `parent@demo.echeancierpro.local` |
| Étudiant | `etudiant@demo.echeancierpro.local` |

---

## Fonctionnalités métier clés

- **Pas d'encaissement en ligne** : aucun paiement par carte, aucun
  intégrateur (FedaPay etc.), aucune commission, aucun remboursement,
  aucun reçu officiel délivré par l'application. Le comptable saisit le
  **numéro du reçu papier** officiel délivré par l'établissement.
- **Bourses** : taux autorisés **50 %** et **70 %** uniquement ; une seule
  bourse active par inscription ; le montant net est recalculé côté serveur.
- **Échéanciers** : 2 à 6 tranches ; la somme des tranches doit être
  **strictement égale** au solde restant ; approbation/refus motivé par le
  directeur ; les règles (première tranche, date limite) sont définies par
  le directeur par année académique.
- **Carte numérique** : le QR contient un **jeton signé** (et rien d'autre) ;
  la vérification se fait côté serveur et renvoie un statut **sans montants**.
- **Synchronisation future** : l'architecture (services, références
  `official_receipt_reference`, journal d'audit) est prête à accueillir la
  connexion au logiciel existant, non implémentée à ce stade.

---

## Limites volontaires

- Aucun encaissement en ligne ni paiement simulé (voir ci-dessus).
- Aucun e-mail ni SMS réel : les notifications sont internes à l'application.
- L'export du journal d'audit et les rapports s'affichent dans l'application
  (pas d'export PDF/Excel pour l'instant).
- La base **Supabase n'est pas alimentée en données de démo** par défaut :
  exécutez manuellement `manage.py seed_demo` (sans `USE_SQLITE`) si
  vous le souhaitez.
