import { useMemo, type ReactNode } from 'react';
import {
  useLegacyTable,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type LegacyCell,
  type LegacyColumn,
  type LegacyColumnDef,
} from '@tanstack/react-table/legacy';
import type { HeaderContext, RowData } from '@tanstack/table-core';
import type { LegacyFeatures } from '@tanstack/react-table/legacy';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';

import { cn } from '../../lib/cn';
import { EmptyState, ErrorState, LoadingState } from './States';

/** Props du tableau de données partagé. */
interface DataTableProps<T extends RowData> {
  /** Colonnes au format TanStack : { accessorKey|id, header, cell, meta }. */
  columns: LegacyColumnDef<T>[];
  data: T[];
  /** Champ identifiant la ligne (défaut : `id`). `null` désactive l'id. */
  rowKey?: string | null;
  loading?: boolean;
  error?: ReactNode;
  onRetry?: () => void;
  /** Nombre total d'éléments (pagination serveur). */
  total?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  paginationMode?: 'server' | 'client';
  pageSizeOptions?: number[];
  showPageSizeChanger?: boolean;
  toolbar?: ReactNode;
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  emptyDescription?: ReactNode;
  emptyAction?: ReactNode;
  className?: string;
}

/**
 * Tableau de données partagé (TanStack) :
 * - tri par colonne, pagination serveur contrôlée ;
 * - vue tableau sur desktop, cartes lisibles sur mobile ;
 * - états chargement / erreur / vide homogènes.
 *
 * `columns` suit le format TanStack : { accessorKey|id, header, cell, meta }.
 * `meta.className` ajuste l'alignement, `meta.hideOnMobile` masque un champ
 * dans la vue carte.
 */
