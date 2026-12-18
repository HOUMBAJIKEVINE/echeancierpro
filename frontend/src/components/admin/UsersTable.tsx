import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, Search } from 'lucide-react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';

import { fetchUsers, type UsersQuery } from '../../api/admin';
import type { AuthUser, Role } from '../../api/types';
import { ROLE_LABELS } from '../../auth/AuthContext';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { cn } from '../../lib/cn';
import Badge, { type BadgeTone } from '../ui/Badge';
import Button from '../ui/Button';
import DataTable from '../ui/DataTable';
import { Dialog } from '../ui/Dialog';

/** Tonnalité visuelle par rôle (badge, jamais la couleur seule). */
const ROLE_TONES: Record<Role, BadgeTone> = {
  SUPERADMIN: 'accent',
  DIRECTEUR: 'info',
  COMPTABLE: 'success',
  SCOLARITE: 'warning',
  PARENT: 'neutral',
  ETUDIANT: 'info',
};

/** Formats de date (nombres tabulaires). */
const dfDate = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const dfDateTime = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Date ISO → texte lisible, ou « — ». */
function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dfDateTime.format(date);
}

/** Libellé complet d'un compte. */
function fullName(user: AuthUser): string {
  return `${user.first_name} ${user.last_name}`.trim() || user.email;
}

const CONTROL_CLASS =
  'h-9 rounded-lg border border-ink-200 bg-surface px-2.5 text-sm text-ink-700 ' +
  'transition-colors hover:border-ink-400 focus-visible:outline-2 ' +
  'focus-visible:ring-2 focus-visible:ring-brand-500/40';

/** Champ de filtre : libellé + contrôle, empilé sur mobile. */
function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-500">
      {label}
      {children}
    </label>
  );
}

