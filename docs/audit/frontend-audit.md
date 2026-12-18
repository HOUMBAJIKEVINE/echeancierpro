# ÉchéancierPro — Audit frontend

- **Phase** : 2 (rapport), lecture seule
- **Date** : 15/12/2026
- **Périmètre** : `frontend/src`, configuration Vite/TS, dépendances, routing, composants, états, accessibilité
- **Méthode** : lecture du code, exécution de `tsc`, `oxlint`, inspection du bundle `dist/`, mesures Lighthouse et
  tests responsive déjà réalisés (375/768/1024/1440).

---

## 1. Synthèse

| Dimension | État | Commentaire |
|---|---|---|
| Architecture des pages | Bonne | Séparation pages / composants / api / layout |
| Typage TypeScript | **Rouge** | 7 pages encore en `.jsx`, 2 pages `.tsx` non typées |
| Lint | Bon | 0 erreur, 33 avertissements |
| Bundle | **Lourd** | 2,4 Mo en un seul fichier JS |
| Design system | Bon sur les pages récentes | Blanc/orange/noir, sans dégradé ni emoji |
| Accessibilité | Très bon | Lighthouse 100 |
| Responsive | Très bon | Aucun débordement à 4 largeurs |
| Tests frontend | **Absent** | Aucun runner installé |
| Gestion d'erreur | Moyenne | Pas d'ErrorBoundary global |
| Cohérence data-fetching | Moyenne | TanStack Query sur les dashboards, `useEffect` ailleurs |

**Blocage actuel** : `npx tsc --noEmit` échoue sur **161 erreurs** réparties dans deux fichiers.
C'est la priorité 0 du plan, car elle empêche toute validation de build propre.

---

## 2. Inventaire des pages

| Fichier | Lignes | Statut |
|---|---|---|
| `StudentsPage.tsx` | 535 | **Migré et typé (0 erreur)** — modèle de référence |
| `SchedulesPage.tsx` | 1 145 | Renommé `.tsx`, **87 erreurs** |
| `PaymentsPage.tsx` | 792 | Renommé `.tsx`, **74 erreurs** |
| `LoginPage.tsx` | 189 | TS |
| `NotificationsPage.tsx` | 282 | TS |
| `AuditPage.tsx` | 310 | TS |
| `ImportPage.tsx` | 402 | TS |
| `DashboardPage.tsx` | 430 | TS, mais **Nivo** |
| `AcademicPage.jsx` | 851 | **JS** |
| `CardPage.jsx` | 412 | **JS** |
| `EnrollmentsPage.jsx` | 615 | **JS** |
| `FeesPage.jsx` | 1 298 | **JS** (le plus gros fichier) |
| `ParentsPage.jsx` | 950 | **JS** |
| `ReportsPage.jsx` | 660 | **JS** + Nivo |
| `UsersPage.jsx` | 626 | **JS** |

Plus 4 dashboards TypeScript : Director (≈), Accountant, Admin, Parent.

### Constat
- **8 pages sur 15 en TypeScript**, dont 2 non typées fonctionnellement.
- **7 pages `.jsx`** restantes, représentant **5 412 lignes** non typées.
- `FeesPage.jsx` (1 298 lignes) concentre à lui seul plusieurs formulaires et onglets.

---

## 3. État du typage

### 3.1 `tsc --noEmit`
```
TOTAL_LINES=175
87  src/pages/SchedulesPage.tsx
74  src/pages/PaymentsPage.tsx
```

Les autres lignes sont des continuations de message (`Type 'unknown' is not assignable...`).

**Causes principales**
- `useState([])` sans générique → inférence `never[]`.
- `err` capturé en `unknown` puis utilisé comme `ApiError`.
- `user` possiblement `null` sans garde.
- Paramètres implicites `any` (`n`, `term`).
- Objet de filtres inféré trop étroit (`{page, page_size}`) puis accédé via `filters.search`.