export default function DataTable<T extends RowData>({
  columns,
  data,
  rowKey = 'id',
  loading = false,
  error = null,
  onRetry,
  total = 0,
  page = 1,
  pageSize = 20,
  onPageChange,
  onPageSizeChange,
  paginationMode = 'server',
  pageSizeOptions = [10, 20, 50, 100],
  showPageSizeChanger = true,
  toolbar = null,
  onRowClick,
  emptyTitle = 'Aucun résultat',
  emptyDescription,
  emptyAction,
  className,
}: DataTableProps<T>) {
  const client = paginationMode === 'client';

  const table = useLegacyTable<T>({
    data,
    columns,
    getRowId: rowKey
      ? (row) => String((row as Record<string, unknown>)[rowKey])
      : undefined,
    getCoreRowModel: getCoreRowModel<T>(),
    getSortedRowModel: getSortedRowModel<T>(),
    ...(client
      ? { getPaginationRowModel: getPaginationRowModel<T>() }
      : {
          manualPagination: true,
          pageCount: Math.max(1, Math.ceil(total / pageSize)),
        }),
    initialState: client
      ? { pagination: { pageIndex: 0, pageSize } }
      : undefined,
  });

  const headerGroups = table.getHeaderGroups();
  const rows = client
    ? table.getPaginatedRowModel().rows
    : table.getRowModel().rows;

  const rowTotal = client ? data.length : total;
  const pageCount = client
    ? Math.max(1, table.getPageCount())
    : Math.max(1, Math.ceil(total / pageSize));
  const currentPage = client
    ? table.getState().pagination.pageIndex + 1
    : page;
  const currentPageSize = client
    ? table.getState().pagination.pageSize
    : pageSize;
  const from = rowTotal === 0 ? 0 : (currentPage - 1) * currentPageSize + 1;
  const to = Math.min(currentPage * currentPageSize, rowTotal);

  function goToPage(next: number) {
    if (client) table.setPageIndex(next - 1);
    else onPageChange?.(next);
  }

  function changePageSize(next: number) {
    if (client) table.setPageSize(next);
    else onPageSizeChange?.(next);
  }

  // Colonnes visibles en mode carte (mobile).
  const mobileColumns = useMemo(
    () =>
      table
        .getAllLeafColumns()
        .filter((column) => !column.columnDef.meta?.hideOnMobile),
    [table],
  );

  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-ink-200 bg-surface shadow-[0_1px_2px_rgba(11,23,48,0.04)]',
        className,
      )}
    >
      {toolbar ? (
        <div className="flex flex-col gap-3 border-b border-ink-200 px-4 py-3 sm:flex-row sm:items-center">
          {toolbar}
        </div>
      ) : null}

      {error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : loading ? (
        <div className="space-y-2 p-4">
          <LoadingState label="Chargement des données…" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          action={emptyAction}
        />
      ) : (
        <>
          {/* --- Vue tableau (desktop) -------------------------------- */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-sm">
              <thead>
                {headerGroups.map((headerGroup) => (
                  <tr
                    key={headerGroup.id}
                    className="border-b border-ink-200 bg-ink-50/70"
                  >
                    {headerGroup.headers.map((header) => {
                      const sortable = header.column.getCanSort();
                      const sorted = header.column.getIsSorted();
                      return (
                        <th
                          key={header.id}
                          scope="col"
                          className={cn(
                            'whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-500',
                            header.column.columnDef.meta?.className,
                          )}
                          aria-sort={
                            sorted === 'asc'
                              ? 'ascending'
                              : sorted === 'desc'
                                ? 'descending'
                                : undefined
                          }
                        >
                          {header.isPlaceholder ? null : sortable ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1.5 rounded transition-colors hover:text-ink-900"
                            >
                              {renderHeader(header.column)}
                              {sorted === 'asc' ? (
                                <ArrowUp size={12} aria-hidden="true" />
                              ) : sorted === 'desc' ? (
                                <ArrowDown size={12} aria-hidden="true" />
                              ) : (
                                <ArrowUpDown
                                  size={12}
                                  className="text-ink-400/60"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          ) : (
                            renderHeader(header.column)
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={
                      onRowClick ? () => onRowClick(row.original) : undefined
                    }
                    className={cn(
                      'border-b border-ink-200/70 last:border-0 transition-colors',
                      onRowClick && 'cursor-pointer hover:bg-ink-50',
                    )}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={cn(
                          'px-4 py-3 text-ink-700',
                          cell.column.columnDef.meta?.className,
                        )}
                      >
                        {renderCell(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* --- Vue cartes (mobile) ---------------------------------- */}
          <ul className="divide-y divide-ink-200 md:hidden">
            {rows.map((row) => (
              <li
                key={row.id}
                onClick={
                  onRowClick ? () => onRowClick(row.original) : undefined
                }
                className={cn(
                  'px-4 py-3',
                  onRowClick && 'cursor-pointer active:bg-ink-50',
                )}
              >
                <dl className="grid grid-cols-1 gap-1.5">
                  {mobileColumns.map((column) => {
                    const cell = row
                      .getVisibleCells()
                      .find((visible) => visible.column.id === column.id);
                    return (
                      <div
                        key={column.id}
                        className="flex items-start justify-between gap-4"
                      >
                        <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-ink-500">
                          {typeof column.columnDef.header === 'string'
                            ? column.columnDef.header
                            : null}
                        </dt>
                        <dd className="min-w-0 text-right text-sm text-ink-900">
                          {cell ? renderCell(cell) : null}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}

      {/* --- Pagination ---------------------------------------------- */}
      {!error && !loading && rowTotal > 0 ? (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-ink-200 px-4 py-3 sm:flex-row">
          <p className="text-xs text-ink-500">
            {from}–{to} sur {rowTotal} élément(s)
          </p>
          <div className="flex items-center gap-2">
            {showPageSizeChanger && (client || onPageSizeChange) ? (
              <select
                aria-label="Nombre par page"
                value={currentPageSize}
                onChange={(event) => changePageSize(Number(event.target.value))}
                className="h-8 rounded-lg border border-ink-200 bg-surface px-2 text-xs text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30"
              >
                {pageSizeOptions.map((size) => (
                  <option key={size} value={size}>
                    {size} / page
                  </option>
                ))}
              </select>
            ) : null}
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Page précédente"
                disabled={currentPage <= 1}
                onClick={() => goToPage(currentPage - 1)}
                className="rounded-lg border border-ink-200 p-1.5 text-ink-600 transition-colors hover:bg-ink-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="min-w-20 text-center text-xs font-medium tabular-nums text-ink-700">
                {currentPage} / {pageCount}
              </span>
              <button
                type="button"
                aria-label="Page suivante"
                disabled={currentPage >= pageCount}
                onClick={() => goToPage(currentPage + 1)}
                className="rounded-lg border border-ink-200 p-1.5 text-ink-600 transition-colors hover:bg-ink-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** En-tête : texte simple ou fonction de rendu TanStack. */
function renderHeader<T extends RowData>(column: LegacyColumn<T>): ReactNode {
  const header = column.columnDef.header;
  return typeof header === 'function'
    ? header({ column } as HeaderContext<LegacyFeatures, T, unknown>)
    : header;
}

/** Cellule : fonction de rendu, valeur brute, ou tiret. */
function renderCell<T extends RowData>(cell: LegacyCell<T>): ReactNode {
  const content = cell.column.columnDef.cell;
  if (typeof content === 'function') return content(cell.getContext());
  const value = cell.getValue();
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}
