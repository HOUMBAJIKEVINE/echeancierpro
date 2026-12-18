import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

import Button from './ui/Button';

/** Props de la barrière d'erreur. */
interface ErrorBoundaryProps {
  children: ReactNode;
}

/** État mémorisé quand un rendu enfant échoue. */
interface ErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

/**
 * Barrière d'erreur React : intercepte les exceptions de rendu d'une
 * section pour afficher un écran d'erreur lisible et un bouton de
 * rechargement, au lieu de laisser une page blanche.
 */
export default class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message:
        error instanceof Error && error.message
          ? error.message
          : 'Erreur inattendue lors de l’affichage de la page.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Trace technique conservée dans la console pour le diagnostic.
    console.error('Erreur non gérée dans l’interface :', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="flex min-h-screen flex-col items-center justify-center bg-canvas px-6 text-center"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fdecec] text-[#b91c1c] dark:bg-[#3a1717] dark:text-[#f87171]">
          <AlertTriangle size={22} aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-ink-950">
          Une erreur inattendue est survenue
        </h1>
        <p className="mt-1 max-w-md text-sm text-ink-500">
          {this.state.message ||
            'Erreur inattendue lors de l’affichage de la page.'}
        </p>
        <Button
          variant="secondary"
          className="mt-5"
          onClick={() => window.location.reload()}
        >
          <RefreshCw size={15} aria-hidden="true" />
          Recharger la page
        </Button>
      </div>
    );
  }
}
