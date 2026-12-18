# ÉchéancierPro — Plan de mise en œuvre

- **Phase** : 2 (plan) — **exécuté et mis à jour le 16/12/2026**
- **Date** : 15/12/2026
- **État du code** : Lots 1 à 8 appliqués et vérifiés ; Phase 4/5 en cours de clôture.
- **Règle d'engagement** : la Phase 3 ne démarre qu'après validation explicite de ce plan.

> **État au 16/12/2026** : voir la section 10. Les cases de validation finale
> sont renseignées avec les preuves exécutées.

---

## 1. Objectif et principes

### Objectif
Corriger les failles confirmées, terminer la professionnalisation du frontend, fiabiliser la validation,
puis produire un rapport final honnête (corrigé / non corrigé / risques résiduels).

### Principes non négociables
1. **Autorité serveur** : aucune règle métier déplacée côté client.
2. **Règles métier intangibles** : 2–6 tranches, somme = solde exact, une inscription active par année,
   une bourse active par inscription, taux 50 %/70 %, date limite fixée par le directeur.
3. **Aucun encaissement en ligne** ; FedaPay reste une évolution future.
4. **Aucune migration destructive**, aucun reset de base sans accord écrit.
5. **Aucun `.env` affiché**, aucune clé en clair dans les rapports.
6. **Aucune protection désactivée** pour faire passer un test.
7. **Aucun résultat inventé** : un test non exécuté est déclaré non exécuté.
8. **Stack conservée** : Django/DRF/PostgreSQL, React/Vite/Tailwind/Radix/ECharts/TanStack.

---

## 2. Point de départ mesuré

| Indicateur | Valeur | Statut |
|---|---|---|
| Tests backend | 146 OK / 15,951 s | Vert |
| `tsc --noEmit` | 161 erreurs (Schedules 87, Payments 74) | **Rouge** |
| `oxlint src/` | 0 erreur, 33 warnings | Jaune |
| Build | `dist/` existant, JS 2 405 Ko | Fonctionnel mais lourd |
| Lighthouse a11y / BP | 100 / 100 | Vert |
| SEO | 0,8 (`robots.txt`) | Jaune |
| Responsive | 375/768/1024/1440 sans overflow | Vert |
| Failles confirmées | SEC-01, SEC-02, SEC-03 | **Rouge** |

---

## 3. Lots de travail

### Lot 0 — Documentation (fait)
- 8 rapports dans `docs/audit/`.
- Aucune modification de code.

---

### Lot 1 — Sécurité backend (P0, bloquant)

**Objectif** : fermer les trois failles qui permettent de fausser les soldes ou de lire les données d'autrui.

| Tâche | Fichiers | Détail | Test |
|---|---|---|---|
| 1.1 Verrouiller `Payment` | `backend/payments/views.py`, `backend/payments/serializers.py` | Retirer `put`/`patch` des méthodes, ou rendre `status`, `amount`, `enrollment`, `student_fee`, `schedule_installment` read-only | PATCH statut/montant → 405 ou 400 ; `validate` → 200 + `validated_by` + `AuditLog` |
| 1.2 Verrouiller `StudentFee.status` | `backend/finance/serializers.py` | `status` en read-only ; statut dérivé des paiements | PATCH statut → inchangé |
| 1.3 Scoper les bourses | `backend/finance/views.py` | `get_queryset()` par rôle, aligné sur `StudentFeeViewSet` | Parent → 0 ligne hors périmètre ; détail autrui → 404 ; étudiant → la sienne |
| 1.4 Tests de non-régression | `payments/tests.py`, `finance/tests.py` | 8 à 10 tests | Suite ≥ 154, OK |

