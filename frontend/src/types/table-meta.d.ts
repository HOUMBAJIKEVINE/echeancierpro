import type { CellData, RowData, TableFeatures } from '@tanstack/table-core';

/**
 * Métadonnées de colonne TanStack utilisées par le design system.
 *
 * Déclaration globale (`declaration merging`) : les pages peuvent écrire
 * `meta: { className: 'text-right', hideOnMobile: true }` dans leurs
 * définitions de colonnes avec vérification TypeScript.
 */
declare module '@tanstack/table-core' {
  interface ColumnMeta<
    TFeatures extends TableFeatures,
    TData extends RowData,
    TValue extends CellData = CellData,
  > {
    /** Classes CSS appliquées à l'en-tête et à la cellule (alignement…). */
    className?: string;
    /** Masque la colonne dans la vue carte (mobile). */
    hideOnMobile?: boolean;
  }
}
