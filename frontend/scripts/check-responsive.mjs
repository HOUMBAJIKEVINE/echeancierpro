import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

import { chromium } from '@playwright/test';

/**
 * Vérification responsive : 375 / 768 / 1024 / 1440.
 *
 * Pour chaque rôle, on ouvre les pages clés et on mesure :
 * - le débordement horizontal (scrollWidth > innerWidth + 1) ;
 * - la présence du menu (bouton d'ouverture) ;
 * - les erreurs console.
 *
 * Usage : serveurs Django (8000) et Vite (5174) actifs.
 *   node scripts/check-responsive.mjs
 *
 * Sortie : docs/audit/responsive-report.md + résumé console.
 */

const BASE = 'http://localhost:5174';
const OUT = path.resolve('..', 'docs', 'audit', 'responsive-report.md');
const PASSWORD = 'Demo-Prov-2026!';

const VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablette', width: 768, height: 1024 },
  { name: 'petit-desktop', width: 1024, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
];

const ROLES = [
  {
    key: 'directeur',
    email: 'directeur@demo.echeancierpro.local',
    heading: 'Tableau de bord analytique',
    pages: ['/', '/paiements', '/frais', '/echeanciers'],
  },
  {
    key: 'comptable',
    email: 'comptable@demo.echeancierpro.local',
    heading: 'Tableau de bord financier',
    pages: ['/', '/paiements', '/frais', '/echeanciers'],
  },
  {
    key: 'parent',
    email: 'parent@demo.echeancierpro.local',
    heading: 'Espace parent',
    pages: ['/', '/frais', '/paiements'],
  },
  {
    key: 'superadmin',
    email: 'superadmin@demo.echeancierpro.local',
    heading: 'Console d’administration',
    pages: ['/', '/utilisateurs', '/audit'],
  },
  {
    key: 'scolarite',
    email: 'scolarite@demo.echeancierpro.local',
    heading: 'Espace scolarité',
    pages: ['/', '/etudiants', '/inscriptions'],
  },
  {
    key: 'etudiant',
    email: 'etudiant@demo.echeancierpro.local',
    heading: 'Espace étudiant',
    pages: ['/', '/frais', '/paiements'],
  },
];

/** Ouvre une session pour un rôle donné. */
async function login(context, role, viewport) {
  const page = await context.newPage();
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await page.goto(`${BASE}/login`);
  await page.getByRole('button', { name: role.key, exact: true }).click();
  await page.locator('input[type="email"]').waitFor();
  const email = await page.locator('input[type="email"]').inputValue();
  if (email !== role.email) {
    throw new Error(`E-mail de démo inattendu pour ${role.key}: ${email}`);
  }
  if ((await page.locator('input[type="password"]').inputValue()) !== PASSWORD) {
    throw new Error(`Mot de passe de démo inattendu pour ${role.key}`);
  }
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.waitForURL(`${BASE}/`);
  await page.getByRole('heading', { name: role.heading, exact: true }).waitFor();
  return page;
}

/** Mesure le débordement horizontal et l'existence d'un bouton de menu. */
async function inspect(page, url) {
  const errors = [];
  const onConsole = (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  };
  page.on('console', onConsole);
  await page.goto(`${BASE}${url}`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  page.off('console', onConsole);
  const menuButton = page.getByRole('button', { name: /menu/i });
  const menuVisible = (await menuButton.count()) > 0 && (await menuButton.first().isVisible());
  return { ...metrics, menuVisible, errors };
}

await mkdir(path.dirname(OUT), { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const rows = [];
const problems = [];
const onlyRole = process.argv[2];
const roles = onlyRole ? ROLES.filter((r) => r.key === onlyRole) : ROLES;

try {
  for (const role of roles) {
    // Une seule connexion par rôle : le throttle `login` est à 10/min.
    const context = await browser.newContext({
      viewport: { width: VIEWPORTS[0].width, height: VIEWPORTS[0].height },
      locale: 'fr-FR',
    });
    try {
      const page = await login(context, role, VIEWPORTS[0]);
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        for (const url of role.pages) {
          let result = await inspect(page, url);
          // Le throttle volontaire (120 requêtes/min/utilisateur) peut répondre
          // 429 lors d'une rafale d'audit. On recharge après la fenêtre d'une
          // minute : les erreurs réelles de l'application restent visibles.
          if (result.errors.some((message) => message.includes('429'))) {
            await page.waitForTimeout(62000);
            result = await inspect(page, url);
          }
          const overflowPx = result.scrollWidth - result.clientWidth;
          const overflow = overflowPx > 1;
          rows.push({
            role: role.key,
            viewport: `${viewport.width}x${viewport.height}`,
            url,
            overflow: overflow ? `${overflowPx}px` : 'non',
            menu: result.menuVisible ? 'oui' : 'non',
            consoleErrors: result.errors.length,
          });
          if (overflow) {
            problems.push(
              `${role.key} ${viewport.width}x${viewport.height} ${url} : débordement ${overflowPx}px`,
            );
          }
          if (result.errors.length > 0) {
            problems.push(
              `${role.key} ${viewport.width}x${viewport.height} ${url} : ${result.errors.length} erreur(s) console`,
            );
          }
          console.log(
            `${role.key.padEnd(10)} ${viewport.width}x${viewport.height} ${url.padEnd(14)} overflow=${overflow ? overflowPx + 'px' : 'non'} menu=${result.menuVisible ? 'oui' : 'non'} console=${result.errors.length}${result.errors.length > 0 ? ` :: ${result.errors.join(' | ')}` : ''}`,
          );
          // Rythme volontairement lent : le throttle utilisateur (120/min) ne doit
          // pas transformer l'audit en test de charge.
          await page.waitForTimeout(900);
        }
      }
    } finally {
      await context.close();
    }
    // Laisse la fenêtre de throttle se vider entre deux comptes.
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
} finally {
  await browser.close();
}

const lines = [
  '# ÉchéancierPro — Vérification responsive',
  '',
  `- **Date** : ${new Date().toLocaleDateString('fr-FR')}`,
  '- **Méthode** : Playwright (Chrome), connexion réelle par rôle, navigation sur les pages clés,',
  '  mesure de `document.documentElement.scrollWidth` contre `clientWidth`.',
  '- **Critère** : aucun débordement horizontal (> 1 px), aucune erreur console.',
  '',
  '## Résultats',
  '',
  '| Rôle | Viewport | Page | Débordement | Bouton menu | Erreurs console |',
  '|---|---|---|---|---|---|',
  ...rows.map(
    (r) =>
      `| ${r.role} | ${r.viewport} | ${r.url} | ${r.overflow} | ${r.menu} | ${r.consoleErrors} |`,
  ),
  '',
  '## Synthèse',
  '',
  problems.length === 0
    ? `- **${rows.length} combinaisons vérifiées, 0 débordement, 0 erreur console.**`
    : `- ${problems.length} problème(s) :\n${problems.map((p) => `  - ${p}`).join('\n')}`,
  '',
];

if (!onlyRole) {
  await writeFile(OUT, lines.join('\n'), 'utf8');
  console.log(`\nRapport écrit : ${OUT}`);
}
if (problems.length > 0) {
  console.log(`PROBLEMS=${problems.length}`);
  process.exitCode = 1;
}