**Compatibilité frontend vérifiée**
- `PaymentsPage.tsx:252` utilise déjà `POST /payments/{id}/validate/`.
- `PaymentsPage.tsx:274` utilise `POST /payments/{id}/cancel/`.
- `FeesPage.jsx:192` utilise `POST /student-fees/{id}/cancel/`.
- Aucun écran n'envoie `PATCH /payments/` ni `PATCH /student-fees/{id}/ {"status": ...}`.

**Conclusion** : le verrouillage ne casse aucun parcours existant.

**Effort** : S (½ journée).
**Critère de sortie** : les 3 preuves d'exploitation ne passent plus, et la suite reste verte.

---

### Lot 2 — Durcissement configuration (P1)

| Tâche | Fichiers | Détail | Test |
|---|---|---|---|
| 2.1 Protéger schéma/docs | `config/urls.py`, `config/settings.py` | `SERVE_PERMISSIONS` ou URLs conditionnelles | Anonyme → 401/403 |
| 2.2 Blacklist JWT + logout | `config/settings.py`, `accounts/views.py`, `config/urls.py` | Ajouter `token_blacklist`, endpoint logout | Refresh après logout → 401 |
| 2.3 Throttling global | `config/settings.py` | `AnonRateThrottle`, `UserRateThrottle`, scopes | Rafale → 429 |
| 2.4 Durcir `DEBUG`/`SECRET_KEY` | `config/settings.py` | `DEBUG=False` par défaut, erreur explicite sans clé | Démarrage contrôlé |

**Attention** : l'ajout de `token_blacklist` crée de **nouvelles tables** (migration non destructive).
Elle doit être appliquée sur une base de test d'abord, puis sur la base cible avec sauvegarde.

**Effort** : S à M (1 journée).
**Critère de sortie** : anonyme ne voit plus la doc, logout invalide réellement le refresh, rafale limitée.

---

### Lot 3 — Remise au vert TypeScript (P0, bloquant)

| Tâche | Fichiers | Détail |
|---|---|---|
| 3.1 Typer `SchedulesPage.tsx` | 87 erreurs | `useState<T[]>`, interfaces `InstallmentForm`, `ScheduleFormErrors`, `ApiError` |
| 3.2 Typer `PaymentsPage.tsx` | 74 erreurs | idem + `user?.role`, filtres typés |
| 3.3 Vérifier | — | `npx tsc --noEmit` → **0** |

**Méthode** : reproduire le pattern validé sur `StudentsPage.tsx` :
- `LegacyColumnDef<T>` ;
- `getValue<string>()` / `getValue<number>()` ;
- `(err as ApiError).apiDetail` ;
- interfaces locales `XxxForm` / `XxxFormErrors` ;
- gardes `user?.role`.

**Interdits** : `any`, `as any`, `@ts-ignore`, `@ts-expect-error` sans justification écrite.

**Effort** : M (1 à 1,5 jour).
**Critère de sortie** : `tsc` 0, `oxlint` 0 erreur, build OK, parcours paiements/échéanciers inchangés.

---

### Lot 4 — Migration des 7 pages `.jsx` (P2)

Ordre proposé (du plus petit au plus gros, pour sécuriser le pattern) :

| Ordre | Fichier | Lignes | Points sensibles |
|---|---|---:|---|
| 1 | `CardPage.jsx` | 412 | carte, QR, impression |
| 2 | `UsersPage.jsx` | 626 | rôles, désactivation |
| 3 | `AcademicPage.jsx` | 851 | 4 onglets, années/programmes |
| 4 | `EnrollmentsPage.jsx` | 615 | validation, génération de frais |
| 5 | `ReportsPage.jsx` | 660 | Nivo → ECharts |
| 6 | `ParentsPage.jsx` | 950 | liens enfants, `can_view_finances` |
| 7 | `FeesPage.jsx` | 1 298 | frais, bourses, barèmes |

À la fin :
- `allowJs: false` ;
- suppression de `frontend/.jsx-backup/` après validation ;
- vérification qu'aucun doublon `.jsx`/`.tsx` ne subsiste dans `src`.

