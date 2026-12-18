import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthUser, Role } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import ProtectedRoute from './ProtectedRoute';

vi.mock('../auth/AuthContext', () => ({
  useAuth: vi.fn(),
}));

function userWithRole(role: Role): AuthUser {
  return {
    id: 'user-1',
    email: `${role.toLowerCase()}@demo.local`,
    first_name: 'Test',
    last_name: 'Utilisateur',
    role,
  };
}

function mockAuth(user: AuthUser | null, loading = false) {
  vi.mocked(useAuth).mockReturnValue({
    user,
    loading,
    login: vi.fn(),
    logout: vi.fn(),
    hasRole: (...roles: Role[]) => Boolean(user && roles.includes(user.role)),
    isAuthenticated: Boolean(user),
  });
}

function renderProtected(roles?: Role[]) {
  return render(
    <MemoryRouter initialEntries={['/prive']}>
      <Routes>
        <Route path="/login" element={<p>Page de connexion</p>} />
        <Route element={<ProtectedRoute roles={roles} />}>
          <Route path="/prive" element={<p>Contenu protégé</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirige un visiteur non connecté vers la connexion', () => {
    mockAuth(null);
    renderProtected();

    expect(screen.getByText('Page de connexion')).toBeInTheDocument();
    expect(screen.queryByText('Contenu protégé')).not.toBeInTheDocument();
  });

  it('affiche un chargement pendant la restauration de la session', () => {
    mockAuth(null, true);
    renderProtected();

    expect(
      screen.getByLabelText('Chargement de la session'),
    ).toBeInTheDocument();
  });

  it('laisse passer un rôle autorisé', () => {
    mockAuth(userWithRole('DIRECTEUR'));
    renderProtected(['DIRECTEUR', 'SUPERADMIN']);

    expect(screen.getByText('Contenu protégé')).toBeInTheDocument();
  });

  it('refuse un rôle non autorisé sans afficher le contenu', () => {
    mockAuth(userWithRole('ETUDIANT'));
    renderProtected(['SUPERADMIN']);

    expect(screen.getByText('Accès non autorisé')).toBeInTheDocument();
    expect(screen.getByText(/Votre profil \(ETUDIANT\)/)).toBeInTheDocument();
    expect(screen.queryByText('Contenu protégé')).not.toBeInTheDocument();
  });
});
