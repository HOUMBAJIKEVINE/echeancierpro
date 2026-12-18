import { Baby, ShieldAlert, ShieldCheck } from 'lucide-react';

import type { ParentChild } from '../../api/types';
import { cn } from '../../lib/cn';
import { ErrorState, Skeleton } from '../ui/States';

/** Libellés des relations parent-enfant (valeurs du modèle). */
const RELATIONSHIP_LABELS: Record<string, string> = {
  FATHER: 'Père',
  MOTHER: 'Mère',
  LEGAL_GUARDIAN: 'Tuteur légal',
  OTHER: 'Autre',
};

/** Libellé d'affichage de la relation. */
function relationshipLabel(relationship: string): string {
  return RELATIONSHIP_LABELS[relationship] ?? relationship;
}

/** Props du sélecteur d'enfants. */
interface ChildSelectorProps {
  items: ParentChild[];
  value: string;
  onChange: (studentId: string) => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

/**
 * Sélecteur d'enfants : chaque enfant est une puce cliquable
 * (nom, matricule, relation). Le droit financier de l'enfant est
 * affiché explicitement (icône + texte, jamais la couleur seule).
 */
export default function ChildSelector({
  items,
  value,
  onChange,
  loading = false,
  error = null,
  onRetry,
}: ChildSelectorProps) {
  if (loading) {
    return (
      <div className="flex flex-wrap gap-3" aria-busy="true">
        <Skeleton className="h-16 w-56" />
        <Skeleton className="h-16 w-56" />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-ink-200 bg-surface px-4 py-3 text-sm text-ink-500">
        Aucun enfant n’est lié à votre compte. Contactez la scolarité.
      </p>
    );
  }

  return (
    <div
      className="flex flex-wrap gap-3"
      role="radiogroup"
      aria-label="Choisir un enfant"
    >
      {items.map((child) => {
        const selected = child.id === value;
        return (
          <button
            key={child.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(child.id)}
            className={cn(
              'flex min-w-0 items-center gap-3 rounded-xl border bg-surface px-4 py-3 text-left',
              'transition-colors cursor-pointer focus-visible:outline-2',
              'focus-visible:ring-2 focus-visible:ring-brand-500/40',
              selected
                ? 'border-brand-500 ring-1 ring-brand-500'
                : 'border-ink-200 hover:border-ink-400',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                selected
                  ? 'bg-tint-orange text-tint-orange-fg'
                  : 'bg-tint-neutral text-tint-neutral-fg',
              )}
            >
              <Baby size={16} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-ink-950">
                {child.full_name}
              </span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-500">
                <span className="tabular-nums">{child.matricule}</span>
                <span aria-hidden="true">·</span>
                <span>{relationshipLabel(child.relationship)}</span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1',
                    child.can_view_finances
                      ? 'text-[#15803d] dark:text-[#4ade80]'
                      : 'text-[#b91c1c] dark:text-[#f87171]',
                  )}
                >
                  {child.can_view_finances ? (
                    <ShieldCheck size={12} aria-hidden="true" />
                  ) : (
                    <ShieldAlert size={12} aria-hidden="true" />
                  )}
                  {child.can_view_finances
                    ? 'Finances visibles'
                    : 'Finances masquées'}
                </span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
