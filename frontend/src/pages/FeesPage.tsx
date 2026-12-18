import { useCallback, useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { Ban, Check, Plus, Search, X } from 'lucide-react';
import { message } from '../api/notify';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type {
  AcademicYear,
  Enrollment,
  FeeCategory,
  FeeStructure,
  ProgramLevel,
  Role,
  Scholarship,
  Student,
  StudentFee,
  StudentScholarship,
} from '../api/types';
import PageHeader from '../components/PageHeader';
import StatusTag from '../components/StatusTag';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea, Toggle } from '../components/ui/Field';
import { cn } from '../lib/cn';

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (n: number) => `${nf.format(n || 0)} FCFA`;

const STAFF_ROLES: Role[] = ['SUPERADMIN', 'DIRECTEUR', 'COMPTABLE'];
const DECISION_ROLES: Role[] = ['SUPERADMIN', 'DIRECTEUR'];

interface SelectOption {
  value: string;
  label: string;
}

const FEE_STATUS_OPTIONS: SelectOption[] = [
  { value: 'PENDING', label: 'En attente' },
  { value: 'PARTIAL', label: 'Partiellement payé' },
  { value: 'PAID', label: 'Payé' },
  { value: 'CANCELLED', label: 'Annulé' },
];

const SCHOLARSHIP_STATUS_OPTIONS: SelectOption[] = [
  { value: 'PENDING', label: 'En attente' },
  { value: 'APPROVED', label: 'Approuvée' },
  { value: 'REJECTED', label: 'Refusée' },
  { value: 'REVOKED', label: 'Retirée' },
];

interface FeeForm {
  enrollment: string;
  category: string;
  initial_amount: string;
  discount_amount: string;
  label: string;
  notes: string;
}

type FeeFormErrors = Partial<Record<keyof FeeForm, string>>;

const emptyFeeForm: FeeForm = {
  enrollment: '',
  category: '',
  initial_amount: '',
  discount_amount: '0',
  label: '',
  notes: '',
};

