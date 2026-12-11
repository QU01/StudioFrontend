"use client";

// CadHitlContent (09-16, 09-UI-SPEC §S6; D-150, D-152, D-115, CAD-15) — el CUERPO de las
// cards HITL de las tools `cad_*` de QUO (09-11). `HitlCard` sólo despacha por `tool`; aquí
// vive el material sobre el que el humano decide, por `payload.kind`:
//
//   · `optree` (cad_generator_create): «QUO propone crear/editar el diseño "{nombre}" con {n}
//     pasos y {m} parámetros:» + lista mono de pasos (`1 · workplane XY`, …) + tabla de
//     parámetros promovidos; si `publish`, badge `se publicará como {name}@{version}`.
//   · `script` (cad_script_propose): MISMO contrato que `run_workspace_command` (`files`
//     ÍNTEGROS, `diff_since_last_approval`, `first_execution`): label «Script CadQuery propuesto
//     (completo) — {nombre}», bloque mono 12 sobre `--surface-3` con alto máximo 45 % del viewport, scroll
//     interno y números de línea — NUNCA truncado ni colapsado (T-09-05); debajo `CommandDiff`
//     (diff calculado en el backend) y la nota del sandbox.
//   · `cad_run` / `cad_from_run` (costosas): «Generar geometría con {ref} para {run · candidato
//     / parámetros dados}. Costo estimado: ≈ {t}.» ANTES de gastar (D-107).
//   · `optree_edit` (cad_optree_edit, 09-19, D-153): card CORTA — «QUO propone {n} cambios al
//     borrador abierto "{nombre}". Revísalos en el editor CAD.» + `Ver en el editor` (ghost,
//     `openInCad({kind: "draft"})`). La decisión se toma en el editor (§S6.1), pero la card
//     también lleva el diff ÍNTEGRO calculado en el backend (`+ añadida` / `~ modificada`
//     `antes → después` / `− eliminada`): su botón «Aceptar cambios» converge con el backend
//     y nadie aprueba sin ver qué cambia (D-115, ADR 0004 §2).
//   · `mesh_cfd` / `mesh_fem` / `fem_solve` (costosas): qué se malla o se resuelve, con qué
//     materiales, apoyos y cargas, ANTES de gastar cómputo.
//   · `kind` desconocido o payload ilegible ⇒ aviso: la dirección segura del fallo es la que
//     produce MÁS lectura, nunca un hueco que parezca «no hay nada que revisar».
//
// Seguridad (hereda las reglas vinculantes de `HitlCard` para el camino de comandos): todo se
// renderiza como texto React escapado (jamás markdown/HTML), el fichero se envuelve y no se
// recorta, y la etiqueta/tono del botón de aprobación son NEUTROS para árbol y script (regla
// E10 del 05.1: sin foco inicial — eso lo garantiza `HitlCard`, que no lo añade). Copy por `t`
// bajo `cad.hitl.*` (D-162).

import type { ReactNode } from "react";
import { useT, type Translate } from "@/lib/i18n";
import { openInCad } from "@/stores/cadNavigation";
import { CfdNativeHitlContent } from "./CfdNativeHitlContent";
import { CommandDiff } from "./CommandDiff";

/** Tools `cad_*` con diálogo propio (09-11 `_SELF_CONFIRMING_TOOLS`; 09-19 añade `cad_optree_edit`). */
export const CAD_HITL_TOOLS = new Set(["cad_generator_create", "cad_script_propose", "cad_generator_run", "cad_from_run", "cad_optree_edit", "mesh_cfd", "mesh_fem", "fem_solve", "cfd_solve", "cfd_native_solve"]);

const COSTLY_TOOLS = new Set(["cad_generator_run", "cad_from_run", "mesh_cfd", "mesh_fem", "fem_solve", "cfd_solve", "cfd_native_solve"]);

