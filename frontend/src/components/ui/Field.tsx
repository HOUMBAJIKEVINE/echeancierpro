import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

import { cn } from '../../lib/cn';

/** Props du regroupement label + contrôle + erreur + indice. */
interface FieldProps {
  label?: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  children?: ReactNode;
}

/**
 * Champs de formulaire harmonisés (label, contrôle, erreur, indice).
 * Les états `error` et `required` sont explicites et accessibles.
 */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
}: FieldProps) {
  return (
    <div className="space-y-1.5">
      {label ? (
        <label
          htmlFor={htmlFor}
          className="block text-sm font-medium text-ink-900"
        >
          {label}
          {required ? (
            <span className="ml-0.5 text-danger" aria-hidden="true">
              *
            </span>
          ) : null}
          {required ? <span className="sr-only"> (obligatoire)</span> : null}
        </label>
      ) : null}
      {children}
      {hint && !error ? (
        <p className="text-xs text-ink-500">{hint}</p>
      ) : null}
      {error ? (
        <p className="text-xs font-medium text-danger-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const CONTROL =
  'w-full rounded-lg border bg-surface px-3 text-sm text-ink-900 placeholder:text-ink-400 ' +
  'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 ' +
  'disabled:cursor-not-allowed disabled:bg-ink-100 disabled:opacity-70';

/** Props communes aux contrôles de formulaire. */
interface ControlProps {
  /** État invalide (bordure rouge). */
  invalid?: boolean;
}

export function Input({
  className,
  invalid,
  ...props
}: ControlProps & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        CONTROL,
        'h-10',
        invalid ? 'border-danger' : 'border-ink-200 focus:border-brand-500',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  invalid,
  ...props
}: ControlProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        CONTROL,
        'min-h-24 py-2.5',
        invalid ? 'border-danger' : 'border-ink-200 focus:border-brand-500',
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  invalid,
  children,
  ...props
}: ControlProps & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        CONTROL,
        'h-10 cursor-pointer pr-8',
        invalid ? 'border-danger' : 'border-ink-200 focus:border-brand-500',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

/** Props de l'interrupteur. */
interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
}

/** Interrupteur accessible (role="switch") pour les options oui/non. */
export function Toggle({
  checked,
  onChange,
  label,
  id,
  disabled,
}: ToggleProps) {
  return (
    <div className="flex items-center gap-2.5">
      <button
        type="button"
        id={id}
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
          checked ? 'bg-night-900 dark:bg-brand-500' : 'bg-ink-200',
          disabled && 'cursor-not-allowed opacity-60',
        )}
      >
        <span
          className={cn(
            'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-[1.45rem]' : 'translate-x-1',
          )}
          aria-hidden="true"
        />
      </button>
      {label ? (
        <label htmlFor={id} className="text-sm text-ink-700">
          {label}
        </label>
      ) : null}
    </div>
  );
}