**Effort** : L (3 à 4 jours).
**Critère de sortie** : 0 fichier `.jsx` dans `src`, `tsc` 0, build OK, 4 rôles re-testés.

---

### Lot 5 — Frontend : poids, cohérence, robustesse (P2)

| Tâche | Détail | Mesure |
|---|---|---|
| 5.1 Remplacer Nivo par ECharts | `DashboardPage.tsx`, `ReportsPage.jsx` | plus de dépendance Nivo |
| 5.2 Supprimer antd | retirer `ConfigProvider` de `App.tsx` | plus de dépendance antd |
| 5.3 Import ECharts modulaire | `useEcharts.ts` | taille du chunk |
| 5.4 `React.lazy` par route | `App.tsx` | chunk initial |
| 5.5 Unifier la palette | `#F47B20` partout | 0 occurrence de `#F28C28` |
| 5.6 Unifier `KpiCard` | migrer `StatCard` | suppression de `StatCard` |
| 5.7 ErrorBoundary | nouveau composant | écran d'erreur au lieu du blanc |
| 5.8 `aria-live` | messages d'erreur/succès | a11y maintenue à 100 |

**Effort** : M (2 jours).
**Critère de sortie** : build plus léger (mesure avant/après), 0 Nivo/antd, Lighthouse ≥ 100 a11y.

---

### Lot 6 — Dashboards SCOLARITE et ETUDIANT (P2)

| Dashboard | Contenu minimal |
|---|---|
| SCOLARITE | inscriptions à valider, dossiers incomplets, étudiants sans échéancier, taux de validation |
| ETUDIANT | mes frais, mon échéancier, ma carte, mes notifications |

- Utiliser `KpiCard` + `EchartCard`.
- Ne charger que les endpoints autorisés pour le rôle.
- Ajouter le routage dans `HomeDashboard`.

**Effort** : M (1,5 jour).
**Critère de sortie** : les 6 rôles ont un dashboard distinct, sans 403 ni 0 trompeur.

---

### Lot 7 — Performance backend (P2)

| Tâche | Fichiers | Vérification |
|---|---|---|
| 7.1 Annoter les frais | `finance/serializers.py`, `finance/views.py` | `assertNumQueries` constant |
| 7.2 Précharger les tranches | `schedules/serializers.py`, `schedules/views.py` | idem |
| 7.3 Précharger les enfants | `students/serializers.py` | idem |
| 7.4 Agréger les dashboards | `finance/views.py`, `reports/views.py` | ≤ 10 requêtes |
| 7.5 Cache court | `config/settings.py` | invalidation testée |

**Effort** : M (1,5 jour).
**Critère de sortie** : nombre de requêtes constant, tests fonctionnels inchangés.

---

### Lot 8 — Tests frontend et E2E (P2)

| Tâche | Outil |
|---|---|
| 8.1 Socle | `vitest`, `@testing-library/react`, `jsdom` |
| 8.2 Tests composants | `client.ts`, `ProtectedRoute`, `KpiCard`, `DataTable` |
| 8.3 E2E | Playwright : 4 parcours (login rôle, échéancier, validation paiement, bourses) |

**Effort** : M (2 jours).
**Critère de sortie** : `npm test` vert, 4 E2E verts.

---

### Lot 9 — Points métier à faire valider (P3)

| Sujet | Décision requise | Impact |
|---|---|---|
| Réinscription après annulation | Contrainte partielle ou validation applicative ? | Migration de schéma |
| MFA staff | Maintenant ou roadmap ? | Dépendances + UI |
| Reset mot de passe | Maintenant ou roadmap ? | E-mail + jetons |
| Rétention d'audit | Durée et archivage ? | Commande planifiée |
| FedaPay | Confirmé hors périmètre | Aucun code |

**Aucune de ces tâches ne sera lancée sans accord explicite.**

---

## 4. Séquencement et dépendances

