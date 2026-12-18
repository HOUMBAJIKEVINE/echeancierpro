import type { LucideIcon } from 'lucide-react';

import { cn } from '../../lib/cn';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { EmptyState, ErrorState, Skeleton } from '../ui/States';

/** Une entrée de la timeline d'activité. */
export interface TimelineEntry {
  id: string;
  icon: LucideIcon;
  /** Date ISO affichée. */
  date: string;
  /** Auteur de l'action. */
  author: string;
  /** Description de l'action. */
  action: string;
  /** Référence concernée (inscription, échéancier…). */
  reference?: string;
}

/** Props de la timeline. */
interface ActivityTimelineProps {
  title: string;
  entries: TimelineEntry[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyLabel?: string;
  className?: string;
}

/** Formate une date ISO en « 12 déc. 2026, 14:05 ». */
function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Timeline d'activité récente : date, auteur, action, référence.
 * Chaque entrée est un bloc non cliquable (lecture seule).
 */
export default function ActivityTimeline({
  title,
  entries,
  loading = false,
  error = null,
  onRetry,
  emptyLabel = 'Aucune activité récente.',
  className,
}: ActivityTimelineProps) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex-1">
        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={onRetry} />
        ) : entries.length === 0 ? (
          <EmptyState title="Aucune activité" description={emptyLabel} />
        ) : (
          <ol className="relative space-y-5 border-l border-ink-200 pl-5">
            {entries.map((entry) => {
              const Icon = entry.icon;
              return (
                <li key={entry.id} className="relative">
                  <span className="absolute -left-[31px] flex h-6 w-6 items-center justify-center rounded-full border border-ink-200 bg-surface text-ink-500">
                    <Icon size={12} aria-hidden="true" />
                  </span>
                  <p className="text-sm text-ink-950">
                    <span className="font-medium">{entry.author}</span>
                    {' — '}
                    {entry.action}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {formatDateTime(entry.date)}
                    {entry.reference ? (
                      <span className="ml-2 font-medium text-ink-700">
                        {entry.reference}
                      </span>
                    ) : null}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
