import { describe, expect, it } from 'vitest';

import { resolveNotificationLink } from './notifications';

describe('resolveNotificationLink', () => {
  it('traduit les anciennes routes serveur vers les routes front', () => {
    expect(resolveNotificationLink('/payments')).toBe('/paiements');
    expect(resolveNotificationLink('/schedules')).toBe('/echanciers');
    expect(resolveNotificationLink('/enrollments')).toBe('/inscriptions');
    expect(resolveNotificationLink('/finances')).toBe('/frais');
    expect(resolveNotificationLink('/students')).toBe('/etudiants');
    expect(resolveNotificationLink('/card')).toBe('/carte');
  });

  it('conserve un chemin imbriqué après la traduction', () => {
    expect(resolveNotificationLink('/payments/42')).toBe('/paiements/42');
    expect(resolveNotificationLink('/finances/12/detail')).toBe(
      '/frais/12/detail',
    );
  });

  it('laisse intactes les routes déjà connues du front', () => {
    expect(resolveNotificationLink('/frais')).toBe('/frais');
    expect(resolveNotificationLink('/notifications')).toBe('/notifications');
    expect(resolveNotificationLink('/inconnu/xyz')).toBe('/inconnu/xyz');
  });

  it('renvoie null pour un lien vide, nul ou indéfini', () => {
    expect(resolveNotificationLink('')).toBeNull();
    expect(resolveNotificationLink('   ')).toBeNull();
    expect(resolveNotificationLink(null)).toBeNull();
    expect(resolveNotificationLink(undefined)).toBeNull();
  });
});
