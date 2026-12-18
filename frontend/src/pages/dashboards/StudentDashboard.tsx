import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EChartsOption } from 'echarts';
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCheck,
  HandCoins,
  IdCard,
  ReceiptText,
  RefreshCw,
  Wallet,
} from 'lucide-react';

import type { ApiError } from '../../api/client';
import { message } from '../../api/notify';
import {
  fetchRecentNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  resolveNotificationLink,
} from '../../api/notifications';
import {
  fetchMyEnrollments,
  fetchMyFees,
  fetchMyFinancialSummary,
  fetchMySchedule,
  fetchMyStudent,
} from '../../api/student';
import type {
  FeeStatus,
  Notification,
  StudentFee,
} from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import PageHeader from '../../components/PageHeader';
import EchartCard from '../../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../../components/charts/useEcharts';
import KpiCard from '../../components/dashboard/KpiCard';
import SectionTitle from '../../components/dashboard/SectionTitle';
import ScheduleTimeline from '../../components/parent/ScheduleTimeline';
import StudentCardDialog from '../../components/parent/StudentCardDialog';
import StatusTag, { statusLabel } from '../../components/StatusTag';
import Button from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { cn } from '../../lib/cn';

/* ======================================================================
 *  Formatage et règles d'affichage
 * ==================================================================== */

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;

const df = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Message lisible à partir d'une erreur API normalisée. */
function toErrorMessage(error: unknown): string {
  const apiError = error as ApiError;
  return apiError.apiDetail ?? 'Impossible de charger les données.';
}

/** Ancienneté d'une notification (age_seconds fourni par le serveur). */
function ageLabel(seconds: number | null | undefined): string {
  if (seconds == null) return '';
  if (seconds < 60) return 'à l’instant';
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `il y a ${Math.floor(seconds / 3600)} h`;
  return `il y a ${Math.floor(seconds / 86400)} j`;
}

/** Ordre d'affichage et couleurs des statuts de frais. */
const FEE_STATUS_ORDER: FeeStatus[] = ['PAID', 'PARTIAL', 'PENDING', 'CANCELLED'];

const FEE_STATUS_COLORS: Record<string, string> = {
  PAID: CHART_COLORS.success,
  PARTIAL: CHART_COLORS.orange,
  PENDING: CHART_COLORS.grayLight,
  CANCELLED: CHART_COLORS.danger,
};

/** Raccourcis de l'étudiant : uniquement des routes ouvertes à son rôle. */
interface Shortcut {
  to: string;
  label: string;
  description: string;
  icon: typeof ReceiptText;
}

const SHORTCUTS: Shortcut[] = [
  {
    to: '/frais',
    label: 'Mes frais',
    description: 'Frais affectés à votre inscription.',
    icon: ReceiptText,
  },
  {
    to: '/paiements',
    label: 'Mes paiements',
    description: 'Paiements enregistrés et validés.',
    icon: HandCoins,
  },
  {
    to: '/carte',
    label: 'Ma carte numérique',
    description: 'Carte étudiante et QR de vérification.',
    icon: IdCard,
  },
  {
    to: '/notifications',
    label: 'Mes notifications',
    description: 'Toutes les alertes de votre compte.',
    icon: BellRing,
  },
];

/* ======================================================================
 *  Graphiques
 * ==================================================================== */

type Palette = ReturnType<typeof useChartPalette>;

/** Donut : montant net des frais par statut. */
function buildFeeStatusDonutOption(
  rows: Array<{ status: string; amount: number }>,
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
    },
    series: [
      {
        type: 'pie',
        radius: ['52%', '74%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
        label: { show: false },
        data: rows.map((row) => ({
          name: statusLabel(row.status),
          value: row.amount,
          itemStyle: {
            color: FEE_STATUS_COLORS[row.status] ?? CHART_COLORS.neutral,
          },
        })),
      },
    ],
  };
}

