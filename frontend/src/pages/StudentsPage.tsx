import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { Eye, Plus, Search, Upload, UserPlus } from 'lucide-react';
import { message } from '../api/notify';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type { Role, Student } from '../api/types';
import PageHeader from '../components/PageHeader';
import StatusTag from '../components/StatusTag';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import DataTable from '../components/ui/DataTable';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select } from '../components/ui/Field';

/** Rôles autorisés à créer / modifier les dossiers étudiants. */
const canWrite = (role: Role | undefined): boolean =>
  role === 'SUPERADMIN' || role === 'SCOLARITE';

const RELATIONSHIP_LABELS: Record<string, string> = {
  MOTHER: 'Mère',
  FATHER: 'Père',
  GUARDIAN: 'Tuteur / tutrice',
  OTHER: 'Autre',
};

/** Champs du formulaire de création d'un dossier étudiant. */
interface StudentForm {
  last_name: string;
  first_name: string;
  date_of_birth: string;
  place_of_birth: string;
  gender: string;
  email: string;
  phone: string;
  status: string;
  address: string;
}

/** Erreurs de validation, indexées par champ du formulaire. */
type StudentFormErrors = Partial<Record<keyof StudentForm, string>>;

const EMPTY_FORM: StudentForm = {
  last_name: '',
  first_name: '',
  date_of_birth: '',
  place_of_birth: '',
  gender: 'M',
  email: '',
  phone: '',
  status: 'ACTIVE',
  address: '',
};

const TODAY = new Date().toISOString().slice(0, 10);

/**
 * Liste des dossiers étudiants (périmètre filtré côté serveur :
 * étudiant = le sien, parent = ses enfants, personnel = tous).
 */
