import {
  CheckCircle2,
  Download,
  LogIn,
  Pencil,
  Plus,
  Trash2,
  Upload,
  XCircle,
  type LucideIcon,
} from 'lucide-react';

import type { AuditAction, AuditLog } from '../../api/types';
import type { TimelineEntry } from './ActivityTimeline';

/** Icône Lucide par type d'action du journal d'audit. */
const ACTION_ICONS: Record<AuditAction, LucideIcon> = {
  CREATE: Plus,
  UPDATE: Pencil,
  DELETE: Trash2,
  VALIDATE: CheckCircle2,
  CANCEL: XCircle,
  LOGIN: LogIn,
  EXPORT: Download,
  IMPORT: Upload,
};

/**
 * Transforme une entrée de journal d'audit en entrée de timeline
 * (utilisé par les tableaux Directeur et Administrateur).
 */
export function toTimelineEntry(log: AuditLog): TimelineEntry {
  return {
    id: log.id,
    icon: ACTION_ICONS[log.action] ?? Pencil,
    date: log.created_at,
    author: log.actor || log.actor_email,
    action: log.summary,
    reference: `${log.entity} · ${log.entity_id.slice(0, 8)}`,
  };
}
