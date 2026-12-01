import { useRef, useState } from 'react';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner } from '../../../kit/data';
import { Button, FileDropZone, Input, Field } from '../../../kit/forms';
import { Spinner } from '../../../kit/forms/icons';
import { Dialog } from '../../../kit/overlays';
import { DEMO_TOOLS } from '../../../app/demo';
import { MB, RESTORE_LIMITS } from '../../../mocks/ext-governance-admin';
import { GIcon } from '../../governance/_parts/common/GIcon';
import { Mono } from '../../governance/_parts/common/bits';
import { useFmt } from '../../governance/_parts/common/format';
import { useTimeouts } from '../../governance/_parts/common/hooks';
import { CONFIRM_WORD, SAMPLE_FILES, clientCheck, confirmMatches, serverVerdict, type Reject } from './backup';

/**
 * Restore is ONE blocking request (`POST /api/admin/restore`, a multipart upload answered after the whole transaction), so
 * there are no steps, no percentages and no per-table counts: a spinner while it runs, then success, a rejection (nothing
 * changed) or a failure (rolled back).
 */
type Phase = 'idle' | 'restoring' | 'done' | 'rejected' | 'failed';
const REQUEST_MS = 1800;

/** A File with a given size (the demo samples are empty files that claim a size). */
function sampleFile(name: string, size: number): File {
  const f = new File([], name, { type: 'application/zip' });
  Object.defineProperty(f, 'size', { value: size });
  return f;
}

export function RestorePanel() {
  const { t, n } = useI18n();
  const fmt = useFmt();
  const later = useTimeouts();
  const [files, setFiles] = useState<File[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [reasons, setReasons] = useState<Reject[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const file = files[0];
  const clientProblem = file ? clientCheck(file.name, file.size) : null;
  const ready = !!file && clientProblem?.ok === true && (phase === 'idle' || phase === 'rejected' || phase === 'failed');
  const busy = phase === 'restoring';
  const uploadMb = n(RESTORE_LIMITS.maxUploadBytes / MB);
  const limits = { upload: uploadMb, max: n(RESTORE_LIMITS.maxBytes / MB), files: n(RESTORE_LIMITS.maxFiles) };

  const reset = () => {
    setFiles([]);
    setReasons([]);
    setPhase('idle');
  };

  const onFiles = (next: File[]) => {
    setFiles(next);
    setReasons([]);
    setPhase('idle');
  };

  const startRestore = () => {
    if (!file) return;
    setConfirmOpen(false);
    setPhase('restoring');
    later(() => {
      const verdict = serverVerdict(file.name);
      if (!verdict.ok) {
        setReasons(verdict.reasons);
        setPhase('rejected');
      } else setPhase(verdict.willFail ? 'failed' : 'done');
    }, REQUEST_MS);
  };

  const reasonText = (r: Reject) => t(`scr.admin-backup.reject.${r.reason}` as MessageKey, { detail: r.detail ?? '', max: limits.max, files: limits.files });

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
          <li>{t('scr.admin-backup.restore.warn.users')}</li>
          <li>{t('scr.admin-backup.restore.warn.audit')}</li>
          <li>{t('scr.admin-backup.restore.warn.limits', limits)}</li>
        </ul>
      </Banner>

      <div className="flex flex-col gap-3">
        <h3 className="text-md font-semibold text-heading">{t('scr.admin-backup.restore.step1')}</h3>
        <FileDropZone value={files} onChange={onFiles} accept={['.zip']} maxSize={RESTORE_LIMITS.maxUploadBytes} disabled={busy} hint={t('scr.admin-backup.restore.dropHint', { upload: uploadMb })} />
        {DEMO_TOOLS && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{t('scr.admin-backup.restore.samples')}</span>
            {SAMPLE_FILES.map((s) => (
              <Button key={s.id} size="sm" variant="ghost" disabled={busy} onClick={() => onFiles([sampleFile(s.name, s.size)])}>
                {t(`scr.admin-backup.sample.${s.id}` as MessageKey)}
              </Button>
            ))}
          </div>
        )}
      </div>

      {file && clientProblem?.ok === true && (phase === 'idle' || busy) && (
        <Banner tone="info" title={t('scr.admin-backup.restore.chosen')}>
          <span className="text-sm">
            <Mono wrap>{file.name}</Mono> · {fmt.bytes(file.size)}. {t('scr.admin-backup.restore.serverChecks', limits)}
          </span>
        </Banner>
      )}

      {phase === 'rejected' && (
        <Banner tone="danger" title={t('scr.admin-backup.restore.rejected')}>
          <ul className="mt-1 list-disc ps-5 text-sm" data-testid="reject-reasons">
            {reasons.map((r) => (
              <li key={r.reason}>{reasonText(r)}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-sm">{t('scr.admin-backup.restore.nothingChanged')}</p>
        </Banner>
      )}

      {busy && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-hairline bg-sunken p-4 text-md text-ink">
          <Spinner size={18} className="text-accent" />
          {t('scr.admin-backup.restore.running')}
        </p>
      )}

      {phase === 'done' && (
        <Banner
          tone="success"
          title={t('scr.admin-backup.done.title')}
          action={
            <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
              {t('scr.admin-backup.done.reload')}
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
          <span className="text-sm">{t('scr.admin-backup.failed.body')}</span>
        </Banner>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-hairline pt-4">
        <Button variant="danger" disabled={!ready} iconStart={<GIcon name="upload" size={16} />} onClick={() => setConfirmOpen(true)}>
          {t('scr.admin-backup.restore.action')}
        </Button>
        {!ready && !busy && phase !== 'done' && <span className="text-sm text-muted">{t('scr.admin-backup.restore.needFile')}</span>}
        <Button variant="ghost" onClick={() => document.getElementById('backup-download')?.focus()} className="ms-auto">
          {t('scr.admin-backup.restore.backupFirst')}
        </Button>
      </div>

      <ConfirmRestore open={confirmOpen} onOpenChange={setConfirmOpen} fileName={file?.name ?? ''} onConfirm={startRestore} />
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
