import { describe, expect, it } from 'vitest';
import { EVIDENCE_MAX_H, EVIDENCE_MAX_W, EvidenceError, evidenceSizeKb, fitWithin, isValidDataUrl, resizeEvidenceFiles, resizeEvidenceImage, type EvidenceImageEnv } from './evidenceImage';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function fakeEnv(size: { width: number; height: number }, out = PNG): EvidenceImageEnv & { calls: Array<{ width: number; height: number }> } {
  const calls: Array<{ width: number; height: number }> = [];
  return {
    calls,
    read: async () => 'data:image/jpeg;base64,AAAA',
    decode: async () => ({ ...size, source: 'img' }),
    encode: (_s, width, height) => {
      calls.push({ width, height });
      return out;
    },
  };
}
const file = (name: string, type: string) => new File(['x'], name, { type });

describe('isValidDataUrl (legacy core.js)', () => {
  it('accepts base64 image data URLs only', () => {
    for (const t of ['png', 'jpeg', 'jpg', 'gif', 'webp', 'svg+xml']) expect(isValidDataUrl(`data:image/${t};base64,QUJD`)).toBe(true);
    expect(isValidDataUrl('data:text/html;base64,QUJD')).toBe(false);
    expect(isValidDataUrl('data:image/png,QUJD')).toBe(false);
    expect(isValidDataUrl('https://example.test/a.png')).toBe(false);
    expect(isValidDataUrl('javascript:alert(1)')).toBe(false);
    expect(isValidDataUrl('')).toBe(false);
    expect(isValidDataUrl(null)).toBe(false);
    expect(isValidDataUrl('data:image/png;base64,QUJD" onerror="x')).toBe(false);
  });
});

describe('fitWithin', () => {
  it('keeps a small image as it is and never enlarges', () => {
    expect(fitWithin(400, 300)).toEqual({ width: 400, height: 300 });
    expect(fitWithin(EVIDENCE_MAX_W, EVIDENCE_MAX_H)).toEqual({ width: 800, height: 500 });
  });
  it('scales down to fit 800x500 keeping the ratio', () => {
    expect(fitWithin(1600, 1000)).toEqual({ width: 800, height: 500 });
    expect(fitWithin(1600, 400)).toEqual({ width: 800, height: 200 });
    expect(fitWithin(500, 2000)).toEqual({ width: 125, height: 500 });
    expect(fitWithin(3840, 2160)).toEqual({ width: 800, height: 450 });
  });
  it('never returns a zero or NaN size', () => {
    expect(fitWithin(0, 0)).toEqual({ width: 1, height: 1 });
    expect(fitWithin(5000, 1)).toEqual({ width: 800, height: 1 });
  });
});

describe('resizeEvidenceImage', () => {
  it('reads, decodes, redraws at the fitted size and returns a PNG data URL', async () => {
    const env = fakeEnv({ width: 2000, height: 1000 });
    await expect(resizeEvidenceImage(file('a.jpg', 'image/jpeg'), env)).resolves.toBe(PNG);
    expect(env.calls).toEqual([{ width: 800, height: 400 }]);
  });
  it('rejects anything that is not an image with a clear code', async () => {
    for (const type of ['text/plain', 'application/json', 'application/x-yaml', '']) {
      await expect(resizeEvidenceImage(file('log.txt', type), fakeEnv({ width: 1, height: 1 }))).rejects.toMatchObject({ code: 'not-image' });
    }
  });
  it('rejects an image whose result is not a valid data URL (broken canvas)', async () => {
    await expect(resizeEvidenceImage(file('a.png', 'image/png'), fakeEnv({ width: 10, height: 10 }, 'data:,'))).rejects.toBeInstanceOf(EvidenceError);
  });
  it('a batch keeps the good files in order and reports the rest', async () => {
    const env = fakeEnv({ width: 10, height: 10 });
    const batch = await resizeEvidenceFiles([file('a.png', 'image/png'), file('notes.txt', 'text/plain'), file('b.png', 'image/png')], env);
    expect(batch.urls).toHaveLength(2);
    expect(batch.rejected).toEqual([{ name: 'notes.txt', code: 'not-image' }]);
  });
});

describe('evidenceSizeKb', () => {
  it('is at least 1 and follows the payload', () => {
    expect(evidenceSizeKb(PNG)).toBe(1);
    expect(evidenceSizeKb(`data:image/png;base64,${'A'.repeat(4096)}`)).toBe(3);
  });
});
