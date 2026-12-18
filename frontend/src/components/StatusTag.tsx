import Badge, { type BadgeTone } from './ui/Badge';

/** Entrée de correspondance statut → libellé + tonalité. */
interface StatusEntry {
  label: string;
  tone: BadgeTone;
}

/**
 * Étiquette de statut uniforme (sans emoji) basée sur le design system.
 * Correspondances serveur → libellé FR + tonalité.
 */
const STATUS_MAP: Record<string, StatusEntry> = {
  // Paiements
  REGISTERED: { label: 'Enregistré', tone: 'warning' },
  VALIDATED: { label: 'Validé', tone: 'success' },
  CANCELLED: { label: 'Annulé', tone: 'danger' },
  // Inscriptions
  PENDING: { label: 'En attente', tone: 'warning' },
  SUSPENDED: { label: 'Suspendu', tone: 'warning' },
  // Frais / bourses
  PARTIAL: { label: 'Partiellement payé', tone: 'warning' },
  PAID: { label: 'Payé', tone: 'success' },
  APPROVED: { label: 'Approuvé', tone: 'success' },
  REJECTED: { label: 'Refusé', tone: 'danger' },
  REVOKED: { label: 'Retiré', tone: 'danger' },
  // Échéanciers
  COMPLETED: { label: 'Terminé', tone: 'info' },
  OVERDUE: { label: 'En retard', tone: 'danger' },
  // Étudiants
  ACTIVE: { label: 'Actif', tone: 'success' },
  GRADUATED: { label: 'Diplômé', tone: 'info' },
  WITHDRAWN: { label: 'Retiré', tone: 'danger' },
  // Imports
  COMMITTED: { label: 'Importé', tone: 'success' },
  FAILED: { label: 'Échec', tone: 'danger' },
  PREVIEW: { label: 'Aperçu', tone: 'neutral' },
};

/** Props de l'étiquette de statut. */
interface StatusTagProps {
  value?: string | null;
}

export default function StatusTag({ value }: StatusTagProps) {
  if (!value) return null;
  const entry = STATUS_MAP[value] || { label: value, tone: 'neutral' as const };
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}

/** Libellé FR d'un statut (ou la valeur brute, ou un tiret). */
export function statusLabel(value?: string | null): string {
  return STATUS_MAP[value ?? '']?.label || value || '—';
}
