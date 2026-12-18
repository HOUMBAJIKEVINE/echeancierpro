import { useCallback, useEffect, useState } from 'react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import {
  CalendarClock,
  Check,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { message } from '../api/notify';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type {
  AcademicYear,
  AuthUser,
  Enrollment,
  Installment,
  PaymentSchedule,
  SchedulePolicy,
} from '../api/types';
import PageHeader from '../components/PageHeader';
import StatusTag from '../components/StatusTag';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { ConfirmDialog, Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea, Toggle } from '../components/ui/Field';
import { cn } from '../lib/cn';

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (n: number) => `${nf.format(n || 0)} FCFA`;

const DECISION_ROLES = ['SUPERADMIN', 'DIRECTEUR'];

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'En attente' },
  { value: 'APPROVED', label: 'Approuvé' },
  { value: 'REJECTED', label: 'Refusé' },
  { value: 'CANCELLED', label: 'Annulé' },
  { value: 'COMPLETED', label: 'Terminé' },
];

const dt = (iso: string | null | undefined) =>
  iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—';

/** Tranche en cours de saisie (montants encore sous forme de texte). */
interface InstallmentDraft {
  due_date: string;
  amount: string;
}

const emptyInstallment = (): InstallmentDraft => ({
  due_date: '',
  amount: '',
});

/** Option d'un sélecteur alimenté par l'API. */
interface SelectOption {
  value: string;
  label: string;
}

/** Actions possibles sur un échéancier. */
type ScheduleAction = 'approve' | 'reject' | 'cancel';

interface ScheduleDetailProps {
  schedule: PaymentSchedule;
  user: AuthUser | null;
  onClose: () => void;
  onDecision: (
    action: ScheduleAction,
    payload?: Record<string, unknown> | null,
  ) => void;
  onCancelRequest: () => void;
}

