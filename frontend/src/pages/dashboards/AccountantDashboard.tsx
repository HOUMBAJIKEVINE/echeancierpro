import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  HandCoins,
  ReceiptText,
  Wallet,
} from 'lucide-react';

import type { ApiError } from '../../api/client';
import {
  fetchCount,
  fetchDayCollections,
  fetchOverview,
  fetchYearCollections,
} from '../../api/reports';
import type { CollectionsReport } from '../../api/types';
import PageHeader from '../../components/PageHeader';
import EchartCard from '../../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../../components/charts/useEcharts';
import AcademicYearSelect from '../../components/layout/AcademicYearSelect';
import KpiCard from '../../components/dashboard/KpiCard';
import SectionTitle from '../../components/dashboard/SectionTitle';
import PaymentsTable from '../../components/comptable/PaymentsTable';
import DueDatesTable from '../../components/comptable/DueDatesTable';
import StudentFinanceSearch from '../../components/comptable/StudentFinanceSearch';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { cn } from '../../lib/cn';

/* ======================================================================
 *  Formatage
 * ==================================================================== */

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;
const compactFcfa = (amount: number) =>
  `${nf.format(Math.round((amount || 0) / 1000))} k`;

/** Message lisible à partir d'une erreur API normalisée. */
function toErrorMessage(error: unknown): string {
  const apiError = error as ApiError;
  return apiError.apiDetail ?? 'Impossible de charger les données.';
}

/** Date ISO d'aujourd'hui (UTC). */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Premier jour du mois courant en ISO. */
function monthStartIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1))
    .toISOString()
    .slice(0, 10);
}

/** Moyens de paiement : couleurs stables par clé serveur. */
const METHOD_COLORS: Record<string, string> = {
  CASH: CHART_COLORS.orange,
  BANK_TRANSFER: '#0F172A',
  MOBILE_MONEY: '#16A34A',
  CHEQUE: '#FF9A45',
  OTHER: '#A3A3A3',
};

/** Période du graphique en barres (jour / mois). */
type BarMode = 'day' | 'month';

const BAR_MODES: { key: BarMode; label: string }[] = [
  { key: 'day', label: 'Par jour' },
  { key: 'month', label: 'Par mois' },
];

/* ======================================================================
 *  Construction des graphiques
 * ==================================================================== */

type Palette = ReturnType<typeof useChartPalette>;

/** Barres : encaissements validés par jour ou par mois. */
function buildBarOption(
  report: CollectionsReport,
  mode: BarMode,
  palette: Palette,
): EChartsOption {
  const points =
    mode === 'day' ? report.days ?? [] : report.months ?? [];

  return {
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    grid: { left: 8, right: 16, top: 16, bottom: 24, containLabel: true },
    xAxis: {
      type: 'category',
      data: points.map((item) => item.label),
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
        name: 'Encaissé',
        type: 'bar',
        barMaxWidth: 22,
        itemStyle: { color: CHART_COLORS.orange, borderRadius: [3, 3, 0, 0] },
        data: points.map((item) => item.amount),
      },
    ],
  };
}

/** Donut : répartition par moyen de paiement (moyens réels du système). */
function buildMethodDonutOption(
  report: CollectionsReport,
  palette: Palette,
): EChartsOption {
  const entries = Object.entries(report.by_method ?? {})
    .filter(([, item]) => item.amount > 0)
    .sort((a, b) => b[1].amount - a[1].amount);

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
        data: entries.map(([key, item]) => ({
          name: item.label,
          value: item.amount,
          itemStyle: { color: METHOD_COLORS[key] ?? CHART_COLORS.neutral },
        })),
      },
    ],
  };
}

/* ======================================================================
 *  Dashboard Comptable
 * ==================================================================== */

/**
 * Espace de travail financier du Comptable (sections A à E du
 * document de conception UI/UX) :
 * - A : KPI du jour / du mois / de l'année + 3 compteurs ;
 * - B : barres d'encaissements (jour ou mois) + donut des moyens ;
 * - C : tableau des paiements (recherche, filtres, pagination) ;
 * - D : échéances en retard / à venir ;
 * - E : recherche rapide d'étudiant → fiche financière.
 *
 * Lecture seule : les paiements proviennent de l'ISGG, la
 * validation reste une action dédiée (page Paiements).
 */
