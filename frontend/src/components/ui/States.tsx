import { AlertTriangle, Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../../lib/cn';
import Button from './Button';

/** Props de l'état vide. */
interface EmptyStateProps {
  icon?: LucideIcon;
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** État vide : icône sobre, titre, description, action facultative. */
export function EmptyState({
  icon: Icon = Inbox,
  title = 'Aucune donnée',
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-6 py-14 text-center',
        className,
      )}
      role="status"
      aria-live="polite"
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-tint-neutral text-tint-neutral-fg">
        <Icon size={22} aria-hidden="true" />
      </span>
      <p className="mt-4 text-sm font-semibold text-ink-950">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-sm text-ink-500">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** Props de l'état d'erreur. */
interface ErrorStateProps {
  title?: string;
  message?: ReactNode;
  onRetry?: () => void;
  className?: string;
}

/** État d'erreur : message serveur + bouton de nouvelle tentative. */
export function ErrorState({
  title = 'Une erreur est survenue',
  message,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-6 py-14 text-center',
        className,
      )}
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fdecec] text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]">
        <AlertTriangle size={22} aria-hidden="true" />
      </span>
      <p className="mt-4 text-sm font-semibold text-ink-950">{title}</p>
      {message ? (
        <p className="mt-1 max-w-md text-sm text-ink-500">{message}</p>
      ) : null}
      {onRetry ? (
        <div className="mt-4">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Réessayer
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Squelette de chargement (ligne ou bloc). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn('animate-pulse rounded-md bg-ink-100', className)}
      aria-hidden="true"
    />
  );
}

/** Bloc de chargement centré (tableaux, sections). */
export function LoadingState({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 py-14 text-sm text-ink-500"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="h-7 w-7 animate-spin rounded-full border-2 border-ink-200 border-t-brand-500" />
      {label}
    </div>
  );
}
