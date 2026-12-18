import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import DataTable from './DataTable';

interface Row {
  id: string;
  reference: string;
  amount: number;
}

const COLUMNS = [
  { accessorKey: 'reference', header: 'Référence' },
  { accessorKey: 'amount', header: 'Montant' },
];

const ROWS: Row[] = [
  { id: '1', reference: 'PAY-001', amount: 5000 },
  { id: '2', reference: 'PAY-002', amount: 15000 },
];

describe('DataTable', () => {
  it('affiche les lignes fournies', () => {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        data={ROWS}
        total={ROWS.length}
        page={1}
        pageSize={20}
      />,
    );

    expect(screen.getAllByText('Référence').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PAY-001').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PAY-002').length).toBeGreaterThan(0);
  });

  it('affiche l’état vide avec le titre personnalisé', () => {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        data={[]}
        total={0}
        emptyTitle="Aucun paiement"
      />,
    );

    expect(screen.getByText('Aucun paiement')).toBeInTheDocument();
  });

  it('affiche l’état de chargement', () => {
    render(<DataTable<Row> columns={COLUMNS} data={[]} loading />);

    expect(screen.getByText(/Chargement/)).toBeInTheDocument();
  });

  it('affiche l’erreur et déclenche la nouvelle tentative', () => {
    const onRetry = vi.fn();
    render(
      <DataTable<Row>
        columns={COLUMNS}
        data={[]}
        error="Erreur serveur"
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText('Erreur serveur')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