/** Etiqueta del botón de aprobación por tool (UI-SPEC §S6 / Copywriting «CTA — diálogos HITL»). */
export function cadHitlApproveLabel(tool: string, t: Translate): string {
  if (tool === "cad_script_propose") return t("cad.hitl.saveScript");
  if (tool === "cad_optree_edit") return t("cad.diff.accept");
  if (tool === "mesh_cfd" || tool === "mesh_fem") return t("cad.mesh.hitl.confirm");
  if (tool === "fem_solve") return t("cad.solve.hitl.confirm");
  if (tool === "cfd_native_solve") return t("cad.cfd.hitl.confirm");
  if (tool === "cfd_solve") return t("cad.fluent.hitl.confirm");
  if (COSTLY_TOOLS.has(tool)) return t("cad.hitl.confirmGenerate");
  return t("cad.hitl.approve");
}

/** Tono del botón: NEUTRO para árbol y script (D-117/E10); electric sólo para las costosas. */
export function cadHitlApproveTone(tool: string): "neutral" | "electric" {
  return COSTLY_TOOLS.has(tool) ? "electric" : "neutral";
}

// ── Lectura DEFENSIVA del payload (llega como `unknown` del WS) ──────────────

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

interface CardParam {
  nombre: string;
  unidad: string;
  default: number | null;
  min: number | null;
  max: number | null;
}

function readParams(v: unknown): CardParam[] {
  if (!Array.isArray(v)) return [];
  const out: CardParam[] = [];
  for (const entry of v) {
    const r = asRecord(entry);
    if (!r || typeof r.nombre !== "string") continue;
    out.push({ nombre: r.nombre, unidad: asString(r.unidad, "—"), default: asNumber(r.default), min: asNumber(r.min), max: asNumber(r.max) });
  }
  return out;
}

/** `{"seconds_min": 1, "seconds_max": 10}` → `1–10 s` (mismo texto que `_fmt_estimate` del backend). */
function fmtEstimate(v: unknown, t: Translate): string {
  const r = asRecord(v);
  const lo = r ? asNumber(r.seconds_min) : null;
  const hi = r ? asNumber(r.seconds_max) : null;
  if (lo === null || hi === null) return t("cad.hitl.estimateUnknown");
  const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return lo === hi ? `${num(lo)} s` : `${num(lo)}–${num(hi)} s`;
}

// ── Primitivas de presentación (mismos tokens que HitlCard/CommandDiff) ───────

const MONO = "var(--quasar-font-mono)";
const SANS = "var(--quasar-font-sans)";

