import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';

import { useAuth } from '../../auth/AuthContext';
import { menuForRole } from '../../layout/menu';
import type { Role } from '../../api/types';

const EXTRA_LABELS: Record<string, string> = {
  '/etudiants/import': 'Import',
};

function labelForPath(path: string, role: Role): string | null {
  const item = menuForRole(role).find((i) => i.path === path);
  if (item) return item.labelByRole?.[role] || item.label;
  return EXTRA_LABELS[path] || null;
}

/** Fil d'Ariane. */
interface Crumb {
  path: string;
  label: string;
}

/**
 * Fil d'Ariane construit depuis la route courante et le menu du rôle.
 * Les chemins imbriqués montrent le parent (ex. Étudiants › Import).
 */
export default function Breadcrumbs() {
  const { pathname } = useLocation();
  const { user } = useAuth();

  if (!user || pathname === '/') return null;

  const segments = pathname.split('/').filter(Boolean);
  const crumbs: Crumb[] = [];

  // Parent immédiat s'il existe dans le menu (ex. /etudiants/import).
  if (segments.length > 1) {
    const parentPath = `/${segments.slice(0, -1).join('/')}`;
    const parentLabel = labelForPath(parentPath, user.role);
    if (parentLabel) crumbs.push({ path: parentPath, label: parentLabel });
  }

  const currentLabel = labelForPath(pathname, user.role);
  if (currentLabel) crumbs.push({ path: pathname, label: currentLabel });

  if (crumbs.length === 0) return null;

  return (
    <nav aria-label="Fil d'Ariane" className="min-w-0">
      <ol className="flex items-center gap-1.5 text-sm">
        <li>
          <Link
            to="/"
            aria-label="Accueil"
            className="rounded p-0.5 text-ink-400 transition-colors hover:text-brand-600"
          >
            <Home size={14} />
          </Link>
        </li>
        {crumbs.map((crumb, index) => (
          <li key={crumb.path} className="flex items-center gap-1.5">
            <ChevronRight size={13} className="shrink-0 text-ink-400" />
            {index === crumbs.length - 1 ? (
              <span
                aria-current="page"
                className="truncate font-medium text-ink-900"
              >
                {crumb.label}
              </span>
            ) : (
              <Link
                to={crumb.path}
                className="truncate text-ink-500 transition-colors hover:text-ink-900"
              >
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
