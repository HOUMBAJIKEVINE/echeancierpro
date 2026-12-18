import { useCallback, useEffect, useState } from 'react';
import {
  CreditCard,
  Download,
  ExternalLink,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import api, { listOf, type ApiError } from '../api/client';
import type {
  CardPaymentStatus,
  Enrollment,
  Student,
  StudentCard,
} from '../api/types';
import PageHeader from '../components/PageHeader';
import Badge, { type BadgeTone } from '../components/ui/Badge';
import Button from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';
import { Field, Input, Select } from '../components/ui/Field';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const nf = new Intl.NumberFormat('fr-FR');
const fcfa = (n: number) => `${nf.format(n || 0)} FCFA`;

const PAYMENT_STATUS: Record<
  CardPaymentStatus,
  { label: string; tone: BadgeTone }
> = {
  NO_FEES: { label: 'Sans frais', tone: 'neutral' },
  SETTLED: { label: 'Soldé', tone: 'success' },
  PARTIAL: { label: 'Partiel', tone: 'warning' },
  PENDING: { label: 'En attente', tone: 'warning' },
};

const GENDER: Record<string, string> = { M: 'Masculin', F: 'Féminin' };

const dt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR') : '—';

interface SelectOption {
  value: string;
  label: string;
}

const LINK_BUTTON =
  'inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-ink-200 ' +
  'bg-surface px-4 text-sm font-medium text-ink-900 transition-colors hover:bg-ink-100 ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-400/30';

/** Carte numérique : identité, scolarité, finances, QR de vérification. */
function CardView({ card }: { card: StudentCard }) {
  const financials = card.financials;
  const status = financials
    ? (PAYMENT_STATUS[financials.payment_status] ?? {
        label: financials.payment_status,
        tone: 'neutral' as BadgeTone,
      })
    : null;
  const percent = financials
    ? Math.max(0, Math.min(100, Number(financials.payment_percent) || 0))
    : 0;

  return (
    <Card className="overflow-hidden">
      {/* Bandeau supérieur : navy uni, accent orange, sans dégradé */}
      <div className="flex items-center justify-between gap-4 bg-night-900 px-6 py-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-400">
            Carte étudiante
          </p>
          <p className="text-lg font-semibold text-white">
            {card.card_number}
          </p>
        </div>
        <QrCode size={34} className="text-brand-500" aria-hidden="true" />
      </div>

      <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-3">
        {/* --- Identité ------------------------------------------------ */}
        <div className="lg:col-span-2">
          <div className="flex items-start gap-4">
            {card.student.photo_url ? (
              <img
                src={card.student.photo_url}
                alt={card.student.full_name}
                className="h-20 w-20 shrink-0 rounded-full border border-ink-200 object-cover"
              />
            ) : (
              <span
                className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-brand-500 text-2xl font-semibold text-night-900"
                aria-hidden="true"
              >
                {card.student.full_name?.[0] || '?'}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-ink-950">
                {card.student.full_name}
              </h2>
              <p className="text-sm text-ink-500">
                {card.student.matricule} ·{' '}
                {GENDER[card.student.gender] || card.student.gender} · né(e) le{' '}
                {dt(card.student.date_of_birth)}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone="info">{card.academic.program}</Badge>
                <Badge tone="neutral">{card.academic.level}</Badge>
                <Badge tone="warning">{card.academic.academic_year}</Badge>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-x-6 gap-y-2 border-t border-ink-100 pt-4 text-sm sm:grid-cols-2">
            <p>
              <span className="text-ink-500">Code filière :</span>{' '}
              <span className="text-ink-900">{card.academic.program_code}</span>
            </p>
            <p>
              <span className="text-ink-500">Code niveau :</span>{' '}
              <span className="text-ink-900">{card.academic.level_code}</span>
            </p>
            <p>
              <span className="text-ink-500">Inscription :</span>{' '}
              <span className="text-ink-900">
                {card.academic.enrollment_reference}
              </span>
            </p>
            <p>
              <span className="text-ink-500">Date d'inscription :</span>{' '}
              <span className="text-ink-900">
                {dt(card.academic.enrollment_date)}
              </span>
            </p>
            <p>
              <span className="text-ink-500">Émise le :</span>{' '}
              <span className="text-ink-900">
                {dt(card.validity.issued_at)}
              </span>
            </p>
            <p>
              <span className="text-ink-500">Valide jusqu'au :</span>{' '}
              <strong className="text-ink-950">
                {dt(card.validity.valid_until)}
              </strong>
            </p>
          </div>

          {/* --- Finances ---------------------------------------------- */}
          {financials && status ? (
            <div className="mt-5 rounded-lg border border-ink-200 bg-ink-50 p-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                  Situation financière
                </h3>
                <Badge tone={status.tone}>{status.label}</Badge>
              </div>
              <div className="flex items-center gap-3">
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full bg-ink-200"
                  role="progressbar"
                  aria-label="Avancement du paiement"
                  aria-valuenow={percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-brand-500"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <span className="text-xs font-medium tabular-nums text-ink-700">
                  {percent} %
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-ink-500">Total dû</p>
                  <p className="font-medium text-ink-950">
                    {fcfa(financials.total_due)}
                  </p>
                </div>
                <div>
                  <p className="text-ink-500">Payé</p>
                  <p className="font-medium text-success-text">
                    {fcfa(financials.total_paid)}
                  </p>
                </div>
                <div>
                  <p className="text-ink-500">Restant</p>
                  <p className="font-medium text-ink-950">
                    {fcfa(financials.remaining)}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-lg border border-ink-200 bg-ink-50 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                Situation financière
              </h3>
              <p className="mt-1 text-sm text-ink-500">
                Non communiquée : accès financier non autorisé.
              </p>
            </div>
          )}
        </div>

        {/* --- QR ------------------------------------------------------ */}
        <div className="flex flex-col items-center rounded-lg border border-ink-200 p-4">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-500">
            Vérification
          </h3>
          <img
            src={card.qr.image}
            alt="QR de vérification de la carte"
            className="h-44 w-44 rounded-lg border border-ink-200 bg-surface object-contain p-1"
          />
          <p className="mt-3 text-center text-xs text-ink-500">
            Ce QR contient uniquement un jeton signé. Aucune donnée financière
            n'y est encodée : la vérification se fait côté serveur.
          </p>
          <div className="mt-3 flex w-full flex-col gap-2">
            <a
              href={card.qr.verify_url}
              target="_blank"
              rel="noreferrer"
              className={LINK_BUTTON}
            >
              <ExternalLink size={15} aria-hidden="true" />
              Ouvrir la vérification
            </a>
            <a
              href={card.qr.image}
              download={`${card.card_number}.png`}
              className={LINK_BUTTON}
            >
              <Download size={15} aria-hidden="true" />
              Télécharger le QR
            </a>
          </div>
        </div>
      </div>
    </Card>
  );
}

/**
 * Carte numérique étudiante.
 * - Étudiant : sa propre carte (paramètre absolu).
 * - Parent : choix parmi ses enfants.
 * - Personnel : choix parmi les inscriptions validées.
 */
export default function CardPage() {
  const { user } = useAuth();
  const isStudent = user?.role === 'ETUDIANT';
  const isParent = user?.role === 'PARENT';

  const [options, setOptions] = useState<SelectOption[]>([]);
  const [selection, setSelection] = useState<string | undefined>(undefined);
  const [card, setCard] = useState<StudentCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');

  const loadCard = useCallback(
    async (params: Record<string, string | number | undefined>) => {
      setLoading(true);
      setError(null);
      try {
        const { data } = await api.get<StudentCard>('/student-cards/', {
          params,
        });
        setCard(data);
      } catch (err) {
        setCard(null);
        const apiErr = err as ApiError;
        if (apiErr.response?.status === 404) {
          setError(
            "Aucune inscription validée trouvée : la carte est disponible après validation de l'inscription.",
          );
        } else if (apiErr.response?.status === 403) {
          setError('Accès refusé à cette carte.');
        } else {
          setError(apiErr.apiDetail || 'Impossible de charger la carte.');
        }
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Chargement initial selon le rôle.
  useEffect(() => {
    if (isStudent) {
      loadCard({});
      return;
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Options de sélection.
  useEffect(() => {
    if (isStudent) return;
    let alive = true;

    async function loadOptions(term: string) {
      try {
        if (isParent) {
          const { data } = await api.get('/students/', {
            params: { search: term || '', page_size: 20 },
          });
          if (alive) {
            setOptions(
              listOf<Student>(data).results.map((s) => ({
                value: s.id,
                label: `${s.last_name} ${s.first_name} — ${s.matricule}`,
              })),
            );
          }
        } else {
          const { data } = await api.get('/enrollments/', {
            params: {
              status: 'VALIDATED',
              search: term || '',
              page_size: 20,
            },
          });
          if (alive) {
            setOptions(
              listOf<Enrollment>(data).results.map((e) => ({
                value: e.id,
                label: `${e.student_name} — ${e.reference}`,
              })),
            );
          }
        }
      } catch {
        if (alive) setOptions([]);
      }
    }

    loadOptions(searchInput);
    return () => {
      alive = false;
    };
  }, [isStudent, isParent, searchInput]);

  function handleChange(rawValue: string) {
    // Les identifiants sont des UUID : ne jamais les convertir en nombre.
    const value = rawValue === '' ? undefined : rawValue;
    setSelection(value);
    if (!value) {
      setCard(null);
      return;
    }
    loadCard(isParent ? { student: value } : { enrollment: value });
  }

  function reload() {
    loadCard(
      isStudent
        ? {}
        : isParent
          ? { student: selection }
          : { enrollment: selection },
    );
  }

  return (
    <div>
      <PageHeader
        title="Carte étudiante"
        description="Carte numérique avec QR vérifiable côté serveur. Les montants exacts ne sont communiqués qu'aux personnes autorisées."
        actions={
          card ? (
            <Button variant="secondary" onClick={reload}>
              <RefreshCw size={15} aria-hidden="true" />
              Actualiser
            </Button>
          ) : null
        }
      />

      {!isStudent ? (
        <Card className="mb-4">
          <CardContent className="space-y-3">
            {!isParent ? (
              <Field
                label="Rechercher une inscription"
                htmlFor="card-search"
                hint="Filtre les inscriptions validées proposées ci-dessous."
              >
                <Input
                  id="card-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Nom de l'étudiant ou référence…"
                />
              </Field>
            ) : null}
            <Field
              label={isParent ? 'Votre enfant' : 'Inscription validée'}
              htmlFor="card-selection"
              hint={options.length === 0 ? 'Aucun résultat.' : undefined}
            >
              <Select
                id="card-selection"
                value={selection ?? ''}
                onChange={(event) => handleChange(event.target.value)}
                className="max-w-xl"
              >
                <option value="">
                  {isParent
                    ? 'Sélectionnez un enfant…'
                    : 'Sélectionnez une inscription…'}
                </option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <Card>
          <LoadingState label="Chargement de la carte…" />
        </Card>
      ) : error ? (
        <Card>
          <ErrorState
            message={error}
            onRetry={isStudent || selection !== undefined ? reload : undefined}
          />
        </Card>
      ) : card ? (
        <CardView card={card} />
      ) : (
        <Card>
          <EmptyState
            icon={CreditCard}
            title={
              isStudent
                ? 'Aucune carte disponible'
                : 'Aucune carte sélectionnée'
            }
            description={
              isStudent
                ? "La carte sera disponible après validation de l'inscription."
                : isParent
                  ? 'Sélectionnez un enfant pour afficher sa carte.'
                  : 'Sélectionnez une inscription validée pour afficher la carte.'
            }
          />
        </Card>
      )}
    </div>
  );
}
