import { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw, Search } from 'lucide-react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';

import api, { listOf, type ApiError } from '../api/client';
import type { AuditAction, AuditLog } from '../api/types';
import PageHeader from '../components/PageHeader';
import Badge, { type BadgeTone } from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { Dialog } from '../components/ui/Dialog';
import { Input, Select } from '../components/ui/Field';

const ACTION_OPTIONS: { value: AuditAction; label: string }[] = [
  { value: 'CREATE', label: 'Création' },
  { value: 'UPDATE', label: 'Modification' },
  { value: 'DELETE', label: 'Suppression' },
  { value: 'VALIDATE', label: 'Validation' },
  { value: 'CANCEL', label: 'Annulation' },
  { value: 'LOGIN', label: 'Connexion' },
  { value: 'EXPORT', label: 'Export' },
  { value: 'IMPORT', label: 'Import' },
];

const ACTION_TONES: Record<AuditAction, BadgeTone> = {
  CREATE: 'success',
  UPDATE: 'info',
  DELETE: 'danger',
  VALIDATE: 'success',
  CANCEL: 'warning',
  LOGIN: 'neutral',
  EXPORT: 'accent',
  IMPORT: 'warning',
};

const ENTITY_OPTIONS = [
  { value: 'Student', label: 'Étudiant' },
  { value: 'Parent', label: 'Parent' },
  { value: 'Enrollment', label: 'Inscription' },
  { value: 'Payment', label: 'Paiement' },
  { value: 'StudentFee', label: 'Frais' },
  { value: 'PaymentSchedule', label: 'Échéancier' },
  { value: 'SchedulePolicy', label: "Règle d'échéancier" },
  { value: 'StudentScholarship', label: 'Bourse' },
  { value: 'User', label: 'Compte' },
  { value: 'StudentParent', label: 'Liaison parent' },
];

const actionLabel = (value: string) =>
  ACTION_OPTIONS.find((o) => o.value === value)?.label || value;

const dt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('fr-FR') : '—';

/**
 * Journal d'audit en lecture seule (SUPERADMIN / DIRECTEUR).
 * Chaque action sensible y est tracée côté serveur.
 */
export default function AuditPage() {
  const [rows, setRows] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [detail, setDetail] = useState<AuditLog | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {
        page,
        page_size: pageSize,
      };
      if (search) params.search = search;
      if (action) params.action = action;
      if (entity) params.entity = entity;
      const { data } = await api.get('/audit-logs/', { params });
      const list = listOf<AuditLog>(data);
      setRows(list.results);
      setTotal(list.count);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, action, entity]);

  useEffect(() => {
    load();
  }, [load]);

  // Recherche avec anti-rebond.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const columns: LegacyColumnDef<AuditLog>[] = [
    {
      accessorKey: 'created_at',
      header: 'Date',
      cell: ({ getValue }) => (
        <span className="whitespace-nowrap text-ink-700">
          {dt(getValue() as string)}
        </span>
      ),
    },
    {
      accessorKey: 'actor_email',
      header: 'Acteur',
      cell: ({ getValue }) => (getValue() as string) || 'Système',
    },
    {
      accessorKey: 'action',
      header: 'Action',
      cell: ({ getValue }) => {
        const value = getValue() as AuditAction;
        return (
          <Badge tone={ACTION_TONES[value] || 'neutral'}>
            {actionLabel(value)}
          </Badge>
        );
      },
    },
    {
      accessorKey: 'entity',
      header: 'Entité',
      cell: ({ getValue }) => (getValue() as string) || '—',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'summary',
      header: 'Résumé',
      enableSorting: false,
      cell: ({ getValue }) => (
        <span className="text-ink-700">{getValue() as string}</span>
      ),
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="inline-flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={(event) => {
              event.stopPropagation();
              setDetail(row.original);
            }}
          >
            <Eye size={15} aria-hidden="true" />
            Détail
          </Button>
        </span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Journal d'audit"
        description="Historique horodaté des actions sensibles (créations, validations, connexions, imports). Lecture seule."
        actions={
          <Button variant="secondary" onClick={load}>
            <RefreshCw size={15} aria-hidden="true" />
            Rafraîchir
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        emptyTitle="Aucune entrée d'audit"
        emptyDescription={
          search || action || entity
            ? 'Aucune entrée ne correspond aux filtres sélectionnés.'
            : 'Les actions sensibles tracées apparaîtront ici.'
        }
        toolbar={
          <>
            <div className="relative w-full sm:max-w-sm">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Rechercher : acteur, entité, résumé…"
                aria-label="Rechercher dans le journal d'audit"
                className="pl-9"
              />
            </div>
            <Select
              value={action}
              onChange={(event) => {
                setAction(event.target.value);
                setPage(1);
              }}
              aria-label="Filtrer par action"
              className="sm:w-44"
            >
              <option value="">Toutes les actions</option>
              {ACTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Select
              value={entity}
              onChange={(event) => {
                setEntity(event.target.value);
                setPage(1);
              }}
              aria-label="Filtrer par entité"
              className="sm:w-48"
            >
              <option value="">Toutes les entités</option>
              {ENTITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </>
        }
      />

      {/* --- Détail de l'entrée -------------------------------------- */}
      <Dialog
        open={Boolean(detail)}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        title="Entrée d'audit"
        className="max-w-2xl"
        footer={
          <Button variant="secondary" onClick={() => setDetail(null)}>
            Fermer
          </Button>
        }
      >
        {detail ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              <p>
                <span className="text-ink-500">Date :</span>{' '}
                <span className="text-ink-900">{dt(detail.created_at)}</span>
              </p>
              <p>
                <span className="text-ink-500">Acteur :</span>{' '}
                <span className="text-ink-900">
                  {detail.actor_email || 'Système'}
                </span>
              </p>
              <p>
                <span className="text-ink-500">Action :</span>{' '}
                <Badge tone={ACTION_TONES[detail.action] || 'neutral'}>
                  {actionLabel(detail.action)}
                </Badge>
              </p>
              <p>
                <span className="text-ink-500">Entité :</span>{' '}
                <span className="text-ink-900">{detail.entity || '—'}</span>{' '}
                {detail.entity_id ? (
                  <span className="text-xs text-ink-400">
                    ({detail.entity_id})
                  </span>
                ) : null}
              </p>
              <p>
                <span className="text-ink-500">Adresse IP :</span>{' '}
                <span className="text-ink-900">
                  {detail.ip_address || '—'}
                </span>
              </p>
            </div>
            <div>
              <p className="text-ink-500">Résumé</p>
              <p className="mt-1 rounded-lg border border-ink-200 bg-ink-50 p-2.5 text-ink-900">
                {detail.summary}
              </p>
            </div>
            {detail.changes && Object.keys(detail.changes).length ? (
              <div>
                <p className="text-ink-500">Modifications</p>
                <pre className="mt-1 overflow-x-auto rounded-lg border border-ink-200 bg-ink-50 p-2.5 text-xs text-ink-900">
                  {JSON.stringify(detail.changes, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