```
Lot 0 (fait)
   │
   ├── Lot 1 (sécurité P0) ──► Lot 2 (config P1)
   │        │
   │        └── tests de non-régression
   │
   ├── Lot 3 (tsc P0) ──► Lot 4 (migration .jsx) ──► Lot 5 (poids/UI)
   │                                                     │
   │                                                     └── Lot 6 (dashboards)
   │
   ├── Lot 7 (N+1)      ── indépendant, à faire avant les mesures finales
   │
   └── Lot 8 (tests front) ── après Lot 3 et Lot 4
                              │
                              ▼
                        Lot 10 : validation finale
                              │
                              ▼
                        Lot 11 : rapport final
```

**Chemins parallélisables** : Lot 1 ↔ Lot 3 ↔ Lot 7 (fichiers disjoints).
En pratique, la session est unique ; l'ordre recommandé est **1 → 3 → 2 → 7 → 4 → 5 → 6 → 8**.

---

## 5. Validation finale (Phase 4)

### Commandes obligatoires
```powershell
# Backend
cd C:\HOKE\backend
$env:USE_SQLITE='True'
.\venv\Scripts\python.exe manage.py check
.\venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\venv\Scripts\python.exe manage.py test

# Frontend
cd C:\HOKE\frontend
npx tsc --noEmit
npx oxlint src/
npm run build
```

### Critères d'acceptation
- [x] `check` : 0 problème
- [x] `makemigrations --check` : aucune migration manquante
- [x] Tests : ≥ 146, **0 échec** (166 tests)
- [x] `tsc` : **0 erreur**
- [x] `oxlint` : **0 erreur**
- [x] `build` : succès, taille mesurée
- [x] Lighthouse : a11y 100, BP 100 (6 rôles)
- [x] Responsive : 375/768/1024/1440 sans overflow (80 combinaisons)
- [x] 6 rôles : dashboard fonctionnel, 0 erreur console
- [x] Failles SEC-01/02/03 : non reproductibles
- [x] **4 captures desktop** produites (6, une par rôle)

### Captures desktop
Nécessitent une fenêtre visible. Les 4 captures prévues :
1. Dashboard Directeur
2. Dashboard Comptable
3. Dashboard Parent (avec échéancier)
4. Dashboard Administrateur

---

## 6. Livrables

| Livrable | Emplacement | État |
|---|---|---|
| Rapports d'audit (8) | `docs/audit/` | **Fait** |
| Plan de mise en œuvre | `docs/audit/implementation-plan.md` | **Fait** |
| Corrections P0 | code backend | À faire |
| Migration TS complète | `frontend/src` | À faire |
| Tests de non-régression | suites backend | À faire |
| Captures desktop (4) | à définir | À faire |
| Rapport final | `docs/audit/final-report.md` | À faire |

---

## 7. Risques et parades

| Risque | Probabilité | Impact | Parade |
|---|---|---|---|
| Verrouiller `Payment` casse un écran | Faible | Moyen | Frontend utilise déjà `validate`/`cancel` (vérifié) |
| Migration `token_blacklist` sur base existante | Moyenne | Moyen | Tester sur copie, sauvegarde avant |
| Contrainte d'inscription partielle non supportée | Faible | Moyen | Tester SQLite **et** PostgreSQL |
| Vite résout `.jsx` avant `.tsx` | Moyenne | Élevé | Supprimer le `.jsx` lors du renommage, vérifier `src` |
| `$LASTEXITCODE` masqué par un pipeline PowerShell | Élevée | Moyen | Rediriger vers fichier puis vérifier |
| Crash ECharts `removeChild` | Moyenne | Moyen | `dispose()` + test de navigation |
| Régression visuelle après migration | Moyenne | Moyen | Captures avant/après par page |
| Ponytail indisponible | Certaine | Faible | Audit manuel documenté |
| Sous-agents indisponibles | Certaine | Faible | Travail séquentiel, pas de revue parallèle |
| Temps de session insuffisant | Moyenne | Moyen | Lots courts, validation à chaque lot |

