import { useMemo, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { generateFindings, type Finding, type Severity } from '../../lib/syntheticFindings';
import { Card, DistributionBar, IdPill, KeyValueList, RiskTierBadge, Section, SeverityBadge, StateBadge, Badge, type ChartDatum } from '../../kit/data';
import {
  AppShellLayout,
  MasterDetail,
  NotificationsBell,
  PageHeader,
  PreviewRail,
  ReportStepper,
  SaveStatus,
  SearchTrigger,
  Topbar,
  type ReportStep,
  type SaveState,
  type SidebarItem,
} from '../../kit/layout';

const FINDINGS = generateFindings(14);
const SEV_COUNTS: Record<Severity, number> = { critical: 6, high: 23, medium: 41, low: 18, info: 9 };

const primaryBtn = 'inline-flex min-h-[var(--control-h)] items-center gap-2 rounded-md bg-accent px-4 text-md font-medium whitespace-nowrap text-on-accent hover:bg-accent-hover';
const ghostBtn = 'inline-flex min-h-[var(--control-h)] items-center gap-2 rounded-md border border-control bg-input px-4 text-md font-medium whitespace-nowrap text-ink hover:bg-hover';

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-[var(--control-h-sm)] rounded-pill border px-3 text-sm font-medium ${pressed ? 'border-accent bg-accent-tint text-accent' : 'border-control bg-input text-ink hover:bg-hover'}`}
    >
      {children}
    </button>
  );
}

function Frame({ label, height, children }: { label: string; height: number; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="overflow-hidden rounded-lg border border-hairline-strong shadow-2" style={{ blockSize: height }}>
      {children}
    </div>
  );
}

function FindingList({ items, activeId, onSelect }: { items: Finding[]; activeId: string; onSelect: (id: string) => void }) {
  return (
    <ul className="flex flex-col">
      {items.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            aria-current={f.id === activeId ? 'true' : undefined}
            data-dimmed={f.state === 'excluded' || f.state === 'ack' ? 'true' : undefined}
            onClick={() => onSelect(f.id)}
            className={`row-state relative flex w-full flex-col gap-1.5 border-b border-hairline px-4 py-3 text-start ${f.state === 'excluded' || f.state === 'ack' ? 'border-dashed text-dimmed' : ''}`}
          >
            <span className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={f.sev} signal />
              <IdPill>{f.id}</IdPill>
              {f.state && <StateBadge state={f.state} />}
            </span>
            <bdi dir="auto" className="line-clamp-2 text-md text-ink">
              {f.title}
            </bdi>
          </button>
        </li>
      ))}
    </ul>
  );
}

function FindingDetail({ finding, heading }: { finding: Finding; heading: string }) {
  return (
    <article className="flex flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <IdPill>{finding.id}</IdPill>
        <SeverityBadge severity={finding.sev} />
      </div>
      <h3 className="text-xl font-semibold text-heading">
        <bdi dir="auto">{finding.title}</bdi>
      </h3>
      <h4 className="text-md font-semibold text-heading">{heading}</h4>
      <p className="reading text-ink" lang="he" dir="auto">
        {finding.desc}
      </p>
      <KeyValueList items={finding.technical.slice(0, 3).map((x, i) => ({ key: String(i), label: x.split(':')[0] ?? '', value: x.split(':').slice(1).join(':').trim(), mono: true }))} />
    </article>
  );
}

export function LayoutGallery() {
  const { t, lang } = useI18n();
  const L = (he: string, en: string) => (lang === 'he' ? he : en);

  const [activeNav, setActiveNav] = useState('report');
  const [collapsed, setCollapsed] = useState(false);
  const [isAdmin, setIsAdmin] = useState(true);
  const [save, setSave] = useState<SaveState>('saved');
  const [selectedId, setSelectedId] = useState(FINDINGS[0]?.id ?? '');
  const selected = FINDINGS.find((f) => f.id === selectedId) ?? FINDINGS[0];

  const nav = useMemo<SidebarItem[]>(
    () => [
      { id: 'overview', to: '/', label: t('nav.overview'), icon: 'overview', badge: { value: 2, tone: 'danger', label: L('2 סריקות באיחור', '2 overdue scans') } },
      { id: 'report', to: '/report/findings', label: t('nav.report'), icon: 'report', badge: { value: 97, tone: 'neutral', label: L('97 ממצאים', '97 findings') } },
      { id: 'products', to: '/products', label: t('nav.products'), icon: 'products' },
      { id: 'governance', to: '/governance', label: t('nav.governance'), icon: 'governance' },
      { id: 'library', to: '/library', label: t('nav.library'), icon: 'library' },
      { id: 'admin', to: '/admin', label: t('nav.admin'), icon: 'admin', adminOnly: true, pinned: true },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, lang],
  );

  const sevData: ChartDatum[] = (['critical', 'high', 'medium', 'low', 'info'] as const).map((s) => ({ key: s, label: t(`severity.${s}`), value: SEV_COUNTS[s], tone: s }));

  const steps: ReportStep[] = [
    { id: 'details', label: t('steps.details'), state: 'done', detail: L('הושלם · 9 שדות', 'Complete · 9 fields'), to: '/_kit/layout' },
    { id: 'findings', label: t('steps.findings'), state: 'current', detail: L('97 ממצאים · 3 הוחרגו', '97 findings · 3 excluded'), to: '/_kit/layout' },
    { id: 'review', label: t('steps.review'), state: 'attention', warnings: 2, to: '/_kit/layout' },
    { id: 'export', label: t('steps.export'), state: 'disabled', detail: L('ממתין לסקירה', 'Waits for review'), to: '/_kit/layout' },
  ];

  const frameTopbar = {
    title: 'payments-platform · v2.1',
    breadcrumb: [{ label: t('nav.report') }, { label: t('steps.findings') }],
    breadcrumbLabel: `${t('kit.layout.breadcrumb')} (${L('תצוגה', 'preview')})`,
    titleBadge: <Badge tone="warning">{L('טיוטה', 'Draft')}</Badge>,
    saveStatus: <SaveStatus state={save} savedAt="12:16" onRetry={() => setSave('saved')} />,
    notifications: <NotificationsBell count={3} />,
    primaryAction: <button type="button" className={primaryBtn}>{L('ייצוא PDF', 'Export PDF')}</button>,
  };

  const page = (
    <div className="flex h-full min-h-0 flex-col">
      <ReportStepper steps={steps} label={`${t('steps.label')} (${L('תצוגה', 'preview')})`} />
      <div className="flex min-h-0 flex-1">
        <MasterDetail
          id="gallery-shell"
          defaultWidth={380}
          minMaster={300}
          className="flex-1"
          master={<FindingList items={FINDINGS} activeId={selected?.id ?? ''} onSelect={setSelectedId} />}
          detail={selected ? <FindingDetail finding={selected} heading={L('תיאור', 'Description')} /> : null}
        />
        <PreviewRail id="gallery-shell" title={L('תצוגה חיה', 'Live preview')} width={300}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">{L('ציון סיכון', 'Risk score')}</p>
            <RiskTierBadge tier={3} score={47} />
            <DistributionBar data={sevData} label={L('התפלגות חומרה', 'Severity distribution')} legend="inline" />
          </div>
        </PreviewRail>
      </div>
    </div>
  );

  const stepperVariants: Array<{ key: string; title: string; steps: ReportStep[] }> = [
    { key: 'a', title: L('בתהליך: ממצאים נוכחי, סקירה דורשת תשומת לב', 'In progress: findings current, review needs attention'), steps },
    {
      key: 'b',
      title: L('הכול מוכן', 'All ready'),
      steps: steps.map((s) => ({ ...s, state: s.id === 'export' ? 'current' : 'done', detail: s.id === 'export' ? L('מוכן · 3 אזהרות נסגרו', 'Ready · 3 warnings cleared') : L('הושלם', 'Complete') })),
    },
    {
      key: 'c',
      title: L('בסקירה עם אזהרות (נוכחי וגם דורש תשומת לב)', 'In review with warnings (current and attention)'),
      steps: [
        { id: 'details', label: t('steps.details'), state: 'done', to: '/_kit/layout' },
        { id: 'findings', label: t('steps.findings'), state: 'done', to: '/_kit/layout' },
        { id: 'review', label: t('steps.review'), state: 'attention', isCurrent: true, warnings: 1, to: '/_kit/layout' },
        { id: 'export', label: t('steps.export'), state: 'disabled', to: '/_kit/layout' },
      ],
    },
  ];

  const topbarVariants: Array<{ key: string; title: string; node: ReactNode }> = [
    {
      key: 'idle',
      title: L('ברירת מחדל: חיפוש, שמור, התראות, פעולה ראשית', 'Default: search, saved, notifications, primary action'),
      node: (
        <Topbar
          headingLevel={2}
          title={t('nav.overview')}
          breadcrumb={[{ label: L('סביבת עבודה', 'Workspace') }, { label: t('nav.overview') }]}
          breadcrumbLabel={`${t('kit.layout.breadcrumb')} (${L('ברירת מחדל', 'default')})`}
          search={<SearchTrigger onOpenPalette={() => undefined} />}
          saveStatus={<SaveStatus state="saved" savedAt="12:16" />}
          notifications={<NotificationsBell count={3} />}
          primaryAction={<button type="button" className={primaryBtn}>{L('דוח חדש', 'New report')}</button>}
        />
      ),
    },
    {
      key: 'saving',
      title: L('שומר', 'Saving'),
      node: <Topbar headingLevel={2} title={t('nav.report')} search={<SearchTrigger onOpenPalette={() => undefined} />} saveStatus={<SaveStatus state="saving" />} notifications={<NotificationsBell />} />,
    },
    {
      key: 'error',
      title: L('שגיאת שמירה (עם ניסיון חוזר) והרבה התראות', 'Save error (with retry) and many notifications'),
      node: (
        <Topbar
          headingLevel={2}
          title={t('nav.report')}
          titleBadge={<Badge tone="warning">{L('טיוטה', 'Draft')}</Badge>}
          search={<SearchTrigger onOpenPalette={() => undefined} />}
          saveStatus={<SaveStatus state="error" onRetry={() => undefined} />}
          notifications={<NotificationsBell count={120} />}
          primaryAction={<button type="button" className={ghostBtn}>{L('ייצוא CSV', 'Export CSV')}</button>}
        />
      ),
    },
    { key: 'min', title: L('מינימלי: כותרת בלבד', 'Minimal: title only'), node: <Topbar headingLevel={2} title={t('nav.products')} /> },
  ];

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-10 p-6" data-testid="layout-gallery">
      <PageHeader
        title={L('גלריית פריסה', 'Layout gallery')}
        subtitle={L('מעטפת האפליקציה, סרגל צד, סרגל עליון, שלבי דוח, פיצול רשימה/פרטים ולוח תצוגה מקדימה.', 'App shell, sidebar, topbar, report stepper, master/detail split and preview rail.')}
        headingLevel={2}
      />

      <Section
        title={L('מעטפת מלאה', 'Full app shell')}
        subtitle={L('מסגרת חיה: התפריט, תפריט הפרופיל (נושא, צפיפות, שפה) והמחיצה הניתנת לגרירה פועלים.', 'A live frame: navigation, the profile menu (theme, density, language) and the draggable splitter all work.')}
        actions={
          <div className="flex items-center gap-2">
            <Chip pressed={isAdmin} onClick={() => setIsAdmin((v) => !v)}>
              {L('משתמש מנהל', 'Admin user')}
            </Chip>
            <Chip pressed={collapsed} onClick={() => setCollapsed((v) => !v)}>
              {L('סרגל מכווץ', 'Collapsed sidebar')}
            </Chip>
            <Chip pressed={save === 'error'} onClick={() => setSave((s) => (s === 'saved' ? 'saving' : s === 'saving' ? 'error' : 'saved'))}>
              {L('מצב שמירה', 'Save state')}: {save === 'saved' ? L('נשמר', 'saved') : save === 'saving' ? L('שומר', 'saving') : L('שגיאה', 'error')}
            </Chip>
          </div>
        }
      >
        <Frame label={L('תצוגה מקדימה של המעטפת', 'App shell preview')} height={680}>
          <AppShellLayout
            framed
            navItems={nav}
            isAdmin={isAdmin}
            activeId={activeNav}
            onNavigate={(item) => setActiveNav(item.id)}
            collapsed={collapsed}
            onCollapsedChange={setCollapsed}
            navLabel={`${t('nav.label')} (${L('תצוגה', 'preview')})`}
            profile={{ name: L('דנה כהן', 'Dana Cohen'), role: L('יועצת אבטחה', 'Security consultant'), onShowShortcuts: () => undefined, onLogout: () => undefined }}
            topbar={frameTopbar}
            onOpenPalette={() => undefined}
          >
            {page}
          </AppShellLayout>
        </Frame>
      </Section>

      <Section title={L('סרגל צד מכווץ (פס אייקונים)', 'Collapsed sidebar (icon rail)')}>
        <div className="max-w-xl">
          <Frame label={L('סרגל מכווץ', 'Collapsed rail')} height={440}>
            <AppShellLayout
              framed
              navItems={nav}
              isAdmin
              activeId="products"
              collapsed
              onCollapsedChange={() => undefined}
              navLabel={`${t('nav.label')} (${L('מכווץ', 'collapsed')})`}
              profile={{ name: L('דנה כהן', 'Dana Cohen'), role: L('יועצת אבטחה', 'Security consultant') }}
              topbar={{ title: t('nav.products'), breadcrumbLabel: `${t('kit.layout.breadcrumb')} (${L('מכווץ', 'collapsed')})` }}
            >
              <div className="p-6 text-md text-muted">{L('התוכן מקבל את כל הרוחב שנשאר.', 'Content takes the remaining width.')}</div>
            </AppShellLayout>
          </Frame>
        </div>
      </Section>

      <Section title={L('שלבי הדוח', 'Report stepper')} subtitle={L('ניווטי: כל שלב הוא קישור. המצב נאמר גם בטקסט, לא רק בצבע.', 'Navigational: every step is a link. State is spoken, never colour-only.')}>
        <div className="flex flex-col gap-4">
          {stepperVariants.map((v) => (
            <Card key={v.key} title={v.title} flush headingLevel={3}>
              <ReportStepper steps={v.steps} label={`${t('steps.label')} · ${v.key}`} />
            </Card>
          ))}
        </div>
      </Section>

      <Section title={L('סרגל עליון: מצבים', 'Topbar states')}>
        <div className="flex flex-col gap-4">
          {topbarVariants.map((v) => (
            <Card key={v.key} title={v.title} flush headingLevel={3}>
              {v.node}
            </Card>
          ))}
        </div>
      </Section>

      <Section title={L('פיצול רשימה/פרטים ולוח תצוגה מקדימה', 'Master/detail split and preview rail')} subtitle={L('גררו את המחיצה או השתמשו בחיצים (Shift לצעד גדול). הרוחב נשמר ב-localStorage תחת cspm2_split_*.', 'Drag the splitter or use the arrow keys (Shift for bigger steps). The width is remembered in localStorage under cspm2_split_*.')}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="MasterDetail" flush headingLevel={3}>
            <div className="h-80 border-t border-hairline">
              <MasterDetail
                id="gallery-standalone"
                defaultWidth={260}
                minMaster={200}
                minDetail={200}
                master={<FindingList items={FINDINGS.slice(0, 8)} activeId={selected?.id ?? ''} onSelect={setSelectedId} />}
                detail={selected ? <FindingDetail finding={selected} heading={L('תיאור', 'Description')} /> : null}
              />
            </div>
          </Card>
          <Card title="PreviewRail" flush headingLevel={3}>
            <div className="flex h-80 flex-col gap-4 border-t border-hairline">
              <div className="flex min-h-0 flex-1">
                <div className="flex-1 p-4 text-md text-muted">{L('תוכן הדף. הלוח מימין (בצד הסוף) נפתח ונסגר.', 'Page content. The rail at the inline-end opens and folds.')}</div>
                <PreviewRail id="gallery-open" title={L('לוח פתוח', 'Open panel')} width={220} foldBelow={0}>
                  <p className="text-md text-ink">{L('פתוח (רחב מספיק).', 'Open (wide enough).')}</p>
                </PreviewRail>
              </div>
            </div>
          </Card>
          <Card title={L('PreviewRail מקופל מתחת ל-1440', 'PreviewRail folded below 1440')} flush headingLevel={3}>
            <div className="flex h-56 border-t border-hairline">
              <div className="flex-1 p-4 text-md text-muted">{L('הלוח מקופל לפס כשהמסך צר מהסף.', 'The rail folds to a strip when the viewport is narrower than the breakpoint.')}</div>
              <PreviewRail id="gallery-folded" title={L('לוח מקופל', 'Folded panel')} width={220} foldBelow={100000}>
                <p className="text-md text-ink">{L('נפתח לפי בחירת המשתמש.', 'Opened by the user.')}</p>
              </PreviewRail>
            </div>
          </Card>
        </div>
      </Section>
    </div>
  );
}
