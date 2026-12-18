import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronsLeft,
  ChevronsRight,
  KeyRound,
  LogOut,
  Menu as MenuIcon,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';

import api from '../api/client';
import { useAuth, ROLE_LABELS } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import ChangePasswordModal from '../components/ChangePasswordModal';
import QuickSearch from '../components/QuickSearch';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import { cn } from '../lib/cn';
import { menuForRole } from './menu';

const SIDEBAR_KEY = 'echeancierpro.sidebar.collapsed';

/** Props du lien de navigation (état React Router). */
interface NavLinkState {
  isActive: boolean;
  isPending?: boolean;
  isTransitioning?: boolean;
}

/**
 * Coque applicative :
 * - sidebar navy rétractable (prefs persistées) + drawer mobile ;
 * - en-tête : fil d'Ariane, recherche rapide (Ctrl+K), thème, compte ;
 * - contenu des routes filles.
 */
export default function AppLayout() {
  const { user, logout } = useAuth();
  const { mode, toggle: toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [unread, setUnread] = useState(0);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Compteur de notifications non lues (actualisé toutes les minutes).
  useEffect(() => {
    let alive = true;

    async function fetchUnread() {
      try {
        const { data } = await api.get<{ unread?: number }>(
          '/notifications/unread_count/',
        );
        if (alive) setUnread(data.unread || 0);
      } catch {
        // silencieux : le compteur est un confort d'affichage
      }
    }

    fetchUnread();
    const timer = setInterval(fetchUnread, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  // Raccourci clavier global : Ctrl/Cmd + K ouvre la recherche rapide.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        /* stockage indisponible : la préférence vaut pour la session */
      }
      return next;
    });
  }, []);

  // ProtectedRoute garantit une session sur cette route (garde défensive).
  if (!user) return null;
  // Copie locale : TypeScript ne conserve pas le « non-null » dans les
  // fonctions imbriquées déclarées plus bas (hoisting).
  const currentUser = user;

  const items = menuForRole(currentUser.role);

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  const sidebarWidth = collapsed ? 'lg:w-20' : 'lg:w-64';

  const navLinkClass = ({ isActive }: NavLinkState) =>
    cn(
      'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
      collapsed && 'lg:justify-center lg:px-0',
      isActive
        ? 'bg-white/10 text-white'
        : 'text-white/65 hover:bg-white/5 hover:text-white',
    );

  const navIconClass = ({ isActive }: NavLinkState) =>
    cn(
      'shrink-0 transition-colors',
      isActive ? 'text-brand-500' : 'text-white/50 group-hover:text-white/80',
    );

  function renderNav(onNavigate?: () => void) {
    return (
      <ul className="space-y-1">
        {items.map((item) => {
          const Icon = item.icon;
          const label = item.labelByRole?.[currentUser.role] || item.label;
          return (
            <li key={item.key}>
              <NavLink
                to={item.path}
                end={item.path === '/'}
                onClick={onNavigate}
                title={collapsed ? label : undefined}
                className={navLinkClass}
              >
                {(state: NavLinkState) => (
                  <>
                    <Icon size={17} className={navIconClass(state)} />
                    <span className={cn('truncate', collapsed && 'lg:hidden')}>
                      {label}
                    </span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    );
  }

  const sidebarInner = (
    <>
      <div
        className={cn(
          'flex h-16 items-center gap-3 border-b border-white/10 px-4',
          collapsed && 'lg:justify-center lg:px-0',
        )}
      >
        <NavLink to="/" className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500 text-base font-bold text-night-900">
            E
          </span>
          <span className={cn('min-w-0', collapsed && 'lg:hidden')}>
            <span className="block truncate text-sm font-semibold text-white">
              ÉchéancierPro
            </span>
            <span className="block truncate text-[11px] text-white/50">
              Suivi de scolarité
            </span>
          </span>
        </NavLink>
        <button
          type="button"
          aria-label="Fermer le menu"
          className="ml-auto rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <X size={18} />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {renderNav(() => setMobileOpen(false))}
      </nav>

      <div
        className={cn(
          'border-t border-white/10 px-4 py-3',
          collapsed && 'lg:hidden',
        )}
      >
        <p className="text-[11px] leading-relaxed text-white/60">
          Aucun encaissement en ligne — les paiements sont enregistrés et
          validés par le personnel autorisé.
        </p>
      </div>
    </>
  );

  return (
    <div className="min-h-full bg-canvas">
      {/* --- Sidebar desktop (navy, rétractable) ---------------------- */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-white/10',
          'bg-night-900 transition-[width] duration-200 ease-out lg:flex',
          sidebarWidth,
        )}
      >
        {sidebarInner}
      </aside>

      {/* --- Drawer mobile ------------------------------------------- */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-30 bg-night-900/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      ) : null}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/10',
          'bg-night-900 transition-transform duration-200 lg:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        {sidebarInner}
      </aside>

      {/* --- Contenu -------------------------------------------------- */}
      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-200 ease-out',
          collapsed ? 'lg:pl-20' : 'lg:pl-64',
        )}
      >
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-ink-200 bg-surface/95 px-4 backdrop-blur sm:gap-3 sm:px-6">
          <button
            type="button"
            aria-label="Ouvrir le menu"
            className="rounded-lg p-2 text-ink-700 hover:bg-ink-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <MenuIcon size={20} />
          </button>

          <button
            type="button"
            aria-label={collapsed ? 'Déplier la barre latérale' : 'Replier la barre latérale'}
            onClick={toggleCollapsed}
            className="hidden rounded-lg p-2 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900 lg:block"
          >
            {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
          </button>

          <div className="hidden min-w-0 flex-1 md:block">
            <Breadcrumbs />
          </div>

          {/* Recherche rapide (Ctrl+K) */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="ml-auto flex h-9 items-center gap-2 rounded-lg border border-ink-200 bg-ink-50 px-3 text-sm text-ink-600 transition-colors hover:border-ink-400 hover:text-ink-700 md:ml-0"
          >
            <Search size={15} aria-hidden="true" />
            {/* Nom accessible sur mobile, où le libellé visible est masqué. */}
            <span className="sr-only">Recherche rapide</span>
            <span className="hidden lg:inline">Rechercher…</span>
            <kbd className="hidden rounded border border-ink-200 bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-600 lg:inline">
              Ctrl K
            </kbd>
          </button>

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                mode === 'dark'
                  ? 'Passer en mode clair'
                  : 'Passer en mode sombre'
              }
              title={
                mode === 'dark'
                  ? 'Passer en mode clair'
                  : 'Passer en mode sombre'
              }
              className="rounded-lg p-2 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900"
            >
              {mode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            <NavLink
              to="/notifications"
              aria-label={
                unread > 0
                  ? `Notifications (${unread} non lues)`
                  : 'Notifications'
              }
              className="relative rounded-lg p-2 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900"
            >
              <Bell size={19} />
              {unread > 0 ? (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-none text-night-900">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </NavLink>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-ink-100"
                >
                  {/* Nom accessible riche même en mobile (nom visible
                      limité à l'initiale sous sm:). */}
                  <span className="sr-only">Menu du compte</span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-night-900">
                    {(user.first_name || user.email)[0].toUpperCase()}
                  </span>
                  <span className="hidden text-left sm:block">
                    <span className="block text-sm font-medium leading-4 text-ink-900">
                      {user.first_name || user.email}
                    </span>
                    <span className="block text-[11px] leading-4 text-ink-600">
                      {ROLE_LABELS[user.role]}
                    </span>
                  </span>
                </button>
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={8}
                  className="z-50 min-w-60 overflow-hidden rounded-xl border border-ink-200 bg-surface p-1.5 shadow-xl"
                >
                  <DropdownMenu.Label className="px-2.5 py-2">
                    <p className="text-sm font-semibold text-ink-950">
                      {user.first_name} {user.last_name}
                    </p>
                    <p className="truncate text-xs text-ink-500">
                      {user.email}
                    </p>
                    <p className="mt-1 text-xs font-medium text-brand-600">
                      {ROLE_LABELS[user.role]}
                    </p>
                  </DropdownMenu.Label>
                  <DropdownMenu.Separator className="my-1 h-px bg-ink-200" />
                  <DropdownMenu.Item
                    onSelect={() => setPwdOpen(true)}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-700 outline-none data-[highlighted]:bg-ink-100 data-[highlighted]:text-ink-950"
                  >
                    <KeyRound size={15} className="text-ink-400" />
                    Changer le mot de passe
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={handleLogout}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-danger outline-none data-[highlighted]:bg-[#fdecec] data-[highlighted]:text-danger-text dark:data-[highlighted]:bg-[#3a1717]"
                  >
                    <LogOut size={15} />
                    Se déconnecter
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>

      <QuickSearch open={searchOpen} onOpenChange={setSearchOpen} />
      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} />
    </div>
  );
}