export default function StudentsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const write = canWrite(user?.role);

  const [rows, setRows] = useState<Student[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [detail, setDetail] = useState<Student | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<StudentForm>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<StudentFormErrors>({});
  const [creating, setCreating] = useState(false);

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
      const { data } = await api.get('/students/', { params });
      const list = listOf<Student>(data);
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

  // Recherche avec anti-rebond.
  const [searchInput, setSearchInput] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  async function openDetail(record: Student) {
    setDetailLoading(true);
    try {
      const { data } = await api.get<Student>(`/students/${record.id}/`);
      setDetail(data);
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Détail indisponible.');
    } finally {
      setDetailLoading(false);
    }
  }

  function updateForm(
    event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({
      ...current,
      [name]: undefined,
    }));
  }

  /** Soumission du formulaire (bouton « Créer » ou touche Entrée). */
  async function handleCreate(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    const errors: StudentFormErrors = {};
    if (!form.last_name.trim()) errors.last_name = 'Obligatoire.';
    if (!form.first_name.trim()) errors.first_name = 'Obligatoire.';
    if (!form.date_of_birth) errors.date_of_birth = 'Obligatoire.';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      errors.email = 'Adresse e-mail invalide.';
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setCreating(true);
    try {
      await api.post('/students/', form);
      message.success('Dossier étudiant créé.');
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      load();
    } catch (err) {
      message.error((err as ApiError).apiDetail || 'Création impossible.');
    } finally {
      setCreating(false);
    }
  }

  async function createAccount() {
    if (!detail) return;
    try {
      await api.post(`/students/${detail.id}/account/`, {
        email:
          detail.email ||
          `${detail.matricule.toLowerCase()}@demo.echeancierpro.local`,
        password: 'Etudiant-Prov-2026!',
      });
      message.success('Compte étudiant créé.');
      openDetail(detail);
      load();
    } catch (err) {
      message.error(
        (err as ApiError).apiDetail || 'Création du compte impossible.',
      );
    }
  }

  const columns: LegacyColumnDef<Student>[] = [
    {
      accessorKey: 'matricule',
      header: 'Matricule',
      cell: ({ getValue }) => (
        <span className="font-medium text-ink-900">
          {getValue<string>()}
        </span>
      ),
    },
    {
      id: 'name',
      header: 'Nom complet',
      enableSorting: false,
      cell: ({ row }) => `${row.original.last_name} ${row.original.first_name}`,
    },
    {
      accessorKey: 'email',
      header: 'E-mail',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'phone',
      header: 'Téléphone',
      cell: ({ getValue }) => getValue<string>() || '—',
      meta: { hideOnMobile: true },
    },
    {
      accessorKey: 'status',
      header: 'Statut',
      cell: ({ getValue }) => <StatusTag value={getValue<string>()} />,
    },
    {
      accessorKey: 'enrollment_count',
      header: 'Inscriptions',
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue<number>() ?? 0}</span>
      ),
      meta: { className: 'text-right' },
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

  const title =
    user?.role === 'PARENT'
      ? 'Mes enfants'
      : user?.role === 'ETUDIANT'
        ? 'Mon dossier'
        : 'Étudiants';

  return (
    <div>
      <PageHeader
        title={title}
        description={
          user?.role === 'PARENT'
            ? 'Les dossiers des enfants rattachés à votre compte parent.'
            : user?.role === 'ETUDIANT'
              ? 'Votre dossier étudiant et vos informations de scolarité.'
              : 'Dossiers étudiants de l’établissement.'
        }
        actions={
          write ? (
            <>
              <Button
                variant="secondary"
                onClick={() => navigate('/etudiants/import')}
              >
                <Upload size={15} aria-hidden="true" />
                Importer un fichier
              </Button>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus size={15} aria-hidden="true" />
                Nouvel étudiant
              </Button>
            </>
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
        emptyTitle="Aucun dossier étudiant"
        emptyDescription={
          search || status
            ? 'Aucun dossier ne correspond aux filtres sélectionnés.'
            : 'Les dossiers créés apparaîtront ici.'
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
                placeholder="Rechercher : matricule, nom, e-mail…"
                aria-label="Rechercher un étudiant"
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
              <option value="ACTIVE">Actif</option>
              <option value="SUSPENDED">Suspendu</option>
              <option value="GRADUATED">Diplômé</option>
              <option value="WITHDRAWN">Retiré</option>
            </Select>
          </>
        }
      />

      {/* --- Formulaire de création ---------------------------------- */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            setForm(EMPTY_FORM);
            setFormErrors({});
          }
        }}
        title="Nouveau dossier étudiant"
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
            <Field label="Nom" htmlFor="last_name" required error={formErrors.last_name}>
              <Input
                id="last_name"
                name="last_name"
                value={form.last_name}
                onChange={updateForm}
                invalid={Boolean(formErrors.last_name)}
              />
            </Field>
            <Field label="Prénom" htmlFor="first_name" required error={formErrors.first_name}>
              <Input
                id="first_name"
                name="first_name"
                value={form.first_name}
                onChange={updateForm}
                invalid={Boolean(formErrors.first_name)}
              />
            </Field>
            <Field
              label="Date de naissance"
              htmlFor="date_of_birth"
              required
              error={formErrors.date_of_birth}
            >
              <Input
                id="date_of_birth"
                name="date_of_birth"
                type="date"
                max={TODAY}
                value={form.date_of_birth}
                onChange={updateForm}
                invalid={Boolean(formErrors.date_of_birth)}
              />
            </Field>
            <Field label="Lieu de naissance" htmlFor="place_of_birth">
              <Input
                id="place_of_birth"
                name="place_of_birth"
                value={form.place_of_birth}
                onChange={updateForm}
              />
            </Field>
            <Field label="Genre" htmlFor="gender" required>
              <Select id="gender" name="gender" value={form.gender} onChange={updateForm}>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
              </Select>
            </Field>
            <Field label="E-mail" htmlFor="email" error={formErrors.email}>
              <Input
                id="email"
                name="email"
                type="email"
                value={form.email}
                onChange={updateForm}
                invalid={Boolean(formErrors.email)}
              />
            </Field>
            <Field label="Téléphone" htmlFor="phone">
              <Input
                id="phone"
                name="phone"
                value={form.phone}
                onChange={updateForm}
              />
            </Field>
            <Field label="Statut" htmlFor="status">
              <Select id="status" name="status" value={form.status} onChange={updateForm}>
                <option value="ACTIVE">Actif</option>
                <option value="SUSPENDED">Suspendu</option>
              </Select>
            </Field>
          </div>
          <Field label="Adresse" htmlFor="address">
            <Input
              id="address"
              name="address"
              value={form.address}
              onChange={updateForm}
            />
          </Field>
        </form>
      </Dialog>

      {/* --- Détail --------------------------------------------------- */}
      <Dialog
        open={Boolean(detail) || detailLoading}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        title={
          detail
            ? `${detail.last_name} ${detail.first_name}`
            : 'Chargement du dossier…'
        }
        className="max-w-2xl"
        footer={
          <>
            {write && detail && !detail.account_email ? (
              <Button onClick={createAccount}>
                <UserPlus size={15} aria-hidden="true" />
                Créer un compte étudiant
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => setDetail(null)}>
              Fermer
            </Button>
          </>
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone="info">{detail.matricule}</Badge>
              <StatusTag value={detail.status} />
              {detail.account_email ? (
                <Badge tone="success">Compte : {detail.account_email}</Badge>
              ) : (
                <Badge tone="neutral">Aucun compte</Badge>
              )}
            </div>
            <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <p>
                <span className="text-ink-500">Né(e) le :</span>{' '}
                {detail.date_of_birth || '—'} à {detail.place_of_birth || '—'}
              </p>
              <p>
                <span className="text-ink-500">Genre :</span>{' '}
                {detail.gender === 'F' ? 'Féminin' : 'Masculin'}
              </p>
              <p>
                <span className="text-ink-500">E-mail :</span>{' '}
                {detail.email || '—'}
              </p>
              <p>
                <span className="text-ink-500">Téléphone :</span>{' '}
                {detail.phone || '—'}
              </p>
              <p className="sm:col-span-2">
                <span className="text-ink-500">Adresse :</span>{' '}
                {detail.address || '—'}
              </p>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
                Parents / tuteurs
              </h3>
              {detail.parents?.length ? (
                <ul className="space-y-1.5">
                  {detail.parents.map((p) => (
                    <li
                      key={p.link_id}
                      className="flex items-center justify-between rounded-lg border border-ink-200 px-3 py-2 text-sm"
                    >
                      <span>
                        {p.full_name}
                        <span className="ml-2 text-xs text-ink-400">
                          {RELATIONSHIP_LABELS[p.relationship] || p.relationship}
                        </span>
                      </span>
                      <span className="flex gap-1.5">
                        {p.is_primary ? (
                          <Badge tone="warning">Principal</Badge>
                        ) : null}
                        {p.can_view_finances ? (
                          <Badge tone="success">Finances</Badge>
                        ) : (
                          <Badge tone="neutral">Sans finances</Badge>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-400">Aucun parent rattaché.</p>
              )}
            </div>

            <Link
              to="/inscriptions"
              className="inline-block text-sm font-medium text-brand-600 hover:underline"
            >
              Voir les inscriptions →
            </Link>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
