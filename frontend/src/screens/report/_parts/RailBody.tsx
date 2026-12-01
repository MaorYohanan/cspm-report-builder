import { useI18n } from '../../../i18n';
import { IdPill, SEV_BAR } from '../../../kit/data';
import { SEVERITIES, countBySeverity, type Finding } from '../../../mocks';
import { TitleText } from './common';
import { estimatePages, pickGolden5 } from './model';

/** Golden 5 as the report currently ranks them (dismissed findings never make it). */
export function GoldenList({ list }: { list: readonly Finding[] }) {
  const { n } = useI18n();
  const golden = pickGolden5(list)
    .map((id) => list.find((f) => f.id === id))
    .filter((f): f is Finding => !!f);
  return (
    <ol className="flex flex-col gap-1.5" data-testid="rail-golden">
      {golden.map((f, i) => (
        <li key={f.id} className="flex items-center gap-2 rounded-md border border-hairline bg-surface py-1.5 ps-2 pe-2.5">
          <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-pill bg-sunken text-xs font-bold text-heading">
            {n(i + 1)}
          </span>
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-pill ${SEV_BAR[f.severity]}`} />
          <TitleText className="flex-1 text-sm text-ink">{f.title}</TitleText>
          <IdPill className="text-xs">{f.id}</IdPill>
        </li>
      ))}
    </ol>
  );
}

/** Page outline of the PDF with the estimated page count per part. */
export function OutlineList({ list }: { list: readonly Finding[] }) {
  const { t, n, lang } = useI18n();
  const sev = countBySeverity(list, 'scoring');
  const pages = estimatePages(list);
  const outline: Array<{ label: string; pages: string }> = [
    { label: t('scr.report-findings.rail.outline.cover'), pages: n(1) },
    { label: t('scr.report-findings.rail.outline.summary'), pages: n(1) },
    { label: t('scr.report-findings.rail.outline.risk'), pages: n(1) },
    ...SEVERITIES.filter((s) => sev[s] > 0).map((s) => ({ label: t(`severity.${s}`), pages: n(Math.ceil(list.filter((f) => (f.state === 'normal' || f.state === 'temporary') && f.severity === s).length / 2)) })),
  ];
  return (
    <div className="flex flex-col gap-2" data-testid="rail-outline">
      <ol className="flex flex-col text-sm">
        {outline.map((o, i) => (
          <li key={`${o.label}-${i}`} className="flex items-baseline gap-2 border-b border-dashed border-hairline py-1 last:border-b-0">
            <span className="text-ink">{o.label}</span>
            <span className="ms-auto text-muted tabular-nums">{o.pages}</span>
          </li>
        ))}
      </ol>
      <p className="flex items-center justify-between text-sm">
        <span className="text-muted">{t('scr.report-findings.rail.pages')}</span>
        <span className="font-semibold text-heading tabular-nums">{lang === 'he' ? `‎~${n(pages)}` : `~${n(pages)}`}</span>
      </p>
    </div>
  );
}
