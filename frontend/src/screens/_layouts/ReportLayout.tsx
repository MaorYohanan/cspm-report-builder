import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useHrefFor } from '../../app/hrefFor';
import { useI18n } from '../../i18n';
import { AppLink, Icon, LinkButton, ReportStepBar, ReportStepper, StepHeader, StepMenu, type StepBarAction } from '../../kit/layout';
import { cx } from '../../kit/shared/cx';
import { loc } from '../../mocks';
import { findScreenByPath } from '../registry';
import { useProductParam } from '../_lib/useProductParam';
import { useRiskAutoSync } from '../_lib/useRiskAuto';
import { useScreenState } from '../_lib/useScreenState';
import { RELATED } from './nav';
import { PageLayout, type PageLayoutProps } from './PageLayout';
import { ReportCard, type RailSectionSpec } from './ReportCard';
import { ReportNotices } from './ReportNotices';
import { ORDER, SAVE_VERSION_ID, type ReportStepId } from './reportSteps';
import { useReportSteps } from './useReportSteps';

export type { RailSectionSpec } from './ReportCard';

export interface ReportLayoutProps extends Omit<PageLayoutProps, 'above' | 'strip' | 'bottom' | 'width' | 'rail' | 'header' | 'meta' | 'className' | 'hideDemoChip'> {
  /** The step of the page being shown (marks aria-current and the accent underline). */
  current: ReportStepId;
  /**
   * What the sticky bottom bar offers. `steps` (default): Back / Next to the neighbouring steps (Export: Back + "Save as
   * product version"). `back-to-findings`: a side page of step 2 (Wiz import) shows only "Back to findings", the strip marks
   * Findings as the parent step, the eyebrow names it and the breadcrumb keeps its plain links.
   */
  bar?: 'steps' | 'back-to-findings';
  /** Middle slot of the bottom bar (Findings puts its keyboard-hint keycaps there). */
  barCenter?: ReactNode;
  /**
   * Extra line under the header (Findings: the active-filter chips). `fill` (inherited) marks a master-detail step: the body
   * fills the space between strip and bar, its panes scroll inside, and the header is the one-row `dense` variant.
   */
  headerBelow?: ReactNode;
  /** The step-specific blocks at the bottom of the report card (the screen decides what it shows). */
  railSections?: readonly RailSectionSpec[];
  /**
   * Expanded workspace (Findings): the step header (eyebrow, goal, actions / filters), `headerBelow` and the step strip are
   * not drawn, the paddings shrink and the body gets the freed height. The page keeps an sr-only h1; the shell (the topbar's
   * step menu and Alt+1..4 still switch steps), the Back / Next bar and the report rail stay.
   */
  compact?: boolean;
}

/** Scrolls to the "save as a product version" card of the Export step and moves focus into it. */
function goToSaveVersion() {
  const el = document.getElementById(SAVE_VERSION_ID);
  if (!el) return;
  el.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  el.focus({ preventScroll: true });
}

/** Scroll position of each step while the session lasts (every step is its own route, so the shell remounts). */
const SCROLL_OF = new Map<ReportStepId, number>();

/** Restores the page scroll of a step you come back to, and records it while you scroll. */
function useStepScroll(step: ReportStepId, skip: boolean) {
  useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    const saved = SCROLL_OF.get(step);
    if (saved && !skip) requestAnimationFrame(() => (main.scrollTop = saved));
    const onScroll = () => SCROLL_OF.set(step, main.scrollTop);
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => main.removeEventListener('scroll', onScroll);
  }, [step, skip]);
}

/** A `#element-id` in the URL (the readiness list's jump links) scrolls to that element and moves focus into it. */
function useHashFocus() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const id = decodeURIComponent(hash.slice(1));
    const timer = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView?.({ block: 'center' });
      el.focus?.({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [hash]);
}

/** Subtle step change: the content column fades and slides in for 120ms (never under `prefers-reduced-motion`). */
function StepTransition({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const anim = el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 120, easing: 'ease-out' });
    return () => anim.cancel();
  }, []);
  return (
    <div ref={ref} data-testid="step-content" className={className}>
      {children}
    </div>
  );
}

/**
 * PageLayout + the report chrome, the ONE frame of the four steps (and the Wiz import side page):
 * slim 4-tab strip under the topbar, the shared step header (eyebrow "Step n of 4", the page's h1, a one-line goal, the
 * step's actions at the inline-end), a content column, the persistent report card rail at the inline-end, and a sticky
 * Back / Next bar. Strip, step menu, bar, rail and Overview card all read the same readiness model. Screens only provide
 * `current`, their actions, their step-specific rail sections and content.
 */
