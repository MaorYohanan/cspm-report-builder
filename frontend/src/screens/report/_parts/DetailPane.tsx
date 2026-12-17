import { useRef, useState, type ReactNode } from 'react';
import { useAiSettings } from '../../../lib/aiSettings';
import { priorityCode, priorityLabel } from '../../../lib/priority';
import { useI18n } from '../../../i18n';
import { Badge, Banner, CategoryBadge, IdPill, SeverityBadge, StateBadge, Tabs, type TabItem } from '../../../kit/data';
import { Button, IconButton } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { DropdownMenu, Tooltip, type MenuEntry } from '../../../kit/overlays';
import { CATEGORY_LABELS, TODAY, loc, type ExceptionKind } from '../../../mocks';
import { Avatar } from './common';
import { EvidenceTab, ExceptionTab, NotesTab, ReadingText, RecommendationsTab, StandardsTab, TechnicalTab } from './DetailTabs';
import { blockedKinds } from './formModel';
import { LIcon } from './icons';
import type { ExpandMode } from './expandMode';
import { KIND_LABEL, type WorkFinding } from './model';
import { APP_TIME_ZONE } from '../../../lib/tz';

export interface DetailActions {
  onPrev: () => void;
  onNext: () => void;
  onEdit: () => void;
  onDismiss: (kind: ExceptionKind) => void;
  /** Dismissed finding: change the kind in place, keeping the reason (legacy "other button while dismissed"). */
  onSwitchKind: (kind: ExceptionKind) => void;
  onAddRule: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onAiImprove: () => void;
  /** Enter an expanded view (details only / list + details). */
  onExpand: (kind: 'details' | 'workspace') => void;
  /** Leave the expanded view. */
  onRestoreView: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onUpdateReason: (reason: string) => void;
  /** End-of-Life finding: set the recommended (target) version of one appendix row (`''` clears it). */
  onSetEolTarget: (index: number, target: string) => void;
  onAddNote: (text: string) => void;
  onDeleteNote: (id: string) => void;
  onAddEvidence: (files: File[]) => void;
  onRemoveEvidence: (id: string) => void;
  onConfirmLoose: () => void;
  onRejectLoose: () => void;
}

export interface DetailPaneProps {
  finding: WorkFinding;
  position: number;
  total: number;
  canWrite: boolean;
  /** Expanded view in effect (the control becomes the way back). */
  expand: ExpandMode;
  tab: string;
  onTabChange: (tab: string) => void;
  dismissOpen: boolean;
  onDismissOpenChange: (open: boolean) => void;
  actions: DetailActions;
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="flex min-w-0 items-center gap-2 text-md font-medium text-heading">{children}</dd>
    </div>
  );
}

