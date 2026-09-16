"use client";

// OpTreeDiff (09-19, 09-UI-SPEC §S6.1; D-153, D-149, D-115, CAD-25) — el árbol del editor en
// SÓLO LECTURA con el diff de una propuesta de QUO superpuesto. El diff lo calcula el
// backend (`optree_diff.diff_optrees`, como `CommandDiff` para los scripts); aquí sólo se
// pinta, ÍNTEGRO: filas añadidas con etiqueta `--success` `+ añadida`, eliminadas tachadas
// `--error` `− eliminada`, modificadas `--warning` `~ modificada` con `antes → después` en
// mono 11 bajo la fila (`radius: 2 mm → 3 mm`), movidas con su índice, y los cambios de
// documento (`result_body`, `param_meta`) listados aparte — nada queda fuera del diff.
//
// Reglas (heredan 05.1 E10): el botón que ACEPTA es NEUTRO (`--surface-3`, sin electric, sin
// glow, sin auto-foco); `Rechazar` es ghost `--error`; nada se trunca ni se colapsa; el
// preview de la propuesta es opcional y NO persiste (badge `preview de la propuesta` en el
// visor, lo pone `CadEditor`). Una propuesta calculada sobre otra `rev` es OBSOLETA: se dice
// y no se puede aceptar. Aceptar entra al historial como UN solo paso (`replaceTree`).
// Copy por `t` bajo `cad.diff.*` (D-162).

import { useMemo } from "react";
import type { CSSProperties } from "react";
import type { CadOpTreeDiff, CadProposal, CadSchemaResponse } from "@/lib/cadGenerators";
import { fmtNum, opFields, stepsSummary, type CadDocument, type StepSummary } from "@/lib/cadDocument";
import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { opLabel } from "./OpTreePanel";

export interface OpTreeDiffProps {
  proposal: CadProposal;
  doc: CadDocument;
  schema: CadSchemaResponse | null;
  /** `rev` abierta en el editor: si no coincide con `base_rev` la propuesta es obsoleta. */
  currentRev: number;
  /** Hay una petición de aceptar/rechazar en vuelo. */
  busy: boolean;
  /** El visor muestra el preview de la propuesta (no persiste). */
  previewing: boolean;
  /** Sin CadQuery el preview no existe (el botón queda deshabilitado con la causa). */
  previewDisabledTitle: string | null;
  error: string | null;
  onAccept: () => void;
  onReject: () => void;
  onPreview: () => void;
}

type RowKind = "same" | "added" | "removed" | "modified" | "moved";

interface DiffRow {
  key: string;
  kind: RowKind;
  row: StepSummary;
  /** `antes → después` por campo (sólo `modified`). */
  changes: Array<{ field: string; before: string; after: string }>;
  moved: { from: number; to: number } | null;
}

const MONO = "var(--quasar-font-mono)";

const KIND_COLOR: Record<RowKind, string> = {
  same: "var(--ink-dim)",
  added: "var(--success)",
  removed: "var(--error)",
  modified: "var(--warning)",
  moved: "var(--warning)",
};

