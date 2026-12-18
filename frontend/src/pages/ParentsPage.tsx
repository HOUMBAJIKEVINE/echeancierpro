import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { message } from '../api/notify';
import { Eye, Link2, Pencil, Plus, Search, UserPlus } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type { Parent, Student } from '../api/types';
import PageHeader from '../components/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select } from '../components/ui/Field';

interface SelectOption {
  value: string;
  label: string;
}

interface ParentForm {
  last_name: string;
  first_name: string;
  phone: string;
  email: string;
  secondary_phone: string;
  address: string;
  is_active: boolean;
}

type ParentFormErrors = Partial<Record<keyof ParentForm, string>>;

interface AccountForm {
  email: string;
  password: string;
}

type AccountFormErrors = Partial<Record<keyof AccountForm, string>>;

interface LinkForm {
  student: string;
  relationship: string;
  is_primary: boolean;
  is_legal_guardian: boolean;
  receives_notifications: boolean;
  can_view_finances: boolean;
}

type LinkFormErrors = Partial<Record<keyof LinkForm, string>>;

const RELATIONSHIP_OPTIONS: SelectOption[] = [
  { value: 'FATHER', label: 'Père' },
  { value: 'MOTHER', label: 'Mère' },
  { value: 'LEGAL_GUARDIAN', label: 'Tuteur légal' },
  { value: 'OTHER', label: 'Autre' },
];

const relationshipLabel = (value: string) =>
  RELATIONSHIP_OPTIONS.find((o) => o.value === value)?.label || value || '—';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMPTY_PARENT_FORM: ParentForm = {
  last_name: '',
  first_name: '',
  phone: '',
  email: '',
  secondary_phone: '',
  address: '',
  is_active: true,
};

const EMPTY_ACCOUNT_FORM: AccountForm = {
  email: '',
  password: '',
};

const EMPTY_LINK_FORM: LinkForm = {
  student: '',
  relationship: 'MOTHER',
  is_primary: false,
  is_legal_guardian: false,
  receives_notifications: true,
  can_view_finances: true,
};

/**
 * Dossiers parents / tuteurs (SUPERADMIN, SCOLARITÉ) :
 * création, édition, création de compte, rattachement aux étudiants.
 */
