import { useMemo, useState } from 'react';
import { adaptOrgTemplate, adaptOrgTemplates, adaptTemplates, templateInputToCreate, templateInputToPatch } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { OrgTemplateInput, OrgTemplateLive } from '../api/domain';
import { createTemplate, deleteTemplate, listActiveTemplates, listAdminTemplates, updateTemplate } from '../api/endpoints';
import { ApiError } from '../api/errors';
import { useApiClient, useApiMutation, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import { ORG_TEMPLATES, TODAY } from '../mocks';
import { useScreenState } from '../screens/_lib';
import { fromQuery, readyResult, type DataResult } from './result';

/**
 * ORGANISATION TEMPLATES domain (ADMIN; the findings screen reads the ACTIVE ones through `/api/templates/active`, any role). Plain-text fields only.
 * Backend facts (auth.py 223-421):
 *  - name is required and unique by EXACT match after trim (409 `template_name_taken`, field `name`), title is required (field `title`),
 *    category (9 values) and severity (5 values) are validated (fields `category` / `severity`)
 *  - the server checks the lengths too (name 200 / title 500 characters, the DB columns): 400 `too_long` with the field named (BL-66); the form keeps its own checks
 *  - description / impact / recommendations are optional; blank is stored NULL and returned as ""
 *  - a new template is always active; `setActive` is `PATCH {active}`; every write is audited (`template.create` / `update` / `toggle` / `delete`, BL-64)
 * Every write invalidates the admin list AND the active list (`invalidate.templateChanged`).
 */
export interface TemplatesActions {
  create: (input: OrgTemplateInput) => Promise<OrgTemplateLive>;
  /** PATCH with the whole form. */
  update: (id: string, input: OrgTemplateInput) => Promise<OrgTemplateLive>;
  setActive: (id: string, active: boolean) => Promise<OrgTemplateLive>;
  remove: (id: string) => Promise<void>;
}

export type TemplatesData = DataResult<OrgTemplateLive[]> & { actions: TemplatesActions };

/* ------------------------------------------------------------------ mock implementation */
const reject = (status: number, kind: ApiError['kind'], code: string, field?: string): Promise<never> =>
  Promise.reject(new ApiError({ status, kind, message: code, code, ...(field ? { field } : {}) }));

function useMockTemplates(): TemplatesData {
  const { state } = useScreenState();
  const [rows, setRows] = useState<OrgTemplateLive[]>(() => (state === 'empty' ? [] : [...ORG_TEMPLATES]));
  const [serial, setSerial] = useState(100);
  const actions = useMemo<TemplatesActions>(() => {
    const check = (input: OrgTemplateInput, ignoreId?: string): Promise<never> | null => {
      const name = input.name.trim();
      if (!name) return reject(400, 'validation', 'template_name_empty', 'name');
      if (!input.title.trim()) return reject(400, 'validation', 'template_title_empty', 'title');
      if (name.length > 200) return reject(400, 'validation', 'too_long', 'name');
      if (input.title.trim().length > 500) return reject(400, 'validation', 'too_long', 'title');
      if (rows.some((t) => t.id !== ignoreId && t.name.trim() === name)) return reject(409, 'conflict', 'template_name_taken', 'name');
      return null;
    };
    const fill = (id: string, createdAt: string, i: OrgTemplateInput): OrgTemplateLive => ({
      id,
      createdAt,
      name: i.name.trim(),
      category: i.category,
      severity: i.severity,
      title: i.title.trim(),
      description: i.description.trim(),
      impact: i.impact.trim(),
      recommendations: i.recommendations.trim(),
      active: i.active,
    });
    return {
      create: (input) => {
        const refused = check(input);
        if (refused) return refused;
        const t = fill(`tpl-${String(serial)}`, TODAY, { ...input, active: true });
        setSerial((n) => n + 1);
        setRows((prev) => [...prev, t]);
        return Promise.resolve(t);
      },
      update: (id, input) => {
        const existing = rows.find((t) => t.id === id);
        if (!existing) return reject(404, 'notFound', 'not_found');
        const refused = check(input, id);
        if (refused) return refused;
        const t = fill(id, existing.createdAt, input);
        setRows((prev) => prev.map((x) => (x.id === id ? t : x)));
        return Promise.resolve(t);
      },
      setActive: (id, active) => {
        const existing = rows.find((t) => t.id === id);
        if (!existing) return reject(404, 'notFound', 'not_found');
        const t = { ...existing, active };
        setRows((prev) => prev.map((x) => (x.id === id ? t : x)));
        return Promise.resolve(t);
      },
      remove: (id) => {
        setRows((prev) => prev.filter((t) => t.id !== id));
        return Promise.resolve();
      },
    };
  }, [rows, serial]);
  return { ...readyResult(rows), actions };
}

/* ------------------------------------------------------------------ live implementation */
function useLiveTemplates(enabled: boolean): TemplatesData {
  const qc = useApiClient();
  const query = useApiQuery({ queryKey: qk.adminTemplates, queryFn: ({ signal }) => listAdminTemplates(signal), enabled });
  const raw = query.data;
  const rows = useMemo(() => (raw ? adaptOrgTemplates(raw) : undefined), [raw]);

  const done = () => invalidate.templateChanged(qc);
  const createMutation = useApiMutation({ mutationFn: (input: OrgTemplateInput) => createTemplate(templateInputToCreate(input)), onSuccess: done });
  const updateMutation = useApiMutation({ mutationFn: ({ id, input }: { id: string; input: OrgTemplateInput }) => updateTemplate(id, templateInputToPatch(input)), onSuccess: done });
  const activeMutation = useApiMutation({ mutationFn: ({ id, active }: { id: string; active: boolean }) => updateTemplate(id, { active }), onSuccess: done });
  const removeMutation = useApiMutation({ mutationFn: (id: string) => deleteTemplate(id), onSuccess: done });
  const { mutateAsync: create } = createMutation;
  const { mutateAsync: update } = updateMutation;
  const { mutateAsync: toggle } = activeMutation;
  const { mutateAsync: remove } = removeMutation;

  const actions = useMemo<TemplatesActions>(
    () => ({
      create: async (input) => adaptOrgTemplate(await create(input)),
      update: async (id, input) => adaptOrgTemplate(await update({ id, input })),
      setActive: async (id, active) => adaptOrgTemplate(await toggle({ id, active })),
      remove: async (id) => void (await remove(id)),
    }),
    [create, update, toggle, remove],
  );
  return { ...fromQuery({ ...query, data: rows }), actions };
}

/** The organisation templates (admin: active and inactive). */
export function useOrgTemplates(): TemplatesData {
  const mode = useDataMode();
  const mock = useMockTemplates();
  const live = useLiveTemplates(mode === 'live');
  return pickByMode(mode, mock, live);
}

/* ------------------------------------------------------------------ the ACTIVE templates (the findings form, any role) */
/**
 * The ACTIVE organisation templates the add / edit finding form offers (GET /api/templates/active, ANY role: editors AND viewers; Phase 0 fix B2).
 * Plain data, no write actions. A failed read is not fatal for the form (the built-in templates still work): the caller shows a note and the
 * built-in catalogue (the legacy form swallowed the error silently). Mock mode: the active fixtures.
 */
export interface ActiveTemplate {
  id: string;
  name: string;
  category: string;
  severity: string;
  title: string;
  description: string;
  impact: string;
  /** Plain text, one recommendation per line. */
  recommendations: string;
}

const MOCK_ACTIVE: ActiveTemplate[] = ORG_TEMPLATES.filter((t) => t.active).map(({ id, name, category, severity, title, description, impact, recommendations }) => ({ id, name, category, severity, title, description, impact, recommendations }));
const MOCK_ACTIVE_RESULT: DataResult<ActiveTemplate[]> = readyResult(MOCK_ACTIVE);

export function useActiveTemplates(): DataResult<ActiveTemplate[]> {
  const mode = useDataMode();
  const query = useApiQuery({ queryKey: qk.templates, queryFn: ({ signal }) => listActiveTemplates(signal), enabled: mode === 'live' });
  const raw = query.data;
  const rows = useMemo(() => (raw ? adaptTemplates(raw).map((t) => ({ ...t, id: String(t.id) })) : undefined), [raw]);
  const live = fromQuery({ ...query, data: rows });
  return pickByMode(mode, MOCK_ACTIVE_RESULT, live);
}
