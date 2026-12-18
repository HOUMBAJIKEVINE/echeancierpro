# ÉchéancierPro — Audit d'architecture

- **Phase** : 2 (rapports), lecture seule
- **Date** : 15/12/2026
- **Périmètre** : `backend/`, `frontend/`, configuration, modèle de données, flux d'authentification et d'autorisation
- **Auteur** : audit technique assisté (session unique)
- **Statut** : constats vérifiés par lecture du code, exécution des tests et appels API réels sur une copie de la base

---

## 1. Synthèse exécutive

L'application est un **monolithe modulaire Django/DRF + React/Vite** correctement découpé par domaine métier.
La séparation des responsabilités est globalement saine : modèles par application, serializers dédiés,
services pour les opérations financières, permissions centralisées, journal d'audit transverse.

Les faiblesses ne sont pas structurelles mais **de surface d'écriture et de contrôle d'accès** :

| # | Constat | Impact | Réf. |
|---|---------|--------|------|
| A1 | `PaymentViewSet` accepte `PUT/PATCH` avec `PaymentSerializer` qui rend `status`, `amount`, `enrollment`, `student_fee` modifiables | Contournement de la validation comptable et de l'audit | `payments/views.py:61`, `payments/serializers.py:142-190` |
| A2 | `StudentFeeSerializer` rend `status` modifiable | Un frais peut passer `PAID` sans aucun paiement | `finance/serializers.py:140-151` |
| A3 | `StudentScholarshipViewSet.get_queryset()` ne filtre pas par périmètre | Fuite de données entre familles (IDOR) | `finance/views.py:215-219` |
| A4 | Deux bibliothèques de graphiques cohabitent (`@nivo/*` et `echarts`) | Bundle inutilement lourd, deux styles visuels | `DashboardPage.tsx:3-4`, `ReportsPage.jsx:2` |
| A5 | Frontend en migration JS → TS inachevée (7 pages `.jsx`) et `tsc` rouge | Qualité et fiabilité de build dégradées | `tsconfig.json:18`, `SchedulesPage.tsx`, `PaymentsPage.tsx` |

**Verdict d'architecture** : le socle est conservable en l'état. Les corrections prioritaires sont
circonscrites (serializers, querysets, documentation API) et ne nécessitent **aucune réécriture ni migration destructive**.

---

## 2. Stack et versions réellement installées

### Backend
- Python 3.14.7
- Django 6.1.3
- djangorestframework 3.18.3
- djangorestframework-simplejwt 5.5.1
- drf-spectacular 0.30.0
- django-filter 26.2, django-cors-headers 4.9.0
- psycopg 3.3.9 / psycopg2-binary 2.9.13, dj-database-url 3.1.2
- argon2-cffi 25.1.0
- openpyxl 3.1.5, qrcode 8.2, Pillow 13.0.0
- Base : PostgreSQL Supabase via `DATABASE_URL`, repli SQLite (`USE_SQLITE=True`, automatique pendant les tests)

### Frontend
- React 19.3.1, Vite 8.3.6, TypeScript 7.0.2
- Tailwind CSS 4.3.5 (`@tailwindcss/vite`)
- TanStack Query 5.108.4, TanStack Table 9.3.1
- Radix UI (dialog, dropdown, select, tabs, tooltip, avatar, slot)
- ECharts 6.1.0, Nivo 0.99.0 (`@nivo/bar`, `@nivo/pie`, `@nivo/core`)
- antd 6.7.1 (uniquement `ConfigProvider` + locale FR)
- lucide-react, motion, sonner, axios, react-hook-form, zod, date-fns

### Écart notable
`package.json` déclare **deux moteurs de graphiques** et **antd** alors que la charte cible impose
ECharts + composants shadcn/Radix. Ce n'est pas bloquant fonctionnellement, mais c'est du poids mort
dans le bundle (voir `performance-audit.md`).

---

## 3. Découpage backend

```
backend/
├── config/          settings, urls, pagination, exceptions, health, factories
├── accounts/        User custom, JWT, rôles, permissions, gestion des comptes
├── students/        Student, Parent, StudentParent, import CSV/XLSX
├── academics/       AcademicYear, Program, Level, ProgramLevel
├── enrollments/     Enrollment (nouvelle inscription / réinscription)
├── finance/         FeeCategory, FeeStructure, StudentFee, Scholarship,
│                    StudentScholarship, dashboard finance
├── schedules/       SchedulePolicy, PaymentSchedule, ScheduleInstallment
├── payments/        Payment, PaymentAllocation, PaymentCorrection
├── student_cards/   carte numérique signée + QR, vérification publique
├── notifications/   notifications internes + rappels d'échéance
├── audit/           journal d'audit transverse
└── reports/         vues d'agrégats (aucun modèle)
```

**Migrations** :

| App | Migrations | App | Migrations |
|-----|-----------|-----|-----------|
| accounts | 2 | payments | 3 |
| students | 2 | schedules | 1 |
| academics | 1 | finance | 1 |
| enrollments | 1 | notifications | 1 |
| audit | 1 | reports | 0 |
| student_cards | 0 | | |