/** Détail d'un échéancier : tranches, montants payés, décision. */
function ScheduleDetail({
  schedule,
  onClose,
  onDecision,
  onCancelRequest,
  user,
}: ScheduleDetailProps) {
  if (!schedule) return null;

  const columns: LegacyColumnDef<Installment>[] = [
    {
      accessorKey: 'installment_number',
      header: '#',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue<number>()}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'due_date',
      header: 'Échéance',
      cell: ({ getValue }) => dt(getValue<string>()),
    },
    {
      accessorKey: 'amount',
      header: 'Montant',
      cell: ({ getValue }) => (
        <span className="font-medium tabular-nums">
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
        <span className="tabular-nums text-ink-700">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
    {
      id: 'status',
      header: 'Statut',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="flex flex-wrap gap-1">
          <StatusTag value={row.original.status} />
          {row.original.is_overdue ? (
            <Badge tone="danger">En retard</Badge>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Échéancier ${schedule.reference}`}
      className="max-w-3xl"
      footer={
        <>
          {user?.role === 'PARENT' && schedule.status === 'PENDING' ? (
            <Button variant="danger" onClick={onCancelRequest}>
              <X size={15} aria-hidden="true" />
              Retirer ma proposition
            </Button>
          ) : null}
          {schedule.can_review ? (
            <Button variant="danger" onClick={() => onDecision('reject', null)}>
              <X size={15} aria-hidden="true" />
              Refuser
            </Button>
          ) : null}
          {schedule.can_review ? (
            <Button onClick={() => onDecision('approve', {})}>
              <Check size={15} aria-hidden="true" />
              Approuver
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <p>
            <span className="text-ink-500">Étudiant :</span>{' '}
            {schedule.student_name}
          </p>
          <p>
            <span className="text-ink-500">Matricule :</span>{' '}
            {schedule.student_matricule}
          </p>
          <p>
            <span className="text-ink-500">Inscription :</span>{' '}
            {schedule.enrollment_reference}
          </p>
          <p>
            <span className="text-ink-500">Année :</span>{' '}
            {schedule.academic_year}
          </p>
          <p>
            <span className="text-ink-500">Total :</span>{' '}
            <strong>{fcfa(schedule.total_amount)}</strong>
          </p>
          <p>
            <span className="text-ink-500">Solde restant :</span>{' '}
            {fcfa(schedule.balance_remaining)}
          </p>
          <p>
            <span className="text-ink-500">1re tranche :</span>{' '}
            {fcfa(schedule.first_installment_amount)}
          </p>
          <p>
            <span className="text-ink-500">Date limite :</span>{' '}
            {dt(schedule.deadline)}
          </p>
          <p>
            <span className="text-ink-500">Statut :</span>{' '}
            <StatusTag value={schedule.status} />
          </p>
          <p>
            <span className="text-ink-500">Proposé par :</span>{' '}
            {schedule.requested_by_email || '—'}
          </p>
          <p>
            <span className="text-ink-500">Revu par :</span>{' '}
            {schedule.reviewed_by_email || '—'}
          </p>
          <p>
            <span className="text-ink-500">Revu le :</span>{' '}
            {dt(schedule.reviewed_at)}
          </p>
        </div>

        {schedule.status === 'REJECTED' && schedule.rejection_reason ? (
          <div className="rounded-lg border border-[#f5c98a] bg-tint-orange px-3 py-2.5 text-sm text-tint-orange-fg">
            <p className="font-semibold">Motif du refus</p>
            <p>{schedule.rejection_reason}</p>
          </div>
        ) : null}

        {schedule.notes ? (
          <div className="rounded-lg border border-ink-200 bg-ink-50 p-3 text-sm">
            <span className="text-ink-500">Notes : </span>
            {schedule.notes}
          </div>
        ) : null}

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
            Tranches ({schedule.installments?.length || 0})
          </h3>
          <DataTable
            columns={columns}
            data={schedule.installments || []}
            total={(schedule.installments || []).length}
            paginationMode="client"
            pageSize={8}
            showPageSizeChanger={false}
            emptyTitle="Aucune tranche"
          />
        </div>
      </div>
    </Dialog>
  );
}

/** Champs du formulaire de proposition d'échéancier. */
interface ProposeFormState {
  enrollment: string;
  notes: string;
}

type ProposeFormErrors = Partial<Record<keyof ProposeFormState, string>>;

interface ProposeFormProps {
  open: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}

/** Éditeur de proposition : 2 à 6 tranches, somme = solde exact. */
function ProposeForm({ open, onClose, onSubmitted }: ProposeFormProps) {
  const [enrollmentOptions, setEnrollmentOptions] = useState<SelectOption[]>([]);
  const [form, setForm] = useState<ProposeFormState>({
    enrollment: '',
    notes: '',
  });
  const [installments, setInstallments] = useState<InstallmentDraft[]>([
    emptyInstallment(),
    emptyInstallment(),
  ]);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<ProposeFormErrors>({});

  const sum = installments.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
  const ecart = remaining == null ? null : sum - remaining;

  useEffect(() => {
    if (!open) return;
    setForm({ enrollment: '', notes: '' });
    setInstallments([emptyInstallment(), emptyInstallment()]);
    setRemaining(null);
    setDeadline(null);
    setFormErrors({});
    (async () => {
      try {
        const { data } = await api.get('/enrollments/', {
          params: { status: 'VALIDATED', page_size: 50 },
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
    })();
  }, [open]);

  // Solde restant + date limite dès qu'une inscription est choisie.
  useEffect(() => {
    if (!form.enrollment) {
      setRemaining(null);
      setDeadline(null);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const { data } = await api.get(`/enrollments/${form.enrollment}/fees/`);
        if (!alive) return;
        setRemaining(data.summary?.remaining ?? null);

        // Date limite : politique active de l'année de l'inscription.
        const { data: enrollData } = await api.get(
          `/enrollments/${form.enrollment}/`,
        );
        if (!alive) return;
        const { data: policies } = await api.get('/schedule-policies/', {
          params: {
            academic_year: enrollData.academic_year,
            is_active: 'true',
            page_size: 5,
          },
        });
        if (!alive) return;
        const policy = listOf<SchedulePolicy>(policies).results[0];
        setDeadline(policy ? policy.balance_deadline : null);
      } catch {
        if (alive) {
          setRemaining(null);
          message.error(
            'Impossible de calculer le solde de cette inscription.',
          );
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [form.enrollment]);

  function updateRow(index: number, patch: Partial<InstallmentDraft>) {
    setInstallments((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function addRow() {
    if (installments.length >= 6) return;
    setInstallments((prev) => [...prev, emptyInstallment()]);
  }

  function removeRow(index: number) {
    if (installments.length <= 2) return;
    setInstallments((prev) => prev.filter((_, i) => i !== index));
  }

  function spreadEvenly() {
    if (!remaining || remaining <= 0) return;
    const count = installments.length;
    const base = Math.floor(remaining / count);
    const next = installments.map(() => String(base));
    // Ajustement de la dernière tranche pour un écart nul.
    next[next.length - 1] = String(remaining - base * (count - 1));
    setInstallments((prev) =>
      prev.map((item, i) => ({ ...item, amount: next[i] })),
    );
  }

  async function handleSubmit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: ProposeFormErrors = {};
    if (!form.enrollment) errors.enrollment = 'Obligatoire.';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    if (ecart === null) {
      message.error(
        'Sélectionnez une inscription pour connaître le solde à répartir.',
      );
      return;
    }
    if (ecart !== 0) {
      message.error(
        `La somme des tranches doit être exactement égale au solde (écart : ${fcfa(ecart)}).`,
      );
      return;
    }
    const dates = installments.map((item) => item.due_date);
    if (dates.some((date) => !date)) {
      message.error('Chaque tranche doit avoir une date d’échéance.');
      return;
    }
    for (let i = 1; i < dates.length; i += 1) {
      if (dates[i] <= dates[i - 1]) {
        message.error("Les dates d'échéance doivent être strictement croissantes.");
        return;
      }
    }

    setSubmitting(true);
    try {
      await api.post('/schedules/', {
        // L'inscription est identifiée par un UUID : ne jamais la
        // convertir en nombre (Number(uuid) donnerait NaN).
        enrollment: form.enrollment,
        notes: form.notes || '',
        installments: installments.map((item, index) => ({
          installment_number: index + 1,
          due_date: item.due_date,
          amount: Number(item.amount),
        })),
      });
      message.success("Proposition d'échéancier déposée.");
      onSubmitted();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Dépôt impossible.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
      title="Proposer un échéancier"
      className="max-w-3xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button
            onClick={handleSubmit}
            loading={submitting}
            disabled={ecart !== 0 || loading || !form.enrollment}
          >
            Déposer la proposition
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Field
          label="Inscription validée (vos enfants)"
          htmlFor="schedule-enrollment"
          required
          error={formErrors.enrollment}
        >
          <Select
            id="schedule-enrollment"
            value={form.enrollment}
            onChange={(event) => {
              setForm((current) => ({ ...current, enrollment: event.target.value }));
              setFormErrors({});
            }}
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

        {form.enrollment ? (
          <div className="rounded-lg border border-ink-200 bg-ink-50 px-4 py-3 text-sm">
            {loading ? (
              <span className="text-ink-500">Calcul du solde…</span>
            ) : (
              <span>
                <span className="text-ink-500">Solde restant à répartir : </span>
                <strong className="text-ink-950">
                  {fcfa(remaining ?? 0)}
                </strong>
                {deadline ? (
                  <span className="ml-4 text-ink-500">
                    Date limite : {dt(deadline)}
                  </span>
                ) : null}
              </span>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            Tranches ({installments.length}/6 — minimum 2)
          </h3>
          <span className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={spreadEvenly}
              disabled={!remaining || loading}
            >
              Répartir également
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={addRow}
              disabled={installments.length >= 6}
            >
              <Plus size={14} aria-hidden="true" />
              Tranche
            </Button>
          </span>
        </div>

        <div className="space-y-2">
          {installments.map((item, index) => (
            <div
              key={index}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-ink-200 px-3 py-2"
            >
              <Badge tone="neutral">T{index + 1}</Badge>
              <Input
                type="date"
                aria-label={`Échéance de la tranche ${index + 1}`}
                value={item.due_date}
                max={deadline || undefined}
                onChange={(event) =>
                  updateRow(index, { due_date: event.target.value })
                }
                className="w-44"
              />
              <Input
                type="number"
                min="1"
                step="1000"
                aria-label={`Montant de la tranche ${index + 1}`}
                placeholder="Montant"
                value={item.amount}
                onChange={(event) =>
                  updateRow(index, { amount: event.target.value })
                }
                className="w-44"
              />
              <span className="flex-1" />
              <button
                type="button"
                onClick={() => removeRow(index)}
                disabled={installments.length <= 2}
                aria-label="Retirer la tranche"
                className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-[#fdecec] hover:text-danger disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-[#3a1717]"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>

        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2 text-sm',
            ecart === 0
              ? 'border-[#a7d8b9] bg-tint-success text-tint-success-fg'
              : 'border-ink-200 bg-ink-50 text-ink-700',
          )}
        >
          <span>
            Somme des tranches : <strong>{fcfa(sum)}</strong>
            {remaining != null ? <> — solde : {fcfa(remaining)}</> : null}
          </span>
          <span className="font-semibold">
            {ecart == null
              ? '—'
              : ecart === 0
                ? 'Écart : 0 FCFA'
                : `Écart : ${fcfa(ecart)}`}
          </span>
        </div>

        <Field label="Notes (facultatif)" htmlFor="schedule-notes">
          <Textarea
            id="schedule-notes"
            rows={2}
            value={form.notes}
            onChange={(event) =>
              setForm((current) => ({ ...current, notes: event.target.value }))
            }
          />
        </Field>
      </form>
    </Dialog>
  );
}

/** Champs du formulaire de règle d'échéancier. */
interface PolicyForm {
  academic_year: string;
  first_installment_amount: string;
  balance_deadline: string;
  is_active: boolean;
}

type PolicyFormErrors = Partial<Record<keyof PolicyForm, string>>;

const emptyPolicyForm: PolicyForm = {
  academic_year: '',
  first_installment_amount: '',
  balance_deadline: '',
  is_active: true,
};

/** Gestion des règles (politique d'échéancier par année). */
function PolicyTab() {
  const [rows, setRows] = useState<SchedulePolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [yearOptions, setYearOptions] = useState<SelectOption[]>([]);
  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SchedulePolicy | null>(null);
  const [form, setForm] = useState<PolicyForm>(emptyPolicyForm);
  const [formErrors, setFormErrors] = useState<PolicyFormErrors>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/schedule-policies/', {
        params: { page_size: 50 },
      });
      setRows(listOf<SchedulePolicy>(data).results);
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
    setEditTarget(null);
    setForm(emptyPolicyForm);
    setFormErrors({});
    setOpen(true);
    try {
      const { data } = await api.get('/academic-years/', {
        params: { is_active: 'true', page_size: 50 },
      });
      setYearOptions(
        listOf<AcademicYear>(data).results.map((y) => ({
          value: y.id,
          label: y.name,
        })),
      );
    } catch {
      setYearOptions([]);
    }
  }

  function openEdit(record: SchedulePolicy) {
    setEditTarget(record);
    setForm({
      academic_year: record.academic_year,
      first_installment_amount: String(record.first_installment_amount),
      balance_deadline: record.balance_deadline || '',
      is_active: record.is_active,
    });
    setFormErrors({});
    setOpen(true);
    setYearOptions([
      { value: record.academic_year, label: record.academic_year_name },
    ]);
  }

  function update<K extends keyof PolicyForm>(name: K, value: PolicyForm[K]) {
    setForm((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: PolicyFormErrors = {};
    if (!form.academic_year) errors.academic_year = 'Obligatoire.';
    if (!form.first_installment_amount || Number(form.first_installment_amount) <= 0) {
      errors.first_installment_amount = 'Obligatoire.';
    }
    if (!form.balance_deadline) errors.balance_deadline = 'Obligatoire.';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const payload = {
        // Année académique = UUID (jamais Number(uuid)).
        academic_year: form.academic_year,
        first_installment_amount: Number(form.first_installment_amount),
        balance_deadline: form.balance_deadline,
        is_active: form.is_active,
      };
      if (editTarget) {
        await api.patch(`/schedule-policies/${editTarget.id}/`, payload);
        message.success('Règle mise à jour.');
      } else {
        await api.post('/schedule-policies/', payload);
        message.success('Règle créée.');
      }
      setOpen(false);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  }

  const columns: LegacyColumnDef<SchedulePolicy>[] = [
    {
      accessorKey: 'academic_year_name',
      header: 'Année académique',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    {
      accessorKey: 'first_installment_amount',
      header: '1re tranche',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{fcfa(getValue<number>())}</span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'balance_deadline',
      header: 'Date limite',
      cell: ({ getValue }) => dt(getValue<string>()),
    },
    {
      accessorKey: 'is_active',
      header: 'Active',
      cell: ({ getValue }) =>
        getValue<boolean>() ? (
          <Badge tone="success">Oui</Badge>
        ) : (
          <Badge tone="neutral">Non</Badge>
        ),
    },
    {
      accessorKey: 'configured_by_email',
      header: 'Configurée par',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="inline-flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => openEdit(row.original)}>
            <Pencil size={15} aria-hidden="true" />
            Modifier
          </Button>
        </span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-500">
          Montant de la première tranche et date limite commune, définis par le
          directeur pour chaque année académique active.
        </p>
        <Button onClick={openCreate} className="shrink-0">
          <Plus size={15} aria-hidden="true" />
          Nouvelle règle
        </Button>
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
        emptyTitle="Aucune règle configurée"
      />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={editTarget ? 'Modifier la règle' : 'Nouvelle règle'}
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
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Field
            label="Année académique"
            htmlFor="policy-year"
            required
            error={formErrors.academic_year}
          >
            <Select
              id="policy-year"
              value={form.academic_year}
              onChange={(event) => update('academic_year', event.target.value)}
              disabled={Boolean(editTarget)}
              invalid={Boolean(formErrors.academic_year)}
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
            label="Montant de la 1re tranche (FCFA)"
            htmlFor="policy-amount"
            required
            error={formErrors.first_installment_amount}
          >
            <Input
              id="policy-amount"
              type="number"
              min="1"
              step="1000"
              value={form.first_installment_amount}
              onChange={(event) =>
                update('first_installment_amount', event.target.value)
              }
              invalid={Boolean(formErrors.first_installment_amount)}
            />
          </Field>
          <Field
            label="Date limite du solde"
            htmlFor="policy-deadline"
            required
            error={formErrors.balance_deadline}
          >
            <Input
              id="policy-deadline"
              type="date"
              value={form.balance_deadline}
              onChange={(event) => update('balance_deadline', event.target.value)}
              invalid={Boolean(formErrors.balance_deadline)}
            />
          </Field>
          <Toggle
            id="policy-active"
            checked={form.is_active}
            onChange={(value) => update('is_active', value)}
            label="Règle active"
          />
        </form>
      </Dialog>
    </div>
  );
}

const TABS = [
  { key: 'list', label: 'Échéanciers' },
  { key: 'policies', label: 'Règles', decisionOnly: true },
];

/**
 * Échéanciers : consultation par périmètre, proposition (parent),
 * approbation / refus (directeur), règles par année académique.
 */
export default function SchedulesPage() {
  const { user } = useAuth();
  const isParent = user?.role === 'PARENT';
  const isDecision = user ? DECISION_ROLES.includes(user.role) : false;

  const [active, setActive] = useState('list');

  const [rows, setRows] = useState<PaymentSchedule[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('');

  const [detail, setDetail] = useState<PaymentSchedule | null>(null);
  const [proposeOpen, setProposeOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<PaymentSchedule | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [cancelRequestTarget, setCancelRequestTarget] =
    useState<PaymentSchedule | null>(null);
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
      const { data } = await api.get('/schedules/', { params });
      const list = listOf<PaymentSchedule>(data);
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

  async function openDetail(record: PaymentSchedule) {
    try {
      const { data } = await api.get<PaymentSchedule>(`/schedules/${record.id}/`);
      setDetail(data);
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Détail indisponible.');
    }
  }

  async function handleDecision(
    action: ScheduleAction,
    payload?: Record<string, unknown> | null,
  ) {
    if (!detail) return;
    try {
      await api.post(`/schedules/${detail.id}/${action}/`, payload || {});
      message.success(
        action === 'approve'
          ? 'Échéancier approuvé.'
          : action === 'reject'
            ? 'Échéancier refusé.'
            : 'Proposition retirée.',
      );
      setDetail(null);
      setRejectTarget(null);
      setRejectReason('');
      setCancelRequestTarget(null);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Action impossible.');
    }
  }

  async function submitReject(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!rejectReason.trim()) {
      setRejectError('Motif obligatoire.');
      return;
    }
    setRejecting(true);
    try {
      await handleDecision('reject', { reason: rejectReason.trim() });
    } finally {
      setRejecting(false);
    }
  }

  async function confirmCancelRequest() {
    setCancelling(true);
    try {
      await handleDecision('cancel', {});
    } finally {
      setCancelling(false);
    }
  }

  const columns: LegacyColumnDef<PaymentSchedule>[] = [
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
      accessorKey: 'total_amount',
      header: 'Total',
      cell: ({ getValue }) => (
        <span className="font-medium tabular-nums">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'first_installment_amount',
      header: '1re tranche',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{fcfa(getValue<number>())}</span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
    {
      accessorKey: 'deadline',
      header: 'Date limite',
      cell: ({ getValue }) => dt(getValue<string>()),
      meta: { hideOnMobile: true },
    },
    {
      id: 'count',
      header: 'Tranches',
      enableSorting: false,
      cell: ({ row }) => (
        <span className="tabular-nums">
          {row.original.installments?.length ?? '—'}
        </span>
      ),
      meta: { className: 'text-center', hideOnMobile: true },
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
            <CalendarClock size={15} aria-hidden="true" />
            Détail
          </Button>
        </span>
      ),
      meta: { className: 'text-right', hideOnMobile: true },
    },
  ];

  const tabs = TABS.filter((tab) => !tab.decisionOnly || isDecision);

  return (
    <div>
      <PageHeader
        title="Échéanciers"
        description={
          isParent
            ? 'Consultez vos échéanciers et proposez un échéancier en 2 à 6 tranches pour vos enfants.'
            : 'Suivi des échéanciers de paiement. Le directeur approuve ou refuse les propositions.'
        }
        actions={
          isParent ? (
            <Button onClick={() => setProposeOpen(true)}>
              <Plus size={15} aria-hidden="true" />
              Proposer un échéancier
            </Button>
          ) : null
        }
      />

      <div
        role="tablist"
        aria-label="Échéanciers"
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

      {active === 'policies' && isDecision ? (
        <PolicyTab />
      ) : (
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
          emptyTitle="Aucun échéancier"
          emptyDescription={
            isParent
              ? 'Proposez un échéancier en 2 à 6 tranches depuis le bouton ci-dessus.'
              : 'Les échéanciers proposés et approuvés apparaîtront ici.'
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
                  aria-label="Rechercher un échéancier"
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
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </>
          }
        />
      )}

      {detail ? (
        <ScheduleDetail
          schedule={detail}
          user={user}
          onClose={() => setDetail(null)}
          onDecision={(action, payload) => {
            if (action === 'reject') {
              setRejectError(null);
              setRejectReason('');
              setRejectTarget(detail);
            } else {
              handleDecision(action, payload);
            }
          }}
          onCancelRequest={() => setCancelRequestTarget(detail)}
        />
      ) : null}

      <ProposeForm
        open={proposeOpen}
        onClose={() => setProposeOpen(false)}
        onSubmitted={() => {
          setProposeOpen(false);
          load();
        }}
      />

      {/* --- Refus motivé --------------------------------------------- */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null);
        }}
        title="Refuser l’échéancier"
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>
              Retour
            </Button>
            <Button variant="danger" onClick={submitReject} loading={rejecting}>
              Refuser
            </Button>
          </>
        }
      >
        <form onSubmit={submitReject} noValidate className="space-y-3">
          <p className="text-sm text-ink-500">
            Échéancier <strong>{rejectTarget?.reference}</strong> — le motif est
            transmis au parent et journalisé.
          </p>
          <Field
            label="Motif du refus"
            htmlFor="schedule-reject-reason"
            required
            error={rejectError}
          >
            <Textarea
              id="schedule-reject-reason"
              rows={3}
              value={rejectReason}
              onChange={(event) => {
                setRejectReason(event.target.value);
                setRejectError(null);
              }}
              invalid={Boolean(rejectError)}
            />
          </Field>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(cancelRequestTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelRequestTarget(null);
        }}
        title="Retirer cette proposition ?"
        message="La proposition d’échéancier sera retirée et ne sera plus examinée par le directeur."
        confirmLabel="Retirer"
        danger
        loading={cancelling}
        onConfirm={confirmCancelRequest}
      />
    </div>
  );
}
