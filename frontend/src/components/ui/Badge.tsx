import type { ReactNode } from 'react';

import { cn } from '../../lib/cn';

/** Ton du badge. */
export type BadgeTone =
  | 'success'
  | 'danger'
  | 'warning'
  | 'info'
  | 'neutral'
  | 'accent';

const TONES: Record<BadgeTone, string> = {
  success: 'bg-tint-success text-tint-success-fg',
  danger: 'bg-[#fdecec] text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]',
  warning: 'bg-tint-orange text-tint-orange-fg',
  info: 'bg-tint-navy text-tint-navy-fg',
  neutral: 'bg-tint-neutral text-tint-neutral-fg',
  accent: 'bg-brand-500 text-night-900',
};

interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children?: ReactNode;
}

/**
 * Badge de statut / pastille d'information, sans emoji.
 */
export default function Badge({
  tone = 'neutral',
  className,
  children,
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
