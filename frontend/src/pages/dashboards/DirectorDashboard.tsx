import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CircleDollarSign,
  Percent,
  ReceiptText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';

import type { ApiError } from '../../api/client';
import {
  fetchCollectionSeries,
  fetchCount,
  fetchFinanceDashboard,
  fetchOverview,
  fetchProgramBreakdown,
  fetchRecentActivity,
  PERIOD_MODES,
  type CollectionSeries,
  type PeriodMode,
} from '../../api/reports';
import type {
  AcademicYear,
  BreakdownItem,
  FeeStatus,
  FinanceDashboard,
} from '../../api/types';
import PageHeader from '../../components/PageHeader';
import EchartCard from '../../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../../components/charts/useEcharts';
import AcademicYearSelect, {
  fetchAcademicYears,
} from '../../components/layout/AcademicYearSelect';
import ActivityTimeline from '../../components/dashboard/ActivityTimeline';
import { toTimelineEntry } from '../../components/dashboard/auditTimeline';
import AlertList, { type AlertItem } from '../../components/dashboard/AlertList';
import KpiCard from '../../components/dashboard/KpiCard';
import SectionTitle from '../../components/dashboard/SectionTitle';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { cn } from '../../lib/cn';

/* ======================================================================
 *  Formatage
 * ==================================================================== */

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;
const compactFcfa = (amount: number) =>
  `${nf.format(Math.round((amount || 0) / 1000))} k`;

/** Année civile courante (calculée une fois au chargement du module). */
const CURRENT_YEAR = new Date().getFullYear();

/** Liste d'années vide partagée (évite une référence nouvelle à chaque rendu). */
const EMPTY_YEARS: AcademicYear[] = [];

/** Message lisible à partir d'une erreur API normalisée. */
function toErrorMessage(error: unknown): string {
  const apiError = error as ApiError;
  return apiError.apiDetail ?? 'Impossible de charger les données.';
}

/* ======================================================================
 *  Libellés et couleurs des statuts de frais
 * ==================================================================== */

const FEE_LABELS: Record<FeeStatus, string> = {
  PAID: 'Soldé',
  PARTIAL: 'Partiel',
  PENDING: 'En attente',
  CANCELLED: 'Annulé',
};

const FEE_COLORS: Record<FeeStatus, string> = {
  PAID: '#16A34A',
  PARTIAL: '#F47B20',
  PENDING: '#737373',
  CANCELLED: '#E5E7EB',
};

/* ======================================================================
 *  Données (fetchers partagés : src/api/reports.ts)
 * ==================================================================== */

/* ======================================================================
 *  Construction des graphiques
 * ==================================================================== */

type Palette = ReturnType<typeof useChartPalette>;

/** Courbes en aires : année en cours vs année précédente. */
function buildAreaOption(
  series: CollectionSeries,
  palette: Palette,
): EChartsOption {
  return {
    color: [CHART_COLORS.orange, '#A3A3A3'],
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    legend: {
      data: [series.currentName, series.previousName],
      bottom: 0,
      icon: 'roundRect',
      textStyle: { color: palette.text },
    },
    grid: { left: 8, right: 16, top: 16, bottom: 36, containLabel: true },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: series.labels,
      axisLine: { lineStyle: { color: palette.axisLine } },
      axisLabel: { color: palette.text },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: palette.splitLine } },
      axisLabel: { color: palette.text, formatter: (v) => compactFcfa(Number(v)) },
    },
    series: [
      {
        name: series.currentName,
        type: 'line',
        smooth: true,
        symbol: 'none',
        areaStyle: { opacity: 0.18 },
        data: series.current,
      },
      {
        name: series.previousName,
        type: 'line',
        smooth: true,
        symbol: 'none',
        areaStyle: { opacity: 0.08 },
        data: series.previous,
      },
    ],
  };
}

