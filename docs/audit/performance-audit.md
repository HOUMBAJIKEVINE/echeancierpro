# ÉchéancierPro — Audit de performance

- **Phase** : 2 (rapport), lecture seule
- **Date** : 15/12/2026
- **Périmètre** : bundle frontend, requêtes backend, pagination, cache, index, serving
- **Méthode** : inspection de `dist/`, lecture des requêtes ORM, mesures Lighthouse et responsive déjà réalisées.
- **Règle** : aucun chiffre de production n'est inventé ; ce qui n'est pas mesuré est explicitement marqué **non mesuré**.

---

## 1. Synthèse

| Axe | État | Preuve |
|---|---|---|
| Bundle initial | **Mauvais** | `index-*.js` = **2 405 Ko** non compressé, un seul chunk |
| Découpage par route | **Absent** | aucun `React.lazy` |
| Bibliothèques redondantes | **Présentes** | Nivo + ECharts, antd réduit à un provider |
| Requêtes backend | **N+1 multiples** | soldes recalculés ligne par ligne |
| Index base | Correct | index sur année/statut, échéances |
| Pagination | Correct | 20 par défaut, 100 max |
| Cache frontend | Partiel | TanStack Query sur dashboards seulement |
| Accessibilité | Excellent | Lighthouse **100** |
| Best Practices | Excellent | Lighthouse **100** |
| SEO | 0,8 | `robots.txt` manquant uniquement |
| Latence API réelle | **Non mesurée** | pas de profil de production |

**Verdict** : les performances perçues en démonstration (12 étudiants) sont bonnes. Les deux risques
réels sont (1) le **poids du bundle** pour les connexions lentes et (2) les **N+1** qui feront croître
le temps de réponse avec le volume de données.

---

## 2. Frontend — bundle

### 2.1 Mesures réelles (`frontend/dist/assets`)
| Fichier | Taille |
|---|---:|
| `index-B7f-W2oa.js` | **2 405 Ko** |
| `index-ClTMRBe7.css` | 44 Ko |
| `inter-latin-ext-wght-normal.woff2` | 83 Ko |
| `inter-latin-wght-normal.woff2` | 47 Ko |
| 4 autres polices Inter | 87 Ko |

- La taille **gzip/brotli n'a pas été mesurée**. Elle est probablement bien inférieure, mais le fichier
  doit d'abord être téléchargé, parsé et compilé : sur mobile, 2,4 Mo de JS est coûteux.
- **Un seul chunk** : tout est chargé dès le login, y compris les écrans réservés au SUPERADMIN.

### 2.2 Causes du poids
1. `echarts` importé en totalité :
   ```ts
   // components/charts/useEcharts.ts:2
   import * as echarts from 'echarts';
   ```
   Un import modulaire (`echarts/core` + `BarChart`, `PieChart`, `LineChart`, `GridComponent`, `TooltipComponent`…)
   réduirait fortement le poids.
2. `@nivo/bar`, `@nivo/pie`, `@nivo/core` encore utilisés par `DashboardPage.tsx` et `ReportsPage.jsx`.
3. `antd` utilisé uniquement pour `ConfigProvider` et la locale FR (`App.tsx:2-3`).
4. Aucune route en `lazy`, aucun `manualChunks`.
5. `react-dropzone`, `motion`, `zod`, `react-hook-form` : usage à vérifier avant conservation.

### 2.3 Recommandations mesurables
| Action | Gain attendu | Effort | Mesure |
|---|---|---|---|
| `React.lazy` sur les pages lourdes | Chunk initial réduit | M | taille du chunk principal avant/après |
| Import ECharts modulaire | Important | S | taille `echarts` dans le bundle |
| Suppression Nivo | Moyen | M | nombre de modules |
| Suppression antd | Moyen | S | nombre de modules |
| `manualChunks` (react, echarts) | Meilleur cache | S | noms et tailles des chunks |
| `robots.txt` | SEO 1,0 | XS | Lighthouse SEO |

**Objectif cible (à valider, pas un résultat)** : chunk initial < 800 Ko non compressé, et < 300 Ko
compressé, hors polices. Ne pas annoncer de gain sans re-mesure après build.

### 2.4 Polices
6 fichiers Inter (217 Ko au total). `fontsource` charge plusieurs sous-ensembles (latin, latin-ext,
cyrillique, grec). Pour une application francophone au Bénin, les sous-ensembles cyrillique et grec
sont inutiles.
**Recommandation** : n'importer que `latin` et `latin-ext`, ou auto-héberger un seul WOFF2.

