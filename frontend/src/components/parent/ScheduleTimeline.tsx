import { CalendarPlus, FileText } from 'lucide-react';

import type { PaymentSchedule } from '../../api/types';
import { cn } from '../../lib/cn';
import StatusTag from '../StatusTag';
import Button from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { EmptyState, ErrorState, Skeleton } from '../ui/States';

/** Formats de montant et de date. */
const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;
const df = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Date du jour en ISO (calcul des retards). */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Nombre de jours de retard d'une échéance passée. */
function daysLate(dueDate: string): number {
  const due = new Date(`${dueDate}T00:00:00`);
  const now = new Date(`${todayIso()}T00:00:00`);
  return Math.max(0, Math.round((now.getTime() - due.getTime()) / 86400000));
}

/** Props de la timeline. */
interface ScheduleTimelineProps {
  schedule: PaymentSchedule | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** Affiche le bouton de proposition (conditions réunies). */
  canPropose?: boolean;
  onPropose?: () => void;
}

/**
 * Section « Échéancier » du dashboard Parent : statut de la
 * proposition, avancement puis timeline des tranches (date,
 * montant, payé, statut, retard). Sans échéancier : état vide
 * honnête + proposition si les conditions le permettent.
 */
export default function ScheduleTimeline({
  schedule,
  loading = false,
  error = null,
  onRetry,
  canPropose = false,
  onPropose,
}: ScheduleTimelineProps) {
  if (loading) {
    return (
      <Card aria-busy="true">
        <CardContent className="space-y-3 pt-6">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  if (!schedule) {
    return (
      <div className="space-y-3">
        <EmptyState
          title="Aucun échéancier"
          description="Aucune proposition d’échéancier n’existe pour cette inscription."
        />
        {canPropose ? (
          <div className="flex justify-center">
            <Button onClick={onPropose}>
              <CalendarPlus size={15} aria-hidden="true" />
              Proposer un échéancier
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  const installments = schedule.installments;
  const planned = installments.reduce((sum, item) => sum + item.amount, 0);
  const paid = installments.reduce((sum, item) => sum + item.paid_amount, 0);
  const progress = planned > 0 ? Math.round((paid / planned) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* En-tête : statut de la proposition */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <FileText size={16} aria-hidden="true" />
            Échéancier {schedule.reference}
          </CardTitle>
          <StatusTag value={schedule.status} />
        </CardHeader>
        <CardContent className="space-y-4">
          {schedule.status === 'REJECTED' && schedule.rejection_reason ? (
            <p className="rounded-lg border border-[#fca5a5] bg-[#fdecec] px-3 py-2 text-sm text-[#b91c1c] dark:border-[#7f1d1d] dark:bg-[#3a1717] dark:text-[#f87171]">
              Motif du refus : {schedule.rejection_reason}
            </p>
          ) : null}

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                Montant total
              </dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink-950">
                {fcfa(schedule.total_amount)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                Tranches
              </dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink-950">
                {installments.length}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                Date limite
              </dt>
              <dd className="mt-0.5 text-sm tabular-nums text-ink-900">
                {df.format(new Date(schedule.deadline))}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
                Solde du dossier
              </dt>
              <dd className="mt-0.5 text-sm tabular-nums text-ink-900">
                {fcfa(schedule.balance_remaining)}
              </dd>
            </div>
          </dl>

          {/* Avancement des tranches */}
          <div>
            <div className="flex items-baseline justify-between text-xs text-ink-500">
              <span>Tranches payées</span>
              <span className="tabular-nums">
                {fcfa(paid)} sur {fcfa(planned)} ({progress} %)
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Avancement des tranches"
              className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-ink-100"
            >
              <div
                className="h-full rounded-full bg-brand-500 transition-all"
                style={{ width: `${Math.min(100, progress)}%` }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Timeline des tranches */}
      <ol className="space-y-3">
        {installments.map((item) => {
          const late = item.is_overdue ? daysLate(item.due_date) : 0;
          return (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-200 bg-surface px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums',
                    item.status === 'PAID'
                      ? 'bg-tint-success text-tint-success-fg'
                      : late > 0
                        ? 'bg-[#fdecec] text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]'
                        : 'bg-tint-neutral text-tint-neutral-fg',
                  )}
                >
                  {item.installment_number}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink-950">
                    Échéance du{' '}
                    <span className="tabular-nums">
                      {df.format(new Date(item.due_date))}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-500">
                    {fcfa(item.amount)} · payé {fcfa(item.paid_amount)} · reste{' '}
                    {fcfa(item.remaining_amount)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {late > 0 ? (
                  <span className="inline-flex whitespace-nowrap rounded-full bg-[#fdecec] px-2 py-0.5 text-xs font-medium text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]">
                    {late} jour(s) de retard
                  </span>
                ) : null}
                <StatusTag value={item.status} />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