/** Detail pane: header with id/severity/state, long title, actions, metadata strip, banners and the eight tabs. */
export function DetailPane({ finding: f, position, total, canWrite, expand, tab, onTabChange, dismissOpen, onDismissOpenChange, actions: a }: DetailPaneProps) {
  const { t, n, lang, date } = useI18n();
  const [checks, setChecks] = useState<Record<string, boolean[]>>({});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dismissed = f.state !== 'normal';
  const aiEnabled = useAiSettings((st) => st.aiEnabled);
  const currentKind: ExceptionKind | undefined = f.exception?.kind ?? (f.state === 'excluded' ? 'exclude' : f.state === 'acknowledged' ? 'acknowledge' : f.state === 'temporary' ? 'temporary' : undefined);
  const blocked = blockedKinds(f.state);

  const dismissItems: MenuEntry[] = (['exclude', 'acknowledge', 'temporary'] as const).map((k) => ({
    id: k,
    label: t(KIND_LABEL[k]),
    description: t(`scr.report-findings.dismiss.${k}Hint`),
    onSelect: () => a.onDismiss(k),
  }));
  const switchItems: MenuEntry[] = (['exclude', 'acknowledge', 'temporary'] as const)
    .filter((k) => k !== currentKind)
    .map((k) => ({
      id: k,
      label: t('scr.report-findings.switch.to', { kind: t(KIND_LABEL[k]) }),
      description: blocked.includes(k) ? t('scr.report-findings.switch.tempBlocked') : t('scr.report-findings.switch.keepReason'),
      disabled: blocked.includes(k),
      onSelect: () => a.onSwitchKind(k),
    }));
  const moreItems: MenuEntry[] = [
    { id: 'dup', label: t('scr.report-findings.detail.duplicate'), icon: <LIcon name="duplicate" size={16} />, onSelect: a.onDuplicate },
    { id: 'sep', type: 'separator' },
    { id: 'del', label: t('scr.report-findings.detail.delete'), icon: <LIcon name="trash" size={16} />, destructive: true, onSelect: a.onDelete },
  ];

  const tabs: TabItem[] = [
    { value: 'description', label: t('findings.detail.description'), content: <ReadingText linked>{f.description}</ReadingText> },
    { value: 'impact', label: t('findings.detail.impact'), content: <ReadingText linked>{f.impact}</ReadingText> },
    { value: 'technical', label: t('scr.report-findings.tab.technical'), content: <TechnicalTab finding={f} canWrite={canWrite} onSetEolTarget={a.onSetEolTarget} /> },
    {
      value: 'recommendations',
      label: t('findings.detail.recommendations'),
      content: <RecommendationsTab finding={f} checks={checks[f.id] ?? []} onChange={(next) => setChecks({ ...checks, [f.id]: next })} />,
    },
    { value: 'standards', label: t('scr.report-findings.tab.standards'), content: <StandardsTab finding={f} /> },
    { value: 'evidence', label: t('scr.report-findings.tab.evidence'), count: f.evidence.length, content: <EvidenceTab finding={f} canWrite={canWrite} onAdd={a.onAddEvidence} onRemove={a.onRemoveEvidence} /> },
    { value: 'notes', label: t('scr.report-findings.tab.notes'), count: f.notesList.length, content: <NotesTab notes={f.notesList} canWrite={canWrite} onAdd={a.onAddNote} onDelete={a.onDeleteNote} /> },
    { value: 'exception', label: t('scr.report-findings.tab.exception'), content: <ExceptionTab finding={f} canWrite={canWrite} onDismiss={a.onDismiss} onRestore={a.onRestore} onUpdateReason={a.onUpdateReason} /> },
  ];

  return (
    <article aria-labelledby="finding-title" className="@container flex min-h-full flex-col" data-testid="detail-pane">
      <header className="flex flex-col gap-3 px-8 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={f.severity} signal />
          <IdPill>{f.id}</IdPill>
          <span className="inline-flex items-center gap-1.5">
            <CategoryBadge code={f.category} />
            <span className="text-sm text-muted">{loc(CATEGORY_LABELS[f.category], lang)}</span>
          </span>
          {f.state !== 'normal' && <StateBadge state={f.state} />}
          {f.looseMatch && <StateBadge state="looseMatch" />}
          {f.aiEnriched && (
            <Badge tone="accent" leading={<LIcon name="sparkle" size={12} />}>
              {t('scr.report-findings.detail.aiBadge')}
            </Badge>
          )}
          <div className="ms-auto flex items-center gap-1">
            <span className="me-1 text-sm text-muted tabular-nums" aria-live="polite">
              {t('scr.report-findings.detail.position', { current: n(position), total: n(total) })}
            </span>
            <Tooltip content={`${t('scr.report-findings.detail.prev')} (K)`}>
              <IconButton size="sm" aria-label={t('scr.report-findings.detail.prev')} onClick={a.onPrev} aria-keyshortcuts="K">
                <Icon name="arrow-up" width={16} height={16} />
              </IconButton>
            </Tooltip>
            <Tooltip content={`${t('scr.report-findings.detail.next')} (J)`}>
              <IconButton size="sm" aria-label={t('scr.report-findings.detail.next')} onClick={a.onNext} aria-keyshortcuts="J">
                <Icon name="arrow-down" width={16} height={16} />
              </IconButton>
            </Tooltip>
            {expand === 'off' ? (
              <DropdownMenu
                align="end"
                aria-label={t('scr.report-findings.expand.menu')}
                items={[
                  { id: 'expand-details', label: t('scr.report-findings.expand.details'), description: t('scr.report-findings.expand.detailsHint'), icon: <LIcon name="expand" size={16} />, onSelect: () => a.onExpand('details') },
                  { id: 'expand-workspace', label: t('scr.report-findings.expand.workspace'), description: t('scr.report-findings.expand.workspaceHint'), icon: <LIcon name="expand" size={16} />, onSelect: () => a.onExpand('workspace') },
                ]}
                trigger={
                  <IconButton size="sm" aria-label={t('scr.report-findings.expand.menu')} aria-keyshortcuts="F" data-testid="expand-menu">
                    <LIcon name="expand" size={16} />
                  </IconButton>
                }
              />
            ) : (
              <Tooltip content={`${t('scr.report-findings.expand.restore')} (Esc)`}>
                <IconButton size="sm" aria-label={t('scr.report-findings.expand.restore')} aria-pressed onClick={a.onRestoreView} aria-keyshortcuts="Escape" data-testid="expand-restore-icon">
                  <LIcon name="shrink" size={16} />
                </IconButton>
              </Tooltip>
            )}
          </div>
        </div>

        <h2 id="finding-title" ref={headingRef} tabIndex={-1} className="text-xl leading-snug font-bold text-heading outline-none">
          <bdi dir="auto">{f.title}</bdi>
        </h2>

        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t('scr.report-findings.detail.actions')}>
          {canWrite && (
            <>
              <Button variant="primary" iconStart={<Icon name="edit" width={16} height={16} />} onClick={a.onEdit} aria-keyshortcuts="E">
                {t('common.edit')}
              </Button>
              {dismissed ? (
                <div role="group" aria-label={t('scr.report-findings.switch.group')} className="inline-flex">
                  <Button variant="secondary" className="[--kit-radius-se:0px] [--kit-radius-ee:0px] rounded-e-none" onClick={a.onRestore}>
                    {t('scr.report-findings.exception.restore')}
                  </Button>
                  <DropdownMenu
                    items={switchItems}
                    align="start"
                    aria-label={t('scr.report-findings.switch.menu')}
                    trigger={
                      <IconButton variant="secondary" aria-label={t('scr.report-findings.switch.menu')} className="[--kit-radius-ss:0px] [--kit-radius-es:0px] rounded-s-none border-s-0">
                        <LIcon name="chevronDown" size={16} />
                      </IconButton>
                    }
                  />
                </div>
              ) : (
                <div role="group" aria-label={t('scr.report-findings.dismiss.action')} className="inline-flex">
                  <Button variant="secondary" className="[--kit-radius-se:0px] [--kit-radius-ee:0px] rounded-e-none" onClick={() => a.onDismiss('exclude')} aria-keyshortcuts="D">
                    {t('scr.report-findings.dismiss.action')}
                  </Button>
                  <DropdownMenu
                    items={dismissItems}
                    align="start"
                    open={dismissOpen}
                    onOpenChange={onDismissOpenChange}
                    aria-label={t('scr.report-findings.dismiss.menu')}
                    trigger={
                      <IconButton variant="secondary" aria-label={t('scr.report-findings.dismiss.menu')} className="[--kit-radius-ss:0px] [--kit-radius-es:0px] rounded-s-none border-s-0">
                        <LIcon name="chevronDown" size={16} />
                      </IconButton>
                    }
                  />
                </div>
              )}
              <Button variant="ghost" iconStart={<LIcon name="funnel" size={16} />} onClick={a.onAddRule}>
                {t('scr.report-findings.detail.addRule')}
              </Button>
            </>
          )}
          <Tooltip content={t('scr.report-findings.detail.copy')}>
            <IconButton aria-label={t('scr.report-findings.detail.copy')} onClick={a.onCopy}>
              <LIcon name="copy" size={16} />
            </IconButton>
          </Tooltip>
          {canWrite && (
            <>
              <Tooltip content={aiEnabled ? t('scr.report-findings.detail.ai') : t('scr.report.ai.off')}>
                {/* the span keeps the tooltip alive while the button is disabled (AI off) */}
                <span className="inline-flex">
                  <IconButton aria-label={t('scr.report-findings.detail.ai')} onClick={a.onAiImprove} disabled={!aiEnabled}>
                    <LIcon name="sparkle" size={16} />
                  </IconButton>
                </span>
              </Tooltip>
              <DropdownMenu
                items={moreItems}
                align="start"
                aria-label={t('scr.report-findings.detail.more')}
                trigger={
                  <IconButton aria-label={t('scr.report-findings.detail.more')}>
                    <LIcon name="dots" size={18} strokeWidth={3.4} />
                  </IconButton>
                }
              />
            </>
          )}
        </div>

        <dl className="flex flex-wrap gap-x-7 gap-y-2 border-y border-hairline py-3" data-testid="meta-strip">
          <MetaItem label={t('findings.col.owner')}>
            <Avatar name={f.owner} size="sm" />
            <span className="truncate">{f.owner}</span>
          </MetaItem>
          <MetaItem label={t('scr.report-findings.col.priority')}>
            <span className="font-mono">{priorityCode(f.priority) || '—'}</span>{f.priority ? <span className="ms-2 text-muted">{priorityLabel(f.priority, lang)}</span> : null}
          </MetaItem>
          <MetaItem label={t('findings.col.state')}>{f.state !== 'normal' ? <StateBadge state={f.state} /> : <Badge tone="success" dot>{t('scr.report-findings.status.active')}</Badge>}</MetaItem>
          {f.createdAt ? <MetaItem label={t('scr.report-findings.detail.firstSeen')}>{date(f.createdAt, { dateStyle: 'medium', timeZone: APP_TIME_ZONE })}</MetaItem> : null}
          <MetaItem label={t('scr.report-findings.dup.resources')}>
            <span className="tabular-nums">{n(f.resourceCount)}</span>
          </MetaItem>
        </dl>

        <div className="flex flex-col gap-2 empty:hidden">
          {f.looseMatch && (
            <Banner
              tone="warning"
              title={t('scr.report-findings.banner.loose.title')}
              action={
                canWrite ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={a.onConfirmLoose}>
                      {t('scr.report-findings.banner.loose.confirm')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={a.onRejectLoose}>
                      {t('scr.report-findings.banner.loose.reject')}
                    </Button>
                  </>
                ) : undefined
              }
            >
              {t('scr.report-findings.banner.loose.body')}
            </Banner>
          )}
          {f.wasTempActioned && f.state === 'normal' && (
            <div data-testid="was-temp-banner">
              <Banner tone="info" title={t('scr.report-findings.banner.wasTemp.title')}>
                {t('scr.report-findings.banner.wasTemp.body')}
              </Banner>
            </div>
          )}
          {f.state === 'acknowledged' && <Banner tone="info">{t('scr.report-findings.banner.acknowledged')}</Banner>}
          {f.state === 'temporary' && <Banner tone="info" title={t('scr.report-findings.banner.temporary.title')}>{t('scr.report-findings.banner.temporary.body', { date: date(TODAY, { dateStyle: 'long' }) })}</Banner>}
        </div>
      </header>

      <div className="min-w-0 flex-1 px-8 pt-4 pb-6">
        <Tabs items={tabs} label={t('scr.report-findings.detail.tabs')} value={tab} onValueChange={onTabChange} contentClassName="pt-5" />
      </div>
    </article>
  );
}
