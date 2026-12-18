import { defineConfig, devices } from '@playwright/test';

/**
 * Configuration Playwright (E2E) — ÉchéancierPro.
 *
 * Prérequis : dépendances installées (`npm install`) et Chrome disponible
 * (canal `chrome`). Les deux serveurs sont démarrés automatiquement s'ils
 * ne tournent pas déjà :
 * - backend Django sur 127.0.0.1:8000 avec la base SQLite de démo ;
 * - frontend Vite sur le port 5174.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5174',
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    // Les artefacts d'échec sont désactivés : le volume de travail verrouille
    // parfois les fichiers de trace (EBUSY), ce qui interrompt le test lui-même.
    trace: 'off',
    screenshot: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chrome',
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: [
    {
      command: 'venv\\Scripts\\python.exe manage.py runserver 127.0.0.1:8000 --noreload',
      cwd: '../backend',
      env: { ...process.env, USE_SQLITE: 'True' },
      url: 'http://127.0.0.1:8000/admin/login/',
      // Playwright démarre et arrête lui-même Django pour garantir un backend
      // disponible pendant toute la durée de la suite.
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: 'npm run dev -- --port 5174 --strictPort',
      url: 'http://localhost:5174',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
