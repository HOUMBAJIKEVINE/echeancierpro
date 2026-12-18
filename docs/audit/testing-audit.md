# ÉchéancierPro — Audit des tests et de la validation

- **Phase** : 2 (rapport), lecture seule
- **Date** : 15/12/2026
- **Périmètre** : suite backend, absence de suite frontend, parcours E2E manuels, commandes de validation
- **Méthode** : comptage des tests par application, exécution complète, revue des cas couverts, confrontation
  aux failles confirmées.

---

## 1. Synthèse

| Niveau | État | Chiffre |
|---|---|---|
| Tests backend | **Bon volume, exécution verte** | 146 tests, OK en 15,951 s |
| Tests frontend | **Absents** | 0 |
| Tests E2E automatisés | **Absents** | 0 |
| Couverture mesurée | **Non mesurée** | `coverage` non installé |
| Tests de sécurité | **Insuffisants** | 3 failles non couvertes |
| Tests de charge | **Absents** | 0 |

**Constat central** : la suite backend est sérieuse (146 tests, permissions, règles métier), mais elle
**ne teste pas les surfaces d'écriture** qui ont produit les failles SEC-01, SEC-02 et SEC-03.
Autrement dit, les tests valident le comportement prévu, pas les comportements interdits.

---

## 2. Exécution réelle

### Commande de référence
```powershell
cd C:\HOKE\backend
$env:USE_SQLITE='True'
.\venv\Scripts\python.exe manage.py test
```

### Résultat
```
Found 146 test(s).
System check identified no issues (0 silenced).
Ran 146 tests in 15.951s
OK
Destroying test database for alias 'default'...
```

Remarque : `manage.py test` force déjà SQLite via `IS_TESTING` (`config/settings.py:111`), mais la variable
`USE_SQLITE=True` rend le comportement explicite et reproductible.

### Piège PowerShell
Un pipeline masque le code de sortie :
```powershell
manage.py test 2>&1 | Select-Object -Last 25   # $LASTEXITCODE reflète Select-Object
```
**Méthode fiable** :
```powershell
manage.py test 2>&1 | Out-File "$env:TEMP\backend-tests.txt" -Encoding utf8
"EXIT=$LASTEXITCODE"
Get-Content "$env:TEMP\backend-tests.txt" | Select-String '^(FAIL|ERROR):|^Ran |^OK|^FAILED'
```

---

## 3. Répartition des 146 tests

| Application | Tests | Couverture fonctionnelle |
|---|---:|---|
| `payments` | 30 | Création, validation, annulation, permissions, soldes |
| `schedules` | 20 | 2–6 tranches, somme = solde, politique, approbation |
| `finance` | 14 | Frais, bourses, statuts, dashboard |
| `accounts` | 12 | Login JWT, rôles, stats, throttling, changement MDP |
| `students` | 12 | CRUD, périmètre parent, import |
| `reports` | 12 | Agrégats overview/collections/breakdown/outstanding |
| `academics` | 10 | Années, programmes, niveaux, permissions |
| `enrollments` | 10 | Inscription, validation, unicité |
| `student_cards` | 10 | Génération, signature, vérification |
| `notifications` | 9 | Création, lecture, compteur |
| `config` | 7 | Seed démo, idempotence, suppression |
| `audit` | **0** | **Aucun test** |

### Tests de permissions existants (extraits)
- `test_user_management_forbidden_to_non_admin`
- `test_stats_forbidden_to_directeur`
- `test_comptable_cannot_create_year`
- `test_parent_cannot_create_program_level`
- `test_student_sees_only_active_years`
- `test_login_is_rate_limited_after_three_attempts` (taux forcé par mock)
- Tests `can_view_finances` ajoutés côté paiements et résumé parent (+2)

Ces tests prouvent que le modèle de permissions est globalement correct. Ils ne prouvent pas que les
**champs** sont protégés.

---

## 4. Trous critiques (reliés aux failles)

### T1 — Aucun test d'écriture directe sur `Payment`
Il existe 30 tests de paiement, mais aucun ne vérifie :
```
PATCH /api/v1/payments/{id}/ {"status":"VALIDATED"} → doit échouer
PATCH /api/v1/payments/{id}/ {"amount": 1}          → doit échouer
PATCH /api/v1/payments/{id}/ {"enrollment": <autre>} → doit échouer
```
**Conséquence** : SEC-01 est passée inaperçue alors que le endpoint est le plus testé du projet.

### T2 — Aucun test d'écriture directe sur `StudentFee.status`
```
PATCH /api/v1/student-fees/{id}/ {"status":"PAID"} → doit être ignoré/refusé
```
**Conséquence** : SEC-02.

### T3 — Aucun test de périmètre sur `StudentScholarship`
```
PARENT GET /student-scholarships/            → uniquement ses enfants
PARENT GET /student-scholarships/{id_autrui} → 404
PARENT GET ?enrollment=<autre>               → count=0
ETUDIANT GET /student-scholarships/          → uniquement la sienne
```
**Conséquence** : SEC-03. Les tests de bourses couvrent les décisions (`approve`, `reject`, `revoke`)
et les taux, pas la **lecture**.

### T4 — Journal d'audit non testé
- Aucun test ne vérifie qu'une validation de paiement crée un `AuditLog`.
- Aucun test ne vérifie les champs `actor`, `actor_email`, `action`, `entity_id`.
- **Conséquence** : une opération peut contourner l'audit sans qu'un test échoue.