function MonoLabel({ text }: { text: string }) {
  return (
    <span style={{ fontFamily: MONO, fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-dim)" }}>{text}</span>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <div style={{ fontFamily: SANS, fontSize: "14px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{children}</div>;
}

function WarningNotice({ text }: { text: string }) {
  return <div style={{ fontFamily: SANS, fontSize: "12px", lineHeight: 1.5, color: "var(--warning)" }}>{text}</div>;
}

function WarningBadge({ text }: { text: string }) {
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      style={{ fontFamily: MONO, fontSize: "12px", color: "var(--warning)", background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.35)", padding: "3px 12px" }}
    >
      {text}
    </span>
  );
}

function Mono({ children }: { children: ReactNode }) {
  return <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{children}</span>;
}

const cellStyle = { fontFamily: MONO, fontSize: "12px", padding: "3px 8px", textAlign: "left" as const, color: "var(--ink-muted)" };

function ParamsTable({ params, t }: { params: CardParam[]; t: Translate }) {
  if (params.length === 0) return <MonoLabel text={t("cad.hitl.noParams")} />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <MonoLabel text={t("cad.hitl.params")} />
      <table style={{ borderCollapse: "collapse", background: "var(--surface-3)", borderRadius: "var(--radius-sm)", width: "100%" }}>
        <thead>
          <tr>
            <th style={{ ...cellStyle, color: "var(--ink-dim)", fontWeight: 400 }}>{t("cad.hitl.colName")}</th>
            <th style={{ ...cellStyle, color: "var(--ink-dim)", fontWeight: 400 }}>{t("cad.hitl.colUnit")}</th>
            <th style={{ ...cellStyle, color: "var(--ink-dim)", fontWeight: 400 }}>{t("cad.hitl.colDefault")}</th>
            <th style={{ ...cellStyle, color: "var(--ink-dim)", fontWeight: 400 }}>{t("cad.hitl.colRange")}</th>
          </tr>
        </thead>
        <tbody>
          {params.map((p) => (
            <tr key={p.nombre}>
              <td style={{ ...cellStyle, color: "var(--ink-primary)" }}>{p.nombre}</td>
              <td style={cellStyle}>{p.unidad}</td>
              <td style={cellStyle}>{p.default === null ? "—" : `${p.default} ${p.unidad}`}</td>
              <td style={cellStyle}>{p.min === null && p.max === null ? t("cad.hitl.noRange") : `${p.min ?? "−∞"}–${p.max ?? "∞"}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Script ÍNTEGRO con números de línea (D-115). alto máximo de 45 % del viewport + scroll interno: el contenido
 * no se capa, no se resume y no se colapsa — sólo se hace navegable. Cada línea lógica es una
 * fila flex que ENVUELVE (nada queda escondido a la derecha del viewport, T-05.1-35).
 */
function ScriptBlock({ content }: { content: string }) {
  const lines = content.split("\n");
  const gutter = `${String(lines.length).length}ch`;
  return (
    <div style={{ maxHeight: "45vh", overflowY: "auto", padding: "10px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)" }}>
      {lines.map((line, i) => (
        <div key={i} style={{ display: "flex", gap: 12, fontFamily: MONO, fontSize: "12px", lineHeight: 1.5 }}>
          <span style={{ minWidth: gutter, flexShrink: 0, textAlign: "right", color: "var(--ink-dim)", userSelect: "none" }}>{i + 1}</span>
          <span style={{ flex: 1, minWidth: 0, color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{line}</span>
        </div>
      ))}
    </div>
  );
}

// ── Variantes ───────────────────────────────────────────────────────────────

function TreeContent({ tool, p, t }: { tool: string; p: Record<string, unknown>; t: Translate }) {
  const steps = Array.isArray(p.steps) ? p.steps.filter((s): s is string => typeof s === "string") : [];
  const params = readParams(p.params);
  const name = asString(p.name, "—");
  const action = tool === "cad_generator_create" ? t("cad.hitl.actionCreate") : t("cad.hitl.actionEdit");
  const publish = p.publish === true;
  const version = asString(p.version, "—");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Body>{t("cad.hitl.treeIntro", { action, name, n: steps.length, m: params.length })}</Body>
      <ol style={{ margin: 0, padding: "10px 12px", listStyle: "none", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 2 }}>
        {steps.map((s, i) => (
          <li key={i} style={{ fontFamily: MONO, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {s}
          </li>
        ))}
      </ol>
      <ParamsTable params={params} t={t} />
      <div>{publish ? <WarningBadge text={t("cad.hitl.willPublish", { name, version })} /> : <MonoLabel text={t("cad.hitl.asDraft")} />}</div>
    </div>
  );
}

function ScriptContent({ p, t }: { p: Record<string, unknown>; t: Translate }) {
  const files = Array.isArray(p.files) ? p.files : [];
  const first = files.length > 0 ? asRecord(files[0]) : null;
  const content = first && typeof first.content === "string" ? first.content : null;
  const name = asString(p.name, first ? asString(first.path, "—") : "—");
  const diff = asString(p.diff_since_last_approval);
  // Sólo un `false` EXPLÍCITO significa «ya aprobaste esto antes» (misma regla que HitlCard).
  const firstExecution = p.first_execution !== false;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <MonoLabel text={t("cad.hitl.scriptLabel", { name })} />
      {content === null ? <div style={{ fontFamily: SANS, fontSize: "12px", lineHeight: 1.5, color: "var(--error)" }}>{t("cad.hitl.scriptMissing")}</div> : <ScriptBlock content={content} />}
      <CommandDiff diff={diff} firstExecution={firstExecution} />
      <div style={{ fontFamily: SANS, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-dim)" }}>{t("cad.hitl.sandboxNote")}</div>
    </div>
  );
}

function CostContent({ kind, p, t }: { kind: string; p: Record<string, unknown>; t: Translate }) {
  const ref = asString(p.generator_ref, "—");
  const target =
    kind === "cad_from_run"
      ? t("cad.hitl.targetRun", { id: asString(p.run_id, "—"), i: asString(p.candidate_id, "—") })
      : t("cad.hitl.targetParams");
  const outputs = Array.isArray(p.outputs) ? p.outputs.filter((o): o is string => typeof o === "string") : [];
  const values = asRecord(kind === "cad_from_run" ? asRecord(p.resolved)?.values : p.params);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Body>{t("cad.hitl.costRun", { ref, target, t: fmtEstimate(p.estimate, t) })}</Body>
      {outputs.length > 0 ? (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <MonoLabel text={t("cad.hitl.outputs")} />
          <Mono>{outputs.map((o) => o.toUpperCase()).join(", ")}</Mono>
        </div>
      ) : null}
      {values && Object.keys(values).length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <MonoLabel text={kind === "cad_from_run" ? t("cad.hitl.resolvedParams") : t("cad.hitl.givenParams")} />
          <div style={{ padding: "8px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 2 }}>
            {Object.entries(values).map(([k, v]) => (
              <span key={k} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)" }}>
                {`${k} = ${typeof v === "number" || typeof v === "string" ? String(v) : JSON.stringify(v)}`}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── `optree_edit` (09-19): card corta + diff ÍNTEGRO ────────────────────────

interface DiffLine {
  kind: "added" | "removed" | "modified" | "moved" | "document";
  text: string;
}

function fmtDiffValue(v: unknown, unit: string): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "number") {
    const n = Number.isInteger(v) ? String(v) : String(Number(v.toFixed(6)));
    return unit ? `${n} ${unit}` : n;
  }
  if (typeof v === "string" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

/** Todas las líneas del diff del backend, en texto mono (nada se omite). */
function readDiffLines(diff: Record<string, unknown> | null, t: Translate): DiffLine[] {
  if (!diff) return [];
  const out: DiffLine[] = [];
  const list = (v: unknown) => (Array.isArray(v) ? v.map(asRecord).filter((r): r is Record<string, unknown> => r !== null) : []);
  for (const a of list(diff.added)) {
    out.push({ kind: "added", text: `${t("cad.diff.added")} · ${asString(a.body, "—")} · ${asString(a.op, "—")} (${asString(a.step_id, "—")}) @ ${(asNumber(a.index) ?? 0) + 1}` });
  }
  for (const r of list(diff.removed)) {
    out.push({ kind: "removed", text: `${t("cad.diff.removed")} · ${asString(r.body, "—")} · ${asString(r.op, "—")} (${asString(r.step_id, "—")})` });
  }
  for (const m of list(diff.modified)) {
    const unit = asString(m.unit);
    const before = fmtDiffValue(m.before, unit);
    const after = fmtDiffValue(m.after, unit);
    if (typeof m.step_id === "string") {
      out.push({ kind: "modified", text: `${t("cad.diff.modified")} · ${asString(m.body, "—")} · ${m.step_id} · ${asString(m.field, "—")}: ${before} → ${after}` });
    } else {
      out.push({ kind: "document", text: `${asString(m.field, "—")}: ${before} → ${after}` });
    }
  }
  for (const mv of list(diff.moved)) {
    out.push({ kind: "moved", text: `${t("cad.diff.moved", { from: (asNumber(mv.from) ?? 0) + 1, to: (asNumber(mv.to) ?? 0) + 1 })} · ${asString(mv.body, "—")} · ${asString(mv.step_id, "—")}` });
  }
  return out;
}

const DIFF_COLORS: Record<DiffLine["kind"], string> = {
  added: "var(--success)",
  removed: "var(--error)",
  modified: "var(--warning)",
  moved: "var(--warning)",
  document: "var(--warning)",
};

function OpTreeEditContent({ p, t }: { p: Record<string, unknown>; t: Translate }) {
  const name = asString(p.name, "—");
  const draftId = asString(p.draft_id);
  const n = asNumber(p.n_changes) ?? 0;
  const note = asString(p.note);
  const lines = readDiffLines(asRecord(p.diff), t);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Body>{t("cad.hitl.optreeEdit", { n, name })}</Body>
      {note ? (
        <div style={{ fontFamily: SANS, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-muted)", whiteSpace: "pre-wrap" }}>{note}</div>
      ) : null}
      {lines.length === 0 ? (
        <WarningNotice text={t("cad.hitl.diffMissing")} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <MonoLabel text={t("cad.hitl.diffLabel")} />
          <div style={{ padding: "10px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 2 }}>
            {lines.map((l, i) => (
              <span key={i} style={{ fontFamily: MONO, fontSize: "12px", lineHeight: 1.5, color: DIFF_COLORS[l.kind], whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {l.text}
              </span>
            ))}
          </div>
        </div>
      )}
      <div>
        <button
          type="button"
          disabled={!draftId}
          onClick={() => {
            if (draftId) openInCad({ kind: "draft", draftId });
          }}
          className="inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
          style={{ fontFamily: MONO, fontSize: "13px", background: "transparent", color: "var(--ink-muted)", border: "1px solid var(--surface-3)" }}
        >
          {t("cad.hitl.viewInEditor")}
        </button>
      </div>
    </div>
  );
}

// ── `mesh_cfd`: qué se va a mallar, cómo y en qué formatos (antes de gastar cómputo) ──

function MeshContent({ p, t }: { p: Record<string, unknown>; t: Translate }) {
  const sm = asRecord(p.summary) ?? {};
  const infl = asRecord(sm.inflation);
  const outputs = Array.isArray(sm.outputs) ? sm.outputs.filter((o): o is string => typeof o === "string") : [];
  const selections = Array.isArray(sm.named_selections) ? sm.named_selections.filter((o): o is string => typeof o === "string") : [];
  const rows: [string, string][] = [
    [t("cad.mesh.hitl.geometry"), asString(sm.geometry, "—")],
    [t("cad.mesh.hitl.domain"), asString(sm.mode, "—") === "internal" ? t("cad.mesh.setup.internal") : t("cad.mesh.setup.external")],
    [
      t("cad.mesh.hitl.inflation"),
      infl
        ? t("cad.mesh.hitl.inflationLine", {
            n: String(infl.layers ?? "—"),
            g: String(infl.growth_rate ?? "—"),
            first: String(infl.first_layer ?? "—"),
          })
        : t("cad.mesh.setup.off"),
    ],
    [t("cad.mesh.hitl.selections"), selections.length ? selections.join(", ") : t("cad.mesh.hitl.autoSelections")],
    [t("cad.hitl.outputs"), outputs.map((o) => t(`cad.mesh.format.${o}`)).join(", ") || "—"],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Body>{t("cad.mesh.hitl.body")}</Body>
      <div style={{ padding: "8px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 3 }}>
        {rows.map(([k, v]) => (
          <span key={k} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)", wordBreak: "break-all" }}>
            <span style={{ color: "var(--ink-dim)" }}>{k}: </span>
            {v}
          </span>
        ))}
      </div>
    </div>
  );
}

// ── `mesh_fem`: sólido, elemento, grupos y formatos (antes de gastar cómputo) ──

function FemMeshContent({ p, t }: { p: Record<string, unknown>; t: Translate }) {
  const sm = asRecord(p.summary) ?? {};
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((o): o is string => typeof o === "string") : []);
  const faceGroups = strings(sm.face_groups);
  const bodyGroups = strings(sm.body_groups);
  const rows: [string, string][] = [
    [t("cad.mesh.hitl.geometry"), asString(sm.geometry, "—")],
    [t("cad.mesh.fem.element"), asString(sm.element, "—")],
    [t("cad.mesh.fem.bodies"), sm.conformal === false ? t("cad.mesh.fem.separate") : t("cad.mesh.fem.conformal")],
    [t("cad.mesh.fem.faceGroups"), faceGroups.length ? faceGroups.join(", ") : "—"],
    [t("cad.mesh.fem.bodyGroupsShort"), bodyGroups.length ? bodyGroups.join(", ") : t("cad.mesh.hitl.autoSelections")],
    [t("cad.hitl.outputs"), `${strings(sm.outputs).map((o) => t(`cad.mesh.format.${o}`)).join(", ") || "—"} (${asString(sm.output_units, "m")})`],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Body>{t("cad.mesh.fem.hitlBody")}</Body>
      <div style={{ padding: "8px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 3 }}>
        {rows.map(([k, v]) => (
          <span key={k} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)", wordBreak: "break-all" }}>
            <span style={{ color: "var(--ink-dim)" }}>{k}: </span>
            {v}
          </span>
        ))}
      </div>
    </div>
  );
}

// ── `fem_solve`: malla, análisis, materiales, apoyos y cargas (antes de resolver) ──

function FemSolveContent({ p, t }: { p: Record<string, unknown>; t: Translate }) {
  const sm = asRecord(p.summary) ?? {};
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((o): o is string => typeof o === "string") : []);
  const materials = Array.isArray(sm.materials)
    ? sm.materials.map(asRecord).filter((r): r is Record<string, unknown> => r !== null)
    : [];
  const supports = strings(sm.supports);
  const loads = strings(sm.loads);
  const elements = asNumber(sm.elements);
  const units = asString(sm.mesh_units);
  const gravity = Array.isArray(sm.gravity) ? sm.gravity.map(asNumber) : null;
  const rpm = asNumber(sm.rotation_rpm);
  const warning = asString(sm.warning);
  const rows: [string, string][] = [
    [t("cad.solve.hitl.mesh"), `${asString(sm.mesh, "—")}${elements !== null ? ` · ${t("cad.solve.hitl.elements", { n: elements })}` : ""}${units ? ` · ${units}` : ""}`],
    [t("cad.solve.hitl.analysis"), asString(sm.analysis) === "static" ? t("cad.solve.type_static") : asString(sm.analysis, "—")],
    [t("cad.solve.hitl.solver"), asString(sm.solver, "auto")],
  ];
  if (gravity && gravity.every((g) => g !== null)) rows.push([t("cad.solve.hitl.gravity"), `[${gravity.join(", ")}] m/s²`]);
  if (rpm !== null) rows.push([t("cad.solve.hitl.rotation"), `${rpm} rpm`]);
  const list = (label: string, items: string[], empty: string) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <MonoLabel text={label} />
      <div style={{ padding: "8px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 2 }}>
        {items.length === 0 ? (
          <span style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-dim)" }}>{empty}</span>
        ) : (
          items.map((it, i) => (
            <span key={i} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {it}
            </span>
          ))
        )}
      </div>
    </div>
  );
  const materialLines = materials.map((m) => {
    // `*` (o sin cuerpos) = todos los cuerpos que no tengan otro material (contrato fem-solve/1.0).
    const bodies = strings(m.bodies).map((b) => (b === "*" ? t("cad.solve.hitl.allBodies") : b));
    return `${bodies.length ? bodies.join(", ") : t("cad.solve.hitl.allBodies")} → ${asString(m.material, "—")}`;
  });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Body>{t("cad.solve.hitl.body")}</Body>
      {warning ? <WarningNotice text={t("cad.solve.hitl.warning", { warning })} /> : null}
      <div style={{ padding: "8px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 3 }}>
        {rows.map(([k, v]) => (
          <span key={k} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)", wordBreak: "break-all" }}>
            <span style={{ color: "var(--ink-dim)" }}>{k}: </span>
            {v}
          </span>
        ))}
      </div>
      {list(t("cad.solve.hitl.materials"), materialLines, "—")}
      {list(t("cad.solve.hitl.supports"), supports, "—")}
      {asString(sm.analysis) === "static" ? list(t("cad.solve.hitl.loads"), loads, t("cad.solve.hitl.noLoads")) : null}
    </div>
  );
}

// ── `cfd_solve`: malla, versión de Fluent, modelo, fluido y contornos (antes de arrancar Fluent) ──

function CfdSolveContent({ p, t }: { p: Record<string, unknown>; t: Translate }) {
  const sm = asRecord(p.summary) ?? {};
  const cells = asNumber(sm.mesh_cells);
  const mach = asNumber(sm.mach);
  const dir = Array.isArray(sm.direction) ? sm.direction.map(asNumber).filter((v): v is number => v !== null) : [];
  const zones = Array.isArray(sm.zones)
    ? sm.zones.map(asRecord).filter((r): r is Record<string, unknown> => r !== null).map((z) => `${asString(z.name, "—")} (${asString(z.type, "—")})`)
    : [];
  const warnings = Array.isArray(sm.warnings) ? sm.warnings.filter((w): w is string => typeof w === "string") : [];
  const model = asString(sm.model, "—");
  const rows: [string, string][] = [
    [t("cad.fluent.hitl.mesh"), `${asString(sm.mesh_run_id, "—")}${cells !== null ? ` · ${t("cad.fluent.hitl.cells", { n: cells })}` : ""} · ${asString(sm.mode, "—")}`],
    [t("cad.fluent.hitl.version"), `Fluent ${asString(sm.fluent_version, "—")}${sm.student === true ? " Student" : ""}`],
    [t("cad.fluent.model"), ["k-omega-sst", "k-epsilon-realizable", "laminar"].includes(model) ? t(`cad.fluent.model_${model}`) : model],
    [t("cad.fluent.hitl.fluid"), asString(sm.fluid, "—")],
    [t("cad.fluent.velocity"), `${asNumber(sm.velocity) ?? "—"}${mach !== null ? ` · Mach ${mach}` : ""}${dir.length === 3 ? ` · [${dir.join(", ")}]` : ""}`],
    [t("cad.fluent.farfield"), asString(sm.farfield, "—")],
    [t("cad.fluent.hitl.run"), t("cad.fluent.hitl.runValue", { it: asNumber(sm.iterations) ?? "—", np: asNumber(sm.processors) ?? "—" })],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Body>{t("cad.fluent.hitl.body")}</Body>
      {warnings.map((w) => <WarningNotice key={w} text={w} />)}
      <div style={{ padding: "8px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)", display: "flex", flexDirection: "column", gap: 3 }}>
        {rows.map(([k, v]) => (
          <span key={k} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)", wordBreak: "break-all" }}>
            <span style={{ color: "var(--ink-dim)" }}>{k}: </span>
            {v}
          </span>
        ))}
      </div>
      {zones.length ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <MonoLabel text={t("cad.fluent.hitl.zones")} />
          <span style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)" }}>{zones.join(" · ")}</span>
        </div>
      ) : null}
    </div>
  );
}

export interface CadHitlContentProps {
  tool: string;
  payload: unknown;
}

/** Cuerpo de la card HITL de una tool `cad_*`, despachado por `payload.kind`. */
export function CadHitlContent({ tool, payload }: CadHitlContentProps): ReactNode {
  const t = useT();
  const p = asRecord(payload);
  const kind = p ? asString(p.kind, "") : "";
  if (!p || !kind) return <WarningNotice text={t("cad.hitl.unknownPayload", { kind: kind || "—" })} />;
  if (kind === "optree") return <TreeContent tool={tool} p={p} t={t} />;
  if (kind === "script") return <ScriptContent p={p} t={t} />;
  if (kind === "cad_run" || kind === "cad_from_run") return <CostContent kind={kind} p={p} t={t} />;
  if (kind === "optree_edit") return <OpTreeEditContent p={p} t={t} />;
  if (kind === "mesh_cfd") return <MeshContent p={p} t={t} />;
  if (kind === "mesh_fem") return <FemMeshContent p={p} t={t} />;
  if (kind === "fem_solve") return <FemSolveContent p={p} t={t} />;
  if (kind === "cfd_native_solve") return <CfdNativeHitlContent payload={p} />;
  if (kind === "cfd_solve") return <CfdSolveContent p={p} t={t} />;
  return <WarningNotice text={t("cad.hitl.unknownPayload", { kind })} />;
}

export default CadHitlContent;
