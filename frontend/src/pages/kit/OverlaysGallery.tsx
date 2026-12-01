import { useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import {
  Button,
  Checkbox,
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
  Select,
  Switch,
  Textarea,
  type ComboboxOption,
} from '../../kit/forms';
import {
  alertDialog,
  CommandPalette,
  confirmDialog,
  Dialog,
  DialogHost,
  Drawer,
  DropdownMenu,
  Popover,
  promptText,
  toast,
  ToastHost,
  Tooltip,
  TooltipProvider,
  useCommandPaletteHotkey,
  type MenuEntry,
  type PaletteGroup,
} from '../../kit/overlays';

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-hairline bg-surface p-5">
      <h2 className="text-lg font-semibold text-heading">{title}</h2>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}

const SUBSCRIPTIONS: ComboboxOption[] = [
  { value: 'acme-prod', label: 'acme-prod', description: 'GCP · payments-platform' },
  { value: 'acme-data', label: 'acme-data', description: 'GCP · data-lake' },
  { value: 'acme-sandbox', label: 'acme-sandbox', description: 'GCP · sandbox' },
];

export function OverlaysGallery() {
  const { lang } = useI18n();
  const x = (he: string, en: string) => (lang === 'he' ? he : en);
  const [result, setResult] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [due, setDue] = useState<Date | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(true);
  const [sort, setSort] = useState('severity');
  const [lastAction, setLastAction] = useState('');

  useCommandPaletteHotkey(() => setPaletteOpen((o) => !o));

  const closeDrawer = async () => {
    if (dirty) {
      const discard = await confirmDialog({
        danger: true,
        title: x('לבטל את השינויים?', 'Discard changes?'),
        message: x('שינויים שלא נשמרו יאבדו.', 'Unsaved changes will be lost.'),
        confirmLabel: x('בטל שינויים', 'Discard'),
        cancelLabel: x('המשך עריכה', 'Keep editing'),
      });
      if (!discard) return;
    }
    setDirty(false);
    setDrawerOpen(false);
  };

  const menu: MenuEntry[] = [
    { id: 'edit', label: x('עריכה', 'Edit'), icon: <KitIcon name="page" size={16} />, shortcut: ['E'], onSelect: () => setLastAction('edit') },
    { id: 'dup', label: x('שכפול ממצא', 'Duplicate finding'), onSelect: () => setLastAction('duplicate') },
    { id: 'sep1', type: 'separator' },
    { id: 'lbl', type: 'label', label: x('תצוגה', 'View') },
    { id: 'hidden', type: 'checkbox', label: x('הצג ממצאים מוסתרים', 'Show hidden findings'), checked: showHidden, onCheckedChange: setShowHidden },
    {
      id: 'sort',
      type: 'radio',
      value: sort,
      onValueChange: setSort,
      options: [
        { value: 'severity', label: x('מיון לפי חומרה', 'Sort by severity') },
        { value: 'id', label: x('מיון לפי מזהה', 'Sort by ID') },
      ],
    },
    { id: 'sep2', type: 'separator' },
    {
      id: 'more',
      type: 'submenu',
      label: x('ייצוא ל…', 'Export to…'),
      items: [
        { id: 'csv', label: 'CSV', onSelect: () => setLastAction('csv') },
        { id: 'xlsx', label: 'Excel (XLSX)', onSelect: () => setLastAction('xlsx') },
      ],
    },
    { id: 'long', label: x('פעולה עם שם ארוך מאוד שצריכה להיחתך בסוף השורה בלי לשבור את התפריט', 'An action with a very long name that must be cut off at the end of the row'), disabled: false, onSelect: () => undefined },
    { id: 'off', label: x('פעולה מושבתת', 'Disabled action'), disabled: true },
    { id: 'sep3', type: 'separator' },
    { id: 'del', label: x('מחיקת ממצא', 'Delete finding'), destructive: true, icon: <KitIcon name="trash" size={16} />, shortcut: ['Del'], onSelect: () => setLastAction('delete') },
  ];

  const palette: PaletteGroup[] = [
    {
      id: 'pages',
      heading: x('עמודים', 'Pages'),
      items: [
        { id: 'overview', label: x('סקירה', 'Overview'), icon: 'page', keywords: ['overview', 'dashboard'], shortcut: ['G', 'O'], onSelect: () => setLastAction('overview') },
        { id: 'gov', label: x('ממשל · חריגות', 'Governance · Exceptions'), icon: 'page', keywords: ['exceptions'], shortcut: ['G', 'M'], onSelect: () => setLastAction('governance') },
      ],
    },
    {
      id: 'findings',
      heading: x('ממצאים', 'Findings'),
      items: [
        { id: 'f1', label: 'Internet-facing container with a named vulnerability: log4j-core 2.14.1', code: 'VULN-001', onSelect: () => setLastAction('VULN-001') },
        { id: 'f2', label: 'Kubernetes namespace without Pod Security Standards enforcement', code: 'CSPM-033', trailing: <span className="rounded-pill bg-sunken px-2 py-px text-xs text-muted">{x('מוחרג', 'Excluded')}</span>, onSelect: () => setLastAction('CSPM-033') },
        { id: 'f3', label: x('חשבון שירות עם תפקיד Owner', 'Service account with Owner role'), code: 'EAPM-003', onSelect: () => setLastAction('EAPM-003') },
      ],
    },
    {
      id: 'actions',
      heading: x('פעולות', 'Actions'),
      items: [
        { id: 'a1', label: x('החרג את EAPM-003', 'Exclude EAPM-003'), icon: 'bolt', shortcut: ['E'], onSelect: () => setLastAction('exclude') },
        { id: 'a2', label: x('ייצוא PDF', 'Export PDF'), icon: 'bolt', keywords: ['pdf', 'export'], onSelect: () => setLastAction('pdf') },
        { id: 'a3', label: x('פעולה לא זמינה', 'Unavailable action'), icon: 'bolt', disabled: true, onSelect: () => undefined },
      ],
    },
  ];

  return (
    <TooltipProvider>
      <DialogHost />
      <ToastHost />
      <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6" data-testid="overlays-gallery">
        <p className="rounded-md border border-hairline bg-sunken px-4 py-3 text-sm text-muted">
          {x(
            'גלריית שכבות: דיאלוגים, מגירה, תפריטים, חלונות קופצים, הודעות ולוח פקודות. פתחו כל שכבה והשתמשו ב-Tab, Esc, Enter וחצים; Ctrl+K פותח את לוח הפקודות.',
            'Overlay gallery: dialogs, drawer, menus, popovers, toasts and the command palette. Open each one and use Tab, Esc, Enter and the arrows; Ctrl+K opens the palette.',
          )}
        </p>
        <p aria-live="polite" className="text-sm text-muted" data-testid="overlay-result">
          {(result || lastAction) && `${x('תוצאה אחרונה', 'Last result')}: ${result || lastAction}`}
        </p>

        <Section title={x('דיאלוגים (מחליפים styledConfirm, alert, prompt)', 'Dialogs (replace styledConfirm, alert, prompt)')} note={x('Enter במחיקה לא מאשר; המיקוד ההתחלתי על "ביטול".', 'In danger dialogs Enter never confirms; initial focus is on Cancel.')}>
          <Button
            variant="secondary"
            onClick={async () => setResult(String(await confirmDialog({ title: x('לשמור את הדוח כגרסה חדשה?', 'Save the report as a new version?'), message: x('הגרסה תיווצר כטיוטה ותופיע בציר הזמן של המוצר.', 'The version is created as a draft and appears in the product timeline.') })))}
          >
            {x('אישור רגיל', 'Confirm')}
          </Button>
          <Button
            variant="danger"
            onClick={async () =>
              setResult(
                String(
                  await confirmDialog({
                    danger: true,
                    title: x('למחוק את המשתמש?', 'Delete this user?'),
                    message: [
                      x('פעולה זו אינה הפיכה. המשתמש dana.cohen@example.com יאבד גישה מיד.', 'This cannot be undone. dana.cohen@example.com loses access immediately.'),
                      { list: [x('דוחות שנוצרו נשארים', 'Reports already created are kept'), x('טיוטות פתוחות יועברו לבעלים אחר', 'Open drafts move to another owner')] },
                    ],
                    confirmLabel: x('מחק משתמש', 'Delete user'),
                  }),
                ),
              )
            }
          >
            {x('אישור מסוכן', 'Danger confirm')}
          </Button>
          <Button variant="secondary" onClick={async () => { await alertDialog({ title: x('הייבוא הושלם', 'Import finished'), message: x('נוספו 14 ממצאים. 3 ממצאים דולגו ככפילויות.', '14 findings added. 3 were skipped as duplicates.'), tone: 'success' }); setResult('alert closed'); }}>
            {x('התראה', 'Alert')}
          </Button>
          <Button
            variant="secondary"
            onClick={async () =>
              setResult(
                String(
                  await promptText({
                    title: x('שם הגרסה', 'Version name'),
                    label: x('שם', 'Name'),
                    defaultValue: 'v2.1',
                    required: true,
                    validate: (v) => (v.length > 20 ? x('עד 20 תווים', 'Up to 20 characters') : null),
                  }),
                ),
              )
            }
          >
            {x('בקשת טקסט', 'Prompt')}
          </Button>
          <Button variant="secondary" onClick={() => setDialogOpen(true)}>
            {x('דיאלוג עם טופס (בינוני)', 'Dialog with a form (md)')}
          </Button>
        </Section>

        <Section title={x('מגירה (Add / Edit)', 'Drawer (Add / Edit)')} note={x('נפתחת מהקצה ההתחלתי, כותרת ותחתית דביקות, גוף נגלל; Esc על שינויים שלא נשמרו מבקש אישור.', 'Opens from the inline-start edge with sticky header and footer and a scrolling body; Esc with unsaved changes asks first.')}>
          <Button variant="primary" iconStart={<KitIcon name="plus" />} onClick={() => setDrawerOpen(true)}>
            {x('הוספת ממצא', 'Add finding')}
          </Button>
        </Section>

        <Section title={x('תפריט, חלון קופץ, תיאור כלי', 'Menu, popover, tooltip')}>
          <DropdownMenu items={menu} trigger={<Button variant="secondary" iconEnd={<KitIcon name="chevronDown" size={16} />}>{x('פעולות', 'Actions')}</Button>} />
          <DropdownMenu items={menu.slice(0, 2)} align="end" trigger={<IconButton variant="secondary" aria-label={x('עוד פעולות', 'More actions')}><KitIcon name="dots" /></IconButton>} />
          <Popover
            label={x('מסננים נוספים', 'More filters')}
            title={x('מסננים נוספים', 'More filters')}
            showClose
            trigger={<Button variant="secondary">{x('עוד מסננים', 'More filters')}</Button>}
          >
            <div className="flex flex-col gap-3">
              <Field label={x('בעלים', 'Owner')}>
                <Select options={[{ value: 'roni', label: x('רוני לוי', 'Roni Levi') }, { value: 'michal', label: x('מיכל ברק', 'Michal Barak') }]} defaultValue="roni" />
              </Field>
              <Checkbox label={x('הצג ממצאים מוחרגים', 'Show excluded findings')} />
              <Switch label={x('רק ממצאים עם חריגה', 'Only findings with an exception')} />
            </div>
          </Popover>
          <Tooltip content={x('הוספת ממצא (A)', 'Add finding (A)')}>
            <IconButton variant="secondary" aria-label={x('הוספה', 'Add')}><KitIcon name="plus" /></IconButton>
          </Tooltip>
          <Tooltip content={x('מחיקה לצמיתות. לא ניתן לשחזר.', 'Delete permanently. Cannot be undone.')} side="bottom">
            <IconButton variant="secondary" aria-label={x('מחיקה', 'Delete')}><KitIcon name="trash" /></IconButton>
          </Tooltip>
        </Section>

        <Section title={x('הודעות (Toast)', 'Toasts')} note={x('30 שניות כברירת מחדל, מושהות בריחוף, עד 5 בערימה.', '30 s by default, pause on hover, max 5 stacked.')}>
          <Button variant="secondary" onClick={() => toast.info(x('הסנכרון עם Wiz התחיל ברקע.', 'Wiz sync started in the background.'))}>{x('מידע', 'Info')}</Button>
          <Button variant="secondary" onClick={() => toast.success(x('הדוח נשמר בהצלחה.', 'Report saved.'), { action: { label: x('בטל', 'Undo'), onClick: () => setLastAction('undo') } })}>{x('הצלחה + פעולה', 'Success + action')}</Button>
          <Button variant="secondary" onClick={() => toast.warning(x('3 ממצאים ללא המלצות.', '3 findings have no recommendations.'), { description: x('הם יופיעו בדוח עם שדה ריק.', 'They will appear in the report with an empty field.') })}>{x('אזהרה', 'Warning')}</Button>
          <Button variant="secondary" onClick={() => toast.error(x('שמירה נכשלה: אין חיבור לשרת. נסו שוב בעוד רגע, ואם הבעיה נמשכת פנו למנהל המערכת.', 'Save failed: no connection to the server. Try again in a moment, and contact the administrator if the problem persists.'), { duration: 8000 })}>{x('שגיאה (8 שנ׳, ארוכה)', 'Error (8 s, long)')}</Button>
          <Button variant="ghost" onClick={() => { for (let i = 1; i <= 7; i++) toast.info(`${x('הודעה', 'Message')} ${i}`); }}>{x('שבע הודעות (מקסימום 5)', 'Seven toasts (max 5)')}</Button>
          <Button variant="ghost" onClick={() => toast.dismiss()}>{x('סגור הכל', 'Dismiss all')}</Button>
        </Section>

        <Section title={x('לוח פקודות', 'Command palette')} note={x('Ctrl/Cmd+K מכל מקום. נסו להקליד "log4j", "pdf" או "החרג".', 'Ctrl/Cmd+K from anywhere. Try typing "log4j", "pdf" or "exclude".')}>
          <Button variant="secondary" iconStart={<KitIcon name="search" size={16} />} iconEnd={<Kbd>Ctrl K</Kbd>} onClick={() => setPaletteOpen(true)}>
            {x('פתיחת לוח הפקודות', 'Open command palette')}
          </Button>
        </Section>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={x('החרגה זמנית', 'Temporary exception')}
        description={x('הממצא יוסתר מהדוח עד תאריך התפוגה.', 'The finding is hidden from the report until the expiry date.')}
        footer={
          <>
            <Button variant="primary" onClick={() => { setDialogOpen(false); toast.success(x('החריגה נשמרה.', 'Exception saved.')); }}>{x('שמירה', 'Save')}</Button>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>{x('ביטול', 'Cancel')}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 pb-2">
          <Field label={x('תאריך תפוגה', 'Expiry date')} required>
            <DatePicker value={due} onChange={setDue} />
          </Field>
          <Field label={x('סיבה', 'Reason')} hint={x('נדרש לצורכי ביקורת', 'Required for audit')}>
            <Textarea rows={3} dir="auto" />
          </Field>
        </div>
      </Dialog>

      <Drawer
        open={drawerOpen}
        onOpenChange={(o) => (o ? setDrawerOpen(true) : void closeDrawer())}
        title={x('הוספת ממצא', 'Add finding')}
        headerExtra={<span className="mono-pill">EAPM-003</span>}
        footer={
          <>
            <Button variant="primary" iconStart={<KitIcon name="check" size={16} />} onClick={() => { setDirty(false); setDrawerOpen(false); toast.success(x('הממצא נשמר.', 'Finding saved.')); }}>
              {x('שמירה', 'Save')}
            </Button>
            <Button variant="secondary" onClick={() => void closeDrawer()}>{x('ביטול', 'Cancel')}</Button>
            <span className="ms-auto flex items-center gap-2 text-xs text-muted">
              <Kbd>Esc</Kbd> {x('לסגירה', 'to close')} <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> {x('לשמירה', 'to save')}
            </span>
          </>
        }
      >
        <div className="flex flex-col gap-8" onChange={() => setDirty(true)}>
          <FormSection title={x('פרטי הממצא', 'Finding details')} description={x('כותרת, חומרה וקטגוריה', 'Title, severity and category')}>
            <div className={FORM_SPAN_FULL}>
              <Field label={x('כותרת', 'Title')} required hint={x('כותרת ה-Wiz באנגלית', 'The Wiz title, in English')}>
                <Input dir="auto" defaultValue="Service account with Owner role on project is not restricted" />
              </Field>
            </div>
            <Field label={x('חומרה', 'Severity')}>
              <Select
                defaultValue="critical"
                options={[
                  { value: 'critical', label: x('קריטי', 'Critical'), icon: <span aria-hidden="true" className="size-2 rounded-pill bg-sev-critical-solid" /> },
                  { value: 'high', label: x('גבוה', 'High'), icon: <span aria-hidden="true" className="size-2 rounded-pill bg-sev-high-solid" /> },
                  { value: 'medium', label: x('בינוני', 'Medium'), icon: <span aria-hidden="true" className="size-2 rounded-pill bg-sev-medium-solid" /> },
                ]}
              />
            </Field>
            <Field label={x('מנוי', 'Subscription')}>
              <Combobox options={SUBSCRIPTIONS} value={sub} onValueChange={(v) => { setSub(v); setDirty(true); }} clearable placeholder={x('בחרו מנוי…', 'Choose…')} />
            </Field>
            <div className={FORM_SPAN_FULL}>
              <Field label={x('תיאור', 'Description')} labelAction={<Button size="sm" variant="ghost" iconStart={<KitIcon name="sparkle" size={14} />}>{x('שפר ניסוח', 'Improve')}</Button>}>
                <Textarea rows={4} dir="auto" defaultValue={x('לחשבון השירות sa-deploy@acme-prod.iam.gserviceaccount.com מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים בפרויקט.', 'The service account sa-deploy@acme-prod.iam.gserviceaccount.com holds the Owner role at project level, giving full control of every resource in the project.')} />
              </Field>
            </div>
          </FormSection>
          <FormSection title={x('השפעה והמלצות', 'Impact and recommendations')}>
            <div className={FORM_SPAN_FULL}>
              <Field label={x('השפעה', 'Impact')}>
                <Textarea rows={3} dir="auto" />
              </Field>
            </div>
            <div className={FORM_SPAN_FULL}>
              <Field label={x('המלצות', 'Recommendations')} hint={x('שורה לכל המלצה', 'One line per recommendation')}>
                <Textarea rows={4} dir="auto" />
              </Field>
            </div>
          </FormSection>
          <FormSection title={x('הוכחות', 'Evidence')}>
            <div className={FORM_SPAN_FULL}>
              <FileDropZone multiple value={files} onChange={(f) => { setFiles(f); setDirty(true); }} accept={['image/png', 'image/jpeg', 'application/pdf']} maxSize={10 * 1024 * 1024} hint={x('PNG, JPG, PDF · עד 10MB', 'PNG, JPG, PDF · up to 10 MB')} />
            </div>
          </FormSection>
          <FormSection title={x('חריגה זמנית', 'Temporary exception')}>
            <div className={FORM_SPAN_FULL}>
              <Checkbox label={x('סימון כחריגה זמנית', 'Mark as temporary exception')} />
            </div>
            <Field label={x('תפוגה', 'Expires')}>
              <DatePicker value={due} onChange={(d) => { setDue(d); setDirty(true); }} />
            </Field>
            <Field label={x('סיבה', 'Reason')}>
              <Input dir="auto" />
            </Field>
          </FormSection>
        </div>
      </Drawer>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} groups={palette} />
    </TooltipProvider>
  );
}
