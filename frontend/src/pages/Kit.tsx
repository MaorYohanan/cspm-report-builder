import type { ReactNode } from 'react';
import { SeverityBadge } from '../components/Badges';
import { useI18n } from '../i18n';
import { SEVERITY_ORDER } from '../lib/syntheticFindings';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-hairline bg-surface p-5">
      <h2 className="mb-4 text-lg font-semibold text-heading">{title}</h2>
      {children}
    </section>
  );
}

/** A swatch shows a token as a filled box with its name in the same ink; border keeps pale tokens visible. */
function Swatch({ token, label }: { token: string; label?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="h-10 rounded-md border border-hairline-strong" style={{ background: `var(--${token})` }} />
      <code className="truncate text-xs text-muted" dir="ltr" title={`--${token}`}>
        {label ?? token}
      </code>
    </div>
  );
}

function Grid({ tokens }: { tokens: string[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
      {tokens.map((t) => (
        <Swatch key={t} token={t} />
      ))}
    </div>
  );
}

const SURFACES = ['bg-base', 'bg-surface', 'bg-raised', 'bg-input', 'bg-sunken', 'bg-hover', 'bg-selected', 'bg-group-header', 'bg-dimmed', 'row-hover-indicator', 'row-selected-indicator', 'border', 'border-strong', 'border-input', 'sidebar-bg', 'sidebar-hover-bg', 'sidebar-active-bg', 'sidebar-indicator'];
const TEXT = ['text', 'text-muted', 'text-subtle', 'text-heading', 'text-on-accent'];
const ACCENT = ['accent', 'accent-hover', 'accent-tint', 'focus-ring', 'success', 'success-tint', 'warning', 'warning-tint', 'danger', 'danger-tint', 'info', 'info-tint'];
const SEV = SEVERITY_ORDER.flatMap((s) => [`sev-${s}-solid`, `sev-${s}-tint`, `sev-${s}-text`, `sev-${s}-border`]);
const TIERS = [1, 2, 3, 4].flatMap((i) => [`tier-${i}`, `tier-${i}-tint`]);
const TYPE: [string, string][] = [
  ['xs', 'text-xs'],
  ['sm', 'text-sm'],
  ['md', 'text-md'],
  ['lg', 'text-lg'],
  ['xl', 'text-xl'],
  ['2xl', 'text-2xl'],
  ['3xl', 'text-3xl'],
  ['4xl', 'text-4xl'],
];
const RADII = ['xs', 'sm', 'md', 'lg', 'xl', 'pill'] as const;
const RADIUS_CLASS = { xs: 'rounded-xs', sm: 'rounded-sm', md: 'rounded-md', lg: 'rounded-lg', xl: 'rounded-xl', pill: 'rounded-pill' } as const;
const SHADOW_CLASS = ['shadow-0', 'shadow-1', 'shadow-2', 'shadow-3'] as const;
const SPACING = [1, 2, 3, 4, 5, 6, 8, 10, 12] as const;

export function Kit() {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6" data-testid="kit">
      <h2 className="text-2xl font-semibold text-heading">{t('kit.title')}</h2>
      <p className="reading text-ink">
        {t('kit.sample')} <span className="mono-pill">CSPM-014</span>
      </p>
      <Section title={t('kit.surfaces')}>
        <Grid tokens={SURFACES} />
      </Section>
      <Section title={t('kit.text')}>
        <div className="grid gap-2">
          <p className="text-ink">text</p>
          <p className="text-muted">text-muted</p>
          <p className="text-subtle">text-subtle</p>
          <p className="text-heading font-semibold">text-heading</p>
          <p className="w-fit rounded-md bg-accent px-3 py-1 text-on-accent">text-on-accent</p>
        </div>
        <div className="mt-4">
          <Grid tokens={TEXT} />
        </div>
      </Section>
      <Section title={t('kit.accent')}>
        <Grid tokens={ACCENT} />
      </Section>
      <Section title={t('kit.severity')}>
        <div className="mb-4 flex flex-wrap gap-2">
          {SEVERITY_ORDER.map((s) => (
            <SeverityBadge key={s} severity={s} />
          ))}
        </div>
        <Grid tokens={SEV} />
      </Section>
      <Section title={t('kit.tiers')}>
        <Grid tokens={TIERS} />
      </Section>
      <Section title={t('kit.type')}>
        <div className="grid gap-1">
          {TYPE.map(([name, cls]) => (
            <p key={name} className={`${cls} text-ink`}>
              <code className="me-3 inline-block w-10 text-xs text-muted" dir="ltr">
                {name}
              </code>
              {t('app.title')} · The quick brown fox · 0123456789
            </p>
          ))}
        </div>
      </Section>
      <Section title={t('kit.spacing')}>
        <div className="grid gap-2">
          {SPACING.map((n) => (
            <div key={n} className="flex items-center gap-3">
              <code className="w-14 text-xs text-muted" dir="ltr">
                space-{n}
              </code>
              <div className="h-3 rounded-xs bg-accent" style={{ inlineSize: `var(--space-${n})` }} />
            </div>
          ))}
        </div>
      </Section>
      <Section title={t('kit.radii')}>
        <div className="flex flex-wrap gap-4">
          {RADII.map((r) => (
            <div key={r} className="flex flex-col items-center gap-1">
              <div className={`size-16 border-2 border-accent bg-accent-tint ${RADIUS_CLASS[r]}`} />
              <code className="text-xs text-muted" dir="ltr">
                {r}
              </code>
            </div>
          ))}
        </div>
      </Section>
      <Section title={t('kit.shadows')}>
        <div className="flex flex-wrap gap-6 rounded-md bg-base p-6">
          {SHADOW_CLASS.map((s) => (
            <div key={s} className={`grid size-24 place-items-center rounded-lg bg-raised text-xs text-muted ${s}`}>
              <code dir="ltr">{s}</code>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
