import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { EChartsOption } from 'echarts';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileClock,
  FileWarning,
  GraduationCap,
  Upload,
  UserRound,
  Users,
} from 'lucide-react';

import type { ApiError } from '../../api/client';
import { fetchScolariteData } from '../../api/scolarite';
import type { Enrollment, PaymentSchedule, Student } from '../../api/types';
import PageHeader from '../../components/PageHeader';
import EchartCard from '../../components/charts/EchartCard';
import { CHART_COLORS, useChartPalette } from '../../components/charts/useEcharts';
import AlertList, {
  type AlertItem,
} from '../../components/dashboard/AlertList';
import KpiCard from '../../components/dashboard/KpiCard';
import SectionTitle from '../../components/dashboard/SectionTitle';
import { statusLabel } from '../../components/StatusTag';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { cn } from '../../lib/cn';

/* ======================================================================
 *  Formatage et règles d'affichage
 * ==================================================================== */

const nf = new Intl.NumberFormat('fr-FR');

/** Listes vides stables : évitent de recréer un tableau à chaque rendu. */
const EMPTY_STUDENTS: Student[] = [];
const EMPTY_ENROLLMENTS: Enrollment[] = [];
const EMPTY_SCHEDULES: PaymentSchedule[] = [];

/** Message lisible à partir d'une erreur API normalisée. */
function toErrorMessage(error: unknown): string {
  const apiError = error as ApiError;
  return apiError.apiDetail ?? 'Impossible de charger les données.';
}

/**
 * Statuts d'échéancier qui couvrent une inscription : un échéancier
 * refusé ou annulé ne bloque pas le dossier.
 */
const ACTIVE_SCHEDULE_STATUSES = ['PENDING', 'APPROVED', 'COMPLETED'];

/** Ordre d'affichage et couleurs des statuts d'inscription. */
const ENROLLMENT_STATUS_ORDER = [
  'VALIDATED',
  'PENDING',
  'SUSPENDED',
  'CANCELLED',
];

const ENROLLMENT_STATUS_COLORS: Record<string, string> = {
  VALIDATED: CHART_COLORS.success,
  PENDING: CHART_COLORS.orange,
  SUSPENDED: CHART_COLORS.grayLight,
  CANCELLED: CHART_COLORS.danger,
};

/**
 * Pièces manquantes d'un dossier étudiant.
 * Définition explicite : téléphone, adresse ou parent rattaché manquant
 * (l'e-mail n'est pas requis pour un dossier complet).
 */
function missingParts(student: Student): string[] {
  const missing: string[] = [];
  if (!(student.phone ?? '').trim()) missing.push('téléphone');
  if (!(student.address ?? '').trim()) missing.push('adresse');
  if ((student.parents ?? []).length === 0) missing.push('parent');
  return missing;
}

/** Raccourcis : chaque entrée pointe vers une page autorisée au rôle. */
interface Shortcut {
  to: string;
  label: string;
  description: string;
  icon: typeof Users;
}

const SHORTCUTS: Shortcut[] = [
  {
    to: '/etudiants',
    label: 'Dossiers étudiants',
    description: 'Consulter et compléter les dossiers.',
    icon: Users,
  },
  {
    to: '/inscriptions',
    label: 'Inscriptions',
    description: 'Valider les inscriptions en attente.',
    icon: ClipboardList,
  },
  {
    to: '/echanciers',
    label: 'Échéanciers',
    description: 'Suivre les propositions et leur statut.',
    icon: CalendarClock,
  },
  {
    to: '/parents',
    label: 'Parents',
    description: 'Comptes et liens de parenté.',
    icon: UserRound,
  },
  {
    to: '/etudiants/import',
    label: 'Import d’étudiants',
    description: 'Importer un fichier CSV validé par le serveur.',
    icon: Upload,
  },
  {
    to: '/academique',
    label: 'Référentiel académique',
    description: 'Années, filières et niveaux.',
    icon: GraduationCap,
  },
];

/* ======================================================================
 *  Graphiques
 * ==================================================================== */

type Palette = ReturnType<typeof useChartPalette>;

