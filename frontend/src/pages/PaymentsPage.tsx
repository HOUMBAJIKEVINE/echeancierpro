import { useCallback, useEffect, useState } from 'react';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { message } from '../api/notify';
import {
  Ban,
  Check,
  Info,
  PenLine,
  Plus,
  Search,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type { Enrollment, Payment, StudentFee } from '../api/types';
import PageHeader from '../components/PageHeader';
import StatusTag from '../components/StatusTag';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../components/ui/Field';

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (n: number) => `${nf.format(n || 0)} FCFA`;

const METHODS = [
  { value: 'CASH', label: 'Espèces' },
  { value: 'BANK_TRANSFER', label: 'Virement bancaire' },
  { value: 'MOBILE_MONEY', label: 'Mobile Money' },
  { value: 'CHEQUE', label: 'Chèque' },
  { value: 'OTHER', label: 'Autre mode constaté' },
];

const STAFF = ['SUPERADMIN', 'DIRECTEUR', 'COMPTABLE'];

const today = () => new Date().toISOString().slice(0, 10);

/** Option d'un sélecteur alimenté par l'API. */
interface SelectOption {
  value: string;
  label: string;
}

/** Champs du formulaire d'enregistrement d'un paiement. */
interface PaymentForm {
  enrollment: string;
  student_fee: string;
  amount: string;
  payment_date: string;
  method: string;
  official_receipt_reference: string;
  notes: string;
}

type PaymentFormErrors = Partial<Record<keyof PaymentForm, string>>;

/** Champs du formulaire de correction d'un paiement. */
interface CorrectForm {
  amount: string;
  payment_date: string;
  reason: string;
}

type CorrectFormErrors = Partial<Record<keyof CorrectForm, string>>;

const EMPTY_CREATE_FORM: PaymentForm = {
  enrollment: '',
  student_fee: '',
  amount: '',
  payment_date: '',
  method: 'CASH',
  official_receipt_reference: '',
  notes: '',
};

const EMPTY_CORRECT_FORM: CorrectForm = {
  amount: '',
  payment_date: '',
  reason: '',
};

/**
 * Registre interne des paiements.
 *
 * Aucun encaissement en ligne : le comptable enregistre un versement
 * reçu, puis le valide (traçabilité complète).
 * Les parents/étudiants ne voient que leurs paiements validés.
 */
export default function PaymentsPage() {
  const { user } = useAuth();
  const isStaff = user ? STAFF.includes(user.role) : false;

  const [rows, setRows] = useState<Payment[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [searchInput, setSearchInput] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<PaymentForm>(EMPTY_CREATE_FORM);
  const [createErrors, setCreateErrors] = useState<PaymentFormErrors>({});
  const [creating, setCreating] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<Payment | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const [correctTarget, setCorrectTarget] = useState<Payment | null>(null);
  const [correctForm, setCorrectForm] = useState<CorrectForm>(EMPTY_CORRECT_FORM);
  const [correctErrors, setCorrectErrors] = useState<CorrectFormErrors>({});
  const [correcting, setCorrecting] = useState(false);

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
      const { data } = await api.get('/payments/', { params });
      const list = listOf<Payment>(data);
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

  // --- Création ------------------------------------------------------
  const [enrollmentOptions, setEnrollmentOptions] = useState<SelectOption[]>([]);
  const [selectedEnrollmentOption, setSelectedEnrollmentOption] =
    useState<SelectOption | null>(null);
  const [enrollmentTerm, setEnrollmentTerm] = useState('');
  const [feeOptions, setFeeOptions] = useState<SelectOption[]>([]);
  const selectedEnrollment = createForm.enrollment;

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
    if (!selectedEnrollment) {
      setFeeOptions([]);
      return undefined;
    }
    let alive = true;
    (async () => {
      try {
        const { data } = await api.get('/student-fees/', {
          params: { enrollment: selectedEnrollment, page_size: 50 },
        });
        if (!alive) return;
        setFeeOptions(
          listOf<StudentFee>(data)
            .results.filter((f) => f.status !== 'CANCELLED')
            .map((f) => ({
              value: f.id,
              label: `${f.label} — reste ${fcfa(f.remaining_amount)}`,
            })),
        );
      } catch {
        if (alive) setFeeOptions([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [selectedEnrollment]);

  function openCreate() {
    setCreateForm({
      ...EMPTY_CREATE_FORM,
      payment_date: today(),
    });
    setCreateErrors({});
    setEnrollmentTerm('');
    setSelectedEnrollmentOption(null);
    setFeeOptions([]);
    setCreateOpen(true);
    searchEnrollments('');
  }

  function updateCreateForm(
    event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) {
    const { name, value } = event.target;
    setCreateForm((current) => ({ ...current, [name]: value }));
    setCreateErrors((current) => ({ ...current, [name]: undefined }));
  }

  function handleEnrollmentChange(
    event: React.ChangeEvent<HTMLSelectElement>,
  ) {
    const value = event.target.value;
    setSelectedEnrollmentOption(
      enrollmentOptions.find((option) => option.value === value) || null,
    );
    setCreateForm((current) => ({
      ...current,
      enrollment: value,
      student_fee: '',
    }));
    setCreateErrors((current) => ({
      ...current,
      enrollment: undefined,
      student_fee: undefined,
    }));
  }

  async function handleCreate(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: PaymentFormErrors = {};
    if (!createForm.enrollment) errors.enrollment = 'Obligatoire.';
    if (!createForm.student_fee) errors.student_fee = 'Obligatoire.';
    const amount = Number(createForm.amount);
    if (!createForm.amount || !Number.isFinite(amount) || amount <= 0) {
      errors.amount = 'Montant positif obligatoire.';
    }
    if (!createForm.payment_date) errors.payment_date = 'Obligatoire.';
    if (!createForm.method) errors.method = 'Obligatoire.';
    const receipt = createForm.official_receipt_reference.trim();
    if (!receipt) {
      errors.official_receipt_reference = 'Obligatoire.';
    } else if (receipt.length < 3) {
      errors.official_receipt_reference = '3 caractères minimum.';
    }
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setCreating(true);
    try {
      await api.post('/payments/', {
        enrollment: createForm.enrollment,
        student_fee: createForm.student_fee,
        amount,
        method: createForm.method,
        payment_date: createForm.payment_date,
        official_receipt_reference: createForm.official_receipt_reference,
        notes: createForm.notes,
        schedule_installment: null,
      });
      message.success('Paiement enregistré (à valider par un valideur).');
      setCreateOpen(false);
      setCreateForm(EMPTY_CREATE_FORM);
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Enregistrement impossible.',
      );
    } finally {
      setCreating(false);
    }
  }

  // --- Actions -------------------------------------------------------
  async function handleValidate(record: Payment) {
    try {
      await api.post(`/payments/${record.id}/validate/`, {});
      message.success('Paiement validé.');
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Validation impossible.');
    }
  }

  function openCancel(record: Payment) {
    setCancelTarget(record);
    setCancelReason('');
    setCancelError('');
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
      await api.post(`/payments/${cancelTarget.id}/cancel/`, {
        reason: cancelReason,
      });
      message.success('Paiement annulé.');
      setCancelTarget(null);
      setCancelReason('');
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Annulation impossible.');
    } finally {
      setCancelling(false);
    }
  }

  function openCorrect(record: Payment) {
    setCorrectTarget(record);
    setCorrectForm({
      amount: String(record.amount ?? ''),
      payment_date: record.payment_date || '',
      reason: '',
    });
    setCorrectErrors({});
  }

  function updateCorrectForm(
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) {
    const { name, value } = event.target;
    setCorrectForm((current) => ({ ...current, [name]: value }));
    setCorrectErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleCorrect(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!correctTarget) return;
    const errors: CorrectFormErrors = {};
    const amount = Number(correctForm.amount);
    if (!correctForm.amount || !Number.isFinite(amount) || amount <= 0) {
      errors.amount = 'Montant positif obligatoire.';
    }
    if (!correctForm.reason.trim()) errors.reason = 'Motif obligatoire.';
    setCorrectErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const changes: { amount: number; payment_date?: string } = { amount };
    if (correctForm.payment_date) {
      changes.payment_date = correctForm.payment_date;
    }

    setCorrecting(true);
    try {
      await api.post(`/payments/${correctTarget.id}/correct/`, {
        reason: correctForm.reason,
        changes,
      });
      message.success('Paiement corrigé.');
      setCorrectTarget(null);
      setCorrectForm(EMPTY_CORRECT_FORM);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Correction impossible.');
    } finally {
      setCorrecting(false);
    }
  }

  const columns: LegacyColumnDef<Payment>[] = [
    {
      accessorKey: 'reference',
      header: 'Référence',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-950">{getValue<string>()}</span>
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
      accessorKey: 'amount',
      header: 'Montant',
      cell: ({ getValue }) => (
        <span className="font-medium tabular-nums text-ink-950">
          {fcfa(getValue<number>())}
        </span>
      ),
      meta: { className: 'text-right' },
    },
    {
      accessorKey: 'method_display',
      header: 'Méthode',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'status',
      header: 'Statut',
      cell: ({ getValue }) => <StatusTag value={getValue<string>()} />,
    },
    {
      accessorKey: 'payment_date',
      header: 'Date',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'official_receipt_reference',
      header: 'Reçu officiel',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => {
        const record = row.original;
        if (!isStaff) return null;
        return (
          <span className="inline-flex justify-end gap-1">
            {record.can_validate ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-tint-success-fg"
                title="Valider le paiement"
                aria-label="Valider le paiement"
                onClick={(event) => {
                  event.stopPropagation();
                  handleValidate(record);
                }}
              >
                <Check size={15} aria-hidden="true" />
              </Button>
            ) : null}
            {record.can_edit ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Corriger"
                  aria-label="Corriger le paiement"
                  onClick={(event) => {
                    event.stopPropagation();
                    openCorrect(record);
                  }}
                >
                  <PenLine size={15} aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger-text"
                  title="Annuler"
                  aria-label="Annuler le paiement"
                  onClick={(event) => {
                    event.stopPropagation();
                    openCancel(record);
                  }}
                >
                  <Ban size={15} aria-hidden="true" />
                </Button>
              </>
            ) : null}
          </span>
        );
      },
      meta: { className: 'text-right' },
    },
  ];

  const enrollmentSelectOptions =
    selectedEnrollmentOption &&
    !enrollmentOptions.some(
      (option) => option.value === selectedEnrollmentOption.value,
    )
      ? [selectedEnrollmentOption, ...enrollmentOptions]
      : enrollmentOptions;

  return (
    <div>
      <PageHeader
        title="Paiements"
        description={
          isStaff
            ? 'Registre interne des versements reçus : enregistrement puis validation comptable. Aucun encaissement en ligne.'
            : 'Vos paiements validés auprès de l’établissement.'
        }
        actions={
          isStaff ? (
            <Button onClick={openCreate}>
              <Plus size={15} aria-hidden="true" />
              Nouveau paiement
            </Button>
          ) : null
        }
      />

      {isStaff ? (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-ink-200 bg-tint-navy px-4 py-3 text-sm text-tint-navy-fg">
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Les paiements enregistrés restent en attente jusqu&apos;à la
            validation d&apos;un comptable, d&apos;un directeur ou du
            superadministrateur.
          </p>
        </div>
      ) : null}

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
        emptyTitle="Aucun paiement"
        emptyDescription={
          search || status
            ? 'Aucun paiement ne correspond aux filtres sélectionnés.'
            : 'Les paiements enregistrés apparaîtront ici.'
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
                placeholder="Rechercher : référence, reçu, matricule, nom…"
                aria-label="Rechercher un paiement"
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
              <option value="REGISTERED">Enregistré</option>
              <option value="VALIDATED">Validé</option>
              <option value="CANCELLED">Annulé</option>
            </Select>
          </>
        }
      />

      {/* --- Nouveau paiement ---------------------------------------- */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            setCreateForm(EMPTY_CREATE_FORM);
            setCreateErrors({});
          }
        }}
        title="Enregistrer un paiement reçu"
        description="Aucun encaissement en ligne : saisie du versement constaté."
        className="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleCreate} loading={creating}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} noValidate className="space-y-4">
          <Field
            label="Inscription"
            htmlFor="enrollment"
            required
            error={createErrors.enrollment}
          >
            <div className="space-y-2">
              <div className="relative">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <Input
                  value={enrollmentTerm}
                  onChange={(event) => {
                    setEnrollmentTerm(event.target.value);
                    searchEnrollments(event.target.value);
                  }}
                  placeholder="Rechercher un étudiant inscrit…"
                  aria-label="Rechercher une inscription"
                  className="pl-9"
                />
              </div>
              <Select
                id="enrollment"
                name="enrollment"
                value={createForm.enrollment}
                onChange={handleEnrollmentChange}
                invalid={Boolean(createErrors.enrollment)}
              >
                <option value="">Sélectionnez une inscription…</option>
                {enrollmentSelectOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          </Field>

          <Field
            label="Frais concerné"
            htmlFor="student_fee"
            required
            error={createErrors.student_fee}
            hint={
              selectedEnrollment
                ? undefined
                : 'Choisissez d’abord une inscription.'
            }
          >
            <Select
              id="student_fee"
              name="student_fee"
              value={createForm.student_fee}
              onChange={updateCreateForm}
              disabled={!selectedEnrollment}
              invalid={Boolean(createErrors.student_fee)}
            >
              <option value="">Sélectionnez le frais…</option>
              {feeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Montant reçu (FCFA)"
              htmlFor="amount"
              required
              error={createErrors.amount}
            >
              <Input
                id="amount"
                name="amount"
                type="number"
                min={1}
                step={1000}
                inputMode="numeric"
                value={createForm.amount}
                onChange={updateCreateForm}
                invalid={Boolean(createErrors.amount)}
              />
            </Field>
            <Field
              label="Date du versement"
              htmlFor="payment_date"
              required
              error={createErrors.payment_date}
            >
              <Input
                id="payment_date"
                name="payment_date"
                type="date"
                max={today()}
                value={createForm.payment_date}
                onChange={updateCreateForm}
                invalid={Boolean(createErrors.payment_date)}
              />
            </Field>
            <Field
              label="Mode de règlement constaté"
              htmlFor="method"
              required
              error={createErrors.method}
            >
              <Select
                id="method"
                name="method"
                value={createForm.method}
                onChange={updateCreateForm}
                invalid={Boolean(createErrors.method)}
              >
                {METHODS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="N° de reçu officiel"
              htmlFor="official_receipt_reference"
              required
              error={createErrors.official_receipt_reference}
            >
              <Input
                id="official_receipt_reference"
                name="official_receipt_reference"
                value={createForm.official_receipt_reference}
                onChange={updateCreateForm}
                placeholder="REC-2026-0001"
                invalid={Boolean(createErrors.official_receipt_reference)}
              />
            </Field>
          </div>

          <Field label="Observations" htmlFor="notes">
            <Textarea
              id="notes"
              name="notes"
              rows={2}
              value={createForm.notes}
              onChange={updateCreateForm}
            />
          </Field>
        </form>
      </Dialog>

      {/* --- Annulation ---------------------------------------------- */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title="Annuler le paiement"
        className="max-w-md"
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
              Annuler le paiement
            </Button>
          </>
        }
      >
        <p className="mb-4 text-sm text-ink-500">
          Paiement {cancelTarget?.reference} — {fcfa(cancelTarget?.amount ?? 0)}.
          L&apos;annulation est tracée dans le journal d&apos;audit.
        </p>
        <form onSubmit={handleCancel} noValidate>
          <Field
            label="Motif d’annulation"
            htmlFor="cancel_reason"
            required
            error={cancelError}
          >
            <Textarea
              id="cancel_reason"
              rows={3}
              value={cancelReason}
              onChange={(event) => {
                setCancelReason(event.target.value);
                setCancelError('');
              }}
              invalid={Boolean(cancelError)}
            />
          </Field>
        </form>
      </Dialog>

      {/* --- Correction ---------------------------------------------- */}
      <Dialog
        open={Boolean(correctTarget)}
        onOpenChange={(open) => {
          if (!open) setCorrectTarget(null);
        }}
        title="Corriger un paiement enregistré"
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCorrectTarget(null)}>
              Retour
            </Button>
            <Button onClick={handleCorrect} loading={correcting}>
              Corriger
            </Button>
          </>
        }
      >
        <form onSubmit={handleCorrect} noValidate className="space-y-4">
          <Field
            label="Nouveau montant (FCFA)"
            htmlFor="correct_amount"
            required
            error={correctErrors.amount}
          >
            <Input
              id="correct_amount"
              name="amount"
              type="number"
              min={1}
              step={1000}
              inputMode="numeric"
              value={correctForm.amount}
              onChange={updateCorrectForm}
              invalid={Boolean(correctErrors.amount)}
            />
          </Field>
          <Field label="Nouvelle date" htmlFor="correct_payment_date">
            <Input
              id="correct_payment_date"
              name="payment_date"
              type="date"
              value={correctForm.payment_date}
              onChange={updateCorrectForm}
            />
          </Field>
          <Field
            label="Motif de la correction"
            htmlFor="correct_reason"
            required
            error={correctErrors.reason}
          >
            <Textarea
              id="correct_reason"
              name="reason"
              rows={3}
              value={correctForm.reason}
              onChange={updateCorrectForm}
              invalid={Boolean(correctErrors.reason)}
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
}
