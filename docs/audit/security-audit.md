# ÉchéancierPro — Audit de sécurité

- **Phase** : 2 (rapport), aucune correction appliquée
- **Date** : 15/12/2026
- **Référentiels** : OWASP Top 10 (2021), OWASP ASVS 4.0 (niveau 2 visé), bonnes pratiques API REST
- **Méthode** : revue du code source, lecture des permissions, puis **vérification empirique** par appels API
  authentifiés sur une **copie SQLite** de la base (`%TEMP%\audit-db*.sqlite3`). La base du projet n'a pas été modifiée.
- **Périmètre** : authentification, autorisations, IDOR/BOLA, intégrité financière, uploads, en-têtes/CORS,
  secrets, journalisation, documentation exposée.

---

## 1. Synthèse

| Sévérité | Nombre | IDs |
|---|---|---|
| Critique | 1 | SEC-01 |
| Élevée | 3 | SEC-02, SEC-03, SEC-04 |
| Moyenne | 5 | SEC-05 à SEC-09 |
| Faible | 3 | SEC-10 à SEC-12 |

**Trois vulnérabilités permettent à un utilisateur authentifié de porter atteinte à l'intégrité financière
ou à la confidentialité inter-familles.** Elles sont reproductibles et ont été prouvées, pas seulement suspectées.

Points solides confirmés :
- Autorisation revérifiée côté serveur à chaque requête (pas de confiance au rôle du JWT côté client).
- Parents filtrés par `parent_links` **et** `can_view_finances=True` sur les paiements (`payments/views.py:98-106`).
- `/api/v1/health/` et `/api/v1/students/` anonymes → **401**.
- Actions `validate` / `cancel` d'un paiement refusées au parent → **403**.
- Approbation d'une bourse par un parent → **403**.
- Photos limitées à 5 Mo, JPEG/PNG, vérifiées par Pillow (`students/models.py:18-36`).
- Import limité à 5 Mo (`IMPORT_UPLOAD_MAX_BYTES`), extensions `.csv`/`.xlsx` contrôlées.
- Enveloppe d'erreur qui n'expose pas de trace Python.
- Argon2id en production.

---

## 2. Constats détaillés

### SEC-01 — Contournement de la validation comptable d'un paiement (CRITIQUE)

**Catégorie** : contrôle d'accès fonctionnel / intégrité des données — OWASP A01, A04 ; ASVS V4, V11.

**Description**
`PaymentViewSet` expose `PUT` et `PATCH` :

```python
# backend/payments/views.py:61
http_method_names = ['get', 'post', 'patch', 'put', 'head']
```

et `PaymentSerializer` place en écriture des champs qui devraient être pilotés exclusivement par les
actions métier `validate`, `cancel` et `correct` :

```python
# backend/payments/serializers.py:144-190
fields = [..., 'enrollment', 'student_fee', 'amount', 'status', ...]
read_only_fields = ['id', 'reference', 'source', 'created_by', 'validated_by', 'validated_at', ...]
```

`status`, `amount`, `enrollment` et `student_fee` ne sont **pas** read-only.

**Preuve (exécutée sur copie de base)**
```
POST  /api/v1/payments/                    → 201   (création par le COMPTABLE, statut REGISTERED)
PATCH /api/v1/payments/{id}/ {"status":"VALIDATED"} → 200
statut en base            : VALIDATED
validated_by              : None
validated_at              : None
montant compté dans le solde payé : 1000
```

**Impact**
- Un paiement passe `VALIDATED` **sans passer par le service `validate_payment`**.
- Aucun `validated_by` / `validated_at` : la piste d'audit est fausse.
- Aucune notification de validation n'est envoyée au parent.
- Le montant entre immédiatement dans les soldes, les rapports et les tableaux de bord.
- Le même canal permet de modifier `amount`, `enrollment` ou `student_fee` **après création**,
  donc de réaffecter un règlement à un autre étudiant ou à un autre frais.
