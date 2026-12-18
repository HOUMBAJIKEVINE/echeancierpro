# ÉchéancierPro — Audit des tableaux de bord

- **Phase** : 2 (rapport), lecture seule
- **Date** : 15/12/2026
- **Périmètre** : `frontend/src/pages/dashboards/*`, `DashboardPage.tsx`, `KpiCard`, `EchartCard`, `useEcharts`,
  routage `/`, endpoints de données associés
- **Méthode** : lecture du code + parcours E2E déjà exécutés (Directeur, Comptable, Administrateur, Parent),
  mesures responsive et Lighthouse.

> **Mise à jour du 16/12/2026** : les écarts D1 à D7 de ce rapport ont été corrigés
> (Lots 5, 6 et 7). Les 6 rôles disposent désormais d'un tableau de bord dédié ;
> voir la section 10 pour l'état final et les preuves.

---

## 1. Synthèse

L'objectif « **un tableau de bord distinct par rôle** » est **atteint pour 4 des 6 rôles** :

| Rôle | Écran affiché sur `/` | Statut |
|---|---|---|
| SUPERADMIN | `AdminDashboard.tsx` (344 l.) | Terminé et testé |
| DIRECTEUR | `DirectorDashboard.tsx` (719 l.) | Terminé et testé |
| COMPTABLE | `AccountantDashboard.tsx` (435 l.) | Terminé et testé |
| PARENT | `ParentDashboard.tsx` (543 l.) | Terminé et testé |
| SCOLARITE | `DashboardPage.tsx` générique | **Non dédié** |
| ETUDIANT | `DashboardPage.tsx` générique | **Non dédié** |

Le routage est explicite dans `App.tsx:71-78` et ne repose pas sur une heuristique.

**Verdict** : les 4 dashboards opérationnels respectent la charte et fonctionnent. Les deux rôles restants
utilisent encore l'ancienne page générique, qui conserve Nivo et l'ancien `StatCard`. C'est le principal
écart restant sur cet axe.

---

## 2. Preuves de fonctionnement

| Dashboard | Vérification | Résultat |
|---|---|---|
| Directeur | Parcours E2E, navigation, graphiques | OK |
| Comptable | **25 requêtes API**, toutes **200**, 0 erreur console | OK |
| Administrateur | **8 requêtes API**, toutes **200** | OK |
| Parent | Parcours complet jusqu'à la création d'échéancier (`POST /schedules/` → **201**) | OK |

Le parcours parent a produit l'échéancier `ECH-2026-F23E0171B074` (3 tranches 88 333 / 88 333 / 88 334,
statut « En attente »), avec **27 GET 200** et **0 erreur console**.

---

## 3. Description par dashboard

### 3.1 Directeur — `DirectorDashboard.tsx`
- Vision globale : effectifs, inscriptions, recouvrement, impayés, échéances.
- Graphiques ECharts via `EchartCard`.
- Accès aux rapports et à l'audit.
- 719 lignes : le plus volumineux, plusieurs sections et états.

**Points d'attention**
- Taille du fichier : envisager d'extraire des sous-composants par section.
- Vérifier que chaque KPI mène à la page filtrée correspondante (exigence « chaque bouton/filtre fonctionnel »).

### 3.2 Comptable — `AccountantDashboard.tsx`
- 7 KPI (`KpiCard`) : encaissements du jour, du mois, validés, en retard, échéances à venir…
- 2 graphiques : évolution des encaissements, répartition par moyen de paiement.
- Tables : derniers paiements, échéances à surveiller.
- Recherche financière rapide (`StudentFinanceSearch`).
- TanStack Query avec requêtes parallèles (`useQuery` × 8).

**Point fort** : les erreurs de requête sont isolées par bloc, ce qui évite qu'un endpoint en échec
blanchisse tout le dashboard.

### 3.3 Administrateur — `AdminDashboard.tsx`
- 7 KPI : comptes, rôles, activités.
- Graphique « Comptes par rôle ».
- Journal d'audit récent.
- `UsersTable` et `HealthPanel` réutilisés.
- 2 requêtes principales (`stats`, `activity`) + composants autonomes.

