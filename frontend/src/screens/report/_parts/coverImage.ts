/**
 * Cover image <-> data URL. The report stores the cover as a data URL inside `meta.coverImage` (legacy shape); the form's drop
 * zone works on a `File`. Only PNG and JPEG are accepted (the drop zone enforces type and the 5 MB file limit).
 */
export const COVER_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The autosave must fit the browser's ~5 MB storage together with the findings: a data URL longer than this is refused up front
 * (before it can make every later save fail). A 5 MB file is ~6.7 million characters as a data URL, so this is the real limit.
 */
export const COVER_MAX_DATA_URL_CHARS = 3_000_000;

const EXTENSION: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

/** The `File` a stored data URL stands for (null for empty text or anything that is not a base64 data URL). */
export function dataUrlToFile(dataUrl: string | null): File | null {
  if (!dataUrl) return null;
  const m = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]*)$/i.exec(dataUrl);
  if (!m) return null;
  try {
    const bin = atob((m[2] ?? '').replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const type = (m[1] ?? 'image/png').toLowerCase();
    return new File([bytes], `cover.${EXTENSION[type] ?? 'img'}`, { type });
  } catch {
    return null;
  }
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('unreadable')));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });
}
