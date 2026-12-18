import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { message } from '../api/notify';
import { Pencil, PowerOff, RotateCcw, Search, UserPlus } from 'lucide-react';
import api, { listOf, type ApiError } from '../api/client';
import type { AuthUser, Role } from '../api/types';
import PageHeader from '../components/PageHeader';
import Badge, { type BadgeTone } from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { ConfirmDialog, Dialog } from '../components/ui/Dialog';
import { Field, Input, Select } from '../components/ui/Field';

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: 'SUPERADMIN', label: 'Super administrateur' },
  { value: 'DIRECTEUR', label: 'Directeur' },
  { value: 'COMPTABLE', label: 'Comptable' },
  { value: 'SCOLARITE', label: 'Scolarité' },
  { value: 'PARENT', label: 'Parent' },
  { value: 'ETUDIANT', label: 'Étudiant' },
];

const ROLE_TONES: Record<Role, BadgeTone> = {
  SUPERADMIN: 'accent',
  DIRECTEUR: 'info',
  COMPTABLE: 'success',
  SCOLARITE: 'warning',
  PARENT: 'neutral',
  ETUDIANT: 'info',
};

const roleLabel = (value: string) =>
  ROLE_OPTIONS.find((o) => o.value === value)?.label || value;

const dt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('fr-FR') : '—';

interface CreateForm {
  email: string;
  phone: string;
  first_name: string;
  last_name: string;
  role: Role;
  password: string;
}

type CreateFormErrors = Partial<Record<keyof CreateForm, string>>;

interface EditForm {
  first_name: string;
  last_name: string;
  phone: string;
  role: Role | '';
  is_active: boolean;
  password: string;
}

type EditFormErrors = Partial<Record<'password', string>>;

const EMPTY_CREATE: CreateForm = {
  email: '',
  phone: '',
  first_name: '',
  last_name: '',
  role: 'SCOLARITE',
  password: '',
};

const EMPTY_EDIT: EditForm = {
  first_name: '',
  last_name: '',
  phone: '',
  role: '',
  is_active: true,
  password: '',
};

/**
 * Administration des comptes utilisateurs (SUPERADMIN).
 * La suppression désactive le compte (l'historique est préservé).
 */
