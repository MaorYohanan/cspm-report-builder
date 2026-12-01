import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, ProgressBar } from '../../../kit/data';
import { Button, FileDropZone, Input, Field } from '../../../kit/forms';
import { Dialog } from '../../../kit/overlays';
import { RESTORE_LIMITS } from '../../../mocks/ext-governance-admin';
import { GIcon } from '../../governance/_parts/common/GIcon';
import { Mono } from '../../governance/_parts/common/bits';
import { useFmt } from '../../governance/_parts/common/format';
import { useTimeouts } from '../../governance/_parts/common/hooks';
import { CONFIRM_WORD, RESTORE_STEPS, SAMPLE_FILES, checkBackupFile, confirmMatches, entityKey, restorePreview, type FileCheck } from './backup';

type Phase = 'idle' | 'checking' | 'ready' | 'restoring' | 'done' | 'failed';
const STEP_MS = 600;

/** A File with a given size (the demo samples are empty files that claim a size). */
function sampleFile(name: string, size: number): File {
  const f = new File([], name, { type: 'application/zip' });
  Object.defineProperty(f, 'size', { value: size });
  return f;
}

export function RestorePanel() {
  const { t, n } = useI18n();
  const fmt = useFmt();
  const navigate = useNavigate();
  const later = useTimeouts();
  const [files, setFiles] = useState<File[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [check, setCheck] = useState<FileCheck | null>(null);
  const [step, setStep] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [failStep, setFailStep] = useState<number | null>(null);

  const reset = () => {
    setFiles([]);
    setCheck(null);
    setPhase('idle');
    setStep(0);
  };

  const onFiles = (next: File[]) => {
    setFiles(next);
    const file = next[0];
    if (!file) return reset();
    setCheck(null);
    setPhase('checking');
    later(() => {
      setCheck(checkBackupFile(file.name, file.size));
      setPhase('ready');
    }, 700);
  };

  const startRestore = () => {
    setConfirmOpen(false);
    setPhase('restoring');
    setStep(0);
    const failIndex = check && check.ok && check.willFail ? 3 : -1;
    setFailStep(failIndex >= 0 ? failIndex : null);
    RESTORE_STEPS.forEach((_, i) => {
      later(() => {
        if (i === failIndex) {
          setStep(i);
          setPhase('failed');
          return;
        }
        if (failIndex >= 0 && i > failIndex) return;
        setStep(i);
        if (i === RESTORE_STEPS.length - 1) later(() => setPhase('done'), STEP_MS / 2);
      }, (i + 1) * STEP_MS);
    });
  };

  const valid = check?.ok === true && phase === 'ready';
  const busy = phase === 'restoring';
  const preview = check && check.ok ? restorePreview(check.counts) : [];
  const reasonText = (r: { reason: string; detail?: string }) => t(`scr.admin-backup.reject.${r.reason}` as MessageKey, { detail: r.detail ?? '', max: n(RESTORE_LIMITS.maxBytes / 1024 / 1024), files: n(RESTORE_LIMITS.maxFiles) });

  return (
    <section aria-labelledby="restore-title" className="flex flex-col gap-5 rounded-lg border border-danger-border bg-surface p-5 shadow-1">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-pill bg-danger-tint text-danger">
            <GIcon name="alert-triangle" size={20} />
          </span>
          <div>
            <h2 id="restore-title" className="text-lg font-semibold text-heading">
              {t('scr.admin-backup.restore.title')}
            </h2>
            <p className="text-sm text-muted">{t('scr.admin-backup.restore.subtitle')}</p>
          </div>
        </div>
        <Badge tone="danger" icon="alert-triangle">
          {t('scr.admin-backup.restore.destructive')}
        </Badge>
      </header>

      <Banner tone="warning" title={t('scr.admin-backup.restore.warnTitle')}>
        <ul className="mt-1 list-disc ps-5 text-sm">
          <li>{t('scr.admin-backup.restore.warn.replace')}</li>
          <li>{t('scr.admin-backup.restore.warn.sessions')}</li>
          <li>{t('scr.admin-backup.restore.warn.audit')}</li>
          <li>{t('scr.admin-backup.restore.warn.limits', { max: n(RESTORE_LIMITS.maxBytes / 1024 / 1024), files: n(RESTORE_LIMITS.maxFiles) })}</li>
        </ul>
      </Banner>

      <div className="flex flex-col gap-3">
        <h3 className="text-md font-semibold text-heading">{t('scr.admin-backup.restore.step1')}</h3>
        <FileDropZone
          value={files}
          onChange={onFiles}
          accept={['.zip']}
          maxSize={RESTORE_LIMITS.maxBytes}
          disabled={busy}
          hint={t('scr.admin-backup.restore.dropHint', { max: n(RESTORE_LIMITS.maxBytes / 1024 / 1024) })}
        />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>{t('scr.admin-backup.restore.samples')}</span>
          {SAMPLE_FILES.map((s) => (
            <Button key={s.id} size="sm" variant="ghost" disabled={busy} onClick={() => onFiles([sampleFile(s.name, s.size)])}>
              {t(`scr.admin-backup.sample.${s.id}` as MessageKey)}
            </Button>
          ))}
        </div>
      </div>

      {phase === 'checking' && (
        <p role="status" className="flex items-center gap-2 text-md text-muted">
          <GIcon name="clock" size={16} />
          {t('scr.admin-backup.restore.checking')}
        </p>
      )}

      {check && !check.ok && (
        <Banner tone="danger" title={t('scr.admin-backup.restore.rejected')}>
          <ul className="mt-1 list-disc ps-5 text-sm" data-testid="reject-reasons">
            {check.reasons.map((r) => (
              <li key={r.reason}>{reasonText(r)}</li>
            ))}
          </ul>
        </Banner>
      )}

      {check?.ok && (phase === 'ready' || phase === 'restoring' || phase === 'failed' || phase === 'done') && (
        <div className="flex flex-col gap-3">
          <Banner tone="success" title={t('scr.admin-backup.restore.valid')}>
            <span className="text-sm">{t('scr.admin-backup.restore.validBody', { name: check.name, files: n(check.files), size: fmt.bytes(check.size) })}</span>
          </Banner>
          <h3 className="text-md font-semibold text-heading">{t('scr.admin-backup.restore.step2')}</h3>
          <div className="overflow-hidden rounded-md border border-hairline">
            <table className="w-full border-collapse text-md">
              <caption className="sr-only">{t('scr.admin-backup.restore.previewCaption')}</caption>
              <thead>
                <tr className="border-b border-hairline bg-sunken text-xs font-semibold text-muted">
                  <th scope="col" className="px-4 py-2 text-start">
                    {t('scr.admin-backup.preview.entity')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end">
                    {t('scr.admin-backup.preview.current')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end">
                    {t('scr.admin-backup.preview.inBackup')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end">
                    {t('scr.admin-backup.preview.change')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {preview.map((r) => (
                  <tr key={r.file} className="border-b border-hairline last:border-b-0">
                    <th scope="row" className="px-4 py-2 text-start font-normal text-ink">
                      {t(entityKey(r.file))}
                    </th>
                    <td className="px-4 py-2 text-end tabular-nums">{n(r.current)}</td>
                    <td className="px-4 py-2 text-end font-semibold text-heading tabular-nums">{n(r.inBackup)}</td>
                    <td className="px-4 py-2 text-end">
                      <bdi dir="ltr" className={r.delta === 0 ? 'text-muted tabular-nums' : r.delta < 0 ? 'font-semibold text-danger tabular-nums' : 'font-semibold text-success tabular-nums'}>
                        {n(r.delta, { signDisplay: 'exceptZero' })}
                      </bdi>
                      <span className="sr-only">{r.delta === 0 ? t('scr.admin-backup.preview.same') : r.delta < 0 ? t('scr.admin-backup.preview.fewer') : t('scr.admin-backup.preview.more')}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {busy && (
        <div className="flex flex-col gap-3 rounded-md border border-hairline bg-sunken p-4" role="status" aria-live="polite">
          <ProgressBar value={((step + 1) / RESTORE_STEPS.length) * 100} label={t('scr.admin-backup.progress.label')} showValue />
          <ol className="grid grid-cols-3 gap-x-4 gap-y-1.5 text-sm">
            {RESTORE_STEPS.map((s, i) => (
              <li key={s} className={i <= step ? 'flex items-center gap-1.5 text-heading' : 'flex items-center gap-1.5 text-muted'}>
                <GIcon name={i < step ? 'check-circle' : i === step ? 'clock' : 'minus'} size={14} className={i < step ? 'text-success' : ''} />
                {t(`scr.admin-backup.step.${s}` as MessageKey)}
              </li>
            ))}
          </ol>
        </div>
      )}

      {phase === 'done' && (
        <Banner
          tone="success"
          title={t('scr.admin-backup.done.title')}
          action={
            <Button size="sm" variant="secondary" onClick={() => void navigate('/mock/auth/login')}>
              {t('scr.admin-backup.done.signIn')}
            </Button>
          }
        >
          <span className="text-sm">{t('scr.admin-backup.done.body')}</span>
        </Banner>
      )}
      {phase === 'failed' && (
        <Banner
          tone="danger"
          title={t('scr.admin-backup.failed.title')}
          action={
            <Button size="sm" variant="secondary" onClick={reset}>
              {t('scr.admin-backup.failed.retry')}
            </Button>
          }
        >
          <span className="text-sm">{t('scr.admin-backup.failed.body', { step: t(`scr.admin-backup.step.${RESTORE_STEPS[failStep ?? 3]}` as MessageKey) })}</span>
        </Banner>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-hairline pt-4">
        <Button variant="danger" disabled={!valid} iconStart={<GIcon name="upload" size={16} />} onClick={() => setConfirmOpen(true)}>
          {t('scr.admin-backup.restore.action')}
        </Button>
        {!valid && phase !== 'restoring' && phase !== 'done' && <span className="text-sm text-muted">{t('scr.admin-backup.restore.needFile')}</span>}
        <Button
          variant="ghost"
          onClick={() => document.getElementById('backup-download')?.focus()}
          className="ms-auto"
        >
          {t('scr.admin-backup.restore.backupFirst')}
        </Button>
      </div>

      <ConfirmRestore open={confirmOpen} onOpenChange={setConfirmOpen} fileName={check?.name ?? ''} onConfirm={startRestore} />
    </section>
  );
}

function ConfirmRestore({ open, onOpenChange, fileName, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; fileName: string; onConfirm: () => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const ok = confirmMatches(typed);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setTyped('');
        onOpenChange(o);
      }}
      role="alertdialog"
      size="md"
      title={t('scr.admin-backup.confirm.title')}
      description={t('scr.admin-backup.confirm.description')}
      icon={
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-pill bg-danger-tint text-danger">
          <GIcon name="alert-triangle" size={18} />
        </span>
      }
      initialFocusRef={inputRef}
      footer={
        <>
          <Button
            variant="danger"
            disabled={!ok}
            onClick={() => {
              setTyped('');
              onConfirm();
            }}
          >
            {t('scr.admin-backup.confirm.action')}
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('scr.ga.cancel')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <p className="text-md text-ink">
          {t('scr.admin-backup.confirm.body')} <Mono>{fileName}</Mono>
        </p>
        <Field label={t('scr.admin-backup.confirm.label', { word: CONFIRM_WORD })} hint={t('scr.admin-backup.confirm.hint')}>
          <Input
            ref={inputRef}
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="characters"
            className="font-mono text-start"
            placeholder={CONFIRM_WORD}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ok) {
                setTyped('');
                onConfirm();
              }
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}