- Le principe de séparation des rôles (COMPTABLE saisit, DIRECTEUR/COMPTABLE valide selon les cas) est annulé.

**Correction recommandée (plus petite efficace)**
1. Passer `PaymentViewSet` en `ModelViewSet` en lecture + création uniquement :
   `http_method_names = ['get', 'post', 'head']`, ou supprimer `update`/`partial_update`.
2. Dans `PaymentSerializer`, rendre `read_only` : `status`, `amount`, `enrollment`, `student_fee`,
   `schedule_installment`, `payment_date`, `method`.
3. Créer un serializer d'écriture dédié (déjà partiellement présent : `PaymentCreateSerializer`) et
   n'accepter les modifications que via `correct` (avec motif et journal d'audit).
4. Ajouter des tests de non-régression :
   - `PATCH /payments/{id}/ {"status":"VALIDATED"}` → **405** (ou 200 sans effet)
   - `PATCH /payments/{id}/ {"amount": 1}` → **400/405**
   - `POST /payments/{id}/validate/` → 200 **et** `validated_by` renseigné.

**Fichiers** : `backend/payments/views.py`, `backend/payments/serializers.py`, `backend/payments/services.py`,
`backend/payments/tests.py`.

---

### SEC-02 — Un frais peut être marqué « PAYÉ » sans paiement (ÉLEVÉE)

**Catégorie** : intégrité des données financières — OWASP A04, A01.

**Description**
`StudentFeeSerializer` expose `status` en écriture :

```python
# backend/finance/serializers.py:140-151
'status',
...
read_only_fields = ['id', 'reference', 'fee_structure', 'created_at', 'updated_at']
```

`StudentFeeViewSet` autorise `PATCH/PUT` aux rôles `SUPERADMIN`, `DIRECTEUR`, `COMPTABLE`
(`finance/views.py:106-113`).

**Preuve**
```
PATCH /api/v1/student-fees/{id}/ {"status":"PAID"} → 200
db_status = PAID
```

Aucun paiement n'existe pour ce frais. Le statut affiché contredit `paid_amount = 0`.

**Impact**
- Un frais apparaît soldé alors que le solde réel est intact.
- Incohérence entre `status`, `paid_amount` et `remaining_amount` (ces deux derniers sont calculés,
  le premier est librement modifiable).
- Les rapports « recouvrement » et les relances peuvent être faussés.
- Un comptable peut masquer un impayé.