export default function UsersPage() {
  const [rows, setRows] = useState<AuthUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [role, setRole] = useState<Role | undefined>(undefined);
  const [isActive, setIsActive] = useState<boolean | undefined>(undefined);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateForm>(EMPTY_CREATE);
  const [createErrors, setCreateErrors] = useState<CreateFormErrors>({});
  const [creating, setCreating] = useState(false);

  const [editTarget, setEditTarget] = useState<AuthUser | null>(null);
  const [editForm, setEditForm] = useState<EditForm>(EMPTY_EDIT);
  const [editErrors, setEditErrors] = useState<EditFormErrors>({});
  const [saving, setSaving] = useState(false);

  const [deactivateTarget, setDeactivateTarget] = useState<AuthUser | null>(
    null,
  );
  const [deactivating, setDeactivating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {
        page,
        page_size: pageSize,
      };
      if (search) params.search = search;
      if (role) params.role = role;
      if (isActive !== undefined) params.is_active = String(isActive);
      const { data } = await api.get('/accounts/users/', { params });
      const list = listOf<AuthUser>(data);
      setRows(list.results);
      setTotal(list.count);
    } catch (err) {
      const messageText =
        (err as ApiError).apiDetail || 'Chargement impossible.';
      setError(messageText);
      message.error(messageText);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, role, isActive]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  function updateCreate(
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) {
    const { name, value } = event.target;
    setCreateForm((current) => ({ ...current, [name]: value }));
    setCreateErrors((current) => ({ ...current, [name]: undefined }));
  }

  function updateEdit(
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) {
    const { name, value } = event.target;
    setEditForm((current) => ({ ...current, [name]: value }));
    setEditErrors((current) => ({ ...current, [name]: undefined }));
  }

  function openCreate() {
    setCreateOpen(true);
    setCreateForm(EMPTY_CREATE);
    setCreateErrors({});
  }

  function openEdit(record: AuthUser) {
    setEditTarget(record);
    setEditForm({
      first_name: record.first_name || '',
      last_name: record.last_name || '',
      phone: record.phone || '',
      role: record.role || '',
      is_active: record.is_active ?? true,
      password: '',
    });
    setEditErrors({});
  }

  async function handleCreate(event?: FormEvent) {
    event?.preventDefault();
    const errors: CreateFormErrors = {};
    if (!createForm.email.trim()) {
      errors.email = 'Obligatoire.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(createForm.email.trim())) {
      errors.email = 'Adresse invalide.';
    }
    if (!createForm.first_name.trim()) errors.first_name = 'Obligatoire.';
    if (!createForm.last_name.trim()) errors.last_name = 'Obligatoire.';
    if (!createForm.role) errors.role = 'Obligatoire.';
    if (!createForm.password) {
      errors.password = 'Obligatoire.';
    } else if (createForm.password.length < 8) {
      errors.password = '8 caractères minimum.';
    }
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setCreating(true);
    try {
      await api.post('/accounts/users/', {
        email: createForm.email.trim(),
        phone: createForm.phone,
        first_name: createForm.first_name,
        last_name: createForm.last_name,
        role: createForm.role,
        password: createForm.password,
      });
      message.success('Compte créé.');
      setCreateOpen(false);
      setCreateForm(EMPTY_CREATE);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Création impossible.');
    } finally {
      setCreating(false);
    }
  }

  async function handleEdit(event?: FormEvent) {
    event?.preventDefault();
    const errors: EditFormErrors = {};
    if (editForm.password && editForm.password.length < 8) {
      errors.password = '8 caractères minimum.';
    }
    setEditErrors(errors);
    if (Object.keys(errors).length > 0) return;
    if (!editTarget) return;

    const payload: Record<string, unknown> = {
      first_name: editForm.first_name,
      last_name: editForm.last_name,
      phone: editForm.phone,
      role: editForm.role,
      is_active: editForm.is_active,
    };
    if (editForm.password) payload.password = editForm.password;

    setSaving(true);
    try {
      await api.patch(`/accounts/users/${editTarget.id}/`, payload);
      message.success('Compte mis à jour.');
      setEditTarget(null);
      setEditForm(EMPTY_EDIT);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Mise à jour impossible.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate() {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      await api.delete(`/accounts/users/${deactivateTarget.id}/`);
      message.success('Compte désactivé.');
      setDeactivateTarget(null);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Désactivation impossible.');
    } finally {
      setDeactivating(false);
    }
  }

  async function handleReactivate(record: AuthUser) {
    try {
      await api.post(`/accounts/users/${record.id}/reactivate/`);
      message.success('Compte réactivé.');
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Réactivation impossible.');
    }
  }

  const columns: LegacyColumnDef<AuthUser>[] = [
    {
      accessorKey: 'email',
      header: 'E-mail',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
      meta: { hideOnMobile: true },
    },
    {
      id: 'name',
      header: 'Nom',
      enableSorting: false,
      cell: ({ row }) =>
        `${row.original.first_name || ''} ${row.original.last_name || ''}`.trim() ||
        '—',
    },
    {
      accessorKey: 'role',
      header: 'Rôle',
      cell: ({ getValue }) => {
        const roleValue = getValue<Role>();
        return (
          <Badge tone={ROLE_TONES[roleValue] || 'neutral'}>
            {roleLabel(roleValue)}
          </Badge>
        );
      },
    },
    {
      accessorKey: 'phone',
      header: 'Téléphone',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'is_active',
      header: 'Actif',
      cell: ({ getValue }) =>
        getValue<boolean>() ? (
          <Badge tone="success">Oui</Badge>
        ) : (
          <Badge tone="danger">Non</Badge>
        ),
    },
    {
      accessorKey: 'last_login',
      header: 'Dernier accès',
      cell: ({ getValue }) => dt(getValue<string | null>()),
      meta: { hideOnMobile: true },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="inline-flex flex-wrap items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openEdit(row.original)}
          >
            <Pencil size={15} aria-hidden="true" />
            Modifier
          </Button>
          {row.original.is_active ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger-text hover:text-danger-text"
              onClick={() => setDeactivateTarget(row.original)}
            >
              <PowerOff size={15} aria-hidden="true" />
              Désactiver
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="text-success-text hover:text-success-text"
              onClick={() => handleReactivate(row.original)}
            >
              <RotateCcw size={15} aria-hidden="true" />
              Réactiver
            </Button>
          )}
        </span>
      ),
      meta: { className: 'text-right' },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Utilisateurs"
        description="Comptes d'accès à l'application (SUPERADMIN uniquement)."
        actions={
          <Button onClick={openCreate}>
            <UserPlus size={15} aria-hidden="true" />
            Nouveau compte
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
        emptyTitle="Aucun compte utilisateur"
        emptyDescription={
          search || role || isActive !== undefined
            ? 'Aucun compte ne correspond aux filtres sélectionnés.'
            : 'Les comptes créés apparaîtront ici.'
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
                placeholder="Rechercher : e-mail, nom…"
                aria-label="Rechercher un utilisateur"
                className="pl-9"
              />
            </div>
            <Select
              value={role ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                setRole(value === '' ? undefined : (value as Role));
                setPage(1);
              }}
              aria-label="Filtrer par rôle"
              className="sm:w-52"
            >
              <option value="">Tous les rôles</option>
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Select
              value={isActive === undefined ? '' : String(isActive)}
              onChange={(event) => {
                const value = event.target.value;
                setIsActive(value === '' ? undefined : value === 'true');
                setPage(1);
              }}
              aria-label="Filtrer par état"
              className="sm:w-40"
            >
              <option value="">Tous les états</option>
              <option value="true">Actifs</option>
              <option value="false">Désactivés</option>
            </Select>
          </>
        }
      />

      {/* --- Création ------------------------------------------------- */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            setCreateForm(EMPTY_CREATE);
            setCreateErrors({});
          }
        }}
        title="Nouveau compte"
        description="Les champs obligatoires sont marqués d'un astérisque."
        className="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleCreate} loading={creating}>
              Créer
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="E-mail"
              htmlFor="create-email"
              required
              error={createErrors.email}
            >
              <Input
                id="create-email"
                name="email"
                type="email"
                autoComplete="off"
                value={createForm.email}
                onChange={updateCreate}
                invalid={Boolean(createErrors.email)}
              />
            </Field>
            <Field label="Téléphone" htmlFor="create-phone">
              <Input
                id="create-phone"
                name="phone"
                value={createForm.phone}
                onChange={updateCreate}
              />
            </Field>
            <Field
              label="Prénom"
              htmlFor="create-first-name"
              required
              error={createErrors.first_name}
            >
              <Input
                id="create-first-name"
                name="first_name"
                value={createForm.first_name}
                onChange={updateCreate}
                invalid={Boolean(createErrors.first_name)}
              />
            </Field>
            <Field
              label="Nom"
              htmlFor="create-last-name"
              required
              error={createErrors.last_name}
            >
              <Input
                id="create-last-name"
                name="last_name"
                value={createForm.last_name}
                onChange={updateCreate}
                invalid={Boolean(createErrors.last_name)}
              />
            </Field>
            <Field
              label="Rôle"
              htmlFor="create-role"
              required
              error={createErrors.role}
            >
              <Select
                id="create-role"
                name="role"
                value={createForm.role}
                onChange={updateCreate}
                invalid={Boolean(createErrors.role)}
              >
                {ROLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Mot de passe"
              htmlFor="create-password"
              required
              error={createErrors.password}
            >
              <Input
                id="create-password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={createForm.password}
                onChange={updateCreate}
                invalid={Boolean(createErrors.password)}
              />
            </Field>
          </div>
        </form>
      </Dialog>

      {/* --- Édition --------------------------------------------------- */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setEditTarget(null);
            setEditForm(EMPTY_EDIT);
            setEditErrors({});
          }
        }}
        title={editTarget ? `Modifier ${editTarget.email}` : ''}
        className="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditTarget(null)}>
              Annuler
            </Button>
            <Button onClick={handleEdit} loading={saving}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form onSubmit={handleEdit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Prénom" htmlFor="edit-first-name">
              <Input
                id="edit-first-name"
                name="first_name"
                value={editForm.first_name}
                onChange={updateEdit}
              />
            </Field>
            <Field label="Nom" htmlFor="edit-last-name">
              <Input
                id="edit-last-name"
                name="last_name"
                value={editForm.last_name}
                onChange={updateEdit}
              />
            </Field>
            <Field label="Téléphone" htmlFor="edit-phone">
              <Input
                id="edit-phone"
                name="phone"
                value={editForm.phone}
                onChange={updateEdit}
              />
            </Field>
            <Field label="Rôle" htmlFor="edit-role">
              <Select
                id="edit-role"
                name="role"
                value={editForm.role}
                onChange={updateEdit}
                disabled={editTarget?.role === 'SUPERADMIN'}
              >
                {ROLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Compte actif" htmlFor="edit-active">
              <Select
                id="edit-active"
                name="is_active"
                value={String(editForm.is_active)}
                onChange={(event) => {
                  setEditForm((current) => ({
                    ...current,
                    is_active: event.target.value === 'true',
                  }));
                }}
              >
                <option value="true">Oui</option>
                <option value="false">Non</option>
              </Select>
            </Field>
            <Field
              label="Nouveau mot de passe (facultatif)"
              htmlFor="edit-password"
              error={editErrors.password}
            >
              <Input
                id="edit-password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={editForm.password}
                onChange={updateEdit}
                invalid={Boolean(editErrors.password)}
              />
            </Field>
          </div>
          {editTarget?.role === 'SUPERADMIN' ? (
            <p className="text-xs text-ink-400">
              Le rôle du superadministrateur est figé : il ne peut pas être
              rétrogradé.
            </p>
          ) : null}
        </form>
      </Dialog>

      {/* --- Désactivation -------------------------------------------- */}
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        title="Désactiver ce compte ?"
        message={
          deactivateTarget
            ? `Le compte ${deactivateTarget.email} sera désactivé (l'historique est conservé).`
            : ''
        }
        confirmLabel="Désactiver"
        danger
        loading={deactivating}
        onConfirm={handleDeactivate}
      />
    </div>
  );
}