/** Barres : montant net de chaque frais vs montant déjà payé. */
function buildFeesBarOption(
  fees: StudentFee[],
  palette: Palette,
): EChartsOption {
  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value) => fcfa(Number(value)),
    },
    legend: {
      top: 0,
      textStyle: { color: palette.text },
    },
    grid: { left: 8, right: 16, top: 32, bottom: 24, containLabel: true },
    xAxis: {
      type: 'category',
      data: fees.map((fee) => fee.label),
      axisLine: { lineStyle: { color: palette.axisLine } },
      axisLabel: {
        color: palette.text,
        interval: 0,
        width: 100,
        overflow: 'truncate',
      },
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
        name: 'Net à payer',
        type: 'bar',
        barMaxWidth: 22,
        itemStyle: { color: CHART_COLORS.gray, borderRadius: [3, 3, 0, 0] },
        data: fees.map((fee) => fee.net_amount),
      },
      {
        name: 'Payé',
        type: 'bar',
        barMaxWidth: 22,
        itemStyle: { color: CHART_COLORS.orange, borderRadius: [3, 3, 0, 0] },
        data: fees.map((fee) => fee.paid_amount),
      },
    ],
  };
}

/* ======================================================================
 *  Dashboard Étudiant
 * ==================================================================== */

/**
 * Espace personnel de l'étudiant connecté.
 *
 * Tous les appels sont bornés côté serveur au dossier de l'étudiant :
 * `/students/`, `/enrollments/mine/`, `/payments/summary/`,
 * `/student-fees/`, `/schedules/`, `/student-cards/` et `/notifications/`.
 * La proposition d'échéancier reste réservée à l'espace parent.
 */
