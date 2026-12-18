import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { chromium } from '@playwright/test';

/**
 * Captures desktop des tableaux de bord (1440 × 900, pleine page).
 *
 * Usage : les serveurs Django (8000) et Vite (5174) doivent tourner.
 *   node scripts/capture-desktop.mjs
 *
 * Les images sont écrites dans docs/audit/captures/.
 */

const BASE = 'http://localhost:5174';
const OUT = path.resolve('..', 'docs', 'audit', 'captures');
const PASSWORD = 'Demo-Prov-2026!';

const CAPTURES = [
  {
    key: 'directeur',
    email: 'directeur@demo.echeancierpro.local',
    heading: 'Tableau de bord analytique',
    file: '01-directeur.png',
  },
  {
    key: 'comptable',
    email: 'comptable@demo.echeancierpro.local',
    heading: 'Tableau de bord financier',
    file: '02-comptable.png',
  },
  {
    key: 'parent',
    email: 'parent@demo.echeancierpro.local',
    heading: 'Espace parent',
    file: '03-parent.png',
    // Enfant disposant d'un échéancier approuvé dans le jeu de démo.
    child: /TAMAKLO Bruno/,
    scheduleReference: 'ECH-2026-1FD89ED2B639',
    waitForText: 'Échéancier',
  },
  {
    key: 'superadmin',
    email: 'superadmin@demo.echeancierpro.local',
    heading: 'Console d’administration',
    file: '04-administrateur.png',
  },
  {
    key: 'scolarite',
    email: 'scolarite@demo.echeancierpro.local',
    heading: 'Espace scolarité',
    file: '05-scolarite.png',
    waitForText: 'Pilotage des inscriptions',
  },
  {
    key: 'etudiant',
    email: 'etudiant@demo.echeancierpro.local',
    heading: 'Espace étudiant',
    file: '06-etudiant.png',
    waitForText: 'Détail des frais',
  },
];

async function login(page, item) {
  await page.goto(`${BASE}/login`);
  await page.getByRole('button', { name: item.key, exact: true }).click();
  await page.locator('input[type="email"]').waitFor();
  const email = await page.locator('input[type="email"]').inputValue();
  if (email !== item.email) {
    throw new Error(`E-mail de démo inattendu pour ${item.key}: ${email}`);
  }
  if (
    (await page.locator('input[type="password"]').inputValue()) !== PASSWORD
  ) {
    throw new Error(`Mot de passe de démo inattendu pour ${item.key}`);
  }
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.waitForURL(`${BASE}/`);
  await page
    .getByRole('heading', { name: item.heading, exact: true })
    .waitFor({ state: 'visible' });
}

await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const item of CAPTURES) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      locale: 'fr-FR',
    });
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(90000);

    await login(page, item);

    if (item.child) {
      await page.getByRole('radio', { name: item.child }).click();
      await page
        .getByText(item.scheduleReference, { exact: false })
        .first()
        .waitFor({ state: 'visible' });
    }

    if (item.waitForText) {
      await page
        .getByText(item.waitForText, { exact: false })
        .first()
        .waitFor({ state: 'visible' });
    }

    // Laisse les requêtes de données et le rendu ECharts se stabiliser,
    // puis disparaître le toast de connexion (4 s).
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(4500);

    const target = path.join(OUT, item.file);
    await page.screenshot({ path: target, fullPage: true });
    console.log(`Capture ${item.key} → ${target}`);
    await context.close();
  }
} finally {
  await browser.close();
}
