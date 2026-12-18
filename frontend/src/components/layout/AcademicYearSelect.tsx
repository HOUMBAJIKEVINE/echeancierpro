import { useQuery } from '@tanstack/react-query';

import api from '../../api/client';
import type { AcademicYear } from '../../api/types';
import { listOf } from '../../api/client';

/** Props du sélecteur d'année académique. */
interface AcademicYearSelectProps {
  /** UUID sélectionné ('' = année courante côté serveur). */
  value: string;
  onChange: (yearId: string) => void;
  /** Masque le sélecteur (rôle sans notion d'année). */
  className?: string;
}

/**
 * Liste les années académiques actives (cache partagé avec le
 * dashboard via la clé `['academic-years']`).
 */
export async function fetchAcademicYears(): Promise<AcademicYear[]> {
  const { data: payload } = await api.get('/academic-years/', {
    params: { is_active: true, page_size: 50 },
  });
  return listOf<AcademicYear>(payload).results;
}

/**
 * Sélecteur d'année académique du header (Directeur, Comptable…).
 * Liste les années actives ; « Année courante » = aucun filtre envoyé.
 */
export default function AcademicYearSelect({
  value,
  onChange,
  className,
}: AcademicYearSelectProps) {
  const { data, isLoading } = useQuery({
    queryKey: ['academic-years'],
    queryFn: fetchAcademicYears,
    staleTime: 5 * 60 * 1000,
  });

  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={isLoading}
      aria-label="Année académique"
      className={
        className ??
        'h-9 max-w-44 rounded-lg border border-ink-200 bg-surface px-2.5 text-sm text-ink-700 transition-colors hover:border-ink-400 focus-visible:outline-2 focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-60'
      }
    >
      <option value="">Année courante</option>
      {(data ?? []).map((year) => (
        <option key={year.id} value={year.id}>
          {year.name}
        </option>
      ))}
    </select>
  );
}
