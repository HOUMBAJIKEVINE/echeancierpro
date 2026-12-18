import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CalendarPlus, Send } from 'lucide-react';

import { proposeSchedule } from '../../api/parent';
import type { ApiError } from '../../api/client';
import type { Enrollment, SchedulePolicy } from '../../api/types';
import { cn } from '../../lib/cn';
import Button from '../ui/Button';
import { Dialog } from '../ui/Dialog';

/** Formats de montant et de date. */
const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;
const dfShort = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Date ISO (AAAA-MM-JJ) décalée de `days` jours. */
function isoPlusDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Chemin de contrôle du formulaire. */
const CONTROL_CLASS =
  'h-9 rounded-lg border border-ink-200 bg-surface px-2.5 text-sm text-ink-700 ' +
  'transition-colors hover:border-ink-400 focus-visible:outline-2 ' +
  'focus-visible:ring-2 focus-visible:ring-brand-500/40';

/** Props du dialog de proposition. */
interface ProposeScheduleDialogProps {
  open: boolean;
  enrollment: Enrollment;
  /** Solde restant exact : les tranches doivent l'épuiser. */
  remaining: number;
  policy: SchedulePolicy | null;
  onClose: () => void;
  /** Appelé après un dépôt réussi (rafraîchir l'échéancier). */
  onSubmitted: () => void;
}

/**
 * Formulaire de proposition d'échéancier (parent) :
 * - 2 à 6 tranches réparties à parts égales sur le solde restant ;
 * - dates strictement croissantes, limitées à la date politique ;
 * - le serveur revérifie tout (montant exact du solde, unicité).
 */
