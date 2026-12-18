import type { ReactNode } from 'react';

import { cn } from '../../lib/cn';

/** Props du titre de section. */
interface SectionTitleProps {
  title: ReactNode;
  /** Court paragraphe d'introduction (optionnel). */
  description?: ReactNode;
  /** Éléments alignés à droite (filtres, lien « tout voir »). */
  actions?: ReactNode;
  className?: string;
}

/**
 * Titre de section de dashboard : titre fort, description et
 * actions alignées — sépare visuellement les blocs A, B, C…
 */
export default function SectionTitle({
  title,
  description,
  actions,
  className,
}: SectionTitleProps) {
  return (
    <div
      className={cn(
        'mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-500">
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-sm text-ink-500">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
