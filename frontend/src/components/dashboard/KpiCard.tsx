import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../../lib/cn';

/** Props de la carte KPI. */
interface KpiCardProps {
  label: string;
  /** Valeur principale (déjà formatée). */
  value: ReactNode;
  /** Ligne d'aide : variation, sous-total… */
  hint?: ReactNode;
  icon: LucideIcon;
  /** Clic → navigation vers la page détaillée. */
  onClick?: () => void;
  /** Barre de progression 0-100 (taux de recouvrement…). */
  progress?: number;
  /** Variante visuelle. */
  tone?: 'default' | 'accent' | 'success' | 'danger';
  className?: string;
}

const TONES = {
  default: 'bg-tint-neutral text-tint-neutral-fg',
  accent: 'bg-tint-orange text-tint-orange-fg',
  success: 'bg-tint-success text-tint-success-fg',
  danger: 'bg-[#fdecec] text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]',
} as const;

/**
 * Carte KPI du dashboard : libellé, grand chiffre, icône, indice
 * optionnel et barre de progression. Clic → page détaillée si `onClick`.
 */
export default function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  onClick,
  progress,
  tone = 'default',
  className,
}: KpiCardProps) {
  const interactive = Boolean(onClick);
  const Component = interactive ? 'button' : 'div';

  return (
    <Component
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'w-full rounded-xl border border-ink-200 bg-surface p-5 text-left',
        'shadow-[0_1px_2px_rgba(11,23,48,0.04)] transition-shadow',
        interactive &&
          'cursor-pointer hover:shadow-md focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-ink-500">
            {label}
          </p>
          <p className="mt-2 truncate text-2xl font-bold tabular-nums text-ink-950">
            {value}
          </p>
          {hint ? (
            <p className="mt-1.5 text-xs text-ink-500">{hint}</p>
          ) : null}
        </div>
        <span
          className={cn(
            'flex shrink-0 items-center justify-center rounded-lg p-2.5',
            TONES[tone],
          )}
        >
          <Icon size={18} strokeWidth={2} aria-hidden="true" />
        </span>
      </div>

      {typeof progress === 'number' ? (
        <div className="mt-3">
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-ink-100"
            role="progressbar"
            aria-label={`Avancement : ${label}`}
            aria-valuenow={Math.round(progress)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-brand-500 transition-all"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
        </div>
      ) : null}
    </Component>
  );
}
