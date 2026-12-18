import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';

import type { Role } from './api/types';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import ErrorBoundary from './components/ErrorBoundary';
import ProtectedRoute from './components/ProtectedRoute';
import { LoadingState } from './components/ui/States';
import AppLayout from './layout/AppLayout';

/* Chargement paresseux des pages : chaque route est découpée en son
 * propre chunk (le bundle initial ne contient que le socle + accueil). */
const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const DirectorDashboard = lazy(
  () => import('./pages/dashboards/DirectorDashboard'),
);
const AccountantDashboard = lazy(
  () => import('./pages/dashboards/AccountantDashboard'),
);
const AdminDashboard = lazy(() => import('./pages/dashboards/AdminDashboard'));
const ParentDashboard = lazy(
  () => import('./pages/dashboards/ParentDashboard'),
);
const ScolariteDashboard = lazy(
  () => import('./pages/dashboards/ScolariteDashboard'),
);
const StudentDashboard = lazy(
  () => import('./pages/dashboards/StudentDashboard'),
);
const StudentsPage = lazy(() => import('./pages/StudentsPage'));
const ImportPage = lazy(() => import('./pages/ImportPage'));
const ParentsPage = lazy(() => import('./pages/ParentsPage'));
const EnrollmentsPage = lazy(() => import('./pages/EnrollmentsPage'));
const FeesPage = lazy(() => import('./pages/FeesPage'));
const PaymentsPage = lazy(() => import('./pages/PaymentsPage'));
const SchedulesPage = lazy(() => import('./pages/SchedulesPage'));
const CardPage = lazy(() => import('./pages/CardPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AcademicPage = lazy(() => import('./pages/AcademicPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const AuditPage = lazy(() => import('./pages/AuditPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));

const FINANCE_ROLES: Role[] = ['SUPERADMIN', 'DIRECTEUR', 'COMPTABLE'];
const STUDENT_ROLES: Role[] = ['SUPERADMIN', 'SCOLARITE'];
const FEES_ROLES: Role[] = [
  'SUPERADMIN',
  'DIRECTEUR',
  'COMPTABLE',
  'PARENT',
  'ETUDIANT',
];
const ACADEMIC_ROLES: Role[] = ['SUPERADMIN', 'DIRECTEUR', 'SCOLARITE'];
const AUDIT_ROLES: Role[] = ['SUPERADMIN', 'DIRECTEUR'];

/** Écran de chargement affiché pendant le téléchargement d'un chunk. */
function RouteFallback() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-canvas"
      aria-live="polite"
    >
      <LoadingState label="Chargement de la page…" />
    </div>
  );
}

function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <p className="text-5xl font-semibold text-brand-500">404</p>
      <h1 className="mt-3 text-lg font-semibold text-ink-950">
        Page introuvable
      </h1>
      <p className="mt-1 text-sm text-ink-500">
        Cette adresse ne correspond à aucune section de l'application.
      </p>
      <Link
        to="/"
        className="mt-5 rounded-md bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600"
      >
        Retour au tableau de bord
      </Link>
    </div>
  );
}

/**
 * Routeur de rôle sur `/` : chaque rôle mène à son propre espace.
 * DIRECTEUR → pilotage analytique ; COMPTABLE → espace financier ;
 * SUPERADMIN → console d'administration ; PARENT → espace famille ;
 * SCOLARITE → pilotage des dossiers et inscriptions ; ETUDIANT →
 * espace personnel. `DashboardPage` reste le repli générique.
 */
function HomeDashboard() {
  const { user } = useAuth();

  if (user?.role === 'DIRECTEUR') return <DirectorDashboard />;
  if (user?.role === 'COMPTABLE') return <AccountantDashboard />;
  if (user?.role === 'SUPERADMIN') return <AdminDashboard />;
  if (user?.role === 'PARENT') return <ParentDashboard />;
  if (user?.role === 'SCOLARITE') return <ScolariteDashboard />;
  if (user?.role === 'ETUDIANT') return <StudentDashboard />;
  return <DashboardPage />;
}

/**
 * Routage de l'application : chaque section déclare les rôles admis
 * (double barrière — le serveur revérifie à chaque requête).
 */
function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      {/* Sections ouvertes à tous les rôles */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomeDashboard />} />
          <Route path="/etudiants" element={<StudentsPage />} />
          <Route path="/inscriptions" element={<EnrollmentsPage />} />
          <Route path="/echanciers" element={<SchedulesPage />} />
          <Route path="/carte" element={<CardPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
        </Route>
      </Route>

      {/* Frais & paiements */}
      <Route element={<ProtectedRoute roles={FEES_ROLES} />}>
        <Route element={<AppLayout />}>
          <Route path="/frais" element={<FeesPage />} />
          <Route path="/paiements" element={<PaymentsPage />} />
        </Route>
      </Route>

      {/* Gestion des dossiers */}
      <Route element={<ProtectedRoute roles={STUDENT_ROLES} />}>
        <Route element={<AppLayout />}>
          <Route path="/parents" element={<ParentsPage />} />
          <Route path="/etudiants/import" element={<ImportPage />} />
        </Route>
      </Route>

      {/* Rapports financiers */}
      <Route element={<ProtectedRoute roles={FINANCE_ROLES} />}>
        <Route element={<AppLayout />}>
          <Route path="/rapports" element={<ReportsPage />} />
        </Route>
      </Route>

      {/* Référentiel académique */}
      <Route element={<ProtectedRoute roles={ACADEMIC_ROLES} />}>
        <Route element={<AppLayout />}>
          <Route path="/academique" element={<AcademicPage />} />
        </Route>
      </Route>

      {/* Comptes et audit */}
      <Route element={<ProtectedRoute roles={['SUPERADMIN']} />}>
        <Route element={<AppLayout />}>
          <Route path="/utilisateurs" element={<UsersPage />} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute roles={AUDIT_ROLES} />}>
        <Route element={<AppLayout />}>
          <Route path="/audit" element={<AuditPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

/**
 * Client TanStack Query : cache partagé des dashboards (retries
 * sobres, pas de refetch inutile au focus pour un outil interne).
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30 * 1000,
    },
  },
});

/** Notifications Sonner pilotées par le mode clair/sombre. */
function ThemedApp() {
  const { mode } = useTheme();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <ErrorBoundary>
            <Suspense fallback={<RouteFallback />}>
              <AppRoutes />
            </Suspense>
          </ErrorBoundary>
        </BrowserRouter>
      </AuthProvider>
      <Toaster
        position="top-right"
        theme={mode}
        richColors
        toastOptions={{ duration: 4000 }}
      />
    </QueryClientProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ThemedApp />
    </ThemeProvider>
  );
}
