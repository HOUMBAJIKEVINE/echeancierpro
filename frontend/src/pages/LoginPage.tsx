import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, ShieldCheck } from 'lucide-react';

import { message } from '../api/notify';
import type { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import Button from '../components/ui/Button';
import { Field, Input } from '../components/ui/Field';

const DEMO_ACCOUNTS = [
  'superadmin@demo.echeancierpro.local',
  'directeur@demo.echeancierpro.local',
  'comptable@demo.echeancierpro.local',
  'scolarite@demo.echeancierpro.local',
  'parent@demo.echeancierpro.local',
  'etudiant@demo.echeancierpro.local',
];

/** Formulaire de connexion. */
interface LoginForm {
  email: string;
  password: string;
}

/** Erreurs de validation par champ. */
type LoginErrors = Partial<Record<keyof LoginForm, string>>;

/** État `location.state` : route d'origine avant redirection. */
interface LocationState {
  from?: { pathname?: string };
}

/** Récupère la destination d'origine (défaut : tableau de bord). */
function routeFrom(state: unknown): string {
  return (state as LocationState | null)?.from?.pathname || '/';
}

/**
 * Page de connexion : carte centrée sur fond clair, marque navy +
 * accent orange, rappel des comptes de démonstration.
 */
export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [values, setValues] = useState<LoginForm>({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState<LoginErrors>({});

  if (user) {
    return <Navigate to={routeFrom(location.state)} replace />;
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const { name, value } = event.target;
    const field = name as keyof LoginForm;
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const errors: LoginErrors = {};
    if (!values.email.trim()) {
      errors.email = 'Adresse e-mail obligatoire.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      errors.email = 'Adresse e-mail invalide.';
    }
    if (!values.password) errors.password = 'Mot de passe obligatoire.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setLoading(true);
    setError(null);
    try {
      await login(values.email.trim(), values.password);
      navigate(routeFrom(location.state), { replace: true });
      message.success('Connexion réussie.');
    } catch (err) {
      setError((err as ApiError).apiDetail || 'Connexion impossible.');
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(email: string) {
    setValues({ email, password: 'Demo-Prov-2026!' });
    setFieldErrors({});
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        {/* Marque */}
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-night-900 text-lg font-bold text-white">
            E
          </span>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-ink-950">
              ÉchéancierPro
            </h1>
            <p className="text-xs text-ink-500">
              Suivi et traçabilité des paiements de scolarité
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-ink-200 bg-surface p-6 shadow-[0_1px_2px_rgba(11,23,48,0.04)]">
          <h2 className="text-base font-semibold text-ink-950">
            Connexion à votre espace
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            Utilisez votre adresse e-mail professionnelle.
          </p>

          {error ? (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-[#f3b7b7] bg-[#fdecec] px-3 py-2.5 text-sm font-medium text-[#b91c1c] dark:border-[#5c2626] dark:bg-[#3a1717] dark:text-[#f87171]"
            >
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
            <Field label="E-mail" htmlFor="email" required error={fieldErrors.email}>
              <div className="relative">
                <Mail
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <Input
                  id="email"
                  name="email"
                  type="email"
                  value={values.email}
                  onChange={handleChange}
                  placeholder="prenom.nom@etablissement.bj"
                  autoComplete="username"
                  invalid={Boolean(fieldErrors.email)}
                  className="pl-9"
                />
              </div>
            </Field>

            <Field
              label="Mot de passe"
              htmlFor="password"
              required
              error={fieldErrors.password}
            >
              <div className="relative">
                <Lock
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <Input
                  id="password"
                  name="password"
                  type="password"
                  value={values.password}
                  onChange={handleChange}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  invalid={Boolean(fieldErrors.password)}
                  className="pl-9"
                />
              </div>
            </Field>

            <Button type="submit" loading={loading} size="lg" className="w-full">
              Se connecter
            </Button>
          </form>
        </div>

        {/* Comptes de démonstration (jeu seed_demo) */}
        <div className="mt-4 rounded-xl border border-ink-200 bg-surface p-4 shadow-[0_1px_2px_rgba(11,23,48,0.04)]">
          <p className="flex items-center gap-2 text-xs font-medium text-ink-700">
            <ShieldCheck size={14} className="shrink-0 text-brand-600" />
            Jeu de données de démonstration (mot de passe : Demo-Prov-2026!)
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {DEMO_ACCOUNTS.map((email) => (
              <button
                key={email}
                type="button"
                onClick={() => fillDemo(email)}
                className="rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-medium text-ink-500 transition-colors hover:border-brand-500 hover:bg-tint-orange hover:text-tint-orange-fg"
              >
                {email.split('@')[0]}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-ink-400">
          ÉchéancierPro — aucun encaissement en ligne : les paiements sont
          enregistrés et validés par le personnel autorisé.
        </p>
      </div>
    </div>
  );
}
