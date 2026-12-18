import api, { listOf } from './client';
import type { Notification } from './types';

/**
 * Anciennes routes émises par le serveur (`link` des notifications)
 * → routes réelles de l'application front. Le mapping est appliqué
 * côté front pour rester valable sur les notifications déjà stockées.
 */
const ROUTE_ALIASES: Record<string, string> = {
  payments: '/paiements',
  schedules: '/echanciers',
  enrollments: '/inscriptions',
  finances: '/frais',
  students: '/etudiants',
  card: '/carte',
};

/** Traduit un lien serveur en route front valide (ou null si vide). */
export function resolveNotificationLink(
  link?: string | null,
): string | null {
  const raw = (link ?? '').trim();
  if (!raw) return null;
  if (!raw.startsWith('/')) return raw;

  const [first, ...rest] = raw.split('/').filter(Boolean);
  const mapped = ROUTE_ALIASES[first ?? ''];
  if (!mapped) return raw;
  return rest.length ? `${mapped}/${rest.join('/')}` : mapped;
}

/** Dernières notifications de l'utilisateur connecté. */
export async function fetchRecentNotifications(
  limit = 5,
): Promise<Notification[]> {
  const { data } = await api.get('/notifications/', {
    params: { page_size: limit },
  });
  return listOf<Notification>(data).results;
}

/** Nombre de notifications non lues de l'utilisateur connecté. */
export async function fetchUnreadNotificationCount(): Promise<number> {
  const { data } = await api.get<{ unread?: number }>(
    '/notifications/unread_count/',
  );
  return data.unread ?? 0;
}

/** Marque une notification comme lue. */
export async function markNotificationRead(id: string): Promise<void> {
  await api.post(`/notifications/${id}/mark-read/`);
}

/** Marque toutes les notifications non lues comme lues. */
export async function markAllNotificationsRead(): Promise<number> {
  const { data } = await api.post<{ updated?: number }>(
    '/notifications/mark-all-read/',
  );
  return data.updated ?? 0;
}
