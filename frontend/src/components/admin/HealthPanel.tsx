import { useQuery } from '@tanstack/react-query';
import { Activity, RefreshCw } from 'lucide-react';

import { fetchHealth } from '../../api/admin';
import type { HealthService } from '../../api/types';
import { cn } from '../../lib/cn';
import Badge, { type BadgeTone } from '../ui/Badge';
import Button from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { ErrorState, Skeleton } from '../ui/States';

/** État serveur → libellé + tonalité (texte toujours présent). */
const STATUS_PRESENTATION: Record<
  HealthService['status'],
  { label: string; tone: BadgeTone }
> = {
  operational: { label: 'Opérationnel', tone: 'success' },
  error: { label: 'Erreur', tone: 'danger' },
  not_configured: { label: 'Non configuré', tone: 'neutral' },
};

/** Heure de dernière mesure, format local. */
function formatCheckedAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(date);
}

/**
 * Section E du dashboard Administrateur : état des services tels
 * que mesurés par le serveur à chaque appel (`/health/`). Aucun
 * service n'est déclaré opérationnel sans vérification réelle.
 */
export default function HealthPanel() {
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });

  const report = healthQuery.data;
  const services = report?.services ?? [];
  const hasError = services.some((service) => service.status === 'error');

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <Activity size={16} aria-hidden="true" />
          État des services
        </CardTitle>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => healthQuery.refetch()}
          disabled={healthQuery.isFetching}
          aria-label="Re-vérifier les services"
        >
          <RefreshCw
            size={14}
            aria-hidden="true"
            className={cn(healthQuery.isFetching && 'animate-spin')}
          />
          Re-vérifier
        </Button>
      </CardHeader>
      <CardContent>
        {healthQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : healthQuery.isError ? (
          <ErrorState
            message="Impossible de consulter l'état des services."
            onRetry={() => healthQuery.refetch()}
          />
        ) : report ? (
          <div className="space-y-4">
            {/* Verdict global : reflète la mesure serveur du moment. */}
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5',
                hasError
                  ? 'border-[#fca5a5] bg-[#fdecec] dark:border-[#7f1d1d] dark:bg-[#3a1717]'
                  : 'border-[#bbf7d0] bg-[#f0fdf4] dark:border-[#14532d] dark:bg-[#12241a]',
              )}
            >
              <p
                className={cn(
                  'text-sm font-medium',
                  hasError
                    ? 'text-[#b91c1c] dark:text-[#f87171]'
                    : 'text-[#15803d] dark:text-[#4ade80]',
                )}
              >
                {hasError
                  ? 'Un ou plusieurs services sont en erreur.'
                  : 'Tous les services vérifiés répondent.'}
              </p>
              <p className="text-xs tabular-nums text-ink-500">
                Mesuré le {formatCheckedAt(report.checked_at)}
              </p>
            </div>

            <ul className="divide-y divide-ink-200 rounded-lg border border-ink-200">
              {services.map((service) => {
                const presentation =
                  STATUS_PRESENTATION[service.status] ??
                  STATUS_PRESENTATION.not_configured;
                return (
                  <li
                    key={service.key}
                    className="flex flex-wrap items-start justify-between gap-2 px-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink-950">
                        {service.label}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-500">
                        {service.detail}
                      </p>
                    </div>
                    <span className="flex items-center gap-2">
                      {typeof service.latency_ms === 'number' ? (
                        <span className="text-xs tabular-nums text-ink-500">
                          {service.latency_ms} ms
                        </span>
                      ) : null}
                      <Badge tone={presentation.tone}>
                        {presentation.label}
                      </Badge>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
