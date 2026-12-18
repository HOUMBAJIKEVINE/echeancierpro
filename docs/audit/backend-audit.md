# ÉchéancierPro — Audit backend

- **Phase** : 2 (rapport), lecture seule
- **Date** : 15/12/2026
- **Périmètre** : `backend/` — modèles, serializers, vues, permissions, services, migrations, tests, configuration
- **Méthode** : lecture intégrale des fichiers applicatifs, comptage des tests, exécution de la suite complète,
  appels API sur copie de base.

---

## 1. Synthèse

| Dimension | État | Commentaire |
|---|---|---|
| Découpage applicatif | Bon | 11 apps métier + `config`, responsabilités claires |
| Modèles et contraintes | Bon | Contraintes base réelles, pas seulement du serializer |
| Transactions financières | Bon | Opérations atomiques, verrouillage documenté |
| Permissions | Bon dans l'ensemble | **Une exception majeure : bourses (SEC-03)** |
| Surface d'écriture des serializers | **Faible** | `Payment` et `StudentFee` trop permissifs (SEC-01/02) |
| Performances ORM | Moyen | Plusieurs N+1 identifiés |
| Tests | Bon volume, trous ciblés | 146 tests OK, `audit` = 0 test |
| Configuration | Moyen | `DEBUG` par défaut, blacklist JWT inopérante |
| Documentation API | Correcte mais exposée | drf-spectacular, collisions d'`operationId` |

**Conclusion** : backend solide sur sa structure et ses invariants métier, mais **trop permissif sur deux
endpoints financiers**. Les corrections sont locales et testables.

---

## 2. Inventaire par application

| App | Modèles | Vues | Tests | Rôle |
|---|---|---|---|---|
| `accounts` | `User` custom (email, rôle) | Login, Me, ChangePassword, UserViewSet | 12 | Identité et comptes |
| `students` | `Student`, `Parent`, `StudentParent` | StudentViewSet, ParentViewSet, Import | 12 | Dossiers et import |
| `academics` | `AcademicYear`, `Program`, `Level`, `ProgramLevel` | 4 ViewSets | 10 | Référentiel académique |
| `enrollments` | `Enrollment` | EnrollmentViewSet | 10 | Inscriptions |
| `finance` | `FeeCategory`, `FeeStructure`, `StudentFee`, `Scholarship`, `StudentScholarship` | 5 ViewSets + dashboard | 14 | Frais et bourses |
| `schedules` | `SchedulePolicy`, `PaymentSchedule`, `ScheduleInstallment` | 3 ViewSets + actions | 20 | Échéanciers |
| `payments` | `Payment`, `PaymentAllocation`, `PaymentCorrection` | PaymentViewSet + search + summary | 30 | Règlements constatés |
| `student_cards` | — | Génération + vérification publique | 10 | Carte numérique |
| `notifications` | `Notification` | ViewSet + unread_count + mark_read | 9 | Notifications internes |
| `audit` | `AuditLog` | ReadOnly ViewSet | **0** | Journal d'audit |
| `reports` | — | 5 vues d'agrégats | 12 | Rapports |

**Total : 146 tests, `Ran 146 tests in 15.951s — OK`** (commande `USE_SQLITE=True manage.py test`).

---

## 3. Modèles et intégrité

### 3.1 Contraintes réellement en base

| Contrainte | Modèle | Effet |
|---|---|---|
| `unique_student_academic_year` | `Enrollment` | Bloque toute 2e inscription, **même annulée** |
| `installment_number_1_to_6` | `ScheduleInstallment` | Borne 1–6 |
| `installment_amount_positive` | `ScheduleInstallment` | Montant > 0 |
| `unique_schedule_installment_number` | `ScheduleInstallment` | Pas de doublon de numéro |
| Contraintes de montants | `Payment`, `PaymentAllocation` | Montants positifs, unicité d'allocation |
| Catégorie de scolarité unique | `FeeCategory` | Un seul `is_tuition=True` |
| Bourse active unique | `StudentScholarship` | Une seule bourse active par inscription |

### 3.2 Règle « une inscription active par année »

La contrainte est **inconditionnelle** :

```python
# backend/enrollments/models.py:80-85
models.UniqueConstraint(
    fields=["student", "academic_year"],
    name="unique_student_academic_year",
)
```

**Risque fonctionnel confirmé par lecture** : après `CANCELLED`, aucune réinscription n'est possible pour
le même étudiant et la même année. La règle métier énoncée est « une inscription **active** par année ».
C'est une régression fonctionnelle, pas une faille.

**Options (à valider avant migration)**
1. Contrainte partielle : `condition=~Q(status="CANCELLED")`.
2. Suppression de la contrainte base + validation applicative dans `EnrollmentSerializer.clean()`.
3. Statut intermédiaire `REPLACED` plutôt que `CANCELLED` pour les réinscriptions.

L'option 1 est la plus fidèle, mais **change le schéma** : elle doit être explicitement approuvée.

### 3.3 Génération des références

