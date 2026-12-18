import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Démonte le DOM React entre chaque test (isolation des rendus).
afterEach(() => {
  cleanup();
});