/** Onglet « Frais » : lignes de frais affectées aux inscriptions. */
function FeesTab({ staff }: { staff: boolean }) {
  const [rows, setRows] = useState<StudentFee[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<FeeForm>(emptyFeeForm);
  const [formErrors, setFormErrors] = useState<FeeFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [categoryOptions, setCategoryOptions] = useState<SelectOption[]>([]);
  const [enrollmentOptions, setEnrollmentOptions] = useState<SelectOption[]>(
    [],
  );
  const [enrollmentSearch, setEnrollmentSearch] = useState('');

  const [cancelTarget, setCancelTarget] = useState<StudentFee | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {
        page,
        page_size: pageSize,
      };
      if (search) params.search = search;
      if (status) params.status = status;
      const { data } = await api.get('/student-fees/', { params });
      const list = listOf<StudentFee>(data);
      setRows(list.results);
      setTotal(list.count);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, status]);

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

  async function searchEnrollments(term: string) {
    try {
      const { data } = await api.get('/enrollments/', {
        params: { search: term || '', page_size: 10 },
      });
      setEnrollmentOptions(
        listOf<Enrollment>(data).results.map((e) => ({
          value: e.id,
          label: `${e.student_name} — ${e.reference}`,
        })),
      );
    } catch {
      setEnrollmentOptions([]);
    }
  }

  useEffect(() => {
    if (!createOpen) return undefined;
    const timer = setTimeout(() => searchEnrollments(enrollmentSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [createOpen, enrollmentSearch]);

  async function loadCategories() {
    try {
      const { data } = await api.get('/fee-categories/', {
        params: { page_size: 100, is_active: true },
      });
      setCategoryOptions(
        listOf<FeeCategory>(data).results.map((c) => ({
          value: c.id,
          label: `${c.name}${c.is_tuition ? ' (scolarité)' : ''}`,
        })),
      );
    } catch {
      setCategoryOptions([]);
    }
  }

  function openCreate() {
    setForm(emptyFeeForm);
    setFormErrors({});
    setEnrollmentSearch('');
    setCreateOpen(true);
    loadCategories();
  }

  function update<K extends keyof FeeForm>(name: K, value: FeeForm[K]) {
    setForm((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleCreate(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: FeeFormErrors = {};
    if (!form.enrollment) errors.enrollment = 'Obligatoire.';
    if (!form.category) errors.category = 'Obligatoire.';
    if (!form.initial_amount || Number(form.initial_amount) <= 0) {
      errors.initial_amount = 'Montant obligatoire.';
    }
    if (form.discount_amount !== '' && Number(form.discount_amount) < 0) {
      errors.discount_amount = 'Montant invalide.';
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      await api.post('/student-fees/', {
        // enrollment et category sont des UUID : les envoyer tels quels.
        enrollment: String(form.enrollment),
        category: String(form.category),
        initial_amount: Number(form.initial_amount),
        discount_amount: Number(form.discount_amount || 0),
        label: form.label || '',
        notes: form.notes || '',
      });
      message.success('Frais ajouté.');
      setCreateOpen(false);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Ajout impossible.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      setCancelError('Motif obligatoire.');
      return;
    }
    setCancelling(true);
    try {
      await api.post(`/student-fees/${cancelTarget.id}/cancel/`, {
        reason: cancelReason.trim(),
      });
      message.success('Frais annulé.');
      setCancelTarget(null);
      setCancelReason('');
      load();
    } catch (err) {
      setCancelError((err as ApiError).apiDetail || 'Annulation impossible.');
    } finally {
      setCancelling(false);
    }
  }

  const columns: LegacyColumnDef<StudentFee>[] = [
    {
      accessorKey: 'reference',
      header: 'Référence',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    {
      id: 'student',
      header: 'Étudiant',
      enableSorting: false,
      cell: ({ row }) => (
        <span>
          {row.original.student_name}
          <span className="ml-2 text-xs text-ink-400">
            {row.original.student_matricule}
          </span>
        </span>
      ),
    },
    {
      accessorKey: 'label',
      header: 'Libellé',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      id: 'category',
      header: 'Catégorie',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="flex flex-wrap items-center gap-1">
          {row.original.category_name}
          {row.original.is_tuition ? (
            <Badge tone="warning">Scolarité</Badge>
          ) : null}
        </span>
      ),
    },
    {
      accessorKey: 'net_amount',
      header: 'Montant net',
      cell: ({ getValue }) => (
        <span className="font-medium tabular-nums text-ink-900">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'paid_amount',
      header: 'Payé',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-[#15803d] dark:text-[#4ade80]">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
    {
      accessorKey: 'remaining_amount',
      header: 'Restant',
      cell: ({ getValue }) => (
        <span className="tabular-nums text-ink-900">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
    {
      accessorKey: 'status',
      header: 'Statut',
      cell: ({ getValue }) => <StatusTag value={getValue<string>()} />,
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => {
        if (!staff || row.original.status === 'CANCELLED') return null;
        return (
          <span className="inline-flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-[#fdecec] dark:hover:bg-[#3a1717]"
              onClick={(event) => {
                event.stopPropagation();
                setCancelError(null);
                setCancelReason('');
                setCancelTarget(row.original);
              }}
            >
              <Ban size={15} aria-hidden="true" />
              Annuler
            </Button>
          </span>
        );
      },
      meta: { className: 'text-right', hideOnMobile: true },
    },
  ];

  return (
    <div>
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
        emptyTitle="Aucun frais pour le moment."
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
                placeholder="Rechercher : référence, libellé, matricule, nom…"
                aria-label="Rechercher un frais"
                className="pl-9"
              />
            </div>
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
              aria-label="Filtrer par statut"
              className="sm:w-48"
            >
              <option value="">Tous les statuts</option>
              {FEE_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            {staff ? (
              <Button onClick={openCreate} className="sm:ml-auto">
                <Plus size={15} aria-hidden="true" />
                Ajouter un frais
              </Button>
            ) : null}
          </>
        }
      />

      {/* --- Ajout d'un frais ---------------------------------------- */}
      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Ajouter un frais"
        className="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleCreate} loading={saving}>
              Créer
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} noValidate className="space-y-4">
          <Field label="Inscription" htmlFor="fee-enrollment" required error={formErrors.enrollment}>
            <Input
              value={enrollmentSearch}
              onChange={(event) => setEnrollmentSearch(event.target.value)}
              placeholder="Rechercher un étudiant inscrit…"
              aria-label="Rechercher une inscription"
              className="mb-2"
            />
            <Select
              id="fee-enrollment"
              value={form.enrollment}
              onChange={(event) => update('enrollment', event.target.value)}
              invalid={Boolean(formErrors.enrollment)}
            >
              <option value="">Sélectionnez une inscription…</option>
              {enrollmentOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Catégorie de frais" htmlFor="fee-category" required error={formErrors.category}>
            <Select
              id="fee-category"
              value={form.category}
              onChange={(event) => update('category', event.target.value)}
              invalid={Boolean(formErrors.category)}
            >
              <option value="">Sélectionnez une catégorie…</option>
              {categoryOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Montant initial (FCFA)"
              htmlFor="fee-initial"
              required
              error={formErrors.initial_amount}
            >
              <Input
                id="fee-initial"
                type="number"
                min="1"
                step="1000"
                value={form.initial_amount}
                onChange={(event) => update('initial_amount', event.target.value)}
                invalid={Boolean(formErrors.initial_amount)}
              />
            </Field>
            <Field label="Réduction (FCFA)" htmlFor="fee-discount" error={formErrors.discount_amount}>
              <Input
                id="fee-discount"
                type="number"
                min="0"
                step="1000"
                value={form.discount_amount}
                onChange={(event) => update('discount_amount', event.target.value)}
                invalid={Boolean(formErrors.discount_amount)}
              />
            </Field>
          </div>

          <Field
            label="Libellé"
            htmlFor="fee-label"
            hint="Facultatif : le nom de la catégorie est repris par défaut."
          >
            <Input
              id="fee-label"
              maxLength={150}
              value={form.label}
              onChange={(event) => update('label', event.target.value)}
            />
          </Field>

          <Field label="Notes" htmlFor="fee-notes">
            <Textarea
              id="fee-notes"
              rows={2}
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
            />
          </Field>

          <p className="text-xs text-ink-400">
            Le montant net est calculé côté serveur : montant initial moins
            réduction.
          </p>
        </form>
      </Dialog>

      {/* --- Annulation ---------------------------------------------- */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title="Annuler le frais"
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelTarget(null)}>
              Retour
            </Button>
            <Button variant="danger" onClick={handleCancel} loading={cancelling}>
              Annuler le frais
            </Button>
          </>
        }
      >
        <form onSubmit={handleCancel} noValidate className="space-y-3">
          <p className="text-sm text-ink-500">
            Frais {cancelTarget?.reference} — {fcfa(cancelTarget?.net_amount ?? 0)}. Un
            frais ayant reçu des paiements validés ne peut pas être annulé.
          </p>
          <Field
            label="Motif d’annulation"
            htmlFor="fee-cancel-reason"
            required
            error={cancelError}
          >
            <Textarea
              id="fee-cancel-reason"
              rows={3}
              value={cancelReason}
              onChange={(event) => {
                setCancelReason(event.target.value);
                setCancelError(null);
              }}
              invalid={Boolean(cancelError)}
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
}

interface StructureForm {
  category: string;
  academic_year: string;
  program_level: string;
  amount: string | number;
  description: string;
  is_active: boolean;
}

type StructureFormErrors = Partial<Record<keyof StructureForm, string>>;

const emptyStructureForm: StructureForm = {
  category: '',
  academic_year: '',
  program_level: '',
  amount: '',
  description: '',
  is_active: true,
};

/** Onglet « Barèmes » : barèmes par catégorie, année et filière/niveau. */
function StructuresTab() {
  const [rows, setRows] = useState<FeeStructure[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');

  // `editor` : null = création d'un nouveau barème, sinon barème modifié.
  const [editorOpen, setEditorOpen] = useState(false);
  const [editor, setEditor] = useState<FeeStructure | null>(null);
  const [form, setForm] = useState<StructureForm>(emptyStructureForm);
  const [formErrors, setFormErrors] = useState<StructureFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [categoryOptions, setCategoryOptions] = useState<SelectOption[]>([]);
  const [yearOptions, setYearOptions] = useState<SelectOption[]>([]);
  const [programLevelOptions, setProgramLevelOptions] = useState<
    SelectOption[]
  >([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {
        page,
        page_size: pageSize,
      };
      if (search) params.search = search;
      const { data } = await api.get('/fee-structures/', { params });
      const list = listOf<FeeStructure>(data);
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

  async function loadSelectors() {
    try {
      const [cat, years, pls] = await Promise.all([
        api.get('/fee-categories/', { params: { page_size: 100 } }),
        api.get('/academic-years/', { params: { page_size: 100 } }),
        api.get('/program-levels/', { params: { page_size: 100 } }),
      ]);
      setCategoryOptions(
        listOf<FeeCategory>(cat.data).results.map((c) => ({
          value: c.id,
          label: c.name,
        })),
      );
      setYearOptions(
        listOf<AcademicYear>(years.data).results.map((y) => ({
          value: y.id,
          label: y.name,
        })),
      );
      setProgramLevelOptions(
        listOf<ProgramLevel>(pls.data).results.map((p) => ({
          value: p.id,
          label: `${p.program_name} — ${p.level_name}`,
        })),
      );
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Référentiels indisponibles.',
      );
    }
  }

  function closeEditor() {
    setEditorOpen(false);
    setEditor(null);
  }

  function openEditor(record: FeeStructure | null) {
    setEditor(record);
    setEditorOpen(true);
    setFormErrors({});
    loadSelectors();
    if (record) {
      setForm({
        category: record.category,
        academic_year: record.academic_year,
        program_level: record.program_level,
        amount: record.amount,
        description: record.description || '',
        is_active: record.is_active,
      });
    } else {
      setForm(emptyStructureForm);
    }
  }

  function update<K extends keyof StructureForm>(
    name: K,
    value: StructureForm[K],
  ) {
    setForm((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSave(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: StructureFormErrors = {};
    if (!form.category) errors.category = 'Obligatoire.';
    if (!form.academic_year) errors.academic_year = 'Obligatoire.';
    if (!form.program_level) errors.program_level = 'Obligatoire.';
    if (!form.amount || Number(form.amount) <= 0) errors.amount = 'Obligatoire.';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const payload = {
        // Catégorie, année et programme-niveau sont des UUID.
        category: String(form.category),
        academic_year: String(form.academic_year),
        program_level: String(form.program_level),
        amount: Number(form.amount),
        description: form.description || '',
        is_active: Boolean(form.is_active),
      };
      if (editor) {
        await api.patch(`/fee-structures/${editor.id}/`, payload);
        message.success('Barème modifié.');
      } else {
        await api.post('/fee-structures/', payload);
        message.success('Barème créé.');
      }
      closeEditor();
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Enregistrement impossible.',
      );
    } finally {
      setSaving(false);
    }
  }

  const columns: LegacyColumnDef<FeeStructure>[] = [
    {
      accessorKey: 'category_name',
      header: 'Catégorie',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    {
      accessorKey: 'academic_year_name',
      header: 'Année académique',
      meta: { hideOnMobile: true },
    },
    {
      id: 'program_level',
      header: 'Filière / niveau',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.program_name || row.original.level_name
          ? `${row.original.program_name || '—'} — ${row.original.level_name || '—'}`
          : '—',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'amount',
      header: 'Montant',
      cell: ({ getValue }) => (
        <span className="font-medium tabular-nums text-ink-900">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'is_active',
      header: 'Actif',
      cell: ({ getValue }) =>
        getValue<boolean>() ? (
          <Badge tone="success">Actif</Badge>
        ) : (
          <Badge tone="neutral">Inactif</Badge>
        ),
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="inline-flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => openEditor(row.original)}>
            <Search size={15} aria-hidden="true" />
            Modifier
          </Button>
        </span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
  ];

  return (
    <div>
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
        emptyTitle="Aucun barème enregistré."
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
                placeholder="Rechercher : catégorie, année…"
                aria-label="Rechercher un barème"
                className="pl-9"
              />
            </div>
            <Button onClick={() => openEditor(null)} className="sm:ml-auto">
              <Plus size={15} aria-hidden="true" />
              Nouveau barème
            </Button>
          </>
        }
      />

      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          if (!open) closeEditor();
        }}
        title={editor ? 'Modifier le barème' : 'Nouveau barème'}
        className="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={closeEditor}>
              Annuler
            </Button>
            <Button onClick={handleSave} loading={saving}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form onSubmit={handleSave} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Catégorie" htmlFor="st-category" required error={formErrors.category}>
              <Select
                id="st-category"
                value={form.category}
                onChange={(event) => update('category', event.target.value)}
                invalid={Boolean(formErrors.category)}
              >
                <option value="">Catégorie…</option>
                {categoryOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Année académique" htmlFor="st-year" required error={formErrors.academic_year}>
              <Select
                id="st-year"
                value={form.academic_year}
                onChange={(event) => update('academic_year', event.target.value)}
                invalid={Boolean(formErrors.academic_year)}
              >
                <option value="">Année…</option>
                {yearOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Filière / niveau"
              htmlFor="st-program-level"
              required
              error={formErrors.program_level}
            >
              <Select
                id="st-program-level"
                value={form.program_level}
                onChange={(event) => update('program_level', event.target.value)}
                invalid={Boolean(formErrors.program_level)}
              >
                <option value="">Combinaison…</option>
                {programLevelOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Montant (FCFA)" htmlFor="st-amount" required error={formErrors.amount}>
              <Input
                id="st-amount"
                type="number"
                min="1"
                step="1000"
                value={form.amount}
                onChange={(event) => update('amount', event.target.value)}
                invalid={Boolean(formErrors.amount)}
              />
            </Field>
          </div>

          <Field label="Description" htmlFor="st-description">
            <Textarea
              id="st-description"
              rows={2}
              value={form.description}
              onChange={(event) => update('description', event.target.value)}
            />
          </Field>

          <Toggle
            id="st-active"
            checked={form.is_active}
            onChange={(value) => update('is_active', value)}
            label="Barème actif"
          />
        </form>
      </Dialog>
    </div>
  );
}

type DecisionMode = 'approve' | 'reject' | 'revoke';

interface DecisionState {
  target: StudentScholarship;
  mode: DecisionMode;
}

interface DecisionLabel {
  title: string;
  ok: string;
  reasonRequired: boolean;
  hint: string;
}

/** Onglet « Bourses » : catalogue (personnel) et attributions. */
function ScholarshipsTab({
  staff,
  canDecide,
}: {
  staff: boolean;
  canDecide: boolean;
}) {
  const { user } = useAuth();
  const isParentStudent = !staff;

  const [scholarships, setScholarships] = useState<Scholarship[]>([]);
  const [schLoading, setSchLoading] = useState(true);
  const [schError, setSchError] = useState<string | null>(null);

  const [rows, setRows] = useState<StudentScholarship[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('');
  const [total, setTotal] = useState(0);
  const [ownMatricules, setOwnMatricules] = useState<Set<string> | null>(null);

  const [decision, setDecision] = useState<DecisionState | null>(null);
  const [reason, setReason] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);

  const loadCatalogue = useCallback(async () => {
    setSchLoading(true);
    setSchError(null);
    try {
      const { data } = await api.get('/scholarships/', {
        params: { page_size: 100 },
      });
      setScholarships(listOf<Scholarship>(data).results);
    } catch (err) {
      setSchError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setSchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!staff) return;
    loadCatalogue();
  }, [staff, loadCatalogue]);

  // Parent/étudiant : le serveur ne filtre pas ce queryset, on restreint
  // la liste aux matricules du périmètre retourné par /students/.
  useEffect(() => {
    if (!isParentStudent) return undefined;
    let alive = true;
    (async () => {
      try {
        const { data } = await api.get('/students/', {
          params: { page_size: 100 },
        });
        if (alive) {
          setOwnMatricules(
            new Set(listOf<Student>(data).results.map((s) => s.matricule)),
          );
        }
      } catch {
        if (alive) setOwnMatricules(new Set());
      }
    })();
    return () => {
      alive = false;
    };
  }, [isParentStudent]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = isParentStudent
        ? { page_size: 100 }
        : { page, page_size: pageSize };
      if (search) params.search = search;
      if (status) params.status = status;
      const { data } = await api.get('/student-scholarships/', { params });
      const list = listOf<StudentScholarship>(data);
      let results = list.results;
      let count = list.count;
      if (isParentStudent && ownMatricules) {
        results = results.filter((r) => ownMatricules.has(r.student_matricule));
        count = results.length;
      }
      setRows(results);
      setTotal(count);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, status, isParentStudent, ownMatricules]);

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

  function openDecision(target: StudentScholarship, mode: DecisionMode) {
    setDecision({ target, mode });
    setReason('');
    setDecisionError(null);
  }

  async function handleDecision(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!decision) return;
    const requiresReason =
      decision.mode === 'reject' || decision.mode === 'revoke';
    if (requiresReason && !reason.trim()) {
      setDecisionError('Motif obligatoire.');
      return;
    }
    setDeciding(true);
    try {
      await api.post(
        `/student-scholarships/${decision.target.id}/${decision.mode}/`,
        { reason: reason.trim() || '' },
      );
      message.success(
        decision.mode === 'approve'
          ? 'Bourse approuvée.'
          : decision.mode === 'reject'
            ? 'Bourse refusée.'
            : 'Bourse retirée.',
      );
      setDecision(null);
      load();
    } catch (err) {
      setDecisionError(
        (err as ApiError).apiDetail || 'Décision impossible.',
      );
    } finally {
      setDeciding(false);
    }
  }

  const catalogueColumns: LegacyColumnDef<Scholarship>[] = [
    {
      accessorKey: 'code',
      header: 'Code',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    { accessorKey: 'name', header: 'Nom' },
    {
      accessorKey: 'percentage',
      header: 'Pourcentage',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue<number>()} %</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'assignment_count',
      header: 'Attributions',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue<number>()}</span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
    {
      accessorKey: 'is_active',
      header: 'Actif',
      cell: ({ getValue }) =>
        getValue<boolean>() ? (
          <Badge tone="success">Actif</Badge>
        ) : (
          <Badge tone="neutral">Inactif</Badge>
        ),
    },
  ];

  const attributionColumns: LegacyColumnDef<StudentScholarship>[] = [
    {
      id: 'student',
      header: 'Étudiant',
      enableSorting: false,
      cell: ({ row }) => (
        <span>
          {row.original.student_name}
          <span className="ml-2 text-xs text-ink-400">
            {row.original.student_matricule}
          </span>
        </span>
      ),
    },
    {
      id: 'scholarship',
      header: 'Bourse',
      enableSorting: false,
      cell: ({ row }) => (
        <span>
          {row.original.scholarship_name}
          <span className="ml-2 text-xs text-ink-400">
            {row.original.percentage} %
          </span>
        </span>
      ),
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'status',
      header: 'Statut',
      cell: ({ getValue }) => <StatusTag value={getValue<string>()} />,
    },
    {
      accessorKey: 'approved_at',
      header: 'Approuvée le',
      cell: ({ getValue }) => {
        const approvedAt = getValue<string | null>();
        return approvedAt ? approvedAt.slice(0, 10) : '—';
      },
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'notes',
      header: 'Motif / notes',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => {
        if (!canDecide) return null;
        const record = row.original;
        return (
          <span className="flex justify-end gap-1">
            {record.status === 'PENDING' ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-[#15803d] hover:bg-tint-success dark:text-[#4ade80]"
                  onClick={() => openDecision(record, 'approve')}
                >
                  <Check size={15} aria-hidden="true" />
                  Approuver
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger hover:bg-[#fdecec] dark:hover:bg-[#3a1717]"
                  onClick={() => openDecision(record, 'reject')}
                >
                  <X size={15} aria-hidden="true" />
                  Refuser
                </Button>
              </>
            ) : null}
            {record.status === 'APPROVED' ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-danger hover:bg-[#fdecec] dark:hover:bg-[#3a1717]"
                onClick={() => openDecision(record, 'revoke')}
              >
                <Ban size={15} aria-hidden="true" />
                Retirer
              </Button>
            ) : null}
          </span>
        );
      },
      meta: { className: 'text-right', hideOnMobile: true },
    },
  ];

  const decisionLabels: Record<DecisionMode, DecisionLabel> = {
    approve: {
      title: 'Approuver la bourse',
      ok: 'Approuver',
      reasonRequired: false,
      hint: "L'approbation applique immédiatement la réduction sur les frais de scolarité.",
    },
    reject: {
      title: 'Refuser la bourse',
      ok: 'Refuser',
      reasonRequired: true,
      hint: 'Le motif du refus est obligatoire.',
    },
    revoke: {
      title: 'Retirer la bourse',
      ok: 'Retirer',
      reasonRequired: true,
      hint: 'Le motif du retrait est obligatoire et la réduction sera annulée.',
    },
  };

  return (
    <div className="space-y-6">
      {staff ? (
        <div>
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-500">
            Catalogue des bourses
          </h2>
          <DataTable
            columns={catalogueColumns}
            data={scholarships}
            loading={schLoading}
            error={schError}
            onRetry={loadCatalogue}
            total={scholarships.length}
            paginationMode="client"
            pageSize={100}
            showPageSizeChanger={false}
            emptyTitle="Aucune bourse au catalogue."
          />
        </div>
      ) : null}

      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-500">
          {staff ? 'Attributions de bourses' : 'Mes bourses'}
        </h2>

        <DataTable
          columns={attributionColumns}
          data={rows}
          loading={loading}
          error={error}
          onRetry={load}
          total={isParentStudent ? rows.length : total}
          paginationMode={isParentStudent ? 'client' : 'server'}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          emptyTitle="Aucune attribution de bourse."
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
                  placeholder="Rechercher : matricule, nom, bourse…"
                  aria-label="Rechercher une bourse"
                  className="pl-9"
                />
              </div>
              <Select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
                aria-label="Filtrer par statut"
                className="sm:w-44"
              >
                <option value="">Tous les statuts</option>
                {SCHOLARSHIP_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </>
          }
        />
      </div>

      {/* --- Décision sur une bourse --------------------------------- */}
      <Dialog
        open={Boolean(decision)}
        onOpenChange={(open) => {
          if (!open) setDecision(null);
        }}
        title={decision ? decisionLabels[decision.mode].title : ''}
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDecision(null)}>
              Retour
            </Button>
            <Button
              variant={decision?.mode === 'approve' ? 'primary' : 'danger'}
              onClick={handleDecision}
              loading={deciding}
            >
              {decision ? decisionLabels[decision.mode].ok : ''}
            </Button>
          </>
        }
      >
        <form onSubmit={handleDecision} noValidate className="space-y-3">
          <p className="text-sm text-ink-500">
            {decision?.target?.student_name} —{' '}
            {decision?.target?.scholarship_name} ({decision?.target?.percentage} %).{' '}
            {decision ? decisionLabels[decision.mode].hint : ''}
          </p>
          <Field
            label="Motif"
            htmlFor="scholarship-reason"
            required={Boolean(decision && decisionLabels[decision.mode].reasonRequired)}
            error={decisionError}
          >
            <Textarea
              id="scholarship-reason"
              rows={3}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setDecisionError(null);
              }}
              invalid={Boolean(decisionError)}
            />
          </Field>
        </form>
      </Dialog>

      <p className="text-xs text-ink-400">
        Compte {user?.email} — les décisions sur les bourses sont réservées au
        directeur et au superadministrateur.
      </p>
    </div>
  );
}

interface TabDefinition {
  key: string;
  label: string;
  Component: ComponentType<{ staff: boolean; canDecide: boolean }>;
  staffOnly?: boolean;
}

const TABS: TabDefinition[] = [
  { key: 'fees', label: 'Frais', Component: FeesTab },
  { key: 'structures', label: 'Barèmes', Component: StructuresTab, staffOnly: true },
  { key: 'scholarships', label: 'Bourses', Component: ScholarshipsTab },
];

/**
 * Page « Frais & bourses » :
 * - tous rôles : consultation de leurs frais et de leurs bourses ;
 * - personnel financier : ajout/annulation de frais, barèmes, décisions.
 */
export default function FeesPage() {
  const { user } = useAuth();
  const staff = user ? STAFF_ROLES.includes(user.role) : false;
  const canDecide = user ? DECISION_ROLES.includes(user.role) : false;

  const tabs = TABS.filter((tab) => !tab.staffOnly || staff);
  const [active, setActive] = useState('fees');
  const ActiveTab =
    tabs.find((tab) => tab.key === active)?.Component || FeesTab;

  return (
    <div>
      <PageHeader
        title={staff ? 'Frais & bourses' : 'Mes frais'}
        description={
          staff
            ? 'Lignes de frais, barèmes et bourses de l’établissement.'
            : 'Vos lignes de frais et vos bourses auprès de l’établissement.'
        }
      />

      <div
        role="tablist"
        aria-label="Frais et bourses"
        className="mb-5 flex flex-wrap gap-1.5 rounded-xl border border-ink-200 bg-surface p-1.5"
      >
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active === tab.key}
            onClick={() => setActive(tab.key)}
            className={cn(
              'rounded-lg px-3.5 py-2 text-sm font-medium transition-colors',
              active === tab.key
                ? 'bg-night-900 text-white'
                : 'text-ink-600 hover:bg-ink-100 hover:text-ink-950',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {active === 'fees' || !tabs.some((tab) => tab.key === active) ? (
          <FeesTab staff={staff} />
        ) : (
          <ActiveTab staff={staff} canDecide={canDecide} />
        )}
      </div>
    </div>
  );
}
