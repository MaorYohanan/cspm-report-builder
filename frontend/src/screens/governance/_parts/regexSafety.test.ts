import { describe, expect, it } from 'vitest';
import { regexProblem } from './regexSafety';

describe('regexProblem (client twin of the server regex safety check)', () => {
  it('accepts the regexes of the fixtures and ordinary anchored patterns', () => {
    for (const ok of ['^Pod uses the default namespace$', '^(kube-system|default)$', '^(CSPM|KSPM)$', 'Default network (exists|found)', 'sandbox-\\d+', '^a.*b$', 'x{1,5}y']) {
      expect(regexProblem(ok), ok).toBeNull();
    }
  });

  it('rejects empty and over-long patterns', () => {
    expect(regexProblem('')).toBe('empty');
    expect(regexProblem('a'.repeat(501))).toBe('tooLong');
  });

  it('rejects invalid syntax such as the missing bracket of the broken fixture rule', () => {
    expect(regexProblem('^Cloud (Function|Run) allows unauthenticated invocation(')).toBe('invalid');
    expect(regexProblem('[abc')).toBe('invalid');
    expect(regexProblem('a)')).toBe('invalid');
    expect(regexProblem('*a')).toBe('invalid');
  });

  it('rejects constructs the server does not allow', () => {
    expect(regexProblem('foo(?=bar)')).toBe('lookaround');
    expect(regexProblem('(?<!x)y')).toBe('lookaround');
    expect(regexProblem('(a)\\1')).toBe('backref');
    expect(regexProblem('(?<name>a)')).toBe('named');
  });

  it('rejects nested quantifiers and alternation under a repeat (catastrophic backtracking)', () => {
    expect(regexProblem('(a+)+')).toBe('nested');
    expect(regexProblem('^(a|aa)+$')).toBe('nested');
    expect(regexProblem('(.*a){12}')).toBe('nested');
    expect(regexProblem('^(ab)?c$')).toBeNull(); // an optional group cannot multiply paths
  });

  it('rejects adjacent unbounded repeats and too many wide repeats', () => {
    expect(regexProblem('^.*.*x$')).toBe('adjacent');
    expect(regexProblem('a+b+')).toBe('adjacent'); // the server counts a+b+ as adjacent too
    expect(regexProblem('a+-b+-c+')).toBe('tooMany'); // unanchored: 2 wide repeats allowed
    expect(regexProblem('^a+-b+-c+$')).toBeNull(); // anchored: 3 allowed
    expect(regexProblem('^a+-b+-c+-d+$')).toBe('tooMany');
  });
});