---

## 3. Frontend — rendu

### Points forts
- `Intl.NumberFormat` instancié une seule fois par module.
- ECharts isolé dans `useEcharts` avec `ResizeObserver`.
- TanStack Query évite les requêtes redondantes sur les dashboards.
- `DataTable` virtualise-t-il ? **Non** — mais la pagination serveur limite à 20/100 lignes, ce qui rend
  la virtualisation inutile à ce volume.

### Points d'attention
- `DashboardPage` (Nivo) recalcule les données de graphiques à chaque rendu sans `useMemo` systématique.
- Les pages legacy utilisent `useEffect` + `setState` : risques de rendus en cascade (33 warnings oxlint).
- Les photos étudiantes sont servies telles quelles depuis `MEDIA_URL`, sans miniature :
  une liste de 100 étudiants peut télécharger 100 images pleine résolution.
  **Non mesuré**, mais risque réel sur mobile.
- Pas d'`ErrorBoundary` : une erreur de rendu démonte tout l'arbre.

---

## 4. Backend — requêtes

### 4.1 N+1 confirmés par lecture

| # | Emplacement | Mécanisme | Coût |
|---|---|---|---|
| P1 | `finance/serializers.py:153-161` | `get_paid_amount` → `paid_for_fee` ; `get_remaining_amount` → `remaining_for_fee` → `paid_for_fee` | **2 requêtes par frais listé** |
| P2 | `payments/services.py:34-42` | `paid_for_fee` fait un `aggregate(Sum)` à chaque appel | 1 requête par appel |
| P3 | `schedules/serializers.py` (`PaymentScheduleSerializer.balance_remaining`) | calcul du solde par échéancier | 1+ requête par échéancier |
| P4 | `schedules/serializers.py` (`InstallmentSerializer`) | paiement + reste par tranche | ≈ 2 requêtes par tranche |
| P5 | `students/serializers.py` (`ParentSerializer.get_children`) | liste des enfants sans `prefetch_related` | 1 requête par parent |
| P6 | `finance/views.py` (`FinanceDashboardView`) | boucle sur les frais | N requêtes |
| P7 | `reports/views.py` (`OutstandingReportView`, ligne 470) | boucle Python sur `fees.iterator()` puis agrégats | coût mémoire + requêtes annexes |

**Exemple concret** : afficher 100 frais dans la page « Frais » déclenche au minimum
**200 requêtes d'agrégat** en plus de la requête de liste, uniquement pour les colonnes payé/reste.

### 4.2 Corrections recommandées

**P1/P4 — annoter au lieu de calculer ligne par ligne**
```python
StudentFee.objects.annotate(
    paid=Coalesce(Sum(
        'payment_allocations__amount',
        filter=Q(payment_allocations__payment__status='VALIDATED'),
    ), 0),
    remaining=F('net_amount') - F('paid'),
)
```
puis `serializers.IntegerField(read_only=True)` sur `paid` / `remaining`.

**P3/P4 — précharger les tranches et les allocations**
```python
PaymentSchedule.objects.prefetch_related(
    Prefetch('installments', queryset=ScheduleInstallment.objects.prefetch_related('allocations'))
)
```

**P5 — précharger les liens parentaux**
```python
Parent.objects.prefetch_related('student_links__student')
```

**P6/P7 — agréger en base**
Remplacer les boucles par `values('enrollment_id').annotate(Sum(...))`, puis construire les dictionnaires
en mémoire à partir d'un nombre constant de requêtes.

### 4.3 Index existants
| Modèle | Index |
|---|---|
| `Enrollment` | `(academic_year, status)` |
| `ScheduleInstallment` | `(payment_schedule, status)`, `(due_date, status)` |

Ces index couvrent les filtres les plus fréquents. Ajouter si nécessaire :
- `Payment(status, payment_date)` pour les rapports de recouvrement ;
- `PaymentAllocation(student_fee, payment)` pour les agrégats ;
- `Notification(recipient, is_read)` pour le compteur.

**Ne pas ajouter d'index sans mesure** : chaque index ralentit les écritures.

---

## 5. Backend — pagination, cache, connexions

### Pagination
`StandardPagination` : 20 par défaut, 100 max. Correct pour des écrans de gestion.
Les rapports (`reports`) ne sont pas paginés : ils agrègent tout. Sur un gros volume, prévoir des filtres
obligatoires (année) et éventuellement un cache.

