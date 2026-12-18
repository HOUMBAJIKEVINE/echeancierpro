/**
 * Services API du dashboard Administrateur.
 *
 * Supervision des comptes, état réel des services (health) et
 * journal d'audit : aucune donnée n'est produite côté client.
 */

import api, { listOf, type PaginatedList } from './client';
import type { AccountsStats, AuthUser, HealthReport } from './types';

/** Statistiques de supervision (`/accounts/users/stats/`). */
export async function fetchAccountsStats(): Promise<AccountsStats> {
  const { data } = await api.get('/accounts/users/stats/');
  return data as AccountsStats;
}

/** Filtres de la liste des comptes (rôles et statut réels serveur). */
export interface UsersQuery {
  search?: string;
  role?: string;
  is_active?: 'true' | 'false';
  page?: number;
  page_size?: number;
}

/** Charge une page de comptes (tri serveur : e-mail croissant). */
export async function fetchUsers(
  query: UsersQuery,
): Promise<PaginatedList<AuthUser>> {
  const params = Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== '' && value),
  );
  const { data } = await api.get('/accounts/users/', { params });
  return listOf<AuthUser>(data);
}

/**
 * État des services (`/health/`) : chaque service est mesuré par
 * le serveur à l'appel (jamais déclaré « opérationnel » ici).
 */
export async function fetchHealth(): Promise<HealthReport> {
  const { data } = await api.get('/health/');
  return data as HealthReport;
}