**Correction recommandée**
- Rendre `status` **read-only** et le dériver systématiquement des allocations validées
  (`payments.services.paid_for_fee` / statut d'échéance).
- Si un statut manuel est réellement nécessaire (ex. exonération), passer par une action dédiée
  `mark_exempt` réservée au DIRECTEUR, avec motif obligatoire et journal d'audit.
- Test : `PATCH /student-fees/{id}/ {"status":"PAID"}` → champ ignoré ou **400**, `status` inchangé.

**Fichiers** : `backend/finance/serializers.py`, `backend/finance/views.py`, `backend/finance/services.py`.

---

### SEC-03 — IDOR sur les bourses : un parent lit les bourses d'autres familles (ÉLEVÉE)

**Catégorie** : Broken Object Level Authorization (BOLA/IDOR) — OWASP A01 ; ASVS V4.1/V4.2.

**Description**
Le queryset est renvoyé sans filtrage :

```python
# backend/finance/views.py:215-219
def get_queryset(self):
    return StudentScholarship.objects.select_related(
        'scholarship',
        'enrollment__student',
    )
```

et la lecture est ouverte à tout utilisateur authentifié :

```python
# backend/finance/views.py:206-213
if self.action == 'create':
    return [HasRole(*SCHOLARSHIP_ROLES)]
if self.action in ('approve', 'reject', 'revoke'):
    return [HasRole(*DECISION_ROLES)]
...
return [IsAuthenticated()]
```

**Preuve**
```
Parent KOUDJO — enfants : DEMO-0001, DEMO-0002, DEMO-0005, DEMO-0012
GET /api/v1/student-scholarships/                    → 200
  bourse visible : DEMO-0011  (PAS un enfant)
  bourse visible : DEMO-0010  (PAS un enfant)
création d'une bourse pour DEMO-0003 (autre famille)
GET /api/v1/student-scholarships/                    → 200, 3 lignes
  hors périmètre : DEMO-0003, DEMO-0011, DEMO-0010
GET /api/v1/student-scholarships/?enrollment=<autre> → 200, count=1
GET /api/v1/student-scholarships/{id_autrui}/        → 200
POST /api/v1/student-scholarships/{id}/approve/      → 403  (heureusement)
```

**Impact**
- Fuite du nom, du matricule, du montant et du statut de bourse d'étudiants d'autres familles.
- Le filtre `?enrollment=` permet de **sonder** l'existence d'inscriptions d'autrui.
- La faille est en lecture seule (pas d'écriture), mais constitue une violation de confidentialité
  et une atteinte au périmètre parental imposé.

**Correction recommandée**
Aligner `get_queryset()` sur le modèle déjà utilisé par `StudentFeeViewSet` / `PaymentViewSet` :

```python
def get_queryset(self):
    if getattr(self, 'swagger_fake_view', False):
        return StudentScholarship.objects.none()
    user = self.request.user
    qs = StudentScholarship.objects.select_related(
        'scholarship', 'enrollment__student',
    )
    if user.role in ('SUPERADMIN', 'DIRECTEUR', 'COMPTABLE', 'SCOLARITE'):
        return qs
    if user.role == 'ETUDIANT':
        return qs.filter(enrollment__student__user=user)
    if user.role == 'PARENT':
        return qs.filter(
            enrollment__student__parent_links__parent__user=user,
        ).distinct()
    return qs.none()
```

Tests à ajouter : parent → seulement ses enfants ; parent → détail d'autrui **404** ; parent → filtre
`?enrollment=` d'autrui → `count=0` ; étudiant → seulement la sienne.

**Fichiers** : `backend/finance/views.py`, `backend/finance/tests.py`.

---

### SEC-04 — Absence de révocation réelle des refresh tokens (ÉLEVÉE)

**Catégorie** : gestion de session / authentification — OWASP A07 ; ASVS V3.

**Description**
```python
# backend/config/settings.py:208-214
SIMPLE_JWT = {
    ...
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
}
```

Or `rest_framework_simplejwt.token_blacklist` **n'est pas** dans `INSTALLED_APPS`
(`config/settings.py:47-74`), et aucune migration de blacklist n'existe.

**Impact**
- `BLACKLIST_AFTER_ROTATION` est sans effet : un refresh token déjà utilisé reste valide jusqu'à expiration.
- Après rotation, un jeton volé peut continuer à produire de nouveaux accès.
- La déconnexion côté client (`clearTokens`) n'invalide rien côté serveur : elle supprime seulement le jeton local.
- Un refresh volé reste exploitable jusqu'à **1 jour** ; un access volé jusqu'à **60 minutes**.

**Correction recommandée**
- Ajouter `rest_framework_simplejwt.token_blacklist` à `INSTALLED_APPS` et appliquer ses migrations.
- Exposer un endpoint `POST /api/v1/auth/logout/` qui appelle `RefreshToken(...).blacklist()`.
- Optionnel : réduire `REFRESH_TOKEN_LIFETIME` et activer `CHECK_REVOKE_TOKEN`.
- Test : après logout, `POST /auth/refresh/` avec l'ancien refresh → **401**.

**Fichiers** : `backend/config/settings.py`, `backend/config/urls.py`, `backend/accounts/views.py`.

---

### SEC-05 — Documentation OpenAPI accessible sans authentification (MOYENNE)

**Catégorie** : exposition d'information — OWASP A05 ; ASVS V14.

**Preuve**
```
GET /api/schema/  (anonyme) → 200
GET /api/docs/    (anonyme) → 200
```

**Impact**
- Cartographie complète des endpoints, paramètres, modèles et rôles offerte à un attaquant.
- Facilite la découverte de SEC-01/02/03 (endpoints `student-scholarships`, `payments`).
- Ce n'est pas une faille d'accès aux données, mais une aide directe à l'attaque.

**Correction recommandée**
- Réserver le schéma et Swagger aux rôles `SUPERADMIN`/`DIRECTEUR`, ou les désactiver en production
  (`SPECTACULAR_SETTINGS['SERVE_PERMISSIONS']` / URLs conditionnées par `DEBUG`).
- Test : anonyme → 401/403 ; staff → 200.

**Fichiers** : `backend/config/urls.py`, `backend/config/settings.py`.

---

### SEC-06 — JWT stockés dans `localStorage` (MOYENNE)

**Catégorie** : gestion des secrets côté client — OWASP A07 ; ASVS V3.2.

**Description**
`frontend/src/api/client.ts:49-63` lit et écrit `echeancierpro.access` / `echeancierpro.refresh` dans
`localStorage`.

**Impact**
- Tout XSS exécuté dans l'application peut exfiltrer les deux jetons.
- Le refresh token (1 jour) permet de maintenir l'accès même après fermeture de l'onglet.
- Aucun `HttpOnly` possible avec `localStorage`.

**Atténuation actuelle**
- Pas de `dangerouslySetInnerHTML` détecté dans `src/` (recherche : 0 occurrence).
- React échappe par défaut le contenu interpolé.
- Les jetons sont courts (60 min / 1 jour) et il n'y a pas de cookie de session utilisé par l'API.

**Recommandation**
- Cible : access token en mémoire + refresh token en cookie `HttpOnly; Secure; SameSite=Strict`,
  avec endpoint de refresh et protection CSRF adaptée.
- À défaut, conserver `localStorage` mais ajouter une CSP stricte et une politique de rotation courte.
- Ne pas migrer pendant la phase de corrections sans tests E2E complets (risque de régression de session).

---

### SEC-07 — Throttling limité au login (MOYENNE)

**Catégorie** : abus d'API / force brute — OWASP A04, A07 ; ASVS V2.2, V13.

**Description**
```python
# backend/config/settings.py:189-191
'DEFAULT_THROTTLE_RATES': {
    'login': '10000/min' if IS_TESTING else '10/min',
}
```

Aucun `DEFAULT_THROTTLE_CLASSES`, aucun throttle `anon` ou `user`.
Le login est protégé (10/min/IP, testé), mais :
- les endpoints de recherche (`/payments/search/`, `/students/`) sont illimités ;
- l'énumération d'identifiants et le scraping de listes sont possibles ;
- les exports et rapports coûteux peuvent être martelés.

**Recommandation**
- Ajouter `AnonRateThrottle` (ex. 30/min) et `UserRateThrottle` (ex. 120/min) globalement.
- Scopes dédiés pour `login` (déjà), `export`, `search`, `import`.
- Test : 11e requête login → 429 (existe déjà) ; rafale authentifiée → 429.

---

### SEC-08 — Configuration de production non sécurisée par défaut (MOYENNE)

**Catégorie** : mauvaise configuration — OWASP A05 ; ASVS V14.1/V14.2.

**Constats**
```python
# backend/config/settings.py:26-27
SECRET_KEY = os.getenv('SECRET_KEY')
DEBUG = os.getenv('DEBUG', 'True') == 'True'
```

- `DEBUG=True` si la variable est absente → pages d'erreur détaillées, réglages de sécurité désactivés.
- `SECRET_KEY=None` → l'application ne démarre pas, mais avec une erreur peu explicite.
- Les réglages `SECURE_SSL_REDIRECT`, `HSTS`, `SESSION_COOKIE_SECURE`, `X_FRAME_OPTIONS=DENY`
  ne s'appliquent **que** si `DEBUG=False` (`settings.py:261-270`).
- Pas de `SECURE_PROXY_SSL_HEADER` ni de `CSRF_TRUSTED_ORIGINS` paramétrés pour un reverse proxy.
- `CORS_ALLOW_CREDENTIALS = True` avec origines explicites : acceptable, mais à restreindre au domaine réel.
- Le `.env.example` contient un `SECRET_KEY` de démonstration explicite (`changez-moi-...`) : risque de copie telle quelle.

**Recommandation**
- Refuser le démarrage si `SECRET_KEY` est absente en production.
- Inverser la valeur par défaut : `DEBUG=False` sauf `DEBUG=True` explicite.
- Ajouter `SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')` derrière un proxy.
- Documenter `CORS_ALLOWED_ORIGINS` et `CSRF_TRUSTED_ORIGINS` de production.
- Ajouter un test de configuration qui échoue si `DEBUG` est vrai hors tests.

---

### SEC-09 — Absence de MFA et de réinitialisation de mot de passe (MOYENNE)

**Catégorie** : authentification — OWASP A07 ; ASVS V2.

**Constat**
- Aucun second facteur (TOTP/WebAuthn) pour `SUPERADMIN`, `DIRECTEUR`, `COMPTABLE`.
- Aucun flux « mot de passe oublié » : un utilisateur bloqué doit passer par un administrateur.
- Changement de mot de passe existant (`ChangePasswordView`) avec validation Django : correct.

**Impact**
- Un mot de passe compromis suffit à valider des paiements ou à approuver des bourses.
- Les comptes à privilèges sont les plus exposés.

**Recommandation**
- Priorité haute selon les décisions Phase 1 : MFA TOTP pour les rôles staff, reset par e-mail à jeton
  à usage unique et expiration courte.
- À planifier hors du lot de corrections immédiates (nécessite dépendances et parcours UI).

---

### SEC-10 — Journal d'audit contournable et IP falsifiable (FAIBLE)

**Catégorie** : journalisation — OWASP A09 ; ASVS V7.

**Constats**
```python
# backend/audit/services.py:8-13
forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
if forwarded:
    return forwarded.split(',')[0].strip()
```
- L'en-tête `X-Forwarded-For` est cru sans liste de proxys de confiance : un client peut forger son IP.
- `log_action` est volontairement non bloquant : une erreur d'audit n'empêche pas l'opération.
- SEC-01 prouve qu'une opération financière peut modifier le statut **sans aucune entrée d'audit métier**.

**Recommandation**
- Lire `X-Forwarded-For` uniquement si `REMOTE_ADDR` appartient à un proxy connu.
- Journaliser en base **et** en sortie structurée (JSON) pour conservation externe.
- Ajouter une alerte sur les validations sans `validated_by` (détection de SEC-01).

---

### SEC-11 — Absence de politique de conservation/rotation des journaux (FAIBLE)

**Constat**
Le modèle `AuditLog` n'a ni purge, ni archivage, ni partitionnement (`audit/models.py`).
La table croît indéfiniment ; aucune procédure de rétention n'est documentée.

**Recommandation**
- Définir une durée de conservation (ex. 12 mois en ligne, archive froide au-delà).
- Commande de purge planifiée, avec journalisation de la purge elle-même.

---

### SEC-12 — Erreurs de validation et énumération de ressources (FAIBLE)

**Constat**
- Les erreurs détaillées par champ sont utiles, mais certaines réponses distinguent « inexistant » (404)
  de « interdit » (403), ce qui permet de sonder l'existence d'objets.
- SEC-03 en est l'illustration la plus grave (liste complète).
- `operationId` dupliqué signalé par drf-spectacular :
  `v1_schedules_installments_retrieve` en collision entre `/schedules/{id}/installments/` et
  `/schedules/installments/`.

**Recommandation**
- Pour les ressources d'autrui, renvoyer **404** plutôt que **403** lorsque l'existence est sensible.
- Corriger les collisions d'`operationId` (renommage des actions ou `extend_schema`).

---

## 3. Matrice de permissions vérifiée

| Endpoint | PARENT | Preuve |
|---|---|---|
| `GET /payments/` | 200, **uniquement ses enfants + `can_view_finances`**, validés | code + test |
| `GET /payments/summary/` | 200, scoped | test |
| `GET /students/` | 200, **4 enfants sur 12** | test |
| `GET /parents/` | 200, périmètre | test |
| `GET /schedules/` | 200, périmètre | test |
| `GET /student-scholarships/` | **200, toutes les familles** | **SEC-03** |
| `GET /accounts/users/` | 403 | test |
| `GET /accounts/users/stats/` | 403 | test |
| `GET /health/` | 403 | test |
| `GET /audit-logs/` | 403 | test |
| `GET /schedules/installments/` | 403 | test |
| `POST /schedules/` | 201 (proposition) | test E2E |
| `POST /payments/{id}/validate/` | 403 | test |
| `POST /student-scholarships/{id}/approve/` | 403 | test |
| `PATCH /payments/{id}/` | **200 → SEC-01** (via COMPTABLE) | **preuve** |
| `PATCH /student-fees/{id}/` | **200 → SEC-02** (via COMPTABLE) | **preuve** |

---

## 4. Correspondance OWASP Top 10 (2021)

| Risque | Statut | Constats |
|---|---|---|
| A01 Broken Access Control | **Présent** | SEC-01, SEC-02, SEC-03 |
| A02 Cryptographic Failures | Partiel | JWT en localStorage (SEC-06) ; Argon2 OK ; HTTPS conditionnel (SEC-08) |
| A03 Injection | Non observé | ORM Django, pas de SQL brut ; React échappe |
| A04 Insecure Design | **Présent** | Statuts financiers modifiables, pas de séparation stricte saisie/validation |
| A05 Security Misconfiguration | **Présent** | SEC-05, SEC-08 |
| A06 Vulnerable Components | Non vérifié | Aucun `pip audit` / `npm audit` exécuté à ce stade |
| A07 Auth Failures | Partiel | Throttling login OK ; pas de MFA (SEC-09), pas de blacklist (SEC-04) |
| A08 Data Integrity Failures | **Présent** | Validation et statuts contournables (SEC-01/02) |
| A09 Logging Failures | Partiel | Audit présent mais contournable (SEC-10), pas de rétention (SEC-11) |
| A10 SSRF | Non applicable | Aucun appel serveur vers une URL fournie par l'utilisateur |

---

## 5. Plan de correction sécurité (ordre imposé)

| Ordre | Action | Fichiers | Test de non-régression |
|---|---|---|---|
| 1 | Verrouiller l'écriture `Payment` | `payments/views.py`, `payments/serializers.py` | PATCH status → 405 ; validate → `validated_by` non nul |
| 2 | Rendre `StudentFee.status` read-only | `finance/serializers.py` | PATCH status → inchangé |
| 3 | Scoper `StudentScholarshipViewSet` | `finance/views.py` | parent → 0 ligne d'autrui ; détail autrui → 404 |
| 4 | Protéger schéma/docs | `config/urls.py` | anonyme → 401/403 |
| 5 | Activer `token_blacklist` + logout | `config/settings.py`, `accounts/views.py` | refresh après logout → 401 |
| 6 | Throttling global | `config/settings.py` | rafale → 429 |
| 7 | Durcir `DEBUG`/`SECRET_KEY` | `config/settings.py` | démarrage sans clé → erreur explicite |

**Aucune de ces corrections ne modifie une règle métier** : elles réduisent la surface d'écriture et
alignent les contrôles d'accès sur le modèle déjà appliqué aux paiements et aux frais.

---

## 6. Ce qui n'a pas été testé

- Tests d'intrusion réseau (TLS, headers HTTP réels, rate-limit en frontal) : non exécutés.
- `pip audit` / `npm audit` : non exécutés.
- Analyse SAST automatisée (Bandit/Semgrep) : non exécutée.
- Fuite via logs applicatifs : non testée (le `.env` n'a jamais été affiché).
- Comportement sous charge et attaques par déni de service : non testé.