### Cache
- Aucun cache serveur (`CACHES` non configuré).
- Les endpoints `reports/*` et `finance/dashboard/` recalculent tout à chaque appel.
- **Recommandation** : cache court (60 s) sur les agrégats, invalidé à la validation d'un paiement,
  ou cache par année académique.

### Connexions base
```python
conn_max_age=0  # Obligatoire pour Pooler
```
Chaque requête HTTP ouvre une connexion via le pooler Supabase. C'est le réglage recommandé pour le
pooler, mais cela ajoute une latence de connexion. **Non mesuré**.
**Recommandation** : mesurer avec `connection.queries` en debug et surveiller la latence du pooler.

### Serving
- Aucun serveur WSGI/ASGI de production dans `requirements.txt` (pas de gunicorn/uvicorn).
- Pas de WhiteNoise ni de CDN pour les statiques.
- `MEDIA_ROOT` local : les photos ne sont pas servies par un stockage objet.
**Risque** : en production, Django `runserver` n'est pas acceptable. Prévoir gunicorn + reverse proxy
et un stockage média (S3/Supabase Storage).

---

## 6. Mesures existantes (rappel)

| Mesure | Résultat | Contexte |
|---|---|---|
| Lighthouse Accessibilité | **100** | page auditée |
| Lighthouse Best Practices | **100** | page auditée |
| Lighthouse SEO | **0,8** | `robots.txt` manquant |
| Responsive 375/768/1024/1440 | 0 débordement | 4 largeurs |
| KPI par largeur | 1 / 2 / 2 / 4 colonnes | dashboards |
| Sidebar 1440 | 256 px | desktop |
| Requêtes dashboard Comptable | 25 × 200 | E2E |
| Requêtes dashboard Admin | 8 × 200 | E2E |
| Tests backend | 146 OK / 15,951 s | SQLite |

**Non mesuré** : TTFB, temps de rendu, taille gzip, nombre de requêtes SQL par page, latence Supabase,
consommation mémoire, performances sur mobile réel.

---

## 7. Protocole de mesure recommandé

### Backend
1. Installer `django-debug-toolbar` en développement.
2. Pour chaque endpoint de liste, compter les requêtes avec `assertNumQueries`.
3. Seuils cibles :
   - liste paginée : **≤ 5 requêtes** quel que soit le nombre de lignes ;
   - dashboard : **≤ 10 requêtes** ;
   - rapport : **≤ 10 requêtes**.
4. Mesurer avec 12, 1 000 et 10 000 étudiants sur une base de test.

### Frontend
1. `npm run build` puis mesurer les tailles de `dist/assets`.
2. Lighthouse en mode mobile, réseau « Slow 4G ».
3. Playwright : mesurer `DOMContentLoaded`, `load`, first paint.
4. Objectifs : LCP < 2,5 s en Slow 4G, CLS < 0,1, INP < 200 ms.

### Production
- Activer les logs de requêtes lentes (`LOG_LEVEL`, middleware de timing).
- Surveiller la latence du pooler Supabase.
- Ajouter `Cache-Control` sur les assets statiques (hash dans le nom → immutable).

---

## 8. Constats priorisés

| ID | Constat | Impact | Effort |
|---|---|---|---|
| PF1 | 2,4 Mo de JS en un chunk | Chargement initial | M |
| PF2 | N+1 sur les frais (2 requêtes/ligne) | Croissance linéaire | M |
| PF3 | N+1 sur échéanciers/tranches | Dashboards parent | M |
| PF4 | Nivo + antd + ECharts complet | Poids mort | M |
| PF5 | Pas de lazy loading | Tout le monde paie tout | S |
| PF6 | Agrégats sans cache | Charge base | S |
| PF7 | Pas de serveur de production ni stockage média | Déploiement | M |
| PF8 | Photos sans miniature | Mobile | S |
| PF9 | `robots.txt` manquant | SEO | XS |

---

## 9. Ordre d'exécution recommandé

1. **PF2/PF3** : corriger les N+1 (impact le plus fort sur la montée en charge, sans risque visuel).
2. **PF5/PF1/PF4** : lazy loading, import ECharts modulaire, suppression Nivo/antd, puis re-mesure.
3. **PF6** : cache court des agrégats.
4. **PF8/PF9** : miniatures et `robots.txt`.
5. **PF7** : préparation du déploiement (hors périmètre des corrections fonctionnelles).

Chaque étape doit être suivie d'une mesure avant/après. Aucun gain ne doit être annoncé sans chiffre.
