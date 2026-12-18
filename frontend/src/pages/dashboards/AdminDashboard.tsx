import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { EChartsOption } from 'echarts';
import {
  BarChart3,
  FileClock,
  GraduationCap,
  Plus,
  ReceiptText,
  ShieldCheck,
  Upload,
  UserRound,
  Users,
  UserCheck,
  UserX,
} from 'lucide-react';

import type { ApiError } from '../../api/client';
import { fetchAccountsStats } from '../../api/admin';
import { fetchRecentActivity } from '../../api/reports';
import type { Role } from '../../api/types';
import { ROLE_LABELS } from '../../auth/AuthContext';
import PageHeader from '../../components/PageHeader';
import EchartCard from '../../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../../components/charts/useEcharts';
import ActivityTimeline from '../../components/dashboard/ActivityTimeline';
import { toTimelineEntry } from '../../components/dashboard/auditTimeline';
import KpiCard from '../../components/dashboard/KpiCard';
import SectionTitle from '../../components/dashboard/SectionTitle';
import HealthPanel from '../../components/admin/HealthPanel';
import UsersTable from '../../components/admin/UsersTable';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { cn } from '../../lib/cn';

/* ======================================================================
 *  Formatage
 * ==================================================================== */

const nf = new Intl.NumberFormat('fr-FR');

/** Message lisible à partir d'une erreur API normalisée. */
function toErrorMessage(error: unknown): string {
  const apiError = error as ApiError;
  return apiError.apiDetail ?? 'Impossible de charger les données.';
}

/** Couleurs stables par rôle (palette ÉchéancierPro). */
const ROLE_COLORS: Record<string, string> = {
  SUPERADMIN: '#F47B20',
  DIRECTEUR: '#FF9A45',
  COMPTABLE: '#171717',
  SCOLARITE: '#525252',
  PARENT: '#737373',
  ETUDIANT: '#D4D4D4',
};

/* ======================================================================
 *  Raccourcis (pages réellement existantes)
 * ==================================================================== */

interface Shortcut {
  to: string;
  label: string;
  description: string;
  icon: typeof Users;
}

/** Raccourcis : chaque entrée pointe vers une page existante. */
const SHORTCUTS: Shortcut[] = [
  {
    to: '/utilisateurs',
    label: 'Comptes utilisateurs',
    description: 'Créer, modifier, désactiver les comptes.',
    icon: Users,
  },
  {
    to: '/audit',
    label: 'Journal d’audit',
    description: 'Traçabilité des actions critiques.',
    icon: FileClock,
  },
  {
    to: '/rapports',
    label: 'Rapports financiers',
    description: 'Recettes, créances, export.',
    icon: BarChart3,
  },
  {
    to: '/academique',
    label: 'Référentiel académique',
    description: 'Années, filières, niveaux.',
    icon: GraduationCap,
  },
  {
    to: '/etudiants/import',
    label: 'Import d’étudiants',
    description: 'Import CSV validé par le serveur.',
    icon: Upload,
  },
  {
    to: '/paiements',
    label: 'Paiements',
    description: 'Enregistrement et validation.',
    icon: ReceiptText,
  },
];

/* ======================================================================
 *  Donut « répartition par rôle »
 * ==================================================================== */

type Palette = ReturnType<typeof useChartPalette>;

