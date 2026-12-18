import { expect, test, type Page } from '@playwright/test';

/**
 * Tests E2E ÉchéancierPro (lecture seule sur la base de démo).
 *
 * Aucun paiement n'est enregistré, validé, annulé ni aucune bourse
 * approuvée : les parcours ouvrent les écrans et les dialogues puis les
 * referment sans confirmation, afin de ne pas modifier les données métier.
 */

const DEMO_PASSWORD = 'Demo-Prov-2026!';

/** Rôles de démo et titre attendu de leur tableau de bord dédié. */
const ROLE_DASHBOARDS: Array<{
  role: string;
  email: string;
  heading: string;
}> = [
  {
    role: 'superadmin',
    email: 'superadmin@demo.echeancierpro.local',
    heading: 'Console d’administration',
  },
  {
    role: 'directeur',
    email: 'directeur@demo.echeancierpro.local',
    heading: 'Tableau de bord analytique',
  },
  {
    role: 'comptable',
    email: 'comptable@demo.echeancierpro.local',
    heading: 'Tableau de bord financier',
  },
  {
    role: 'scolarite',
    email: 'scolarite@demo.echeancierpro.local',
    heading: 'Espace scolarité',
  },
  {
    role: 'parent',
    email: 'parent@demo.echeancierpro.local',
    heading: 'Espace parent',
  },
  {
    role: 'etudiant',
    email: 'etudiant@demo.echeancierpro.local',
    heading: 'Espace étudiant',
  },
];

/** Collecte les réponses API en erreur et les erreurs JS de la page. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('response', (response) => {
    const url = response.url();
    if (url.includes('/api/v1/') && response.status() >= 400) {
      errors.push(`${response.status()} ${response.request().method()} ${url}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

/** Connexion via le formulaire et les boutons de démo. */
async function loginAs(page: Page, demoKey: string, email: string) {
  await page.goto('/login');
  await page.getByRole('button', { name: demoKey, exact: true }).click();
  await expect(page.locator('input[type="email"]')).toHaveValue(email);
  await expect(page.locator('input[type="password"]')).toHaveValue(
    DEMO_PASSWORD,
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page).toHaveURL('http://localhost:5174/');
}

/* ======================================================================
 *  1. Connexion et tableau de bord dédié pour chacun des 6 rôles
 * ==================================================================== */

