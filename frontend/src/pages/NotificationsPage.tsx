import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BellRing, CheckCheck, RefreshCw } from 'lucide-react';

import api, { listOf, type ApiError } from '../api/client';
import { message } from '../api/notify';
import { resolveNotificationLink } from '../api/notifications';
import type { Notification, NotificationKind } from '../api/types';
import PageHeader from '../components/PageHeader';
import Badge, { type BadgeTone } from '../components/ui/Badge';
import Button from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, LoadingState } from '../components/ui/States';

/** Libellés FR des types de notifications (notifications/models.py). */
const KIND_LABELS: Record<NotificationKind, string> = {
  PAYMENT_VALIDATED: 'Paiement validé',
  PAYMENT_REGISTERED: 'Paiement enregistré',
  PAYMENT_CANCELLED: 'Paiement annulé',
  DUE_REMINDER: "Rappel d'échéance",
  OVERDUE: 'Échéance dépassée',
  BALANCE_ALERT: 'Alerte de solde',
  SCHEDULE_APPROVED: 'Échéancier approuvé',
  SCHEDULE_REJECTED: 'Échéancier refusé',
  SCHEDULE_PROPOSED: 'Échéancier proposé',
  ENROLLMENT_VALIDATED: 'Inscription validée',
  SCHOLARSHIP_APPROVED: 'Bourse approuvée',
  SCHOLARSHIP_REJECTED: 'Bourse refusée',
  GENERAL: 'Information générale',
};

/** Tonalité du badge selon la nature de la notification. */
const KIND_TONES: Record<NotificationKind, BadgeTone> = {
  PAYMENT_VALIDATED: 'success',
  PAYMENT_REGISTERED: 'info',
  PAYMENT_CANCELLED: 'danger',
  DUE_REMINDER: 'warning',
  OVERDUE: 'danger',
  BALANCE_ALERT: 'warning',
  SCHEDULE_APPROVED: 'success',
  SCHEDULE_REJECTED: 'danger',
  SCHEDULE_PROPOSED: 'info',
  ENROLLMENT_VALIDATED: 'success',
  SCHOLARSHIP_APPROVED: 'success',
  SCHOLARSHIP_REJECTED: 'danger',
  GENERAL: 'neutral',
};

/** Filtres d'affichage. */
type NotificationFilter = 'unread' | 'read' | 'all';

const FILTERS: { value: NotificationFilter; label: string }[] = [
  { value: 'unread', label: 'Non lues' },
  { value: 'read', label: 'Lues' },
  { value: 'all', label: 'Toutes' },
];

/** Formatage de l'ancienneté (age_seconds renvoyé par le serveur). */
function ageLabel(seconds: number | null | undefined): string {
  if (seconds == null) return '';
  if (seconds < 60) return "à l'instant";
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `il y a ${Math.floor(seconds / 3600)} h`;
  return `il y a ${Math.floor(seconds / 86400)} j`;
}

/** Boîte de notifications de l'utilisateur connecté. */
export default function NotificationsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Notification[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [filter, setFilter] = useState<NotificationFilter>('unread');
  const [marking, setMarking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {
        page,
        page_size: pageSize,
      };
      if (filter === 'unread') params.is_read = 'false';
      if (filter === 'read') params.is_read = 'true';
      const { data } = await api.get('/notifications/', { params });
      const list = listOf<Notification>(data);
      setRows(list.results);
      setTotal(list.count);
    } catch (error) {
      message.error((error as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, filter]);

  useEffect(() => {
    load();
  }, [load]);

  async function markRead(row: Notification) {
    try {
      await api.post(`/notifications/${row.id}/mark-read/`);
      setRows((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? { ...item, is_read: true, age_seconds: 0 }
            : item,
        ),
      );
    } catch (error) {
      message.error((error as ApiError).apiDetail || 'Action impossible.');
    }
  }

  async function markAllRead() {
    setMarking(true);
    try {
      const { data } = await api.post('/notifications/mark-all-read/');
      message.success(`${data.updated || 0} notification(s) marquée(s) comme lue(s).`);
      load();
    } catch (error) {
      message.error((error as ApiError).apiDetail || 'Action impossible.');
    } finally {
      setMarking(false);
    }
  }

  function openLink(row: Notification) {
    if (row.is_read === false) markRead(row);
    const target = resolveNotificationLink(row.link);
    if (target) navigate(target);
  }

  function selectFilter(value: NotificationFilter) {
    setFilter(value);
    setPage(1);
  }

  return (
    <div>
      <PageHeader
        title="Notifications"
        description="Alertes de paiement, d'échéancier et d'inscription adressées à votre compte."
        actions={
          <>
            <Button variant="secondary" onClick={load}>
              <RefreshCw size={15} aria-hidden="true" />
              Rafraîchir
            </Button>
            <Button
              variant="accent"
              onClick={markAllRead}
              loading={marking}
            >
              <CheckCheck size={15} aria-hidden="true" />
              Tout marquer comme lu
            </Button>
          </>
        }
      />

      <Card>
        <div
          className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3"
          role="group"
          aria-label="Filtrer les notifications"
        >
          {FILTERS.map((item) => {
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => selectFilter(item.value)}
                aria-pressed={active}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-night-900 text-white'
                    : 'border border-ink-200 bg-surface text-ink-700 hover:bg-ink-50'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="p-4">
          {loading ? (
            <LoadingState label="Chargement des notifications…" />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={BellRing}
              title="Aucune notification"
              description={
                filter === 'unread'
                  ? 'Vous avez lu toutes vos notifications.'
                  : filter === 'read'
                    ? 'Aucune notification lue pour le moment.'
                    : 'Les notifications adressées à votre compte apparaîtront ici.'
              }
            />
          ) : (
            <ul className="space-y-2">
              {rows.map((row) => (
                <li key={row.id}>
                  <div
                    className={`flex flex-col gap-3 rounded-lg border border-ink-200 p-4 sm:flex-row sm:items-start ${
                      row.is_read
                        ? 'border-l-4 border-l-ink-200 bg-surface'
                        : 'border-l-4 border-l-brand-500 bg-brand-50'
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                        row.is_read ? 'bg-ink-200' : 'bg-brand-500'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p
                          className={`text-sm ${
                            row.is_read
                              ? 'font-medium text-ink-700'
                              : 'font-semibold text-ink-950'
                          }`}
                        >
                          {row.title}
                        </p>
                        <Badge tone={KIND_TONES[row.kind] || 'neutral'}>
                          {KIND_LABELS[row.kind] || row.kind}
                        </Badge>
                        {!row.is_read ? (
                          <span className="sr-only">Non lue</span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-ink-500">{row.message}</p>
                      <p className="mt-1 text-xs text-ink-400">
                        {ageLabel(row.age_seconds)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1">
                      {row.link ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openLink(row)}
                        >
                          <ArrowRight size={15} aria-hidden="true" />
                          Ouvrir
                        </Button>
                      ) : null}
                      {!row.is_read ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => markRead(row)}
                        >
                          Marquer comme lue
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {total > pageSize ? (
          <div className="flex flex-col items-center justify-between gap-2 border-t border-ink-200 px-4 py-3 sm:flex-row">
            <p className="text-xs text-ink-500">
              Page {page} — {total} notification(s)
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Précédente
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page * pageSize >= total}
                onClick={() => setPage(page + 1)}
              >
                Suivante
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
