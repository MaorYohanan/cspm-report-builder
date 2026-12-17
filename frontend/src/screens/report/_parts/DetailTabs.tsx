import { useState, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "../../../i18n";
import {
  Badge,
  EmptyState,
  ReferenceLink,
  StateBadge,
} from "../../../kit/data";
import {
  Button,
  Checkbox,
  FileDropZone,
  IconButton,
  Textarea,
} from "../../../kit/forms";
import { Icon } from "../../../kit/layout";
import { Dialog } from "../../../kit/overlays";
import { Avatar } from "./common";
import { EolRowsTable } from "./EolRowsTable";
import { isReferenceLabel } from "./technicalLines";
import { LinkedText } from "./linkify";
import { useAiImprove } from "./useAiImprove";
import { LIcon } from "./icons";
import {
  KIND_LABEL,
  type HistoryItem,
  type LocalEvidence,
  type NoteItem,
  type WorkFinding,
} from "./model";
import type { ExceptionKind } from "../../../mocks";
import { APP_TIME_ZONE } from "../../../lib/tz";

/** Reading text of the detail panes: 16px / 1.75 (Hebrew reading comfort). */
export const READING =
  "text-[length:var(--fs-lg)] leading-[var(--lh-read)] text-ink";

/** `linked`: bare URLs and `[text](url)` become named, clickable links (legacy `linkifyText`; references themselves live in the technical details). */
export function ReadingText({
  children,
  linked = false,
}: {
  children: ReactNode;
  linked?: boolean;
}) {
  return (
    <p dir="auto" className={`${READING} max-w-[68ch] whitespace-pre-line`}>
      {linked && typeof children === "string" ? (
        <LinkedText>{children}</LinkedText>
      ) : (
        children
      )}
    </p>
  );
}

/* ------------------------------------------------------------------ technical */
/**
 * Technical details as the legacy lines: `Label: value` rows, free lines without a label (one wide cell), the Reference
 * line(s) last as a named link. URLs inside the other lines are linkified too.
 */
export function TechnicalTab({
  finding,
  canWrite = false,
  onSetEolTarget,
}: {
  finding: WorkFinding;
  canWrite?: boolean;
  onSetEolTarget?: (index: number, target: string) => void;
}) {
  return (
    <>
      <dl
        dir="ltr"
        className="overflow-hidden rounded-md border border-hairline bg-surface text-start"
        data-testid="technical-list"
      >
        {finding.technical.map((l, i) => (
          <div
            key={`${l.label}-${i}`}
            className={`grid ${l.label ? "grid-cols-[minmax(7rem,10rem)_minmax(0,1fr)]" : "grid-cols-1"} ${i > 0 ? "border-t border-hairline" : ""}`}
          >
            {l.label ? (
              <dt className="bg-sunken px-3 py-2 text-sm font-semibold text-muted">
                {l.label}
              </dt>
            ) : null}
            <dd className="min-w-0 px-3 py-2 text-md text-ink">
              {isReferenceLabel(l.label) && l.href ? (
                <ReferenceLink href={l.href}>{l.value || l.href}</ReferenceLink>
              ) : (
                <bdi
                  dir={l.label ? "ltr" : "auto"}
                  className={
                    l.label ? "font-mono text-sm break-all" : "break-words"
                  }
                >
                  <LinkedText>{l.value}</LinkedText>
                </bdi>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {finding.eolRows?.length ? (
        <EolRowsTable
          rows={finding.eolRows}
          canWrite={canWrite}
          {...(onSetEolTarget ? { onSetTarget: onSetEolTarget } : {})}
        />
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ recommendations */
export function RecommendationsTab({
  finding,
  checks,
  onChange,
}: {
  finding: WorkFinding;
  checks: boolean[];
  onChange: (next: boolean[]) => void;
}) {
  const { t, n } = useI18n();
  const done = finding.recommendations.filter((_, i) => checks[i]).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted tabular-nums">
        {t("scr.report-findings.rec.progress", {
          done: n(done),
          total: n(finding.recommendations.length),
        })}
      </p>
      <ul className="flex flex-col gap-2">
        {finding.recommendations.map((r, i) => (
          <li
            key={i}
            className="rounded-md border border-hairline bg-surface px-4 py-3"
          >
            <Checkbox
              checked={!!checks[i]}
              onCheckedChange={(c) =>
                onChange(
                  finding.recommendations.map((_, j) =>
                    j === i ? c : !!checks[j],
                  ),
                )
              }
              label={
                <span
                  dir="auto"
                  className={`${READING} ${checks[i] ? "text-muted line-through" : ""}`}
                >
                  <LinkedText>{r}</LinkedText>
                </span>
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StandardsTab({ finding }: { finding: WorkFinding }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {finding.standards.map((s) => (
        <li
          key={s}
          className="rounded-md border border-hairline bg-surface px-3 py-2 text-md text-ink"
        >
          <bdi dir="auto">{s}</bdi>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ evidence */
/** Drawn stand-in for evidence the fixtures only describe (no image data): a screenshot, a log or a config file. */
function EvidenceArt({ kind }: { kind: LocalEvidence["kind"] }) {
  return (
    <svg
      viewBox="0 0 160 100"
      className="size-full"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
    >
      <rect width="160" height="100" className="fill-sunken" />
      {kind === "screenshot" && (
        <>
          <rect
            x="12"
            y="10"
            width="136"
            height="80"
            rx="6"
            className="fill-surface stroke-hairline-strong"
          />
          <rect
            x="12"
            y="10"
            width="136"
            height="14"
            rx="6"
            className="fill-hover"
          />
          {[22, 30, 38].map((x) => (
            <circle
              key={x}
              cx={x}
              cy="17"
              r="2.2"
              className="fill-hairline-strong"
            />
          ))}
          <rect
            x="22"
            y="34"
            width="60"
            height="6"
            rx="2"
            className="fill-hairline-strong"
          />
          <rect
            x="22"
            y="46"
            width="116"
            height="16"
            rx="3"
            className="fill-accent-tint stroke-accent"
          />
          <rect
            x="22"
            y="68"
            width="90"
            height="5"
            rx="2"
            className="fill-hairline-strong"
          />
          <rect
            x="22"
            y="78"
            width="70"
            height="5"
            rx="2"
            className="fill-hairline-strong"
          />
        </>
      )}
      {kind === "log" && (
        <>
          <rect
            x="12"
            y="10"
            width="136"
            height="80"
            rx="6"
            className="fill-surface stroke-hairline-strong"
          />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <g key={i}>
              <rect
                x="20"
                y={20 + i * 11}
                width="8"
                height="4"
                rx="1"
                className="fill-accent"
              />
              <rect
                x="32"
                y={20 + i * 11}
                width={[96, 70, 104, 54, 88, 64][i]}
                height="4"
                rx="1"
                className={i === 2 ? "fill-danger" : "fill-hairline-strong"}
              />
            </g>
          ))}
        </>
      )}
      {kind === "config" && (
        <>
          <rect
            x="12"
            y="10"
            width="136"
            height="80"
            rx="6"
            className="fill-surface stroke-hairline-strong"
          />
          <path
            d="M26 24c-5 0-5 5-5 8s0 8-5 8M26 24h2M134 24c5 0 5 5 5 8s0 8 5 8"
            className="stroke-muted"
            fill="none"
            strokeWidth="1.6"
            strokeLinecap="round"
            transform="translate(0 -4)"
          />
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <rect
                x="34"
                y={32 + i * 12}
                width="26"
                height="4"
                rx="1"
                className="fill-accent"
              />
              <rect
                x="64"
                y={32 + i * 12}
                width={[50, 38, 60, 30][i]}
                height="4"
                rx="1"
                className="fill-hairline-strong"
              />
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

export function EvidenceThumb({ e }: { e: LocalEvidence }) {
  return (
    <div className="aspect-[16/10] w-full overflow-hidden rounded-md border border-hairline bg-sunken">
      {e.url ? (
        <img src={e.url} alt="" className="size-full object-cover" />
      ) : (
        <EvidenceArt kind={e.kind} />
      )}
    </div>
  );
}

export interface EvidenceTabProps {
  finding: WorkFinding;
  canWrite: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
}

/** Real evidence gallery: thumbnails with captions, a lightbox with prev/next, and (for editors) add / paste / remove. */
export function EvidenceTab({
  finding,
  canWrite,
  onAdd,
  onRemove,
}: EvidenceTabProps) {
  const { t, n, dir } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const list = finding.evidence;
  const current = open !== null ? list[open] : undefined;
  const step = (d: number) =>
    setOpen((i) =>
      i === null || list.length === 0
        ? null
        : (i + d + list.length) % list.length,
    );
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    // Physical arrows like a carousel: in RTL the next item lies to the left.
    const forward = (e.key === "ArrowRight") === (dir === "ltr");
    step(forward ? 1 : -1);
  };
  const kb = (kb: number) => `${n(kb)} KB`;
  return (
    <div className="flex flex-col gap-4">
      {list.length === 0 && (
        <EmptyState
          compact
          icon="inbox"
          title={t("scr.report-findings.evidence.empty")}
          hint={
            canWrite ? t("scr.report-findings.evidence.emptyHint") : undefined
          }
        />
      )}
      {list.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-4">
          {list.map((e, i) => (
            <li key={e.id} className="group relative flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setOpen(i)}
                aria-label={`${t("scr.report-findings.evidence.open")}: ${e.name}`}
                className="kit-focus flex flex-col gap-2 rounded-md text-start [--kit-radius:var(--radius-md)]"
              >
                <EvidenceThumb e={e} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <bdi
                    dir="ltr"
                    className="truncate font-mono text-sm text-heading"
                  >
                    {e.name}
                  </bdi>
                  <span dir="auto" className="line-clamp-2 text-sm text-muted">
                    {e.caption}
                  </span>
                  <span className="text-xs text-subtle tabular-nums">
                    {kb(e.sizeKb)}
                  </span>
                </span>
              </button>
              {canWrite && (
                <IconButton
                  size="sm"
                  variant="secondary"
                  aria-label={`${t("scr.report-findings.evidence.remove")}: ${e.name}`}
                  onClick={() => onRemove(e.id)}
                  className="absolute end-2 top-2 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <LIcon name="trash" size={14} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <FileDropZone
          value={[]}
          onChange={onAdd}
          multiple
          maxFiles={10}
          accept={["image/png", "image/jpeg"]}
          maxSize={10 * 1024 * 1024}
          pasteScope="document"
          hint={t("scr.report-findings.evidence.hint")}
        />
      )}
      {current && (
        <Dialog
          open
          onOpenChange={(o) => !o && setOpen(null)}
          title={
            <bdi dir="ltr" className="font-mono">
              {current.name}
            </bdi>
          }
          description={t("scr.report-findings.evidence.position", {
            current: n((open ?? 0) + 1),
            total: n(list.length),
          })}
          size="lg"
          onKeyDown={onKey}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => step(-1)}
                disabled={list.length < 2}
                iconStart={
                  <Icon
                    name="chevron"
                    directional
                    className="rotate-180"
                    width={16}
                    height={16}
                  />
                }
              >
                {t("scr.report-findings.evidence.prev")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => step(1)}
                disabled={list.length < 2}
                iconEnd={
                  <Icon name="chevron" directional width={16} height={16} />
                }
              >
                {t("scr.report-findings.evidence.next")}
              </Button>
              {canWrite && (
                <Button
                  variant="ghost"
                  className="ms-auto text-danger"
                  iconStart={<LIcon name="trash" size={14} />}
                  onClick={() => {
                    onRemove(current.id);
                    setOpen(null);
                  }}
                >
                  {t("scr.report-findings.evidence.remove")}
                </Button>
              )}
            </>
          }
        >
          <div className="flex flex-col gap-3 pb-2">
            <div className="mx-auto w-full max-w-[560px]">
              <EvidenceThumb e={current} />
            </div>
            <p dir="auto" className="text-md text-ink">
              {current.caption}
            </p>
            <p className="flex items-center gap-2 text-sm text-muted">
              <Icon name="file" width={14} height={14} />
              <span>
                {t(`scr.report-findings.evidence.kind.${current.kind}`)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{kb(current.sizeKb)}</span>
            </p>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ notes */
export interface NotesTabProps {
  notes: NoteItem[];
  canWrite: boolean;
  onAdd: (text: string) => void;
  onDelete: (id: string) => void;
}

export function NotesTab({ notes, canWrite, onAdd, onDelete }: NotesTabProps) {
  const { t, date } = useI18n();
  const [text, setText] = useState("");
  const add = () => {
    if (!text.trim()) return;
    onAdd(text.trim());
    setText("");
  };
  return (
    <div className="flex flex-col gap-4">
      {notes.length === 0 ? (
        <EmptyState
          compact
          icon="edit"
          title={t("scr.report-findings.notes.empty")}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {notes.map((n) => (
            <li
              key={n.id}
              className="flex gap-3 rounded-md border border-hairline bg-surface px-4 py-3"
            >
              {n.author ? <Avatar name={n.author} /> : null}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  {n.author ? (
                    <span className="font-semibold text-heading">
                      {n.author}
                    </span>
                  ) : null}
                  {/* An instant is localised; a legacy note carries its time as text (`he-IL`), shown as written. */}
                  <span className="text-muted">
                    {n.at
                      ? date(n.at, {
                          dateStyle: "medium",
                          timeStyle: "short",
                          timeZone: APP_TIME_ZONE,
                        })
                      : (n.label ?? "")}
                  </span>
                </p>
                <p dir="auto" className={`${READING} whitespace-pre-line`}>
                  {n.text}
                </p>
              </div>
              {canWrite && (
                <IconButton
                  size="sm"
                  aria-label={t("scr.report-findings.notes.delete")}
                  onClick={() => onDelete(n.id)}
                >
                  <LIcon name="trash" size={14} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <div className="flex flex-col gap-2">
          <Textarea
            aria-label={t("scr.report-findings.notes.add")}
            placeholder={t("scr.report-findings.notes.placeholder")}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") add();
            }}
          />
          <div>
            <Button
              variant="primary"
              size="sm"
              onClick={add}
              disabled={!text.trim()}
            >
              {t("scr.report-findings.notes.add")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ exception */
export interface ExceptionTabProps {
  finding: WorkFinding;
  canWrite: boolean;
  onDismiss: (kind: ExceptionKind) => void;
  onRestore: () => void;
  onUpdateReason: (reason: string) => void;
}

function HistoryRow({ h }: { h: HistoryItem }) {
  const { t, date } = useI18n();
  return (
    <li className="flex flex-col gap-0.5 border-s-2 border-hairline-strong ps-4">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-heading">
          {h.kind === "restore"
            ? t("scr.report-findings.exception.restored")
            : t(KIND_LABEL[h.kind])}
        </span>
        <span className="text-muted">
          {[
            h.by,
            h.at
              ? date(h.at, { dateStyle: "medium", timeZone: APP_TIME_ZONE })
              : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </p>
      {h.reason && (
        <p dir="auto" className="text-md text-muted">
          {h.reason}
        </p>
      )}
    </li>
  );
}

export function ExceptionTab({
  finding,
  canWrite,
  onDismiss,
  onRestore,
  onUpdateReason,
}: ExceptionTabProps) {
  const { t, date } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const ai = useAiImprove(draft, setDraft, { kind: "reason" });
  const ex = finding.exception;
  if (finding.state === "normal" || !ex) {
    return (
      <div className="flex flex-col gap-4">
        <EmptyState
          compact
          icon="check-circle"
          title={t("scr.report-findings.exception.none")}
          hint={t("scr.report-findings.exception.noneHint")}
          actions={
            canWrite ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onDismiss("exclude")}
              >
                {t("scr.report-findings.dismiss.action")}
              </Button>
            ) : undefined
          }
        />
        {finding.history.length > 0 && <HistoryList items={finding.history} />}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3 rounded-md border border-hairline bg-surface px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <StateBadge state={finding.state} />
          <Badge tone="neutral">{t(KIND_LABEL[ex.kind])}</Badge>
          {(ex.by || ex.date) && (
            <span className="text-sm text-muted">
              {[ex.by, ex.date ? date(ex.date, { dateStyle: "medium" }) : ""]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </div>
        {editing ? (
          <div className="flex flex-col gap-3">
            <Textarea
              aria-label={t("scr.report-findings.reason.label")}
              rows={4}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              actions={ai.button}
            />
            {ai.panel}
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onUpdateReason(draft.trim());
                  setEditing(false);
                }}
              >
                {t("common.save")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setEditing(false)}
              >
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-xs font-semibold text-muted">
              {t("scr.report-findings.reason.label")}
            </p>
            {ex.reason.trim() ? (
              <ReadingText>{ex.reason}</ReadingText>
            ) : (
              <p className="text-md text-muted" data-testid="no-reason">
                {finding.state === "temporary"
                  ? t("scr.report-findings.reason.noneTemporary")
                  : t("scr.report-findings.reason.none")}
              </p>
            )}
            {canWrite && (
              <div className="flex flex-wrap gap-2">
                {finding.state !== "temporary" && (
                  <Button
                    size="sm"
                    variant="secondary"
                    iconStart={<Icon name="edit" width={14} height={14} />}
                    onClick={() => {
                      setDraft(ex.reason);
                      setEditing(true);
                    }}
                  >
                    {t("scr.report-findings.exception.editReason")}
                  </Button>
                )}
                <Button size="sm" variant="secondary" onClick={onRestore}>
                  {t("scr.report-findings.exception.restore")}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
      <HistoryList items={finding.history} />
    </div>
  );
}

function HistoryList({ items }: { items: HistoryItem[] }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-3">
      <h4 className="flex items-center gap-1.5 text-sm font-semibold text-heading">
        <LIcon name="history" size={15} className="text-muted" />
        {t("scr.report-findings.exception.history")}
      </h4>
      <ul className="flex flex-col gap-4">
        {items.map((h) => (
          <HistoryRow key={h.id} h={h} />
        ))}
      </ul>
    </section>
  );
}
