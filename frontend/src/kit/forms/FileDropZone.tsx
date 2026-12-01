import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { KitIcon } from './icons';
import { IconButton } from './Button';
import { matchesAccept, previewUrl, revokePreviewUrl } from './fileUtils';

export type FileRejectReason = 'size' | 'type' | 'count';

export interface FileRejection {
  file: File;
  reason: FileRejectReason;
}

export interface FileDropZoneProps {
  value: readonly File[];
  onChange: (files: File[]) => void;
  /** MIME types or extensions, e.g. ['image/png', 'image/jpeg', '.pdf']; a trailing wildcard such as 'image/*' works. Empty = anything. */
  accept?: readonly string[];
  /** Per-file limit in bytes. */
  maxSize?: number;
  /** Total number of files allowed (also bounds `multiple`). Default: 10 when multiple, else 1. */
  maxFiles?: number;
  multiple?: boolean;
  /** Where Ctrl+V is listened for. 'zone' = while the zone (or its children) has focus. */
  pasteScope?: 'zone' | 'document';
  onReject?: (rejections: FileRejection[]) => void;
  /** Constraint text under the prompt, e.g. "PNG, JPG, PDF up to 10MB". */
  hint?: ReactNode;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  className?: string;
}

const isImage = (f: File) => f.type.startsWith('image/');

function formatBytes(bytes: number, n: (v: number, o?: Intl.NumberFormatOptions) => string): string {
  if (bytes < 1024) return `${n(bytes)} B`;
  if (bytes < 1024 * 1024) return `${n(bytes / 1024, { maximumFractionDigits: 0 })} KB`;
  return `${n(bytes / (1024 * 1024), { maximumFractionDigits: 1 })} MB`;
}

function Thumb({ file }: { file: File }) {
  const url = useMemo(() => (isImage(file) ? previewUrl(file) : null), [file]);
  return (
    <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md border border-hairline bg-sunken text-muted">
      {url ? <img src={url} alt="" className="size-full object-cover" /> : <KitIcon name={isImage(file) ? 'image' : 'file'} size={22} />}
    </span>
  );
}

/**
 * Evidence/attachment picker: drag and drop, click/Enter/Space to browse, Ctrl+V to paste images. Validates type, size
 * and count and lists the problems (aria-live) instead of silently dropping files. The list below shows thumbnails
 * for images with a remove button per file.
 */