**Point d'attention** : le dashboard agrège des données d'audit et de santé ; il doit rester
strictement réservé à `SUPERADMIN` (c'est le cas côté route et côté API).

### 3.4 Parent — `ParentDashboard.tsx`
- Sélecteur d'enfant (`ChildSelector`).
- Résumé financier par enfant : total, payé, solde, bourse.
- Échéancier et tranches (`ScheduleTimeline`).
- Proposition d'échéancier (`ProposeScheduleDialog`).
- Carte étudiante (`StudentCardDialog`).
- Notifications récentes.

**Point fort** : le parcours complet a été validé, y compris une règle métier complexe
(3 tranches dont la somme égale exactement le solde).

**Point d'attention** : la `can_view_finances` est appliquée côté serveur pour les paiements et le résumé
(vérifié), mais l'UI doit aussi gérer le cas « enfant sans droit finances » sans afficher de zéros trompeurs.

### 3.5 Générique — `DashboardPage.tsx` (SCOLARITE, ETUDIANT)
- Ancienne implémentation : Nivo (`ResponsiveBar`, `ResponsivePie`), `StatCard`.
- Charge `/reports/overview/`, `/finance/dashboard/`, `/reports/collections/` pour les rôles finance,
  et des compteurs pour les autres.
- Utilise `useChartTheme` (thème Nivo) au lieu de `useEcharts`.

**Problème** : SCOLARITE et ETUDIANT n'ont pas de tableau de bord réellement adapté à leurs missions.
Pour SCOLARITE, les indicateurs pertinents sont les inscriptions à valider, les dossiers incomplets,
les étudiants sans échéancier. Pour ETUDIANT, ce sont ses frais, son échéancier et sa carte.

---

## 4. Conformité à la charte

| Exigence | Résultat | Preuve |
|---|---|---|
| Blanc dominant | Oui | `bg-surface`, `bg-canvas` |
| Orange accent | Oui | `KpiCard` tone accent, `EchartCard` |
| Noir / gris | Oui | `text-ink-950`, `text-ink-500` |
| Aucun dégradé | Oui | 0 occurrence de `gradient` |
| Aucun emoji | Oui | 0 occurrence |
| Lucide | Oui | `type LucideIcon` dans `KpiCard` |
| ECharts | Oui sur les 4 dashboards dédiés | `EchartCard`, `useEcharts` |
| Responsive | Oui | KPI 1/2/2/4, 0 débordement |
| Accessibilité | Oui | Lighthouse 100, `role="progressbar"` + `aria-label` |

### Incohérence de palette
`index.css:130` définit une palette spécifique aux dashboards :
```css
html:not(.dark) .dash-palette { --color-brand-500: #f47b20; ... }
```
alors que les tokens globaux utilisent `#f28c28` (`index.css:36,74`) et que `CHART_COLORS.orange`
vaut `#F47B20`. Les dashboards sont donc cohérents entre eux, mais **pas avec le reste de l'application**.

**Recommandation** : choisir une valeur unique (probablement `#F47B20`, déjà utilisée par les graphiques)
et l'appliquer aux tokens globaux, ou l'inverse. Documenter le choix dans le design system.

---

## 5. KPI et composants

### 5.1 `KpiCard` — bon composant
```tsx
const interactive = Boolean(onClick);
const Component = interactive ? 'button' : 'div';
...
role="progressbar"
aria-label={`Avancement : ${label}`}
aria-valuenow / aria-valuemin / aria-valuemax
```
- Sémantique correcte (vrai `<button>` si cliquable).
- Focus visible.
- Barre de progression accessible.
- `truncate` sur la valeur : attention aux très grands montants sur mobile.

### 5.2 `EchartCard` + `useEcharts`
- Initialisation ECharts + `ResizeObserver`.
- Palette sans dégradé.
- **Risque** : `dispose()` à garantir au démontage (crash `removeChild` observé comme piège connu).
- **Recommandation** : test de navigation rapide entre dashboards.

### 5.3 Duplication `StatCard` / `KpiCard`
- `StatCard` reste utilisé par `DashboardPage`, `ImportPage`, `ReportsPage`.
- `KpiCard` est utilisé par les 4 dashboards dédiés.
- Styles, tailles et accessibilité différents.

**Recommandation** : migrer les usages restants vers `KpiCard`, puis supprimer `StatCard`.

---

## 6. Données et performance

### 6.1 Sources
| Dashboard | Endpoints principaux |
|---|---|
| Directeur | `/reports/overview/`, `/reports/collections/`, `/finance/dashboard/`, listes |
| Comptable | `/reports/overview/`, `/reports/collections/`, `/payments/`, `/schedules/installments/` |
| Admin | `/accounts/users/stats/`, `/audit-logs/`, `/health/`, `/accounts/users/` |
| Parent | `/parents/`, `/enrollments/mine/`, `/payments/summary/`, `/schedules/`, `/student-cards/` |
| Générique | `/reports/*`, `/finance/dashboard/` + compteurs |

### 6.2 Problèmes de performance côté serveur
Les dashboards déclenchent des vues d'agrégat qui appellent `paid_for_fee` **par frais** :
- `FinanceDashboardView`
- `OutstandingReportView`

et des serializers qui recalculent des soldes ligne par ligne :
- `PaymentScheduleSerializer.balance_remaining`
- `InstallmentSerializer` (≈ 2 requêtes par tranche)

**Conséquence** : le nombre de requêtes augmente linéairement avec le nombre d'étudiants/frais.
Sur les données de démonstration (12 étudiants), c'est invisible ; en production, ce sera le premier
point de ralentissement.

**Recommandation** : annotations `Sum` conditionnelles et `prefetch_related` (voir `performance-audit.md`).

### 6.3 Cache frontend
TanStack Query est utilisé sur les 4 dashboards avec des clés de requête. Vérifier :
- `staleTime` cohérent (les montants financiers ne doivent pas être trop périmés) ;
- invalidation après validation d'un paiement ou création d'un échéancier ;
- pas de double fetch entre le dashboard et les composants enfants.

---

## 7. États et robustesse

| État | Dashboards dédiés | DashboardPage générique |
|---|---|---|
| Chargement | squelettes / `LoadingState` | `LoadingState` |
| Erreur | par bloc, avec `onRetry` | globale |
| Vide | messages dédiés | partiel |
| Donnée absente (`null`) | géré par KPI | risque de `0` trompeur |

**Point d'attention** : un `0 FCFA` affiché à cause d'une erreur silencieuse est plus dangereux qu'un
état d'erreur explicite. Vérifier que chaque KPI distingue « zéro réel » de « non chargé ».

---

## 8. Constats priorisés

| ID | Constat | Sévérité | Effort |
|---|---|---|---|
| D1 | SCOLARITE et ETUDIANT n'ont pas de dashboard dédié | Moyenne | M |
| D2 | `DashboardPage` utilise encore Nivo + `StatCard` | Moyenne | S |
| D3 | Deux oranges (`#F47B20` / `#F28C28`) | Faible | XS |
| D4 | `StatCard` et `KpiCard` dupliqués | Faible | S |
| D5 | N+1 backend sur les agrégats des dashboards | Élevée (production) | M |
| D6 | Risque de crash ECharts au démontage | Moyenne | S |
| D7 | Indicateurs SCOLARITE/ETUDIANT non métier | Moyenne | M |

---

## 9. Plan recommandé

1. **D5** d'abord (backend) : les dashboards sont déjà fonctionnels, mais leurs requêtes doivent passer à
   l'échelle. Corriger les annotations et les prefetch.
2. **D2/D6** : remplacer Nivo par ECharts dans `DashboardPage`, fiabiliser le `dispose()`.
3. **D1/D7** : construire un `ScolariteDashboard` (inscriptions en attente, dossiers incomplets,
   échéanciers manquants, taux de validation) et un `StudentDashboard` (mes frais, mon échéancier,
   ma carte, mes notifications).
4. **D3/D4** : unifier la palette et les cartes.
5. Rejouer les parcours E2E des 6 rôles + captures desktop.

**Aucune de ces étapes ne modifie les règles métier** : il s'agit d'affichage et d'agrégation.

---

## 10. Mise à jour du 16/12/2026 — état final

### 10.1 Les 6 tableaux de bord sont dédiés

| Rôle | Écran affiché sur `/` | Statut |
|---|---|---|
| SUPERADMIN | `AdminDashboard.tsx` | Terminé |
| DIRECTEUR | `DirectorDashboard.tsx` | Terminé |
| COMPTABLE | `AccountantDashboard.tsx` | Terminé |
| PARENT | `ParentDashboard.tsx` | Terminé |
| SCOLARITE | `ScolariteDashboard.tsx` | Terminé (Lot 6) |
| ETUDIANT | `StudentDashboard.tsx` | Terminé (Lot 6) |

`DashboardPage.tsx` n'est plus utilisé par le routeur de rôle ; il reste un
fallback technique pour les cas non couverts. Il utilise désormais ECharts
(Lot 5), plus Nivo.

### 10.2 SCOLARITE — `ScolariteDashboard.tsx`

- **Endpoints** : `/students/`, `/enrollments/`, `/schedules/` uniquement
  (via `fetchAllPages`, `page_size=100`). Aucun montant financier n'est demandé.
- **KPI** : inscriptions à valider, dossiers incomplets, inscriptions validées
  sans échéancier actif, taux de validation.
- **Graphiques** : donut des statuts d'inscription, barres empilées par filière.
- **Listes** : inscriptions récentes, dossiers à compléter, alertes.
- **Raccourcis** : `/etudiants`, `/inscriptions`, `/echanciers`, `/parents`,
  `/etudiants/import`, `/academique`.
- **Vérifié en runtime** : 0 à valider, 0 incomplet, 10 sans échéancier actif,
  100 % de validation ; appels API en 200, 0 erreur console.

### 10.3 ETUDIANT — `StudentDashboard.tsx`

- **Endpoints** : `/students/`, `/enrollments/mine/`,
  `/payments/summary/?enrollment=`, `/student-fees/`, `/schedules/`,
  `/student-cards/`, `/notifications/`.
- **Contenu** : profil, KPI financiers (dû, payé, reste, avancement),
  donut des frais, barres net/payé, détail des frais, `ScheduleTimeline`
  (proposition réservée au parent), carte étudiante (`StudentCardDialog`),
  notifications récentes (marquer lu, tout marquer, liens résolus).
- **Raccourcis** : `/frais`, `/paiements`, `/carte`, `/notifications`.
- **Vérifié en runtime** : 265 000 FCFA payés, 0 reste, 100 %, 2 frais,
  carte ouverte, notification `/payments` redirigée vers `/paiements`.

### 10.4 Écarts corrigés

| ID | Constat initial | Correction |
|---|---|---|
| D1 | SCOLARITE/ETUDIANT génériques | Dashboards dédiés (Lot 6) |
| D2 | Nivo + `StatCard` dans `DashboardPage` | ECharts + `KpiCard` (Lot 5) |
| D3 | Deux oranges | `#F47B20` partout, 0 occurrence de `#F28C28` |
| D4 | `StatCard`/`KpiCard` dupliqués | `StatCard` supprimé (Lot 5) |
| D5 | N+1 sur les agrégats | Annotations + `prefetch_related` (Lot 7) |
| D6 | Risque de crash ECharts | `dispose()` + `ErrorBoundary` (Lot 5) |
| D7 | Indicateurs non métier | KPI SCOLARITE/ETUDIANT métier (Lot 6) |

### 10.5 Accessibilité et responsive (Phase 4)

Les trois défauts relevés par Lighthouse ont été corrigés sans toucher aux
règles métier :

- contraste insuffisant du pied de sidebar, du bouton de recherche, du raccourci
  `Ctrl K` et du rôle du compte → token `ink-600` (`#5b6b82` en clair,
  `#b6c4d8` en sombre) et `text-white/60` ;
- nom accessible du bouton « Recherche rapide » désormais dérivé du texte
  visible + libellé `sr-only` ;
- en-têtes de colonne « Actions » ajoutés (paiements, utilisateurs), ce qui
  supprime l'alerte `td-has-header`.

Résultat Lighthouse (desktop 1440 × 900, session réelle par rôle) :
**accessibilité 100 et bonnes pratiques 100 pour les 6 rôles**
(voir `docs/audit/lighthouse-report.md`).

Responsive : **80 combinaisons** (6 rôles × 4 viewports × pages clés),
**0 débordement horizontal, 0 erreur console**
(voir `docs/audit/responsive-report.md`).
