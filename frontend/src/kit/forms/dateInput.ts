const pad = (n: number) => String(n).padStart(2, '0');

/** dd/mm/yyyy (the format the legacy app and the PDF use). */
export function formatDateInput(d: Date): string {
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Accepts d/m/yyyy, d.m.yyyy, d-m-yyyy and ddmmyyyy; returns null for anything that is not a real calendar date. */
export function parseDateInput(text: string): Date | null {
  const s = text.trim();
  const m = /^(\d{1,2})[./\- ](\d{1,2})[./\- ](\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? d : null;
}