/** Donut : nombre d'inscriptions par statut. */
function buildStatusDonutOption(
  rows: Array<{ status: string; count: number }>,
  palette: Palette,
): EChartsOption {
  return {
    tooltip: {
      trigger: 'item',
      valueFormatter: (value) => `${nf.format(Number(value))} inscription(s)`,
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
          value: row.count,
          itemStyle: {
            color: ENROLLMENT_STATUS_COLORS[row.status] ?? CHART_COLORS.neutral,
          },
        })),
      },
    ],
  };
}

/** Barres empilées : inscriptions par filière (validées / en attente). */
function buildProgramBarsOption(
  rows: Array<{ program: string; validated: number; pending: number }>,
  palette: Palette,
): EChartsOption {
  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value) => `${nf.format(Number(value))} inscription(s)`,
    },
    legend: {
      top: 0,
      textStyle: { color: palette.text },
    },
    grid: { left: 8, right: 16, top: 32, bottom: 24, containLabel: true },
    xAxis: {
      type: 'category',
      data: rows.map((row) => row.program),
      axisLine: { lineStyle: { color: palette.axisLine } },
      axisLabel: { color: palette.text, interval: 0, width: 110, overflow: 'truncate' },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: { lineStyle: { color: palette.splitLine } },
      axisLabel: { color: palette.text },
    },
    series: [
      {
        name: 'Validées',
        type: 'bar',
        stack: 'statuts',
        barMaxWidth: 28,
        itemStyle: { color: CHART_COLORS.success },
        data: rows.map((row) => row.validated),
      },
      {
        name: 'En attente',
        type: 'bar',
        stack: 'statuts',
        barMaxWidth: 28,
        itemStyle: { color: CHART_COLORS.orange, borderRadius: [3, 3, 0, 0] },
        data: rows.map((row) => row.pending),
      },
    ],
  };
}

/* ======================================================================
 *  Dashboard Scolarité
 * ==================================================================== */

/**
 * Espace Scolarité : pilotage des dossiers et des inscriptions.
 *
 * Toutes les données proviennent de `/students/`, `/enrollments/` et
 * `/schedules/` (endpoints autorisés au rôle SCOLARITE, périmètre borné
 * par le serveur). Aucune donnée ni montant financier n'est affiché ici :
 * les finances restent réservées au personnel financier, aux parents
 * autorisés et à l'étudiant.
 */