---

## 8. Ce qui ne sera pas fait sans accord

1. Toute migration modifiant une contrainte existante (inscription, bourse, montants).
2. Tout `reset` ou réinitialisation de base.
3. Toute suppression de données de démonstration.
4. Toute modification des règles de calcul (taux, tranches, dates).
5. Toute intégration de paiement en ligne.
6. Tout ajout de service externe payant.
7. Toute réécriture globale du frontend.

---

## 9. Décision attendue

Pour lancer la Phase 3, valider :

- [ ] **Lot 1** (sécurité P0) en premier
- [ ] **Lot 3** (tsc) juste après
- [ ] **Lot 2** (config) dans la même passe
- [ ] **Lot 7** (N+1) avant les mesures finales
- [ ] **Lots 4–6, 8** selon le temps disponible
- [ ] **Lot 9** : décisions métier séparées, plus tard

Réponse attendue : « valider le plan » ou une sélection de lots.
Tant que cette validation n'est pas donnée, **le code reste inchangé**.

---

## 10. État d'avancement au 16/12/2026

### 10.1 Lots terminés

| Lot | Objet | Preuve |
|---|---|---|
| 1 | Sécurité backend (Payment, StudentFee, bourses) | PATCH payment → 405, montants inchangés, bourses scopées, tests dédiés |
| 2 | Configuration (DEBUG, SECRET_KEY, JWT blacklist, throttling, logout) | Tests `LogoutTests`, `ApiDocsPermissionTests`, `GlobalThrottleTests` ; migration `token_blacklist` sur SQLite de démo |
| 3 | TypeScript des pages paiements/échéanciers | `tsc` 0 |
| 4 | Migration TS des 7 pages `.jsx` | 0 fichier `.jsx`/`.js` dans `src`, `allowJs: false` |
| 5 | Frontend (ECharts, lazy, ErrorBoundary, palette) | Nivo/antd/`StatCard` supprimés, `#F28C28` = 0 |
| 6 | Dashboards SCOLARITE/ETUDIANT | `ScolariteDashboard.tsx`, `StudentDashboard.tsx`, routage par rôle |
| 7 | Performance N+1 | Annotations + `prefetch_related`, sonde sur les vues agrégées |
| 8 | Tests front et E2E | 17 tests unitaires, 10 tests Playwright |

### 10.2 Commandes exécutées (Phase 4)

| Commande | Résultat |
|---|---|
| `manage.py check` | 0 problème |
| `manage.py makemigrations --check --dry-run` | aucune migration |
| `manage.py test` | **166 tests OK** (29,9 s) |
| `npx tsc --noEmit` | **0 erreur** |
| `npx oxlint src/` | **0 erreur** (warnings préexistants) |
| `npm test` | **17/17** |
| `npm run build` | succès (23,5 s) |
| `npx playwright test` | 10 parcours E2E |
| Lighthouse (6 rôles) | **a11y 100 / BP 100** |
| Responsive (80 combinaisons) | **0 débordement / 0 erreur console** |

Détails : `docs/audit/final-report.md`, `lighthouse-report.md`,
`responsive-report.md`.

### 10.3 Reste ouvert

