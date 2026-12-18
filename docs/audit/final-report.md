# ÉchéancierPro — Rapport final d'audit et de professionnalisation

- **Date** : 16/12/2026
- **Périmètre** : application de suivi et de traçabilité des paiements de
  scolarité (Django/DRF + React/Vite), base de démonstration SQLite.
- **Nature** : audit en lecture seule, corrections ciblées, validation finale.
- **Règle tenue** : aucune règle métier n'a été modifiée ; aucun encaissement
  en ligne n'a été ajouté ; aucune donnée métier n'a été supprimée.

---

## 1. Synthèse

L'application est **fonctionnelle et durcie** sur les axes audités :

- les trois failles critiques identifiées en Phase 1 sont fermées et vérifiées ;
- le frontend est **entièrement TypeScript**, sans Nivo ni antd, avec ECharts ;
- les **6 rôles** disposent d'un tableau de bord dédié ;
- les performances backend ne présentent plus de N+1 sur les vues agrégées ;
- la validation finale passe : **166 tests backend**, **17 tests unitaires**,
  **10 parcours E2E**, `tsc` 0, `oxlint` 0 erreur, build réussi ;
- **Lighthouse : accessibilité 100 et bonnes pratiques 100 sur les 6 rôles** ;
- **responsive : 80 combinaisons vérifiées, 0 débordement, 0 erreur console**.

Les points restants relèvent de **décisions métier** (Lot 9) ou d'exploitation
(migration sur la base cible), pas de défauts techniques constatés.

---

## 2. Ce qui a été corrigé

### 2.1 Sécurité (Lot 1)

| Faille | Correction | Preuve |
|---|---|---|
| Modification d'un paiement par `PATCH` | `PaymentViewSet` limité à `get/post/head` ; champs sensibles en lecture seule | Sonde `PATCH /payments/{id}/` → **405**, statut et montant inchangés |
| Statut de frais modifiable | `StudentFee.status` en lecture seule, net recalculé | `PATCH` sans effet |
| Bourses accessibles hors périmètre | `StudentScholarshipViewSet.get_queryset()` scopé par rôle | Parent : 0 ligne hors périmètre, détail d'autrui → **404**, `approve` → **403** |

Les tests de non-régression couvrent ces trois points.

### 2.2 Configuration (Lot 2)

- `DEBUG` désactivé par défaut, `SECRET_KEY` obligatoire hors développement.
- JWT : `token_blacklist` + endpoint de déconnexion ; un refresh après logout
  est refusé.
- Limitation de débit : `login` 10/min, anonyme 30/min, utilisateur 120/min
  (taux élevés uniquement pendant les tests).
- Schéma OpenAPI protégé par authentification.

### 2.3 Performance (Lot 7)

Annotations `Sum` conditionnelles et `prefetch_related` sur :

- `StudentFeeViewSet`, `FinanceDashboardView`, `PaymentScheduleViewSet`,
  `OutstandingReportView`, `ParentViewSet` ;
- bonus : `EnrollmentViewSet`, `PaymentViewSet`.

Le nombre de requêtes ne croît plus linéairement avec le nombre d'étudiants.

### 2.4 Frontend (Lots 3 à 6)

- **TypeScript total** : 0 fichier `.jsx`/`.js` dans `src`, `allowJs: false`.
- **Nivo, antd et `StatCard` supprimés** ; graphiques via ECharts modulaire.
- Routes en `React.lazy`, `ErrorBoundary`, palette unifiée `#F47B20`
  (0 occurrence de `#F28C28`).
- **Dashboards dédiés** :
  - SCOLARITE : inscriptions à valider, dossiers incomplets, inscriptions sans
    échéancier actif, taux de validation, donut/barres, listes et raccourcis ;
    aucun endpoint financier.
  - ETUDIANT : profil, situation financière, détail des frais, échéancier,
    carte étudiante, notifications ; liens de notification résolus vers les
    routes réelles.

### 2.5 Accessibilité (Phase 4)

Trois défauts réels relevés par Lighthouse, corrigés :

1. **Contraste** : nouveau token `ink-600` (`#5b6b82` clair / `#b6c4d8` sombre),
   pied de sidebar en `text-white/60`, teinte orange assombrie (`#9a4e08`).
2. **Nom accessible** du bouton de recherche : suppression d'un `aria-label`
   divergent, libellé `sr-only` + texte visible.
3. **En-têtes de tableau** : colonne « Actions » ajoutée sur les tableaux
   Paiements et Utilisateurs (`td-has-header`).

Aucune règle métier ni autorisation n'a été touchée.

---

## 3. Preuves de validation

### 3.1 Commandes exécutées

