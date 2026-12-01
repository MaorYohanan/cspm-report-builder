import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { generateFindings, SEVERITY_ORDER, SEVERITY_RANK, type Finding, type Severity } from '../../lib/syntheticFindings';
import {
  AnchorTabs,
  Banner,
  BarList,
  Badge,
  Card,
  CategoryBadge,
  DataTable,
  DistributionBar,
  Donut,
  EmptyState,
  EnvChip,
  IdPill,
  KeyValueList,
  Keycap,
  LineTrend,
  LoadingSpinner,
  Pagination,
  ProgressBar,
  RiskTierBadge,
  SEV_BAR,
  Section,
  SeverityBadge,
  Skeleton,
  SkeletonText,
  Sparkline,
  StatCard,
  StateBadge,
  StatusBadge,
  Table,
  Tabs,
  TierGauge,
  tierForScore,
  type ChartDatum,
  type DataTableColumn,
} from '../../kit/data';
import { Icon } from '../../kit/layout/Icon';

/* Demo numbers are copied from .plan/ui-upgrade/shared/data.js (fictional report "payments-platform"). */
const SEVERITY_COUNTS: Record<Severity, number> = { critical: 6, high: 23, medium: 41, low: 18, info: 9 };
const KPI_DELTA: Record<Severity, number> = { critical: -2, high: 3, medium: -5, low: 0, info: 0 };
const RISK = 47;
const TREND = [
  { label: 'v1.0', value: 63 },
  { label: 'v1.1', value: 58 },
  { label: 'v2.0', value: 53 },
  { label: 'v2.1', value: 47 },
];
const CATEGORIES = [
  { code: 'CSPM', he: 'תצורת ענן', en: 'Cloud configuration', n: 38 },
  { code: 'EAPM', he: 'הרשאות עודפות', en: 'Excess permissions', n: 24 },
  { code: 'VULN', he: 'חולשות', en: 'Vulnerabilities', n: 19 },
  { code: 'SECR', he: 'סודות חשופים', en: 'Exposed secrets', n: 8 },
  { code: 'HSPM', he: 'תצורת שרתים', en: 'Host configuration', n: 6 },
  { code: 'KSPM', he: 'תצורת Kubernetes', en: 'Kubernetes configuration', n: 2 },
];
const PRODUCTS = [
  { name: 'payments-platform', owner: 'דנה כהן', ownerEn: 'Dana Cohen', env: 'prod', risk: 47, last: '28/11/2026', status: 'overdue' },
  { name: 'customer-portal', owner: 'רוני לוי', ownerEn: 'Roni Levi', env: 'prod', risk: 22, last: '14/11/2026', status: 'dueThisMonth' },
  { name: 'data-lake', owner: 'מיכל ברק', ownerEn: 'Michal Barak', env: 'preprod', risk: 9, last: '02/11/2026', status: 'ok' },
  { name: 'internal-tools', owner: 'איתי שמש', ownerEn: 'Itay Shemesh', env: 'dev', risk: 71, last: '—', status: 'noScans' },
] as const;

const FINDINGS = generateFindings(3000);
const STATE_DIMMED = new Set(['excluded', 'ack']);

function Block({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-full' : undefined}>
      <h3 className="mb-2 text-sm font-semibold text-muted">{title}</h3>
      {children}
    </div>
  );
}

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

type TableMode = 'plain' | 'grouped' | 'loading' | 'empty';