Aucune migration en attente n'a été détectée lors de la phase 1 (`manage.py check` propre, suite de tests
construisant la base de zéro).

---

## 4. Modèle de données et invariants métier

### Chaîne principale
```
Student ──< Enrollment >── AcademicYear
                │              │
                │              └── SchedulePolicy (1 par année)
                ├──< StudentFee >── FeeCategory
                │        │
                │        └──< PaymentAllocation >── Payment
                ├──< PaymentSchedule >── ScheduleInstallment
                └──< StudentScholarship >── Scholarship
```

### Où vivent les règles intangibles

| Règle métier | Implémentation | Emplacement |
|---|---|---|
| 2 à 6 tranches | `MinValueValidator(1)` + `MaxValueValidator(6)` + `CheckConstraint installment_number_1_to_6` + validation serializer | `schedules/models.py:363-368, 390-406`, `schedules/serializers.py` |
| Somme des tranches = solde restant exact | `validate()` du serializer de création d'échéancier | `schedules/serializers.py` |
| Une inscription active par étudiant et par année | `UniqueConstraint(student, academic_year)` | `enrollments/models.py:80-85` |
| Une bourse active par inscription | contrainte conditionnelle + service | `finance/models.py`, `finance/services.py` |
| Taux de bourse 50 % / 70 % | validation du modèle `Scholarship.rate` | `finance/models.py` |
| Date limite fixée par le directeur | `SchedulePolicy.balance_deadline` + permission `SUPERADMIN/DIRECTEUR` | `schedules/models.py:34`, `schedules/views.py` |
| Aucun encaissement en ligne | `Payment` documente un règlement **constaté** ; pas de passerelle de paiement | `payments/models.py:11-20` |
| FedaPay = futur | aucune intégration active dans le code | — |

### Risque métier identifié sur l'unicité d'inscription

La contrainte `unique_student_academic_year` est **inconditionnelle** :

```python
models.UniqueConstraint(
    fields=["student", "academic_year"],
    name="unique_student_academic_year",
)
```

Conséquence : une inscription `CANCELLED` continue de bloquer toute nouvelle inscription du même étudiant
pour la même année. La règle voulue est « **une inscription active** par année », pas « une inscription
quel que soit son statut ».

- **Sévérité** : moyenne (blocage fonctionnel, pas faille de sécurité)
- **Correction possible** : contrainte partielle `condition=~Q(status="CANCELLED")`
  (PostgreSQL et SQLite récents la supportent) **ou** validation applicative explicite dans le serializer.
- **Précaution** : toute modification de contrainte exige une migration ; elle est non destructive mais doit être
  validée par le métier avant exécution. À planifier en phase 3 avec accord explicite.

---

## 5. Flux d'authentification et d'autorisation

### Séquence de connexion
```
POST /api/v1/auth/login/  (email + password)
  → LoginSerializer (TokenObtainPairSerializer)
  → access (60 min) + refresh (1 jour) + user
  → frontend : localStorage['echeancierpro.access'|'echeancierpro.refresh']
  → axios ajoute "Authorization: Bearer <access>"
  → 401 → tentative unique de refresh → sinon déconnexion forcée
```

### Autorisation
- Permission globale DRF : `IsAuthenticated` (`config/settings.py:172-174`).
- Permissions métier : `HasRole(...)` + helpers `user_can_access_student` (`accounts/permissions.py`).
- Rôles : `SUPERADMIN`, `DIRECTEUR`, `COMPTABLE`, `SCOLARITE`, `PARENT`, `ETUDIANT`.
- Groupes : `ADMIN_ROLES`, `STAFF_ROLES`, `FINANCE_ROLES`.
- **Autorité serveur** : le rôle du JWT sert à l'orientation UI ; chaque requête est revérifiée en base
  via `request.user`. C'est le bon modèle.

### Points d'attention
1. `PARENT` est filtré par jointure `parent_links` **et** `can_view_finances=True` sur les paiements
   (`payments/views.py:98-106`) : correct.
2. Les bourses ne bénéficient pas de ce filtrage (`finance/views.py:215-219`) : **IDOR confirmé**.
3. La documentation OpenAPI est accessible sans authentification : `/api/schema/` et `/api/docs/` → **200**.

---

## 6. Flux frontend

```
main.tsx
└── App.tsx
    ├── ConfigProvider (antd, locale FR)
    ├── QueryClientProvider (TanStack Query)
    ├── ThemeProvider (clair/sombre, classe .dark)
    ├── AuthProvider (profil, login, logout, hasRole)
    └── BrowserRouter
        ├── /login
        └── ProtectedRoute → AppLayout → pages
```

### Routage par rôle sur `/`
```tsx
if (user?.role === 'DIRECTEUR')  return <DirectorDashboard />;
if (user?.role === 'COMPTABLE')  return <AccountantDashboard />;
if (user?.role === 'SUPERADMIN') return <AdminDashboard />;
if (user?.role === 'PARENT')     return <ParentDashboard />;
return <DashboardPage />;   // SCOLARITE, ETUDIANT
```
(`frontend/src/App.tsx:71-78`)

