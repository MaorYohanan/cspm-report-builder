import { useId, useRef, useState } from 'react';
import { useDataMode } from '../../api/dataMode';
import { MOCK_WRONG_PASSWORD, useAccount } from '../../data';
import { useI18n } from '../../i18n';
import { Banner } from '../../kit/data';
import { Button, Checkbox, Field } from '../../kit/forms';
import { Dialog, toast } from '../../kit/overlays';
import { PASSWORD_MIN_LENGTH } from '../../lib/password';
import { checkPasswordForm, clearPasswordError, passwordErrorsFromApi, type PasswordErrors, type PasswordField, type PasswordMessage } from './model';
import { PasswordInput } from './PasswordInput';

export interface ChangePasswordDialogProps {
  open: boolean;
  onClose: () => void;
  /** The user already has a password: the current one is asked for. false = a Google-only account ADDS a password (no current one exists). */
  hasPassword: boolean;
  /** The signed-in e-mail, for the client-side "not the e-mail" checks (the server checks again). */
  email: string | null;
}

/** Profile menu "Change password": current (only when the user has one), new, repeat. Mounted only while open, so every opening starts empty. */
export function ChangePasswordDialog(props: ChangePasswordDialogProps) {
  return props.open ? <Inner {...props} /> : null;
}

function Inner({ onClose, hasPassword, email }: ChangePasswordDialogProps) {
  const { t } = useI18n();
  const mode = useDataMode();
  const { changePassword } = useAccount();
  const formId = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reveal, setReveal] = useState(false);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [saving, setSaving] = useState(false);

  const text = (m: PasswordMessage | undefined) => (m ? t(m.key, m.params) : undefined);
  const edit = (setter: (v: string) => void, field: PasswordField) => (value: string) => {
    setter(value);
    setErrors((prev) => clearPasswordError(prev, field));
  };

  const submit = async () => {
    if (saving) return;
    const found = checkPasswordForm({ current, next, confirm, email, needsCurrent: hasPassword });
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      await changePassword({ current: hasPassword ? current : '', next });
      toast.success(t(hasPassword ? 'scr.password.change.toast' : 'scr.password.change.toastAdd'));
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
      title={t(hasPassword ? 'scr.password.change.title' : 'scr.password.change.titleAdd')}
      {...(hasPassword ? {} : { description: t('scr.password.change.addBody') })}
      initialFocusRef={firstRef}
      footer={
        <>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            {t(hasPassword ? 'scr.password.change.submit' : 'scr.password.change.submitAdd')}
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
        {/* Lets a password manager tie the new password to the account. */}
        {email && <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />}
        {errors.form && <Banner tone="danger">{text(errors.form)}</Banner>}
        {hasPassword && (
          <Field label={t('scr.password.change.current')} error={text(errors.currentPassword)} {...(mode === 'mock' ? { hint: t('scr.password.change.demoHint', { wrong: MOCK_WRONG_PASSWORD }) } : {})}>
            <PasswordInput ref={firstRef} autoComplete="current-password" reveal={reveal} value={current} onChange={(e) => edit(setCurrent, 'currentPassword')(e.target.value)} />
          </Field>
        )}
        <Field label={t('scr.password.change.new')} hint={t('scr.password.hint', { min: PASSWORD_MIN_LENGTH })} error={text(errors.newPassword)}>
          <PasswordInput {...(hasPassword ? {} : { ref: firstRef })} autoComplete="new-password" reveal={reveal} value={next} onChange={(e) => edit(setNext, 'newPassword')(e.target.value)} />
        </Field>
        <Field label={t('scr.password.change.confirm')} error={text(errors.confirm)}>
          <PasswordInput autoComplete="new-password" reveal={reveal} value={confirm} onChange={(e) => edit(setConfirm, 'confirm')(e.target.value)} />
        </Field>
        <Checkbox label={t('scr.password.show')} checked={reveal} onCheckedChange={setReveal} />
      </form>
    </Dialog>
  );
}
