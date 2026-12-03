import { useMemo, useState } from 'react';
import { useActiveTemplates } from '../../../data/templates';
import { useI18n } from '../../../i18n';
import { Banner } from '../../../kit/data';
import { Button, Combobox, type ComboboxOption } from '../../../kit/forms';
import { buildCatalogue, matchingFirst, type TemplateEntry } from '../../../lib/report/templates/catalogue';
import { useScreenState } from '../../_lib';
import type { FormValues } from './formModel';
import { LIcon } from './icons';
import type { WorkFinding } from './model';
import { applyTemplateEntry } from './templateApply';

export interface TemplateSlotProps {
  /** Merge a template's values into the open form (also used for Undo: the same keys with their old values). */
  onApply: (patch: Partial<FormValues>) => void;
  /** Current category of the form: the matching templates are offered first. */
  category: string;
  /** The form as it is NOW: smart templates read the data of the open finding. */
  values: FormValues;
  mode: 'add' | 'edit';
  /** Every finding of the report (next free id) and the finding being edited (edit mode). */
  all: readonly WorkFinding[];
  base: WorkFinding | null;
}

interface Applied {
  name: string;
  smart: boolean;
  missing: string[];
  undo: Partial<FormValues>;
}

/** The legacy picker lists `[CAT] title`; typing filters the label and the finding title shown under it (never the internal value). */
const matches = (o: ComboboxOption, q: string): boolean => `${o.label} ${o.description ?? ''}`.toLowerCase().includes(q.trim().toLowerCase());

/**
 * The template picker at the top of the add / edit form (legacy `#f-template`): the 10 generic templates, the SMART templates
 * (EAPM, SECR, VPC, CSPM / HSPM / EOLM / VULN: rebuilt from the data of the open finding) and the active ORGANISATION templates
 * (star-prefixed), as a searchable combobox. Applying keeps the form's undo, warns about data a smart template could not find,
 * keeps the severity of an existing finding and puts reference URLs only into the technical details. Viewers see it read-only.
 */
export function TemplateSlot({ onApply, category, values, mode, all, base }: TemplateSlotProps) {
  const { t } = useI18n();
  const { canWrite } = useScreenState();
  const org = useActiveTemplates();
  const [applied, setApplied] = useState<Applied | null>(null);
  const entries = useMemo(() => buildCatalogue(org.data ?? []), [org.data]);
  const ordered = useMemo(() => matchingFirst(entries, category), [entries, category]);
  const byId = useMemo(() => new Map<string, TemplateEntry>(entries.map((e) => [e.id, e])), [entries]);
  const options = useMemo<ComboboxOption[]>(
    () =>
      ordered.map((e) => ({
        value: e.id,
        label: e.label,
        // The organisation templates show the finding title they write; the built-in label already is the title.
        ...(e.kind === 'org' ? { description: e.title } : {}),
        icon: e.kind === 'org' ? <LIcon name="star" size={14} className="text-warning" /> : e.kind === 'smart' ? <LIcon name="sparkle" size={14} className="text-accent" /> : undefined,
      })),
    [ordered],
  );

  const pick = (id: string | null) => {
    const entry = id ? byId.get(id) : undefined;
    if (!entry || !canWrite) return;
    const result = applyTemplateEntry(entry, values, { mode, all, base });
    if (!result) return;
    onApply(result.patch);
    setApplied({ name: entry.name, smart: entry.kind === 'smart', missing: result.missing, undo: result.undo });
    // The legacy handler focuses the title (the combobox gives focus back to itself right after this callback).
    window.setTimeout(() => document.getElementById('ff-title')?.focus(), 0);
  };

  return (
    <section aria-label={t('scr.report-finding-edit.template.label')} data-testid="template-slot" className="flex flex-col gap-3 rounded-lg border border-hairline bg-sunken p-4">
      <div className="flex flex-col">
        <span className="text-md font-semibold text-heading">{t('scr.report-finding-edit.template.label')}</span>
        <span className="text-sm text-muted">{canWrite ? t('scr.report-finding-edit.template.hint') : t('scr.report-live-f.template.readOnly')}</span>
      </div>
      <Combobox
        options={options}
        value={null}
        onValueChange={pick}
        filter={matches}
        disabled={!canWrite}
        aria-label={t('scr.report-finding-edit.template.label')}
        placeholder={t('scr.report-live-f.template.placeholder')}
        emptyText={t('scr.report-live-f.template.empty')}
      />
      {org.status === 'error' && (
        <p role="status" data-testid="template-org-error" className="text-sm text-muted">
          {t('scr.report-live-f.template.orgFailed')}
        </p>
      )}
      {applied && (
        <Banner
          tone={applied.missing.length > 0 ? 'warning' : 'success'}
          action={
            <Button
              size="sm"
              variant="secondary"
              iconStart={<LIcon name="undo" size={14} />}
              onClick={() => {
                onApply(applied.undo);
                setApplied(null);
              }}
            >
              {t('scr.report-finding-edit.template.undo')}
            </Button>
          }
        >
          {applied.missing.length > 0 ? (
            <span data-testid="template-missing">{t('scr.report-live-f.template.missing', { names: applied.missing.map((m) => `<${m}>`).join(', ') })}</span>
          ) : applied.smart ? (
            t('scr.report-live-f.template.filled')
          ) : (
            t('scr.report-finding-edit.template.applied', { name: applied.name })
          )}
        </Banner>
      )}
    </section>
  );
}