export default function ProposeScheduleDialog({
  open,
  enrollment,
  remaining,
  policy,
  onClose,
  onSubmitted,
}: ProposeScheduleDialogProps) {
  const [count, setCount] = useState(3);
  const [startDate, setStartDate] = useState(isoPlusDays(7));
  const [endDate, setEndDate] = useState(
    policy?.balance_deadline ?? isoPlusDays(90),
  );
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const startMs = new Date(`${startDate}T00:00:00`).getTime();
  const endMs = new Date(`${endDate}T00:00:00`).getTime();
  const spanDays = Math.round((endMs - startMs) / 86400000);

  /** Dates réparties à intervalle constant (strictement croissantes). */
  const dates = useMemo(() => {
    if (spanDays < count - 1) return [];
    return Array.from({ length: count }, (_, index) => {
      const offset = Math.round((index * spanDays) / (count - 1));
      const date = new Date(startMs + offset * 86400000);
      return date.toISOString().slice(0, 10);
    });
  }, [spanDays, count, startMs]);

  /** Montants égaux, le solde exactement réparti sur la dernière. */
  const amounts = useMemo(() => {
    const base = Math.floor(remaining / count);
    return Array.from({ length: count }, (_, index) =>
      index === count - 1 ? remaining - base * (count - 1) : base,
    );
  }, [remaining, count]);

  const totalPlanned = amounts.reduce((sum, amount) => sum + amount, 0);
  const deadlineExceeded =
    policy !== null && endDate > policy.balance_deadline;
  const datesValid = dates.length === count && spanDays >= count - 1;
  const amountsValid = remaining > 0 && totalPlanned === remaining;
  const canSubmit =
    datesValid && amountsValid && !deadlineExceeded && !submitting;

  /** Envoie la proposition au serveur (contrôles serveur inclus). */
  async function handleSubmit() {
    setFormError(null);
    if (!canSubmit) {
      setFormError(
        deadlineExceeded
          ? `Les échéances doivent être antérieures ou égales au ${dfShort.format(new Date(`${policy?.balance_deadline}T00:00:00`))}.`
          : 'Vérifiez les dates et les montants avant d’envoyer.',
      );
      return;
    }

    setSubmitting(true);
    try {
      await proposeSchedule({
        enrollment: enrollment.id,
        installments: dates.map((dueDate, index) => ({
          installment_number: index + 1,
          due_date: dueDate,
          amount: amounts[index],
        })),
        notes: notes.trim(),
      });
      toast.success('Proposition d’échéancier envoyée au directeur.');
      onSubmitted();
      onClose();
    } catch (err) {
      const apiError = err as ApiError;
      setFormError(
        apiError.apiDetail ?? 'Envoi impossible. Réessayez.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Proposer un échéancier"
      description={`${enrollment.student_name} · ${enrollment.reference}`}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button onClick={handleSubmit} loading={submitting}>
            <Send size={15} aria-hidden="true" />
            Envoyer la proposition
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Rappel : le solde doit être intégralement réparti. */}
        <div className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2.5">
          <p className="text-sm text-ink-700">
            Solde restant à répartir :{' '}
            <strong className="tabular-nums text-ink-950">
              {fcfa(remaining)}
            </strong>
            {policy ? (
              <span className="block text-xs text-ink-500">
                Date limite imposée par la politique en vigueur :{' '}
                {dfShort.format(new Date(`${policy.balance_deadline}T00:00:00`))}
                .
              </span>
            ) : null}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block text-xs font-medium text-ink-500">
            Nombre de tranches
            <select
              value={count}
              onChange={(event) => setCount(Number(event.target.value))}
              className={cn(CONTROL_CLASS, 'mt-1 w-full')}
            >
              {[2, 3, 4, 5, 6].map((value) => (
                <option key={value} value={value}>
                  {value} tranches
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-ink-500">
            Première échéance
            <input
              type="date"
              value={startDate}
              min={isoPlusDays(1)}
              onChange={(event) => setStartDate(event.target.value)}
              className={cn(CONTROL_CLASS, 'mt-1 w-full')}
            />
          </label>

          <label className="block text-xs font-medium text-ink-500">
            Dernière échéance
            <input
              type="date"
              value={endDate}
              min={isoPlusDays(1)}
              onChange={(event) => setEndDate(event.target.value)}
              className={cn(CONTROL_CLASS, 'mt-1 w-full')}
            />
          </label>
        </div>

        <label className="block text-xs font-medium text-ink-500">
          Note (facultative)
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Précisions utiles pour le directeur…"
            className="mt-1 w-full rounded-lg border border-ink-200 bg-surface px-2.5 py-2 text-sm text-ink-700 transition-colors hover:border-ink-400 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
          />
        </label>

        {/* Aperçu des tranches (montants servis = somme du solde). */}
        <div className="overflow-hidden rounded-lg border border-ink-200">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-ink-50 text-left text-xs font-medium uppercase tracking-wide text-ink-500">
                <th className="px-3 py-2">Tranche</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2 text-right">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-200">
              {datesValid
                ? dates.map((dueDate, index) => (
                    <tr key={dueDate}>
                      <td className="px-3 py-2 tabular-nums text-ink-700">
                        n° {index + 1}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-ink-900">
                        {dfShort.format(new Date(`${dueDate}T00:00:00`))}
                      </td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums text-ink-950">
                        {fcfa(amounts[index])}
                      </td>
                    </tr>
                  ))
                : (
                    <tr>
                      <td
                        colSpan={3}
                        className="px-3 py-3 text-center text-[#b91c1c]"
                      >
                        Intervalles de dates trop courts pour {count} tranches.
                      </td>
                    </tr>
                  )}
            </tbody>
            <tfoot>
              <tr className="bg-ink-50">
                <td className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-ink-500" colSpan={2}>
                  Total
                </td>
                <td className="px-3 py-2 text-right text-sm font-semibold tabular-nums text-ink-950">
                  {fcfa(totalPlanned)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-[#fca5a5] bg-[#fdecec] px-3 py-2 text-sm text-[#b91c1c] dark:border-[#7f1d1d] dark:bg-[#3a1717] dark:text-[#f87171]"
          >
            {formError}
          </p>
        ) : null}

        <p className="flex items-start gap-2 text-xs text-ink-500">
          <CalendarPlus size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          La proposition sera examinée par le directeur. Elle ne devient
          effective qu’après son approbation.
        </p>
      </div>
    </Dialog>
  );
}
