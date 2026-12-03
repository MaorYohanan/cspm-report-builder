import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { Banner, CategoryBadge, SeverityBadge, Table, type TableColumn } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Dialog } from '../../../kit/overlays';
import { buildCatalogue, type TemplateEntry } from '../../../lib/report/templates/catalogue';
import { fillSmartTemplate } from '../../../lib/report/templates/smart';
import type { Category, Severity } from '../../../mocks';
import { LtrTitle } from '../../governance/_parts/common/bits';
import type { TemplateDraft } from './templates';

/** What a built-in template contains: its text (plain) or the skeleton the smart builder produces before any finding data is known. */
interface Content {
  title: string;
  description: string;
  impact: string;
  recommendations: string[];
  /** `<PLACEHOLDER>` names a smart template fills from a finding's data. */
  placeholders: string[];
}

function contentOf(e: TemplateEntry): Content {
  if (e.kind !== 'smart') return { title: e.title, description: e.description, impact: e.impact, recommendations: e.recs.split('\n').filter((l) => l.trim() !== ''), placeholders: [] };
  const f = fillSmartTemplate(e.variant, e.category, { title: e.title, description: '', impact: '', technical: [], recs: '' });
  const placeholders = [...new Set([...e.title.matchAll(/<[A-Z_]+>/g)].map((m) => m[0]))];
  return f
    ? { title: f.title, description: f.description, impact: f.impact, recommendations: f.recs, placeholders: [...new Set([...placeholders, ...f.missing.map((m) => `<${m.replace(/^<|>$/g, '')}>`)])] }
    : { title: e.title, description: '', impact: '', recommendations: [], placeholders };
}

/** The editable static copy of a built-in template: the text as it stands, `<PLACEHOLDERS>` left in for the admin to fill or keep. */
function draftOfBuiltin(e: TemplateEntry): TemplateDraft {
  const c = contentOf(e);
  return { name: c.title, category: e.category as Category, severity: e.severity as Severity, title: c.title, description: c.description, impact: c.impact, recommendations: c.recommendations.join('\n'), active: true };
}

/**
 * Admin > Templates: the templates built into the app, read only. "Text" ones are fixed wording; "Smart" ones are rebuilt from the data of
 * each finding (principal, resources, subscriptions ...) when they are applied, so they are NOT stored as organisation templates: here the
 * admin can read them and take an editable STATIC copy (a new organisation template pre-filled with the skeleton) when a fixed text is wanted.
 */
export function BuiltinTemplates({ onCopy }: { onCopy: (draft: TemplateDraft) => void }) {
  const { t, n } = useI18n();
  const entries = useMemo(() => buildCatalogue().filter((e) => e.kind !== 'org'), []);
  const [preview, setPreview] = useState<TemplateEntry | null>(null);
  const content = useMemo(() => (preview ? contentOf(preview) : null), [preview]);

  const columns: TableColumn<TemplateEntry>[] = [
    { id: 'category', header: t('scr.admin-templates.col.category'), className: 'w-24', cell: (e) => <CategoryBadge code={e.category} /> },
    { id: 'severity', header: t('scr.admin-templates.col.severity'), className: 'w-28', cell: (e) => <SeverityBadge severity={e.severity as Severity} /> },
    { id: 'title', header: t('scr.admin-templates.col.title'), className: 'max-w-0 min-w-56', cell: (e) => <LtrTitle className="text-md">{e.title}</LtrTitle> },
    { id: 'kind', header: t('scr.admin-templates.builtin.col.kind'), className: 'w-28', cell: (e) => <span className="text-sm text-muted">{t(e.kind === 'smart' ? 'scr.admin-templates.builtin.smart' : 'scr.admin-templates.builtin.text')}</span> },
    {
      id: 'actions',
      header: <span className="sr-only">{t('scr.ga.details')}</span>,
      align: 'end',
      className: 'w-72',
      cell: (e) => (
        <span className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" aria-label={t('scr.admin-templates.builtin.previewNamed', { name: e.title })} onClick={() => setPreview(e)}>
            {t('scr.admin-templates.builtin.preview')}
          </Button>
          <Button size="sm" variant="secondary" aria-label={t('scr.admin-templates.builtin.copyNamed', { name: e.title })} onClick={() => onCopy(draftOfBuiltin(e))}>
            {t('scr.admin-templates.builtin.copy')}
          </Button>
        </span>
      ),
    },
  ];

  return (
    <details className="group rounded-lg border border-hairline bg-surface" data-testid="builtin-templates">
      <summary className="kit-focus flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-md font-semibold text-heading">
        <span>
          {t('scr.admin-templates.builtin.title')} <span className="font-normal text-muted tabular-nums">({n(entries.length)})</span>
        </span>
        <span className="text-sm font-normal text-muted">{t('scr.admin-templates.builtin.readOnly')}</span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-hairline p-4">
        <Banner tone="info" title={t('scr.admin-templates.builtin.noteTitle')}>
          {t('scr.admin-templates.builtin.note')}
        </Banner>
        <Table data={entries} columns={columns} getRowId={(e) => e.id} caption={t('scr.admin-templates.builtin.caption')} />
      </div>
      <Dialog
        open={preview !== null}
        onOpenChange={(o) => !o && setPreview(null)}
        size="lg"
        title={preview ? <bdi dir="auto">{preview.title}</bdi> : null}
        description={preview ? t(preview.kind === 'smart' ? 'scr.admin-templates.builtin.previewSmart' : 'scr.admin-templates.builtin.previewText') : undefined}
        footer={
          <>
            {preview && (
              <Button
                variant="primary"
                onClick={() => {
                  onCopy(draftOfBuiltin(preview));
                  setPreview(null);
                }}
              >
                {t('scr.admin-templates.builtin.copy')}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setPreview(null)}>
              {t('common.close')}
            </Button>
          </>
        }
      >
        {preview && content && (
          <div className="flex flex-col gap-4" data-testid="builtin-preview">
            <div className="flex items-center gap-2">
              <CategoryBadge code={preview.category} />
              <SeverityBadge severity={preview.severity as Severity} />
            </div>
            {content.placeholders.length > 0 && (
              <p className="text-sm text-muted" dir="ltr">
                {t('scr.admin-templates.builtin.placeholders')} {content.placeholders.join(' ')}
              </p>
            )}
            {content.description && <Section label={t('scr.admin-templates.builtin.description')}>{content.description}</Section>}
            {content.impact && <Section label={t('scr.admin-templates.builtin.impact')}>{content.impact}</Section>}
            {content.recommendations.length > 0 && (
              <Section label={t('scr.admin-templates.builtin.recommendations')}>
                <ol className="m-0 flex list-decimal flex-col gap-1 ps-5">
                  {content.recommendations.map((r, i) => (
                    <li key={i} dir="auto">
                      {r}
                    </li>
                  ))}
                </ol>
              </Section>
            )}
            {!content.description && !content.impact && content.recommendations.length === 0 && <p className="text-sm text-muted">{t('scr.admin-templates.builtin.emptySkeleton')}</p>}
          </div>
        )}
      </Dialog>
    </details>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold text-muted">{label}</h3>
      <div className="text-md whitespace-pre-line text-ink" dir="auto">
        {children}
      </div>
    </section>
  );
}
