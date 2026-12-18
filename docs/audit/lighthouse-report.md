# ÉchéancierPro — Audit Lighthouse (desktop)

- **Date** : 16/12/2026
- **Méthode** : Lighthouse 13.8, Chrome headless, viewport 1440 × 900,
  session authentifiée réelle par rôle (jetons JWT injectés dans localStorage),
  catégories accessibilité et bonnes pratiques.
- **Page auditée** : `/` (tableau de bord du rôle).

| Rôle | Accessibilité | Bonnes pratiques |
|---|---:|---:|
| directeur | 100 | 100 |
| comptable | 100 | 100 |
| parent | 100 | 100 |
| superadmin | 100 | 100 |
| scolarite | 100 | 100 |
| etudiant | 100 | 100 |

## Détail des contrôles échoués

### directeur

Aucun contrôle en échec.

### comptable

Aucun contrôle en échec.

### parent

- **label-content-name-mismatch** — Elements with visible text labels do not have matching accessible names. (score 0)
  - `div.flex > header.sticky > div.ml-auto > a.relative` — `<a aria-label="Notifications (2 non lues)" class="relative rounded-lg p-2 text-ink-500 transition-colors hover:bg-ink-100 ho…" href="/notifications" data-discover="true">`
    Fix any of the following:
  Text inside the element is not included in the accessible name

### superadmin

Aucun contrôle en échec.

### scolarite

Aucun contrôle en échec.

### etudiant

Aucun contrôle en échec.
