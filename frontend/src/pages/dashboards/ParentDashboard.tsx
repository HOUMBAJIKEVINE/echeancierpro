import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  HandCoins,
  IdCard,
  ReceiptText,
  Wallet,
} from 'lucide-react';

import type { ApiError } from '../../api/client';
import {
  fetchActivePolicy,
  fetchChildEnrollments,
  fetchEnrollmentSummary,
  fetchMyParent,
  fetchScheduleByEnrollment,
} from '../../api/parent';
import { statusLabel } from '../../components/StatusTag';
import PageHeader from '../../components/PageHeader';
import EchartCard from '../../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../../components/charts/useEcharts';
import ChildSelector from '../../components/parent/ChildSelector';
import ProposeScheduleDialog from '../../components/parent/ProposeScheduleDialog';
import ScheduleTimeline from '../../components/parent/ScheduleTimeline';
import StudentCardDialog from '../../components/parent/StudentCardDialog';
import KpiCard from '../../components/dashboard/KpiCard';
import SectionTitle from '../../components/dashboard/SectionTitle';
import Button from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { cn } from '../../lib/cn';

/* ======================================================================
 *  Formatage
 * ==================================================================== */

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;

/** Message lisible à partir d'une erreur API normalisée. */
function toErrorMessage(error: unknown): string {
  const apiError = error as ApiError;
  return apiError.apiDetail ?? 'Impossible de charger les données.';
}

/** Statuts d'échéancier qui bloquent une nouvelle proposition. */
const ACTIVE_SCHEDULE_STATUSES = ['PENDING', 'APPROVED', 'COMPLETED'];

/** Couleurs des statuts de tranches dans les graphiques. */
const INSTALLMENT_COLORS: Record<string, string> = {
  PAID: '#16A34A',
  PARTIAL: '#F47B20',
  PENDING: '#A3A3A3',
  OVERDUE: '#DC2626',
};

type Palette = ReturnType<typeof useChartPalette>;

/** Donut : montants des tranches par statut. */
function buildStatusDonutOption(
  amountsByStatus: Array<{ status: string; amount: number }>,
  palette: Palette,
): EChartsOption {
  return {
    tooltip: {
      trigger: 'item',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    legend: {
      bottom: 0,
      icon: 'circle',
      textStyle: { color: palette.text },
      formatter: (name: string) => statusLabel(name),
    },
    series: [
      {
        type: 'pie',
        radius: ['52%', '74%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
        label: { show: false },
        data: amountsByStatus.map((item) => ({
          name: statusLabel(item.status),
          value: item.amount,
          itemStyle: {
            color: INSTALLMENT_COLORS[item.status] ?? CHART_COLORS.neutral,
          },
        })),
      },
    ],
  };
}

/** Barres : montant attendu vs payé, tranche par tranche. */
function buildInstallmentsBarOption(
  rows: Array<{ number: number; amount: number; paid: number }>,
  palette: Palette,
): EChartsOption {
  return {
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => fcfa(Number(value)),
    },
    legend: {
      top: 0,
      textStyle: { color: palette.text },
    },
    grid: { left: 8, right: 16, top: 32, bottom: 24, containLabel: true },
    xAxis: {
      type: 'category',
      data: rows.map((row) => `Tranche ${row.number}`),
      axisLine: { lineStyle: { color: palette.axisLine } },
      axisLabel: { color: palette.text },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: palette.splitLine } },
      axisLabel: {
        color: palette.text,
        formatter: (value: number) => `${nf.format(Math.round(value / 1000))} k`,
      },
    },
    series: [
      {
        name: 'Attendu',
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: CHART_COLORS.neutral, borderRadius: [3, 3, 0, 0] },
        data: rows.map((row) => row.amount),
      },
      {
        name: 'Payé',
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: CHART_COLORS.orange, borderRadius: [3, 3, 0, 0] },
        data: rows.map((row) => row.paid),
      },
    ],
  };
}

/* ======================================================================
 *  Dashboard Parent
 * ==================================================================== */

/**
 * Espace famille (sections du document de conception UI/UX) :
 * - sélecteur d'enfants (périmètre serveur du parent) ;
 * - A : situation financière (uniquement si `can_view_finances`) ;
 * - B : graphiques des tranches (donut + barres attendu/payé) ;
 * - C : timeline de l'échéancier ;
 * - D : proposition d'échéancier (conditions réunies uniquement) ;
 * - E : carte numérique (bloc financier masqué par le serveur).
 */
