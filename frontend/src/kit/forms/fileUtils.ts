/** True when the file's MIME type or extension is allowed by `accept` (empty list = anything). */
export function matchesAccept(file: File, accept: readonly string[]): boolean {
  if (accept.length === 0) return true;
  const name = file.name.toLowerCase();
  return accept.some((a) => {
    const rule = a.trim().toLowerCase();
    if (rule.startsWith('.')) return name.endsWith(rule);
    if (rule.endsWith('/*')) return file.type.toLowerCase().startsWith(rule.slice(0, -1));
    return file.type.toLowerCase() === rule;
  });
}

// Object URLs are cached per File so StrictMode re-renders reuse one URL; the zone revokes it when the file is removed.
const previews = new WeakMap<File, string>();

export function previewUrl(file: File): string | null {
  if (typeof URL.createObjectURL !== 'function') return null;
  let url = previews.get(file);
  if (!url) {
    url = URL.createObjectURL(file);
    previews.set(file, url);
  }
  return url;
}

export function revokePreviewUrl(file: File): void {
  const url = previews.get(file);
  if (url) {
    URL.revokeObjectURL?.(url);
    previews.delete(file);
  }
}