/** Donut : montants des frais par statut. */
function buildDonutOption(
  finance: FinanceDashboard,
  palette: Palette,
): EChartsOption {
  const entries = (Object.keys(FEE_LABELS) as FeeStatus[])
    .map((status) => ({
      status,
      value: finance.fees_by_status_amount[status] ?? 0,
    }))
    .filter((item) => item.value > 0);

  return {
    tooltip: {
      trigger: 'item',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    legend: {
      bottom: 0,
      icon: 'circle',
      textStyle: { color: palette.text },
    },
    series: [
      {
        type: 'pie',
        radius: ['52%', '74%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
        label: { show: false },
        data: entries.map((item) => ({
          name: FEE_LABELS[item.status],
          value: item.value,
          itemStyle: { color: FEE_COLORS[item.status] },
        })),
      },
    ],
  };
}

/** Barres horizontales empilées : encaissé + reste par filière. */
function buildProgramBarOption(
  items: BreakdownItem[],
  palette: Palette,
): EChartsOption {
  const rows = [...items].sort((a, b) => a.paid - b.paid);

  return {
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    legend: {
      data: ['Encaissé', 'Reste à recouvrer'],
      bottom: 0,
      icon: 'roundRect',
      textStyle: { color: palette.text },
    },
    grid: { left: 8, right: 24, top: 8, bottom: 40, containLabel: true },
    xAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: palette.splitLine } },
      axisLabel: { color: palette.text, formatter: (v) => compactFcfa(Number(v)) },
    },
    yAxis: {
      type: 'category',
      data: rows.map((row) => row.label),
      axisLine: { lineStyle: { color: palette.axisLine } },
      axisLabel: { color: palette.text },
    },
    series: [
      {
        name: 'Encaissé',
        type: 'bar',
        stack: 'total',
        barMaxWidth: 18,
        itemStyle: { color: CHART_COLORS.orange },
        data: rows.map((row) => row.paid),
      },
      {
        name: 'Reste à recouvrer',
        type: 'bar',
        stack: 'total',
        barMaxWidth: 18,
        itemStyle: { color: CHART_COLORS.neutral },
        data: rows.map((row) => row.remaining),
      },
    ],
  };
}

/* ======================================================================
 *  Activité récente (conversion partagée : auditTimeline.ts)
 * ==================================================================== */

/* ======================================================================
 *  Variations année N-1
 * ==================================================================== */

/** Variation en % entre deux valeurs, ou null (donnée absente). */
function variationPercent(
  current?: number,
  previous?: number | null,
): number | null {
  if (
    typeof current !== 'number' ||
    typeof previous !== 'number' ||
    previous === 0
  ) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 100);
}

/** Ligne d'indice : variation affichée en vert / rouge. */
function variationHint(
  current?: number,
  previous?: number | null,
): ReactNode {
  const pct = variationPercent(current, previous);
  if (pct === null) return null;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-medium',
        pct >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]',
      )}
    >
      {pct >= 0 ? (
        <ArrowUpRight size={12} aria-hidden="true" />
      ) : (
        <ArrowDownRight size={12} aria-hidden="true" />
      )}
      {pct >= 0 ? '+' : ''}
      {pct} % vs année N-1
    </span>
  );
}

/* ======================================================================
 *  Dashboard Directeur
 * ==================================================================== */

/**
 * Espace de pilotage du Directeur (section A à E du document
 * de conception UI/UX) :
 * - A : indicateurs cliquables avec variation sur l'année N-1 ;
 * - B : encaissements en aires (2 années, fil mois / trimestre / année) ;
 * - C : état des frais (donut) + actions prioritaires ;
 * - D : répartition par filière (barres horizontales + tableau) ;
 * - E : activité récente (journal d'audit).
 *
 * Toutes les données proviennent du serveur (aucune valeur simulée) ;
 * chaque indicateur renvoie vers sa page de détail.
 */
