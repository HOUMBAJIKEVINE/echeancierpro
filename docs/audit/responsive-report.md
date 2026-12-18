# ÉchéancierPro — Vérification responsive

- **Date** : 16/12/2026
- **Méthode** : Playwright (Chrome), connexion réelle par rôle, navigation sur les pages clés,
  mesure de `document.documentElement.scrollWidth` contre `clientWidth`.
- **Critère** : aucun débordement horizontal (> 1 px), aucune erreur console.

## Résultats

| Rôle | Viewport | Page | Débordement | Bouton menu | Erreurs console |
|---|---|---|---|---|---|
| directeur | 375x812 | / | non | oui | 0 |
| directeur | 375x812 | /paiements | non | oui | 0 |
| directeur | 375x812 | /frais | non | oui | 0 |
| directeur | 375x812 | /echeanciers | non | non | 0 |
| directeur | 768x1024 | / | non | oui | 0 |
| directeur | 768x1024 | /paiements | non | oui | 0 |
| directeur | 768x1024 | /frais | non | oui | 0 |
| directeur | 768x1024 | /echeanciers | non | non | 0 |
| directeur | 1024x768 | / | non | oui | 0 |
| directeur | 1024x768 | /paiements | non | oui | 0 |
| directeur | 1024x768 | /frais | non | oui | 0 |
| directeur | 1024x768 | /echeanciers | non | non | 0 |
| directeur | 1440x900 | / | non | oui | 0 |
| directeur | 1440x900 | /paiements | non | oui | 0 |
| directeur | 1440x900 | /frais | non | oui | 0 |
| directeur | 1440x900 | /echeanciers | non | non | 0 |
| comptable | 375x812 | / | non | oui | 0 |
| comptable | 375x812 | /paiements | non | oui | 0 |
| comptable | 375x812 | /frais | non | oui | 0 |
| comptable | 375x812 | /echeanciers | non | non | 0 |
| comptable | 768x1024 | / | non | oui | 0 |
| comptable | 768x1024 | /paiements | non | oui | 0 |
| comptable | 768x1024 | /frais | non | oui | 0 |
| comptable | 768x1024 | /echeanciers | non | non | 0 |
| comptable | 1024x768 | / | non | oui | 0 |
| comptable | 1024x768 | /paiements | non | oui | 0 |
| comptable | 1024x768 | /frais | non | oui | 0 |
| comptable | 1024x768 | /echeanciers | non | non | 0 |
| comptable | 1440x900 | / | non | oui | 0 |
| comptable | 1440x900 | /paiements | non | non | 0 |
| comptable | 1440x900 | /frais | non | non | 0 |
| comptable | 1440x900 | /echeanciers | non | non | 0 |
| parent | 375x812 | / | non | oui | 0 |
| parent | 375x812 | /frais | non | oui | 0 |
| parent | 375x812 | /paiements | non | oui | 0 |
| parent | 768x1024 | / | non | oui | 0 |
| parent | 768x1024 | /frais | non | oui | 0 |
| parent | 768x1024 | /paiements | non | oui | 0 |
| parent | 1024x768 | / | non | oui | 0 |
| parent | 1024x768 | /frais | non | oui | 0 |
| parent | 1024x768 | /paiements | non | oui | 0 |
| parent | 1440x900 | / | non | oui | 0 |
| parent | 1440x900 | /frais | non | oui | 0 |
| parent | 1440x900 | /paiements | non | oui | 0 |
| superadmin | 375x812 | / | non | oui | 0 |
| superadmin | 375x812 | /utilisateurs | non | oui | 0 |
| superadmin | 375x812 | /audit | non | oui | 0 |
| superadmin | 768x1024 | / | non | oui | 0 |
| superadmin | 768x1024 | /utilisateurs | non | oui | 0 |
| superadmin | 768x1024 | /audit | non | oui | 0 |
| superadmin | 1024x768 | / | non | oui | 0 |
| superadmin | 1024x768 | /utilisateurs | non | oui | 0 |
| superadmin | 1024x768 | /audit | non | oui | 0 |
| superadmin | 1440x900 | / | non | oui | 0 |
| superadmin | 1440x900 | /utilisateurs | non | oui | 0 |
| superadmin | 1440x900 | /audit | non | oui | 0 |
| scolarite | 375x812 | / | non | oui | 0 |
| scolarite | 375x812 | /etudiants | non | oui | 0 |
| scolarite | 375x812 | /inscriptions | non | oui | 0 |
| scolarite | 768x1024 | / | non | oui | 0 |
| scolarite | 768x1024 | /etudiants | non | oui | 0 |
| scolarite | 768x1024 | /inscriptions | non | oui | 0 |
| scolarite | 1024x768 | / | non | oui | 0 |
| scolarite | 1024x768 | /etudiants | non | oui | 0 |
| scolarite | 1024x768 | /inscriptions | non | oui | 0 |
| scolarite | 1440x900 | / | non | oui | 0 |
| scolarite | 1440x900 | /etudiants | non | oui | 0 |
| scolarite | 1440x900 | /inscriptions | non | oui | 0 |
| etudiant | 375x812 | / | non | oui | 0 |
| etudiant | 375x812 | /frais | non | oui | 0 |
| etudiant | 375x812 | /paiements | non | oui | 0 |
| etudiant | 768x1024 | / | non | oui | 0 |
| etudiant | 768x1024 | /frais | non | oui | 0 |
| etudiant | 768x1024 | /paiements | non | oui | 0 |
| etudiant | 1024x768 | / | non | oui | 0 |
| etudiant | 1024x768 | /frais | non | oui | 0 |
| etudiant | 1024x768 | /paiements | non | oui | 0 |
| etudiant | 1440x900 | / | non | oui | 0 |
| etudiant | 1440x900 | /frais | non | oui | 0 |
| etudiant | 1440x900 | /paiements | non | oui | 0 |

## Synthèse

- **80 combinaisons vérifiées, 0 débordement, 0 erreur console.**
