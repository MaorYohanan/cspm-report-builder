import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { Button } from '../forms/Button';
import { Field } from '../forms/Field';
import { KitIcon } from '../forms/icons';
import { Input } from '../forms/Input';
import { Textarea } from '../forms/Textarea';
import { Dialog } from './Dialog';
import { dialogSnapshot, settleDialog, subscribeDialogs, type DialogBlock, type DialogMessage, type DialogRequest } from './dialogStore';
import { useHostSlot } from './hostSlot';

function MessageView({ message }: { message?: DialogMessage }) {
  if (!message) return null;
  const blocks: readonly DialogBlock[] = typeof message === 'string' ? [message] : message;
  return (
    <div className="flex flex-col gap-2 text-ink">
      {blocks.map((b, i) =>
        typeof b === 'string' ? (
          <p key={i} dir="auto" className="whitespace-pre-line">
            {b}
          </p>
        ) : (
          <ul key={i} className="list-disc ps-5">
            {b.list.map((li, j) => (
              <li key={j} dir="auto">
                {li}
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

const ICON_TONE = {
  danger: 'bg-danger-tint text-danger',
  error: 'bg-danger-tint text-danger',
  warning: 'bg-warning-tint text-warning',
  success: 'bg-success-tint text-success',
  info: 'bg-info-tint text-info',
} as const;

function ToneIcon({ tone }: { tone: keyof typeof ICON_TONE }) {
  const name = tone === 'danger' || tone === 'warning' ? 'warning' : tone === 'error' ? 'error' : tone === 'success' ? 'success' : 'info';
  return (
    <span className={`grid size-10 shrink-0 place-items-center rounded-pill ${ICON_TONE[tone]}`}>
      <KitIcon name={name} size={20} />
    </span>
  );
}

function ConfirmView({ req }: { req: Extract<DialogRequest, { kind: 'confirm' }> }) {
  const { t } = useI18n();
  const { options: o } = req;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const finish = (v: boolean) => settleDialog(req, v);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.defaultPrevented) return;
    const target = e.target as HTMLElement;
    // Enter on a focused button/link keeps its native meaning (cancel stays cancel, an explicitly focused confirm confirms).
    if (target.closest('button, a, textarea')) return;
    e.preventDefault();
    if (!o.danger) finish(true); // danger dialogs never confirm implicitly
  };

  return (
    <Dialog
      open={!req.closing}
      onOpenChange={(open) => !open && finish(false)}
      role="alertdialog"
      size="sm"
      title={o.title}
      icon={<ToneIcon tone={o.danger ? 'danger' : 'warning'} />}
      initialFocusRef={o.danger ? cancelRef : confirmRef}
      restoreFocusTo={req.opener}
      onKeyDown={onKeyDown}
      footer={
        <>
          <Button ref={confirmRef} variant={o.danger ? 'danger' : 'primary'} onClick={() => finish(true)}>
            {o.confirmLabel ?? t('kit.overlays.confirm')}
          </Button>
          <Button ref={cancelRef} variant="secondary" onClick={() => finish(false)}>
            {o.cancelLabel ?? t('kit.overlays.cancel')}
          </Button>
        </>
      }
    >
      <MessageView message={o.message} />
    </Dialog>
  );
}

function AlertView({ req }: { req: Extract<DialogRequest, { kind: 'alert' }> }) {
  const { t } = useI18n();
  const { options: o } = req;
  const okRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={!req.closing}
      onOpenChange={(open) => !open && settleDialog(req)}
      role="alertdialog"
      size="sm"
      title={o.title}
      icon={<ToneIcon tone={o.tone ?? 'info'} />}
      initialFocusRef={okRef}
      restoreFocusTo={req.opener}
      footer={
        <Button ref={okRef} variant="primary" onClick={() => settleDialog(req)}>
          {o.okLabel ?? t('kit.overlays.ok')}
        </Button>
      }
    >
      <MessageView message={o.message} />
    </Dialog>
  );
}

function PromptView({ req }: { req: Extract<DialogRequest, { kind: 'prompt' }> }) {
  const { t } = useI18n();
  const { options: o } = req;
  const formId = useId();
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [value, setValue] = useState(o.defaultValue ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.select?.();
  }, []);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const v = value.trim();
    const problem = o.required && v === '' ? t('kit.overlays.prompt.required') : (o.validate?.(value) ?? null);
    if (problem) {
      setError(problem);
      inputRef.current?.focus();
      return;
    }
    settleDialog(req, value);
  };

  return (
    <Dialog
      open={!req.closing}
      onOpenChange={(open) => !open && settleDialog(req, null)}
      size="sm"
      title={o.title}
      initialFocusRef={inputRef}
      restoreFocusTo={req.opener}
      footer={
        <>
          <Button type="submit" form={formId} variant="primary">
            {o.confirmLabel ?? t('kit.overlays.confirm')}
          </Button>
          <Button variant="secondary" onClick={() => settleDialog(req, null)}>
            {o.cancelLabel ?? t('kit.overlays.cancel')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-3">
        <MessageView message={o.message} />
        <Field label={o.label} error={error} required={o.required}>
          {o.multiline ? (
            <Textarea
              ref={inputRef}
              dir="auto"
              value={value}
              placeholder={o.placeholder}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
          ) : (
            <Input
              ref={inputRef}
              dir="auto"
              value={value}
              placeholder={o.placeholder}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/** Mount once near the app root. Shows queued confirm/alert/prompt requests one at a time. */
export function DialogHost(): ReactNode {
  const active = useHostSlot('dialogs');
  const requests = useSyncExternalStore(subscribeDialogs, dialogSnapshot, dialogSnapshot);
  const head = requests[0];
  if (!active || !head) return null;
  if (head.kind === 'confirm') return <ConfirmView key={head.id} req={head} />;
  if (head.kind === 'alert') return <AlertView key={head.id} req={head} />;
  return <PromptView key={head.id} req={head} />;
}
