import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import api, {
  clearTokens,
  getAccessToken,
  loginRequest,
  logoutRequest,
  onForcedLogout,
} from '../api/client';
import type { AuthUser, Role } from '../api/types';

const AuthContext = createContext<AuthContextValue | null>(null);

export const ROLE_LABELS: Record<Role, string> = {
  SUPERADMIN: 'Super administrateur',
  DIRECTEUR: 'Directeur',
  COMPTABLE: 'Comptable',
  SCOLARITE: 'Scolarité',
  PARENT: 'Parent',
  ETUDIANT: 'Étudiant',
};

/** Valeur exposée par `useAuth()`. */
interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser | undefined>;
  logout: () => void;
  hasRole: (...roles: Role[]) => boolean;
  isAuthenticated: boolean;
}

/**
 * État d'authentification global : profil, connexion, déconnexion,
 * garde par rôle. L'autorisation reste toujours vérifiée côté serveur.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    // Le refresh token est révoqué côté serveur, puis les jetons locaux
    // sont effacés immédiatement (la requête est « fire-and-forget »).
    void logoutRequest();
    clearTokens();
    setUser(null);
  }, []);

  // Restauration de la session au chargement de l'application.
  useEffect(() => {
    let cancelled = false;

    async function restore() {
      if (!getAccessToken()) {
        setLoading(false);
        return;
      }
      try {
        const { data } = await api.get<AuthUser>('/accounts/me/');
        if (!cancelled) setUser(data);
      } catch {
        if (!cancelled) clearTokens();
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    restore();
    return () => {
      cancelled = true;
    };
  }, []);

  // Déconnexion forcée (refresh token invalide).
  useEffect(() => onForcedLogout(() => setUser(null)), []);

  const login = useCallback(async (email: string, password: string) => {
    const data = await loginRequest(email, password);
    setUser(data.user ?? null);
    return data.user;
  }, []);

  const hasRole = useCallback(
    (...roles: Role[]) => (user ? roles.includes(user.role) : false),
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      logout,
      hasRole,
      isAuthenticated: Boolean(user),
    }),
    [user, loading, login, logout, hasRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth doit être utilisé dans AuthProvider.');
  }
  return context;
}