/** Détail d'un compte : consultation seule (gestion → page Utilisateurs). */
function UserDetailDialog({
  user,
  onClose,
}: {
  user: AuthUser | null;
  onClose: () => void;
}) {
  if (!user) return null;

  const rows: Array<[string, string]> = [
    ['Nom complet', fullName(user)],
    ['E-mail', user.email],
    ['Rôle', ROLE_LABELS[user.role] ?? user.role],
    ['Téléphone', user.phone || '—'],
    ['Statut', user.is_active === false ? 'Désactivé' : 'Actif'],
    ['Dernière connexion', formatDateTime(user.last_login)],
    ['Inscrit le', formatDateTime(user.date_joined)],
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={fullName(user)}
      description={`Compte · ${user.email}`}
      className="max-w-xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fermer
        </Button>
      }
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {rows.map(([term, value]) => (
          <div key={term} className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">
              {term}
            </dt>
            <dd className="mt-0.5 truncate text-sm text-ink-900">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 rounded-lg border border-ink-200 bg-ink-50 p-3">
        <p className="text-xs text-ink-500">
          Création, modification et désactivation des comptes se font dans la
          page « Utilisateurs » (action journalisée côté serveur).
        </p>
      </div>
    </Dialog>
  );
}

/**
 * Section C du dashboard Administrateur : liste des comptes avec
 * recherche, filtres rôle / statut (paramètres serveur réels),
 * pagination et consultation du détail.
 */
export default function UsersTable() {
  const [searchInput, setSearchInput] = useState('');
  const [role, setRole] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [detail, setDetail] = useState<AuthUser | null>(null);

  const search = useDebouncedValue(searchInput.trim());

  const usersQuery = useQuery({
    queryKey: ['users', 'table', search, role, active, page, pageSize],
    queryFn: () =>
      fetchUsers({
        search: search || undefined,
        role: role || undefined,
        is_active: (active || undefined) as UsersQuery['is_active'],
        page,
        page_size: pageSize,
      }),
  });

  const columns: LegacyColumnDef<AuthUser>[] = useMemo(
    () => [
      {
        accessorKey: 'last_name',
        header: 'Nom',
        cell: ({ row }) => (
          <span className="text-ink-950">{fullName(row.original)}</span>
        ),
      },
      {
        accessorKey: 'email',
        header: 'E-mail',
        cell: ({ getValue }) => (
          <span className="text-ink-700">{getValue() as string}</span>
        ),
      },
      {
        accessorKey: 'role',
        header: 'Rôle',
        cell: ({ getValue }) => {
          const roleValue = getValue() as Role;
          return (
            <Badge tone={ROLE_TONES[roleValue] ?? 'neutral'}>
              {ROLE_LABELS[roleValue] ?? roleValue}
            </Badge>
          );
        },
      },
      {
        accessorKey: 'is_active',
        header: 'Statut',
        cell: ({ getValue }) => {
          const isActive = getValue() !== false;
          return (
            <span className="inline-flex items-center gap-1.5 text-sm">
              <span
                aria-hidden="true"
                className={cn(
                  'h-2 w-2 shrink-0 rounded-full',
                  isActive ? 'bg-[#16A34A]' : 'bg-[#DC2626]',
                )}
              />
              <span className={isActive ? 'text-ink-700' : 'text-[#b91c1c]'}>
                {isActive ? 'Actif' : 'Désactivé'}
              </span>
            </span>
          );
        },
      },
      {
        accessorKey: 'last_login',
        header: 'Dernière connexion',
        meta: { hideOnMobile: true },
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap tabular-nums text-ink-700">
            {formatDateTime(getValue() as string | null | undefined)}
          </span>
        ),
      },
      {
        accessorKey: 'date_joined',
        header: 'Inscrit le',
        meta: { hideOnMobile: true },
        cell: ({ getValue }) => {
          const iso = getValue() as string | undefined;
          return (
            <span className="whitespace-nowrap tabular-nums text-ink-700">
              {iso ? dfDate.format(new Date(iso)) : '—'}
            </span>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        meta: { className: 'text-right' },
        cell: ({ row }) => (
          <span className="inline-flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Détail du compte ${row.original.email}`}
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
      },
    ],
    [],
  );

  const data = usersQuery.data?.results ?? [];
  const total = usersQuery.data?.count ?? 0;
  const hasFilter = Boolean(search || role || active);

  return (
    <div className="space-y-3">
      {/* Filtres : chaque contrôle modifie réellement la requête serveur. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FilterField label="Recherche">
          <span className="relative block">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value);
                setPage(1);
              }}
              placeholder="Nom ou e-mail…"
              className={cn(CONTROL_CLASS, 'w-full pl-8')}
            />
          </span>
        </FilterField>

        <FilterField label="Rôle">
          <select
            value={role}
            onChange={(event) => {
              setRole(event.target.value);
              setPage(1);
            }}
            className={cn(CONTROL_CLASS, 'w-full')}
          >
            <option value="">Tous les rôles</option>
            {(Object.keys(ROLE_LABELS) as Role[]).map((roleKey) => (
              <option key={roleKey} value={roleKey}>
                {ROLE_LABELS[roleKey]}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField label="Statut">
          <select
            value={active}
            onChange={(event) => {
              setActive(event.target.value);
              setPage(1);
            }}
            className={cn(CONTROL_CLASS, 'w-full')}
          >
            <option value="">Tous les statuts</option>
            <option value="true">Actifs</option>
            <option value="false">Désactivés</option>
          </select>
        </FilterField>
      </div>

      <DataTable
        columns={columns}
        data={data}
        loading={usersQuery.isLoading}
        error={
          usersQuery.isError
            ? (usersQuery.error as { apiDetail?: string }).apiDetail ??
              'Chargement des comptes impossible.'
            : null
        }
        onRetry={() => usersQuery.refetch()}
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        emptyTitle="Aucun compte"
        emptyDescription={
          hasFilter
            ? 'Aucun compte ne correspond à ces filtres.'
            : 'Aucun compte enregistré.'
        }
      />

      <UserDetailDialog user={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
