import type { ReactNode } from 'react';
import { isHttpUrl } from '../../lib/safeUrl';
import { Icon } from '../layout/Icon';
import { cx } from '../shared/cx';

/** External reference link: opens in a new tab, never leaks the opener, icon marks it as external. A non-http(s) href renders as plain text. */
export function ReferenceLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  // Security audit FE-3: only http(s) hrefs are links; anything else (javascript:, data:, relative ...) renders as plain text.
  if (!isHttpUrl(href)) return <bdi dir="auto">{children}</bdi>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cx('inline-flex items-center gap-1.5 font-medium text-accent underline underline-offset-2 hover:text-accent-hover', className)}>
      <bdi dir="auto">{children}</bdi>
      <Icon name="external-link" width={14} height={14} />
    </a>
  );
}

export interface KeyValueItem {
  key: string;
  label: ReactNode;
  value?: ReactNode;
  /** Technical value (account id, role, path): mono, LTR, breaks anywhere. */
  mono?: boolean;
  /** A Reference row: renders `value` (or the href) as an external link. */
  reference?: { href: string };
}

export interface KeyValueListProps {
  items: KeyValueItem[];
  className?: string;
}

/** Technical details: label column (sunken) + value column, mono values, Reference link slot. */
export function KeyValueList({ items, className }: KeyValueListProps) {
  return (
    <dl className={cx('overflow-hidden rounded-md border border-hairline bg-surface', className)}>
      {items.map((it, i) => (
        <div key={it.key} className={cx('grid grid-cols-[minmax(7rem,10rem)_minmax(0,1fr)]', i > 0 && 'border-t border-hairline')}>
          <dt className="bg-sunken px-3 py-2 text-sm font-semibold text-muted">{it.label}</dt>
          <dd className="min-w-0 px-3 py-2 text-md text-ink">
            {it.reference ? (
              <ReferenceLink href={it.reference.href}>{it.value ?? it.reference.href}</ReferenceLink>
            ) : it.mono ? (
              <bdi dir="ltr" className="font-mono text-sm break-all">
                {it.value}
              </bdi>
            ) : (
              <bdi dir="auto">{it.value}</bdi>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
