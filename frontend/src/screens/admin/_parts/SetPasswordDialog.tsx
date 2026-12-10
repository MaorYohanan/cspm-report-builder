import { useId, useRef, useState } from 'react';
import type { UserLive } from '../../../api/domain';
import { useI18n } from '../../../i18n';
import { Banner } from '../../../kit/data';
import { Button, Checkbox, Field } from '../../../kit/forms';
import { Dialog, toast } from '../../../kit/overlays';
import { PASSWORD_MIN_LENGTH } from '../../../lib/password';
import { checkPasswordForm, clearPasswordError, PasswordInput, passwordErrorsFromApi, type PasswordErrors, type PasswordMessage } from '../../_shared-password';

export interface SetPasswordDialogProps {
  /** The user to set a temporary password for; null = closed. */
  user: Pick<UserLive, 'id' | 'email'> | null;
  onClose: () => void;
  /** `useUsers().actions.setPassword`: rejects with an ApiError (`newPassword` field for the policy codes). */
  onSubmit: (id: string, password: string) => Promise<void>;
}

/** Admin › Users: a TEMPORARY password for one user (new + repeat). Success: a toast saying the user must choose their own at the next sign-in. */
export function SetPasswordDialog({ user, onClose, onSubmit }: SetPasswordDialogProps) {
  return user ? <Inner key={user.id} user={user} onClose={onClose} onSubmit={onSubmit} /> : null;
}

function Inner({ user, onClose, onSubmit }: { user: Pick<UserLive, 'id' | 'email'>; onClose: () => void; onSubmit: SetPasswordDialogProps['onSubmit'] }) {
  const { t } = useI18n();
  const formId = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reveal, setReveal] = useState(false);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [saving, setSaving] = useState(false);

  const text = (m: PasswordMessage | undefined) => (m ? t(m.key, m.params) : undefined);
  const clear = (field: 'newPassword' | 'confirm') => setErrors((prev) => clearPasswordError(prev, field));

  const submit = async () => {
    if (saving) return;
    const found = checkPasswordForm({ next: password, confirm, email: user.email });
    setErrors(found);
    if (Object.keys(found).length > 0) {
      firstRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      await onSubmit(user.id, password);
      toast.success(t('scr.password.set.toast', { name: user.email }), { description: t('scr.password.set.toastHint') });
      onClose();
    } catch (e) {
      setErrors(passwordErrorsFromApi(e));
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(o) => !o && !saving && onClose()}
      title={t('scr.password.set.title', { name: user.email })}
      description={t('scr.password.set.body')}
      initialFocusRef={firstRef}
      footer={
        <>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            {t('scr.password.set.submit')}
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {errors.form && <Banner tone="danger">{text(errors.form)}</Banner>}
        <Field label={t('scr.password.set.new')} hint={t('scr.password.hint', { min: PASSWORD_MIN_LENGTH })} error={text(errors.newPassword)}>
          <PasswordInput
            ref={firstRef}
            autoComplete="new-password"
            reveal={reveal}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              clear('newPassword');
            }}
          />
        </Field>
        <Field label={t('scr.password.set.confirm')} error={text(errors.confirm)}>
          <PasswordInput
            autoComplete="new-password"
            reveal={reveal}
            value={confirm}
            onChange={(e) => {
              setConfirm(e.target.value);
              clear('confirm');
            }}
          />
        </Field>
        <Checkbox label={t('scr.password.show')} checked={reveal} onCheckedChange={setReveal} />
      </form>
    </Dialog>
  );
}
