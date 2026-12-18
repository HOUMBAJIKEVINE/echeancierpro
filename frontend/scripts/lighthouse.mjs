import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9400 + Math.floor(Math.random() * 500);

/** Lance Chrome avec un port de débogage fixe et attend qu'il réponde. */
async function launchChrome() {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'echeancierpro-lh-'));
  const child = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (res.ok) return child;
    } catch {
      /* Chrome démarre encore. */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error('Chrome ne répond pas sur le port de débogage.');
}

/**
 * Lighthouse authentifié sur les 6 tableaux de bord.
 *
 * Un Chrome headless est lancé puis contrôlé par Playwright pour injecter les
 * jetons JWT dans localStorage. Lighthouse réutilise ce Chrome
 * (`disableStorageReset`) afin d'auditer les pages protégées.
 *
 * Usage : serveurs Django (8000) et Vite (5174) actifs.
 *   node scripts/lighthouse.mjs
 *
 * Sortie : docs/audit/lighthouse/*.json + docs/audit/lighthouse-report.md
 */

const BASE = 'http://localhost:5174';
const API = 'http://127.0.0.1:8000/api/v1';
const OUT_DIR = path.resolve('..', 'docs', 'audit', 'lighthouse');
const REPORT = path.resolve('..', 'docs', 'audit', 'lighthouse-report.md');
const PASSWORD = 'Demo-Prov-2026!';

const ROLES = [
  { key: 'directeur', email: 'directeur@demo.echeancierpro.local' },
  { key: 'comptable', email: 'comptable@demo.echeancierpro.local' },
  { key: 'parent', email: 'parent@demo.echeancierpro.local' },
  { key: 'superadmin', email: 'superadmin@demo.echeancierpro.local' },
  { key: 'scolarite', email: 'scolarite@demo.echeancierpro.local' },
  { key: 'etudiant', email: 'etudiant@demo.echeancierpro.local' },
];

/** Récupère une paire de jetons via l'API. */
async function fetchTokens(email) {
  const response = await fetch(`${API}/auth/login/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!response.ok) {
    throw new Error(`Login ${email} → HTTP ${response.status}`);
  }
  return response.json();
}

/** Lance Lighthouse sur l'URL et renvoie le résultat. */
async function runLighthouse(url, port) {
  return lighthouse(url, {
    port,
    output: 'json',
    logLevel: 'error',
    onlyCategories: ['accessibility', 'best-practices'],
    disableStorageReset: true,
    formFactor: 'desktop',
    throttlingMethod: 'simulate',
    screenEmulation: {
      mobile: false,
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      disabled: false,
    },
  });
}

await mkdir(OUT_DIR, { recursive: true });

const chromeProcess = await launchChrome();
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`);
const context = browser.contexts()[0];
const page = context.pages()[0] ?? (await context.newPage());
page.setDefaultNavigationTimeout(90000);

const rows = [];
const onlyRole = process.argv[2];
const roles = onlyRole ? ROLES.filter((r) => r.key === onlyRole) : ROLES;

try {
  await page.goto(`${BASE}/login`);
  for (const role of roles) {
    const tokens = await fetchTokens(role.email);
    await page.evaluate(
      ([access, refresh]) => {
        localStorage.setItem('echeancierpro.access', access);
        localStorage.setItem('echeancierpro.refresh', refresh);
      },
      [tokens.access, tokens.refresh],
    );

    const runnerResult = await runLighthouse(`${BASE}/`, DEBUG_PORT);
    const { lhr } = runnerResult;
    const scores = {
      accessibility: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
      bestPractices: Math.round((lhr.categories['best-practices']?.score ?? 0) * 100),
    };
    const failed = Object.values(lhr.audits)
      .filter((a) => a.score !== null && a.score < 1 && a.scoreDisplayMode !== 'notApplicable')
      .filter((a) => a.scoreDisplayMode === 'binary' || a.scoreDisplayMode === 'numeric')
      .map((a) => ({
        id: a.id,
        title: a.title,
        score: a.score,
        mode: a.scoreDisplayMode,
        displayValue: a.displayValue ?? '',
        nodes: (a.details?.items ?? []).slice(0, 10).map((item) => ({
          selector: item.node?.selector ?? '',
          snippet: item.node?.snippet ?? '',
          explanation: item.node?.explanation ?? '',
        })),
      }));

    await writeFile(
      path.join(OUT_DIR, `${role.key}.json`),
      JSON.stringify({ fetchTime: lhr.fetchTime, finalUrl: lhr.finalDisplayedUrl, scores, failed }, null, 2),
      'utf8',
    );

    rows.push({ role: role.key, ...scores });
    console.log(`${role.key.padEnd(10)} a11y=${scores.accessibility} BP=${scores.bestPractices} (${lhr.finalDisplayedUrl})`);
  }
} finally {
  await browser.close();
  chromeProcess.kill();
}

if (!onlyRole) {
const lines = [
  '# ÉchéancierPro — Audit Lighthouse (desktop)',
  '',
  `- **Date** : ${new Date().toLocaleDateString('fr-FR')}`,
  '- **Méthode** : Lighthouse 13.8, Chrome headless, viewport 1440 × 900,',
  '  session authentifiée réelle par rôle (jetons JWT injectés dans localStorage),',
  '  catégories accessibilité et bonnes pratiques.',
  '- **Pages** : `/` (tableau de bord du rôle).',
  '',
  '| Rôle | Accessibilité | Bonnes pratiques |',
  '|---|---:|---:|',
  ...rows.map((r) => `| ${r.role} | ${r.accessibility} | ${r.bestPractices} |`),
  '',
  '## Détail des contrôles échoués',
  '',
];

for (const role of ROLES) {
  const data = JSON.parse(
    await (await import('node:fs/promises')).readFile(path.join(OUT_DIR, `${role.key}.json`), 'utf8'),
  );
  lines.push(`### ${role.key}`, '');
  if (data.failed.length === 0) {
    lines.push('Aucun contrôle binaire en échec.', '');
  } else {
    for (const item of data.failed) {
      lines.push(`- **${item.id}** — ${item.title} (score ${item.score})`);
      for (const node of item.nodes ?? []) {
        lines.push(`  - \`${node.selector}\` — \`${node.snippet}\``);
        if (node.explanation) lines.push(`    ${node.explanation}`);
      }
    }
    lines.push('');
  }
}

await writeFile(REPORT, lines.join('\n'), 'utf8');
console.log(`\nRapport écrit : ${REPORT}`);
}
