import { useEffect, type ReactNode } from 'react';
import type { EChartsOption } from 'echarts';

import { cn } from '../../lib/cn';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { ErrorState, Skeleton } from '../ui/States';
import { useEcharts } from './useEcharts';

/** Props de la carte graphique. */
interface EchartCardProps {
  title: ReactNode;
  /** Éléments de légende / filtres alignés à droite de l'en-tête. */
  actions?: ReactNode;
  option: EChartsOption;
  /** Hauteur du graphique (défaut : 260 px). */
  height?: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** Message affiché quand les données sont vides. */
  emptyLabel?: string;
  className?: string;
}

/** Indique si une option ECharts contient au moins une donnée. */
function hasSeriesData(option: EChartsOption): boolean {
  const series = Array.isArray(option.series)
    ? option.series
    : option.series
      ? [option.series]
      : [];

  return series.some((item) => {
    const data = (item as { data?: unknown[] }).data;
    return Array.isArray(data) && data.length > 0;
  });
}

/**
 * Carte « titre + graphique Apache ECharts ».
 *
 * Le conteneur du graphique reste monté en permanence (les états
 * chargement / erreur / vide s'affichent par-dessus) : évite de
 * démonter le DOM géré par ECharts, source de conflits avec React.
 * Le graphique se redimensionne avec la fenêtre.
 */
export default function EchartCard({
  title,
  actions,
  option,
  height = 260,
  loading = false,
  error = null,
  onRetry,
  emptyLabel,
  className,
}: EchartCardProps) {
  const { ref, setOption } = useEcharts();
  const showEmpty = !loading && !error && !hasSeriesData(option);
  const showOverlay = loading || Boolean(error) || showEmpty;

  // Mise à jour des options à chaque changement.
  useEffect(() => {
    setOption(option);
  }, [option, setOption]);

  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </CardHeader>
      <CardContent className="flex-1">
        <div className="relative w-full" style={{ height }}>
          <div
            ref={ref}
            className={cn('h-full w-full', showOverlay && 'invisible')}
            role="img"
          />
          {showOverlay ? (
            <div className="absolute inset-0 flex items-center justify-center">
              {loading ? (
                <Skeleton className="h-full w-full" />
              ) : error ? (
                <ErrorState message={error} onRetry={onRetry} />
              ) : (
                <p className="text-center text-sm text-ink-500">
                  {emptyLabel}
                </p>
              )}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
