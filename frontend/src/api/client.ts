import axios, { type AxiosResponse } from 'axios';

import type { AuthUser } from './types';

/**
 * Client API ÉchéancierPro.
 *
 * - baseURL : proxy Vite `/api/v1` (voir vite.config.js) ;
 * - stockage des jetons JWT dans localStorage ;
 * - rafraîchissement automatique de l'accès sur 401 (une seule fois) ;
 * - erreurs normalisées : `error.apiDetail` + `error.apiCode` extraits de
 *   l'enveloppe serveur `{"error": {"code", "detail", "field"}}`.
 */

const ACCESS_KEY = 'echeancierpro.access';
const REFRESH_KEY = 'echeancierpro.refresh';

/** Jetons JWT renvoyés par le serveur. */
export interface TokenPair {
  access?: string;
  refresh?: string;
}

/** Réponse du endpoint de connexion. */
export interface LoginResponse extends TokenPair {
  user?: AuthUser;
}

/**
 * Erreur API normalisée : le client attache `apiCode`, `apiDetail` et
 * `apiField` à l'erreur Axios d'origine pour un affichage uniforme.
 */
export interface ApiError extends Error {
  apiCode?: string;
  apiDetail?: string;
  apiField?: string;
  response?: AxiosResponse;
}

/** Liste paginée DRF normalisée : toujours `{count, results}`. */
export interface PaginatedList<T> {
  count: number;
  results: T[];
  next?: string | null;
  previous?: string | null;
}

/**
 * Révoque le refresh token côté serveur (blacklist JWT).
 * Best-effort : un échec réseau ou un jeton déjà expiré ne doit jamais
 * empêcher la déconnexion locale.
 */
export async function logoutRequest(): Promise<void> {
  const refresh = getRefreshToken();
  const access = getAccessToken();
  if (!refresh || !access) return;
  try {
    await axios.post(
      '/api/v1/auth/logout/',
      { refresh },
      { headers: { Authorization: `Bearer ${access}` } },
    );
  } catch {
    /* déconnexion locale garantie par l'appelant */
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setTokens({ access, refresh }: TokenPair): void {
  if (access) localStorage.setItem(ACCESS_KEY, access);
  if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export function hasTokens(): boolean {
  return Boolean(getAccessToken());
}

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 30000,
});

// --- Ajout du jeton d'accès sur chaque requête -------------------------
api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// --- Extraction de l'erreur serveur + refresh sur 401 ------------------
function normalizeError(error: unknown): ApiError {
  const axiosError = error as ApiError & {
    response?: { data?: Record<string, unknown> };
  };
  const data = axiosError.response?.data;
  const envelope = data?.error as
    | { code?: string; detail?: string; field?: string }
    | undefined;

  if (envelope) {
    axiosError.apiCode = envelope.code;
    axiosError.apiDetail = envelope.detail;
    axiosError.apiField = envelope.field;
  } else if (data && 'detail' in data) {
    // Validation DRF standard : message direct ou structure de champs.
    axiosError.apiDetail =
      typeof data.detail === 'string' ? data.detail : 'Données invalides.';
  } else if (data) {
    const first = Object.values(data)[0];
    axiosError.apiDetail = Array.isArray(first)
      ? String(first[0])
      : 'Erreur serveur.';
  } else {
    axiosError.apiDetail = 'Serveur injoignable.';
  }
  return axiosError;
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = getRefreshToken();
  if (!refresh) return null;

  try {
    const { data } = await axios.post<{ access: string; refresh: string }>(
      '/api/v1/auth/refresh/',
      { refresh },
    );
    setTokens({ access: data.access, refresh: data.refresh });
    return data.access;
  } catch {
    clearTokens();
    return null;
  }
}

/** Config de requête portant le marqueur « déjà retentée » (refresh 401). */
interface RetriableConfig {
  _retried?: boolean;
  headers?: Record<string, unknown>;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config as (RetriableConfig & { url?: string }) | undefined;

    const isLogin = original?.url?.includes('/auth/login/');
    const status = (error as { response?: { status?: number } }).response?.status;

    if (
      status === 401 &&
      !isLogin &&
      !original?._retried &&
      getRefreshToken()
    ) {
      if (original) original._retried = true;
      const access = await refreshAccessToken();
      if (access && original) {
        original.headers = { ...original.headers, Authorization: `Bearer ${access}` };
        return api(original as never);
      }
      // Échec du rafraîchissement : déconnexion globale.
      window.dispatchEvent(new Event('echeancierpro:logout'));
    }

    return Promise.reject(normalizeError(error));
  },
);

/**
 * Déconnexion globale déclenchée par le client API.
 * Écouteur enregistré par `AuthContext`.
 */
export function onForcedLogout(handler: () => void): () => void {
  window.addEventListener('echeancierpro:logout', handler);
  return () => window.removeEventListener('echeancierpro:logout', handler);
}

export async function loginRequest(
  email: string,
  password: string,
): Promise<LoginResponse> {
  const { data } = await axios.post<LoginResponse>('/api/v1/auth/login/', {
    email,
    password,
  });
  setTokens(data);
  return data;
}

/**
 * Normalise une liste paginée DRF : renvoie toujours `{count, results}`.
 */
export function listOf<T>(payload: unknown): PaginatedList<T> {
  if (Array.isArray(payload)) {
    return { count: payload.length, results: payload as T[] };
  }
  const page = payload as Partial<PaginatedList<T>> | null | undefined;
  return {
    count: page?.count ?? 0,
    results: page?.results ?? [],
    next: page?.next ?? null,
    previous: page?.previous ?? null,
  };
}

export default api;