export default function StudentDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const palette = useChartPalette();
  const queryClient = useQueryClient();

  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');
  const [cardOpen, setCardOpen] = useState(false);
  const [busyNotificationId, setBusyNotificationId] = useState<string | null>(
    null,
  );
  const [markingAll, setMarkingAll] = useState(false);

  /* --- Dossier et inscriptions --------------------------------------- */

  const studentQuery = useQuery({
    queryKey: ['student', 'me'],
    queryFn: fetchMyStudent,
    staleTime: 5 * 60 * 1000,
  });

  const enrollmentsQuery = useQuery({
    queryKey: ['enrollments', 'mine'],
    queryFn: fetchMyEnrollments,
    staleTime: 60 * 1000,
  });

  const student = studentQuery.data ?? null;
  const enrollments = enrollmentsQuery.data ?? [];
  const activeEnrollmentId = selectedEnrollmentId || enrollments[0]?.id || '';
  const activeEnrollment =
    enrollments.find((item) => item.id === activeEnrollmentId) ?? null;

  const profileLoading = studentQuery.isLoading || enrollmentsQuery.isLoading;
  const profileError = studentQuery.isError
    ? toErrorMessage(studentQuery.error)
    : enrollmentsQuery.isError
      ? toErrorMessage(enrollmentsQuery.error)
      : null;

  /* --- Situation financière, frais, échéancier ----------------------- */

  const summaryQuery = useQuery({
    queryKey: ['payments', 'summary', 'me', activeEnrollmentId],
    queryFn: () => fetchMyFinancialSummary(activeEnrollmentId),
    enabled: Boolean(activeEnrollmentId),
  });

  const feesQuery = useQuery({
    queryKey: ['student-fees', 'me', activeEnrollmentId],
    queryFn: () => fetchMyFees(activeEnrollmentId),
    enabled: Boolean(activeEnrollmentId),
  });

  const scheduleQuery = useQuery({
    queryKey: ['schedules', 'me', activeEnrollmentId],
    queryFn: () => fetchMySchedule(activeEnrollmentId),
    enabled: Boolean(activeEnrollmentId),
  });

  const fees = useMemo(() => feesQuery.data ?? [], [feesQuery.data]);
  const summary = summaryQuery.data;
  const schedule = scheduleQuery.data ?? null;

  const feesError = feesQuery.isError ? toErrorMessage(feesQuery.error) : null;
  const scheduleError = scheduleQuery.isError
    ? toErrorMessage(scheduleQuery.error)
    : null;

  /* --- Notifications -------------------------------------------------- */

  const notificationsQuery = useQuery({
    queryKey: ['notifications', 'recent'],
    queryFn: () => fetchRecentNotifications(5),
    staleTime: 30 * 1000,
  });

  const notifications = notificationsQuery.data ?? [];
  const unreadCount = notifications.filter((item) => !item.is_read).length;

  async function refreshNotifications() {
    await queryClient.invalidateQueries({
      queryKey: ['notifications', 'recent'],
    });
  }

  async function handleMarkRead(row: Notification) {
    if (row.is_read) return;
    setBusyNotificationId(row.id);
    try {
      await markNotificationRead(row.id);
      await refreshNotifications();
    } catch (error) {
      message.error(
        (error as ApiError).apiDetail || 'Action impossible.',
      );
    } finally {
      setBusyNotificationId(null);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      const updated = await markAllNotificationsRead();
      message.success(
        `${updated} notification(s) marquée(s) comme lue(s).`,
      );
      await refreshNotifications();
    } catch (error) {
      message.error(
        (error as ApiError).apiDetail || 'Action impossible.',
      );
    } finally {
      setMarkingAll(false);
    }
  }

  async function openNotification(row: Notification) {
    if (!row.is_read) {
      try {
        await markNotificationRead(row.id);
        await refreshNotifications();
      } catch (error) {
        message.error(
          (error as ApiError).apiDetail || 'Action impossible.',
        );
      }
    }
    const target = resolveNotificationLink(row.link);
    if (target) navigate(target);
  }

  /* --- Graphiques des frais ------------------------------------------ */

  const feeDonutOption = useMemo(() => {
    const byStatus = new Map<string, number>();
    for (const fee of fees) {
      if (fee.status === 'CANCELLED') continue;
      byStatus.set(
        fee.status,
        (byStatus.get(fee.status) ?? 0) + fee.net_amount,
      );
    }
    const ordered = FEE_STATUS_ORDER.filter((status) => byStatus.has(status));
    return buildFeeStatusDonutOption(
      ordered.map((status) => ({
        status,
        amount: byStatus.get(status) ?? 0,
      })),
      palette,
    );
  }, [fees, palette]);

  const feesBarOption = useMemo(
    () => buildFeesBarOption(fees, palette),
    [fees, palette],
  );

  return (
    <div className="dash-palette min-h-[80vh] space-y-8 bg-canvas">
      <PageHeader
        title="Espace étudiant"
        description="Votre dossier, votre situation financière et votre échéancier."
      />

      {/* A : dossier étudiant */}
      <section>
        <SectionTitle
          title="Mon dossier"
          description="Informations de l’étudiant rattaché à votre compte."
        />
        {profileLoading ? (
          <LoadingState label="Chargement de votre dossier…" />
        ) : profileError ? (
          <ErrorState
            message={profileError}
            onRetry={() => {
              studentQuery.refetch();
              enrollmentsQuery.refetch();
            }}
          />
        ) : !student ? (
          <EmptyState
            icon={IdCard}
            title="Profil étudiant introuvable"
            description="Aucun dossier étudiant n’est rattaché à votre compte. Contactez la scolarité."
          />
        ) : (
          <Card>
            <CardContent className="space-y-5 pt-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  {student.photo_url ? (
                    <img
                      src={student.photo_url}
                      alt={`Photo de ${student.first_name} ${student.last_name}`}
                      className="h-14 w-14 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-tint-orange text-lg font-bold text-tint-orange-fg"
                    >
                      {student.first_name.charAt(0).toUpperCase()}
                      {student.last_name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-ink-950">
                      {student.first_name} {student.last_name}
                    </p>
                    <p className="text-sm tabular-nums text-ink-500">
                      {student.matricule}
                    </p>
                  </div>
                </div>
                <StatusTag value={student.status} />
              </div>

              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                    E-mail
                  </dt>
                  <dd className="mt-0.5 truncate text-sm text-ink-950">
                    {student.email || student.account_email || user?.email || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                    Téléphone
                  </dt>
                  <dd className="mt-0.5 text-sm text-ink-950">
                    {student.phone || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                    Adresse
                  </dt>
                  <dd className="mt-0.5 text-sm text-ink-950">
                    {student.address || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                    Né(e) le
                  </dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-ink-950">
                    {student.date_of_birth
                      ? df.format(new Date(`${student.date_of_birth}T00:00:00`))
                      : '—'}
                  </dd>
                </div>
              </dl>

              {student.parents.length > 0 ? (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-ink-500">
                    Parents rattachés
                  </p>
                  <ul className="mt-1.5 flex flex-wrap gap-2">
                    {student.parents.map((parent) => (
                      <li
                        key={parent.id}
                        className="rounded-full border border-ink-200 bg-ink-50 px-3 py-1 text-xs text-ink-700"
                      >
                        {parent.full_name}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {enrollments.length > 1 ? (
                <label className="block max-w-md text-xs font-medium text-ink-500">
                  Inscription suivie
                  <select
                    value={activeEnrollmentId}
                    onChange={(event) =>
                      setSelectedEnrollmentId(event.target.value)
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
            </CardContent>
          </Card>
        )}
      </section>

      {student && !activeEnrollment ? (
        <EmptyState
          icon={ReceiptText}
          title="Aucune inscription validée"
          description="Vos frais, votre échéancier et votre carte apparaîtront après validation de votre inscription par la scolarité."
        />
      ) : null}

      {student && activeEnrollment ? (
        <>
          {/* B : situation financière */}
          <section>
            <SectionTitle
              title="Situation financière"
              description={`Synthèse de l’inscription ${activeEnrollment.reference} · ${activeEnrollment.academic_year_name} · ${activeEnrollment.program_name} ${activeEnrollment.level_name}.`}
            />
            {summaryQuery.isLoading ? (
              <LoadingState label="Chargement de la situation financière…" />
            ) : summaryQuery.isError ? (
              <ErrorState
                message={toErrorMessage(summaryQuery.error)}
                onRetry={() => summaryQuery.refetch()}
              />
            ) : summary ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard
                  label="Total dû"
                  value={fcfa(summary.total_due)}
                  hint={`${nf.format(summary.fee_count)} frais rattaché(s)`}
                  icon={ReceiptText}
                  onClick={() => navigate('/frais')}
                />
                <KpiCard
                  label="Montant payé"
                  value={fcfa(summary.total_paid)}
                  hint="Paiements validés par le serveur"
                  icon={HandCoins}
                  tone="success"
                  onClick={() => navigate('/paiements')}
                />
                <KpiCard
                  label="Solde restant"
                  value={fcfa(summary.remaining)}
                  hint={
                    summary.remaining > 0 ? 'Reste à régler' : 'Dossier soldé'
                  }
                  icon={Wallet}
                  tone={summary.remaining > 0 ? 'danger' : 'success'}
                  onClick={() => navigate('/frais')}
                />
                <KpiCard
                  label="Taux de paiement"
                  value={`${summary.payment_percent} %`}
                  hint="Sur le total attendu"
                  icon={CalendarClock}
                  tone="accent"
                  progress={summary.payment_percent}
                  onClick={() => navigate('/frais')}
                />
              </div>
            ) : null}
          </section>

          {/* C : graphiques et détail des frais */}
          <section className="space-y-4">
            <SectionTitle
              title="Mes frais"
              description="Montants nets, paiements et statut de chaque frais."
            />
            <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
              <EchartCard
                title="Frais par statut"
                option={feeDonutOption}
                height={300}
                loading={feesQuery.isLoading}
                error={feesError}
                onRetry={() => feesQuery.refetch()}
                emptyLabel="Aucun frais affecté à cette inscription."
              />
              <EchartCard
                title="Net à payer vs payé"
                option={feesBarOption}
                height={300}
                loading={feesQuery.isLoading}
                error={feesError}
                onRetry={() => feesQuery.refetch()}
                emptyLabel="Aucun frais à comparer."
              />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Détail des frais</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {feesQuery.isLoading ? (
                  <LoadingState label="Chargement des frais…" />
                ) : feesError ? (
                  <ErrorState
                    message={feesError}
                    onRetry={() => feesQuery.refetch()}
                  />
                ) : fees.length === 0 ? (
                  <EmptyState
                    title="Aucun frais"
                    description="Aucun frais n’est rattaché à cette inscription pour le moment."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-ink-200 text-xs uppercase tracking-wide text-ink-500">
                        <tr>
                          <th scope="col" className="px-5 py-3 font-medium">
                            Frais
                          </th>
                          <th
                            scope="col"
                            className="px-5 py-3 text-right font-medium"
                          >
                            Net à payer
                          </th>
                          <th
                            scope="col"
                            className="px-5 py-3 text-right font-medium"
                          >
                            Payé
                          </th>
                          <th
                            scope="col"
                            className="px-5 py-3 text-right font-medium"
                          >
                            Reste
                          </th>
                          <th scope="col" className="px-5 py-3 font-medium">
                            Statut
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink-200">
                        {fees.map((fee) => (
                          <tr key={fee.id}>
                            <td className="px-5 py-3">
                              <p className="font-medium text-ink-950">
                                {fee.label}
                              </p>
                              <p className="mt-0.5 text-xs text-ink-500">
                                {fee.category_name}
                              </p>
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums text-ink-900">
                              {fcfa(fee.net_amount)}
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums text-ink-900">
                              {fcfa(fee.paid_amount)}
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums text-ink-900">
                              {fcfa(fee.remaining_amount)}
                            </td>
                            <td className="whitespace-nowrap px-5 py-3">
                              <StatusTag value={fee.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          {/* D : échéancier */}
          <section>
            <SectionTitle
              title="Échéancier"
              description="Échéancier en cours et tranches à régler pour votre inscription."
            />
            <ScheduleTimeline
              schedule={schedule}
              loading={scheduleQuery.isLoading}
              error={scheduleError}
              onRetry={() => scheduleQuery.refetch()}
              canPropose={false}
            />
            <p className="mt-3 text-xs text-ink-500">
              La proposition d’un échéancier est réservée à l’espace parent.
              Votre échéancier est examiné par le directeur.
            </p>
          </section>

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
                    Carte de {student.first_name} {student.last_name}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Présentez cette carte pour justifier de votre inscription.
                    Le QR code est vérifié en ligne par le serveur.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => setCardOpen(true)}
                  className="cursor-pointer"
                >
                  <IdCard size={15} aria-hidden="true" />
                  Afficher la carte
                </Button>
              </CardContent>
            </Card>
          </section>
        </>
      ) : null}

      {/* F : notifications récentes */}
      <section>
        <SectionTitle
          title="Notifications récentes"
          description="Les cinq dernières alertes adressées à votre compte."
          actions={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/notifications')}
            >
              Tout voir
              <ArrowRight size={14} aria-hidden="true" />
            </Button>
          }
        />
        <Card>
          <CardHeader className="flex-wrap">
            <CardTitle className="flex items-center gap-2">
              <BellRing size={16} aria-hidden="true" />
              Notifications
              {unreadCount > 0 ? (
                <span className="rounded-full bg-tint-orange px-2 py-0.5 text-xs font-semibold text-tint-orange-fg">
                  {unreadCount} non lue{unreadCount > 1 ? 's' : ''}
                </span>
              ) : null}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => notificationsQuery.refetch()}
              >
                <RefreshCw size={14} aria-hidden="true" />
                Rafraîchir
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleMarkAllRead}
                loading={markingAll}
                disabled={unreadCount === 0}
              >
                <CheckCheck size={14} aria-hidden="true" />
                Tout marquer comme lu
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {notificationsQuery.isLoading ? (
              <LoadingState label="Chargement des notifications…" />
            ) : notificationsQuery.isError ? (
              <ErrorState
                message={toErrorMessage(notificationsQuery.error)}
                onRetry={() => notificationsQuery.refetch()}
              />
            ) : notifications.length === 0 ? (
              <EmptyState
                icon={BellRing}
                title="Aucune notification"
                description="Les alertes de paiement et d’échéancier apparaîtront ici."
              />
            ) : (
              <ul className="divide-y divide-ink-200">
                {notifications.map((row) => {
                  const target = resolveNotificationLink(row.link);
                  return (
                    <li
                      key={row.id}
                      className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-start"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full',
                          row.is_read ? 'bg-ink-200' : 'bg-brand-500',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            'text-sm',
                            row.is_read
                              ? 'font-medium text-ink-700'
                              : 'font-semibold text-ink-950',
                          )}
                        >
                          {row.title}
                        </p>
                        <p className="mt-1 text-sm text-ink-500">
                          {row.message}
                        </p>
                        <p className="mt-1 text-xs text-ink-400">
                          {ageLabel(row.age_seconds)}
                          {!row.is_read ? (
                            <span className="sr-only"> — Non lue</span>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-1">
                        {target ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openNotification(row)}
                          >
                            <ArrowRight size={15} aria-hidden="true" />
                            Ouvrir
                          </Button>
                        ) : null}
                        {!row.is_read ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleMarkRead(row)}
                            loading={busyNotificationId === row.id}
                          >
                            Marquer comme lue
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* G : raccourcis */}
      <section>
        <SectionTitle
          title="Raccourcis"
          description="Accès directs à vos pages personnelles."
        />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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

      {/* Dialog carte numérique */}
      {student ? (
        <StudentCardDialog
          open={cardOpen}
          studentId={student.id}
          onClose={() => setCardOpen(false)}
        />
      ) : null}
    </div>
  );
}
