import { describe, expect, it } from 'vitest';
import { isHttpUrl, safeHttpUrl } from './safeUrl';

describe('safeUrl (FE-3)', () => {
  it('accepts http and https only', () => {
    for (const ok of ['http://a.example', 'https://a.example/x?y=1#z', 'HTTPS://A.EXAMPLE', '  https://a.example  ']) expect(isHttpUrl(ok), ok).toBe(true);
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,AAAA', 'vbscript:x', 'file:///etc/passwd', '//evil.example', '/relative', 'ftp://a', 'https://', 'http:// x', '', '   ', null, undefined, 42, {}]) {
      expect(isHttpUrl(bad), String(bad)).toBe(false);
    }
  });
  it('safeHttpUrl returns the trimmed URL or null', () => {
    expect(safeHttpUrl(' https://a.example ')).toBe('https://a.example');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
  });
});
