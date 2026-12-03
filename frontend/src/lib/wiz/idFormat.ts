/**
 * Does the by-id text look like an identifier? A HINT only: the route also searches free text (title, rule, resource), so a value that does not look like an id is
 * still sent. The three shapes: a UUID, an 8-hex short id, a native rule id (`wc-cspm-123`, `AWS_S3_ENCRYPTED`: words joined by `-` or `_`).
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_RE = /^[0-9a-f]{8}$/i;
const RULE_RE = /^[a-z][a-z0-9]*([-_][a-z0-9]+)+$/i;

export const isWizIdFormat = (value: string): boolean => {
  const v = value.trim();
  return UUID_RE.test(v) || SHORT_RE.test(v) || RULE_RE.test(v);
};