- `finance.services._unique_fee_reference()` boucle sur `exists()` jusqu'à obtenir une référence libre.
  Correct, mais coûteux en cas de collision et non garanti sous concurrence (deux transactions peuvent
  générer la même valeur avant insertion).
- Même approche probable pour les paiements et échéanciers.
- **Recommandation** : s'appuyer sur une séquence ou un UUID court, ou conserver la boucle mais avec
  `transaction.atomic` et un index unique (déjà présent) pour échouer proprement.

---

## 4. Sérializers : surface d'écriture

| Serializer | Champs sensibles en écriture | Verdict |
|---|---|---|
| `PaymentSerializer` | `status`, `amount`, `enrollment`, `student_fee`, `schedule_installment` | **Trop permissif (SEC-01)** |
| `StudentFeeSerializer` | `status`, `initial_amount`, `discount_amount` | **`status` à verrouiller (SEC-02)** |
| `StudentScholarshipSerializer` | `status` en read-only ✔, décisions via actions | Correct |
| `EnrollmentSerializer` | `status` via action `validate` ? à vérifier | À confirmer |
| `SchedulePolicySerializer` | `configured_by` read-only ✔ | Correct |
| `StudentSerializer` | photo validée, matricule généré | Correct |
| `PaymentCreateSerializer` | serializer d'écriture dédié | Bon modèle à généraliser |

**Principe recommandé** : un serializer par cas d'usage (`Create`, `Read`, `Action`), plutôt qu'un
`ModelSerializer` unique servant à la lecture et à l'écriture.

---

## 5. Permissions et contrôle d'accès

### 5.1 Mécanismes
```python
# accounts/permissions.py
ADMIN_ROLES    = ('SUPERADMIN',)
STAFF_ROLES    = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'SCOLARITE')
FINANCE_ROLES  = ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE')
class HasRole(BasePermission): ...
def user_can_access_student(user, student): ...
```

- `HasRole` est correctement instanciable par DRF (`__call__` retourne `self`).
- Les querysets font le filtrage par rôle pour `students`, `payments`, `student-fees`, `schedules`.
- **Exception** : `StudentScholarshipViewSet` (SEC-03).

### 5.2 Matrice des rôles (lecture)

| Ressource | SUPERADMIN | DIRECTEUR | COMPTABLE | SCOLARITE | PARENT | ETUDIANT |
|---|---|---|---|---|---|---|
| Étudiants | tous | tous | tous | tous | ses enfants | lui |
| Inscriptions | toutes | toutes | toutes | toutes | ses enfants | les siennes |
| Frais | tous | tous | tous | — | enfants + finances | les siens |
| Paiements | tous | tous | tous | — | enfants + finances, validés | les siens, validés |
| Échéanciers | tous | tous | tous | — | ses enfants | les siens |
| Bourses | toutes | toutes | **toutes** | **toutes** | **toutes (BUG)** | **toutes (BUG)** |
| Utilisateurs | CRUD | 403 | 403 | 403 | 403 | 403 |
| Audit | lecture | lecture | 403 | 403 | 403 | 403 |
| Santé | lecture | 403 | 403 | 403 | 403 | 403 |

---

## 6. Services et transactions

### 6.1 Points forts
- `payments/services.py` documente explicitement l'atomicité et le verrouillage des lignes.
- `finance/services.py` centralise génération de frais, bourses, résumé financier.
- `notifications/services.py` déduplique les destinataires et ignore les comptes inactifs.
- `enrollment_financial_summary` sert de source unique pour les soldes.

### 6.2 Points faibles
- **`paid_for_fee` appelé en boucle** dans les vues d'agrégats : chaque appel exécute une requête
  d'agrégation. Sur une liste de N frais, N requêtes supplémentaires.
- **N+1 sur `PaymentScheduleSerializer.balance_remaining`** : un calcul par échéancier.
- **N+1 sur `InstallmentSerializer`** : environ 2 requêtes par tranche.
- **`ParentSerializer.get_children`** sans `prefetch_related`, alors que `ParentViewSet` liste des parents.
- Les notifications sont créées **de façon synchrone** dans la transaction métier : une notification
  lente allonge la transaction de paiement.

**Recommandations**
- Annoter les querysets (`Sum` conditionnel) au lieu d'appeler `paid_for_fee` par ligne.
- `prefetch_related('children__student')` sur les parents.
- Déplacer les notifications en tâche post-commit (`transaction.on_commit`) ou en file différée.

---

## 7. Erreurs, pagination, santé

### 7.1 Enveloppe d'erreur
`config/exceptions.py` normalise toutes les erreurs :
```json
{"error": {"code": "permission_denied", "detail": "...", "field": "..."}}
```
- Gère `PermissionDenied`, `IntegrityError`, `Http404`, `Throttled`, erreurs DRF.
- Ne fuit pas de trace Python.
- **Point d'attention** : `IntegrityError` est transformé en erreur générique ; le nom de contrainte
  n'est pas exposé, ce qui est bien pour la sécurité mais complique le diagnostic. Les logs doivent
  conserver le détail.