**Modèle de correction déjà validé** (StudentsPage) :
- `LegacyColumnDef<T>`, `getValue<string>()` / `getValue<number>()` ;
- `(err as ApiError).apiDetail` ;
- interfaces locales `XxxForm` / `XxxFormErrors` ;
- garde `user?.role`.

### 3.2 `allowJs`
```json
// frontend/tsconfig.json:18
"allowJs": true,
```
Doit rester `true` jusqu'à la fin de la migration, puis passer à `false`. **Vite résout `.jsx` avant `.tsx`** :
un fichier renommé mais non supprimé dans `.jsx-backup` ne pose pas de problème (hors `src`), mais un doublon
`X.jsx` + `X.tsx` dans `src` masquerait le `.tsx`.

### 3.3 Lint
```
npx oxlint src/  → 0 erreur, 33 avertissements
```
Les avertissements sont majoritairement `react(set-state-in-effect)` sur les pages `.jsx` legacy
(et 2 pages renommées). Ils signalent des `setState` synchrones dans `useEffect`, qui provoquent des
rendus en cascade.

**Recommandation** : traiter ces avertissements **pendant** la migration de chaque page, pas après,
en dérivant les valeurs au rendu ou en initialisant l'état directement.

---

## 4. Bundle et dépendances

### 4.1 Mesure réelle (`dist/assets`)
| Fichier | Taille |
|---|---|
| `index-B7f-W2oa.js` | **2 405 Ko** |
| `index-ClTMRBe7.css` | 44 Ko |
| polices Inter (6 fichiers) | 217 Ko |

- **Un seul chunk JS** : aucun découpage par route (`React.lazy` absent de `App.tsx`).
- Tout l'utilisateur télécharge l'application entière, y compris les écrans qu'il n'ouvrira jamais
  (rapports, utilisateurs, académique).

### 4.2 Poids mort identifié
| Dépendance | Usage réel | Verdict |
|---|---|---|
| `@nivo/bar`, `@nivo/pie`, `@nivo/core` | `DashboardPage.tsx`, `ReportsPage.jsx` | À remplacer par ECharts |
| `antd` | `ConfigProvider` + locale FR uniquement | À supprimer |
| `echarts` | dashboards récents | À conserver |
| `react-dropzone` | import | À conserver |
| `motion` | transitions | À conserver si réellement utilisé |

### 4.3 Recommandations
1. `React.lazy` + `Suspense` par route (au moins les pages lourdes : Fees, Reports, Academic, Users).
2. Remplacer Nivo par ECharts (migration visuelle déjà entamée).
3. Supprimer `antd` et son `ConfigProvider`.
4. Vérifier l'usage réel de `motion` avant de le conserver.
5. Ajouter `manualChunks` pour `echarts` (volumineux) et `react`.
6. Re-mesurer après chaque étape ; ne pas annoncer de gain sans mesure.

---

## 5. Routing et contrôle d'accès

### 5.1 Structure
```
/login
/                        → HomeDashboard (routage par rôle)
/etudiants               → protégé (tous authentifiés)
/inscriptions            → protégé
/echanciers              → protégé
/carte                   → protégé
/notifications           → protégé
/frais, /paiements       → FEES_ROLES
/parents, /etudiants/import → STUDENT_ROLES
/rapports                → FINANCE_ROLES
/academique              → ACADEMIC_ROLES
/utilisateurs            → SUPERADMIN
/audit                   → AUDIT_ROLES
*                        → NotFoundPage
```

### 5.2 Points forts
- `ProtectedRoute` affiche « Accès non autorisé » et journalise la garde.
- Le rôle vient de `AuthContext`, lui-même alimenté par `/accounts/me/`.
- **L'autorisation finale reste serveur** : les gardes frontend sont du confort, pas une sécurité.

