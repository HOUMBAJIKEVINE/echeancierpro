import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, Search } from 'lucide-react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';

import { fetchPayments, fetchPrograms } from '../../api/accountant';
import type { Payment } from '../../api/types';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { cn } from '../../lib/cn';
import Button from '../ui/Button';
import DataTable from '../ui/DataTable';
import { Dialog } from '../ui/Dialog';
import StatusTag, { statusLabel } from '../StatusTag';

/** Libellés des moyens de paiement réellement présents dans le système. */
const METHOD_LABELS: Record<string, string> = {
  CASH: 'Espèces',
  BANK_TRANSFER: 'Virement',
  MOBILE_MONEY: 'Mobile Money',
  CHEQUE: 'Chèque',
  OTHER: 'Autre',
};

/** Formats de date et de montant (nombres tabulaires, cf. skill). */
const nf = new Intl.NumberFormat('fr-FR');
const df = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Champ de filtre générique : libellé + contrôle, empilé sur mobile. */
function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-500">
      {label}
      {children}
    </label>
  );
}

const CONTROL_CLASS =
  'h-9 rounded-lg border border-ink-200 bg-surface px-2.5 text-sm text-ink-700 ' +
  'transition-colors hover:border-ink-400 focus-visible:outline-2 ' +
  'focus-visible:ring-2 focus-visible:ring-brand-500/40';

