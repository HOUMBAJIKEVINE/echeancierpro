import { toast } from 'sonner';

/**
 * Façade de notifications (Sonner).
 *
 * API volontairement proche de l'ancienne bibliothèque `message` pour un
 * remplacement mécanique : `message.success('…')`, `message.error('…')`, etc.
 * Les toasts suivent le thème clair/sombre via le `<Toaster>` monté dans App.
 */
export const message = {
  success: (content: string) => toast.success(content),
  error: (content: string) => toast.error(content),
  warning: (content: string) => toast.warning(content),
  info: (content: string) => toast.info(content),
  loading: (content: string) => toast.loading(content),
  dismiss: (id?: string | number) => toast.dismiss(id),
};
