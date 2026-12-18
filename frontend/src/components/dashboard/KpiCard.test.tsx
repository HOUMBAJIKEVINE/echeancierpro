import { fireEvent, render, screen } from '@testing-library/react';
import { Users } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import KpiCard from './KpiCard';

describe('KpiCard', () => {
  it('affiche le libellé, la valeur et l’indice', () => {
    render(
      <KpiCard
        label="Étudiants"
        value="12"
        hint="Dossiers actifs"
        icon={Users}
      />,
    );

    expect(screen.getByText('Étudiants')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('Dossiers actifs')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('est cliquable et expose une barre de progression', () => {
    const onClick = vi.fn();
    render(
      <KpiCard
        label="Taux de validation"
        value="100 %"
        icon={Users}
        onClick={onClick}
        progress={100}
      />,
    );

    fireEvent.click(screen.getByRole('button'));

    expect(onClick).toHaveBeenCalledTimes(1);
    const progressbar = screen.getByRole('progressbar', {
      name: 'Avancement : Taux de validation',
    });
    expect(progressbar).toHaveAttribute('aria-valuenow', '100');
  });
});