function FindingsTableDemo() {
  const { t, tp, lang } = useI18n();
  const L = (he: string, en: string) => (lang === 'he' ? he : en);
  const [mode, setMode] = useState<TableMode>('grouped');
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set([FINDINGS[1]?.id ?? '', FINDINGS[2]?.id ?? '', FINDINGS[3]?.id ?? '']));

  const columns = useMemo<DataTableColumn<Finding>[]>(
    () => [
      { id: 'sev', header: t('findings.col.severity'), width: '116px', sortValue: (f) => SEVERITY_RANK[f.sev], cell: (f) => <SeverityBadge severity={f.sev} signal /> },
      { id: 'id', header: t('findings.col.id'), width: '96px', sortValue: (f) => f.id, cell: (f) => <IdPill>{f.id}</IdPill> },
      {
        id: 'title',
        header: t('findings.col.title'),
        sortValue: (f) => f.title,
        cell: (f) => (
          <bdi dir="auto" className="line-clamp-2 min-w-0 break-words compact:line-clamp-1">
            {f.title}
          </bdi>
        ),
      },
      { id: 'state', header: t('findings.col.state'), width: '124px', cell: (f) => (f.state ? <StateBadge state={f.state} /> : null) },
      { id: 'owner', header: t('findings.col.owner'), width: '104px', sortValue: (f) => f.owner, cell: (f) => <span className="truncate text-sm">{f.owner}</span> },
    ],
    [t],
  );

  const groupBy = useMemo(
    () => ({
      getKey: (f: Finding) => f.sev,
      order: SEVERITY_ORDER,
      renderLabel: (key: string) => <SeverityBadge severity={key as Severity} signal />,
    }),
    [],
  );


  return (
        <Card
          title={L('טבלת נתונים: 3,000 ממצאים', 'Data table: 3,000 findings')}
          subtitle={L('J/K או חיצים לניווט, X או רווח לסימון, Shift+לחיצה לטווח, Ctrl+A לבחירת הכל', 'J/K or arrows to move, X or Space to select, Shift+click for a range, Ctrl+A to select all')}
          actions={
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={L('מצב הטבלה', 'Table mode')}>
              <Chip pressed={mode === 'plain'} onClick={() => setMode('plain')}>
                {L('רגיל', 'Plain')}
              </Chip>
              <Chip pressed={mode === 'grouped'} onClick={() => setMode('grouped')}>
                {L('מקובץ לפי חומרה', 'Grouped by severity')}
              </Chip>
              <Chip pressed={mode === 'loading'} onClick={() => setMode('loading')}>
                {L('טעינה', 'Loading')}
              </Chip>
              <Chip pressed={mode === 'empty'} onClick={() => setMode('empty')}>
                {L('ריק', 'Empty')}
              </Chip>
            </div>
          }
          flush
          bodyClassName="px-4 pb-4"
        >
          <div className="mb-2 flex items-center gap-3 text-sm text-muted">
            <span>{tp('findings.selected', selected.size)}</span>
            <Keycap>J</Keycap>
            <Keycap>K</Keycap>
            <Keycap>X</Keycap>
            {mode === 'grouped' && <span className="text-xs">{L('מוחרגים והוכרו מוצגים עמומים', 'Excluded and acknowledged rows are dimmed')}</span>}
          </div>
          <DataTable
            className="h-[520px]"
            ariaLabel={L('ממצאים', 'Findings')}
            data={mode === 'empty' ? [] : FINDINGS}
            columns={columns}
            getRowId={(f) => f.id}
            getRowLabel={(f) => f.id}
            selectable
            selectedIds={selected}
            onSelectedIdsChange={setSelected}
            loading={mode === 'loading'}
            {...(mode === 'grouped' ? { groupBy } : {})}
            rowEdge={(f) => SEV_BAR[f.sev]}
            isRowDimmed={(f) => STATE_DIMMED.has(f.state)}
            emptyState={<EmptyState icon="search-empty" title={L('אין ממצאים התואמים את הסינון', 'No findings match the filters')} hint={L('נקו את הסינון כדי לראות את כל הממצאים.', 'Clear the filters to see every finding.')} />}
          />
        </Card>
  );
}

