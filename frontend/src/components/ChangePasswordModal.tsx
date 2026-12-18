import {
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent,
} from 'react';

import api, { type ApiError } from '../api/client';
import { message } from '../api/notify';
import Button from './ui/Button';
import { Dialog } from './ui/Dialog';
import { Field, Input } from './ui/Field';

const EMPTY_FORM = {
  current_password: '',
  new_password: '',
  confirm: '',
};

/** Formulaire de changement de mot de passe. */
type PasswordForm = typeof EMPTY_FORM;

/** Erreurs de validation par champ. */
type FormErrors = Partial<Record<keyof PasswordForm, string>>;

/** Props de la modale. */
interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
}

/** Changement du mot de passe du compte connecté. */
export default function ChangePasswordModal({
  open,
  onClose,
}: ChangePasswordModalProps) {
  const [form, setForm] = useState<PasswordForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setForm(EMPTY_FORM);
      setErrors({});
    }
  }, [open]);

  function update(event: ChangeEvent<HTMLInputElement>) {
    const { name, value } = event.target;
    const field = name as keyof PasswordForm;
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement> | MouseEvent<HTMLButtonElement>,
  ) {
    event.preventDefault();
    const next: FormErrors = {};
    if (!form.current_password) next.current_password = 'Champ obligatoire.';
    if (!form.new_password) next.new_password = 'Champ obligatoire.';
    else if (form.new_password.length < 8) {
      next.new_password = '8 caractères minimum.';
    }
    if (!form.confirm) next.confirm = 'Champ obligatoire.';
    else if (form.confirm !== form.new_password) {
      next.confirm = 'Les mots de passe diffèrent.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setLoading(true);
    try {
      await api.post('/accounts/change-password/', {
        current_password: form.current_password,
        new_password: form.new_password,
      });
      message.success('Mot de passe modifié.');
      onClose();
    } catch (error) {
      const detail = (error as ApiError).apiDetail;
      message.error(detail || 'Impossible de modifier le mot de passe.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
      title="Changer le mot de passe"
      description="Saisissez votre mot de passe actuel puis le nouveau."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Annuler
          </Button>
          <Button onClick={handleSubmit} loading={loading}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Field
          label="Mot de passe actuel"
          htmlFor="current_password"
          required
          error={errors.current_password}
        >
          <Input
            id="current_password"
            name="current_password"
            type="password"
            autoComplete="current-password"
            value={form.current_password}
            onChange={update}
            invalid={Boolean(errors.current_password)}
          />
        </Field>
        <Field
          label="Nouveau mot de passe"
          htmlFor="new_password"
          required
          error={errors.new_password}
        >
          <Input
            id="new_password"
            name="new_password"
            type="password"
            autoComplete="new-password"
            value={form.new_password}
            onChange={update}
            invalid={Boolean(errors.new_password)}
          />
        </Field>
        <Field
          label="Confirmer le nouveau mot de passe"
          htmlFor="confirm"
          required
          error={errors.confirm}
        >
          <Input
            id="confirm"
            name="confirm"
            type="password"
            autoComplete="new-password"
            value={form.confirm}
            onChange={update}
            invalid={Boolean(errors.confirm)}
          />
        </Field>
      </form>
    </Dialog>
  );
}
