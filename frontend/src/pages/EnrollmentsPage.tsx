import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { message } from '../api/notify';
import { Check, Plus, Search, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type {
  AcademicYear,
  Enrollment,
  ProgramLevel,
  Role,
  Student,
} from '../api/types';
import PageHeader from '../components/PageHeader';
import StatusTag from '../components/StatusTag';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../components/ui/Field';

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (n: number) => `${nf.format(n || 0)} FCFA`;

const WRITE_ROLES: Role[] = ['SUPERADMIN', 'SCOLARITE'];
const VALIDATE_ROLES: Role[] = ['SUPERADMIN', 'SCOLARITE', 'DIRECTEUR'];

interface SelectOption {
  value: string;
  label: string;
}

interface YearOption extends SelectOption {
  start: string;
  end: string;
}

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'En attente' },
  { value: 'VALIDATED', label: 'Validée' },
  { value: 'SUSPENDED', label: 'Suspendue' },
  { value: 'CANCELLED', label: 'Annulée' },
];

const TYPE_OPTIONS = [
  { value: 'NEW', label: 'Nouvelle inscription' },
  { value: 'RENEWAL', label: 'Réinscription' },
];

/** Date locale du jour au format AAAA-MM-JJ. */
function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

interface EnrollmentForm {
  student: string;
  academic_year: string;
  program_level: string;
  enrollment_type: string;
  enrollment_date: string;
  notes: string;
}

type EnrollmentFormErrors = Partial<Record<keyof EnrollmentForm, string>>;

function emptyEnrollment(): EnrollmentForm {
  return {
    student: '',
    academic_year: '',
    program_level: '',
    enrollment_type: 'NEW',
    enrollment_date: todayISO(),
    notes: '',
  };
}

/**
 * Inscriptions : liste filtrée côté serveur selon le rôle,
 * création (scolarité), validation et annulation motivée.
 */
