import type { DuplicateDetection, DuplicatePair as LiveDuplicatePair } from '../api/domain';
import type { AiPort, DuplicatesPort, MemoryPort, MemoryRemove, ReportPorts } from '../data/report/ports';
import { FINDINGS } from './findings';
import { mockExportPort } from './exportPort';
import { DUPLICATE_PAIRS, mockImprove, mockSummarizeRemediation } from './ext-report-core';

/**
 * MOCK implementations of the report ports (the only fixtures `data/report/ports.ts` may import). Nothing here touches the
 * network; every call resolves with deterministic fixture-shaped data.
 */

/** What the mock `remove` was asked to do, in order (tests and the design hooks read it: the `consumed` / `stale_dropped` markers are visible here). */
export const mockMemoryRemovals: Array<{ productId: string; input: MemoryRemove }> = [];

/** Memory writes are accepted and forgotten (the mock Findings workspace keeps its own session view of memory); removals are only recorded. */
export const mockMemoryPort: MemoryPort = {
  write: () => Promise.resolve(),
  remove: (productId, input) => {
    mockMemoryRemovals.push({ productId, input });
    return Promise.resolve();
  },
  list: () => Promise.resolve([]),
};

/** A short, abortable pause so the mock UX shows the "working" state of a real call (package E). */
const after = <T,>(ms: number, value: () => T, signal?: AbortSignal): Promise<T> =>
  new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    if (signal?.aborted) return abort();
    const id = setTimeout(() => resolve(value()), ms);
    signal?.addEventListener('abort', () => (clearTimeout(id), abort()), { once: true });
  });

export const mockAiPort: AiPort = {
  improve: (input, signal) => after(700, () => mockImprove(input.text, input.field === 'exception_reason' ? 'reason' : 'text'), signal),
  summarizeRemediation: (input) => Promise.resolve(mockSummarizeRemediation(input.text.split('\n'))),
  execSummary: (input) => Promise.resolve(`Synthetic executive summary of ${input.findings.length} findings.`),
  keyTopics: (input) => Promise.resolve(input.findings.slice(0, 3).map((f) => f.title).join('\n')),
};

const pairOf = (a: string, b: string, similarity: number): LiveDuplicatePair => {
  const rec = (id: string) => ({ ...(FINDINGS.find((f) => f.id === id) ?? { id }) }) as Record<string, unknown>;
  return { a: rec(a), b: rec(b), idA: a, idB: b, similarity };
};

export const mockDuplicatesPort: DuplicatesPort = {
  detect: (): Promise<DuplicateDetection> => Promise.resolve({ kind: 'result', pairs: DUPLICATE_PAIRS.map((p) => pairOf(p.a, p.b, p.similarity)), warnings: [], reason: null }),
};

export const mockReportPorts: ReportPorts = { memory: mockMemoryPort, ai: mockAiPort, duplicates: mockDuplicatesPort, exports: mockExportPort };