test.describe('Connexion par rôle', () => {
  for (const item of ROLE_DASHBOARDS) {
    test(`${item.role} accède à son tableau de bord dédié sans erreur API`, async ({
      page,
    }) => {
      const errors = watchErrors(page);
      await loginAs(page, item.role, item.email);

      await expect(
        page.getByRole('heading', { name: item.heading, exact: true }),
      ).toBeVisible();

      // Vérifications ciblées des deux nouveaux dashboards du Lot 6.
      if (item.role === 'scolarite') {
        await expect(page.getByText('Inscriptions à valider')).toBeVisible();
        await expect(page.getByText('Dossiers incomplets').first()).toBeVisible();
        await expect(
          page.getByText('Inscriptions sans échéancier actif').first(),
        ).toBeVisible();
        await expect(page.getByText('Taux de validation')).toBeVisible();
      }
      if (item.role === 'etudiant') {
        await expect(
          page.getByRole('heading', { name: 'Mon dossier', exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole('heading', {
            name: 'Situation financière',
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole('heading', { name: 'Détail des frais', exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole('heading', { name: 'Échéancier', exact: true }),
        ).toBeVisible();
      }

      expect(errors, `Erreurs API/JS pour ${item.role}`).toEqual([]);
    });
  }
});

/* ======================================================================
 *  2. Échéancier : consultation par le directeur (aucune décision)
 * ==================================================================== */

test('Échéancier : le directeur consulte une proposition (lecture seule)', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await loginAs(
    page,
    'directeur',
    'directeur@demo.echeancierpro.local',
  );

  // Le jeu de démonstration évolue (propositions approuvées/refusées) : on
  // sélectionne un échéancier réel via l'API plutôt qu'une référence figée.
  const token = await page.evaluate(() =>
    localStorage.getItem('echeancierpro.access'),
  );
  const response = await page.request.get(
    'http://127.0.0.1:8000/api/v1/schedules/?page_size=100',
    { headers: { Authorization: `Bearer ${token}` } },
  );
  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as {
    results: Array<{ reference: string; status: string }>;
  };
  expect(payload.results.length).toBeGreaterThan(0);
  const pending = payload.results.find((item) => item.status === 'PENDING');
  const target = pending ?? payload.results[0];

  await page.getByRole('link', { name: 'Échéanciers' }).click();
  await expect(
    page.getByRole('heading', { name: 'Échéanciers', exact: true }),
  ).toBeVisible();

  const row = page.getByText(target.reference).first();
  await expect(row).toBeVisible();
  await row.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('heading', { name: `Échéancier ${target.reference}` }),
  ).toBeVisible();

  if (pending) {
    // Une proposition en attente expose les décisions au directeur.
    await expect(
      dialog.getByRole('button', { name: 'Approuver' }),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Refuser' })).toBeVisible();
  } else {
    // Aucune proposition en attente : la consultation reste en lecture seule.
    await expect(
      dialog.getByRole('button', { name: 'Approuver' }),
    ).toHaveCount(0);
  }

  // Fermeture sans aucune décision : aucune donnée métier n'est modifiée.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

/* ======================================================================
 *  3. Paiement : parcours d'enregistrement/validation (sans mutation)
 * ==================================================================== */

test('Paiement : le comptable ouvre le registre et le formulaire sans enregistrer', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await loginAs(
    page,
    'comptable',
    'comptable@demo.echeancierpro.local',
  );

  await page.getByRole('link', { name: 'Paiements' }).click();
  await expect(
    page.getByRole('heading', { name: 'Paiements', exact: true }),
  ).toBeVisible();

  // Registre : paiements validés visibles, aucun paiement en attente en démo.
  await expect(page.getByText('PAY-2026-CD2A33EF1223').first()).toBeVisible();
  await expect(page.getByText('PAY-2026-BCB2BFC73538').first()).toBeVisible();
  await expect(
    page.getByText(/validation d'un comptable, d'un directeur/),
  ).toBeVisible();

  // Ouverture du formulaire d'enregistrement puis annulation.
  await page.getByRole('button', { name: 'Nouveau paiement' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('heading', { name: 'Enregistrer un paiement reçu' }),
  ).toBeVisible();
  await expect(dialog.getByText('Montant reçu (FCFA)')).toBeVisible();
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toBeHidden();

  expect(errors).toEqual([]);
});

test('Paiement : l’étudiant a un registre en lecture seule', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await loginAs(page, 'etudiant', 'etudiant@demo.echeancierpro.local');

  await page.getByRole('link', { name: 'Paiements', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Paiements', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('PAY-2026-CD2A33EF1223').first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Nouveau paiement' }),
  ).toHaveCount(0);

  expect(errors).toEqual([]);
});

/* ======================================================================
 *  4. Bourses : catalogue 50 % / 70 % et décision ouverte puis annulée
 * ==================================================================== */

test('Bourses : le directeur ouvre une décision d’attribution sans la confirmer', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await loginAs(
    page,
    'directeur',
    'directeur@demo.echeancierpro.local',
  );

  await page.getByRole('link', { name: 'Frais & bourses' }).click();
  await expect(
    page.getByRole('heading', { name: 'Frais & bourses', exact: true }),
  ).toBeVisible();

  await page.getByRole('tab', { name: 'Bourses' }).click();
  await expect(page.getByText('Catalogue des bourses')).toBeVisible();
  await expect(page.getByText('Attributions de bourses')).toBeVisible();

  // Catalogue : les deux taux réglementaires 50 % et 70 %.
  await expect(page.getByText('Bourse de 50 %').first()).toBeVisible();
  await expect(page.getByText('Bourse de 70 %').first()).toBeVisible();

  // Décision sur l'attribution en attente, annulée via « Retour ».
  await page.getByRole('button', { name: 'Approuver' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('heading', { name: 'Approuver la bourse' }),
  ).toBeVisible();
  await expect(dialog.getByText(/70 %/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Retour' }).click();
  await expect(dialog).toBeHidden();

  expect(errors).toEqual([]);
});