### T5 — Documentation API non testée
```
Anonyme GET /api/schema/ → doit être 401/403
```
**Conséquence** : SEC-05.

### T6 — Révocation JWT non testée
```
POST /auth/logout/ puis POST /auth/refresh/ avec l'ancien refresh → 401
```
**Conséquence** : SEC-04 (blacklist inopérante).

### T7 — Contrainte d'inscription non testée après annulation
```
Enrollment CANCELLED puis nouvelle inscription même étudiant/année → doit réussir
```
**Conséquence** : blocage métier non détecté.

---

## 5. Tests E2E manuels réalisés (preuves)

Les parcours suivants ont été exécutés à la main, avec inspection réseau et console :

| Parcours | Résultat |
|---|---|
| Connexion Directeur + dashboard | OK |
| Connexion Comptable + dashboard | **25 requêtes, toutes 200** |
| Connexion Administrateur + dashboard | **8 requêtes, toutes 200** |
| Connexion Parent + dashboard | OK |
| Parent → proposition d'échéancier 3 tranches | **POST 201**, `ECH-2026-F23E0171B074` |
| Parent → 27 GET | **27 × 200**, **0 erreur console** |
| Parent → garde `/utilisateurs` | « Accès non autorisé » |
| Parent → endpoints staff | **403** (users, stats, health, audit, installments) |
| Parent → `/students/` | 200, **4 enfants sur 12** |

Ces parcours sont solides mais **non reproductibles automatiquement** : ils ne protègent pas contre
une régression future.

---

## 6. Tests frontend

### Constat
Aucun runner dans `package.json` :
- pas de `vitest`, `jest`, `@testing-library/react`, `jsdom` ;
- pas de Playwright/Cypress ;
- scripts disponibles : `dev`, `build`, `lint`, `preview` uniquement.

### Conséquence
- Le typage est la seule barrière statique, et il est actuellement rouge.
- Les comportements critiques (refresh token, garde de route, dialogue d'échéancier, DataTable)
  ne sont vérifiés qu'à la main.

### Socle minimal recommandé
```
vitest + @testing-library/react + @testing-library/user-event + jsdom
playwright (E2E)
```
Priorités :
1. `client.ts` : injection du Bearer, refresh unique, déconnexion sur échec, normalisation d'erreur.
2. `ProtectedRoute` : rôle autorisé / interdit / non authentifié.
3. `KpiCard` : rendu, progression, `aria`.
4. `DataTable` : tri, pagination, états vide/erreur.
5. `ProposeScheduleDialog` : 2–6 tranches, somme exacte, messages d'erreur.
6. E2E : login par rôle, création d'échéancier, validation de paiement, consultation des bourses.

---

## 7. Ce que la suite ne teste pas

| Domaine | Statut |
|---|---|
| Couverture de code | Non mesurée |
| Concurrence (deux validations simultanées) | Non testée |
| Charge (100, 1 000, 10 000 étudiants) | Non testée |
| Migrations sur PostgreSQL réel | Non testées (SQLite seulement) |
| Restauration de sauvegarde | Non testée |
| Sécurité réseau (TLS, headers, CORS réel) | Non testée |
| Accessibilité automatisée | Lighthouse manuel uniquement |
| Régression visuelle | Aucune capture de référence automatisée |
| Compatibilité navigateurs | Non testée |

---

## 8. Plan de tests recommandé

### Étape 1 — Tests de non-régression sécurité (obligatoires avant clôture)
| Test | Fichier cible | Attendu |
|---|---|---|
| PATCH statut paiement | `payments/tests.py` | 405 / inchangé |
| PATCH montant paiement | `payments/tests.py` | 400 / inchangé |
| Validation légitime | `payments/tests.py` | 200 + `validated_by` + `AuditLog` |
| PATCH statut frais | `finance/tests.py` | inchangé |
| Portée bourses parent | `finance/tests.py` | 0 hors périmètre |
| Détail bourse autrui | `finance/tests.py` | 404 |
| Schéma anonyme | `config/tests.py` | 401/403 |
| Refresh après logout | `accounts/tests.py` | 401 |

### Étape 2 — Tests métier manquants
- Audit : création, contenu, non-blocage.
- Réinscription après annulation.
- `can_view_finances=False` : aucun paiement ni résumé financier visible.
- Carte : signature invalide, carte expirée, étudiant d'autrui.
- Import : fichier trop volumineux, extension interdite, lignes partielles.

### Étape 3 — Frontend
- Socle Vitest + 4 tests de composants.
- 4 scénarios Playwright.

### Étape 4 — Charge et production
- Jeu de données réaliste (≥ 1 000 étudiants).
- Mesure du nombre de requêtes SQL par endpoint (`django-debug-toolbar` ou `assertNumQueries`).
- Test de migration sur une base PostgreSQL de préproduction.

---

## 9. Commandes de validation finales (Phase 4)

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

Critères d'acceptation :
- `check` : 0 problème ;
- `makemigrations --check` : aucune migration manquante ;
- tests : **≥ 146**, 0 échec ;
- `tsc` : **0 erreur** ;
- `oxlint` : **0 erreur** (les warnings doivent être justifiés ou corrigés) ;
- `build` : succès, taille mesurée et comparée.

Ne jamais déclarer « terminé » sans ces six sorties vertes **et** les 4 captures desktop.
