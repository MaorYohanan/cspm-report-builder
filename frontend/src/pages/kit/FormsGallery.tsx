import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import {
  Button,
  Checkbox,
  ChipGroup,
  Combobox,
  DatePicker,
  Field,
  FileDropZone,
  FormSection,
  FORM_SPAN_FULL,
  IconButton,
  Input,
  Kbd,
  KitIcon,
  RadioGroup,
  SearchField,
  SegmentedControl,
  Select,
  SplitButton,
  Switch,
  Textarea,
  type ComboboxOption,
  type SelectOption,
} from '../../kit/forms';

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-hairline bg-surface p-5">
      <h2 className="text-lg font-semibold text-heading">{title}</h2>
      {note && <p className="mt-1 mb-4 text-sm text-muted">{note}</p>}
      {!note && <div className="mb-4" />}
      {children}
    </section>
  );
}

function Row({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {label && <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</h3>}
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

const SUBSCRIPTIONS: ComboboxOption[] = [
  { value: 'acme-prod', label: 'acme-prod', description: 'GCP · payments-platform' },
  { value: 'acme-data', label: 'acme-data', description: 'GCP · data-lake' },
  { value: 'acme-sandbox', label: 'acme-sandbox', description: 'GCP · sandbox' },
  { value: 'customer-portal-prod', label: 'customer-portal-prod', description: 'Azure · customer-portal' },
  { value: 'internal-tools-dev', label: 'internal-tools-dev', description: 'AWS · internal-tools' },
];

/** Async demo: typing triggers a fake 700 ms server search; shows loading and empty states. */
function AsyncCombobox({ lang }: { lang: 'he' | 'en' }) {
  const [value, setValue] = useState<string | null>(null);
  const [options, setOptions] = useState<ComboboxOption[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const search = (q: string) => {
    clearTimeout(timer.current);
    setLoading(true);
    timer.current = setTimeout(() => {
      setOptions(SUBSCRIPTIONS.filter((o) => o.label.includes(q.trim().toLowerCase())));
      setLoading(false);
    }, 700);
  };
  return (
    <Combobox
      aria-label={lang === 'he' ? 'חיפוש מנוי ב-Wiz' : 'Search Wiz subscription'}
      options={options}
      value={value}
      onValueChange={setValue}
      onInputChange={search}
      filter={false}
      loading={loading}
      clearable
      placeholder={lang === 'he' ? 'הקלידו שם מנוי (למשל acme)' : 'Type a subscription name (e.g. acme)'}
    />
  );
}

export function FormsGallery() {
  const { lang } = useI18n();
  const x = (he: string, en: string) => (lang === 'he' ? he : en);

  const [title, setTitle] = useState('Service account with Owner role on project is not restricted');
  const [desc, setDesc] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('EAPM');
  const [sub, setSub] = useState<string | null>('acme-prod');
  const [agree, setAgree] = useState(true);
  const [switchOn, setSwitchOn] = useState(true);
  const [radio, setRadio] = useState('exclude');
  const [view, setView] = useState('list');
  const [due, setDue] = useState<Date | null>(new Date(2026, 11, 30));
  const [badDue, setBadDue] = useState<Date | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [single, setSingle] = useState<File[]>([]);
  const [sev, setSev] = useState<string[]>(['critical', 'high']);
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState('roni');

  const categories: SelectOption[] = [
    { value: 'EAPM', label: x('הרשאות עודפות · EAPM', 'Excessive permissions · EAPM'), description: x('24 ממצאים', '24 findings') },
    { value: 'CSPM', label: x('תצורת ענן · CSPM', 'Cloud configuration · CSPM'), description: x('38 ממצאים', '38 findings') },
    { value: 'VULN', label: x('חולשות · VULN', 'Vulnerabilities · VULN'), description: x('19 ממצאים', '19 findings') },
    { value: 'SECR', label: x('סודות חשופים · SECR', 'Exposed secrets · SECR'), description: x('8 ממצאים', '8 findings') },
    { value: 'HSPM', label: x('תצורת שרתים · HSPM', 'Host configuration · HSPM'), disabled: true },
  ];
  const owners: SelectOption[] = [
    { value: 'roni', label: x('רוני לוי', 'Roni Levi') },
    { value: 'michal', label: x('מיכל ברק', 'Michal Barak') },
    { value: 'itai', label: x('איתי שמש', 'Itai Shemesh') },
    { value: 'long', label: x('שם ארוך במיוחד של בעל תחום אחריות מהצוות הרחב של אבטחת מידע בענן', 'An extremely long owner name from the wider cloud security team') },
  ];
  const severityOptions = [
    { value: 'critical', label: x('קריטי', 'Critical'), count: 6, tone: 'critical' as const },
    { value: 'high', label: x('גבוה', 'High'), count: 23, tone: 'high' as const },
    { value: 'medium', label: x('בינוני', 'Medium'), count: 41, tone: 'medium' as const },
    { value: 'low', label: x('נמוך', 'Low'), count: 18, tone: 'low' as const },
    { value: 'info', label: x('מידע', 'Info'), count: 9, tone: 'info' as const },
  ];

  const dismissItems = [
    { id: 'exclude', label: x('החרג ממצא', 'Exclude finding'), description: x('לא יופיע בדוח', 'Left out of the report'), onSelect: () => undefined },
    { id: 'ack', label: x('אשר כמקובל', 'Acknowledge'), onSelect: () => undefined },
    { id: 'temp', label: x('חריגה זמנית…', 'Temporary exception…'), shortcut: ['T'], onSelect: () => undefined },
  ];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6" data-testid="forms-gallery">
      <p className="rounded-md border border-hairline bg-sunken px-4 py-3 text-sm text-muted">
        {x(
          'גלריית רכיבי טפסים. כדי לראות את טבעת המיקוד לחצו Tab; החלפת ערכת נושא, שפה וצפיפות נעשית בסרגל העליון. כל המצבים (ברירת מחדל, מושבת, טעינה, שגיאה, טקסט ארוך) מוצגים להלן.',
          'Forms component gallery. Press Tab to see the focus ring; theme, language and density switch in the top bar. Every state (default, disabled, loading, invalid, long text) is shown below.',
        )}
      </p>

      <Section title={x('כפתורים', 'Buttons')}>
        <div className="flex flex-col gap-5">
          <Row label={x('וריאנטים', 'Variants')}>
            <Button variant="primary">{x('שמירה', 'Save')}</Button>
            <Button variant="secondary">{x('עריכה', 'Edit')}</Button>
            <Button variant="ghost">{x('ביטול', 'Cancel')}</Button>
            <Button variant="danger">{x('מחיקה', 'Delete')}</Button>
          </Row>
          <Row label={x('גדלים (sm / md / lg)', 'Sizes (sm / md / lg)')}>
            <Button size="sm" variant="primary">{x('קטן', 'Small')}</Button>
            <Button size="md" variant="primary">{x('בינוני', 'Medium')}</Button>
            <Button size="lg" variant="primary">{x('גדול', 'Large')}</Button>
          </Row>
          <Row label={x('עם אייקון, מושבת, טעינה', 'With icon, disabled, loading')}>
            <Button variant="primary" iconStart={<KitIcon name="plus" />}>{x('הוספת ממצא', 'Add finding')}</Button>
            <Button variant="secondary" iconEnd={<KitIcon name="chevronEnd" />}>{x('המשך', 'Continue')}</Button>
            <Button variant="primary" disabled>{x('מושבת', 'Disabled')}</Button>
            <Button variant="secondary" disabled>{x('מושבת', 'Disabled')}</Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={() => {
                setBusy(true);
                setTimeout(() => setBusy(false), 2000);
              }}
            >
              {busy ? x('שומר…', 'Saving…') : x('שמירה (לחצו)', 'Save (click)')}
            </Button>
            <Button variant="danger" loading>{x('מוחק…', 'Deleting…')}</Button>
          </Row>
          <Row label={x('אייקון בלבד (aria-label חובה)', 'Icon only (aria-label required)')}>
            <IconButton aria-label={x('הוספה', 'Add')} variant="primary"><KitIcon name="plus" /></IconButton>
            <IconButton aria-label={x('חיפוש', 'Search')} variant="secondary"><KitIcon name="search" /></IconButton>
            <IconButton aria-label={x('מחיקה', 'Delete')} variant="ghost"><KitIcon name="trash" /></IconButton>
            <IconButton aria-label={x('סגירה', 'Close')} variant="ghost" size="sm"><KitIcon name="x" size={16} /></IconButton>
            <IconButton aria-label={x('טוען', 'Loading')} variant="secondary" loading><KitIcon name="plus" /></IconButton>
          </Row>
          <Row label={x('כפתור מפוצל (החרגה / אישור / זמני)', 'Split button (exclude / acknowledge / temporary)')}>
            <SplitButton label={x('החרגה', 'Exclude')} onClick={() => undefined} items={dismissItems} />
            <SplitButton label={x('החרגה', 'Exclude')} variant="primary" onClick={() => undefined} items={dismissItems} />
            <SplitButton label={x('החרגה', 'Exclude')} size="sm" onClick={() => undefined} items={dismissItems} />
            <SplitButton label={x('החרגה', 'Exclude')} disabled onClick={() => undefined} items={dismissItems} />
          </Row>
        </div>
      </Section>

      <Section title={x('שדות טקסט', 'Text fields')}>
        <div className="grid grid-cols-1 gap-x-6 gap-y-5 md:grid-cols-2">
          <Field label={x('כותרת', 'Title')} required hint={x('כותרת ה-Wiz באנגלית', 'The Wiz title, in English')}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} dir="auto" />
          </Field>
          <Field label={x('שדה ריק עם placeholder', 'Empty with placeholder')}>
            <Input placeholder={x('לדוגמה: payments-platform', 'e.g. payments-platform')} />
          </Field>
          <Field label={x('שדה עם שגיאה', 'Field with an error')} required error={x('יש להזין כותרת באורך 5 תווים לפחות', 'Enter a title of at least 5 characters')}>
            <Input defaultValue="abc" />
          </Field>
          <Field label={x('שדה מושבת', 'Disabled field')}>
            <Input disabled defaultValue={x('לא ניתן לעריכה', 'Not editable')} />
          </Field>
          <Field label={x('מזהה ממצא (LTR)', 'Finding ID (LTR)')} hint={x('מזהים וקודים מוצגים משמאל לימין', 'IDs and codes always render LTR')}>
            <Input dir="ltr" defaultValue="EAPM-003" className="font-mono" startAdornment={<KitIcon name="page" size={16} />} />
          </Field>
          <Field label={x('טקסט ארוך מאוד (גלישה)', 'Very long text (overflow)')}>
            <Input
              defaultValue={x(
                'לחשבון השירות sa-deploy@acme-prod.iam.gserviceaccount.com מוקצה תפקיד Owner ברמת הפרויקט ולכן יש לו שליטה מלאה בכל המשאבים',
                'The service account sa-deploy@acme-prod.iam.gserviceaccount.com has the Owner role at project level and therefore full control of all resources',
              )}
              dir="auto"
            />
          </Field>
          <Field label={x('קטן (sm)', 'Small (sm)')}>
            <Input inputSize="sm" defaultValue={x('שדה קומפקטי', 'Compact field')} />
          </Field>
          <Field label={x('עם סיומת', 'With suffix')} labelAction={<span className="text-xs text-muted">{x('ימים', 'days')}</span>}>
            <Input type="number" defaultValue={30} endAdornment={<span className="text-sm">{x('ימים', 'days')}</span>} />
          </Field>
          <div className="md:col-span-2">
            <Field label={x('תיאור', 'Description')} hint={x('תיאור הממצא כפי שיופיע בדוח', 'The finding description as it will appear in the report')} labelAction={<span className="text-xs text-muted">{desc.length}/400</span>}>
              <Textarea
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                maxLength={400}
                showCounter
                dir="auto"
                placeholder={x('תארו את הממצא…', 'Describe the finding…')}
                actions={
                  <Button size="sm" variant="ghost" iconStart={<KitIcon name="sparkle" size={16} />} onClick={() => setDesc(x('לחשבון השירות מוקצה תפקיד Owner ברמת הפרויקט, מה שמאפשר שליטה מלאה בכל המשאבים.', 'The service account holds the Owner role at project level, giving full control of every resource.'))}>
                    {x('שפר ניסוח עם AI', 'Improve wording with AI')}
                  </Button>
                }
              />
            </Field>
          </div>
          <Field label={x('חיפוש', 'Search')}>
            <SearchField
              value={query}
              onValueChange={setQuery}
              placeholder={x('חיפוש ממצאים…', 'Search findings…')}
              shortcutHint={<Kbd>/</Kbd>}
              focusHotkey="/"
              aria-label={x('חיפוש ממצאים', 'Search findings')}
            />
          </Field>
          <Field label={x('חיפוש (קומפקטי, מושבת)', 'Search (small, disabled)')}>
            <SearchField inputSize="sm" disabled placeholder={x('מושבת', 'Disabled')} aria-label={x('חיפוש מושבת', 'Disabled search')} />
          </Field>
        </div>
      </Section>

      <Section title={x('בחירה', 'Selection')}>
        <div className="grid grid-cols-1 gap-x-6 gap-y-5 md:grid-cols-2">
          <Field label={x('קטגוריה (Select)', 'Category (Select)')}>
            <Select options={categories} value={category} onValueChange={setCategory} />
          </Field>
          <Field label={x('בעלים (טקסט ארוך)', 'Owner (long text)')}>
            <Select options={owners} value={owner} onValueChange={setOwner} />
          </Field>
          <Field label={x('ללא ערך (placeholder)', 'No value (placeholder)')} required>
            <Select options={categories} placeholder={x('בחרו קטגוריה…', 'Choose a category…')} />
          </Field>
          <Field label={x('Select עם שגיאה', 'Select with error')} error={x('יש לבחור בעלים', 'Choose an owner')}>
            <Select options={owners} />
          </Field>
          <Field label={x('Select מושבת', 'Disabled select')}>
            <Select options={categories} defaultValue="CSPM" disabled />
          </Field>
          <Field label={x('Select קטן', 'Small select')}>
            <Select options={categories} defaultValue="VULN" size="sm" />
          </Field>
          <Field label={x('מנוי Wiz (Combobox, סינון מקומי)', 'Wiz subscription (Combobox, local filter)')} hint={x('הקלידו כדי לסנן; חצים ו-Enter לבחירה', 'Type to filter; arrows and Enter to choose')}>
            <Combobox options={SUBSCRIPTIONS} value={sub} onValueChange={setSub} clearable placeholder={x('בחרו מנוי…', 'Choose a subscription…')} />
          </Field>
          <Field label={x('מנוי Wiz (Combobox אסינכרוני)', 'Wiz subscription (async Combobox)')} hint={x('חיפוש בשרת מדומה (700ms): מצב טעינה ומצב ריק', 'Fake server search (700 ms): loading and empty states')}>
            <AsyncCombobox lang={lang} />
          </Field>
          <Field label={x('Combobox עם שגיאה', 'Combobox with error')} error={x('יש לבחור מנוי', 'Choose a subscription')}>
            <Combobox options={SUBSCRIPTIONS} value={null} onValueChange={() => undefined} />
          </Field>
          <Field label={x('Combobox מושבת', 'Disabled combobox')}>
            <Combobox options={SUBSCRIPTIONS} value="acme-data" onValueChange={() => undefined} disabled />
          </Field>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-x-6 gap-y-6 md:grid-cols-3">
          <div className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">Checkbox</h3>
            <Checkbox label={x('סימון כחריגה זמנית', 'Mark as temporary exception')} checked={agree} onCheckedChange={setAgree} />
            <Checkbox label={x('כלול בדוח', 'Include in report')} description={x('ממצאים לא מסומנים יוסתרו מה-PDF', 'Unchecked findings are hidden from the PDF')} defaultChecked={false} />
            <Checkbox label={x('בחירה חלקית', 'Partially selected')} checked="indeterminate" onCheckedChange={() => undefined} />
            <Checkbox label={x('מושבת', 'Disabled')} disabled />
            <Checkbox label={x('מושבת ומסומן', 'Disabled, checked')} disabled checked onCheckedChange={() => undefined} />
            <Checkbox label={x('שדה חובה עם שגיאה', 'Required with error')} invalid />
            <Checkbox aria-label={x('בחירת שורה', 'Select row')} />
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">Switch</h3>
            <Switch label={x('סנכרון אוטומטי עם Wiz', 'Auto-sync with Wiz')} checked={switchOn} onCheckedChange={setSwitchOn} />
            <Switch label={x('התראות על סריקות באיחור', 'Overdue scan alerts')} description={x('מציג תג והודעה בראש העמוד', 'Shows a badge and a toast')} defaultChecked={false} />
            <Switch label={x('מושבת', 'Disabled')} disabled />
            <Switch label={x('מושבת ופעיל', 'Disabled, on')} disabled checked onCheckedChange={() => undefined} />
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">RadioGroup</h3>
            <RadioGroup
              aria-label={x('אופן הטיפול', 'Handling')}
              value={radio}
              onValueChange={setRadio}
              options={[
                { value: 'exclude', label: x('החרגה מהדוח', 'Exclude from report'), description: x('הממצא לא יופיע כלל', 'The finding will not appear at all') },
                { value: 'ack', label: x('אישור כמקובל', 'Acknowledge') },
                { value: 'temp', label: x('חריגה זמנית', 'Temporary exception') },
                { value: 'off', label: x('לא זמין', 'Unavailable'), disabled: true },
              ]}
            />
            <RadioGroup
              aria-label={x('מצב תצוגה', 'Display mode')}
              orientation="horizontal"
              defaultValue="a"
              options={[
                { value: 'a', label: x('מלא', 'Full') },
                { value: 'b', label: x('תמציתי', 'Brief') },
              ]}
            />
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-4">
          <Row label="SegmentedControl">
            <SegmentedControl
              aria-label={x('תצוגה', 'View')}
              value={view}
              onValueChange={setView}
              options={[
                { value: 'list', label: x('רשימה', 'List'), count: 97 },
                { value: 'grouped', label: x('לפי חומרה', 'By severity') },
                { value: 'cards', label: x('כרטיסים', 'Cards'), disabled: true },
              ]}
            />
            <SegmentedControl
              size="sm"
              aria-label={x('צפיפות', 'Density')}
              value={view === 'list' ? 'a' : 'b'}
              onValueChange={(v) => setView(v === 'a' ? 'list' : 'grouped')}
              options={[
                { value: 'a', label: x('נוח', 'Comfortable') },
                { value: 'b', label: x('קומפקטי', 'Compact') },
              ]}
            />
          </Row>
          <Row label={x('סינון בצ׳יפים (חומרה עם ספירה)', 'Chip filters (severity with counts)')}>
            <ChipGroup aria-label={x('חומרה', 'Severity')} options={severityOptions} value={sev} onValueChange={setSev} showSummary />
          </Row>
          <Row label={x('צ׳יפ בודד (single)', 'Single-select chips')}>
            <ChipGroup
              aria-label={x('קטגוריה', 'Category')}
              selection="single"
              value={category === 'EAPM' ? ['EAPM'] : []}
              onValueChange={(v) => setCategory(v[0] ?? 'CSPM')}
              options={[
                { value: 'EAPM', label: 'EAPM', count: 24, tone: 'accent' },
                { value: 'CSPM', label: 'CSPM', count: 38, tone: 'accent' },
                { value: 'SECR', label: 'SECR', count: 8, tone: 'accent', disabled: true },
              ]}
            />
          </Row>
        </div>
      </Section>

      <Section title={x('תאריך וקבצים', 'Date and files')}>
        <div className="grid grid-cols-1 gap-x-6 gap-y-5 md:grid-cols-2">
          <Field label={x('תאריך יעד', 'Due date')} hint={x('אפשר להקליד DD/MM/YYYY או לפתוח את לוח השנה', 'Type DD/MM/YYYY or open the calendar')}>
            <DatePicker value={due} onChange={setDue} />
          </Field>
          <Field label={x('תאריך עם טווח (מ-1 עד 31 בדצמבר 2026)', 'Date with a range (1 to 31 December 2026)')} error={badDue === null ? x('יש לבחור תאריך', 'Choose a date') : undefined} required>
            <DatePicker value={badDue} onChange={setBadDue} min={new Date(2026, 11, 1)} max={new Date(2026, 11, 31)} />
          </Field>
          <Field label={x('תאריך מושבת', 'Disabled date')}>
            <DatePicker value={new Date(2026, 10, 1)} onChange={() => undefined} disabled />
          </Field>
          <div />
          <div className="md:col-span-2">
            <Field label={x('הוכחות (תמונות ו-PDF, עד 10MB)', 'Evidence (images and PDF, up to 10 MB)')}>
              <FileDropZone
                multiple
                value={files}
                onChange={setFiles}
                accept={['image/png', 'image/jpeg', 'application/pdf']}
                maxSize={10 * 1024 * 1024}
                maxFiles={4}
                hint={x('PNG, JPG, PDF · עד 10MB לקובץ · עד 4 קבצים · אפשר להדביק צילום מסך עם Ctrl+V', 'PNG, JPG, PDF · up to 10 MB each · up to 4 files · paste a screenshot with Ctrl+V')}
              />
            </Field>
          </div>
          <Field label={x('קובץ בודד (מושבת)', 'Single file (disabled)')}>
            <FileDropZone value={single} onChange={setSingle} disabled hint={x('מושבת', 'Disabled')} />
          </Field>
        </div>
      </Section>

      <Section title={x('קבוצת שדות (FormSection) בשתי עמודות', 'FormSection: two-column responsive grid')}>
        <div className="max-w-3xl">
          <FormSection
            title={x('פרטי הלקוח', 'Client details')}
            description={x('יופיעו בעמוד השער של הדוח', 'Shown on the report cover page')}
            headerAction={<Kbd>Ctrl + S</Kbd>}
          >
            <Field label={x('שם הלקוח', 'Client name')} required>
              <Input defaultValue={x('חברת הדוגמה בע"מ', 'Example Ltd.')} />
            </Field>
            <Field label={x('ענן', 'Cloud')}>
              <Select options={[{ value: 'gcp', label: 'GCP' }, { value: 'aws', label: 'AWS' }, { value: 'azure', label: 'Azure' }]} defaultValue="gcp" />
            </Field>
            <Field label={x('יועצת', 'Consultant')}>
              <Input defaultValue={x('דנה כהן', 'Dana Cohen')} />
            </Field>
            <Field label={x('תאריך הדוח', 'Report date')}>
              <DatePicker value={due} onChange={setDue} />
            </Field>
            <div className={FORM_SPAN_FULL}>
              <Field label={x('הערות', 'Notes')}>
                <Textarea rows={2} dir="auto" />
              </Field>
            </div>
          </FormSection>
        </div>
      </Section>
    </div>
  );
}
