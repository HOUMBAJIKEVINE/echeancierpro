/**
 * Services API des rapports et statistiques (dashboards).
 *
 * Fonctions de données partagées entre les dashboards :
 * vue d'ensemble, encaissements, répartition, compteurs, activité.
 * Toutes les statistiques proviennent de l'API Django (aucun calcul local
 * d'argent côté client).
 */

import api, { listOf } from './client';
import type {
  AuditLog,
  BreakdownReport,
  CollectionsReport,
  FinanceDashboard,
  OverviewReport,
} from './types';

/* ======================================================================
 *  Vue d'ensemble et rapports financiers
 * ==================================================================== */

/** Vue d'ensemble, éventuellement bornée à une année académique. */
export async function fetchOverview(yearId?: string): Promise<OverviewReport> {
  const { data } = await api.get('/reports/overview/', {
    params: yearId ? { year: yearId } : {},
  });
  return data as OverviewReport;
}

/** Encaissements validés par mois d'une année civile. */
export async function fetchYearCollections(
  year: number,
): Promise<CollectionsReport> {
  const { data } = await api.get('/reports/collections/', {
    params: { year },
  });
  return data as CollectionsReport;
}

/** Encaissements validés par jour sur une plage (max 366 jours). */
export async function fetchDayCollections(
  from: string,
  to: string,
): Promise<CollectionsReport> {
  const { data } = await api.get('/reports/collections/', {
    params: { from, to },
  });
  return data as CollectionsReport;
}

/** Tableau de bord financier (répartition des frais par statut). */
export async function fetchFinanceDashboard(): Promise<FinanceDashboard> {
  const { data } = await api.get('/finance/dashboard/');
  return data as FinanceDashboard;
}

/** Répartition financière par filière (ou autre dimension). */
export async function fetchProgramBreakdown(
  yearId?: string,
): Promise<BreakdownReport> {
  const { data } = await api.get('/reports/breakdown/', {
    params: { dimension: 'program', ...(yearId ? { year: yearId } : {}) },
  });
  return data as BreakdownReport;
}

/** Nombre total d'éléments d'une liste paginée (une seule page lue). */
export async function fetchCount(
  url: string,
  params: Record<string, string>,
): Promise<number> {
  const { data } = await api.get(url, { params: { ...params, page_size: 1 } });
  return listOf<unknown>(data).count;
}

/** Dernières actions du journal d'audit. */
export async function fetchRecentActivity(pageSize = 6): Promise<AuditLog[]> {
  const { data } = await api.get('/audit-logs/', {
    params: { page_size: pageSize },
  });
  return listOf<AuditLog>(data).results;
}

/* ======================================================================
 *  Période du graphique d'encaissements
 * ==================================================================== */

/** Granularité d'affichage des encaissements. */
export type PeriodMode = 'month' | 'quarter' | 'year';

/** Options du filtre de période (header des dashboards). */
export const PERIOD_MODES: { key: PeriodMode; label: string }[] = [
  { key: 'month', label: 'Mois' },
  { key: 'quarter', label: 'Trimestre' },
  { key: 'year', label: 'Année' },
];

/** Série d'encaissements prête à afficher (2 années comparées). */
export interface CollectionSeries {
  labels: string[];
  current: number[];
  previous: number[];
  currentName: string;
  previousName: string;
}

/** Complète un tableau de valeurs à la longueur attendue (zéros). */
function alignLength(values: number[], length: number): number[] {
  const out = values.slice(0, length);
  while (out.length < length) out.push(0);
  return out;
}

/** Plage ISO `[début, fin]` d'un mois civil. */
function monthRange(year: number, monthIndex: number): [string, string] {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  return [
    first.toISOString().slice(0, 10),
    last.toISOString().slice(0, 10),
  ];
}

/** Date ISO il y a `days` jours. */
function isoDaysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** Charge les deux séries d'encaissements selon la période choisie. */
export async function fetchCollectionSeries(
  mode: PeriodMode,
  calendarYear: number,
): Promise<CollectionSeries> {
  if (mode === 'year') {
    const [current, previous] = await Promise.all([
      fetchYearCollections(calendarYear),
      fetchYearCollections(calendarYear - 1),
    ]);
    const months = current.months ?? [];
    return {
      labels: months.map((item) => item.label),
      current: months.map((item) => item.amount),
      previous: alignLength(
        (previous.months ?? []).map((item) => item.amount),
        12,
      ),
      currentName: `Année ${calendarYear}`,
      previousName: `Année ${calendarYear - 1}`,
    };
  }

  if (mode === 'quarter') {
    // Fenêtre glissante de 90 jours, comparée à la même période -1 an.
    const [current, previous] = await Promise.all([
      fetchDayCollections(isoDaysAgo(89), isoDaysAgo(0)),
      fetchDayCollections(isoDaysAgo(454), isoDaysAgo(365)),
    ]);
    const days = current.days ?? [];
    return {
      labels: days.map((item) => item.label),
      current: days.map((item) => item.amount),
      previous: alignLength(
        (previous.days ?? []).map((item) => item.amount),
        days.length,
      ),
      currentName: '90 derniers jours',
      previousName: 'Même période -1 an',
    };
  }

  // Mois civil en cours, comparé au même mois de l'année précédente.
  const now = new Date();
  const [from, to] = monthRange(now.getFullYear(), now.getMonth());
  const [prevFrom, prevTo] = monthRange(now.getFullYear() - 1, now.getMonth());
  const [current, previous] = await Promise.all([
    fetchDayCollections(from, to),
    fetchDayCollections(prevFrom, prevTo),
  ]);
  const days = current.days ?? [];
  const monthLabel = new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
  }).format(now);

  return {
    labels: days.map((item) => item.label),
    current: days.map((item) => item.amount),
    previous: alignLength(
      (previous.days ?? []).map((item) => item.amount),
      days.length,
    ),
    currentName: monthLabel,
    previousName: `${monthLabel} -1 an`,
  };
}