/** The five row states side by side (static preview: hover is forced with data-preview-hover so it can be seen without a pointer). */
function RowStatesDemo() {
  const { lang } = useI18n();
  const L = (he: string, en: string) => (lang === 'he' ? he : en);
  const rows: { key: string; label: string; hint: string; attrs: Record<string, string>; edge?: boolean }[] = [
    { key: 'normal', label: L('רגיל', 'Normal'), hint: L('משטח הטבלה', 'The table surface'), attrs: {} },
    { key: 'hover', label: L('ריחוף', 'Hover'), hint: L('הילה ניטרלית + פס דק של 2px בצבע ריחוף', 'Neutral wash + thin 2px bar in the hover colour'), attrs: { 'data-preview-hover': 'true' } },
    { key: 'selected', label: L('נבחר', 'Selected'), hint: L('גוון מבטא חזק + פס מלא של 4px + סימון', 'Strong accent tint + solid 4px bar + check'), attrs: { 'data-selected': 'true' } },
    { key: 'dimmed', label: L('עמום (מוחרג / הוכר)', 'Dimmed (excluded / acknowledged)'), hint: L('משטח שקוע, טקסט עמום, קו מקווקו, צבעים דהויים', 'Recessed surface, dimmed text, dashed rule, muted colours'), attrs: { 'data-dimmed': 'true' } },
    { key: 'dimmed-hover', label: L('עמום + ריחוף', 'Dimmed + hover'), hint: L('הריחוף עדיין נראה על שורה עמומה', 'The hover cue still shows on a dimmed row'), attrs: { 'data-dimmed': 'true', 'data-preview-hover': 'true' } },
    { key: 'selected-hover', label: L('נבחר + ריחוף', 'Selected + hover'), hint: L('הגוון נשמר, מסגרת דקה מסמנת את המצביע', 'Tint kept, a thin outline marks the pointer'), attrs: { 'data-selected': 'true', 'data-preview-hover': 'true' } },
  ];
  return (
    <Card title={L('מצבי שורה', 'Row states')} subtitle={L('חמישה מצבים שאי אפשר לבלבל ביניהם בכל ערכת נושא. כותרת הקבוצה היא פס, לא שורה, ואינה מגיבה לעכבר.', 'Five states that cannot be confused in any theme. A group header is a bar, not a row, and does not react to the pointer.')}>
      <div role="group" aria-label={L('מצבי שורה', 'Row states')} className="overflow-hidden rounded-lg border border-hairline bg-surface" data-testid="row-states-demo">
        <div className="row-group flex h-[34px] items-center gap-3 ps-3 pe-3" data-testid="row-states-group">
          <SeverityBadge severity="critical" signal />
          <span className="text-xs font-semibold tracking-wide text-muted uppercase tabular-nums">3</span>
          <span className="text-xs text-muted">{L('כותרת קבוצה (פס, לא אינטראקטיבי)', 'Group header (a bar, not interactive)')}</span>
        </div>
        {rows.map((r) => (
          <div
            key={r.key}
            data-state-demo={r.key}
            className={`row-state row-static grid min-h-14 grid-cols-[minmax(0,12rem)_1fr] items-center gap-3 border-b border-hairline ps-3 pe-3 last:border-b-0 ${r.attrs['data-dimmed'] ? 'border-dashed text-dimmed' : 'text-ink'}`}
            {...r.attrs}
          >
            <span className="flex items-center gap-2 text-md font-semibold">
              {r.attrs['data-selected'] && <Icon name="check" width={16} height={16} className="text-accent" />}
              {r.label}
            </span>
            <span className="text-sm">{r.hint}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function DataGallery() {
  const { t, lang } = useI18n();
  const L = (he: string, en: string) => (lang === 'he' ? he : en);

  const sevData: ChartDatum[] = SEVERITY_ORDER.map((s) => ({ key: s, label: t(`severity.${s}`), value: SEVERITY_COUNTS[s], tone: s }));
  const total = SEVERITY_ORDER.reduce((sum, s) => sum + SEVERITY_COUNTS[s], 0);
  const riskTier = tierForScore(RISK);

  // ---- tabs / pagination
  const [page, setPage] = useState(3);
  const anchorRoot = useRef<HTMLDivElement>(null);
  const anchors = [
    { id: 'gal-anchor-desc', label: L('תיאור', 'Description') },
    { id: 'gal-anchor-impact', label: L('השפעה', 'Impact') },
    { id: 'gal-anchor-tech', label: L('פרטים טכניים', 'Technical'), count: 4 },
  ];

  const scanColumns = [
    { id: 'name', header: L('מוצר', 'Product'), cell: (p: (typeof PRODUCTS)[number]) => <span className="font-semibold text-accent">{p.name}</span> },
    { id: 'owner', header: L('אחראי', 'Owner'), cell: (p: (typeof PRODUCTS)[number]) => <span>{lang === 'he' ? p.owner : p.ownerEn}</span> },
    { id: 'env', header: L('סביבה', 'Environment'), cell: (p: (typeof PRODUCTS)[number]) => <EnvChip env={p.env} /> },
    { id: 'last', header: L('סריקה אחרונה', 'Last scan'), cell: (p: (typeof PRODUCTS)[number]) => <bdi dir="ltr">{p.last}</bdi> },
    { id: 'status', header: L('סטטוס', 'Status'), cell: (p: (typeof PRODUCTS)[number]) => <StatusBadge status={p.status} /> },
    { id: 'risk', header: L('דרגת סיכון', 'Risk tier'), align: 'end' as const, cell: (p: (typeof PRODUCTS)[number]) => <RiskTierBadge tier={tierForScore(p.risk)} score={p.risk} /> },
  ];

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-10 p-6" data-testid="data-gallery">
      <header>
        <h2 className="text-2xl font-bold text-heading">{L('גלריית רכיבי נתונים', 'Data components gallery')}</h2>
        <p className="mt-1 text-md text-muted">{L('תגיות, כרטיסים, טבלאות וגרפים בכל ערכות הנושא והצפיפויות.', 'Badges, cards, tables and charts in every theme and density.')}</p>
      </header>

      <Section title={L('משפחת התגיות', 'Badge family')}>
        <Card>
          <div className="grid gap-5 md:grid-cols-2">
            <Block title={L('חומרה (נקודה)', 'Severity (dot)')}>
              <div className="flex flex-wrap gap-2">
                {SEVERITY_ORDER.map((s) => (
                  <SeverityBadge key={s} severity={s} />
                ))}
              </div>
            </Block>
            <Block title={L('חומרה (סמל 4 שלבים)', 'Severity (4-step signal)')}>
              <div className="flex flex-wrap gap-2">
                {SEVERITY_ORDER.map((s) => (
                  <SeverityBadge key={s} severity={s} signal />
                ))}
              </div>
            </Block>
            <Block title={L('מצב ממצא', 'Finding state')}>
              <div className="flex flex-wrap gap-2">
                <StateBadge state="temporary" />
                <StateBadge state="acknowledged" />
                <StateBadge state="excluded" />
                <StateBadge state="looseMatch" />
              </div>
            </Block>
            <Block title={L('סטטוס סריקה', 'Scan status')}>
              <div className="flex flex-wrap gap-2">
                <StatusBadge status="overdue" />
                <StatusBadge status="dueThisMonth" />
                <StatusBadge status="ok" />
                <StatusBadge status="noScans" />
              </div>
            </Block>
            <Block title={L('קטגוריה, סביבה, מזהה', 'Category, environment, id')}>
              <div className="flex flex-wrap items-center gap-2">
                {CATEGORIES.slice(0, 4).map((c) => (
                  <CategoryBadge key={c.code} code={c.code} />
                ))}
                <EnvChip env="prod" />
                <EnvChip env="preprod" />
                <EnvChip env="dev" />
                <EnvChip env="test" />
                <IdPill>EAPM-003</IdPill>
              </div>
            </Block>
            <Block title={L('דרגת סיכון', 'Risk tier')}>
              <div className="flex flex-wrap gap-2">
                <RiskTierBadge tier={1} score={9} />
                <RiskTierBadge tier={2} score={22} />
                <RiskTierBadge tier={3} score={47} />
                <RiskTierBadge tier={4} score={71} />
              </div>
            </Block>
            <Block title={L('מקשים', 'Keycaps')}>
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <Keycap>J</Keycap>
                <Keycap>K</Keycap>
                {L('מעבר בין ממצאים', 'move between findings')}
                <Keycap>Ctrl</Keycap>
                <Keycap>K</Keycap>
                <Keycap>Enter</Keycap>
              </div>
            </Block>
            <Block title={L('תגית בסיס (Badge)', 'Base badge')}>
              <div className="flex flex-wrap gap-2">
                <Badge tone="accent" icon="info">
                  {L('חדש', 'New')}
                </Badge>
                <Badge tone="success" dot>
                  {L('פורסם', 'Published')}
                </Badge>
                <Badge tone="neutral">{L('טיוטה', 'Draft')}</Badge>
              </div>
            </Block>
          </div>
        </Card>
      </Section>

      <Section title={L('כרטיסים ומדדים', 'Cards and KPIs')}>
        <div className="grid grid-cols-[1.4fr_repeat(4,1fr)] gap-4 max-lg:grid-cols-2">
          <StatCard
            label={L('ציון סיכון · payments-platform', 'Risk score · payments-platform')}
            value={RISK}
            edge={{ tier: riskTier }}
            delta={{ value: -6, polarity: 'lower-is-better', label: L('מהסריקה הקודמת', 'vs previous') }}
            sparkline={{ values: TREND.map((p) => p.value), label: L('מגמת ציון הסיכון', 'Risk score trend'), tone: `tier-${riskTier}` }}
            hint={<RiskTierBadge tier={riskTier} score={RISK} />}
          />
          {(['critical', 'high', 'medium', 'low'] as const).map((s) => (
            <StatCard
              key={s}
              label={t(`severity.${s}`)}
              value={SEVERITY_COUNTS[s]}
              edge={{ severity: s }}
              delta={{ value: KPI_DELTA[s], polarity: 'lower-is-better', label: L('מהסריקה הקודמת', 'vs previous') }}
            />
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <Card title={L('כרטיס עם כותרת ופעולות', 'Card with title and actions')} subtitle={L('כותרת משנה', 'Subtitle')} actions={<Badge tone="info">{L('טיוטה', 'Draft')}</Badge>}>
            <p className="text-md text-ink">{L('גוף הכרטיס. מכיל תוכן חופשי.', 'Card body with free content.')}</p>
          </Card>
          <Card title={L('כרטיס עם קצה חומרה', 'Card with severity edge')} edge={{ severity: 'critical' }}>
            <p className="text-md text-ink">{L('הקצה הצבעוני מופיע בצד ההתחלה.', 'The coloured edge sits on the inline-start side.')}</p>
          </Card>
          <Card title={L('פאנל שטוח', 'Flat panel')} tone="sunken">
            <p className="text-md text-ink">{L('משטח שקוע לקיבוץ משני.', 'Inset surface for secondary grouping.')}</p>
          </Card>
        </div>
      </Section>

      <Section title={L('הודעות', 'Banners')}>
        <div className="grid gap-3 md:grid-cols-2">
          <Banner tone="info" title={L('הדוח נשמר כטיוטה', 'The report is saved as a draft')}>
            {L('אפשר להמשיך לערוך בכל שלב.', 'You can keep editing at any step.')}
          </Banner>
          <Banner tone="success" title={L('הייבוא הושלם', 'Import finished')} onDismiss={() => undefined}>
            {L('יובאו 38 ממצאים מ-Wiz.', '38 findings imported from Wiz.')}
          </Banner>
          <Banner tone="warning" title={L('שדות חסרים בסקירה', 'Missing fields in review')} action={<a href="#gallery" className="text-sm font-medium text-accent underline">{L('מעבר לסקירה', 'Go to review')}</a>}>
            {L('2 שדות חובה עדיין ריקים.', '2 required fields are still empty.')}
          </Banner>
          <Banner tone="danger" title={L('הסריקה נכשלה חלקית', 'Scan partially failed')} onDismiss={() => undefined}>
            {L('2 מתוך 12 סוגי שאילתות לא הוחזרו.', '2 of 12 query types returned nothing.')}
          </Banner>
        </div>
      </Section>

      <Section title={L('מצבים ריקים וטעינה', 'Empty and loading states')}>
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <EmptyState
              icon="inbox"
              title={L('אין עדיין ממצאים', 'No findings yet')}
              hint={L('ייבאו ממצאים מ-Wiz או הוסיפו ממצא ידנית.', 'Import findings from Wiz or add one manually.')}
              actions={
                <>
                  <button type="button" className="min-h-[var(--control-h)] rounded-md bg-accent px-4 text-md font-medium text-on-accent hover:bg-accent-hover">
                    {L('ייבוא מ-Wiz', 'Import from Wiz')}
                  </button>
                  <button type="button" className="min-h-[var(--control-h)] rounded-md border border-control bg-input px-4 text-md font-medium text-ink hover:bg-hover">
                    {L('הוספת ממצא', 'Add finding')}
                  </button>
                </>
              }
            />
          </Card>
          <Card>
            <EmptyState compact icon="search-empty" title={L('לא נמצאו תוצאות', 'No results')} hint={L('נסו לשנות את הסינון.', 'Try changing the filters.')} />
          </Card>
          <Card title={L('טעינה', 'Loading')}>
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-3 text-md text-muted">
                <LoadingSpinner label={L('טוען', 'Loading')} />
                {L('טוען נתונים…', 'Loading data…')}
              </div>
              <SkeletonText lines={3} />
              <div className="flex items-center gap-3">
                <Skeleton className="size-9 rounded-pill" />
                <Skeleton className="h-4 w-1/2" />
              </div>
              <ProgressBar value={62} label={L('התקדמות הייבוא', 'Import progress')} showValue />
              <ProgressBar value={100} tone="success" label={L('הושלם', 'Complete')} />
              <ProgressBar value={30} tone="warning" label={L('אזהרה', 'Warning')} />
            </div>
          </Card>
        </div>
      </Section>

      <Section title={L('לשוניות, עימוד ופרטים טכניים', 'Tabs, pagination and technical details')}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={L('לשוניות (Radix)', 'Tabs (Radix)')}>
            <Tabs
              label={L('פרטי ממצא', 'Finding details')}
              items={[
                { value: 'desc', label: L('תיאור', 'Description'), content: <p className="reading text-ink" dir="auto">{L('לחשבון השירות מוקצה תפקיד Owner ברמת הפרויקט.', 'The service account holds the Owner role at project level.')}</p> },
                { value: 'impact', label: L('השפעה', 'Impact'), content: <p className="reading text-ink" dir="auto">{L('פגיעה בחשבון מאפשרת השתלטות על הפרויקט.', 'Compromising the account allows project takeover.')}</p> },
                { value: 'recs', label: L('המלצות', 'Recommendations'), count: 3, content: <p className="reading text-ink" dir="auto">{L('להסיר את ההרשאה העודפת.', 'Remove the excess permission.')}</p> },
                { value: 'ex', label: L('חריגה', 'Exception'), disabled: true },
              ]}
            />
          </Card>
          <Card title={L('לשוניות עוגן (גלילה)', 'Anchor tabs (scroll-spy)')}>
            <AnchorTabs items={anchors} label={L('קטעי הממצא', 'Finding sections')} scrollRoot={anchorRoot} />
            <div ref={anchorRoot} tabIndex={0} aria-label={L('תוכן הממצא', 'Finding content')} role="region" className="mt-3 h-44 overflow-auto rounded-md border border-hairline p-4">
              {anchors.map((a, i) => (
                <section key={a.id} id={a.id} className="mb-6">
                  <h4 className="mb-1 text-md font-semibold text-heading">{a.label}</h4>
                  <p className="text-md text-ink" dir="auto">
                    {L('טקסט הדגמה לגלילה. '.repeat(10 + i * 4), 'Demo text to scroll through. '.repeat(10 + i * 4))}
                  </p>
                </section>
              ))}
            </div>
          </Card>
          <Card title={L('עימוד', 'Pagination')}>
            <Pagination page={page} pageCount={12} total={238} pageSize={20} onPageChange={setPage} />
          </Card>
          <Card title={L('פרטים טכניים', 'Technical details')}>
            <KeyValueList
              items={[
                { key: 'principal', label: 'Principal', value: 'sa-deploy@acme-prod.iam.gserviceaccount.com', mono: true },
                { key: 'project', label: 'Project', value: 'acme-prod', mono: true },
                { key: 'role', label: 'Role', value: 'roles/owner', mono: true },
                { key: 'note', label: L('הערה', 'Note'), value: L('חשבון פריסה ללא תפוגה', 'Deployment account without expiry') },
                { key: 'ref', label: L('הפניה', 'Reference'), value: L('פורטל Wiz', 'Wiz portal'), reference: { href: 'https://app.wiz.io/issues' } },
              ]}
            />
          </Card>
        </div>
      </Section>

      <Section title={L('גרפים', 'Charts')} subtitle={L('SVG פשוט, נגישים: תמונה עם שם ולצדה טבלת נתונים מוסתרת.', 'Plain SVG, accessible: a named image plus a visually hidden data table.')}>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title={L('התפלגות חומרה', 'Severity distribution')} subtitle={`${total} ${L('ממצאים', 'findings')}`}>
            <DistributionBar data={sevData} label={L('התפלגות הממצאים לפי חומרה', 'Findings by severity')} />
          </Card>
          <Card title={L('ממצאים לפי קטגוריה', 'Findings by category')}>
            <BarList
              label={L('ממצאים לפי קטגוריה', 'Findings by category')}
              items={CATEGORIES.map((c) => ({
                key: c.code,
                label: (
                  <>
                    <CategoryBadge code={c.code} />
                    <span className="truncate">{L(c.he, c.en)}</span>
                  </>
                ),
                value: c.n,
              }))}
            />
          </Card>
          <Card title={L('מגמת סיכון לפי גרסה', 'Risk trend by version')} subtitle={L('הישן ביותר בצד ההתחלה (לפי כיוון הקריאה)', 'Oldest at the start edge (reading direction)')}>
            <LineTrend points={TREND} label={L('ציון הסיכון בכל גרסה', 'Risk score per version')} lastTone="tier-3" />
          </Card>
          <Card title={L('טבעת חומרה', 'Severity donut')}>
            <Donut data={sevData} label={L('התפלגות הממצאים לפי חומרה', 'Findings by severity')} centerLabel={L('ממצאים', 'findings')} />
          </Card>
          <Card title={L('מגמה, ציר זמן LTR', 'Trend, LTR time axis')} subtitle={L('כיוון זמן קבוע: הישן תמיד בצד שמאל', 'Fixed time direction: oldest point first, LTR')}>
            <LineTrend points={TREND} label={L('ציון הסיכון בכל גרסה (ציר LTR)', 'Risk score per version (LTR axis)')} timeDirection="ltr" lastTone="tier-3" height={170} />
          </Card>
          <Card title={L('מד דרגת סיכון', 'Tier gauge')}>
            <div className="flex flex-col gap-4">
              {[9, 22, 47, 71].map((s) => (
                <div key={s} className="flex items-center gap-3">
                  <span className="w-10 text-lg font-bold text-heading tabular-nums">{s}</span>
                  <TierGauge score={s} label={L('ציון סיכון', 'Risk score')} className="flex-1" />
                </div>
              ))}
            </div>
          </Card>
          <Card title={L('גרף זעיר', 'Sparkline')}>
            <div className="flex flex-wrap items-center gap-6">
              <Sparkline values={[63, 58, 53, 47]} label={L('מגמת סיכון יורדת', 'Falling risk trend')} tone="tier-3" />
              <Sparkline values={[5, 9, 8, 14, 19]} label={L('מגמה עולה', 'Rising trend')} tone="high" />
              <Sparkline values={[7, 7, 7]} label={L('מגמה שטוחה', 'Flat trend')} tone="neutral" />
            </div>
          </Card>
        </div>
      </Section>

      <Section title={L('טבלאות', 'Tables')}>
        <Card title={L('טבלה סטטית: סריקות לביצוע', 'Static table: scans due')} flush>
          <Table
            caption={L('סריקות לביצוע', 'Scans due')}
            data={[...PRODUCTS]}
            getRowId={(p) => p.name}
            columns={scanColumns}
          />
        </Card>
        <RowStatesDemo />
        <FindingsTableDemo />
      </Section>

      <p className="flex items-center gap-2 text-sm text-muted">
        <Icon name="info" width={16} height={16} />
        {L('כל הרכיבים נבנו מטוקנים בלבד ונבדקים בשלוש ערכות הנושא.', 'Every component is built from tokens only and checked in all three themes.')}
      </p>
    </div>
  );
}