export default function AccountantDashboard() {
  const navigate = useNavigate();
  const palette = useChartPalette();

  const [yearId, setYearId] = useState('');
  const [barMode, setBarMode] = useState<BarMode>('day');

  const today = todayIso();
  const monthStart = monthStartIso();

  /* --- A : indicateurs financiers ------------------------------------- */

  const overviewQuery = useQuery({
    queryKey: ['overview', yearId],
    queryFn: () => fetchOverview(yearId || undefined),
  });

  const dayCollectionsQuery = useQuery({
    queryKey: ['collections', 'day', today],
    queryFn: () => fetchDayCollections(today, today),
    staleTime: 60 * 1000,
  });

  const monthCollectionsQuery = useQuery({
    queryKey: ['collections', 'month', monthStart],
    queryFn: () => fetchDayCollections(monthStart, today),
    staleTime: 60 * 1000,
  });

  const validatedCountQuery = useQuery({
    queryKey: ['count', 'payments-validated'],
    queryFn: () => fetchCount('/payments/', { status: 'VALIDATED' }),
  });

  const overdueCountQuery = useQuery({
    queryKey: ['count', 'installments-overdue'],
    queryFn: () => fetchCount('/schedules/installments/', { overdue: 'true' }),
  });

  // Échéances à venir : tranches non soldées avec date ≥ aujourd'hui.
  const upcomingPendingQuery = useQuery({
    queryKey: ['count', 'installments-upcoming', 'pending'],
    queryFn: () =>
      fetchCount('/schedules/installments/', {
        due_after: today,
        status: 'PENDING',
      }),
  });
  const upcomingPartialQuery = useQuery({
    queryKey: ['count', 'installments-upcoming', 'partial'],
    queryFn: () =>
      fetchCount('/schedules/installments/', {
        due_after: today,
        status: 'PARTIAL',
      }),
  });

  /* --- B : activité financière ---------------------------------------- */

  const collectionsQuery = useQuery({
    queryKey: ['collections', 'chart', barMode],
    queryFn: () =>
      barMode === 'day'
        ? fetchDayCollections(
            new Date(Date.now() - 29 * 86400000)
              .toISOString()
              .slice(0, 10),
            today,
          )
        : fetchYearCollections(new Date().getFullYear()),
    staleTime: 60 * 1000,
  });

  /* --- Assemblage ----------------------------------------------------- */

  const overview = overviewQuery.data;
  const dayTotal = dayCollectionsQuery.data?.total ?? 0;
  const monthTotal = monthCollectionsQuery.data?.total ?? 0;
  const upcomingCount =
    (upcomingPendingQuery.data ?? 0) + (upcomingPartialQuery.data ?? 0);

  const barOption = useMemo(
    () =>
      collectionsQuery.data
        ? buildBarOption(collectionsQuery.data, barMode, palette)
        : {},
    [collectionsQuery.data, barMode, palette],
  );
  const donutOption = useMemo(
    () =>
      collectionsQuery.data
        ? buildMethodDonutOption(collectionsQuery.data, palette)
        : {},
    [collectionsQuery.data, palette],
  );

  const kpiLoading =
    overviewQuery.isLoading ||
    dayCollectionsQuery.isLoading ||
    monthCollectionsQuery.isLoading;
  const kpiError = overviewQuery.isError
    ? toErrorMessage(overviewQuery.error)
    : dayCollectionsQuery.isError
      ? toErrorMessage(dayCollectionsQuery.error)
      : monthCollectionsQuery.isError
        ? toErrorMessage(monthCollectionsQuery.error)
        : null;

  // Filtre de période du graphique (header, cf. maquette).
  const periodFilter = (
    <div
      className="flex rounded-lg border border-ink-200 p-0.5"
      role="group"
      aria-label="Granularité affichée"
    >
      {BAR_MODES.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => setBarMode(item.key)}
          aria-pressed={barMode === item.key}
          className={cn(
            'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
            barMode === item.key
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
        title="Tableau de bord financier"
        description="Suivi des encaissements et des obligations financières."
        actions={
          <>
            <AcademicYearSelect value={yearId} onChange={setYearId} />
            {periodFilter}
          </>
        }
      />

      {/* A : KPI financiers */}
      <section>
        <SectionTitle
          title="Indicateurs financiers"
          description="Cliquez sur un indicateur pour ouvrir sa page de détail."
        />
        {kpiLoading ? (
          <LoadingState label="Chargement des indicateurs…" />
        ) : kpiError ? (
          <ErrorState
            message={kpiError}
            onRetry={() => {
              overviewQuery.refetch();
              dayCollectionsQuery.refetch();
              monthCollectionsQuery.refetch();
            }}
          />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                label="Encaissements du jour"
                value={fcfa(dayTotal)}
                hint={`${nf.format(
                  dayCollectionsQuery.data?.days?.[0]?.count ?? 0,
                )} paiement(s) validé(s)`}
                icon={CircleDollarSign}
                tone="accent"
                onClick={() => navigate('/paiements')}
              />
              <KpiCard
                label="Encaissements du mois"
                value={fcfa(monthTotal)}
                hint="Depuis le 1er du mois"
                icon={HandCoins}
                onClick={() => navigate('/rapports')}
              />
              <KpiCard
                label="Total encaissé (année académique)"
                value={fcfa(overview?.total_paid ?? 0)}
                hint={`Sur ${fcfa(overview?.total_due ?? 0)} attendus`}
                icon={Wallet}
                onClick={() => navigate('/rapports')}
              />
              <KpiCard
                label="Solde restant à recouvrer"
                value={fcfa(overview?.total_remaining ?? 0)}
                hint={`${overview?.payment_percent ?? 0} % recouvré`}
                icon={ReceiptText}
                onClick={() => navigate('/echanciers')}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <KpiCard
                label="Paiements confirmés"
                value={nf.format(validatedCountQuery.data ?? 0)}
                hint="Statut « Validé » côté serveur"
                icon={CheckCircle2}
                tone="success"
                onClick={() => navigate('/paiements')}
              />
              <KpiCard
                label="Échéances en retard"
                value={nf.format(overdueCountQuery.data ?? 0)}
                hint="Date limite dépassée, non soldée"
                icon={AlertTriangle}
                tone={overdueCountQuery.data ? 'danger' : 'default'}
                onClick={() => navigate('/echanciers')}
              />
              <KpiCard
                label="Échéances à venir"
                value={nf.format(upcomingCount)}
                hint="Tranches non soldées à échoir"
                icon={CalendarClock}
                onClick={() => navigate('/echanciers')}
              />
            </div>
          </div>
        )}
      </section>

      {/* B : activité financière */}
      <section className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <div>
          <SectionTitle
            title="Encaissements"
            description="Montants validés, par jour ou par mois."
          />
          <EchartCard
            title="Évolution des encaissements"
            option={barOption}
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
        </div>
        <div>
          <SectionTitle
            title="Moyens de paiement"
            description="Répartition des encaissements par moyen constaté."
          />
          <EchartCard
            title="Répartition par moyen"
            option={donutOption}
            height={300}
            loading={collectionsQuery.isLoading}
            error={
              collectionsQuery.isError
                ? toErrorMessage(collectionsQuery.error)
                : null
            }
            onRetry={() => collectionsQuery.refetch()}
            emptyLabel="Aucun encaissement sur la période."
          />
        </div>
      </section>

      {/* C : tableau des paiements */}
      <section>
        <SectionTitle
          title="Derniers paiements"
          description="Recherche, filtres et détail des paiements enregistrés."
        />
        <PaymentsTable />
      </section>

      {/* D : échéances à surveiller */}
      <section>
        <SectionTitle
          title="Échéances à surveiller"
          description="Tranches en retard et à venir, par étudiant."
        />
        <DueDatesTable />
      </section>

      {/* E : recherche financière rapide */}
      <section>
        <SectionTitle
          title="Recherche financière rapide"
          description="Retrouver la fiche financière d'un étudiant."
        />
        <StudentFinanceSearch />
      </section>
    </div>
  );
}
