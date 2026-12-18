import { useQuery } from '@tanstack/react-query';
import { ExternalLink, IdCard } from 'lucide-react';

import { fetchStudentCard } from '../../api/parent';
import StatusTag from '../StatusTag';
import Button from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { ErrorState, LoadingState } from '../ui/States';

/** Formats de montant et de date. */
const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (amount: number) => `${nf.format(amount || 0)} FCFA`;
const df = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Ligne d'information de la carte. */
function CardRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-ink-500">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm font-medium text-ink-950">{value}</dd>
    </div>
  );
}

/** Props du dialog de carte. */
interface StudentCardDialogProps {
  open: boolean;
  studentId: string;
  onClose: () => void;
}

/**
 * Carte numérique de l'enfante : donnés servies par le serveur
 * (photo, matricule, scolarité, validité, QR de vérification).
 * Le bloc financier n'apparaît que si le serveur l'autorise
 * (masquage serveur si le lien interdit les finances).
 */
export default function StudentCardDialog({
  open,
  studentId,
  onClose,
}: StudentCardDialogProps) {
  const cardQuery = useQuery({
    queryKey: ['student-card', studentId],
    queryFn: () => fetchStudentCard(studentId),
    enabled: open && Boolean(studentId),
    staleTime: 60 * 1000,
  });

  const card = cardQuery.data;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Carte numérique"
      description="Carte étudiante avec QR vérifiable côté serveur."
      className="max-w-2xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fermer
        </Button>
      }
    >
      {cardQuery.isLoading ? (
        <LoadingState label="Chargement de la carte…" />
      ) : cardQuery.isError ? (
        <ErrorState
          message="Impossible de charger la carte numérique."
          onRetry={() => cardQuery.refetch()}
        />
      ) : card ? (
        <div className="space-y-4">
          {/* Face de la carte */}
          <div className="rounded-xl border border-ink-200 bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                {card.student.photo_url ? (
                  <img
                    src={card.student.photo_url}
                    alt={`Photo de ${card.student.full_name}`}
                    className="h-14 w-14 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-tint-orange text-lg font-bold text-tint-orange-fg"
                  >
                    {card.student.full_name.charAt(0).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-ink-950">
                    {card.student.full_name}
                  </p>
                  <p className="text-sm tabular-nums text-ink-500">
                    {card.student.matricule}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-brand-500 px-2.5 py-1 text-xs font-bold tabular-nums text-night-900">
                {card.card_number}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <CardRow label="Filière" value={card.academic.program} />
              <CardRow label="Niveau" value={card.academic.level} />
              <CardRow label="Année" value={card.academic.academic_year} />
              <CardRow
                label="Inscription"
                value={card.academic.enrollment_reference}
              />
              <CardRow
                label="Né(e) le"
                value={df.format(new Date(`${card.student.date_of_birth}T00:00:00`))}
              />
              <CardRow
                label="Valide jusqu’au"
                value={df.format(new Date(`${card.validity.valid_until}T00:00:00`))}
              />
            </dl>
          </div>

          {/* Bloc financier : servi ou masqué par le serveur. */}
          {card.financials ? (
            <div className="rounded-lg border border-ink-200 p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                  Situation financière
                </h3>
                <StatusTag value={card.financials.payment_status} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                <CardRow
                  label="Total dû"
                  value={fcfa(card.financials.total_due)}
                />
                <CardRow
                  label="Payé"
                  value={fcfa(card.financials.total_paid)}
                />
                <CardRow
                  label="Reste"
                  value={fcfa(card.financials.remaining)}
                />
                <CardRow
                  label="Avancement"
                  value={`${card.financials.payment_percent} %`}
                />
              </dl>
            </div>
          ) : (
            <p className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm text-ink-500">
              Bloc financier masqué : votre lien avec cet enfant n’autorise
              pas la consultation des finances (décision enregistrée par la
              scolarité).
            </p>
          )}

          {/* QR de vérification serveur */}
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-ink-200 p-4">
            <img
              src={card.qr.image}
              alt="QR code de vérification de la carte"
              className="h-28 w-28 shrink-0 rounded"
            />
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-medium text-ink-950">
                <IdCard size={15} aria-hidden="true" />
                Vérification en ligne
              </p>
              <p className="mt-1 text-xs text-ink-500">
                Ce QR pointe vers la vérification serveur de la carte. Aucune
                donnée financière n’est encodée dans l’image.
              </p>
              <a
                href={card.qr.verify_url}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-brand-600 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                Ouvrir la page de vérification
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
