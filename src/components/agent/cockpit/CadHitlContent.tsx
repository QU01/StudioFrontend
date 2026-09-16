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
import { CommandDiff } from "./CommandDiff";

/** Tools `cad_*` con diálogo propio (09-11 `_SELF_CONFIRMING_TOOLS`). */
export const CAD_HITL_TOOLS = new Set(["cad_generator_create", "cad_script_propose", "cad_generator_run", "cad_from_run"]);

const COSTLY_TOOLS = new Set(["cad_generator_run", "cad_from_run"]);

/** Etiqueta del botón de aprobación por tool (UI-SPEC §S6 / Copywriting «CTA — diálogos HITL»). */
export function cadHitlApproveLabel(tool: string, t: Translate): string {
  if (tool === "cad_script_propose") return t("cad.hitl.saveScript");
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
  return <WarningNotice text={t("cad.hitl.unknownPayload", { kind })} />;
}

export default CadHitlContent;
