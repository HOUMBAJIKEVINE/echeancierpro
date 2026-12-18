import type { LucideIcon } from 'lucide-react';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../../lib/cn';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { EmptyState, ErrorState, Skeleton } from '../ui/States';

/** Une alerte : libellé, détail, ton et navigation cible. */
export interface AlertItem {
  id: string;
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  tone: 'danger' | 'warning' | 'info';
  /** Route cible au clic. */
  to: string;
}

const TONES: Record<AlertItem['tone'], string> = {
  danger: 'bg-[#fdecec] text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]',
  warning: 'bg-tint-orange text-tint-orange-fg',
  info: 'bg-tint-navy text-tint-navy-fg',
};

/** Props de la liste d'alertes. */
interface AlertListProps {
  title: string;
  items: AlertItem[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** Navigue vers la route de l'alerte. */
  onNavigate: (to: string) => void;
  emptyLabel?: string;
  className?: string;
}

/**
 * Liste d'alertes et actions prioritaires : chaque item est un
 * bouton qui navigue vers la page concernée.
 */
export default function AlertList({
  title,
  items,
  loading = false,
  error = null,
  onRetry,
  onNavigate,
  emptyLabel = 'Aucune alerte en cours.',
  className,
}: AlertListProps) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex-1 p-0">
        {loading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={onRetry} />
        ) : items.length === 0 ? (
          <EmptyState title="Rien à signaler" description={emptyLabel} />
        ) : (
          <ul className="divide-y divide-ink-200">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.to)}
                    className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-ink-50 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                  >
                    <span
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                        TONES[item.tone],
                      )}
                    >
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink-950">
                        {item.title}
                      </span>
                      {item.description ? (
                        <span className="mt-0.5 block truncate text-xs text-ink-500">
                          {item.description}
                        </span>
                      ) : null}
                    </span>
                    <ChevronRight
                      size={16}
                      className="shrink-0 text-ink-400"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
