import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ComponentType } from 'react';
import type { EChartsOption } from 'echarts';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  ClipboardList,
  ReceiptText,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import api, { listOf, type ApiError } from '../api/client';
import type {
  AcademicYear,
  BreakdownItem,
  BreakdownReport,
  CollectionsReport,
  OutstandingItem,
  OutstandingReport,
  OverviewReport,
} from '../api/types';
import PageHeader from '../components/PageHeader';
import EchartCard from '../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../components/charts/useEcharts';
import KpiCard from '../components/dashboard/KpiCard';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import DataTable from '../components/ui/DataTable';
import { Select } from '../components/ui/Field';
import { ErrorState, LoadingState } from '../components/ui/States';
import { cn } from '../lib/cn';

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (n: number) => `${nf.format(n || 0)} FCFA`;
const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

const MONTH_LABELS = [
  'Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin',
  'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc',
];

const DIMENSION_OPTIONS: SelectOption[] = [
  { value: 'program', label: 'Filière' },
  { value: 'level', label: 'Niveau' },
  { value: 'academic_year', label: 'Année académique' },
  { value: 'category', label: 'Catégorie de frais' },
  { value: 'status', label: 'Statut de frais' },
];

const currentYear = new Date().getFullYear();
const YEAR_OPTIONS: SelectOption[] = Array.from({ length: 4 }, (_, i) => ({
  value: String(currentYear - i),
  label: String(currentYear - i),
}));

interface SelectOption {
  value: string;
  label: string;
}

type Palette = ReturnType<typeof useChartPalette>;

/** Années académiques actives (options du filtre commun aux rapports). */
function useActiveYearOptions(): SelectOption[] {
  const [yearOptions, setYearOptions] = useState<SelectOption[]>([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await api.get('/academic-years/', {
          params: { is_active: 'true', page_size: 20 },
        });
        if (alive) {
          setYearOptions(
            listOf<AcademicYear>(data).results.map((y) => ({
              value: y.id,
              label: y.name,
            })),
          );
        }
      } catch {
        if (alive) setYearOptions([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return yearOptions;
}

/** Barres horizontales comparatives Dû / Payé (Top 10). */
function buildBreakdownOption(
  rows: BreakdownItem[],
  palette: Palette,
): EChartsOption {
  // ECharts empile les catégories du bas vers le haut : on inverse
  // pour garder le premier poste (le plus fort) en haut du graphique.
  const top = rows.slice(0, 10).reverse();

  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value) => fcfa(Number(value)),
    },
    legend: { bottom: 0, icon: 'circle', textStyle: { color: palette.text } },
    grid: { left: 8, right: 24, top: 8, bottom: 28, containLabel: true },
    xAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: palette.splitLine } },
      axisLabel: {
        color: palette.text,
        formatter: (value) => compact(Number(value)),
      },
    },
    yAxis: {
      type: 'category',
      data: top.map((row) =>
        row.label.length > 16 ? `${row.label.slice(0, 16)}…` : row.label,
      ),
      axisLine: { lineStyle: { color: palette.axisLine } },
      axisLabel: { color: palette.text },
    },
    series: [
      {
        name: 'Dû',
        type: 'bar',
        barMaxWidth: 16,
        itemStyle: { color: '#B9C6DD', borderRadius: [0, 3, 3, 0] },
        data: top.map((row) => row.due),
      },
      {
        name: 'Payé',
        type: 'bar',
        barMaxWidth: 16,
        itemStyle: { color: CHART_COLORS.orange, borderRadius: [0, 3, 3, 0] },
        data: top.map((row) => row.paid),
      },
    ],
  };
}