### 7.2 Pagination
`StandardPagination` : 20 par défaut, 100 maximum, `?page=` et `?page_size=`.
Cohérent avec le frontend qui consomme `{count, results}` via `listOf<T>()`.

### 7.3 Santé
`config/health.py` vérifie réellement :
- réponse API,
- `SELECT 1` mesuré,
- table notifications,
- génération QR,
- ISGG déclaré « non configuré ».

Aucun service n'est déclaré opérationnel sans vérification : conforme à la consigne.
Accès réservé aux admins (403 pour les autres rôles, vérifié).

---

## 8. Configuration et exploitation

| Élément | Constat | Recommandation |
|---|---|---|
| `DEBUG` | `True` par défaut | `False` par défaut, `True` explicite |
| `SECRET_KEY` | `None` si absente | Échec explicite au démarrage |
| JWT blacklist | App absente | Ajouter `token_blacklist` (SEC-04) |
| Throttling | login uniquement | Ajouter anon/user (SEC-07) |
| Logs | console uniquement | JSON + collecte externe |
| Fuseau | `Africa/Porto-Novo` | Correct |
| Base | Supabase + repli SQLite | Correct, `conn_max_age=0` pour pooler |
| Fichiers | `MEDIA_ROOT` local | Prévoir stockage objet en production |
| Tâches planifiées | `notify_due_dates` manuel | Cron quotidien à documenter |
| Migrations | Toutes présentes | Aucune en attente détectée |

### Commande de rappels
`backend/schedules/management/commands/notify_due_dates.py` :
- rappels à J-3 et retards,
- nécessite une planification quotidienne (cron / Planificateur Windows),
- **non planifiée dans le dépôt** : à documenter en exploitation.

---

## 9. Tests backend

### 9.1 Répartition
```
payments       30
schedules      20
finance        14
accounts       12
students       12
reports        12
academics      10
enrollments    10
student_cards  10
notifications   9
config          7
audit           0
```

### 9.2 Ce qui est bien couvert
- Règles d'échéancier (2–6 tranches, somme, dates).
- Validation/annulation de paiement et permissions.
- Génération de frais et bourses.
- Import étudiant et cartes.
- Permissions par rôle sur les endpoints sensibles.
- Seed/demo idempotent.

### 9.3 Trous confirmés
- **`audit` : 0 test** alors que le journal est une exigence de conformité.
- **Aucun test ne couvre SEC-01, SEC-02, SEC-03** : c'est précisément pourquoi elles ont survécu.
- Pas de test de non-régression sur `PATCH /payments/{id}/`.
- Pas de test de la contrainte d'unicité d'inscription après annulation.
- Pas de test de la documentation API (accès anonyme).
- Pas de test de charge ou de concurrence réelle (les verrous ne sont pas stressés).

---

## 10. Dette technique backend

| ID | Dette | Impact | Effort |
|---|---|---|---|
| B1 | `reports/views.py` (512 lignes) sans couche service | Duplication, N+1, testabilité | M |
| B2 | Génération de références par boucle `exists()` | Collisions sous concurrence | S |
| B3 | Notifications synchrones dans la transaction | Latence de paiement | M |
| B4 | Statuts métier modifiables par API | Intégrité (SEC-01/02) | S |
| B5 | Aucun throttling global | Abus | S |
| B6 | Pas de blacklist JWT | Sessions non révocables | S |
| B7 | Contrainte d'inscription trop stricte | Blocage métier | S |
| B8 | Collisions d'`operationId` | Client OpenAPI dégradé | XS |
| B9 | Pas de rétention d'audit | Conformité, volume | S |
| B10 | `audit` sans tests | Régression silencieuse | S |

---

## 11. Priorités backend

| Priorité | Action | Dépend de | Critère d'acceptation |
|---|---|---|---|
| P0 | Verrouiller `Payment` (SEC-01) | — | PATCH statut → 405 ; `validated_by` renseigné via action |
| P0 | Verrouiller `StudentFee.status` (SEC-02) | — | PATCH statut sans effet |
| P0 | Scoper les bourses (SEC-03) | — | 0 ligne hors périmètre, détail autrui 404 |
| P1 | Protéger schéma/docs (SEC-05) | — | Anonyme 401/403 |
| P1 | Blacklist JWT (SEC-04) | Migration `token_blacklist` | Refresh après logout → 401 |
| P1 | Throttling global (SEC-07) | — | 429 en rafale |
| P2 | Corriger les N+1 | — | Nombre de requêtes constant par page |
| P2 | Tests `audit` + tests SEC-01/02/03 | P0 | Suite ≥ 150 tests, OK |
| P3 | Contrainte d'inscription conditionnelle | Accord métier | Réinscription après annulation possible |

---

## 12. Limites

- Aucune mesure de couverture (pas de `coverage` installé).
- Aucun profil de requêtes en production.
- Aucun test de concurrence multi-processus.
- Les constats de sécurité sont prouvés sur SQLite ; PostgreSQL peut différer sur les contraintes
  partielles, d'où la nécessité de tester la migration sur une base de test avant production.