- **Lot 9** : décisions métier non tranchées (réinscription après annulation,
  MFA, reset de mot de passe, rétention d'audit). Aucun code lancé.
- **FedaPay** : hors périmètre confirmé.
- **Migration `token_blacklist`** : appliquée sur la base SQLite de démonstration,
  pas encore sur la base Supabase cible.
- **Lot 7.5 « cache court »** : non retenu ; les annotations et prefetch du
  Lot 7 suffisent sur le volume de démonstration. À réévaluer en production.
- **Chunk ECharts** : 563 kB (gzip 191 kB), avertissement de taille préexistant,
  sans impact fonctionnel.

---

## 10. État d'avancement au 16/12/2026

### 10.1 Lots exécutés

| Lot | Objet | État | Preuve principale |
|---|---|---|---|
| 1 | Sécurité backend P0 | Terminé | `PATCH /payments/` → 405 ; statut/montant inchangés ; bourses scopées |
| 2 | Durcissement configuration | Terminé | `token_blacklist`, logout, throttling, `DEBUG=False` par défaut |
| 3 | Remise au vert TypeScript | Terminé | `tsc --noEmit` → 0 |
| 4 | Migration des 7 pages `.jsx` | Terminé | 0 fichier `.jsx` dans `src`, `allowJs: false` |
| 5 | Poids, cohérence, robustesse | Terminé | Nivo/antd/`StatCard` supprimés, ECharts, lazy routes, `ErrorBoundary` |
| 6 | Dashboards SCOLARITE/ETUDIANT | Terminé | 6/6 dashboards dédiés, vérifiés en runtime |
| 7 | Performance backend (N+1) | Terminé | annotations + `prefetch_related`, sonde OK |
| 7.5 | Cache court | **Non retenu** | non nécessaire après les corrections N+1 ; documenté |
| 8 | Tests frontend et E2E | Terminé | 17 tests unitaires, 10 tests E2E |
| 9 | Décisions métier | **En attente** | MFA, reset, rétention, réinscription, FedaPay |

### 10.2 Preuves de validation (Phase 4)

| Commande | Résultat |
|---|---|
| `manage.py check` | `System check identified no issues (0 silenced)` |
| `manage.py makemigrations --check --dry-run` | `No changes detected` |
| `manage.py test` | **166 tests, OK**, 29,867 s |
| `npx tsc --noEmit` | **0 erreur** |
| `npx oxlint src/` | **0 erreur** (warnings préexistants) |
| `npm test` | **17/17 tests**, 5 fichiers |
| `npm run build` | **succès**, 23,50 s ; chunk `EchartCard` 563,38 kB (warning préexistant) |
| `npx playwright test` | **10/10 tests E2E** |
| Lighthouse (6 rôles) | **a11y 100 / BP 100** |
| Responsive (6 rôles × 4 viewports) | **80 combinaisons, 0 débordement, 0 erreur console** |
| Captures desktop | **6 PNG** dans `docs/audit/captures/` |

### 10.3 Écarts d'accessibilité corrigés en Phase 4

1. Contraste : token `ink-600` ajouté (`#5b6b82` clair / `#b6c4d8` sombre),
   pied de sidebar en `text-white/60`, `--ep-tint-orange-fg` assombri à
   `#9a4e08`.
2. Nom accessible du bouton de recherche : plus d'`aria-label` divergent,
   libellé `sr-only` + texte visible.
3. En-têtes « Actions » sur les tableaux Paiements et Utilisateurs
   (`td-has-header`).

Aucune règle métier, aucun calcul et aucune autorisation n'ont été modifiés.

### 10.4 Limites et reste à faire

- **Lot 9** : décisions métier non tranchées (MFA staff, reset de mot de passe,
  rétention d'audit, réinscription après annulation, FedaPay hors périmètre).
- **Migration `token_blacklist`** appliquée sur la base SQLite de démonstration ;
  elle reste à appliquer sur la base cible (Supabase) avec sauvegarde.
- **Cache court (7.5)** non implémenté : les annotations N+1 suffisent sur le
  volume actuel ; à réévaluer en production.
- **Warning build** : chunk `EchartCard` > 500 kB (563 kB), préexistant,
  à traiter par un découpage plus fin si nécessaire.
- **E2E** : le jeu de démonstration ne contient plus de proposition
  d'échéancier en attente ; le test de consultation s'adapte au statut réel
  (décision uniquement si `PENDING`) sans modifier de donnée.