/** Donut : comptes par rôle (statistiques serveur réelles). */
function buildRoleDonutOption(
  byRole: Partial<Record<Role, number>>,
  palette: Palette,
): EChartsOption {
  const entries = Object.entries(byRole)
    .filter(([, total]) => total > 0)
    .sort((a, b) => b[1] - a[1]);

  return {
    tooltip: {
      trigger: 'item',
      valueFormatter: (value) => `${nf.format(Number(value))} compte(s)`,
    },
    legend: {
      bottom: 0,
      icon: 'circle',
      textStyle: { color: palette.text },
      formatter: (name: string) => ROLE_LABELS[name as Role] ?? name,
    },
    series: [
      {
        type: 'pie',
        radius: ['52%', '74%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
        label: { show: false },
        data: entries.map(([role, total]) => ({
          name: ROLE_LABELS[role as Role] ?? role,
          value: total,
          itemStyle: { color: ROLE_COLORS[role] ?? CHART_COLORS.neutral },
        })),
      },
    ],
  };
}

/* ======================================================================
 *  Dashboard Administrateur
 * ==================================================================== */

/**
 * Espace de supervision de l'Administrateur (sections A à E du
 * document de conception UI/UX) :
 * - A : comptes (total, actifs, désactivés, récents) + répartition ;
 * - B : donut par rôle + journal d'audit récent ;
 * - C : table des comptes (recherche, filtres, pagination) ;
 * - D : raccourcis vers les pages réelles de l'application ;
 * - E : état des services mesuré par le serveur (/health/).
 */
export default function AdminDashboard() {
  const navigate = useNavigate();
  const palette = useChartPalette();

  const statsQuery = useQuery({
    queryKey: ['accounts', 'stats'],
    queryFn: fetchAccountsStats,
    staleTime: 60 * 1000,
  });

  const activityQuery = useQuery({
    queryKey: ['audit', 'admin-timeline'],
    queryFn: () => fetchRecentActivity(8),
    staleTime: 60 * 1000,
  });

  const stats = statsQuery.data;

  const donutOption = useMemo(
    () =>
      stats ? buildRoleDonutOption(stats.by_role, palette) : {},
    [stats, palette],
  );

  const activityEntries = (activityQuery.data ?? []).map(toTimelineEntry);

  const kpiLoading = statsQuery.isLoading;
  const kpiError = statsQuery.isError ? toErrorMessage(statsQuery.error) : null;

  return (
    <div className="dash-palette min-h-[80vh] space-y-8 bg-canvas">
      <PageHeader
        title="Console d’administration"
        description="Comptes, activité et état technique de la plateforme."
      />

      {/* A : comptes */}
      <section>
        <SectionTitle
          title="Supervision des comptes"
          description="Comptes créés et états mesurés par le serveur."
        />
        {kpiLoading ? (
          <LoadingState label="Chargement des statistiques…" />
        ) : kpiError ? (
          <ErrorState
            message={kpiError}
            onRetry={() => statsQuery.refetch()}
          />
        ) : stats ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                label="Comptes totaux"
                value={nf.format(stats.users_total)}
                hint="Tous rôles confondus"
                icon={Users}
                tone="accent"
                onClick={() => navigate('/utilisateurs')}
              />
              <KpiCard
                label="Comptes actifs"
                value={nf.format(stats.active)}
                hint="Connexion autorisée"
                icon={UserCheck}
                tone="success"
                onClick={() => navigate('/utilisateurs')}
              />
              <KpiCard
                label="Comptes désactivés"
                value={nf.format(stats.inactive)}
                hint="Connexion bloquée"
                icon={UserX}
                tone={stats.inactive > 0 ? 'danger' : 'default'}
                onClick={() => navigate('/utilisateurs')}
              />
              <KpiCard
                label="Créés sur 30 jours"
                value={nf.format(stats.recent)}
                hint="Nouveaux comptes"
                icon={Plus}
                onClick={() => navigate('/utilisateurs')}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <KpiCard
                label="Personnel"
                value={nf.format(stats.staff)}
                hint="Administrateur, Directeur, Comptable, Scolarité"
                icon={ShieldCheck}
                onClick={() => navigate('/utilisateurs')}
              />
              <KpiCard
                label="Étudiants"
                value={nf.format(stats.students)}
                hint="Comptes de rôle Étudiant"
                icon={UserRound}
                onClick={() => navigate('/etudiants')}
              />
              <KpiCard
                label="Parents"
                value={nf.format(stats.parents)}
                hint="Comptes de rôle Parent"
                icon={UserRound}
                onClick={() => navigate('/parents')}
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* B : répartition + activité */}
      <section className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <div>
          <SectionTitle
            title="Répartition par rôle"
            description="Comptes par rôle, tels que comptés par le serveur."
          />
          <EchartCard
            title="Comptes par rôle"
            option={donutOption}
            height={300}
            loading={statsQuery.isLoading}
            error={kpiError}
            onRetry={() => statsQuery.refetch()}
            emptyLabel="Aucun compte enregistré."
          />
        </div>
        <div>
          <SectionTitle
            title="Activité récente"
            description="Dernières actions journalisées (audit serveur)."
          />
          <ActivityTimeline
            title="Journal d’audit"
            entries={activityEntries}
            loading={activityQuery.isLoading}
            error={
              activityQuery.isError
                ? toErrorMessage(activityQuery.error)
                : null
            }
            onRetry={() => activityQuery.refetch()}
            emptyLabel="Aucune action journalisée pour l’instant."
          />
        </div>
      </section>

      {/* C : comptes */}
      <section>
        <SectionTitle
          title="Comptes utilisateurs"
          description="Recherche et filtres sur les comptes (lecture seule)."
        />
        <UsersTable />
      </section>

      {/* D : raccourcis */}
      <section>
        <SectionTitle
          title="Raccourcis"
          description="Accès directs aux pages d’administration."
        />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {SHORTCUTS.map((shortcut) => {
            const Icon = shortcut.icon;
            return (
              <button
                key={shortcut.to}
                type="button"
                onClick={() => navigate(shortcut.to)}
                className={cn(
                  'group flex items-start gap-3 rounded-xl border border-ink-200 bg-surface p-4 text-left',
                  'shadow-[0_1px_2px_rgba(11,23,48,0.04)] transition-shadow',
                  'cursor-pointer hover:shadow-md focus-visible:outline-2',
                  'focus-visible:ring-2 focus-visible:ring-brand-500/40',
                )}
              >
                <span className="flex shrink-0 items-center justify-center rounded-lg bg-tint-orange p-2.5 text-tint-orange-fg">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-950">
                    {shortcut.label}
                  </span>
                  <span className="mt-0.5 block text-xs text-ink-500">
                    {shortcut.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* E : services */}
      <section>
        <SectionTitle
          title="État technique"
          description="Chaque service est vérifié réellement par le serveur."
        />
        <HealthPanel />
      </section>
    </div>
  );
}