export default function DirectorDashboard() {
  const navigate = useNavigate();
  const palette = useChartPalette();

  const [yearId, setYearId] = useState('');
  const [mode, setMode] = useState<PeriodMode>('month');

  // Années académiques : cache partagé avec le sélecteur du header.
  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: fetchAcademicYears,
    staleTime: 5 * 60 * 1000,
  });
  const years = yearsQuery.data ?? EMPTY_YEARS;

  // Année civile correspondant à l'année académique sélectionnée.
  const calendarYear = useMemo(() => {
    const selected = years.find((year) => year.id === yearId);
    if (!selected) return CURRENT_YEAR;
    return Number(selected.start_date.slice(0, 4)) || CURRENT_YEAR;
  }, [years, yearId]);

  // Année académique précédente (pour les variations N-1).
  const previousYearId = useMemo(() => {
    if (!yearId) return undefined;
    const sorted = [...years].sort((a, b) =>
      a.start_date.localeCompare(b.start_date),
    );
    const index = sorted.findIndex((year) => year.id === yearId);
    return index > 0 ? sorted[index - 1].id : undefined;
  }, [years, yearId]);

  /* --- A : indicateurs clés ------------------------------------------ */

  const overviewQuery = useQuery({
    queryKey: ['overview', yearId],
    queryFn: () => fetchOverview(yearId || undefined),
  });

  const previousOverviewQuery = useQuery({
    queryKey: ['overview', previousYearId],
    queryFn: () => fetchOverview(previousYearId),
    enabled: Boolean(previousYearId),
  });

  /* --- B : encaissements --------------------------------------------- */

  const collectionsQuery = useQuery({
    queryKey: ['collections', mode, calendarYear],
    queryFn: () => fetchCollectionSeries(mode, calendarYear),
    staleTime: 60 * 1000,
  });

  /* --- C : état des frais + alertes ----------------------------------- */

  const financeQuery = useQuery({
    queryKey: ['finance-dashboard'],
    queryFn: fetchFinanceDashboard,
  });

  const pendingSchedulesQuery = useQuery({
    queryKey: ['alerts', 'schedules-pending'],
    queryFn: () => fetchCount('/schedules/', { status: 'PENDING' }),
  });
  const registeredPaymentsQuery = useQuery({
    queryKey: ['alerts', 'payments-registered'],
    queryFn: () => fetchCount('/payments/', { status: 'REGISTERED' }),
  });
  const overdueQuery = useQuery({
    queryKey: ['alerts', 'installments-overdue'],
    queryFn: () =>
      fetchCount('/schedules/installments/', { overdue: 'true' }),
  });

  /* --- D : répartition par filière ------------------------------------ */

  const breakdownQuery = useQuery({
    queryKey: ['breakdown', 'program', yearId],
    queryFn: () => fetchProgramBreakdown(yearId || undefined),
  });

  /* --- E : activité récente ------------------------------------------- */

  const activityQuery = useQuery({
    queryKey: ['audit-logs', 'recent'],
    queryFn: () => fetchRecentActivity(6),
  });

  /* --- Assemblage ----------------------------------------------------- */

  const overview = overviewQuery.data;
  const previousOverview = previousOverviewQuery.data;

  // Options de graphiques mémorisées : ECharts n'est reconfiguré
  // que si les données ou le mode clair/sombre changent.
  const areaOption = useMemo(
    () =>
      collectionsQuery.data
        ? buildAreaOption(collectionsQuery.data, palette)
        : {},
    [collectionsQuery.data, palette],
  );
  const donutOption = useMemo(
    () =>
      financeQuery.data ? buildDonutOption(financeQuery.data, palette) : {},
    [financeQuery.data, palette],
  );
  const programBarOption = useMemo(() => {
    const items = breakdownQuery.data?.results ?? [];
    return items.length > 0 ? buildProgramBarOption(items, palette) : {};
  }, [breakdownQuery.data, palette]);

  const alertsLoading =
    pendingSchedulesQuery.isLoading ||
    registeredPaymentsQuery.isLoading ||
    overdueQuery.isLoading;
  const alertsError = pendingSchedulesQuery.isError
    ? toErrorMessage(pendingSchedulesQuery.error)
    : registeredPaymentsQuery.isError
      ? toErrorMessage(registeredPaymentsQuery.error)
      : overdueQuery.isError
        ? toErrorMessage(overdueQuery.error)
        : null;

  const alertCounts = [
    {
      id: 'schedules',
      icon: CalendarClock,
      tone: 'warning' as const,
      count: pendingSchedulesQuery.data ?? 0,
      title: (count: number) =>
        `${count} échéancier(s) en attente d'approbation`,
      description: 'À valider pour débloquer les tranches',
      to: '/echanciers',
    },
    {
      id: 'payments',
      icon: ReceiptText,
      tone: 'info' as const,
      count: registeredPaymentsQuery.data ?? 0,
      title: (count: number) =>
        `${count} paiement(s) en attente de validation`,
      description: 'Enregistrés par la comptabilité',
      to: '/paiements',
    },
    {
      id: 'overdue',
      icon: AlertTriangle,
      tone: 'danger' as const,
      count: overdueQuery.data ?? 0,
      title: (count: number) => `${count} tranche(s) en retard de paiement`,
      description: 'Suivi des impayés',
      to: '/echanciers',
    },
  ];

  // Seules les alertes non nulles sont affichées (0 = rien à signaler).
  const alerts: AlertItem[] = alertCounts
    .filter((item) => item.count > 0)
    .map((item) => ({
      id: item.id,
      icon: item.icon,
      tone: item.tone,
      title: item.title(item.count),
      description: item.description,
      to: item.to,
    }));

  const breakdownItems = breakdownQuery.data?.results ?? [];
  const activityEntries = (activityQuery.data ?? []).map(toTimelineEntry);

  // Filtre de période du graphique d'encaissements (header, cf. maquette).
  const periodFilter = (
    <div
      className="flex rounded-lg border border-ink-200 p-0.5"
      role="group"
      aria-label="Période affichée"
    >
      {PERIOD_MODES.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => setMode(item.key)}
          aria-pressed={mode === item.key}
          className={cn(
            'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
            mode === item.key
              ? 'bg-brand-500 text-night-900'
              : 'text-ink-500 hover:text-ink-950',
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="dash-palette min-h-[80vh] space-y-8 bg-canvas">
      <PageHeader
        title="Tableau de bord analytique"
        description="Vue globale de la performance de l'établissement."
        actions={
          <>
            <AcademicYearSelect value={yearId} onChange={setYearId} />
            {periodFilter}
          </>
        }
      />

      {/* A : indicateurs clés */}
      <section>
        <SectionTitle
          title="Indicateurs clés"
          description="Cliquez sur un indicateur pour ouvrir sa page de détail."
        />
        {overviewQuery.isLoading ? (
          <LoadingState label="Chargement des indicateurs…" />
        ) : overviewQuery.isError || !overview ? (
          <ErrorState
            message={toErrorMessage(overviewQuery.error)}
            onRetry={() => overviewQuery.refetch()}
          />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                label="Étudiants inscrits"
                value={nf.format(overview.students_active)}
                hint={variationHint(
                  overview.students_active,
                  previousOverview?.students_active,
                )}
                icon={Users}
                onClick={() => navigate('/etudiants')}
              />
              <KpiCard
                label="Montant attendu"
                value={fcfa(overview.total_due)}
                hint={variationHint(
                  overview.total_due,
                  previousOverview?.total_due,
                )}
                icon={Wallet}
                onClick={() => navigate('/frais')}
              />
              <KpiCard
                label="Montant encaissé"
                value={fcfa(overview.total_paid)}
                hint={variationHint(
                  overview.total_paid,
                  previousOverview?.total_paid,
                )}
                icon={CircleDollarSign}
                tone="accent"
                onClick={() => navigate('/paiements')}
              />
              <KpiCard
                label="Reste à recouvrer"
                value={fcfa(overview.total_remaining)}
                hint={variationHint(
                  overview.total_remaining,
                  previousOverview?.total_remaining,
                )}
                icon={TrendingUp}
                onClick={() => navigate('/rapports')}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <KpiCard
                label="Taux de recouvrement global"
                value={`${overview.payment_percent} %`}
                hint={`${fcfa(overview.total_paid)} encaissés sur ${fcfa(overview.total_due)}`}
                icon={Percent}
                progress={overview.payment_percent}
                onClick={() => navigate('/rapports')}
              />
              <KpiCard
                label="Demandes d'échéanciers en attente"
                value={nf.format(overview.schedules_pending)}
                hint="Approbation du directeur requise"
                icon={CalendarClock}
                tone={overview.schedules_pending > 0 ? 'danger' : 'default'}
                onClick={() => navigate('/echanciers')}
              />
            </div>
          </div>
        )}
      </section>

      {/* B : encaissements */}
      <section>
        <SectionTitle
          title="Encaissements"
          description="Montants validés, année en cours comparée à la précédente."
        />
        <EchartCard
          title="Évolution des encaissements"
          option={areaOption}
          height={300}
          loading={collectionsQuery.isLoading}
          error={
            collectionsQuery.isError
              ? toErrorMessage(collectionsQuery.error)
              : null
          }
          onRetry={() => collectionsQuery.refetch()}
          emptyLabel="Aucun encaissement validé sur la période."
        />
      </section>

      {/* C : état des frais + actions prioritaires */}
      <section className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <div>
          <SectionTitle
            title="État des frais"
            description="Montants des frais par statut (toutes années)."
          />
          <EchartCard
            title="Répartition des frais"
            option={donutOption}
            height={280}
            loading={financeQuery.isLoading}
            error={
              financeQuery.isError
                ? toErrorMessage(financeQuery.error)
                : null
            }
            onRetry={() => financeQuery.refetch()}
            emptyLabel="Aucun frais enregistré."
          />
        </div>
        <div>
          <SectionTitle
            title="Actions prioritaires"
            description="Éléments en attente d'une décision."
          />
          <AlertList
            title="À traiter"
            items={alerts}
            loading={alertsLoading}
            error={alertsError}
            onRetry={() => {
              pendingSchedulesQuery.refetch();
              registeredPaymentsQuery.refetch();
              overdueQuery.refetch();
            }}
            onNavigate={(to) => navigate(to)}
            emptyLabel="Aucune action prioritaire en ce moment."
            className="h-full"
          />
        </div>
      </section>

      {/* D : répartition par filière */}
      <section>
        <SectionTitle
          title="Répartition par filière"
          description="Encaissé et reste à recouvrer, avec l'effectif étudiant."
        />
        <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <EchartCard
            title="Encaissé vs reste par filière"
            option={programBarOption}
            height={Math.max(220, breakdownItems.length * 56 + 80)}
            loading={breakdownQuery.isLoading}
            error={
              breakdownQuery.isError
                ? toErrorMessage(breakdownQuery.error)
                : null
            }
            onRetry={() => breakdownQuery.refetch()}
            emptyLabel="Aucune inscription sur cette période."
          />
          <Card>
            <CardHeader>
              <CardTitle>Détail par filière</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {breakdownItems.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-ink-500">
                  Aucune donnée à afficher.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-ink-200 text-left text-xs uppercase tracking-wide text-ink-500">
                        <th className="px-5 py-3 font-medium">Filière</th>
                        <th className="px-5 py-3 text-right font-medium">
                          Effectif
                        </th>
                        <th className="px-5 py-3 text-right font-medium">
                          Encaissé
                        </th>
                        <th className="px-5 py-3 text-right font-medium">
                          Reste
                        </th>
                        <th className="px-5 py-3 text-right font-medium">
                          Recouvrement
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-200">
                      {breakdownItems.map((item) => (
                        <tr
                          key={item.label}
                          className="transition-colors hover:bg-ink-50"
                        >
                          <td className="px-5 py-3 font-medium text-ink-950">
                            {item.label}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-ink-700">
                            {nf.format(item.students)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-ink-700">
                            {fcfa(item.paid)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-ink-700">
                            {fcfa(item.remaining)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-xs font-medium',
                                item.percent >= 80
                                  ? 'bg-tint-success text-tint-success-fg'
                                  : item.percent >= 50
                                    ? 'bg-tint-orange text-tint-orange-fg'
                                    : 'bg-tint-neutral text-tint-neutral-fg',
                              )}
                            >
                              {Math.round(item.percent)} %
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* E : activité récente */}
      <section>
        <SectionTitle
          title="Activité récente"
          description="Dernières actions enregistrées dans le journal d'audit."
        />
        <ActivityTimeline
          title="Journal d'audit"
          entries={activityEntries}
          loading={activityQuery.isLoading}
          error={
            activityQuery.isError
              ? toErrorMessage(activityQuery.error)
              : null
          }
          onRetry={() => activityQuery.refetch()}
          emptyLabel="Aucune action enregistrée."
        />
      </section>
    </div>
  );
}