### 5.3 Point d'attention
`/etudiants` est accessible à **tous les authentifiés**, y compris `PARENT` et `ETUDIANT`.
Le backend filtre correctement (4 enfants sur 12 pour le parent, soi-même pour l'étudiant), mais l'écran
« Étudiants » présente une UI de gestion (colonnes, actions) à des rôles en lecture seule.
**Recommandation** : masquer les actions d'écriture et adapter le titre (« Mes enfants » / « Mon dossier »).

---

## 6. Client API et gestion de session

### 6.1 Points forts
`src/api/client.ts` :
- `baseURL` `/api/v1` via proxy Vite ;
- injection du Bearer ;
- **un seul** tentative de refresh sur 401, puis déconnexion forcée ;
- normalisation `apiCode` / `apiDetail` / `apiField` ;
- `listOf<T>()` pour l'enveloppe `{count, results}`.

### 6.2 Risques
- **Jetons en `localStorage`** (SEC-06) : exposition XSS.
- **`clearTokens()` local uniquement** : pas d'invalidation serveur (SEC-04).
- **Pas d'ErrorBoundary global** : une exception de rendu blanchit l'application.
- **Pas de gestion centralisée du 429** : le message throttle est affiché brut.
- **Pas de timeout axios explicite** : une requête bloquée peut laisser un écran en chargement.

### 6.3 Incohérence de data-fetching
- Dashboards et composants récents : TanStack Query (`useQuery`, `useMutation`) — cache, retries, invalidation.
- Pages legacy : `useEffect` + `useState` + `api.get`, avec `alive` flag manuel.
- Résultat : deux vitesses, deux façons de gérer erreur/chargement, plus de code.

**Recommandation** : ne pas lancer une réécriture globale. Migrer progressivement chaque page lors de son
passage en TypeScript, en conservant le comportement visible.

---

## 7. Design system et conformité charte

### 7.1 Conformité vérifiée
| Exigence | Résultat |
|---|---|
| Blanc dominant | Oui (`--ep-canvas`, surfaces blanches) |
| Orange accent | Oui (`--ep-brand-*`, KpiCard, boutons) |
| Noir / gris | Oui (`--ep-heading`, `--ep-text`) |
| Aucun dégradé | **0 occurrence** de `gradient` dans les pages et composants |
| Aucun emoji | **0 occurrence** dans le code UI |
| Icônes Lucide | Oui, imports ciblés |
| Dashboards distincts par rôle | Oui (4 dédiés + routage) |

### 7.2 Incohérences
- Deux oranges coexistent : `#F47B20` (`useEcharts.ts`) et `#F28C28` (`index.css`, `warning`).
- Deux cartes KPI : `StatCard` et `KpiCard` (styles et a11y différents).
- Deux systèmes de composants : maison/Radix et antd (réduit à un provider).
- Libellés de rôles centralisés dans `AuthContext` (`ROLE_LABELS`) : bon point.

**Recommandation** : figer un token unique `brand-500` et l'utiliser partout, y compris dans
`CHART_COLORS`, puis supprimer `StatCard` au profit de `KpiCard`.

---

## 8. Accessibilité

### 8.1 Mesures
- Lighthouse Accessibilité : **100**
- Best Practices : **100**
- SEO : 0,8 (unique manque : `robots.txt`)

### 8.2 Points forts
- `KpiCard` : barre de progression avec `aria-label={`Avancement : ${label}`}`.
- Bouton profil : `<span className="sr-only">Menu du compte</span>`.
- `aria-hidden="true"` sur les icônes décoratives.
- Loader avec `aria-label`.
- Contraste conforme (score 100).

### 8.3 Points à surveiller
- **Une seule** occurrence de `aria-live` / `role="alert"` dans tout `src/` : les messages d'erreur et de
  succès (sonner) ne sont pas tous annoncés aux lecteurs d'écran.
- Les dialogues Radix gèrent le focus, mais les formulaires legacy n'ont pas tous `aria-invalid` /
  `aria-describedby`.
- Tableaux : en mode cartes à 375 px, vérifier que l'ordre de lecture reste logique.

**Recommandation** : ajouter `role="status"` / `aria-live="polite"` sur les zones de message, et
`aria-describedby` sur les champs en erreur, page par page pendant la migration.

---

## 9. Responsive

Mesures déjà réalisées :

| Largeur | Débordement | KPI | Navigation |
|---|---|---|---|
| 375 px | 0 | 1 colonne | drawer mobile |
| 768 px | 0 | 2 colonnes | drawer / sidebar |
| 1024 px | 0 | 2 colonnes | sidebar |
| 1440 px | 0 | 4 colonnes | sidebar 256 px |

- `[&>*]:min-w-0` appliqué sur les 5 grilles de graphiques.
- `DataTable` bascule en cartes à 375 px et en tableau à 768 px.
- `useEcharts` utilise un **ResizeObserver** pour recalculer à la taille du conteneur.

**Risque connu** : crash `removeChild` lors du démontage d'un graphique ECharts. Le ResizeObserver ne
suffit pas à garantir un `dispose()` propre dans tous les cas de navigation rapide.
**Recommandation** : encapsuler le montage ECharts et ajouter un test de navigation
dashboard → autre page → retour.

---

## 10. Tests frontend

### Constat
`package.json` ne contient **aucun** runner de test :
- pas de `vitest`, pas de `jest`, pas de `@testing-library/react`, pas de Playwright/Cypress.

Conséquence :
- 0 test unitaire, 0 test de composant, 0 test E2E automatisé.
- Les validations réalisées sont **manuelles** (parcours parent complet, 27 requêtes, 0 erreur console).
- Toute régression de typage ou de rendu n'est détectée qu'à l'exécution.

### Recommandation minimale
1. Ajouter `vitest` + `@testing-library/react` + `jsdom`.
2. Tester en priorité :
   - `KpiCard` (rendu, progression, a11y),
   - `DataTable` (tri, pagination, état vide/erreur),
   - `ProtectedRoute` (rôle autorisé/interdit),
   - `client.ts` (refresh unique, normalisation d'erreur).
3. Ajouter un E2E Playwright pour les 4 parcours critiques (login par rôle, création d'échéancier,
   validation de paiement, consultation des bourses).

---

## 11. Constats priorisés

| ID | Constat | Sévérité | Effort |
|---|---|---|---|
| F1 | `tsc` rouge : 161 erreurs sur Schedules/Payments | **Bloquant** | M |
| F2 | 7 pages `.jsx` non typées (5 412 lignes) | Élevée | L |
| F3 | Bundle 2,4 Mo, aucun découpage par route | Élevée | M |
| F4 | Nivo + antd encore embarqués | Moyenne | M |
| F5 | Aucun test frontend | Élevée | M |
| F6 | Jetons en localStorage | Moyenne (voir SEC-06) | M |
| F7 | Pas d'ErrorBoundary global | Moyenne | S |
| F8 | Pas de `aria-live` sur les messages | Faible | S |
| F9 | Deux oranges, deux cartes KPI, deux systèmes de composants | Faible | S |
| F10 | Actions d'écriture visibles pour les rôles lecture seule sur `/etudiants` | Faible | S |

---

## 12. Plan de remise en état (ordre)

1. **F1** — typer `SchedulesPage.tsx` et `PaymentsPage.tsx` jusqu'à `tsc = 0`.
2. **F2** — migrer les 7 `.jsx` un par un, du plus petit au plus gros :
   `CardPage` → `UsersPage` → `AcademicPage` → `EnrollmentsPage` → `ReportsPage` → `ParentsPage` → `FeesPage`.
3. Retirer `allowJs` et supprimer `.jsx-backup` après validation.
4. **F4/F3** — supprimer Nivo/antd, passer les routes en `lazy`, mesurer le bundle avant/après.
5. **F5** — ajouter le socle de tests et les 4 E2E.
6. **F7/F8/F9/F10** — finitions transverses.

Chaque étape doit être validée par : `npx tsc --noEmit` (0), `npx oxlint src/` (0 erreur),
`npm run build`, puis un parcours manuel du rôle concerné.
