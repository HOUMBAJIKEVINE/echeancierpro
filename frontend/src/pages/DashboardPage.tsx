import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ClipboardList,
  GraduationCap,
  ReceiptText,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

import api, { listOf, type ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type {
  CollectionsReport,
  FinanceDashboard,
  OverviewReport,
  Role,
} from '../api/types';
import PageHeader from '../components/PageHeader';
import EchartCard from '../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../components/charts/useEcharts';
import KpiCard from '../components/dashboard/KpiCard';
import { Card } from '../components/ui/Card';
import { LoadingState, ErrorState } from '../components/ui/States';

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (n: number) => `${nf.format(n || 0)} FCFA`;
const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

const FEE_STATUS_LABELS: Record<string, string> = {
  PAID: 'Payé',
  PARTIAL: 'Partiellement payé',
  PENDING: 'En attente',
  CANCELLED: 'Annulé',
};

// Couleurs des statuts de frais dans le camembert (charte unifiée).
const FEE_STATUS_COLORS: Record<string, string> = {
  PAID: CHART_COLORS.success,
  PARTIAL: CHART_COLORS.orange,
  PENDING: '#A3A3A3',
  CANCELLED: CHART_COLORS.danger,
};

const MONTH_LABELS = [
  'Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin',
  'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc',
];

const FINANCE_ROLES: Role[] = ['SUPERADMIN', 'DIRECTEUR', 'COMPTABLE'];

type Palette = ReturnType<typeof useChartPalette>;

/** Raccourci de navigation. */
interface QuickLink {
  to: string;
  label: string;
  icon: LucideIcon;
}

/** Raccourcis de navigation adaptés au rôle. */
function quickLinks(role: Role): QuickLink[] {
  const links: QuickLink[] = [
    { to: '/etudiants', label: 'Étudiants', icon: GraduationCap },
    { to: '/inscriptions', label: 'Inscriptions', icon: ClipboardList },
    { to: '/echanciers', label: 'Échéanciers', icon: CalendarClock },
    { to: '/notifications', label: 'Notifications', icon: Users },
  ];
  if (FINANCE_ROLES.includes(role)) {
    links.unshift(
      { to: '/paiements', label: 'Paiements', icon: Wallet },
      { to: '/frais', label: 'Frais & bourses', icon: ReceiptText },
      { to: '/rapports', label: 'Rapports', icon: TrendingUp },
    );
  } else if (role === 'PARENT' || role === 'ETUDIANT') {
    links.unshift(
      { to: '/frais', label: 'Mes frais', icon: ReceiptText },
      { to: '/paiements', label: 'Mes paiements', icon: Wallet },
      { to: '/carte', label: 'Ma carte', icon: GraduationCap },
    );
  } else if (role === 'SCOLARITE') {
    links.unshift(
      { to: '/parents', label: 'Parents', icon: Users },
      { to: '/etudiants/import', label: 'Import', icon: ClipboardList },
    );
  }
  return links;
}

/** Barres verticales : encaissements validés par mois de l'année en cours. */
function buildCollectionsOption(
  months: CollectionsReport['months'],
  palette: Palette,
): EChartsOption {
  const data = months ?? [];

  return {
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    grid: { left: 8, right: 16, top: 24, bottom: 24, containLabel: true },
    xAxis: {
      type: 'category',
      data: data.map((m) => MONTH_LABELS[m.month - 1] || String(m.month)),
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
        data: data.map((m) => m.amount || 0),
      },
    ],
  };
}

/** Donut : répartition des montants de frais par statut. */
function buildFeesPieOption(
  byStatusAmount: FinanceDashboard['fees_by_status_amount'],
  palette: Palette,
): EChartsOption {
  const entries = Object.entries(byStatusAmount)
    .filter(([, value]) => typeof value === 'number' && value > 0)
    .map(([status, value]) => ({
      name: FEE_STATUS_LABELS[status] || status,
      value: value as number,
      itemStyle: { color: FEE_STATUS_COLORS[status] ?? CHART_COLORS.neutral },
    }));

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
        label: { show: false },
        data: entries,
      },
    ],
  };
}

/** Compteurs du périmètre non financier (réponses paginées). */
type DashboardCounts = Record<string, number>;

/**
 * Tableau de bord adapté au rôle :
 * - personnel financier : indicateurs agrégés + graphiques ECharts ;
 * - autres rôles : compteurs de leur périmètre + raccourcis.
 */