export default function EnrollmentsPage() {
  const { user } = useAuth();
  const canWrite = user ? WRITE_ROLES.includes(user.role) : false;
  const canValidate = user ? VALIDATE_ROLES.includes(user.role) : false;

  const [rows, setRows] = useState<Enrollment[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState<string | undefined>(undefined);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<EnrollmentForm>(
    emptyEnrollment,
  );
  const [createErrors, setCreateErrors] = useState<EnrollmentFormErrors>({});
  const [creating, setCreating] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');

  const [cancelTarget, setCancelTarget] = useState<Enrollment | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const [studentOptions, setStudentOptions] = useState<SelectOption[]>([]);
  const [yearOptions, setYearOptions] = useState<YearOption[]>([]);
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
      if (status) params.status = status;
      const { data } = await api.get('/enrollments/', { params });
      const list = listOf<Enrollment>(data);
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

  // --- Listes déroulantes du formulaire de création ------------------
  async function loadYears() {
    try {
      const { data } = await api.get('/academic-years/', {
        params: { is_active: 'true', page_size: 50 },
      });
      setYearOptions(
        listOf<AcademicYear>(data).results.map((y) => ({
          value: y.id,
          label: `${y.name} (${y.start_date} → ${y.end_date})`,
          start: y.start_date,
          end: y.end_date,
        })),
      );
    } catch {
      setYearOptions([]);
    }
  }

  async function loadProgramLevels() {
    try {
      const { data } = await api.get('/program-levels/', {
        params: { is_active: 'true', page_size: 100 },
      });
      setProgramLevelOptions(
        listOf<ProgramLevel>(data).results.map((pl) => ({
          value: pl.id,
          label: `${pl.program_name} — ${pl.level_name}`,
        })),
      );
    } catch {
      setProgramLevelOptions([]);
    }
  }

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

  function openCreate() {
    setCreateOpen(true);
    setCreateForm(emptyEnrollment());
    setCreateErrors({});
    setStudentSearch('');
    searchStudents('');
    loadYears();
    loadProgramLevels();
  }

  function updateCreate(
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) {
    const { name, value } = event.target;
    setCreateForm((current) => ({ ...current, [name]: value }));
    setCreateErrors((current) => ({ ...current, [name]: undefined }));
  }

  function handleStudentSearch(event: ChangeEvent<HTMLInputElement>) {
    const term = event.target.value;
    setStudentSearch(term);
    searchStudents(term);
  }

  async function handleCreate(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: EnrollmentFormErrors = {};
    if (!createForm.student) errors.student = 'Obligatoire.';
    if (!createForm.academic_year) errors.academic_year = 'Obligatoire.';
    if (!createForm.program_level) errors.program_level = 'Obligatoire.';
    if (!createForm.enrollment_type) errors.enrollment_type = 'Obligatoire.';
    if (!createForm.enrollment_date) {
      errors.enrollment_date = 'Obligatoire.';
    } else if (
      selectedYearData &&
      (createForm.enrollment_date < selectedYearData.start ||
        createForm.enrollment_date > selectedYearData.end)
    ) {
      errors.enrollment_date =
        "La date doit être comprise dans l'année académique.";
    }
    if (createForm.notes.length > 500) {
      errors.notes = '500 caractères maximum.';
    }
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setCreating(true);
    try {
      await api.post('/enrollments/', {
        // Identifiants UUID : ne jamais les convertir en nombre
        // (Number(uuid) vaut NaN et le serveur reçoit null).
        student: String(createForm.student),
        academic_year: String(createForm.academic_year),
        program_level: String(createForm.program_level),
        enrollment_type: createForm.enrollment_type,
        enrollment_date: createForm.enrollment_date,
        notes: createForm.notes,
      });
      message.success('Inscription créée (en attente de validation).');
      setCreateOpen(false);
      setCreateForm(emptyEnrollment());
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Création impossible.');
    } finally {
      setCreating(false);
    }
  }

  async function handleValidate(record: Enrollment) {
    try {
      await api.post(`/enrollments/${record.id}/validate/`);
      message.success('Inscription validée — frais générés.');
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Validation impossible.');
    }
  }

  function openCancel(record: Enrollment) {
    setCancelTarget(record);
    setCancelReason('');
    setCancelError('');
  }

  async function handleCancel() {
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      setCancelError('Motif obligatoire.');
      return;
    }
    setCancelling(true);
    try {
      await api.post(`/enrollments/${cancelTarget.id}/cancel/`, {
        reason: cancelReason,
      });
      message.success('Inscription annulée.');
      setCancelTarget(null);
      setCancelReason('');
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Annulation impossible.');
    } finally {
      setCancelling(false);
    }
  }

  const columns: LegacyColumnDef<Enrollment>[] = [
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
      accessorKey: 'academic_year_name',
      header: 'Année',
      meta: { hideOnMobile: true },
    },
    {
      id: 'program',
      header: 'Filière / niveau',
      enableSorting: false,
      cell: ({ row }) =>
        `${row.original.program_name} — ${row.original.level_name}`,
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'type_display',
      header: 'Type',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'status',
      header: 'Statut',
      cell: ({ getValue }) => <StatusTag value={getValue<string>()} />,
    },
    {
      accessorKey: 'fee_count',
      header: 'Frais',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue<number>() ?? 0}</span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
    {
      id: 'finance',
      header: 'Suivi financier',
      enableSorting: false,
      cell: ({ row }) => {
        const fs = row.original.financial_summary;
        if (!fs) return <span className="text-ink-400">—</span>;
        return (
          <span className="text-xs">
            <span className="text-ink-700">
              {fcfa(fs.total_paid)} / {fcfa(fs.total_due)}
            </span>
            <span className="ml-2 font-medium text-brand-600">
              {fs.payment_percent} %
            </span>
          </span>
        );
      },
      meta: { hideOnMobile: true },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => {
        if (!canValidate) return null;
        if (row.original.status !== 'PENDING') return null;
        return (
          <span className="inline-flex flex-wrap items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="text-success-text hover:text-success-text"
              onClick={() => handleValidate(row.original)}
            >
              <Check size={15} aria-hidden="true" />
              Valider
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-danger-text hover:text-danger-text"
              onClick={() => openCancel(row.original)}
            >
              <X size={15} aria-hidden="true" />
              Annuler
            </Button>
          </span>
        );
      },
      meta: { className: 'text-right' },
    },
  ];

  const selectedYearData = yearOptions.find(
    (y) => String(y.value) === String(createForm.academic_year),
  );

  return (
    <div>
      <PageHeader
        title="Inscriptions"
        description="Nouvelles inscriptions et réinscriptions. La validation génère automatiquement les frais scolaires."
        actions={
          canWrite ? (
            <Button onClick={openCreate}>
              <Plus size={15} aria-hidden="true" />
              Nouvelle inscription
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
        emptyTitle="Aucune inscription"
        emptyDescription={
          search || status
            ? 'Aucune inscription ne correspond aux filtres sélectionnés.'
            : 'Les inscriptions créées apparaîtront ici.'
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
                placeholder="Rechercher : référence, matricule, nom…"
                aria-label="Rechercher une inscription"
                className="pl-9"
              />
            </div>
            <Select
              value={status ?? ''}
              onChange={(event) => {
                setStatus(event.target.value || undefined);
                setPage(1);
              }}
              aria-label="Filtrer par statut"
              className="sm:w-44"
            >
              <option value="">Tous les statuts</option>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </>
        }
      />

      {/* --- Nouvelle inscription -------------------------------------- */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            setCreateForm(emptyEnrollment());
            setCreateErrors({});
          }
        }}
        title="Nouvelle inscription"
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
          <Field
            label="Étudiant"
            htmlFor="enrollment-student"
            required
            error={createErrors.student}
            hint="Saisissez un nom ou un matricule pour filtrer la liste."
          >
            <div className="space-y-2">
              <Input
                value={studentSearch}
                onChange={handleStudentSearch}
                placeholder="Rechercher un étudiant…"
                aria-label="Rechercher un étudiant"
              />
              <Select
                id="enrollment-student"
                name="student"
                value={createForm.student}
                onChange={updateCreate}
                invalid={Boolean(createErrors.student)}
              >
                <option value="">Sélectionnez…</option>
                {studentOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Année académique"
              htmlFor="enrollment-year"
              required
              error={createErrors.academic_year}
            >
              <Select
                id="enrollment-year"
                name="academic_year"
                value={createForm.academic_year}
                onChange={updateCreate}
                invalid={Boolean(createErrors.academic_year)}
              >
                <option value="">Sélectionnez…</option>
                {yearOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Filière / niveau"
              htmlFor="enrollment-program"
              required
              error={createErrors.program_level}
            >
              <Select
                id="enrollment-program"
                name="program_level"
                value={createForm.program_level}
                onChange={updateCreate}
                invalid={Boolean(createErrors.program_level)}
              >
                <option value="">Sélectionnez…</option>
                {programLevelOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Type"
              htmlFor="enrollment-type"
              required
              error={createErrors.enrollment_type}
            >
              <Select
                id="enrollment-type"
                name="enrollment_type"
                value={createForm.enrollment_type}
                onChange={updateCreate}
                invalid={Boolean(createErrors.enrollment_type)}
              >
                {TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Date d'inscription"
              htmlFor="enrollment-date"
              required
              error={createErrors.enrollment_date}
            >
              <Input
                id="enrollment-date"
                name="enrollment_date"
                type="date"
                min={selectedYearData?.start}
                max={selectedYearData?.end}
                value={createForm.enrollment_date}
                onChange={updateCreate}
                invalid={Boolean(createErrors.enrollment_date)}
              />
            </Field>
          </div>

          <Field
            label="Observations"
            htmlFor="enrollment-notes"
            error={createErrors.notes}
          >
            <Textarea
              id="enrollment-notes"
              name="notes"
              rows={3}
              maxLength={500}
              value={createForm.notes}
              onChange={updateCreate}
              invalid={Boolean(createErrors.notes)}
            />
          </Field>
        </form>
      </Dialog>

      {/* --- Annulation ------------------------------------------------ */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title="Annuler l'inscription"
        description={`Inscription ${cancelTarget?.reference || ''} — les frais non payés seront annulés avec elle.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelTarget(null)}>
              Retour
            </Button>
            <Button
              variant="danger"
              onClick={handleCancel}
              loading={cancelling}
            >
              Annuler l'inscription
            </Button>
          </>
        }
      >
        <Field
          label="Motif d'annulation"
          htmlFor="cancel-reason"
          required
          error={cancelError}
        >
          <Textarea
            id="cancel-reason"
            name="reason"
            rows={3}
            value={cancelReason}
            onChange={(event) => {
              setCancelReason(event.target.value);
              setCancelError('');
            }}
            invalid={Boolean(cancelError)}
          />
        </Field>
      </Dialog>
    </div>
  );
}
