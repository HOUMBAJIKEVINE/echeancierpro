import { useCallback, useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { Pencil, Plus } from 'lucide-react';
import { message } from '../api/notify';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type {
  AcademicYear,
  Level,
  Program,
  ProgramLevel,
  Role,
} from '../api/types';
import PageHeader from '../components/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea, Toggle } from '../components/ui/Field';
import { cn } from '../lib/cn';

const MANAGE_ROLES: Role[] = ['SUPERADMIN', 'DIRECTEUR'];

const dt = (iso: string | null | undefined) =>
  iso ? iso.slice(0, 10) : '—';

interface SelectOption {
  value: string;
  label: string;
}

function YesNo({ value }: { value: boolean }) {
  return value ? (
    <Badge tone="success">Oui</Badge>
  ) : (
    <Badge tone="neutral">Non</Badge>
  );
}

function SectionToolbar({
  canWrite,
  label,
  onCreate,
}: {
  canWrite: boolean;
  label: string;
  onCreate: () => void;
}) {
  if (!canWrite) return null;
  return (
    <div className="flex justify-end">
      <Button onClick={onCreate}>
        <Plus size={15} aria-hidden="true" />
        {label}
      </Button>
    </div>
  );
}

interface YearForm {
  name: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  is_active: boolean;
}

type YearFormErrors = Partial<Record<keyof YearForm, string>>;

/** Années académiques : une seule « année courante » (contrôle serveur). */
function AcademicYearsTab({ write }: { write: boolean }) {
  const [rows, setRows] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AcademicYear | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<YearForm | null>(null);
  const [formErrors, setFormErrors] = useState<YearFormErrors>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/academic-years/', {
        params: { page_size: 50 },
      });
      setRows(listOf<AcademicYear>(data).results);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditTarget(null);
    setForm({
      name: '',
      start_date: '',
      end_date: '',
      is_current: false,
      is_active: true,
    });
    setFormErrors({});
    setOpen(true);
  }

  function openEdit(record: AcademicYear) {
    setEditTarget(record);
    setForm({
      name: record.name,
      start_date: record.start_date || '',
      end_date: record.end_date || '',
      is_current: record.is_current,
      is_active: record.is_active,
    });
    setFormErrors({});
    setOpen(true);
  }

  function update<K extends keyof YearForm>(name: K, value: YearForm[K]) {
    setForm((current) => (current ? { ...current, [name]: value } : current));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!form) return;
    const errors: YearFormErrors = {};
    if (!form.name.trim()) errors.name = 'Obligatoire.';
    if (!form.start_date) errors.start_date = 'Obligatoire.';
    if (!form.end_date) errors.end_date = 'Obligatoire.';
    else if (form.start_date && form.end_date <= form.start_date) {
      errors.end_date = 'La fin doit être postérieure au début.';
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      if (editTarget) {
        await api.patch(`/academic-years/${editTarget.id}/`, form);
        message.success('Année académique mise à jour.');
      } else {
        await api.post('/academic-years/', form);
        message.success('Année académique créée.');
      }
      setOpen(false);
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Enregistrement impossible.',
      );
    } finally {
      setSaving(false);
    }
  }

  const columns: LegacyColumnDef<AcademicYear>[] = [
    {
      accessorKey: 'name',
      header: 'Nom',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    {
      accessorKey: 'start_date',
      header: 'Début',
      cell: ({ getValue }) => dt(getValue<string>()),
    },
    {
      accessorKey: 'end_date',
      header: 'Fin',
      cell: ({ getValue }) => dt(getValue<string>()),
    },
    {
      accessorKey: 'is_current',
      header: 'Courante',
      cell: ({ getValue }) => <YesNo value={getValue<boolean>()} />,
    },
    {
      accessorKey: 'is_active',
      header: 'Active',
      cell: ({ getValue }) => <YesNo value={getValue<boolean>()} />,
    },
    ...(write
      ? [
          {
            id: 'actions',
            header: '',
            enableSorting: false,
            cell: ({ row }: { row: { original: AcademicYear } }) => (
              <span className="inline-flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(event) => {
                    event.stopPropagation();
                    openEdit(row.original);
                  }}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Modifier
                </Button>
              </span>
            ),
            meta: { className: 'text-right', hideOnMobile: true },
          },
        ]
      : []),
  ];

  return (
    <div>
      <div className="mb-4">
        <SectionToolbar canWrite={write} label="Nouvelle année" onCreate={openCreate} />
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        total={rows.length}
        paginationMode="client"
        pageSize={50}
        showPageSizeChanger={false}
        emptyTitle="Aucune année académique"
      />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={editTarget ? 'Modifier l’année académique' : 'Nouvelle année académique'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleSubmit} loading={saving}>
              Enregistrer
            </Button>
          </>
        }
      >
        {form ? (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <Field label="Nom" htmlFor="year-name" required error={formErrors.name}>
              <Input
                id="year-name"
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                placeholder="2026-2027"
                invalid={Boolean(formErrors.name)}
              />
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Début" htmlFor="year-start" required error={formErrors.start_date}>
                <Input
                  id="year-start"
                  type="date"
                  value={form.start_date}
                  onChange={(event) => update('start_date', event.target.value)}
                  invalid={Boolean(formErrors.start_date)}
                />
              </Field>
              <Field label="Fin" htmlFor="year-end" required error={formErrors.end_date}>
                <Input
                  id="year-end"
                  type="date"
                  value={form.end_date}
                  onChange={(event) => update('end_date', event.target.value)}
                  invalid={Boolean(formErrors.end_date)}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-6">
              <Toggle
                id="year-current"
                checked={form.is_current}
                onChange={(value) => update('is_current', value)}
                label="Année courante"
              />
              <Toggle
                id="year-active"
                checked={form.is_active}
                onChange={(value) => update('is_active', value)}
                label="Active"
              />
            </div>
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}

interface ProgramForm {
  code: string;
  name: string;
  description: string;
  is_active: boolean;
}

type ProgramFormErrors = Partial<Record<keyof ProgramForm, string>>;

/** Filières (programmes) avec niveaux liés. */
function ProgramsTab({ write }: { write: boolean }) {
  const [rows, setRows] = useState<Program[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Program | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ProgramForm | null>(null);
  const [formErrors, setFormErrors] = useState<ProgramFormErrors>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/programs/', {
        params: { page_size: 50 },
      });
      setRows(listOf<Program>(data).results);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditTarget(null);
    setForm({ code: '', name: '', description: '', is_active: true });
    setFormErrors({});
    setOpen(true);
  }

  function openEdit(record: Program) {
    setEditTarget(record);
    setForm({
      code: record.code,
      name: record.name,
      description: record.description || '',
      is_active: record.is_active,
    });
    setFormErrors({});
    setOpen(true);
  }

  function update<K extends keyof ProgramForm>(name: K, value: ProgramForm[K]) {
    setForm((current) => (current ? { ...current, [name]: value } : current));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!form) return;
    const errors: ProgramFormErrors = {};
    if (!form.code.trim()) errors.code = 'Obligatoire.';
    if (!form.name.trim()) errors.name = 'Obligatoire.';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      if (editTarget) {
        await api.patch(`/programs/${editTarget.id}/`, form);
        message.success('Filière mise à jour.');
      } else {
        await api.post('/programs/', form);
        message.success('Filière créée.');
      }
      setOpen(false);
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Enregistrement impossible.',
      );
    } finally {
      setSaving(false);
    }
  }

  const columns: LegacyColumnDef<Program>[] = [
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
      id: 'levels',
      header: 'Niveaux liés',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.levels?.length ? (
          <span className="flex flex-wrap gap-1">
            {row.original.levels.map((level) => (
              <Badge key={level.id} tone="neutral">
                {level.name}
              </Badge>
            ))}
          </span>
        ) : (
          <span className="text-ink-400">Aucun</span>
        ),
    },
    {
      accessorKey: 'is_active',
      header: 'Active',
      cell: ({ getValue }) => <YesNo value={getValue<boolean>()} />,
    },
    ...(write
      ? [
          {
            id: 'actions',
            header: '',
            enableSorting: false,
            cell: ({ row }: { row: { original: Program } }) => (
              <span className="inline-flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openEdit(row.original)}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Modifier
                </Button>
              </span>
            ),
            meta: { className: 'text-right', hideOnMobile: true },
          },
        ]
      : []),
  ];

  return (
    <div>
      <div className="mb-4">
        <SectionToolbar canWrite={write} label="Nouvelle filière" onCreate={openCreate} />
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        total={rows.length}
        paginationMode="client"
        pageSize={50}
        showPageSizeChanger={false}
        emptyTitle="Aucune filière"
      />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={editTarget ? 'Modifier la filière' : 'Nouvelle filière'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleSubmit} loading={saving}>
              Enregistrer
            </Button>
          </>
        }
      >
        {form ? (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Code" htmlFor="program-code" required error={formErrors.code}>
                <Input
                  id="program-code"
                  value={form.code}
                  onChange={(event) => update('code', event.target.value)}
                  placeholder="INF"
                  invalid={Boolean(formErrors.code)}
                />
              </Field>
              <Field label="Nom" htmlFor="program-name" required error={formErrors.name}>
                <Input
                  id="program-name"
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  placeholder="Informatique"
                  invalid={Boolean(formErrors.name)}
                />
              </Field>
            </div>
            <Field label="Description" htmlFor="program-description">
              <Textarea
                id="program-description"
                rows={2}
                value={form.description}
                onChange={(event) => update('description', event.target.value)}
              />
            </Field>
            <Toggle
              id="program-active"
              checked={form.is_active}
              onChange={(value) => update('is_active', value)}
              label="Filière active"
            />
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}

interface LevelForm {
  code: string;
  name: string;
  rank: number | string;
  description: string;
  is_active: boolean;
}

type LevelFormErrors = Partial<Record<keyof LevelForm, string>>;

/** Niveaux d'études. */
function LevelsTab({ write }: { write: boolean }) {
  const [rows, setRows] = useState<Level[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Level | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<LevelForm | null>(null);
  const [formErrors, setFormErrors] = useState<LevelFormErrors>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/levels/', { params: { page_size: 50 } });
      setRows(listOf<Level>(data).results);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditTarget(null);
    setForm({
      code: '',
      name: '',
      rank: 1,
      description: '',
      is_active: true,
    });
    setFormErrors({});
    setOpen(true);
  }

  function openEdit(record: Level) {
    setEditTarget(record);
    setForm({
      code: record.code,
      name: record.name,
      rank: record.rank,
      description: record.description || '',
      is_active: record.is_active,
    });
    setFormErrors({});
    setOpen(true);
  }

  function update<K extends keyof LevelForm>(name: K, value: LevelForm[K]) {
    setForm((current) => (current ? { ...current, [name]: value } : current));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!form) return;
    const errors: LevelFormErrors = {};
    if (!form.code.trim()) errors.code = 'Obligatoire.';
    if (!form.name.trim()) errors.name = 'Obligatoire.';
    if (!form.rank) errors.rank = 'Obligatoire.';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const payload = { ...form, rank: Number(form.rank) };
      if (editTarget) {
        await api.patch(`/levels/${editTarget.id}/`, payload);
        message.success('Niveau mis à jour.');
      } else {
        await api.post('/levels/', payload);
        message.success('Niveau créé.');
      }
      setOpen(false);
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Enregistrement impossible.',
      );
    } finally {
      setSaving(false);
    }
  }

  const columns: LegacyColumnDef<Level>[] = [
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
      accessorKey: 'rank',
      header: 'Rang',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue<number>()}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'is_active',
      header: 'Actif',
      cell: ({ getValue }) => <YesNo value={getValue<boolean>()} />,
    },
    ...(write
      ? [
          {
            id: 'actions',
            header: '',
            enableSorting: false,
            cell: ({ row }: { row: { original: Level } }) => (
              <span className="inline-flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openEdit(row.original)}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Modifier
                </Button>
              </span>
            ),
            meta: { className: 'text-right', hideOnMobile: true },
          },
        ]
      : []),
  ];

  return (
    <div>
      <div className="mb-4">
        <SectionToolbar canWrite={write} label="Nouveau niveau" onCreate={openCreate} />
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        total={rows.length}
        paginationMode="client"
        pageSize={50}
        showPageSizeChanger={false}
        emptyTitle="Aucun niveau"
      />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={editTarget ? 'Modifier le niveau' : 'Nouveau niveau'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleSubmit} loading={saving}>
              Enregistrer
            </Button>
          </>
        }
      >
        {form ? (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Code" htmlFor="level-code" required error={formErrors.code}>
                <Input
                  id="level-code"
                  value={form.code}
                  onChange={(event) => update('code', event.target.value)}
                  placeholder="L1"
                  invalid={Boolean(formErrors.code)}
                />
              </Field>
              <Field label="Nom" htmlFor="level-name" required error={formErrors.name}>
                <Input
                  id="level-name"
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  placeholder="Licence 1"
                  invalid={Boolean(formErrors.name)}
                />
              </Field>
              <Field label="Rang" htmlFor="level-rank" required error={formErrors.rank}>
                <Input
                  id="level-rank"
                  type="number"
                  min="1"
                  value={form.rank}
                  onChange={(event) => update('rank', event.target.value)}
                  invalid={Boolean(formErrors.rank)}
                />
              </Field>
            </div>
            <Field label="Description" htmlFor="level-description">
              <Textarea
                id="level-description"
                rows={2}
                value={form.description}
                onChange={(event) => update('description', event.target.value)}
              />
            </Field>
            <Toggle
              id="level-active"
              checked={form.is_active}
              onChange={(value) => update('is_active', value)}
              label="Niveau actif"
            />
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}

interface AssociationForm {
  program: string;
  level: string;
  is_active: boolean;
}

type AssociationFormErrors = Partial<
  Record<keyof AssociationForm, string>
>;

/** Associations filière × niveau. */
function ProgramLevelsTab({ write }: { write: boolean }) {
  const [rows, setRows] = useState<ProgramLevel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<AssociationForm>({
    program: '',
    level: '',
    is_active: true,
  });
  const [formErrors, setFormErrors] = useState<AssociationFormErrors>({});
  const [programOptions, setProgramOptions] = useState<SelectOption[]>([]);
  const [levelOptions, setLevelOptions] = useState<SelectOption[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/program-levels/', {
        params: { page_size: 100 },
      });
      setRows(listOf<ProgramLevel>(data).results);
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function openCreate() {
    setForm({ program: '', level: '', is_active: true });
    setFormErrors({});
    setOpen(true);
    try {
      const [programs, levels] = await Promise.all([
        api.get('/programs/', { params: { page_size: 50 } }),
        api.get('/levels/', { params: { page_size: 50 } }),
      ]);
      setProgramOptions(
        listOf<Program>(programs.data).results.map((p) => ({
          value: p.id,
          label: `${p.code} — ${p.name}`,
        })),
      );
      setLevelOptions(
        listOf<Level>(levels.data).results.map((l) => ({
          value: l.id,
          label: `${l.code} — ${l.name}`,
        })),
      );
    } catch {
      setProgramOptions([]);
      setLevelOptions([]);
    }
  }

  function update<K extends keyof AssociationForm>(
    name: K,
    value: AssociationForm[K],
  ) {
    setForm((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: AssociationFormErrors = {};
    if (!form.program) errors.program = 'Obligatoire.';
    if (!form.level) errors.level = 'Obligatoire.';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      await api.post('/program-levels/', {
        // Filière et niveau sont des UUID.
        program: String(form.program),
        level: String(form.level),
        is_active: form.is_active,
      });
      message.success('Association créée.');
      setOpen(false);
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Enregistrement impossible.',
      );
    } finally {
      setSaving(false);
    }
  }

  const columns: LegacyColumnDef<ProgramLevel>[] = [
    { accessorKey: 'program_name', header: 'Filière' },
    { accessorKey: 'level_name', header: 'Niveau' },
    {
      accessorKey: 'is_active',
      header: 'Active',
      cell: ({ getValue }) => <YesNo value={getValue<boolean>()} />,
    },
  ];

  return (
    <div>
      <div className="mb-4">
        <SectionToolbar
          canWrite={write}
          label="Nouvelle association"
          onCreate={openCreate}
        />
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        total={rows.length}
        paginationMode="client"
        pageSize={50}
        showPageSizeChanger={false}
        emptyTitle="Aucune association"
        emptyDescription="Reliez une filière à un niveau pour la rendre disponible."
      />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Nouvelle association filière × niveau"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleSubmit} loading={saving}>
              Créer
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Field label="Filière" htmlFor="pl-program" required error={formErrors.program}>
            <Select
              id="pl-program"
              value={form.program}
              onChange={(event) => update('program', event.target.value)}
              invalid={Boolean(formErrors.program)}
            >
              <option value="">Sélectionnez…</option>
              {programOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Niveau" htmlFor="pl-level" required error={formErrors.level}>
            <Select
              id="pl-level"
              value={form.level}
              onChange={(event) => update('level', event.target.value)}
              invalid={Boolean(formErrors.level)}
            >
              <option value="">Sélectionnez…</option>
              {levelOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Toggle
            id="pl-active"
            checked={form.is_active}
            onChange={(value) => update('is_active', value)}
            label="Association active"
          />
        </form>
      </Dialog>
    </div>
  );
}

const TABS: {
  key: string;
  label: string;
  Component: ComponentType<{ write: boolean }>;
}[] = [
  { key: 'years', label: 'Années académiques', Component: AcademicYearsTab },
  { key: 'programs', label: 'Filières', Component: ProgramsTab },
  { key: 'levels', label: 'Niveaux', Component: LevelsTab },
  { key: 'program-levels', label: 'Associations', Component: ProgramLevelsTab },
];

/**
 * Référentiel académique.
 * Écriture : SUPERADMIN et DIRECTEUR — SCOLARITÉ en lecture seule.
 */
export default function AcademicPage() {
  const { user } = useAuth();
  const write = user ? MANAGE_ROLES.includes(user.role) : false;
  const [active, setActive] = useState('years');
  const ActiveTab =
    TABS.find((tab) => tab.key === active)?.Component || AcademicYearsTab;

  return (
    <div>
      <PageHeader
        title="Référentiel académique"
        description="Années académiques, filières, niveaux et associations. Écriture réservée au directeur et au superadministrateur."
      />

      <div
        role="tablist"
        aria-label="Référentiel académique"
        className="mb-5 flex flex-wrap gap-1.5 rounded-xl border border-ink-200 bg-surface p-1.5"
      >
        {TABS.map((tab) => (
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
        <ActiveTab write={write} />
      </div>
    </div>
  );
}