function fmtValue(v: unknown, unit?: string): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "number") return unit ? `${fmtNum(v)} ${unit}` : fmtNum(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

function unitFor(schema: CadSchemaResponse | null, op: string, field: string, fromDiff?: string): string | undefined {
  if (fromDiff) return fromDiff;
  const u = opFields(schema, op).find((f) => f.name === field)?.unit;
  return u && u !== "-" ? u : undefined;
}

/** Filas del árbol actual + las de la propuesta, fusionadas por cuerpo en el orden PROPUESTO
 *  (las eliminadas se intercalan donde estaban). */
function mergeRows(doc: CadDocument, proposal: CadProposal, schema: CadSchemaResponse | null): Array<{ body: string; rows: DiffRow[] }> {
  const diff: CadOpTreeDiff = proposal.diff;
  const oldRows = stepsSummary(doc, schema);
  const newRows = stepsSummary({ ...doc, tree: proposal.optree }, schema);
  const key = (body: string, id: string) => `${body}/${id}`;
  const added = new Set(diff.added.map((a) => key(a.body, a.step_id)));
  const removed = new Set(diff.removed.map((r) => key(r.body, r.step_id)));
  const moved = new Map(diff.moved.map((m) => [key(m.body, m.step_id), { from: m.from, to: m.to }]));
  const modified = new Map<string, Array<{ field: string; before: string; after: string }>>();
  for (const m of diff.modified) {
    if (m.step_id === null || m.body === null) continue;
    const k = key(m.body, m.step_id);
    const op = newRows.find((r) => r.body === m.body && r.step_id === m.step_id)?.op ?? "";
    const unit = unitFor(schema, op, m.field, m.unit);
    const list = modified.get(k) ?? [];
    list.push({ field: m.field, before: fmtValue(m.before, unit), after: fmtValue(m.after, unit) });
    modified.set(k, list);
  }

  const bodies: string[] = [];
  for (const b of doc.tree.bodies) bodies.push(b.name);
  for (const b of proposal.optree.bodies) if (!bodies.includes(b.name)) bodies.push(b.name);

  return bodies.map((body) => {
    const olds = oldRows.filter((r) => r.body === body);
    const news = newRows.filter((r) => r.body === body);
    const out: DiffRow[] = [];
    let i = 0;
    const emitRemovedBefore = (stopAt: string | null) => {
      while (i < olds.length) {
        const o = olds[i];
        if (stopAt !== null && o.step_id === stopAt) return;
        if (removed.has(key(body, o.step_id))) {
          out.push({ key: `${key(body, o.step_id)}:removed`, kind: "removed", row: o, changes: [], moved: null });
          i += 1;
        } else if (stopAt === null) {
          i += 1;
        } else {
          return;
        }
      }
    };
    for (const n of news) {
      const k = key(body, n.step_id);
      if (!added.has(k)) {
        emitRemovedBefore(n.step_id);
        if (i < olds.length && olds[i].step_id === n.step_id) i += 1;
      }
      const kind: RowKind = added.has(k) ? "added" : modified.has(k) ? "modified" : moved.has(k) ? "moved" : "same";
      out.push({ key: k, kind, row: n, changes: modified.get(k) ?? [], moved: moved.get(k) ?? null });
    }
    emitRemovedBefore(null);
    return { body, rows: out };
  });
}

function kindLabel(t: Translate, r: DiffRow): string | null {
  switch (r.kind) {
    case "added":
      return t("cad.diff.added");
    case "removed":
      return t("cad.diff.removed");
    case "modified":
      return t("cad.diff.modified");
    case "moved":
      return t("cad.diff.moved", { from: (r.moved?.from ?? 0) + 1, to: (r.moved?.to ?? 0) + 1 });
    default:
      return null;
  }
}

const rowTextStyle: CSSProperties = {
  fontFamily: MONO,
  fontSize: "13px",
  color: "var(--ink-primary)",
};

const buttonBase =
  "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

export function OpTreeDiff({
  proposal,
  doc,
  schema,
  currentRev,
  busy,
  previewing,
  previewDisabledTitle,
  error,
  onAccept,
  onReject,
  onPreview,
}: OpTreeDiffProps) {
  const t = useT();
  const groups = useMemo(() => mergeRows(doc, proposal, schema), [doc, proposal, schema]);
  const docChanges = useMemo(
    () => proposal.diff.modified.filter((m) => m.step_id === null).map((m) => ({ field: m.field, before: fmtValue(m.before), after: fmtValue(m.after) })),
    [proposal.diff.modified],
  );
  const counts = proposal.diff.counts;
  const stale = proposal.base_rev !== currentRev;

  return (
    <div className="flex flex-col gap-4" data-proposal-id={proposal.proposal_id}>
      <Notice tone="warn">
        {t("cad.diff.pending", { n: proposal.diff.n_changes, a: counts.added, m: counts.modified, d: counts.removed })}
      </Notice>
      {proposal.note ? (
        <div className="flex flex-col gap-1">
          <span style={labelStyle}>{t("cad.diff.note")}</span>
          <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-muted)", whiteSpace: "pre-wrap" }}>{proposal.note}</span>
        </div>
      ) : null}
      {stale ? <Notice tone="warn">{t("cad.diff.stale", { base: proposal.base_rev, rev: currentRev })}</Notice> : null}
      {error ? <Notice tone="err">{error}</Notice> : null}

      <div role="tree" aria-label={t("cad.diff.treeLabel")} className="flex flex-col gap-3">
        {groups.map((g) => (
          <div key={g.body} role="group" aria-label={t("cad.tree.body", { name: g.body })} className="flex flex-col gap-1">
            <div className="flex h-8 items-center gap-2">
              <span style={labelStyle}>{t("cad.tree.body", { name: g.body })}</span>
              {proposal.optree.result_body === g.body ? <Badge tone="dim">{t("cad.tree.resultBadge")}</Badge> : null}
            </div>
            <div className="flex flex-col gap-1" style={{ paddingLeft: "16px" }}>
              {g.rows.map((r) => {
                const label = opLabel(t, r.row.label_key, r.row.op);
                const color = KIND_COLOR[r.kind];
                const tag = kindLabel(t, r);
                return (
                  <div key={r.key} className="flex flex-col gap-1" data-diff-kind={r.kind}>
                    <div
                      role="treeitem"
                      aria-selected={false}
                      aria-level={2}
                      className="flex min-h-8 items-center gap-2 rounded-md pr-1"
                      style={{
                        paddingLeft: "4px",
                        border: "1px solid transparent",
                        background: r.kind === "same" ? undefined : `color-mix(in oklch, ${color} 10%, transparent)`,
                        opacity: r.kind === "removed" || !r.row.enabled ? 0.7 : 1,
                      }}
                    >
                      <span
                        role="img"
                        aria-label={tag ?? t("cad.diff.unchanged")}
                        title={tag ?? t("cad.diff.unchanged")}
                        className="inline-block h-2 w-2 shrink-0 rounded-full"
                        style={r.kind === "same" ? { border: `1px solid ${color}`, background: "transparent" } : { background: color }}
                      />
                      <span
                        className="flex min-w-0 flex-1 items-baseline gap-2 truncate"
                        style={{ ...rowTextStyle, textDecoration: r.kind === "removed" ? "line-through" : undefined }}
                      >
                        <span className="truncate">{label}</span>
                        {label !== r.row.op ? <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{r.row.op}</span> : null}
                        {r.row.summary ? (
                          <span className="truncate" style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>
                            {r.row.summary}
                          </span>
                        ) : null}
                      </span>
                      {tag ? (
                        <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0, color, whiteSpace: "nowrap" }}>{tag}</span>
                      ) : null}
                    </div>
                    {r.changes.length > 0 ? (
                      <div className="flex flex-col gap-0.5" style={{ paddingLeft: "20px" }}>
                        {r.changes.map((c) => (
                          <span key={c.field} style={{ ...labelStyle, textTransform: "none", letterSpacing: 0, color: "var(--warning)", whiteSpace: "pre-wrap" }}>
                            {`${c.field}: ${c.before} → ${c.after}`}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {docChanges.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span style={labelStyle}>{t("cad.diff.documentChanges")}</span>
          {docChanges.map((c) => (
            <span key={c.field} style={{ ...labelStyle, textTransform: "none", letterSpacing: 0, color: "var(--warning)", whiteSpace: "pre-wrap" }}>
              {`${c.field}: ${c.before} → ${c.after}`}
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-2 flex-wrap" style={{ paddingTop: "4px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <button
          type="button"
          onClick={onAccept}
          disabled={busy || stale}
          title={stale ? t("cad.diff.staleTitle") : undefined}
          className={buttonBase}
          style={{
            fontFamily: MONO,
            fontSize: "13px",
            background: "var(--surface-3)",
            color: "var(--ink-primary)",
            border: "1px solid rgba(255,255,255,0.10)",
          }}
        >
          {t("cad.diff.accept")}
        </button>
        <button
          type="button"
          onClick={onReject}
          disabled={busy}
          className={buttonBase}
          style={{ fontFamily: MONO, fontSize: "13px", background: "transparent", color: "var(--error)", border: "1px solid rgba(239,68,68,0.35)" }}
        >
          {t("cad.diff.reject")}
        </button>
        <button
          type="button"
          onClick={onPreview}
          disabled={busy || previewDisabledTitle !== null}
          title={previewDisabledTitle ?? undefined}
          aria-pressed={previewing}
          className={buttonBase}
          style={{ fontFamily: MONO, fontSize: "13px", background: "transparent", color: "var(--ink-muted)", border: "1px solid var(--surface-3)" }}
        >
          {previewing ? t("cad.diff.previewHide") : t("cad.diff.preview")}
        </button>
      </div>
    </div>
  );
}

export default OpTreeDiff;
