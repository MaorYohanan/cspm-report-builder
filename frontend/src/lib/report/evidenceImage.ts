/**
 * Finding evidence = IMAGES ONLY, stored as data-URL strings inside the finding (legacy `findings.js` `resizeImage` 2275-2297,
 * `core.js` `isValidDataUrl`). A picked / pasted / dropped file is read, scaled down to fit 800x500 (aspect ratio kept, never
 * scaled up) and re-encoded as PNG, so every stored value looks the same and the PDF stays small.
 * Pure: the browser APIs (FileReader, Image, canvas) sit behind an injectable `EvidenceImageEnv`, so the maths and the
 * rejection rules are unit-tested without a canvas.
 */

export const EVIDENCE_MAX_W = 800;
export const EVIDENCE_MAX_H = 500;

/** Legacy `isValidDataUrl`: only base64 image data URLs are ever rendered or exported. */
const VALID_IMAGE_DATA_URL = /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;
export const isValidDataUrl = (url: unknown): url is string => typeof url === 'string' && url.length > 0 && VALID_IMAGE_DATA_URL.test(url);

/** Approximate size of a data URL's payload in KB (at least 1). */
export const evidenceSizeKb = (url: string): number => {
  const i = url.indexOf(',');
  return Math.max(1, Math.round(((url.length - i - 1) * 3) / 4 / 1024));
};

/** Size after "fit within max, keep ratio, never enlarge" (legacy: only scaled when a side exceeds the bound). */
export function fitWithin(width: number, height: number, maxW = EVIDENCE_MAX_W, maxH = EVIDENCE_MAX_H): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 1, height: 1 };
  if (width <= maxW && height <= maxH) return { width: Math.round(width), height: Math.round(height) };
  const ratio = Math.min(maxW / width, maxH / height);
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

export type EvidenceErrorCode = 'not-image' | 'unreadable';
export class EvidenceError extends Error {
  readonly code: EvidenceErrorCode;
  constructor(code: EvidenceErrorCode) {
    super(code);
    this.name = 'EvidenceError';
    this.code = code;
  }
}

/** The browser side of the pipeline. Tests inject a fake. */
export interface EvidenceImageEnv {
  /** Reads a file as a data URL. */
  read(file: Blob): Promise<string>;
  /** Decodes a data URL: natural size and an opaque handle `encode` can draw. */
  decode(dataUrl: string): Promise<{ width: number; height: number; source: unknown }>;
  /** Draws `source` at `width` x `height` on a canvas and returns it as a PNG data URL. */
  encode(source: unknown, width: number, height: number): string;
}

/** The real implementation (FileReader + `Image` + canvas). Not used in unit tests. */
export const browserEvidenceEnv: EvidenceImageEnv = {
  read: (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new EvidenceError('unreadable')));
      reader.onerror = () => reject(new EvidenceError('unreadable'));
      reader.readAsDataURL(file);
    }),
  decode: (dataUrl) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, source: img });
      img.onerror = () => reject(new EvidenceError('unreadable'));
      img.src = dataUrl;
    }),
  encode: (source, width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new EvidenceError('unreadable');
    ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  },
};

/** A file the evidence pipeline accepts (the MIME type says image; the decoder has the last word). */
export const isImageFile = (file: { type: string }): boolean => file.type.toLowerCase().startsWith('image/');

/** One picked image -> a resized PNG data URL. Rejects with `EvidenceError('not-image')` for anything but an image. */
export async function resizeEvidenceImage(file: Blob, env: EvidenceImageEnv = browserEvidenceEnv): Promise<string> {
  if (!isImageFile(file)) throw new EvidenceError('not-image');
  const url = await env.read(file);
  const img = await env.decode(url);
  const size = fitWithin(img.width, img.height);
  const out = env.encode(img.source, size.width, size.height);
  if (!isValidDataUrl(out)) throw new EvidenceError('unreadable');
  return out;
}

export interface EvidenceBatch {
  urls: string[];
  /** Files that were rejected, with the reason (the caller shows one message). */
  rejected: Array<{ name: string; code: EvidenceErrorCode }>;
}

/** Several files, in order; a bad file does not stop the others. */
export async function resizeEvidenceFiles(files: readonly File[], env: EvidenceImageEnv = browserEvidenceEnv): Promise<EvidenceBatch> {
  const urls: string[] = [];
  const rejected: EvidenceBatch['rejected'] = [];
  for (const file of files) {
    try {
      urls.push(await resizeEvidenceImage(file, env));
    } catch (e) {
      rejected.push({ name: file.name, code: e instanceof EvidenceError ? e.code : 'unreadable' });
    }
  }
  return { urls, rejected };
}
