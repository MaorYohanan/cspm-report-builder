/**
 * Client-side twin of the server's `regex_error` (backend/services/exclude_matching.py): a static analysis of the
 * pattern (never executed on hostile input) that rejects what could freeze a scan, so the form can explain the problem
 * before the server would answer 400. Mock-grade: it mirrors the documented rules, not every parser detail.
 *
 * Rejected: empty / over 500 chars; lookaround; backreferences; named groups; a repeat (> 1) whose body holds another
 * repeat or an alternation; adjacent unbounded repeats; more than 3 wide repeats in a ^-anchored pattern (2 otherwise);
 * and anything that is not a valid regular expression.
 */
export type RegexProblem = 'empty' | 'tooLong' | 'invalid' | 'lookaround' | 'backref' | 'named' | 'nested' | 'adjacent' | 'tooMany';

export const MAX_PATTERN_LEN = 500;
const WIDE_SPAN = 64;

type Node = { kind: 'lit' } | { kind: 'group'; alts: Node[][] } | { kind: 'rep'; lo: number; hi: number; body: Node };

class Reject extends Error {
  constructor(readonly problem: RegexProblem) {
    super(problem);
  }
}

function parse(src: string): Node[][] {
  let i = 0;
  const parseAlts = (depth: number): Node[][] => {
    const alts: Node[][] = [[]];
    while (i < src.length) {
      const ch = src[i];
      if (ch === ')') {
        if (depth === 0) throw new Reject('invalid');
        return alts;
      }
      if (ch === '|') {
        i += 1;
        alts.push([]);
        continue;
      }
      const seq = alts[alts.length - 1] as Node[];
      let atom: Node;
      let quantifiable = true;
      if (ch === '(') {
        i += 1;
        if (src[i] === '?') {
          const rest = src.slice(i, i + 4);
          if (rest.startsWith('?:')) i += 2;
          else if (rest.startsWith('?=') || rest.startsWith('?!') || rest.startsWith('?<=') || rest.startsWith('?<!')) throw new Reject('lookaround');
          else if (rest.startsWith('?<') || rest.startsWith('?P')) throw new Reject('named');
          else throw new Reject('invalid');
        }
        const inner = parseAlts(depth + 1);
        if (src[i] !== ')') throw new Reject('invalid');
        i += 1;
        atom = { kind: 'group', alts: inner };
      } else if (ch === '[') {
        i += 1;
        let closed = false;
        while (i < src.length) {
          if (src[i] === '\\') i += 2;
          else if (src[i] === ']') {
            closed = true;
            i += 1;
            break;
          } else i += 1;
        }
        if (!closed) throw new Reject('invalid');
        atom = { kind: 'lit' };
      } else if (ch === '\\') {
        const next = src[i + 1];
        if (next === undefined) throw new Reject('invalid');
        if (/[1-9]/.test(next) || (next === 'k' && src[i + 2] === '<')) throw new Reject('backref');
        i += 2;
        atom = { kind: 'lit' };
      } else if (ch === '^' || ch === '$') {
        i += 1;
        atom = { kind: 'lit' };
        quantifiable = false;
      } else if (ch === '*' || ch === '+' || ch === '?') {
        throw new Reject('invalid');
      } else {
        i += 1;
        atom = { kind: 'lit' };
      }
      // quantifier
      let lo: number | null = null;
      let hi = 0;
      const q = src[i];
      if (q === '*' || q === '+' || q === '?') {
        lo = q === '+' ? 1 : 0;
        hi = q === '?' ? 1 : Infinity;
        i += 1;
      } else if (q === '{') {
        const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
        if (m) {
          lo = Number(m[1]);
          hi = m[2] === undefined ? lo : m[3] === '' ? Infinity : Number(m[3]);
          i += m[0].length;
        }
      }
      if (lo !== null) {
        if (!quantifiable) throw new Reject('invalid');
        if (src[i] === '?') i += 1; // lazy
        seq.push({ kind: 'rep', lo, hi, body: atom });
      } else seq.push(atom);
    }
    if (depth > 0) throw new Reject('invalid');
    return alts;
  };
  return parseAlts(0);
}

const hasRepeatOrBranch = (node: Node): boolean => {
  if (node.kind === 'rep') return true;
  if (node.kind === 'group') return node.alts.length > 1 || node.alts.some((seq) => seq.some(hasRepeatOrBranch));
  return false;
};

function walk(alts: Node[][], counts: { wide: number }, limit: number): void {
  for (const seq of alts) {
    let prevUnbounded = false;
    for (const node of seq) {
      let unbounded = false;
      if (node.kind === 'rep') {
        if (node.hi > 1 && hasRepeatOrBranch(node.body)) throw new Reject('nested');
        if (node.hi === Infinity || (node.hi !== node.lo && node.hi - node.lo > WIDE_SPAN)) {
          counts.wide += 1;
          unbounded = true;
          if (counts.wide > limit) throw new Reject('tooMany');
          if (prevUnbounded) throw new Reject('adjacent');
        }
        if (node.body.kind === 'group') walk(node.body.alts, counts, limit);
      } else if (node.kind === 'group') walk(node.alts, counts, limit);
      prevUnbounded = unbounded;
    }
  }
}

/** The problem with a regex pattern, or null when it is safe and valid. */
export function regexProblem(pattern: string): RegexProblem | null {
  if (!pattern) return 'empty';
  if (pattern.length > MAX_PATTERN_LEN) return 'tooLong';
  try {
    const tree = parse(pattern);
    walk(tree, { wide: 0 }, pattern.startsWith('^') ? 3 : 2);
    new RegExp(pattern, 'i');
  } catch (e) {
    return e instanceof Reject ? e.problem : 'invalid';
  }
  return null;
}
