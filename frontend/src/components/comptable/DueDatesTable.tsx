import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock } from 'lucide-react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';

import { fetchInstallments } from '../../api/accountant';
import type { FlatInstallment } from '../../api/types';
import { cn } from '../../lib/cn';
import DataTable from '../ui/DataTable';
import StatusTag from '../StatusTag';

/** Formats de montant et de date (nombres tabulaires). */
const nf = new Intl.NumberFormat('fr-FR');
const df = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Date du jour en ISO (comparaison des retards). */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Nombre de jours de retard (0 si l'échéance est passée à venir). */
function daysLate(dueDate: string): number {
  const due = new Date(`${dueDate}T00:00:00`);
  const now = new Date(`${todayIso()}T00:00:00`);
  return Math.max(0, Math.round((now.getTime() - due.getTime()) / 86400000));
}

/** Onglets : échéances en retard / à venir (filtres serveur réels). */
const TABS = [
  { key: 'overdue', label: 'En retard', icon: AlertTriangle },
  { key: 'upcoming', label: 'À venir', icon: CalendarClock },
] as const;

type TabKey = (typeof TABS)[number]['key'];

/**
 * Section D du dashboard Comptable : tranches à surveiller,
 * séparées en « en retard » (overdue=true) et « à venir »
 * (due_after = aujourd'hui). Les deux états sont visuellement
 * distingués (badge + pastille de retard).
 */
export default function DueDatesTable() {
  const [tab, setTab] = useState<TabKey>('overdue');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const dueDate = todayIso();

  const installmentsQuery = useQuery({
    queryKey: ['installments', 'due', tab, page, pageSize],
    queryFn: () =>
      fetchInstallments({
        ...(tab === 'overdue' ? { overdue: 'true' as const } : {}),
        ...(tab === 'upcoming' ? { due_after: dueDate } : {}),
        page,
        page_size: pageSize,
      }),
  });

  const columns: LegacyColumnDef<FlatInstallment>[] = useMemo(
    () => [
      {
        accessorKey: 'student_name',
        header: 'Étudiant',
        cell: ({ getValue }) => (
          <span className="text-ink-900">{getValue() as string}</span>
        ),
      },
      {
        accessorKey: 'matricule',
        header: 'Matricule',
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap text-ink-700">
            {getValue() as string}
          </span>
        ),
        meta: { hideOnMobile: true },
      },
      {
        accessorKey: 'installment_number',
        header: 'Tranche',
        meta: { className: 'text-right' },
        cell: ({ getValue }) => (
          <span className="tabular-nums text-ink-700">
            n° {getValue() as number}
          </span>
        ),
      },
      {
        accessorKey: 'amount',
        header: 'Attendu',
        meta: { className: 'text-right' },
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap tabular-nums text-ink-950">
            {nf.format(getValue() as number)} FCFA
          </span>
        ),
      },
      {
        accessorKey: 'paid_amount',
        header: 'Payé',
        meta: { className: 'text-right' },
        cell: ({ getValue }) => {
          const paid = getValue() as number;
          return (
            <span
              className={cn(
                'whitespace-nowrap tabular-nums',
                paid > 0 ? 'text-[#16A34A]' : 'text-ink-500',
              )}
            >
              {nf.format(paid)} FCFA
            </span>
          );
        },
      },
      {
        accessorKey: 'due_date',
        header: 'Date limite',
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap tabular-nums text-ink-700">
            {df.format(new Date(getValue() as string))}
          </span>
        ),
      },
      {
        id: 'late',
        header: 'Retard',
        enableSorting: false,
        meta: { className: 'text-right' },
        cell: ({ row }) => {
          const late = row.original.is_overdue
            ? daysLate(row.original.due_date)
            : 0;
          if (late === 0) {
            return <span className="text-ink-400">—</span>;
          }
          return (
            <span
              className={cn(
                'inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
                'bg-[#fdecec] text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]',
              )}
            >
              {late} jour(s)
            </span>
          );
        },
      },
      {
        accessorKey: 'status',
        header: 'Statut',
        cell: ({ getValue }) => <StatusTag value={getValue() as string} />,
      },
    ],
    [],
  );

  const data = installmentsQuery.data?.results ?? [];
  const total = installmentsQuery.data?.count ?? 0;

  return (
    <div className="space-y-3">
      {/* Onglets : commutent réellement le filtre serveur. */}
      <div
        className="flex gap-1 rounded-lg border border-ink-200 p-1"
        role="tablist"
        aria-label="État des échéances"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(item.key);
                setPage(1);
              }}
              className={cn(
                'inline-flex h-8 flex-1 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium transition-colors sm:flex-none',
                active
                  ? 'bg-brand-500 text-night-900'
                  : 'text-ink-500 hover:text-ink-950',
              )}
            >
              <Icon size={14} aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      <DataTable
        columns={columns}
        data={data}
        loading={installmentsQuery.isLoading}
        error={
          installmentsQuery.isError
            ? (installmentsQuery.error as { apiDetail?: string }).apiDetail ??
              'Chargement des échéances impossible.'
            : null
        }
        onRetry={() => installmentsQuery.refetch()}
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        emptyTitle="Aucune échéance"
        emptyDescription={
          tab === 'overdue'
            ? 'Aucune tranche en retard de paiement.'
            : "Aucune échéance à venir pour l'instant."
        }
      />
    </div>
  );
}