export default function DashboardPage() {
  const { user } = useAuth();
  const palette = useChartPalette();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<OverviewReport | null>(null);
  const [dashboard, setDashboard] = useState<FinanceDashboard | null>(null);
  const [collections, setCollections] = useState<CollectionsReport | null>(null);
  const [counts, setCounts] = useState<DashboardCounts>({});

  const [reloadKey, setReloadKey] = useState(0);

  const isFinance = user ? FINANCE_ROLES.includes(user.role) : false;

  useEffect(() => {
    let alive = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        if (isFinance) {
          const year = new Date().getFullYear();
          const [ov, db, co] = await Promise.all([
            api.get<OverviewReport>('/reports/overview/'),
            api.get<FinanceDashboard>('/finance/dashboard/'),
            api.get<CollectionsReport>(`/reports/collections/?year=${year}`),
          ]);
          if (!alive) return;
          setOverview(ov.data);
          setDashboard(db.data);
          setCollections(co.data);
        } else {
          const requests = {
            students: api.get('/students/?page_size=1'),
            enrollments: api.get('/enrollments/?page_size=1'),
            fees: api.get('/student-fees/?page_size=1'),
            payments: api.get('/payments/?page_size=1'),
          };
          const entries = await Promise.all(
            Object.entries(requests).map(async ([key, promise]) => {
              const { data } = await promise;
              return [key, listOf(data).count];
            }),
          );
          if (!alive) return;
          setCounts(Object.fromEntries(entries));
        }
      } catch (err) {
        if (alive) {
          setError(
            (err as ApiError).apiDetail ||
              'Impossible de charger le tableau de bord.',
          );
        }
      } finally {
        if (alive) setLoading(false);
      }
    }

    load();
    return () => {
      alive = false;
    };
  }, [isFinance, reloadKey]);

  const role = user?.role;
  const links = useMemo(() => (role ? quickLinks(role) : []), [role]);

  const collectionsOption = useMemo(
    () => buildCollectionsOption(collections?.months ?? [], palette),
    [collections, palette],
  );

  const feesPieOption = useMemo(
    () =>
      buildFeesPieOption(
        dashboard?.fees_by_status_amount ?? {},
        palette,
      ),
    [dashboard, palette],
  );

  // ProtectedRoute garantit une session (garde défensive).
  if (!user) return null;

  if (loading) {
    return (
      <div>
        <PageHeader title={`Bonjour, ${user.first_name || user.email}`} />
        <LoadingState label="Chargement du tableau de bord…" />
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <PageHeader title={`Bonjour, ${user.first_name || user.email}`} />
        <Card>
          <ErrorState
            message={error}
            onRetry={() => setReloadKey((k) => k + 1)}
          />
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={`Bonjour, ${user.first_name || user.email}`}
        description={`Vous êtes connecté en tant que ${
          user.role === 'ETUDIANT'
            ? 'étudiant'
            : user.role === 'PARENT'
              ? 'parent'
              : user.role.toLowerCase()
        }.`}
      />

      {isFinance && overview ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Total dû"
              value={fcfa(overview.total_due)}
              hint={`${overview.enrollments_validated} inscription(s) validée(s)`}
              icon={ReceiptText}
              tone="default"
            />
            <KpiCard
              label="Total encaissé"
              value={fcfa(overview.total_paid)}
              hint={`Taux de paiement : ${overview.payment_percent} %`}
              icon={Wallet}
              tone="success"
              progress={overview.payment_percent}
            />
            <KpiCard
              label="Reste à recouvrer"
              value={fcfa(overview.total_remaining)}
              hint={`${overview.payments_registered_pending} paiement(s) à valider`}
              icon={AlertTriangle}
              tone="accent"
            />
            <KpiCard
              label="Échéanciers"
              value={nf.format(overview.schedules_pending)}
              hint={`${overview.installments_overdue} échéance(s) en retard`}
              icon={CalendarClock}
              tone="default"
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
            <div className="min-w-0 lg:col-span-3">
              <EchartCard
                title="Encaissements validés par mois"
                actions={
                  <span className="text-xs text-ink-500">Année en cours</span>
                }
                option={collectionsOption}
                height={300}
                emptyLabel="Aucun encaissement validé sur cette période."
              />
            </div>
            <div className="min-w-0 lg:col-span-2">
              <EchartCard
                title="Répartition des frais (montants)"
                option={feesPieOption}
                height={300}
                emptyLabel="Aucun frais enregistré."
              />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
            <KpiCard
              label="Étudiants actifs"
              value={nf.format(overview.students_active)}
              icon={GraduationCap}
              tone="default"
            />
            <KpiCard
              label="Inscriptions validées"
              value={nf.format(overview.enrollments_validated)}
              icon={ClipboardList}
              tone="default"
            />
            <KpiCard
              label="Frais suivis"
              value={nf.format(
                Object.values(dashboard?.fees_by_status_count || {}).reduce(
                  (a, b) => a + b,
                  0,
                ),
              )}
              icon={ReceiptText}
              tone="default"
            />
            <KpiCard
              label="Paiements à valider"
              value={nf.format(overview.payments_registered_pending)}
              icon={Wallet}
              tone="accent"
            />
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Étudiants"
            value={nf.format(counts.students ?? 0)}
            hint={
              user.role === 'PARENT'
                ? 'Vos enfants'
                : user.role === 'ETUDIANT'
                  ? 'Votre dossier'
                  : undefined
            }
            icon={GraduationCap}
            tone="default"
          />
          <KpiCard
            label="Inscriptions"
            value={nf.format(counts.enrollments ?? 0)}
            icon={ClipboardList}
            tone="default"
          />
          <KpiCard
            label="Frais"
            value={nf.format(counts.fees ?? 0)}
            hint="Lignes de frais suivies"
            icon={ReceiptText}
            tone="default"
          />
          <KpiCard
            label="Paiements"
            value={nf.format(counts.payments ?? 0)}
            icon={Wallet}
            tone="accent"
          />
        </div>
      )}

      {/* Raccourcis de navigation */}
      <div className="mt-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-500">
          Accès rapides
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {links.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                key={link.to + link.label}
                to={link.to}
                className="group flex items-center justify-between rounded-xl border border-ink-200 bg-surface px-4 py-3.5 shadow-[0_1px_2px_rgba(11,23,48,0.04)] transition-all hover:border-brand-500 hover:shadow-md"
              >
                <span className="flex items-center gap-3">
                  <span className="rounded-lg bg-tint-navy p-2 text-tint-navy-fg transition-colors group-hover:bg-brand-500 group-hover:text-night-900">
                    <Icon size={17} />
                  </span>
                  <span className="text-sm font-medium text-ink-900">
                    {link.label}
                  </span>
                </span>
                <ArrowRight
                  size={16}
                  className="text-ink-400 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600"
                />
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