/** Barres verticales : encaissements validés par mois. */
function buildCollectionsOption(
  report: CollectionsReport | null,
  palette: Palette,
): EChartsOption {
  const months = report?.months ?? [];

  return {
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    grid: { left: 8, right: 16, top: 24, bottom: 24, containLabel: true },
    xAxis: {
      type: 'category',
      data: months.map((m) => MONTH_LABELS[m.month - 1] || String(m.month)),
      axisLine: { lineStyle: { color: palette.axisLine } },
      axisLabel: { color: palette.text },
    },
    yAxis: {
      type: 'value',
      name: 'FCFA',
      nameTextStyle: { color: palette.text },
      splitLine: { lineStyle: { color: palette.splitLine } },
      axisLabel: {
        color: palette.text,
        formatter: (value) => compact(Number(value)),
      },
    },
    series: [
      {
        name: 'Encaissé',
        type: 'bar',
        barMaxWidth: 24,
        itemStyle: { color: CHART_COLORS.orange, borderRadius: [3, 3, 0, 0] },
        data: months.map((m) => m.amount || 0),
      },
    ],
  };
}

/** Vue d'ensemble : indicateurs agrégés. */
function OverviewTab() {
  const [data, setData] = useState<OverviewReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState('');
  const yearOptions = useActiveYearOptions();

  const load = useCallback(async (selectedYear: string) => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (selectedYear) params.year = selectedYear;
      const { data: result } = await api.get<OverviewReport>(
        '/reports/overview/',
        { params },
      );
      setData(result);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(year);
  }, [load, year]);

  if (loading && !data) return <LoadingState label="Calcul des indicateurs…" />;
  if (error) return <ErrorState message={error} onRetry={() => load(year)} />;
  if (!data) return null;

  return (
    <div>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-500">
          Généré le {new Date(data.generated_at).toLocaleString('fr-FR')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Select
            value={year}
            onChange={(event) => setYear(event.target.value)}
            aria-label="Année académique"
            className="sm:w-52"
          >
            <option value="">Toutes les années</option>
            {yearOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Button variant="secondary" onClick={() => load(year)}>
            <RefreshCw size={15} aria-hidden="true" />
            Actualiser
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total dû"
          value={fcfa(data.total_due)}
          hint={`${data.enrollments_validated} inscription(s) validée(s)`}
          icon={ReceiptText}
          tone="default"
        />
        <KpiCard
          label="Total encaissé"
          value={fcfa(data.total_paid)}
          hint={`Taux de paiement : ${data.payment_percent} %`}
          icon={Wallet}
          tone="success"
        />
        <KpiCard
          label="Reste à recouvrer"
          value={fcfa(data.total_remaining)}
          hint={`${data.payments_registered_pending} paiement(s) à valider`}
          icon={AlertTriangle}
          tone="accent"
        />
        <KpiCard
          label="Échéanciers en attente"
          value={nf.format(data.schedules_pending)}
          hint={`${data.installments_overdue} échéance(s) en retard`}
          icon={CalendarClock}
          tone="default"
        />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <KpiCard
          label="Étudiants actifs"
          value={nf.format(data.students_active)}
          icon={Users}
          tone="default"
        />
        <KpiCard
          label="Inscriptions validées"
          value={nf.format(data.enrollments_validated)}
          icon={ClipboardList}
          tone="default"
        />
        <KpiCard
          label="Taux de paiement"
          value={`${data.payment_percent} %`}
          icon={TrendingUp}
          tone="success"
          progress={data.payment_percent}
        />
        <KpiCard
          label="Paiements à valider"
          value={nf.format(data.payments_registered_pending)}
          icon={BarChart3}
          tone="accent"
        />
      </div>
    </div>
  );
}

/** Encaissements : barres par mois + répartition par mode. */
function CollectionsTab() {
  const palette = useChartPalette();
  const [data, setData] = useState<CollectionsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState(currentYear);

  const load = useCallback(async (selectedYear: number) => {
    setLoading(true);
    setError(null);
    try {
      const { data: result } = await api.get<CollectionsReport>(
        '/reports/collections/',
        { params: { year: selectedYear } },
      );
      setData(result);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(year);
  }, [load, year]);

  const chartOption = useMemo(
    () => buildCollectionsOption(data, palette),
    [data, palette],
  );

  if (loading && !data) return <LoadingState label="Chargement des encaissements…" />;
  if (error) return <ErrorState message={error} onRetry={() => load(year)} />;

  const methodRows = data
    ? Object.entries(data.by_method).map(([key, value]) => ({
        key,
        label: value.label || key,
        amount: value.amount,
        count: value.count,
      }))
    : [];

  return (
    <div>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-500">
          Paiements <strong className="font-semibold text-ink-700">validés</strong>{' '}
          uniquement.
        </p>
        <div className="flex flex-wrap gap-2">
          <Select
            value={year}
            onChange={(event) => setYear(Number(event.target.value))}
            aria-label="Année"
            className="w-28"
          >
            {YEAR_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Button variant="secondary" onClick={() => load(year)}>
            <RefreshCw size={15} aria-hidden="true" />
            Actualiser
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <EchartCard
          title={`Encaissements par mois (${data?.year || year})`}
          option={chartOption}
          height={300}
          className="lg:col-span-3"
          emptyLabel="Aucun encaissement validé sur la période."
        />

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Par mode de règlement constaté</CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            {methodRows.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-400">
                Aucun paiement validé sur la période.
              </p>
            ) : (
              <ul className="divide-y divide-ink-200">
                {methodRows.map((row) => (
                  <li
                    key={row.key}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <span className="min-w-0 truncate text-ink-700">
                      {row.label}
                      <span className="ml-1.5 text-xs text-ink-400">
                        ({row.count})
                      </span>
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-ink-900">
                      {fcfa(row.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex items-center justify-between border-t border-ink-200 pt-3 text-sm">
              <span className="text-ink-500">Total</span>
              <span className="font-bold tabular-nums text-ink-950">
                {fcfa(data?.total || 0)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** Répartition par dimension. */
function BreakdownTab() {
  const palette = useChartPalette();
  const [dimension, setDimension] = useState('program');
  const [year, setYear] = useState('');
  const yearOptions = useActiveYearOptions();
  const [data, setData] = useState<BreakdownReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (dim: string, selectedYear: string) => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = { dimension: dim };
      if (selectedYear) params.year = selectedYear;
      const { data: result } = await api.get<BreakdownReport>(
        '/reports/breakdown/',
        { params },
      );
      setData(result);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(dimension, year);
  }, [load, dimension, year]);

  const chartOption = useMemo(
    () => buildBreakdownOption(data?.results ?? [], palette),
    [data, palette],
  );

  const columns: LegacyColumnDef<BreakdownItem>[] = [
    {
      accessorKey: 'label',
      header: 'Libellé',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    {
      accessorKey: 'due',
      header: 'Dû',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{fcfa(getValue<number>())}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'paid',
      header: 'Payé',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{fcfa(getValue<number>())}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'remaining',
      header: 'Restant',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{fcfa(getValue<number>())}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'percent',
      header: 'Payé %',
      cell: ({ getValue }) => (
        <Badge tone="warning">{getValue<number>()} %</Badge>
      ),
      meta: { className: 'text-right' },
    },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Select
          value={dimension}
          onChange={(event) => setDimension(event.target.value)}
          aria-label="Dimension"
          className="w-52"
        >
          {DIMENSION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Select
          value={year}
          onChange={(event) => setYear(event.target.value)}
          aria-label="Année académique"
          className="w-52"
        >
          <option value="">Toutes les années</option>
          {yearOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Button variant="secondary" onClick={() => load(dimension, year)}>
          <RefreshCw size={15} aria-hidden="true" />
          Actualiser
        </Button>
      </div>

      {loading && !data ? (
        <LoadingState label="Chargement de la répartition…" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => load(dimension, year)} />
      ) : !data || !data.results.length ? (
        <Card>
          <p className="py-14 text-center text-sm text-ink-400">
            Aucune donnée pour ce filtre.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <EchartCard
            title="Dû vs encaissé (Top 10)"
            option={chartOption}
            height={300}
          />

          <Card>
            <CardHeader>
              <CardTitle>
                Détail par{' '}
                {DIMENSION_OPTIONS.find((o) => o.value === dimension)?.label}
              </CardTitle>
            </CardHeader>
            <DataTable
              columns={columns}
              data={data.results}
              rowKey="label"
              paginationMode="client"
              pageSize={10}
              showPageSizeChanger={false}
              className="rounded-none border-0 shadow-none"
            />
          </Card>
        </div>
      )}
    </div>
  );
}

/** Impayés : priorités de relance. */
function OutstandingTab() {
  const [year, setYear] = useState('');
  const yearOptions = useActiveYearOptions();
  const [data, setData] = useState<OutstandingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selectedYear: string) => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (selectedYear) params.year = selectedYear;
      const { data: result } = await api.get<OutstandingReport>(
        '/reports/outstanding/',
        { params },
      );
      setData(result);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(year);
  }, [load, year]);

  const columns: LegacyColumnDef<OutstandingItem>[] = [
    {
      accessorKey: 'reference',
      header: 'Référence',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    { accessorKey: 'matricule', header: 'Matricule' },
    { accessorKey: 'student_name', header: 'Étudiant' },
    {
      accessorKey: 'academic_year',
      header: 'Année',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'due',
      header: 'Dû',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{fcfa(getValue<number>())}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'paid',
      header: 'Payé',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-[#15803d] dark:text-[#4ade80]">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'remaining',
      header: 'Restant',
      cell: ({ getValue }) => (
        <span className="font-semibold tabular-nums text-[#b91c1c] dark:text-[#f87171]">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right' },
    },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-500">
          {data ? `${data.count} inscription(s) avec solde restant` : ''} — top
          25, priorité de relance.
        </p>
        <div className="flex flex-wrap gap-2">
          <Select
            value={year}
            onChange={(event) => setYear(event.target.value)}
            aria-label="Année académique"
            className="sm:w-52"
          >
            <option value="">Toutes les années</option>
            {yearOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Button variant="secondary" onClick={() => load(year)}>
            <RefreshCw size={15} aria-hidden="true" />
            Actualiser
          </Button>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={data?.results || []}
        rowKey="enrollment_id"
        loading={loading}
        error={error}
        onRetry={() => load(year)}
        total={data?.results?.length || 0}
        paginationMode="client"
        pageSize={25}
        showPageSizeChanger={false}
        emptyTitle="Aucun impayé"
        emptyDescription="Aucune inscription avec solde restant pour ce filtre."
      />
    </div>
  );
}

const TABS: { key: string; label: string; Component: ComponentType }[] = [
  { key: 'overview', label: "Vue d'ensemble", Component: OverviewTab },
  { key: 'collections', label: 'Encaissements', Component: CollectionsTab },
  { key: 'breakdown', label: 'Répartition', Component: BreakdownTab },
  { key: 'outstanding', label: 'Impayés', Component: OutstandingTab },
];

/** Rapports financiers (SUPERADMIN, DIRECTEUR, COMPTABLE). */
export default function ReportsPage() {
  const [active, setActive] = useState('overview');
  const ActiveTab =
    TABS.find((tab) => tab.key === active)?.Component || OverviewTab;

  return (
    <div>
      <PageHeader
        title="Rapports"
        description="Indicateurs financiers agrégés calculés côté serveur : encaissements validés, répartition et impayés."
      />

      <div
        role="tablist"
        aria-label="Sections des rapports"
        className="mb-5 flex flex-wrap gap-1.5 rounded-xl border border-ink-200 bg-surface p-1.5"
      >
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active === tab.key}
            onClick={() => setActive(tab.key)}
            className={cn(
              'rounded-lg px-3.5 py-2 text-sm font-medium transition-colors',
              active === tab.key
                ? 'bg-night-900 text-white'
                : 'text-ink-600 hover:bg-ink-100 hover:text-ink-950',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        <ActiveTab />
      </div>
    </div>
  );
}