export function FileDropZone({
  value,
  onChange,
  accept = [],
  maxSize,
  maxFiles,
  multiple = false,
  pasteScope = 'zone',
  onReject,
  hint,
  invalid,
  disabled,
  className,
  ...rest
}: FileDropZoneProps) {
  const { t, n } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const zoneRef = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const errorsId = useId();
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const limit = maxFiles ?? (multiple ? 10 : 1);

  const addFiles = (incoming: File[]) => {
    if (disabled || incoming.length === 0) return;
    const current = value;
    const accepted: File[] = [];
    const rejected: FileRejection[] = [];
    // Single mode replaces the current file; multiple mode appends up to the limit.
    const room = multiple ? limit - current.length : limit;
    for (const file of incoming) {
      if (!matchesAccept(file, accept)) rejected.push({ file, reason: 'type' });
      else if (maxSize !== undefined && file.size > maxSize) rejected.push({ file, reason: 'size' });
      else if (accepted.length >= room) rejected.push({ file, reason: 'count' });
      else accepted.push(file);
    }
    const messages = rejected.map((r) =>
      r.reason === 'type'
        ? t('kit.forms.file.badType', { name: r.file.name })
        : r.reason === 'size'
          ? t('kit.forms.file.tooLarge', { name: r.file.name, max: formatBytes(maxSize ?? 0, n) })
          : t('kit.forms.file.tooMany', { max: n(limit) }),
    );
    setErrors([...new Set(messages)]);
    if (rejected.length) onReject?.(rejected);
    if (accepted.length) onChange(multiple ? [...current, ...accepted] : accepted.slice(0, 1));
  };

  const filesFromClipboard = (data: DataTransfer | null): File[] => Array.from(data?.files ?? []).filter((f) => f.size > 0 || f.type);

  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    const files = filesFromClipboard(e.clipboardData);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  };

  const addRef = useRef(addFiles);
  useEffect(() => {
    addRef.current = addFiles;
  });
  useEffect(() => {
    if (pasteScope !== 'document' || disabled) return;
    const handler = (e: globalThis.ClipboardEvent) => {
      const files = filesFromClipboard(e.clipboardData);
      if (files.length && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        addRef.current(files);
      }
    };
    document.addEventListener('paste', handler);
    return () => document.removeEventListener('paste', handler);
  }, [pasteScope, disabled]);

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const browse = () => !disabled && inputRef.current?.click();
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
      e.preventDefault();
      browse();
    }
  };

  const describedBy = [rest['aria-describedby'], hint ? hintId : null, errors.length ? errorsId : null].filter(Boolean).join(' ') || undefined;
  const acceptAttr = useMemo(() => (accept.length ? accept.join(',') : undefined), [accept]);

  return (
    <div className={cx('flex min-w-0 flex-col gap-3', className)}>
      <div
        ref={zoneRef}
        id={rest.id}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={rest['aria-label']}
        aria-describedby={describedBy}
        aria-disabled={disabled || undefined}
        data-invalid={invalid || errors.length > 0 || undefined}
        data-dragging={dragging || undefined}
        onClick={browse}
        onKeyDown={onKey}
        onPaste={onPaste}
        onDragEnter={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
        className={cx(
          'kit-focus flex cursor-pointer items-center gap-4 rounded-lg border border-dashed border-control bg-sunken px-4 py-4 text-start [--kit-radius:var(--radius-lg)] transition-colors duration-[var(--dur-fast)]',
          'hover:bg-hover data-[dragging=true]:border-accent data-[dragging=true]:bg-accent-tint',
          'data-[invalid=true]:border-danger',
          disabled && 'cursor-not-allowed text-subtle hover:bg-sunken',
        )}
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface text-accent">
          <KitIcon name="upload" size={20} />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[length:var(--fs-ui)] font-medium text-heading">{dragging ? t('kit.forms.file.dropHere') : t('kit.forms.file.prompt')}</span>
          {hint && (
            <span id={hintId} className="text-xs text-muted">
              {hint}
            </span>
          )}
        </span>
      </div>
      <input
        ref={inputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        multiple={multiple}
        accept={acceptAttr}
        disabled={disabled}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />

      <div id={errorsId} aria-live="polite" className="empty:hidden">
        {errors.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs font-medium text-danger">
            {errors.map((m) => (
              <li key={m} className="flex items-start gap-1.5">
                <KitIcon name="warning" size={14} className="mt-0.5" />
                <span>{m}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {value.length > 0 && (
        <ul className="flex flex-col gap-2">
          {value.map((file, i) => (
            <li key={`${file.name}-${file.size}-${file.lastModified}-${i}`} className="flex items-center gap-3 rounded-md border border-hairline bg-surface p-2">
              <Thumb file={file} />
              <span className="flex min-w-0 flex-1 flex-col">
                <bdi dir="ltr" className="truncate text-start text-sm font-medium text-ink" title={file.name}>
                  {file.name}
                </bdi>
                <span className="text-xs text-muted">{formatBytes(file.size, n)}</span>
              </span>
              <IconButton
                size="sm"
                aria-label={t('kit.forms.file.remove', { name: file.name })}
                onClick={() => {
                  revokePreviewUrl(file);
                  setErrors([]);
                  onChange(value.filter((_, j) => j !== i));
                  zoneRef.current?.focus();
                }}
              >
                <KitIcon name="trash" size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