export default function ParentsPage() {
  const { user } = useAuth();
  const write =
    user?.role === 'SUPERADMIN' || user?.role === 'SCOLARITE';

  const [rows, setRows] = useState<Parent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<ParentForm>(EMPTY_PARENT_FORM);
  const [createErrors, setCreateErrors] = useState<ParentFormErrors>({});
  const [creating, setCreating] = useState(false);

  const [editTarget, setEditTarget] = useState<Parent | null>(null);
  const [editForm, setEditForm] = useState<ParentForm>(EMPTY_PARENT_FORM);
  const [editErrors, setEditErrors] = useState<ParentFormErrors>({});
  const [savingEdit, setSavingEdit] = useState(false);

  const [detail, setDetail] = useState<Parent | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [accountOpen, setAccountOpen] = useState(false);
  const [accountForm, setAccountForm] =
    useState<AccountForm>(EMPTY_ACCOUNT_FORM);
  const [accountErrors, setAccountErrors] = useState<AccountFormErrors>({});
  const [savingAccount, setSavingAccount] = useState(false);

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkForm, setLinkForm] = useState<LinkForm>(EMPTY_LINK_FORM);
  const [linkErrors, setLinkErrors] = useState<LinkFormErrors>({});
  const [linking, setLinking] = useState(false);

  const [studentOptions, setStudentOptions] = useState<SelectOption[]>([]);
  const [selectedStudentOption, setSelectedStudentOption] =
    useState<SelectOption | null>(null);
  const [studentTerm, setStudentTerm] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {
        page,
        page_size: pageSize,
      };
      if (search) params.search = search;
      const { data } = await api.get('/parents/', { params });
      const list = listOf<Parent>(data);
      setRows(list.results);
      setTotal(list.count);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search]);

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

  async function openDetail(record: Parent) {
    setDetailLoading(true);
    try {
      const { data } = await api.get<Parent>(`/parents/${record.id}/`);
      setDetail(data);
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Détail indisponible.');
    } finally {
      setDetailLoading(false);
    }
  }

  // --- Création ------------------------------------------------------
  function openCreate() {
    setCreateForm(EMPTY_PARENT_FORM);
    setCreateErrors({});
    setCreateOpen(true);
  }

  function updateCreateForm(event: ChangeEvent<HTMLInputElement>) {
    const { name, value, type, checked } = event.target;
    setCreateForm((current) => ({
      ...current,
      [name]: type === 'checkbox' ? checked : value,
    }));
    setCreateErrors((current) => ({ ...current, [name]: undefined }));
  }

  function validateParentForm(form: ParentForm): ParentFormErrors {
    const errors: ParentFormErrors = {};
    if (!form.last_name.trim()) errors.last_name = 'Obligatoire.';
    if (!form.first_name.trim()) errors.first_name = 'Obligatoire.';
    if (!form.phone.trim()) errors.phone = 'Obligatoire.';
    if (form.email && !EMAIL_RE.test(form.email)) {
      errors.email = 'Adresse invalide.';
    }
    return errors;
  }

  async function handleCreate(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors = validateParentForm(createForm);
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setCreating(true);
    try {
      await api.post('/parents/', createForm);
      message.success('Dossier parent créé.');
      setCreateOpen(false);
      setCreateForm(EMPTY_PARENT_FORM);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Création impossible.');
    } finally {
      setCreating(false);
    }
  }

  // --- Édition -------------------------------------------------------
  function openEdit(record: Parent) {
    setEditTarget(record);
    setEditForm({
      last_name: record.last_name || '',
      first_name: record.first_name || '',
      phone: record.phone || '',
      email: record.email || '',
      secondary_phone: record.secondary_phone || '',
      address: record.address || '',
      is_active: Boolean(record.is_active),
    });
    setEditErrors({});
    setDetail(null);
  }

  function updateEditForm(event: ChangeEvent<HTMLInputElement>) {
    const { name, value, type, checked } = event.target;
    setEditForm((current) => ({
      ...current,
      [name]: type === 'checkbox' ? checked : value,
    }));
    setEditErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleEdit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!editTarget) return;
    const errors: ParentFormErrors = {};
    if (editForm.email && !EMAIL_RE.test(editForm.email)) {
      errors.email = 'Adresse invalide.';
    }
    setEditErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingEdit(true);
    try {
      await api.patch(`/parents/${editTarget.id}/`, editForm);
      message.success('Dossier parent mis à jour.');
      setEditTarget(null);
      setEditForm(EMPTY_PARENT_FORM);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Mise à jour impossible.');
    } finally {
      setSavingEdit(false);
    }
  }

  // --- Compte parent -------------------------------------------------
  function openAccount() {
    setAccountForm(EMPTY_ACCOUNT_FORM);
    setAccountErrors({});
    setAccountOpen(true);
  }

  function updateAccountForm(event: ChangeEvent<HTMLInputElement>) {
    const { name, value } = event.target;
    setAccountForm((current) => ({ ...current, [name]: value }));
    setAccountErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleCreateAccount(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!detail) return;
    const errors: AccountFormErrors = {};
    if (!accountForm.email.trim()) errors.email = 'Obligatoire.';
    else if (!EMAIL_RE.test(accountForm.email)) {
      errors.email = 'Adresse invalide.';
    }
    if (!accountForm.password.trim()) errors.password = 'Obligatoire.';
    else if (accountForm.password.length < 8) {
      errors.password = '8 caractères minimum.';
    }
    setAccountErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingAccount(true);
    try {
      await api.post(`/parents/${detail.id}/account/`, accountForm);
      message.success('Compte parent créé.');
      setAccountOpen(false);
      setAccountForm(EMPTY_ACCOUNT_FORM);
      openDetail(detail);
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Création du compte impossible.',
      );
    } finally {
      setSavingAccount(false);
    }
  }

  // --- Rattachement étudiant -----------------------------------------
  async function searchStudents(term: string) {
    try {
      const { data } = await api.get('/students/', {
        params: { search: term || '', page_size: 10 },
      });
      setStudentOptions(
        listOf<Student>(data).results.map((s) => ({
          value: s.id,
          label: `${s.last_name} ${s.first_name} — ${s.matricule}`,
        })),
      );
    } catch {
      setStudentOptions([]);
    }
  }

  function openLink() {
    setLinkForm(EMPTY_LINK_FORM);
    setLinkErrors({});
    setStudentTerm('');
    setSelectedStudentOption(null);
    setLinkOpen(true);
    searchStudents('');
  }

  function updateLinkForm(
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) {
    const { name, value, type } = event.target;
    const checked =
      event.target instanceof HTMLInputElement ? event.target.checked : false;
    setLinkForm((current) => ({
      ...current,
      [name]: type === 'checkbox' ? checked : value,
    }));
    setLinkErrors((current) => ({ ...current, [name]: undefined }));
  }

  function handleStudentChange(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value;
    setSelectedStudentOption(
      studentOptions.find((option) => option.value === value) || null,
    );
    setLinkForm((current) => ({ ...current, student: value }));
    setLinkErrors((current) => ({ ...current, student: undefined }));
  }

  async function handleLink(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!detail) return;
    const errors: LinkFormErrors = {};
    if (!linkForm.student) errors.student = 'Obligatoire.';
    if (!linkForm.relationship) errors.relationship = 'Obligatoire.';
    setLinkErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setLinking(true);
    try {
      await api.post('/student-parents/', {
        ...linkForm,
        parent: detail.id,
      });
      message.success('Étudiant rattaché au parent.');
      setLinkOpen(false);
      setLinkForm(EMPTY_LINK_FORM);
      openDetail(detail);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Rattachement impossible.');
    } finally {
      setLinking(false);
    }
  }

  const columns: LegacyColumnDef<Parent>[] = [
    {
      id: 'name',
      header: 'Nom complet',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="font-medium text-ink-950">
          {row.original.last_name} {row.original.first_name}
        </span>
      ),
    },
    {
      accessorKey: 'email',
      header: 'E-mail',
      cell: ({ getValue }) => getValue<string>() || '—',
    },
    {
      accessorKey: 'phone',
      header: 'Téléphone',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'children_count',
      header: 'Enfants',
      enableSorting: false,
      cell: ({ row }) => {
        const count = row.original.children?.length ?? 0;
        return <span className="tabular-nums">{count}</span>;
      },
      meta: { className: 'text-right' },
    },
    {
      id: 'finances',
      header: 'Finances',
      enableSorting: false,
      cell: ({ row }) => {
        const children = row.original.children || [];
        if (children.length === 0) return '—';
        const withAccess = children.filter(
          (child) => child.can_view_finances,
        ).length;
        return withAccess > 0 ? (
          <Badge tone="success">Accès ({withAccess})</Badge>
        ) : (
          <Badge tone="neutral">Sans accès</Badge>
        );
      },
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
      accessorKey: 'account_email',
      header: 'Compte',
      cell: ({ getValue }) => {
        const accountEmail = getValue<string | undefined>();
        return accountEmail ? (
          <Badge tone="info">{accountEmail}</Badge>
        ) : (
          <Badge tone="neutral">Aucun compte</Badge>
        );
      },
      meta: { hideOnMobile: true },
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
              openDetail(row.original);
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

  const studentSelectOptions =
    selectedStudentOption &&
    !studentOptions.some(
      (option) => option.value === selectedStudentOption.value,
    )
      ? [selectedStudentOption, ...studentOptions]
      : studentOptions;

  return (
    <div>
      <PageHeader
        title="Parents / tuteurs"
        description="Dossiers des parents, rattachement aux étudiants et comptes d'accès."
        actions={
          write ? (
            <Button onClick={openCreate}>
              <Plus size={15} aria-hidden="true" />
              Nouveau parent
            </Button>
          ) : null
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
        onRowClick={openDetail}
        emptyTitle="Aucun dossier parent"
        emptyDescription={
          search
            ? 'Aucun dossier ne correspond à la recherche.'
            : 'Les dossiers créés apparaîtront ici.'
        }
        toolbar={
          <div className="relative w-full sm:max-w-sm">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Rechercher : nom, téléphone, e-mail…"
              aria-label="Rechercher un parent"
              className="pl-9"
            />
          </div>
        }
      />

      {/* --- Création ------------------------------------------------- */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            setCreateForm(EMPTY_PARENT_FORM);
            setCreateErrors({});
          }
        }}
        title="Nouveau dossier parent"
        description="Les champs obligatoires sont marqués d’un astérisque."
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
              label="Nom"
              htmlFor="last_name"
              required
              error={createErrors.last_name}
            >
              <Input
                id="last_name"
                name="last_name"
                value={createForm.last_name}
                onChange={updateCreateForm}
                invalid={Boolean(createErrors.last_name)}
              />
            </Field>
            <Field
              label="Prénom"
              htmlFor="first_name"
              required
              error={createErrors.first_name}
            >
              <Input
                id="first_name"
                name="first_name"
                value={createForm.first_name}
                onChange={updateCreateForm}
                invalid={Boolean(createErrors.first_name)}
              />
            </Field>
            <Field
              label="Téléphone"
              htmlFor="phone"
              required
              error={createErrors.phone}
            >
              <Input
                id="phone"
                name="phone"
                value={createForm.phone}
                onChange={updateCreateForm}
                placeholder="+229 97 00 00 00"
                invalid={Boolean(createErrors.phone)}
              />
            </Field>
            <Field label="E-mail" htmlFor="email" error={createErrors.email}>
              <Input
                id="email"
                name="email"
                type="email"
                value={createForm.email}
                onChange={updateCreateForm}
                invalid={Boolean(createErrors.email)}
              />
            </Field>
            <Field label="Téléphone secondaire" htmlFor="secondary_phone">
              <Input
                id="secondary_phone"
                name="secondary_phone"
                value={createForm.secondary_phone}
                onChange={updateCreateForm}
              />
            </Field>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-sm text-ink-900">
                <input
                  type="checkbox"
                  name="is_active"
                  checked={createForm.is_active}
                  onChange={updateCreateForm}
                  className="h-4 w-4 rounded border-ink-200 accent-brand-500"
                />
                Dossier actif
              </label>
            </div>
          </div>
          <Field label="Adresse" htmlFor="address">
            <Input
              id="address"
              name="address"
              value={createForm.address}
              onChange={updateCreateForm}
            />
          </Field>
        </form>
      </Dialog>

      {/* --- Édition --------------------------------------------------- */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
        title={
          editTarget
            ? `Modifier ${editTarget.last_name} ${editTarget.first_name}`
            : ''
        }
        className="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditTarget(null)}>
              Annuler
            </Button>
            <Button onClick={handleEdit} loading={savingEdit}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form onSubmit={handleEdit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Nom" htmlFor="edit_last_name">
              <Input
                id="edit_last_name"
                name="last_name"
                value={editForm.last_name}
                onChange={updateEditForm}
              />
            </Field>
            <Field label="Prénom" htmlFor="edit_first_name">
              <Input
                id="edit_first_name"
                name="first_name"
                value={editForm.first_name}
                onChange={updateEditForm}
              />
            </Field>
            <Field label="Téléphone" htmlFor="edit_phone">
              <Input
                id="edit_phone"
                name="phone"
                value={editForm.phone}
                onChange={updateEditForm}
              />
            </Field>
            <Field label="E-mail" htmlFor="edit_email" error={editErrors.email}>
              <Input
                id="edit_email"
                name="email"
                type="email"
                value={editForm.email}
                onChange={updateEditForm}
                invalid={Boolean(editErrors.email)}
              />
            </Field>
            <Field label="Téléphone secondaire" htmlFor="edit_secondary_phone">
              <Input
                id="edit_secondary_phone"
                name="secondary_phone"
                value={editForm.secondary_phone}
                onChange={updateEditForm}
              />
            </Field>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-sm text-ink-900">
                <input
                  type="checkbox"
                  name="is_active"
                  checked={editForm.is_active}
                  onChange={updateEditForm}
                  className="h-4 w-4 rounded border-ink-200 accent-brand-500"
                />
                Dossier actif
              </label>
            </div>
          </div>
          <Field label="Adresse" htmlFor="edit_address">
            <Input
              id="edit_address"
              name="address"
              value={editForm.address}
              onChange={updateEditForm}
            />
          </Field>
        </form>
      </Dialog>

      {/* --- Détail ---------------------------------------------------- */}
      <Dialog
        open={Boolean(detail) || detailLoading}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        title={detail ? `${detail.last_name} ${detail.first_name}` : 'Chargement du dossier…'}
        className="max-w-2xl"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            {write && detail ? (
              <Button variant="secondary" onClick={openLink}>
                <Link2 size={15} aria-hidden="true" />
                Relier un étudiant
              </Button>
            ) : null}
            {write && detail && !detail.account_email ? (
              <Button onClick={openAccount}>
                <UserPlus size={15} aria-hidden="true" />
                Créer un compte parent
              </Button>
            ) : null}
            {write && detail ? (
              <Button variant="secondary" onClick={() => openEdit(detail)}>
                <Pencil size={15} aria-hidden="true" />
                Modifier
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => setDetail(null)}>
              Fermer
            </Button>
          </div>
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone="info">{detail.phone || 'Sans téléphone'}</Badge>
              {detail.is_active ? (
                <Badge tone="success">Actif</Badge>
              ) : (
                <Badge tone="danger">Inactif</Badge>
              )}
              {detail.account_email ? (
                <Badge tone="success">Compte : {detail.account_email}</Badge>
              ) : (
                <Badge tone="neutral">Aucun compte</Badge>
              )}
            </div>

            <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <p>
                <span className="text-ink-500">E-mail :</span>{' '}
                {detail.email || '—'}
              </p>
              <p>
                <span className="text-ink-500">Tél. secondaire :</span>{' '}
                {detail.secondary_phone || '—'}
              </p>
              <p className="sm:col-span-2">
                <span className="text-ink-500">Adresse :</span>{' '}
                {detail.address || '—'}
              </p>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
                Enfants rattachés
              </h3>
              {detail.children?.length ? (
                <ul className="space-y-1.5">
                  {detail.children.map((child) => (
                    <li
                      key={child.link_id}
                      className="flex items-center justify-between rounded-lg border border-ink-200 px-3 py-2 text-sm"
                    >
                      <span>
                        {child.full_name}
                        <span className="ml-2 text-xs text-ink-400">
                          {child.matricule} ·{' '}
                          {relationshipLabel(child.relationship)}
                        </span>
                      </span>
                      <span className="flex gap-1.5">
                        {child.is_primary ? (
                          <Badge tone="warning">Principal</Badge>
                        ) : null}
                        {child.can_view_finances ? (
                          <Badge tone="success">Finances</Badge>
                        ) : (
                          <Badge tone="neutral">Sans finances</Badge>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-400">
                  Aucun enfant rattaché — utilisez « Relier un étudiant ».
                </p>
              )}
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* --- Création de compte ---------------------------------------- */}
      <Dialog
        open={accountOpen}
        onOpenChange={(open) => {
          setAccountOpen(open);
          if (!open) {
            setAccountForm(EMPTY_ACCOUNT_FORM);
            setAccountErrors({});
          }
        }}
        title="Créer un compte parent"
        description={`Un compte PARENT sera créé et lié au dossier ${detail?.last_name || ''} ${detail?.first_name || ''}.`}
        className="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAccountOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleCreateAccount} loading={savingAccount}>
              Créer le compte
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateAccount} noValidate className="space-y-4">
          <Field
            label="E-mail de connexion"
            htmlFor="account_email"
            required
            error={accountErrors.email}
          >
            <Input
              id="account_email"
              name="email"
              type="email"
              autoComplete="off"
              value={accountForm.email}
              onChange={updateAccountForm}
              invalid={Boolean(accountErrors.email)}
            />
          </Field>
          <Field
            label="Mot de passe provisoire"
            htmlFor="account_password"
            required
            error={accountErrors.password}
          >
            <Input
              id="account_password"
              name="password"
              type="password"
              autoComplete="new-password"
              value={accountForm.password}
              onChange={updateAccountForm}
              invalid={Boolean(accountErrors.password)}
            />
          </Field>
        </form>
      </Dialog>

      {/* --- Rattachement étudiant -------------------------------------- */}
      <Dialog
        open={linkOpen}
        onOpenChange={(open) => {
          setLinkOpen(open);
          if (!open) {
            setLinkForm(EMPTY_LINK_FORM);
            setLinkErrors({});
          }
        }}
        title="Relier un étudiant"
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLinkOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleLink} loading={linking}>
              Relier
            </Button>
          </>
        }
      >
        <form onSubmit={handleLink} noValidate className="space-y-4">
          <Field
            label="Étudiant"
            htmlFor="link_student"
            required
            error={linkErrors.student}
          >
            <div className="space-y-2">
              <div className="relative">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <Input
                  value={studentTerm}
                  onChange={(event) => {
                    setStudentTerm(event.target.value);
                    searchStudents(event.target.value);
                  }}
                  placeholder="Rechercher un étudiant…"
                  aria-label="Rechercher un étudiant"
                  className="pl-9"
                />
              </div>
              <Select
                id="link_student"
                name="student"
                value={linkForm.student}
                onChange={handleStudentChange}
                invalid={Boolean(linkErrors.student)}
              >
                <option value="">Sélectionnez un étudiant…</option>
                {studentSelectOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Lien de parenté"
              htmlFor="link_relationship"
              required
              error={linkErrors.relationship}
            >
              <Select
                id="link_relationship"
                name="relationship"
                value={linkForm.relationship}
                onChange={updateLinkForm}
                invalid={Boolean(linkErrors.relationship)}
              >
                {RELATIONSHIP_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="space-y-2 pt-6 text-sm text-ink-900">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="is_primary"
                  checked={linkForm.is_primary}
                  onChange={updateLinkForm}
                  className="h-4 w-4 rounded border-ink-200 accent-brand-500"
                />
                Parent principal
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="is_legal_guardian"
                  checked={linkForm.is_legal_guardian}
                  onChange={updateLinkForm}
                  className="h-4 w-4 rounded border-ink-200 accent-brand-500"
                />
                Tuteur légal
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm text-ink-900">
              <input
                type="checkbox"
                name="can_view_finances"
                checked={linkForm.can_view_finances}
                onChange={updateLinkForm}
                className="h-4 w-4 rounded border-ink-200 accent-brand-500"
              />
              Accès aux finances
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-900">
              <input
                type="checkbox"
                name="receives_notifications"
                checked={linkForm.receives_notifications}
                onChange={updateLinkForm}
                className="h-4 w-4 rounded border-ink-200 accent-brand-500"
              />
              Reçoit les notifications
            </label>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
