import { Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';

import { cn } from '../../lib/cn';

type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-night-900 text-white hover:bg-night-800 focus-visible:ring-night-900/30',
  accent:
    'bg-brand-500 text-night-900 hover:bg-brand-400 focus-visible:ring-brand-500/40',
  secondary:
    'border border-ink-200 bg-surface text-ink-900 hover:bg-ink-100 focus-visible:ring-ink-400/30',
  ghost:
    'text-ink-700 hover:bg-ink-100 hover:text-ink-950 focus-visible:ring-ink-400/30',
  danger:
    'bg-danger text-white hover:opacity-90 focus-visible:ring-danger/40',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-4 text-sm',
  lg: 'h-11 px-5 text-sm',
};

/** Props du bouton : natives `<button>` + variante / taille / chargement. */
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Affiche un indicateur de chargement et désactive le bouton. */
  loading?: boolean;
}

/**
 * Bouton du design system : variantes primaire (navy), accent (orange),
 * secondaire, ghost, danger — état de chargement inclus.
 */
export default function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className,
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        'disabled:cursor-not-allowed disabled:opacity-55',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
}