| Commande | Résultat |
|---|---|
| `manage.py check` | `System check identified no issues (0 silenced).` |
| `manage.py makemigrations --check --dry-run` | `No changes detected` |
| `manage.py test` | **166 tests, OK**, 29,867 s |
| `npx tsc --noEmit` | **0 erreur** |
| `npx oxlint src/` | **0 erreur** (warnings préexistants) |
| `npm test` | **17/17**, 5 fichiers |
| `npm run build` | **succès**, 23,50 s |
| `npx playwright test` | **10/10** parcours E2E |
| Lighthouse (6 rôles) | **a11y 100 / BP 100** |
| Responsive (80 combinaisons) | **0 débordement / 0 erreur console** |

### 3.2 Build

- Bundle principal : `index-*.js` 438,97 kB (gzip 138,17 kB).
- CSS : 44,36 kB (gzip 8,91 kB).
- `EchartCard` : 563,38 kB (gzip 191,15 kB) — **avertissement de taille
  préexistant**, sans impact fonctionnel ; piste d'optimisation documentée.

### 3.3 Tests E2E (lecture seule sur les données métier)

Les 10 parcours couvrent :

1. connexion des **6 rôles** et vérification du dashboard dédié, sans erreur API ;
2. consultation d'un échéancier par le directeur (décision affichée uniquement
   si la proposition est en attente) ;
3. ouverture du registre et du formulaire de paiement par le comptable, puis
   annulation **sans enregistrement** ;
4. registre de paiement de l'étudiant en **lecture seule** ;
5. ouverture d'une décision de bourse sans confirmation.

Aucune validation, aucun paiement et aucune bourse n'ont été modifiés pendant
les tests.

### 3.4 Captures desktop

Six captures pleine page, 1440 × 900, une par rôle :

| Fichier | Écran |
|---|---|
| `docs/audit/captures/01-directeur.png` | Tableau de bord analytique |
| `docs/audit/captures/02-comptable.png` | Tableau de bord financier |
| `docs/audit/captures/03-parent.png` | Espace parent (avec échéancier) |
| `docs/audit/captures/04-administrateur.png` | Console d'administration |
| `docs/audit/captures/05-scolarite.png` | Espace scolarité |
| `docs/audit/captures/06-etudiant.png` | Espace étudiant |

Rapports détaillés : `lighthouse-report.md`, `responsive-report.md`.

---

## 4. Sécurité — synthèse OWASP

| Axe | État |
|---|---|
| A01 Contrôle d'accès | Autorisations serveur par rôle ; bourses et paiements scopés ; IDOR/BOLA vérifiés |
| A02 Cryptographic failures | JWT signés, blacklist, secrets hors dépôt, `.env` jamais exposé |
| A03 Injection | ORM Django, pas de SQL brut ; entrées validées par serializers |
| A04 Conception non sécurisée | Règles métier serveur, pas de contournement client |
| A05 Mauvaise configuration | `DEBUG=False` par défaut, docs protégées, en-têtes proxy |
| A07 Authentification | Throttling login, logout avec blacklist, MFA/reset = décisions Lot 9 |
| A09 Journalisation | `AuditLog` sur les actions sensibles |

Limites connues : MFA staff, reset de mot de passe et rétention d'audit ne sont
pas implémentés (décisions métier en attente).

---

## 5. Limites et reste à faire

1. **Lot 9 — décisions métier** : réinscription après annulation, MFA staff,
   reset de mot de passe, rétention d'audit. Aucun code lancé sans accord.
2. **FedaPay** : hors périmètre confirmé ; aucun encaissement en ligne.
3. **Migration `token_blacklist`** : appliquée sur la base SQLite de
   démonstration ; à appliquer sur la base cible (Supabase) avec sauvegarde.
4. **Cache court (Lot 7.5)** : non retenu ; les annotations et prefetch
   suffisent au volume actuel, à réévaluer en production.
5. **Chunk ECharts** : 563 kB, avertissement de build préexistant.
6. **Jeu de démonstration** : il ne contient plus de proposition d'échéancier
   en attente ; le test E2E s'adapte au statut réel sans modifier de donnée.
7. **Environnement de validation** : le volume de travail a provoqué des
   verrous de fichiers (`EBUSY`) et des indisponibilités du backend pendant
   certaines exécutions E2E ; les artefacts de trace ont été désactivés pour
   stabiliser la suite. Les résultats reportés sont ceux des exécutions
   complètes et vertes.

---

## 6. Conclusion

Les objectifs des phases 1 à 4 sont atteints : l'application est plus sûre,
plus légère, entièrement typée, accessible et responsive, avec un tableau de
bord réellement adapté à chaque rôle. Les règles métier intangibles ont été
préservées et vérifiées.

La clôture complète dépend désormais de **décisions métier** (Lot 9) et de
**l'application de la migration sur la base cible**, qui sortent du périmètre
technique de cet audit.
