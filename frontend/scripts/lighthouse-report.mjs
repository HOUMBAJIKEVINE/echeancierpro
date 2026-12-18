import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Assemble le rapport Lighthouse à partir des JSON produits par
 * `scripts/lighthouse.mjs` (un fichier par rôle).
 *
 *   node scripts/lighthouse-report.mjs
 */

const DIR = path.resolve('..', 'docs', 'audit', 'lighthouse');
const OUT = path.resolve('..', 'docs', 'audit', 'lighthouse-report.md');

const ROLES = [
  'directeur',
  'comptable',
  'parent',
  'superadmin',
  'scolarite',
  'etudiant',
];

const results = [];
for (const role of ROLES) {
  const data = JSON.parse(await readFile(path.join(DIR, `${role}.json`), 'utf8'));
  results.push({ role, ...data });
}

const lines = [
  '# ÉchéancierPro — Audit Lighthouse (desktop)',
  '',
  `- **Date** : ${new Date().toLocaleDateString('fr-FR')}`,
  '- **Méthode** : Lighthouse 13.8, Chrome headless, viewport 1440 × 900,',
  '  session authentifiée réelle par rôle (jetons JWT injectés dans localStorage),',
  '  catégories accessibilité et bonnes pratiques.',
  '- **Page auditée** : `/` (tableau de bord du rôle).',
  '',
  '| Rôle | Accessibilité | Bonnes pratiques |',
  '|---|---:|---:|',
  ...results.map((r) => `| ${r.role} | ${r.scores.accessibility} | ${r.scores.bestPractices} |`),
  '',
  '## Détail des contrôles échoués',
  '',
];

for (const result of results) {
  lines.push(`### ${result.role}`, '');
  if (result.failed.length === 0) {
    lines.push('Aucun contrôle en échec.', '');
    continue;
  }
  for (const item of result.failed) {
    lines.push(`- **${item.id}** — ${item.title} (score ${item.score})`);
    for (const node of item.nodes ?? []) {
      lines.push(`  - \`${node.selector}\` — \`${node.snippet}\``);
      if (node.explanation) lines.push(`    ${node.explanation}`);
    }
  }
  lines.push('');
}

await writeFile(OUT, lines.join('\n'), 'utf8');
console.log(`Rapport écrit : ${OUT}`);
