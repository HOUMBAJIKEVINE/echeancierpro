import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { Loader2, ShieldOff } from 'lucide-react';

import { useAuth } from '../auth/AuthContext';
import type { Role } from '../api/types';

/** Écran plein cadre pendant la restauration de la session. */
function FullScreenLoader() {
  return (
    <div className="flex h-full items-center justify-center bg-canvas">
      <Loader2
        size={28}
        className="animate-spin text-brand-500"
        aria-label="Chargement de la session"
      />
    </div>
  );
}

/** Refus d'accès : le rôle n'est pas autorisé sur cette section. */
function AccessDenied({ role }: { role: Role }) {
  return (
    <div className="flex h-full items-center justify-center bg-canvas px-4">
      <div className="max-w-md text-center">
        <span className="mx-auto inline-flex rounded-full bg-brand-50 p-4 text-brand-600">
          <ShieldOff size={32} aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-ink-950">
          Accès non autorisé
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Votre profil ({role}) n’a pas accès à cette section. Les
          autorisations sont toujours vérifiées côté serveur.
        </p>
        <Link
          to="/"
          className="mt-5 inline-block rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Retour au tableau de bord
        </Link>
      </div>
    </div>
  );
}

/** Props de la garde de route. */
interface ProtectedRouteProps {
  /** Rôles autorisés sur cette section (optionnel). */
  roles?: Role[];
}

/**
 * Garde de route : session obligatoire, rôle optionnel.
 * Sans rôle, redirige vers la connexion en mémorisant la destination.
 */
export default function ProtectedRoute({ roles }: ProtectedRouteProps) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullScreenLoader />;

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (roles && !roles.includes(user.role)) {
    return <AccessDenied role={user.role} />;
  }

  return <Outlet />;
}