export default function ScolariteDashboard() {
  const navigate = useNavigate();
  const palette = useChartPalette();

  const dataQuery = useQuery({
    queryKey: ['scolarite', 'dashboard'],
    queryFn: fetchScolariteData,
    staleTime: 60 * 1000,
  });

  const students = dataQuery.data?.students ?? EMPTY_STUDENTS;
  const enrollments = dataQuery.data?.enrollments ?? EMPTY_ENROLLMENTS;
  const schedules = dataQuery.data?.schedules ?? EMPTY_SCHEDULES;

  /* --- Indicateurs et listes ----------------------------------------- */

  const pendingEnrollments = useMemo(
    () => enrollments.filter((item) => item.status === 'PENDING'),
    [enrollments],
  );

  const validatedCount = useMemo(
    () => enrollments.filter((item) => item.status === 'VALIDATED').length,
    [enrollments],
  );

  const validationRate =
    enrollments.length > 0
      ? Math.round((validatedCount / enrollments.length) * 100)
      : 0;

  const coveredEnrollmentIds = useMemo(
    () =>
      new Set(
        schedules
          .filter((item) => ACTIVE_SCHEDULE_STATUSES.includes(item.status))
          .map((item) => item.enrollment),
      ),
    [schedules],
  );

  const enrollmentsWithoutSchedule = useMemo(
    () =>
      enrollments.filter(
        (item) =>
          item.status === 'VALIDATED' && !coveredEnrollmentIds.has(item.id),
      ),
    [enrollments, coveredEnrollmentIds],
  );

  const incompleteStudents = useMemo(
    () =>
      students
        .map((student) => ({ student, missing: missingParts(student) }))
        .filter((entry) => entry.missing.length > 0),
    [students],
  );

  /* --- Alertes prioritaires ------------------------------------------ */

  const alerts = useMemo<AlertItem[]>(() => {
    const items: AlertItem[] = [];

    pendingEnrollments.slice(0, 4).forEach((item) => {
      items.push({
        id: `pending-${item.id}`,
        icon: FileClock,
        title: `Inscription ${item.reference} à valider`,
        description: `${item.student_name} · ${item.program_name} ${item.level_name}`,
        tone: 'warning',
        to: '/inscriptions',
      });
    });

    enrollmentsWithoutSchedule.slice(0, 4).forEach((item) => {
      items.push({
        id: `no-schedule-${item.id}`,
        icon: CalendarClock,
        title: `Échéancier absent : ${item.student_name}`,
        description: `${item.reference} · ${item.program_name} ${item.level_name}`,
        tone: 'info',
        to: '/inscriptions',
      });
    });

    incompleteStudents.slice(0, 4).forEach(({ student, missing }) => {
      items.push({
        id: `incomplete-${student.id}`,
        icon: FileWarning,
        title: `Dossier incomplet : ${student.last_name} ${student.first_name}`,
        description: `${student.matricule} · manque : ${missing.join(', ')}`,
        tone: 'info',
        to: '/etudiants',
      });
    });

    return items;
  }, [pendingEnrollments, enrollmentsWithoutSchedule, incompleteStudents]);

  /* --- Graphiques ----------------------------------------------------- */

  const statusDonutOption = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of enrollments) {
      counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
    }
    const ordered = [
      ...ENROLLMENT_STATUS_ORDER.filter((status) => counts.has(status)),
      ...[...counts.keys()].filter(
        (status) => !ENROLLMENT_STATUS_ORDER.includes(status),
      ),
    ];
    return buildStatusDonutOption(
      ordered.map((status) => ({ status, count: counts.get(status) ?? 0 })),
      palette,
    );
  }, [enrollments, palette]);

  const programBarsOption = useMemo(() => {
    const byProgram = new Map<
      string,
      { program: string; validated: number; pending: number }
    >();
    for (const item of enrollments) {
      const key = item.program_name || 'Sans filière';
      const row =
        byProgram.get(key) ?? { program: key, validated: 0, pending: 0 };
      if (item.status === 'VALIDATED') row.validated += 1;
      if (item.status === 'PENDING') row.pending += 1;
      byProgram.set(key, row);
    }
    const rows = [...byProgram.values()].sort(
      (a, b) => b.validated + b.pending - (a.validated + a.pending),
    );
    return buildProgramBarsOption(rows, palette);
  }, [enrollments, palette]);

  const loading = dataQuery.isLoading;
  const error = dataQuery.isError ? toErrorMessage(dataQuery.error) : null;

  return (
    <div className="dash-palette min-h-[80vh] space-y-8 bg-canvas">
      <PageHeader
        title="Espace scolarité"
        description="Suivi des dossiers étudiants, des inscriptions et des échéanciers."
      />

      {loading ? (
        <LoadingState label="Chargement du périmètre scolarité…" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => dataQuery.refetch()} />
      ) : (
        <>
          {/* A : indicateurs clés */}
          <section>
            <SectionTitle
              title="Pilotage des inscriptions"
              description="Compteurs calculés à partir des dossiers et inscriptions servis par l’API."
            />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                label="Inscriptions à valider"
                value={nf.format(pendingEnrollments.length)}
                hint={`${nf.format(enrollments.length)} inscription(s) au total`}
                icon={FileClock}
                tone={pendingEnrollments.length > 0 ? 'accent' : 'default'}
                onClick={() => navigate('/inscriptions')}
              />
              <KpiCard
                label="Dossiers incomplets"
                value={nf.format(incompleteStudents.length)}
                hint={`Sur ${nf.format(students.length)} étudiant(s)`}
                icon={FileWarning}
                tone={incompleteStudents.length > 0 ? 'danger' : 'default'}
                onClick={() => navigate('/etudiants')}
              />
              <KpiCard
                label="Sans échéancier actif"
                value={nf.format(enrollmentsWithoutSchedule.length)}
                hint="Inscriptions validées à couvrir"
                icon={CalendarClock}
                tone={
                  enrollmentsWithoutSchedule.length > 0 ? 'accent' : 'default'
                }
                onClick={() => navigate('/inscriptions')}
              />
              <KpiCard
                label="Taux de validation"
                value={`${validationRate} %`}
                hint={`${nf.format(validatedCount)} validée(s) sur ${nf.format(enrollments.length)}`}
                icon={CheckCircle2}
                tone="success"
                progress={validationRate}
                onClick={() => navigate('/inscriptions')}
              />
            </div>
          </section>

          {/* B : graphiques */}
          <section className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <div>
              <SectionTitle
                title="Statuts des inscriptions"
                description="Répartition de toutes les inscriptions par statut."
              />
              <EchartCard
                title="Inscriptions par statut"
                option={statusDonutOption}
                height={300}
                emptyLabel="Aucune inscription enregistrée."
              />
            </div>
            <div>
              <SectionTitle
                title="Inscriptions par filière"
                description="Validées et en attente, filière par filière."
              />
              <EchartCard
                title="Validées / en attente par filière"
                option={programBarsOption}
                height={300}
                emptyLabel="Aucune inscription à répartir."
              />
            </div>
          </section>

          {/* C : actions prioritaires */}
          <section>
            <SectionTitle
              title="Actions prioritaires"
              description="Inscriptions en attente, échéanciers manquants et dossiers à compléter."
            />
            <AlertList
              title="À traiter"
              items={alerts}
              onNavigate={(to) => navigate(to)}
              emptyLabel="Aucune inscription en attente, aucun dossier incomplet et chaque inscription validée dispose d’un échéancier actif."
            />
          </section>

          {/* D : listes détaillées */}
          <section className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Card className="flex flex-col">
              <CardHeader>
                <CardTitle>
                  Inscriptions sans échéancier actif (
                  {nf.format(enrollmentsWithoutSchedule.length)})
                </CardTitle>
              </CardHeader>
              <CardContent className="flex-1 p-0">
                {enrollmentsWithoutSchedule.length === 0 ? (
                  <EmptyState
                    title="Toutes les inscriptions sont couvertes"
                    description="Chaque inscription validée dispose d’un échéancier en attente, approuvé ou terminé."
                  />
                ) : (
                  <ul className="max-h-80 divide-y divide-ink-200 overflow-auto">
                    {enrollmentsWithoutSchedule.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigate('/inscriptions')}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-ink-50 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-ink-950">
                              {item.student_name}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-ink-500">
                              {item.reference} · {item.program_name}{' '}
                              {item.level_name}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-medium text-ink-500">
                            {item.academic_year_name}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="flex flex-col">
              <CardHeader>
                <CardTitle>
                  Dossiers incomplets ({nf.format(incompleteStudents.length)})
                </CardTitle>
              </CardHeader>
              <CardContent className="flex-1 p-0">
                {incompleteStudents.length === 0 ? (
                  <EmptyState
                    title="Aucun dossier incomplet"
                    description="Tous les étudiants rattachés disposent d’un téléphone, d’une adresse et d’un parent."
                  />
                ) : (
                  <ul className="max-h-80 divide-y divide-ink-200 overflow-auto">
                    {incompleteStudents.map(({ student, missing }) => (
                      <li key={student.id}>
                        <button
                          type="button"
                          onClick={() => navigate('/etudiants')}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-ink-50 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-ink-950">
                              {student.last_name} {student.first_name}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-ink-500">
                              {student.matricule} · manque :{' '}
                              {missing.join(', ')}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-medium text-ink-500">
                            Compléter
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </section>

          <p className="text-xs text-ink-500">
            Définition d’un dossier incomplet : téléphone, adresse ou parent
            manquant (l’e-mail n’est pas requis). Aucune donnée financière
            n’est affichée dans cet espace.
          </p>

          {/* E : raccourcis */}
          <section>
            <SectionTitle
              title="Raccourcis"
              description="Accès directs aux pages de la scolarité."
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
        </>
      )}
    </div>
  );
}
