import { describe, expect, it } from 'vitest';
import { SEVERITY_PRIORITY_MAP, defaultPriorityForSeverity, hasPriority } from '@legacy/priority-defaults.js';
import { PRIORITY_VALUES, defaultPriorityForSeverity as tsDefault } from '../priority';

/** Proof that the `@legacy` alias works under Vitest (and, by the same config, `vite build` and `tsc -b`). */
describe('@legacy alias', () => {
  it('imports and runs a pure legacy module unchanged', () => {
    expect(defaultPriorityForSeverity('critical')).toBe(SEVERITY_PRIORITY_MAP.critical);
    expect(defaultPriorityForSeverity('info')).toBe('');
    expect(hasPriority('  ')).toBe(false);
    expect(hasPriority('x')).toBe(true);
  });
  it('agrees with the TypeScript port in lib/priority.ts', () => {
    for (const sev of ['critical', 'high', 'medium', 'low', 'info']) expect(tsDefault(sev)).toBe(defaultPriorityForSeverity(sev));
    expect(Object.values(SEVERITY_PRIORITY_MAP).every((v) => (PRIORITY_VALUES as readonly string[]).includes(v))).toBe(true);
  });
});