export default function ParentDashboard() {
  const palette = useChartPalette();

  const [childId, setChildId] = useState('');
  const [enrollmentChoice, setEnrollmentChoice] = useState({
    child: '',
    enrollment: '',
  });
  const [cardOpen, setCardOpen] = useState(false);
  const [proposeOpen, setProposeOpen] = useState(false);

  const parentQuery = useQuery({
    queryKey: ['parent', 'me'],
    queryFn: fetchMyParent,
    staleTime: 5 * 60 * 1000,
  });

  const children = parentQuery.data?.children ?? [];

  // Enfant sélectionné (défaut : le premier).
  const activeChildId = childId || children[0]?.id || '';

  const enrollmentsQuery = useQuery({
    queryKey: ['enrollments', 'mine', activeChildId],
    queryFn: () => fetchChildEnrollments(activeChildId),
    enabled: Boolean(activeChildId),
  });

  const enrollments = enrollmentsQuery.data ?? [];
  // Choix d'inscription rattaché à l'enfant : un changement d'enfant
  // retombe automatiquement sur la première inscription valide.
  const activeEnrollmentId =
    enrollmentChoice.child === activeChildId && enrollmentChoice.enrollment
      ? enrollmentChoice.enrollment
      : enrollments[0]?.id || '';
  const activeEnrollment =
    enrollments.find((item) => item.id === activeEnrollmentId) ?? null;

  // Droit financier de l'enfant sélectionné (lien parent-enfant).
  const activeChild = children.find((item) => item.id === activeChildId);
  const canViewFinances = activeChild?.can_view_finances ?? false;

  const summaryQuery = useQuery({
    queryKey: ['payments', 'summary', activeEnrollmentId],
    queryFn: () => fetchEnrollmentSummary(activeEnrollmentId),
    enabled: canViewFinances && Boolean(activeEnrollmentId),
  });

  const scheduleQuery = useQuery({
    queryKey: ['schedules', 'enrollment', activeEnrollmentId],
    queryFn: () => fetchScheduleByEnrollment(activeEnrollmentId),
    enabled: canViewFinances && Boolean(activeEnrollmentId),
  });

  // Politique active de l'année (date limite des propositions).
  const policyQuery = useQuery({
    queryKey: [
      'schedule-policies',
      'active',
      activeEnrollment?.academic_year ?? '',
    ],
    queryFn: () => fetchActivePolicy(activeEnrollment?.academic_year ?? ''),
    enabled:
      canViewFinances && Boolean(activeEnrollment?.academic_year),
    staleTime: 5 * 60 * 1000,
  });

  const schedule = scheduleQuery.data ?? null;
  const summary = summaryQuery.data;

  /* --- Conditions de la proposition (Section D) ---------------------- */

  const remaining = summary?.remaining ?? 0;
  const scheduleIsActive = schedule
    ? ACTIVE_SCHEDULE_STATUSES.includes(schedule.status)
    : false;
  const canPropose =
    canViewFinances &&
    Boolean(activeEnrollment) &&
    remaining > 0 &&
    !scheduleIsActive;

  /** Raison affichée quand la proposition est indisponible. */
  const proposeBlockedReason = !canViewFinances
    ? 'Votre lien n’autorise pas la consultation des finances de cet enfant.'
    : !activeEnrollment
      ? 'Aucune inscription validée pour cet enfant.'
      : remaining <= 0
        ? 'Ce dossier est déjà soldé : rien à répartir.'
        : scheduleIsActive
          ? `Un échéancier est déjà en cours (${schedule?.reference} · ${statusLabel(schedule?.status)}).`
          : null;

  /* --- Graphiques ---------------------------------------------------- */

  const installments = useMemo(() => schedule?.installments ?? [], [schedule]);

  const donutOption = useMemo(() => {
    const byStatus = new Map<string, number>();
    for (const item of installments) {
      byStatus.set(item.status, (byStatus.get(item.status) ?? 0) + item.amount);
    }
    return buildStatusDonutOption(
      [...byStatus.entries()].map(([status, amount]) => ({ status, amount })),
      palette,
    );
  }, [installments, palette]);

  const barOption = useMemo(
    () =>
      buildInstallmentsBarOption(
        installments.map((item) => ({
          number: item.installment_number,
          amount: item.amount,
          paid: item.paid_amount,
        })),
        palette,
      ),
    [installments, palette],
  );

  const overdueCount = installments.filter((item) => item.is_overdue).length;
  const upcomingCount = installments.filter(
    (item) => !item.is_overdue && item.status !== 'PAID',
  ).length;

  const summaryLoading = summaryQuery.isLoading;
  const summaryError = summaryQuery.isError
    ? toErrorMessage(summaryQuery.error)
    : null;

  return (
    <div className="dash-palette min-h-[80vh] space-y-8 bg-canvas">
      <PageHeader
        title="Espace parent"
        description="Suivi de la scolarité et des obligations financières de vos enfants."
      />

      {/* Sélecteur d'enfants (périmètre serveur) */}
      <section className="space-y-3">
        <SectionTitle
          title="Votre enfant"
          description="Seuls vos enfants rattachés à votre compte apparaissent."
        />
        <ChildSelector
          items={children}
          value={activeChildId}
          onChange={setChildId}
          loading={parentQuery.isLoading}
          error={
            parentQuery.isError ? toErrorMessage(parentQuery.error) : null
          }
          onRetry={() => parentQuery.refetch()}
        />

        {/* Sélecteur d'inscription si l'enfant en a plusieurs. */}
        {enrollments.length > 1 ? (
          <label className="block max-w-md text-xs font-medium text-ink-500">
            Inscription suivie
            <select
              value={activeEnrollmentId}
              onChange={(event) =>
                setEnrollmentChoice({
                  child: activeChildId,
                  enrollment: event.target.value,
                })
              }
              className="mt-1 h-9 w-full rounded-lg border border-ink-200 bg-surface px-2.5 text-sm text-ink-700 transition-colors hover:border-ink-400 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              {enrollments.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.academic_year_name} · {item.program_name}{' '}
                  {item.level_name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </section>

      {/* A : situation financière */}
      <section>
        <SectionTitle
          title="Situation financière"
          description="Montants relevés par le serveur sur l’inscription sélectionnée."
        />
        {!canViewFinances ? (
          <Card>
            <CardContent className="pt-6">
              <p className="text-sm text-ink-700">
                <strong className="text-ink-950">
                  Consultation des finances désactivée
                </strong>{' '}
                pour {activeChild?.full_name ?? 'cet enfant'}. Contactez la
                scolarité si vous pensez que c’est une erreur : aucune donnée
                financière n’est transmise à votre compte pour cet enfant.
              </p>
            </CardContent>
          </Card>
        ) : !activeEnrollment ? (
          enrollmentsQuery.isLoading ? (
            <LoadingState label="Chargement des inscriptions…" />
          ) : enrollmentsQuery.isError ? (
            <ErrorState
              message={toErrorMessage(enrollmentsQuery.error)}
              onRetry={() => enrollmentsQuery.refetch()}
            />
          ) : (
            <EmptyState
              title="Aucune inscription validée"
              description="Cet enfant n’a pas encore d’inscription validée pour l’année en cours."
            />
          )
        ) : summaryLoading ? (
          <LoadingState label="Chargement de la situation financière…" />
        ) : summaryError ? (
          <ErrorState
            message={summaryError}
            onRetry={() => summaryQuery.refetch()}
          />
        ) : summary ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                label="Frais de scolarité"
                value={fcfa(summary.total_due)}
                hint="Montant total attendu"
                icon={ReceiptText}
              />
              <KpiCard
                label="Montant payé"
                value={fcfa(summary.total_paid)}
                hint="Paiements validés"
                icon={HandCoins}
                tone="success"
              />
              <KpiCard
                label="Solde restant"
                value={fcfa(summary.remaining)}
                hint={
                  summary.remaining > 0
                    ? 'Reste à régler'
                    : 'Dossier soldé'
                }
                icon={Wallet}
                tone={summary.remaining > 0 ? 'danger' : 'success'}
              />
              <KpiCard
                label="Taux de paiement"
                value={`${summary.payment_percent} %`}
                hint="Sur le total attendu"
                icon={CalendarClock}
                tone="accent"
                progress={summary.payment_percent}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <KpiCard
                label="Échéances en retard"
                value={nf.format(overdueCount)}
                hint="Tranches échues non soldées"
                icon={AlertTriangle}
                tone={overdueCount > 0 ? 'danger' : 'default'}
              />
              <KpiCard
                label="Échéances à venir"
                value={nf.format(upcomingCount)}
                hint="Tranches restantes"
                icon={CalendarClock}
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* B : graphiques des tranches */}
      {canViewFinances && activeEnrollment ? (
        <section className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <div>
            <SectionTitle
              title="Répartition des tranches"
              description="Montants par statut de tranche."
            />
            <EchartCard
              title="Statuts des tranches"
              option={donutOption}
              height={300}
              loading={scheduleQuery.isLoading}
              error={
                scheduleQuery.isError
                  ? toErrorMessage(scheduleQuery.error)
                  : null
              }
              onRetry={() => scheduleQuery.refetch()}
              emptyLabel="Aucun échéancier : rien à répartir."
            />
          </div>
          <div>
            <SectionTitle
              title="Attendu vs payé"
              description="Comparaison tranche par tranche."
            />
            <EchartCard
              title="Montants par tranche"
              option={barOption}
              height={300}
              loading={scheduleQuery.isLoading}
              error={
                scheduleQuery.isError
                  ? toErrorMessage(scheduleQuery.error)
                  : null
              }
              onRetry={() => scheduleQuery.refetch()}
              emptyLabel="Aucun échéancier pour comparer."
            />
          </div>
        </section>
      ) : null}

      {/* C : timeline de l'échéancier */}
      {canViewFinances && activeEnrollment ? (
        <section>
          <SectionTitle
            title="Échéancier"
            description="Proposition en cours et tranches à régler."
          />
          <ScheduleTimeline
            schedule={schedule}
            loading={scheduleQuery.isLoading}
            error={
              scheduleQuery.isError
                ? toErrorMessage(scheduleQuery.error)
                : null
            }
            onRetry={() => scheduleQuery.refetch()}
            canPropose={canPropose}
            onPropose={() => setProposeOpen(true)}
          />
        </section>
      ) : null}

      {/* D : proposition d'échéancier (conditionnée) */}
      {canViewFinances && activeEnrollment ? (
        <section>
          <SectionTitle
            title="Proposer un échéancier"
            description="Répartir le solde restant en 2 à 6 tranches, à examiner par le directeur."
          />
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarPlus size={16} aria-hidden="true" />
                Nouvelle proposition
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-ink-700">
                {canPropose
                  ? 'Votre proposition sera transmise au directeur pour examen. Elle n’a aucun effet tant qu’elle n’est pas approuvée.'
                  : proposeBlockedReason}
              </p>
              <Button
                onClick={() => setProposeOpen(true)}
                disabled={!canPropose}
              >
                <CalendarPlus size={15} aria-hidden="true" />
                Proposer un échéancier
              </Button>
            </CardContent>
          </Card>
        </section>
      ) : null}

      {/* E : carte numérique */}
      <section>
        <SectionTitle
          title="Carte numérique"
          description="Carte étudiante avec QR vérifiable côté serveur."
        />
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-950">
                Carte de {activeChild?.full_name ?? 'votre enfant'}
              </p>
              <p className="mt-0.5 text-xs text-ink-500">
                Les montants exacts ne sont communiqués qu’aux personnes
                autorisées : le bloc financier suit votre droit de
                consultation.
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => setCardOpen(true)}
              disabled={!activeChild}
              className={cn('cursor-pointer')}
            >
              <IdCard size={15} aria-hidden="true" />
              Afficher la carte
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* Dialogs */}
      {activeChild ? (
        <StudentCardDialog
          open={cardOpen}
          studentId={activeChild.id}
          onClose={() => setCardOpen(false)}
        />
      ) : null}

      {proposeOpen && activeEnrollment && summary ? (
        <ProposeScheduleDialog
          open={proposeOpen}
          enrollment={activeEnrollment}
          remaining={summary.remaining}
          policy={policyQuery.data ?? null}
          onClose={() => setProposeOpen(false)}
          onSubmitted={() => scheduleQuery.refetch()}
        />
      ) : null}
    </div>
  );
}
