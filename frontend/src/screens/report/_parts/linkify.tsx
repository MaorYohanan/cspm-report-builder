import { Fragment, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { ReferenceLink } from '../../../kit/data';
import { linkSegments } from './linkText';

/** Inline text with named, clickable links (opens in a new tab, never leaks the opener). */
export function LinkedText({ children, className }: { children: string | null | undefined; className?: string }) {
  const { lang } = useI18n();
  const nodes: ReactNode[] = linkSegments(children, lang).map((s, i) =>
    s.type === 'text' ? (
      <Fragment key={i}>{s.text}</Fragment>
    ) : (
      <ReferenceLink key={i} href={s.url} {...(className ? { className } : {})}>
        {s.label}
      </ReferenceLink>
    ),
  );
  return <>{nodes}</>;
}
