import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search, UserRound } from 'lucide-react';

import {
  fetchEnrollmentPayments,
  fetchEnrollmentSummary,
  fetchEnrollmentsByStudent,
  fetchScheduleByEnrollment,
  fetchStudentFees,
  fetchStudents,
} from '../../api/accountant';
import type { Student } from '../../api/types';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { cn } from '../../lib/cn';
import StatusTag from '../StatusTag';
import Button from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { ErrorState, LoadingState } from '../ui/States';

/** Formats de montant et de date. */
const nf = new Intl.NumberFormat('fr-FR');
const df = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;

/** Une ligne de synthèse (libellé + valeur). */
function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-ink-200 py-2 last:border-0">
      <span className="text-sm text-ink-500">{label}</span>
      <span className="text-sm font-semibold tabular-nums text-ink-950">
        {value}
      </span>
    </div>
  );
}

/**
 * Fiche financière d'un étudiant (Section E) : synthèse, frais,
 * échéancier et historique des paiements — ouverts après sélection
 * d'un étudiant dans la recherche rapide.
 */
function StudentFinanceDialog({
  student,
  onClose,
}: {
  student: Student;
  onClose: () => void;
}) {
  const [enrollmentId, setEnrollmentId] = useState('');

  const enrollmentsQuery = useQuery({
    queryKey: ['enrollments', 'student', student.id],
    queryFn: () => fetchEnrollmentsByStudent(student.id),
  });

  const enrollments = enrollmentsQuery.data ?? [];
  const activeId = enrollmentId || enrollments[0]?.id || '';

  const summaryQuery = useQuery({
    queryKey: ['payments', 'summary', activeId],
    queryFn: () => fetchEnrollmentSummary(activeId),
    enabled: Boolean(activeId),
  });
  const feesQuery = useQuery({
    queryKey: ['student-fees', activeId],
    queryFn: () => fetchStudentFees(activeId),
    enabled: Boolean(activeId),
  });
  const paymentsQuery = useQuery({
    queryKey: ['payments', 'enrollment', activeId],
    queryFn: () => fetchEnrollmentPayments(activeId),
    enabled: Boolean(activeId),
  });
  const scheduleQuery = useQuery({
    queryKey: ['schedules', 'enrollment', activeId],
    queryFn: () => fetchScheduleByEnrollment(activeId),
    enabled: Boolean(activeId),
  });

  const summary = summaryQuery.data;
  const fees = feesQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];
  const installments = scheduleQuery.data?.installments ?? [];
  const selectedEnrollment = enrollments.find((item) => item.id === activeId);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`${student.last_name} ${student.first_name}`}
      description={`Fiche financière · ${student.matricule}`}
      className="max-w-3xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fermer
        </Button>
      }
    >
      {enrollmentsQuery.isLoading ? (
        <LoadingState label="Chargement du dossier…" />
      ) : enrollmentsQuery.isError ? (
        <ErrorState
          message="Impossible de charger les inscriptions de cet étudiant."
          onRetry={() => enrollmentsQuery.refetch()}
        />
      ) : enrollments.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-500">
          Aucune inscription enregistrée pour cet étudiant.
        </p>
      ) : (
        <div className="space-y-5">
          {/* Sélecteur d'inscription si l'étudiant a plusieurs dossiers. */}
          {enrollments.length > 1 ? (
            <label className="block text-xs font-medium text-ink-500">
              Inscription
              <select
                value={activeId}
                onChange={(event) => setEnrollmentId(event.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-ink-200 bg-surface px-2.5 text-sm text-ink-700 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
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

          {selectedEnrollment ? (
            <p className="text-xs text-ink-500">
              {selectedEnrollment.academic_year_name} ·{' '}
              {selectedEnrollment.program_name} {selectedEnrollment.level_name}
            </p>
          ) : null}

          {/* Synthèse financière */}
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Situation financière
            </h3>
            {summaryQuery.isLoading ? (
              <LoadingState label="Chargement de la synthèse…" />
            ) : summary ? (
              <div className="mt-2">
                <SummaryRow
                  label="Frais de scolarité"
                  value={fcfa(summary.total_due)}
                />
                <SummaryRow
                  label="Montant payé"
                  value={fcfa(summary.total_paid)}
                />
                <SummaryRow
                  label="Solde restant"
                  value={fcfa(summary.remaining)}
                />
                <SummaryRow
                  label="Taux de paiement"
                  value={`${summary.payment_percent} %`}
                />
              </div>
            ) : (
              <p className="mt-2 text-sm text-ink-500">
                Aucun frais enregistré sur cette inscription.
              </p>
            )}
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Frais */}
            <section>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                Frais ({fees.length})
              </h3>
              {feesQuery.isLoading ? (
                <LoadingState label="Chargement des frais…" />
              ) : fees.length === 0 ? (
                <p className="mt-2 text-sm text-ink-500">Aucun frais.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {fees.map((fee) => (
                    <li
                      key={fee.id}
                      className="rounded-lg border border-ink-200 p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0 text-sm font-medium text-ink-950">
                          {fee.label}
                        </span>
                        <StatusTag value={fee.status} />
                      </div>
                      <p className="mt-1 text-xs tabular-nums text-ink-500">
                        {fcfa(fee.net_amount)} · payé {fcfa(fee.paid_amount)} ·
                        reste {fcfa(fee.remaining_amount)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Échéancier */}
            <section>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                Échéancier
              </h3>
              {scheduleQuery.isLoading ? (
                <LoadingState label="Chargement de l'échéancier…" />
              ) : installments.length === 0 ? (
                <p className="mt-2 text-sm text-ink-500">
                  Aucune tranche planifiée.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {installments.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-ink-200 p-3"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink-950">
                          Tranche n° {item.installment_number}
                        </span>
                        <span className="block text-xs tabular-nums text-ink-500">
                          {fcfa(item.amount)} ·{' '}
                          {df.format(new Date(item.due_date))}
                        </span>
                      </span>
                      <StatusTag value={item.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Historique des paiements */}
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Historique des paiements ({payments.length})
            </h3>
            {paymentsQuery.isLoading ? (
              <LoadingState label="Chargement de l'historique…" />
            ) : payments.length === 0 ? (
              <p className="mt-2 text-sm text-ink-500">
                Aucun paiement confirmé.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-ink-200 rounded-lg border border-ink-200">
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <span className="min-w-0 text-sm text-ink-900">
                      <span className="font-medium">{payment.reference}</span>
                      <span className="ml-2 text-ink-500">
                        {df.format(new Date(payment.payment_date))}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-sm tabular-nums text-ink-950">
                        {fcfa(payment.amount)}
                      </span>
                      <StatusTag value={payment.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}

/**
 * Section E du dashboard Comptable : recherche rapide d'un étudiant
 * (nom, prénom, matricule) puis ouverture de sa fiche financière.
 */
export default function StudentFinanceSearch() {
  const [input, setInput] = useState('');
  const [selected, setSelected] = useState<Student | null>(null);
  const [open, setOpen] = useState(false);

  const search = useDebouncedValue(input.trim());

  const studentsQuery = useQuery({
    queryKey: ['students', 'search', search],
    queryFn: () => fetchStudents(search),
    enabled: search.length >= 2,
  });

  const results = search.length >= 2 ? studentsQuery.data ?? [] : [];

  return (
    <div className="space-y-3">
      <label className="block text-xs font-medium text-ink-500">
        Rechercher un étudiant
        <span className="relative mt-1 block">
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
          />
          <input
            type="search"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Nom, prénom ou matricule…"
            aria-label="Nom, prénom ou matricule"
            className="h-11 w-full rounded-lg border border-ink-200 bg-surface pl-9 pr-3 text-sm text-ink-700 transition-colors hover:border-ink-400 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
          />
        </span>
      </label>

      {search.length >= 2 ? (
        <div className="rounded-xl border border-ink-200 bg-surface">
          {studentsQuery.isLoading ? (
            <p className="flex items-center gap-2 px-4 py-3 text-sm text-ink-500">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              Recherche en cours…
            </p>
          ) : studentsQuery.isError ? (
            <p className="px-4 py-3 text-sm text-[#b91c1c]">
              Recherche impossible. Réessayez.
            </p>
          ) : results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-500">
              Aucun étudiant ne correspond à « {search} ».
            </p>
          ) : (
            <ul className="divide-y divide-ink-200">
              {results.map((student) => (
                <li key={student.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(student);
                      setOpen(true);
                      setInput('');
                    }}
                    className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-ink-50 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                  >
                    <span
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                        'bg-tint-neutral text-tint-neutral-fg',
                      )}
                    >
                      <UserRound size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink-950">
                        {student.last_name} {student.first_name}
                      </span>
                      <span className="block truncate text-xs text-ink-500">
                        {student.matricule}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-ink-500">
          Saisissez au moins 2 caractères pour lancer la recherche.
        </p>
      )}

      {selected && open ? (
        <StudentFinanceDialog
          student={selected}
          onClose={() => {
            setOpen(false);
            setSelected(null);
          }}
        />
      ) : null}
    </div>
  );
}