### Structure des pages
- 15 pages dans `src/pages/` (8 `.tsx`, 7 `.jsx`)
- 4 dashboards dédiés dans `src/pages/dashboards/`
- `src/api/` : client axios + modules par domaine (`parent.ts`, `accountant.ts`, `admin.ts`, `reports.ts`)
- `src/components/ui/` : Button, Card, Dialog, DataTable, Field, Badge, States, Breadcrumbs
- `src/components/dashboard/` : KpiCard, SectionTitle, AlertList, ActivityTimeline, auditTimeline
- `src/components/charts/` : `useEcharts` (ResizeObserver + palette), `EchartCard`

### Dette structurelle frontend
- **Deux systèmes de composants** : shadcn/Radix maison + `antd` réduit à un `ConfigProvider`.
- **Deux bibliothèques de graphiques** : Nivo (`DashboardPage`, `ReportsPage`) et ECharts (dashboards récents).
- **Deux cartes KPI** : `StatCard` (ancien) et `KpiCard` (nouveau).
- **JS et TS mélangés** : Vite résout `.jsx` avant `.tsx`, ce qui peut masquer un fichier migré.

---

## 7. Conventions et qualité

### Points positifs
- Enveloppe d'erreur uniforme `{"error": {code, detail, field}}` (`config/exceptions.py`).
- Pagination standard `{count, results}` (`config/pagination.py`).
- Journal d'audit non bloquant, avec auteur, IP, user-agent (`audit/services.py`).
- Opérations financières atomiques et verrouillantes (`payments/services.py`).
- Tests backend réels : **146 tests, OK en 15,951 s**.
- Accessibilité mesurée : Lighthouse **100** ; responsive 375/768/1024/1440 sans débordement.
- Charte respectée sur les pages récentes : blanc dominant, orange accent, noir/gris, **aucun dégradé**, **aucun emoji**, icônes Lucide.

### Points négatifs
- `DEBUG` vaut `True` par défaut si la variable d'environnement est absente (`config/settings.py:27`).
- `SECRET_KEY = os.getenv('SECRET_KEY')` sans repli explicite ni message clair.
- `BLACKLIST_AFTER_ROTATION = True` alors que `token_blacklist` n'est pas dans `INSTALLED_APPS` :
  la révocation des refresh tokens n'est pas effective.
- Aucun throttling global (seul le login est limité à 10/min).
- `reports` concentre 512 lignes de vues sans couche service ni tests dédiés à la logique d'agrégation
  (12 tests existent néanmoins pour l'app).

---

## 8. Décisions d'architecture à conserver

1. **Pas d'import SQL direct** : l'intégration ISGG reste une couche abstraite + adaptateur de test.
2. **Bourses 70 % + multi-années** : conservées.
3. **AES-256-GCM** : prévu sur un périmètre restreint, pas de chiffrement global de la base.
4. **Migration TypeScript totale** : objectif maintenu, `allowJs` à retirer en fin de migration.
5. **ECharts + shadcn/Magic UI** remplacent Nivo.
6. **ADNEX abandonnée**.
7. **Aucun encaissement en ligne** : FedaPay reste une évolution future, non implémentée.

---

## 9. Recommandations d'architecture (priorisées)

| Priorité | Recommandation | Effort | Risque si non fait |
|---|---|---|---|
| P0 | Verrouiller la surface d'écriture `Payment` (champs financiers read-only, actions dédiées) | S | Intégrité financière compromise |
| P0 | Rendre `StudentFee.status` non modifiable et dériver le statut des paiements | S | Faux soldes |
| P0 | Filtrer `StudentScholarshipViewSet` par périmètre parent/étudiant | S | Fuite de données personnelles |
| P1 | Protéger `/api/schema/` et `/api/docs/` | XS | Cartographie offerte aux attaquants |
| P1 | Ajouter `token_blacklist` et activer la révocation réelle | S | Sessions volées non révocables |
| P1 | Throttling global anonyme/authentifié | S | Énumération et bourrage |
| P2 | Unifier les graphiques sur ECharts et supprimer Nivo/antd | M | Poids et incohérence visuelle |
| P2 | Terminer la migration TS et retirer `allowJs` | L | Typage incomplet, erreurs masquées |
| P2 | Extraire une couche service pour `reports` | M | Duplication et N+1 |
| P3 | Rendre la contrainte d'unicité d'inscription conditionnelle | S | Réinscription impossible après annulation |

---

## 10. Limites de cet audit

- Pas de revue multi-agents : les sous-agents OpenCode sont indisponibles (« Free usage limit reached »).
- **Ponytail est absent** du catalogue de tools, des plugins, des commandes et du disque
  (`C:\HOKE`, `~/.config/opencode`, `~/.opencode`). La commande `/ponytail full` n'a pas pu être exécutée.
- Aucune analyse de charge réelle (pas de test de montée en charge) : les constats de performance sont
  statiques (requêtes N+1, taille de bundle) et non des mesures de production.
- La base de production Supabase n'a pas été interrogée ; les essais d'écriture ont eu lieu sur une
  **copie SQLite** locale.