export function ReportLayout({ current, topbar, bar = 'steps', barCenter, fill = false, compact = false, title, description, actions, headerBelow, railSections, children, ...page }: ReportLayoutProps) {
  const { t, lang, n } = useI18n();
  const { pathname, hash } = useLocation();
  const { canWrite } = useScreenState();
  const { product } = useProductParam();
  const hrefFor = useHrefFor();
  const list = useReportSteps(current);
  const at = ORDER.indexOf(current);
  const view = (id: ReportStepId | undefined) => (id ? list[ORDER.indexOf(id)] : undefined);
  const side = bar === 'back-to-findings';
  const screen = findScreenByPath(pathname);
  useHashFocus();
  useStepScroll(current, hash !== '');
  useRiskAutoSync();

  const exportAction =
    current === 'export' ? undefined : (
      <LinkButton variant="primary" to={hrefFor('report-export')}>
        {t('scr.report.exportPdf')}
      </LinkButton>
    );

  let back: StepBarAction | undefined;
  let next: StepBarAction | undefined;
  if (side) {
    back = { label: t('scr.nav.bar.backToFindings'), to: hrefFor('report-findings') };
  } else {
    const prev = view(ORDER[at - 1]);
    const following = view(ORDER[at + 1]);
    if (prev) back = { label: t('scr.nav.bar.back', { step: prev.label }), to: prev.to ?? '#' };
    if (following) {
      const hint = typeof following.detail === 'string' ? following.detail : undefined;
      next = { label: t('scr.nav.bar.next', { step: following.label }), to: following.to ?? '#', ...(hint ? { hint: t('scr.nav.bar.hint', { hint }) } : {}) };
    } else {
      next = { label: t('scr.nav.bar.saveVersion'), onSelect: goToSaveVersion };
    }
  }

  // The previous step's status as a small chip: what you left behind ("Details complete" / "Details: 2 fields missing").
  const before = side ? undefined : view(ORDER[at - 1]);
  const chip =
    before && (before.state === 'done' || before.state === 'attention') ? (
      <AppLink
        to={before.to ?? '#'}
        data-testid="prev-step-chip"
        data-state={before.state}
        className={cx('inline-flex min-w-0 items-center gap-1 rounded-pill border px-2 py-0.5 text-xs font-medium text-heading no-underline hover:underline', before.state === 'done' ? 'border-success-border bg-success-tint' : 'border-warning-border bg-warning-tint')}
      >
        <Icon name={before.state === 'done' ? 'check-circle' : 'alert-triangle'} width={13} height={13} className={cx('shrink-0', before.state === 'done' ? 'text-success' : 'text-warning')} />
        <span className="truncate">{before.state === 'done' ? t('scr.nav.header.prevDone', { step: before.label }) : t('scr.nav.header.prevAttention', { step: before.label, note: typeof before.detail === 'string' ? before.detail : '' })}</span>
      </AppLink>
    ) : undefined;

  const related = (screen ? RELATED[screen.id] : undefined)?.filter((l) => !l.needsWrite || canWrite);
  const headerActions =
    actions || (related && related.length > 0) ? (
      <>
        {actions}
        {related && related.length > 0 && (
          <nav aria-label={t('scr.nav.related.label')} className="flex items-center gap-1">
            {related.map((l) => (
              <LinkButton key={l.key} to={l.to({ productId: product.id }, hrefFor)} variant="ghost" size="sm" iconEnd={<Icon name="chevron" directional width={14} height={14} />}>
                {t(l.key)}
              </LinkButton>
            ))}
          </nav>
        )}
      </>
    ) : undefined;

  const pageTitle = title ?? (screen ? loc(screen.title, lang) : '');
  const stepLabel = list[at]?.label ?? '';

  return (
    <PageLayout
      {...page}
      width="wide"
      fill={fill}
      header={false}
      hideDemoChip={compact}
      className={compact ? 'gap-2! py-2!' : 'gap-5! py-5!'}
      mainClassName="scroll-pb-24"
      topbar={{
        hideTitle: true,
        ...(exportAction ? { primaryAction: exportAction } : {}),
        ...(bar === 'steps' ? { currentCrumb: <StepMenu steps={list} currentId={current} label={t('scr.nav.stepMenu.label')} /> } : {}),
        ...topbar,
      }}
      {...(compact ? {} : { strip: <ReportStepper bare steps={list} label={t('steps.label')} /> })}
      bottom={<ReportStepBar label={t('scr.nav.bar.label')} {...(back ? { back } : {})} {...(next ? { next } : {})} {...(barCenter ? { center: barCenter } : {})} />}
    >
      <ReportNotices />
      {compact ? (
        <h1 className="sr-only">{pageTitle}</h1>
      ) : (
        <>
          <StepHeader
            index={at + 1}
            total={ORDER.length}
            {...(side ? { eyebrow: t('scr.nav.header.sideEyebrow', { n: n(at + 1), total: n(ORDER.length), step: stepLabel }) } : {})}
            title={pageTitle}
            {...(description ? { goal: description } : {})}
            {...(chip ? { status: chip } : {})}
            {...(headerActions ? { actions: headerActions } : {})}
            dense={fill}
          />
          {headerBelow}
        </>
      )}
      <div className={cx('flex gap-6', fill ? 'min-h-0 flex-1 items-stretch' : 'items-start')} data-testid="report-body">
        <StepTransition className={cx('min-w-0 flex-1', fill && 'flex min-h-0 flex-col')}>{children}</StepTransition>
        <ReportCard step={current} fill={fill} {...(railSections ? { sections: railSections } : {})} />
      </div>
    </PageLayout>
  );
}