/** Détail d'un paiement : consultation seule (source de vérité ISGG). */
function PaymentDetailDialog({
  payment,
  onClose,
}: {
  payment: Payment | null;
  onClose: () => void;
}) {
  if (!payment) return null;

  const rows: Array<[string, string]> = [
    ['Référence', payment.reference],
    ['Étudiant', payment.student_name],
    ['Matricule', payment.student_matricule],
    ['Filière', payment.program_name || '—'],
    ['Frais', payment.fee_label],
    ['Montant', `${nf.format(payment.amount)} FCFA`],
    ['Payé sur ce frais', `${nf.format(payment.paid_on_fee)} FCFA`],
    ['Reste du frais', `${nf.format(payment.fee_remaining)} FCFA`],
    ['Date', df.format(new Date(payment.payment_date))],
    ['Moyen', METHOD_LABELS[payment.method] ?? payment.method_display],
    ['Statut', statusLabel(payment.status)],
    ['Reçu officiel', payment.official_receipt_reference || '—'],
    ['Enregistré par', payment.created_by_email],
    [
      'Validé par',
      payment.validated_by_email ?? '—',
    ],
    ['Source', payment.source],
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Paiement ${payment.reference}`}
      description="Lecture seule : les paiements proviennent du système officiel."
      className="max-w-xl"
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {rows.map(([term, value]) => (
          <div key={term} className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
              {term}
            </dt>
            <dd className="mt-0.5 truncate text-sm text-ink-900">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 rounded-lg border border-ink-200 bg-ink-50 p-3">
        <p className="text-xs text-ink-500">
          Le statut d'un paiement est géré par le serveur (validation,
          annulation) : il ne peut pas être modifié depuis ce tableau.
        </p>
      </div>
    </Dialog>
  );
}

/**
 * Section C du dashboard Comptable : tableau des derniers paiements
 * avec recherche, filtres (dates, statut, filière), pagination serveur
 * et consultation du détail.
 */
export default function PaymentsTable() {
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('');
  const [program, setProgram] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [detail, setDetail] = useState<Payment | null>(null);

  const search = useDebouncedValue(searchInput.trim());

  const paymentsQuery = useQuery({
    queryKey: [
      'payments',
      'table',
      search,
      status,
      program,
      dateFrom,
      dateTo,
      page,
      pageSize,
    ],
    queryFn: () =>
      fetchPayments({
        search: search || undefined,
        status: status || undefined,
        program: program || undefined,
        payment_date_after: dateFrom || undefined,
        payment_date_before: dateTo || undefined,
        page,
        page_size: pageSize,
      }),
  });

  const programsQuery = useQuery({
    queryKey: ['programs'],
    queryFn: fetchPrograms,
    staleTime: 5 * 60 * 1000,
  });

  const resetPage = () => setPage(1);

  const columns: LegacyColumnDef<Payment>[] = useMemo(
    () => [
      {
        accessorKey: 'reference',
        header: 'Référence',
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap font-medium text-ink-950">
            {getValue() as string}
          </span>
        ),
      },
      {
        accessorKey: 'student_name',
        header: 'Étudiant',
        cell: ({ getValue }) => (
          <span className="text-ink-900">{getValue() as string}</span>
        ),
      },
      {
        accessorKey: 'student_matricule',
        header: 'Matricule',
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap text-ink-700">
            {getValue() as string}
          </span>
        ),
        meta: { hideOnMobile: true },
      },
      {
        accessorKey: 'program_name',
        header: 'Filière',
        cell: ({ getValue }) => (getValue() as string) || '—',
        meta: { hideOnMobile: true },
      },
      {
        accessorKey: 'amount',
        header: 'Montant',
        meta: { className: 'text-right' },
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap tabular-nums text-ink-950">
            {nf.format(getValue() as number)} FCFA
          </span>
        ),
      },
      {
        accessorKey: 'payment_date',
        header: 'Date',
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap tabular-nums text-ink-700">
            {df.format(new Date(getValue() as string))}
          </span>
        ),
      },
      {
        accessorKey: 'method',
        header: 'Moyen',
        cell: ({ getValue }) => {
          const method = getValue() as string;
          return METHOD_LABELS[method] ?? method;
        },
        meta: { hideOnMobile: true },
      },
      {
        accessorKey: 'status',
        header: 'Statut',
        cell: ({ getValue }) => <StatusTag value={getValue() as string} />,
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="inline-flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Consulter le détail du paiement ${row.original.reference}`}
              onClick={(event) => {
                event.stopPropagation();
                setDetail(row.original);
              }}
            >
              <Eye size={15} aria-hidden="true" />
              Détail
            </Button>
          </span>
        ),
        meta: { className: 'text-right' },
      },
    ],
    [],
  );

  const data = paymentsQuery.data?.results ?? [];
  const total = paymentsQuery.data?.count ?? 0;

  return (
    <div className="space-y-3">
      {/* Filtres : chaque contrôle modifie réellement la requête serveur. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <FilterField label="Recherche">
          <span className="relative block">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value);
                resetPage();
              }}
              placeholder="Référence, nom, matricule…"
              className={cn(CONTROL_CLASS, 'w-full pl-8')}
            />
          </span>
        </FilterField>

        <FilterField label="Statut">
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              resetPage();
            }}
            className={cn(CONTROL_CLASS, 'w-full')}
          >
            <option value="">Tous les statuts</option>
            <option value="VALIDATED">Validé</option>
            <option value="REGISTERED">Enregistré</option>
            <option value="CANCELLED">Annulé</option>
          </select>
        </FilterField>

        <FilterField label="Filière">
          <select
            value={program}
            onChange={(event) => {
              setProgram(event.target.value);
              resetPage();
            }}
            className={cn(CONTROL_CLASS, 'w-full')}
          >
            <option value="">Toutes les filières</option>
            {(programsQuery.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField label="Du">
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => {
              setDateFrom(event.target.value);
              resetPage();
            }}
            className={cn(CONTROL_CLASS, 'w-full')}
          />
        </FilterField>

        <FilterField label="Au">
          <input
            type="date"
            value={dateTo}
            onChange={(event) => {
              setDateTo(event.target.value);
              resetPage();
            }}
            className={cn(CONTROL_CLASS, 'w-full')}
          />
        </FilterField>
      </div>

      <DataTable
        columns={columns}
        data={data}
        loading={paymentsQuery.isLoading}
        error={
          paymentsQuery.isError
            ? (paymentsQuery.error as { apiDetail?: string }).apiDetail ??
              'Chargement des paiements impossible.'
            : null
        }
        onRetry={() => paymentsQuery.refetch()}
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        emptyTitle="Aucun paiement"
        emptyDescription={
          search || status || program || dateFrom || dateTo
            ? "Aucun paiement ne correspond à ces filtres."
            : 'Les paiements enregistrés apparaîtront ici.'
        }
      />

      <PaymentDetailDialog payment={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
