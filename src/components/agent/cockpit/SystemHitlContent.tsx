"use client";

// SystemHitlContent (16-04; D-319, D-322, D-323, D-115, D-162) — el CUERPO de las tarjetas HITL de
// las propuestas de Systems Engineering. `HitlCard` despacha por NOMBRE de tool (`SYSTEM_HITL_TOOLS`),
// nunca por palabras del hint, igual que `EditHitlContent`:
//
//   · `system_propose_edit`: intro `{base} → {next}` (o sistema nuevo), registro de cambios íntegro,
//     rastro «Preparado por: QUO → SE 01 … → SE 05 …», resumen por sección, cambios semánticos,
//     avisos del validador y del linter, el aviso fijo «publicar no es aprobar» y el `DiffView` por
//     sección (reutiliza `readEditSections`), con el nombre de cada sección en el idioma de la vista.
//     Si la propuesta toca `validations` (2.0), un aviso neutral recuerda que aceptar o rechazar una
//     validación es de una persona (S15, D-427); no hay ningún control nuevo.
//     Si el payload trae `arquitectura` (fase 21, D-446), la misma tarjeta muestra encima del diff las
//     celdas función × componente que cambian (antes → después), la cobertura de G2 tras el cambio y
//     el texto completo de cada decisión en estado `propuesta`, todo de sólo lectura: aceptar publica
//     lo persistido (D-89) y el motivo se corrige en la conversación antes de abrir la tarjeta (D-445).
//   · `system_risk_propose`: riesgo, acción (alta o repuntuación), P, I, P×I frente al umbral,
//     motivo, rastro y el aviso fijo de que aceptar, mitigar o cerrar es del dueño del riesgo.
//   · `system_propose_draft` (22-16): cambios al BORRADOR de autoría del servidor. Botón neutro
//     «Incorporar al borrador» (nunca «Publicar»), registro de cambios, rastro, avisos, el aviso del
//     servidor y los bloques calculados en servidor: conexiones con puertos nuevos (D-459), parámetros
//     de hojas sin modelo por documento con dónde verificarlos y el aviso de firma (D-460), y etapas de
//     integración con el diff frente a la propuesta anterior sin aceptar (D-461, D-462). Desde la fase 26
//     (26-13, D-550, D-551), la evidencia esperada de cada paso y los bloques `ciclo_vida` y `acuerdos`: la
//     baseline, los cambios y cada cosa que cita la propuesta, con si consta en un registro real. Sin ninguna
//     versión publicada no hay bloque y lo citado llega en `warnings`; esa tarjeta se puede aceptar.
//   · `system_change_propose` (25-17; SYS-68, D-497, D-498, D-519): la solicitud de cambio que prepara el tipo 21
//     (id, título, descripción, base y elementos) y el impacto que calculó el servidor (cuenta por etiqueta,
//     total, recorte, `impacto_incompleto`, elementos nuevos y ambiguos). Aceptar sólo registra la solicitud y su
//     evaluación; aprobar la orden, contrastar y publicar son de una persona en el panel «Cambios».
//
// `systemHitlBlockedReason` es la fuente pura del bloqueo de la aprobación: la tarjeta nace ya
// deshabilitada con material ilegible (D-115). El rastro es SÓLO presentación: la autoridad está en
// la propuesta persistida del backend (D-319), que vuelve a leer `preparado_por` al ejecutar.
//
// Seguridad: todo el texto del payload (redactado por un modelo) se pinta como nodos de texto de
// React, que escapa; ni markdown ni HTML crudo.

import { useEffect, type ReactNode } from "react";

import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import {
  readHitlChangeImpact,
  readHitlChangeRefs,
  riskModeChange,
  unreadableChangeProposal,
  unreadableDraftBlocks,
  unreadableMultipointHitl,
  type DraftReviewBlock,
  type HitlChangeImpact,
  type HitlChangeRef,
} from "@/lib/systemsModel";
import { agentMeta } from "../agentMeta";
import { DiffView, type DiffSection } from "./DiffView";
import { readEditSections } from "./EditHitlContent";

/**
 * Tools de propuesta de Systems Engineering que pinta este componente (16-02). `system_propose_draft`
 * (22-16, SYS-55) propone cambios al BORRADOR de autoría del servidor: aceptar los incorpora al
 * borrador, nunca publica ni firma.
 */
export const SYSTEM_HITL_TOOLS = new Set([
  "system_propose_edit",
  "system_risk_propose",
  "system_propose_draft",
  // 25-17 (SYS-68): solicitud de cambio del tipo 21; aceptar sólo la registra (D-497, D-498).
  "system_change_propose",
]);

/** Tool de propuesta al borrador del servidor (22-09 / 22-16). */
const DRAFT_TOOL = "system_propose_draft";

/** Tool que prepara una solicitud de cambio con el impacto del servidor (25-14). */
const CHANGE_TOOL = "system_change_propose";

const RISK_ACTIONS = new Set(["crear", "puntuar"]);

/** Secciones de la spec con nombre en `systems.sections`; las demás salen con su id. */
const NAMED_SECTIONS = new Set([
  "general",
  "product_tree",
  "needs",
  "requirements",
  "interfaces",
  "budgets",
  "verifications",
  "decisions",
  "risks",
  "qois_sistema",
  "hooks",
  // 2.0 (fase 20, S15): misión, interesados, MoE, escenarios ConOps y casos de validación.
  "stakeholders",
  "mission",
  "moes",
  "scenarios",
  "validations",
  // 2.0 (fase 21): arquitectura funcional y lógica.
  "functions",
  "logical_elements",
  "allocations_arch",
  // 2.0 (fase 22): puertos, hojas sin modelo y secuencia de integración.
  "ports",
  "external_components",
  "integration_steps",
  // 2.0 (fase 23): modos de operación y transiciones entre modos.
  "modes",
  "mode_transitions",
  // 2.0 (fase 26): ciclo de vida posterior al producto y acuerdos con proveedores.
  "lifecycle",
  "as_built",
  "delivery_items",
  "incidents",
  "maintenance_tasks",
  "disposal_tasks",
  "supplier_specs",
]);

/**
 * ¿La propuesta toca `validations`? Se mira el diff por sección, `resumen.secciones` y las claves de
 * `semantic.secciones`: basta con que cualquiera lo diga (lectura defensiva, nunca bloquea).
 */
export function touchesValidations(p: Record<string, unknown>): boolean {
  const sections = readEditSections(p.sections);
  if (sections?.some((s) => s.id === "validations")) return true;
  const resumen = asRecord(p.resumen);
  if (resumen && Array.isArray(resumen.secciones) && resumen.secciones.includes("validations")) return true;
  const semantic = asRecord(p.semantic);
  const semanticSections = semantic ? asRecord(semantic.secciones) : null;
  return semanticSections !== null && Object.prototype.hasOwnProperty.call(semanticSections, "validations");
}

function sectionName(id: string, t: Translate): string {
  return NAMED_SECTIONS.has(id) ? t(`systems.sections.${id}`) : id;
}

// ── Lectura DEFENSIVA del payload (llega como `unknown` del WS) ─────────────────────────

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Rastro «preparado por» del payload: lista NO vacía de textos no vacíos, o `null`. */
export function readPreparedBy(payload: unknown): string[] | null {
  const p = asRecord(payload);
  const raw = p ? p.preparado_por : null;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !item.trim()) return null;
    out.push(item.trim());
  }
  return out;
}

/** Id del riesgo: `riesgo_id` de primer nivel (16-02) o, en su defecto, `riesgo.id`. */
function riskIdOf(p: Record<string, unknown>): string {
  const top = asString(p.riesgo_id);
  if (top) return top;
  const row = asRecord(p.riesgo);
  return row ? asString(row.id, "—") : "—";
}

// ── Etiqueta y bloqueo de la aprobación (los usa HitlCard) ──────────────────────────────

/**
 * `Publish {ref}` para una propuesta de sistema; `Record risk {id}` para una de riesgo; «Incorporar al
 * borrador» para una propuesta al borrador (nunca «Publicar»: aceptar no publica ni firma, T-22-35).
 */
export function systemHitlApproveLabel(tool: string, payload: unknown, t: Translate): string {
  const p = asRecord(payload);
  if (tool === DRAFT_TOOL) return t("systems.hitl.draft.approve");
  if (tool === CHANGE_TOOL) return t("systems.changes.hitl.approve", { id: p ? asString(p.cr_id, "—") || "—" : "—" });
  if (tool === "system_risk_propose") return t("agent.riskEdit.approve", { id: p ? riskIdOf(p) : "—" });
  return t("agent.systemEdit.approve", { ref: p ? asString(p.next_ref, "—") || "—" : "—" });
}

/**
 * Motivo por el que la aprobación queda deshabilitada, o `null` si se puede aprobar. Lo ilegible
 * primero (sin material no hay decisión posible); `tool` manda sobre `payload.kind` y, si no
 * coinciden, el payload no es de esta tarjeta y se trata como ilegible.
 */
export function systemHitlBlockedReason(payload: unknown, t: Translate, tool: string): string | null {
  const unreadable = t("agent.diff.unreadable");
  const p = asRecord(payload);
  if (!p || p.kind !== tool) return unreadable;
  if (tool === "system_propose_edit") {
    if (typeof p.next_ref !== "string" || !p.next_ref) return unreadable;
    if (!readEditSections(p.sections)) return unreadable;
    if (p.blocking === true) return t("agent.systemEdit.blocked");
    return null;
  }
  if (tool === "system_risk_propose") {
    // Defensa en profundidad: el backend ya rechaza toda acción que no sea alta o repuntuación.
    if (typeof p.accion !== "string" || !RISK_ACTIONS.has(p.accion)) return t("agent.riskEdit.blocked");
    if (asNumber(p.p) === null || asNumber(p.i) === null) return t("agent.riskEdit.blocked");
    if (p.blocking === true) return t("agent.riskEdit.blocked");
    // FE-CR-01: `mode_ids` (o `riesgo.mode_ids_actual`) con forma ilegible bloquea; la lista vacía
    // («todos los modos») NO. Mismo predicado que `RiskBody`, así la puerta y el cuerpo no divergen.
    if (riskModeChange(p).kind === "unreadable") return t("agent.riskEdit.blocked");
    return null;
  }
  if (tool === DRAFT_TOOL) {
    // Claves garantizadas del payload de 22-09: sin ellas la tarjeta no tiene material que decidir.
    if (!asString(p.proposal_id).trim() || !asString(p.name).trim()) return unreadable;
    if (!asString(p.sha256).trim() && !asString(p.spec_sha256).trim()) return unreadable;
    if (!readEditSections(p.sections)) return unreadable;
    // Bloques de revisión calculados en servidor presentes con forma ilegible (FE-CR-02, D-464): el
    // mismo predicado que usa `DraftBody`, así la puerta y el cuerpo no pueden divergir.
    if (unreadableDraftBlocks(p).length > 0) return unreadable;
    // Defensa en profundidad: hoy el backend no abre tarjeta con bloqueo, pero si llega, bloquea.
    if (p.blocking === true) return t("agent.systemEdit.blocked");
    return null;
  }
  if (tool === CHANGE_TOOL) {
    // Claves del payload de 25-14: sin solicitud ni impacto del servidor no hay nada que decidir.
    if (!asString(p.cr_id).trim() || !asString(p.ref).trim() || !asString(p.titulo).trim()) return unreadable;
    // D-532 (FE-WR-04, D-115): `ref_ids` no vacío y legible entero, impacto con su forma mínima y cada fila
    // de `resultados` legible; si no, nace bloqueada. Mismo predicado que `ChangeProposeBody`.
    if (unreadableChangeProposal(p) !== null) return unreadable;
    if (p.blocking === true) return t("agent.systemEdit.blocked");
    return null;
  }
  return unreadable;
}

/**
 * Borrador del servidor que nombra una tarjeta de `system_propose_draft`, o `null` si la tool es otra o
 * el payload no trae `name`. `baseVersion` null = sistema sin versión publicada (borrador `_new`). Lo usa
 * la fila resuelta de `HitlCard` para «Abrir en el borrador»; es sólo navegación.
 */
export function systemHitlDraftTarget(tool: string, payload: unknown): { name: string; baseVersion: string | null } | null {
  if (tool !== DRAFT_TOOL) return null;
  const p = asRecord(payload);
  if (!p) return null;
  const name = asString(p.name).trim();
  if (!name) return null;
  const base = asString(p.base_version).trim();
  return { name, baseVersion: base ? base : null };
}

// ── Primitivas de presentación (tokens del kit; cero hex) ───────────────────────────────

const MONO = "var(--quasar-font-mono)";
const SANS = "var(--quasar-font-sans)";

const textStyle: React.CSSProperties = {
  fontFamily: SANS,
  fontSize: "14px",
  lineHeight: 1.5,
  color: "var(--ink-primary)",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

const monoStyle: React.CSSProperties = { fontFamily: MONO, fontSize: "12px", lineHeight: 1.5, wordBreak: "break-word" };

function Body({ children }: { children: ReactNode }) {
  return <div style={{ fontFamily: SANS, fontSize: "14px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{children}</div>;
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={labelStyle}>{label}</span>
      {children}
    </div>
  );
}

/** Un valor del payload como texto: cadena tal cual, número, `—` si falta. */
function valueText(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v === null || v === undefined) return "—";
  return JSON.stringify(v);
}

function Changelog({ text, t }: { text: string; t: Translate }) {
  return (
    <Block label={t("agent.edit.changelog")}>
      {text.trim() ? (
        <div data-changelog="" style={textStyle}>
          {text}
        </div>
      ) : (
        <span style={{ fontFamily: SANS, fontSize: "14px", lineHeight: 1.5, color: "var(--warning)" }}>{t("agent.edit.changelogMissing")}</span>
      )}
    </Block>
  );
}

/** «Preparado por: QUO → SE 01 … → SE 05 …» con los nombres legibles de `agentMeta`. */
function PreparedBy({ payload, t }: { payload: unknown; t: Translate }) {
  const trail = readPreparedBy(payload);
  return (
    <Block label={t("agent.seTrail.preparedBy")}>
      <span data-se-trail="" style={{ ...monoStyle, color: trail ? "var(--ink-primary)" : "var(--warning)" }}>
        {trail ? trail.map((name) => agentMeta(name, t).label).join(" → ") : t("agent.seTrail.unknown")}
      </span>
    </Block>
  );
}

// ── Rama `system_propose_edit` ──────────────────────────────────────────────────────────

interface SemanticRow {
  section: string;
  text: string;
}

/**
 * Filas legibles del diff semántico (`qse_core.diff`): altas y bajas por id y cambios de campo con
 * antes, después y unidad. `null` si no tiene la forma esperada: se omite sin bloquear, el diff
 * textual por sección manda.
 */
function readSemantic(raw: unknown): SemanticRow[] | null {
  const root = asRecord(raw);
  const sections = root ? asRecord(root.secciones) : null;
  if (!sections) return null;
  const rows: SemanticRow[] = [];
  const change = (prefix: string, c: unknown): string | null => {
    const r = asRecord(c);
    if (!r) return null;
    const unit = asString(r.unidad);
    return `${prefix}${asString(r.campo, "—")}: ${valueText(r.antes)} → ${valueText(r.despues)}${unit ? ` ${unit}` : ""}`;
  };
  for (const [section, value] of Object.entries(sections)) {
    const entry = asRecord(value);
    if (!entry) continue;
    if (section === "hooks") {
      for (const [hook, diff] of Object.entries(entry)) {
        if (typeof diff === "string" && diff) rows.push({ section, text: `~ ${hook}` });
      }
      continue;
    }
    if (Array.isArray(entry.added)) for (const id of entry.added) rows.push({ section, text: `+ ${valueText(id)}` });
    if (Array.isArray(entry.removed)) for (const id of entry.removed) rows.push({ section, text: `− ${valueText(id)}` });
    if (Array.isArray(entry.modified)) {
      for (const m of entry.modified) {
        const mr = asRecord(m);
        if (!mr || !Array.isArray(mr.cambios)) continue;
        const id = valueText(mr.id);
        for (const c of mr.cambios) {
          const text = change(`~ ${id} · `, c);
          if (text) rows.push({ section, text });
        }
      }
    }
    if (Array.isArray(entry.cambios)) {
      for (const c of entry.cambios) {
        const text = change("~ ", c);
        if (text) rows.push({ section, text });
      }
    }
  }
  return rows;
}

function SemanticChanges({ raw, t }: { raw: unknown; t: Translate }) {
  const rows = readSemantic(raw);
  if (!rows || rows.length === 0) return null;
  return (
    <Block label={t("agent.systemEdit.semantic", { n: rows.length })}>
      <ul data-semantic-changes="" style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
        {rows.map((r, i) => (
          <li key={i} style={{ ...monoStyle, color: "var(--ink-primary)" }}>
            <span style={{ color: "var(--ink-dim)" }}>{sectionName(r.section, t)}</span> {r.text}
          </li>
        ))}
      </ul>
    </Block>
  );
}

/** Avisos del validador y del linter: `{campo, regla, mensaje}` o texto suelto. */
function Warnings({ raw, t, label }: { raw: unknown; t: Translate; label?: string }) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const items = raw
    .map((w) => {
      if (typeof w === "string") return w.trim() ? { where: "", message: w } : null;
      const r = asRecord(w);
      if (!r) return null;
      const where = [asString(r.campo), asString(r.regla)].filter(Boolean).join(" · ");
      return { where, message: asString(r.mensaje) || valueText(r.message ?? r) };
    })
    .filter((w): w is { where: string; message: string } => w !== null);
  if (items.length === 0) return null;
  return (
    <Block label={label ?? t("agent.systemEdit.warnings")}>
      <ul data-system-warnings="" style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
        {items.map((w, i) => (
          <li key={i} style={{ ...textStyle, color: "var(--warning)" }}>
            {w.where ? <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{w.where} — </span> : null}
            {w.message}
          </li>
        ))}
      </ul>
    </Block>
  );
}

// ── Bloque de arquitectura (fase 21, D-446) ─────────────────────────────────────────────

interface ArchCellRow {
  functionId: string;
  functionName: string;
  componentId: string;
  componentName: string;
  antes: string[];
  despues: string[];
}

interface ArchNamed {
  id: string;
  nombre: string;
}

interface ArchCoverage {
  ok: boolean;
  fc: number;
  ft: number;
  cc: number;
  ct: number;
  funcs: ArchNamed[];
  comps: ArchNamed[];
}

interface ArchDecision {
  id: string;
  titulo: string;
  estado: string;
  texto: string;
  rationale: string;
  refIds: string[];
}

interface ArchProposal {
  cells: ArchCellRow[];
  coverage: ArchCoverage | null;
  base: ArchCoverage | null;
  decisions: ArchDecision[];
}

function archStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function recordList(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.map(asRecord).filter((r): r is Record<string, unknown> => r !== null) : [];
}

function namedList(v: unknown): ArchNamed[] {
  return recordList(v)
    .map((r) => ({ id: asString(r.id), nombre: asString(r.nombre) }))
    .filter((r) => r.id !== "");
}

function readArchCoverage(v: unknown): ArchCoverage | null {
  const r = asRecord(v);
  if (!r) return null;
  return {
    ok: r.ok === true,
    fc: asNumber(r.n_funciones_cubiertas) ?? 0,
    ft: asNumber(r.n_funciones_hoja) ?? 0,
    cc: asNumber(r.n_componentes_cubiertos) ?? 0,
    ct: asNumber(r.n_componentes_hoja) ?? 0,
    funcs: namedList(r.funciones_sin_asignar),
    comps: namedList(r.componentes_sin_funcion),
  };
}

/**
 * `payload.arquitectura` (`architecture.hitl_summary`) leído a la defensiva, o `null` si no viene.
 * Nunca bloquea la tarjeta: es presentación de lo que la propuesta persistida ya contiene.
 */
export function readArchitectureProposal(raw: unknown): ArchProposal | null {
  const r = asRecord(raw);
  if (!r) return null;
  return {
    cells: recordList(r.celdas_cambiadas).map((c) => ({
      functionId: asString(c.function_id),
      functionName: asString(c.function_nombre),
      componentId: asString(c.component_id),
      componentName: asString(c.component_nombre),
      antes: archStrings(c.antes),
      despues: archStrings(c.despues),
    })),
    coverage: readArchCoverage(r.cobertura_g2),
    base: readArchCoverage(r.cobertura_g2_base),
    decisions: recordList(r.decisiones_propuestas).map((d) => ({
      id: asString(d.id),
      titulo: asString(d.titulo),
      estado: asString(d.estado),
      texto: asString(d.texto),
      rationale: asString(d.rationale),
      refIds: archStrings(d.ref_ids),
    })),
  };
}

function namedText(list: ArchNamed[]): string {
  return list.map((x) => (x.nombre ? `${x.nombre} (${x.id})` : x.id)).join(", ");
}

function ArchitectureProposalBlock({ raw, t }: { raw: unknown; t: Translate }) {
  const arch = readArchitectureProposal(raw);
  if (!arch) return null;
  const empty = t("agent.systemEdit.archCellEmpty");
  const named = (nombre: string, id: string) => (nombre && id ? `${nombre} (${id})` : nombre || id || "—");
  const cov = arch.coverage;
  return (
    <div
      data-system-architecture=""
      style={{ display: "flex", flexDirection: "column", gap: 12, padding: 12, borderRadius: 10, border: "1px solid var(--border)" }}
    >
      <span style={{ ...labelStyle, color: "var(--ink-primary)" }}>{t("agent.systemEdit.archTitle")}</span>
      {arch.decisions.length > 0 ? <Notice tone="info">{t("agent.systemEdit.archJointNote")}</Notice> : null}

      <Block label={t("agent.systemEdit.archCells", { n: arch.cells.length })}>
        {arch.cells.length === 0 ? (
          <Body>{t("agent.systemEdit.archNoCells")}</Body>
        ) : (
          <ul data-arch-cells="" style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
            {arch.cells.map((c, i) => (
              <li key={i} style={{ ...monoStyle, color: "var(--ink-primary)" }}>
                {named(c.functionName, c.functionId)} × {named(c.componentName, c.componentId)}:{" "}
                <span style={{ color: "var(--ink-dim)" }}>{c.antes.join(", ") || empty}</span>
                {" → "}
                <span>{c.despues.join(", ") || empty}</span>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block label={t("agent.systemEdit.archG2After")}>
        {cov ? (
          <div data-arch-g2="" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {cov.ok ? <Badge tone="ok">{t("agent.systemEdit.archG2Ok")}</Badge> : null}
              <span style={textStyle}>
                {t("agent.systemEdit.archG2Counts", { fc: cov.fc, ft: cov.ft, cc: cov.cc, ct: cov.ct })}
              </span>
            </div>
            {cov.funcs.length > 0 ? (
              <span style={{ ...textStyle, color: "var(--warning)" }}>
                {t("agent.systemEdit.archG2UncoveredFuncs", { list: namedText(cov.funcs) })}
              </span>
            ) : null}
            {cov.comps.length > 0 ? (
              <span style={{ ...textStyle, color: "var(--warning)" }}>
                {t("agent.systemEdit.archG2UncoveredComps", { list: namedText(cov.comps) })}
              </span>
            ) : null}
            <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>
              {arch.base
                ? t("agent.systemEdit.archG2Base", { fc: arch.base.fc, ft: arch.base.ft, cc: arch.base.cc, ct: arch.base.ct })
                : t("agent.systemEdit.archG2BaseNone")}
            </span>
          </div>
        ) : (
          <Body>{t("agent.systemEdit.archG2Unavailable")}</Body>
        )}
      </Block>

      {arch.decisions.length > 0 ? (
        <Block label={t("agent.systemEdit.archDecisions", { n: arch.decisions.length })}>
          <div data-arch-decisions="" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {arch.decisions.map((d, i) => (
              <div key={`${d.id}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {d.id ? <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{d.id}</span> : null}
                  <span style={{ ...textStyle, fontWeight: 600 }}>{d.titulo || "—"}</span>
                  <Badge tone={d.estado === "propuesta" ? "warn" : "dim"}>
                    {d.estado === "propuesta" ? t("agent.systemEdit.archDecisionStatePropuesta") : d.estado || "—"}
                  </Badge>
                </div>
                {d.texto ? <div style={textStyle}>{d.texto}</div> : null}
                {d.rationale ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={labelStyle}>{t("agent.systemEdit.archDecisionRationale")}</span>
                    <div style={textStyle}>{d.rationale}</div>
                  </div>
                ) : null}
                {d.refIds.length > 0 ? (
                  <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>
                    {t("agent.systemEdit.archDecisionRefs", { list: d.refIds.join(", ") })}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </Block>
      ) : null}
    </div>
  );
}

function sectionCounts(sections: DiffSection[]): { added: number; removed: number; changed: number } {
  return {
    added: sections.filter((s) => s.status === "added").length,
    removed: sections.filter((s) => s.status === "removed").length,
    changed: sections.filter((s) => s.status === "changed").length,
  };
}

function SystemEditBody({ p, payload, t, onUnreadable }: { p: Record<string, unknown>; payload: unknown; t: Translate; onUnreadable?: () => void }) {
  const baseRef = asString(p.base_ref);
  const nextRef = asString(p.next_ref, "—") || "—";
  const sections = readEditSections(p.sections);
  // Diff ilegible: se avisa a la tarjeta en un efecto (nunca en render); el bloqueo puro ya lo
  // garantiza `systemHitlBlockedReason`, esto es la misma dirección segura del fallo (D-115).
  const unreadable = sections === null;
  useEffect(() => {
    if (unreadable && onUnreadable) onUnreadable();
  }, [unreadable, onUnreadable]);
  return (
    <div data-edit-kind="system_propose_edit" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Body>{baseRef ? t("agent.systemEdit.intro", { base: baseRef, next: nextRef }) : t("agent.systemEdit.introNew", { next: nextRef })}</Body>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {baseRef ? (
            <>
              <Badge tone="dim">{baseRef}</Badge>
              <span aria-hidden="true" style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-dim)" }}>
                →
              </span>
            </>
          ) : null}
          <Badge tone="dim">{nextRef}</Badge>
        </div>
      </div>
      <Changelog text={asString(p.changelog)} t={t} />
      <PreparedBy payload={payload} t={t} />
      {sections ? <Body>{t("agent.systemEdit.summary", sectionCounts(sections))}</Body> : null}
      <SemanticChanges raw={p.semantic} t={t} />
      <Warnings raw={p.warnings} t={t} />
      <Notice tone="warn">{t("agent.systemEdit.notApproval")}</Notice>
      {touchesValidations(p) ? (
        // D-427: los agentes sólo proponen casos planificados; aceptar o rechazar es de una persona.
        <Notice tone="info">{t("agent.systemEdit.validationsNotice")}</Notice>
      ) : null}
      {p.blocking === true ? <Notice tone="err">{t("agent.systemEdit.blocked")}</Notice> : null}
      <ArchitectureProposalBlock raw={p.arquitectura} t={t} />
      {sections ? (
        <DiffView
          sections={sections.map((s) =>
            // El id técnico sigue a la vista: es el de las cabeceras del diff.
            NAMED_SECTIONS.has(s.id) ? { ...s, id: `${sectionName(s.id, t)} · ${s.id}` } : s,
          )}
          mode="versions"
          baseLabel={baseRef || undefined}
          nextLabel={nextRef}
          showFullContent
          onUnreadable={onUnreadable}
        />
      ) : (
        <Notice tone="err">{t("agent.diff.unreadable")}</Notice>
      )}
    </div>
  );
}

// ── Rama `system_risk_propose` ──────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
      <span style={{ ...labelStyle, minWidth: 96 }}>{label}</span>
      <span style={textStyle}>{children}</span>
    </div>
  );
}

/** «4» o, en una repuntuación con valor actual, «3 → 4». */
function scoreChange(current: number | null, next: number | null): string {
  const n = next === null ? "—" : String(next);
  return current === null ? n : `${current} → ${n}`;
}

function RiskBody({ p, payload, t }: { p: Record<string, unknown>; payload: unknown; t: Translate }) {
  const id = riskIdOf(p);
  const ref = asString(p.ref, "—") || "—";
  const row = asRecord(p.riesgo);
  const accion = asString(p.accion);
  const prob = asNumber(p.p);
  const impact = asNumber(p.i);
  const score = asNumber(p.puntuacion) ?? (prob !== null && impact !== null ? prob * impact : null);
  const threshold = asNumber(p.umbral);
  const high = score !== null && threshold !== null && score >= threshold;
  const description = row ? asString(row.descripcion) : "";
  const anchors = row ? [asString(row.node_id), asString(row.req_id)].filter(Boolean).join(" · ") : "";
  // Modos ligados (fase 23, SYS-59; FE-CR-01): el mismo predicado que la puerta de aprobación. La lista vacía
  // se pinta como «Todos los modos» (y, si retira una restricción, con aviso); una forma ilegible avisa y bloquea.
  const modos = riskModeChange(p);
  const modeChips = (ids: string[], tag: string) =>
    ids.length === 0 ? (
      <Badge tone="dim">{t("systems.hitl.riskAllModes")}</Badge>
    ) : (
      ids.map((m, i) => (
        <Badge key={`${tag}-${i}-${m}`} tone="dim">
          {m}
        </Badge>
      ))
    );
  const sameModes = (a: string[], b: string[]) => a.length === b.length && a.every((m, i) => m === b[i]);
  return (
    <div data-edit-kind="system_risk_propose" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Body>{t("agent.riskEdit.intro", { id, ref })}</Body>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Badge tone={RISK_ACTIONS.has(accion) ? "dim" : "err"}>
          {accion === "crear" ? t("agent.riskEdit.actionCreate") : accion === "puntuar" ? t("agent.riskEdit.actionRescore") : accion || "—"}
        </Badge>
      </div>
      {description ? <Field label={t("agent.riskEdit.description")}>{description}</Field> : null}
      {anchors ? (
        <Field label={t("agent.riskEdit.anchors")}>
          <span style={monoStyle}>{anchors}</span>
        </Field>
      ) : null}
      {modos.kind === "unreadable" ? <Notice tone="err">{t("systems.hitl.riskModesUnreadable")}</Notice> : null}
      {modos.kind === "set" ? (
        <Field label={t("systems.hitl.riskModes")}>
          <span
            data-risk-modes=""
            data-risk-modes-widened={modos.widened ? "true" : "false"}
            style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}
          >
            {modos.before !== null && !sameModes(modos.before, modos.after) ? (
              <>
                {modeChips(modos.before, "antes")}
                <span style={monoStyle}>→</span>
              </>
            ) : null}
            {modeChips(modos.after, "despues")}
          </span>
        </Field>
      ) : null}
      {modos.kind === "set" && modos.widened ? <Notice tone="warn">{t("systems.hitl.riskModesWidened")}</Notice> : null}
      <Field label="P">
        <span style={monoStyle}>{scoreChange(row ? asNumber(row.p_actual) : null, prob)}</span>
      </Field>
      <Field label="I">
        <span style={monoStyle}>{scoreChange(row ? asNumber(row.i_actual) : null, impact)}</span>
      </Field>
      <div data-risk-score="" data-high={high ? "true" : "false"} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Badge tone={high ? "err" : "ok"}>
          {t("agent.riskEdit.score", { score: score === null ? "—" : score, threshold: threshold === null ? "—" : threshold })}
        </Badge>
        {high ? <span style={{ fontFamily: SANS, fontSize: "12px", color: "var(--error)" }}>{t("agent.riskEdit.high")}</span> : null}
      </div>
      <Field label={t("agent.riskEdit.reason")}>{asString(p.motivo, "—") || "—"}</Field>
      <PreparedBy payload={payload} t={t} />
      <Notice tone="warn">{t("agent.riskEdit.ownerOnly")}</Notice>
    </div>
  );
}

// ── Rama `system_change_propose` (25-17; SYS-68, D-497, D-498, D-519) ──────────────────

// Los lectores (`readHitlChangeRefs`, `readHitlChangeImpact`) y el predicado de legibilidad
// (`unreadableChangeProposal`, D-532) viven en `systemsModel.ts` (25-26): la puerta y el cuerpo usan los mismos.

function changeRefText(r: HitlChangeRef | HitlChangeImpact["resultados"][number], t: Translate): string {
  return r.seccion === "general" ? t("systems.changes.picker.general") : `${sectionName(r.seccion, t)} · ${r.id}`;
}

function ChangeRefList({ refs, t }: { refs: HitlChangeRef[]; t: Translate }) {
  return (
    <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 2 }}>
      {refs.map((r, i) => (
        <li key={`${r.seccion}\u0000${r.id}\u0000${i}`} style={{ ...monoStyle, color: "var(--ink-primary)" }}>
          {changeRefText(r, t)}
        </li>
      ))}
    </ul>
  );
}

function ChangeProposeBody({ p, payload, t }: { p: Record<string, unknown>; payload: unknown; t: Translate }) {
  const crId = asString(p.cr_id, "—") || "—";
  const ref = asString(p.ref, "—") || "—";
  const descripcion = asString(p.descripcion).trim();
  const informe = asString(p.informe).trim();
  const refs = readHitlChangeRefs(p.ref_ids);
  const impacto = readHitlChangeImpact(p.impacto);
  // D-532: la misma ruta ilegible que bloquea la puerta se enseña en el cuerpo (el impacto sin forma mínima
  // ya tiene su propio aviso más abajo).
  const unreadablePath = unreadableChangeProposal(p);
  const counts = { directo: 0, indirecto: 0, potencial: 0 };
  for (const r of impacto?.resultados ?? []) {
    if (r.etiqueta === "directo" || r.etiqueta === "indirecto" || r.etiqueta === "potencial") counts[r.etiqueta] += 1;
  }
  return (
    <div data-edit-kind="system_change_propose" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Body>{t("systems.changes.hitl.intro", { id: crId, ref })}</Body>
      {unreadablePath !== null && unreadablePath !== "impacto" ? (
        <div data-change-unreadable={unreadablePath}>
          <Notice tone="err">
            {t("agent.diff.unreadable")} <span style={monoStyle}>{unreadablePath}</span>
          </Notice>
        </div>
      ) : null}
      <Field label={t("systems.changes.hitl.titleField")}>{asString(p.titulo, "—") || "—"}</Field>
      {descripcion ? <Field label={t("systems.changes.hitl.description")}>{descripcion}</Field> : null}
      <Field label={t("systems.changes.hitl.base")}>
        <span style={monoStyle}>{ref}</span>
      </Field>
      <Block label={t("systems.changes.hitl.elements")}>
        {refs.length > 0 ? <ChangeRefList refs={refs} t={t} /> : <span style={{ ...monoStyle, color: "var(--warning)" }}>—</span>}
      </Block>
      {informe ? (
        <Block label={t("systems.changes.hitl.report")}>
          <div style={textStyle}>{informe}</div>
        </Block>
      ) : null}
      {impacto ? (
        <Block label={t("systems.changes.hitl.impactTitle")}>
          <span data-change-impact-total="" style={textStyle}>
            {t("systems.changes.hitl.counts", { ...counts, total: impacto.total })}
          </span>
          {impacto.truncado ? (
            <Notice tone="warn">{t("systems.changes.hitl.truncated", { shown: impacto.resultados.length, total: impacto.total })}</Notice>
          ) : null}
          {impacto.impacto_incompleto ? <Notice tone="warn">{t("systems.changes.hitl.incomplete")}</Notice> : null}
          {impacto.resultados.length > 0 ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {impacto.resultados.slice(0, 50).map((r, i) => (
                <Badge key={`${r.seccion}\u0000${r.id}\u0000${i}`} tone={r.etiqueta === "potencial" ? "warn" : "dim"}>
                  {`${changeRefText(r, t)} · ${r.etiqueta in counts ? t(`systems.impact.label.${r.etiqueta}`) : r.etiqueta || "—"}`}
                </Badge>
              ))}
            </div>
          ) : null}
          {impacto.elementos_nuevos.length > 0 ? (
            <Block label={t("systems.changes.hitl.newElements")}>
              <ChangeRefList refs={impacto.elementos_nuevos} t={t} />
            </Block>
          ) : null}
          {impacto.ambiguos.length > 0 ? (
            <Block label={t("systems.changes.hitl.ambiguous")}>
              <ChangeRefList refs={impacto.ambiguos} t={t} />
            </Block>
          ) : null}
        </Block>
      ) : (
        <Notice tone="err">{t("agent.diff.unreadable")}</Notice>
      )}
      <PreparedBy payload={payload} t={t} />
      <Notice tone="warn">{t("systems.changes.hitl.note")}</Notice>
    </div>
  );
}

// ── Rama `system_propose_draft` (22-16; D-459..D-462) ──────────────────────────────────
//
// Bloques de sólo lectura calculados por el servidor, todos como texto React escapado (T-22-34, T-26-53):
// `conexiones` (tipo 09), `hoja_externa` (tipos 10–15) e `integracion` (tipo 17), de 22-09, y `ciclo_vida` y
// `acuerdos` (tipos 16, 17, 23 y 24), de 26-08. Cada nivel
// se lee a la defensiva y nunca lanza; además, un bloque PRESENTE con forma ilegible no llega aquí:
// `unreadableDraftBlocks` (22-19, FE-CR-02, D-464) bloquea la aprobación y `DraftBody` pinta en su
// lugar el aviso de material ilegible con la clave del bloque.

const FLOWS = new Set(["material", "energia", "informacion", "mecanico", "termico", "electrico", "otro"]);
const PORT_DIRECTIONS = new Set(["entrada", "salida", "bidireccional"]);
const EXTERNAL_CLASSES = new Set(["cots", "black_box", "external_actor"]);

const listStyle: React.CSSProperties = { margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 };
const panelStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 12, padding: 12, borderRadius: 10, border: "1px solid var(--border)" };
const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };

function flowLabel(v: unknown, t: Translate): string {
  if (typeof v === "string" && FLOWS.has(v)) return t(`systems.interfaces.flows.${v}`);
  if (typeof v === "string" && v) return v;
  return t("systems.hitl.draft.conexiones.noFlow");
}

function directionLabel(v: unknown, t: Translate): string {
  if (typeof v === "string" && PORT_DIRECTIONS.has(v)) return t(`systems.form.ports.directions.${v}`);
  return valueText(v);
}

/** Localizadores presentes de `donde_verificar` (objeto de 22-09), en orden fijo; `""` si no hay. */
function locatorText(raw: unknown, t: Translate): string {
  const loc = asRecord(raw);
  if (!loc) return "";
  const parts: string[] = [];
  const present = (k: string) => loc[k] !== undefined && loc[k] !== null && loc[k] !== "";
  for (const k of ["pagina", "tabla", "figura"]) {
    if (present(k)) parts.push(t(`systems.external.locator.${k}`, { n: valueText(loc[k]) }));
  }
  if (present("cita")) parts.push(`${t("systems.external.locator.cita")}: ${valueText(loc.cita)}`);
  if (present("attachment_id")) parts.push(`${t("systems.external.locator.attachment")}: ${valueText(loc.attachment_id)}`);
  if (present("research_file")) parts.push(`${t("systems.external.locator.research_file")}: ${valueText(loc.research_file)}`);
  return parts.join(" · ");
}

function NewPortBadge({ t }: { t: Translate }) {
  return <Badge tone="warn">{t("systems.hitl.draft.newPort")}</Badge>;
}

/** Un extremo de una interfaz: `nodo · puerto` y la marca «Puerto nuevo» si se crea con la propuesta. */
function Endpoint({ node, port, isNew, t }: { node: unknown; port: unknown; isNew: boolean; t: Translate }) {
  const portText = asString(port);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>
        {valueText(node)}
        {portText ? ` · ${portText}` : ""}
      </span>
      {isNew ? <NewPortBadge t={t} /> : null}
    </span>
  );
}

function variableText(v: Record<string, unknown>): string {
  const unit = asString(v.unit);
  const tol = asNumber(v.tol);
  return `${valueText(v.nombre)}: ${valueText(v.from_output)} → ${valueText(v.to_input)}${unit ? ` [${unit}]` : ""}${tol !== null ? ` ±${tol}` : ""}`;
}

/** `conexiones` (D-459): puertos que se crean y cada interfaz con sus dos puertos, sentido, flujo y variables. */
function DraftConnectionsBlock({ raw, t }: { raw: unknown; t: Translate }) {
  const c = asRecord(raw);
  if (!c) return null;
  const ports = recordList(c.puertos_nuevos);
  const ifaces = recordList(c.interfaces);
  if (ports.length === 0 && ifaces.length === 0) return null;
  const k = "systems.hitl.draft.conexiones";
  return (
    <div data-system-draft-connections="" style={panelStyle}>
      <span style={{ ...labelStyle, color: "var(--ink-primary)" }}>{t(`${k}.title`)}</span>
      {ports.length > 0 ? (
        <Block label={t(`${k}.newPorts`)}>
          <ul style={listStyle}>
            {ports.map((port, i) => (
              <li key={`${asString(port.id)}-${i}`} style={rowStyle}>
                <NewPortBadge t={t} />
                <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>
                  {valueText(port.id)} · {valueText(port.node_id)}
                </span>
                {asString(port.nombre) ? <span style={textStyle}>{asString(port.nombre)}</span> : null}
                <Badge tone="dim">{directionLabel(port.direccion, t)}</Badge>
                <Badge tone={port.flujo ? "dim" : "warn"}>{flowLabel(port.flujo, t)}</Badge>
                {asString(port.unidad) ? <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>[{asString(port.unidad)}]</span> : null}
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
      {ifaces.length > 0 ? (
        <ul style={listStyle}>
          {ifaces.map((iface, i) => {
            const vars = recordList(iface.variables);
            return (
              <li key={`${asString(iface.id)}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={rowStyle}>
                  <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{valueText(iface.id)}</span>
                  {asString(iface.nombre) ? <span style={{ ...textStyle, fontWeight: 600 }}>{asString(iface.nombre)}</span> : null}
                </div>
                <Field label={t(`${k}.from`)}>
                  <Endpoint node={iface.from_node} port={iface.from_port} isNew={iface.from_port_nuevo === true} t={t} />
                </Field>
                <Field label={t(`${k}.to`)}>
                  <Endpoint node={iface.to_node} port={iface.to_port} isNew={iface.to_port_nuevo === true} t={t} />
                </Field>
                <Field label={t(`${k}.direction`)}>
                  <span style={monoStyle}>{valueText(iface.sentido)}</span>
                </Field>
                <Field label={t(`${k}.flow`)}>{flowLabel(iface.flujo, t)}</Field>
                {vars.length > 0 ? (
                  <Field label={t(`${k}.variables`)}>
                    <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      {vars.map((v, j) => (
                        <span key={j} style={monoStyle}>
                          {variableText(v)}
                        </span>
                      ))}
                    </span>
                  </Field>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * `hoja_externa` (D-460) con la forma exacta de `_hitl_hoja_externa_summary` (22-09): `componentes` →
 * `grupos` por documento → `parametros`, cada uno con su `donde_verificar`, y el `aviso_firma` del
 * servidor tal cual (la tarjeta no lo sustituye por una frase propia).
 */
function DraftExternalLeafBlock({ raw, t }: { raw: unknown; t: Translate }) {
  const h = asRecord(raw);
  if (!h || !Array.isArray(h.componentes)) return null;
  const componentes = recordList(h.componentes);
  const avisoFirma = asString(h.aviso_firma);
  if (componentes.length === 0 && !avisoFirma) return null;
  const k = "systems.hitl.draft.hoja_externa";
  return (
    <div data-system-draft-external="" style={panelStyle}>
      <span style={{ ...labelStyle, color: "var(--ink-primary)" }}>{t(`${k}.title`)}</span>
      {componentes.map((comp, i) => {
        const kind = asString(comp.kind);
        const grupos = recordList(comp.grupos);
        return (
          <div key={`${asString(comp.id)}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={rowStyle}>
              <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{valueText(comp.id)}</span>
              <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{valueText(comp.node_id)}</span>
              <Badge tone="dim">{EXTERNAL_CLASSES.has(kind) ? t(`systems.external.classes.${kind}`) : kind || "—"}</Badge>
            </div>
            {asString(comp.referencia) ? <Field label={t("systems.external.reference")}>{asString(comp.referencia)}</Field> : null}
            {asString(comp.proveedor) ? <Field label={t("systems.external.supplier")}>{asString(comp.proveedor)}</Field> : null}
            {grupos.map((g, j) => {
              const docLabel = asString(g.etiqueta_documento) || asString(g.doc_ref) || "—";
              const docRef = asString(g.doc_ref);
              const where = locatorText(g.donde_verificar, t);
              const cad = asRecord(g.artefacto_cad);
              const params = recordList(g.parametros);
              return (
                <div
                  key={j}
                  style={{ display: "flex", flexDirection: "column", gap: 6, paddingLeft: 12, borderLeft: "2px solid var(--border)" }}
                >
                  <Field label={t(`${k}.document`)}>{docLabel}</Field>
                  {docRef && docRef !== docLabel ? <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>{docRef}</span> : null}
                  {where ? <Field label={t(`${k}.verifyWhere`)}>{where}</Field> : null}
                  {cad ? (
                    <Field label={t(`${k}.cadArtifact`)}>
                      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        {asString(cad.nombre) ? <span>{asString(cad.nombre)}</span> : null}
                        <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>
                          {[asString(cad.source_invocation_id), asString(cad.artifact_sha256)].filter(Boolean).join(" · ") || "—"}
                        </span>
                      </span>
                    </Field>
                  ) : null}
                  {params.length > 0 ? (
                    <ul style={{ ...listStyle, gap: 4 }}>
                      {params.map((prm, m) => {
                        const unit = asString(prm.unidad);
                        const pWhere = locatorText(prm.donde_verificar, t);
                        return (
                          <li key={m} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                            <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>
                              {valueText(prm.nombre)} = {valueText(prm.valor)}
                              {unit ? ` ${unit}` : ""}
                            </span>
                            {pWhere ? (
                              <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>
                                {t(`${k}.verifyWhere`)}: {pWhere}
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      })}
      {avisoFirma ? (
        <div data-aviso-firma="">
          <Notice tone="info">{avisoFirma}</Notice>
        </div>
      ) : null}
    </div>
  );
}

function stageText(v: unknown): string {
  const n = asNumber(v);
  return n === null ? "—" : String(n);
}

/**
 * `integracion` (D-461, D-462, D-550): etapas paralelas con los predecesores y la evidencia esperada de cada
 * paso y, si es una revisión frente a una propuesta anterior sin aceptar, los pasos y predecesores añadidos o
 * quitados, los cambios de etapa y los de la evidencia esperada, resaltados antes de aceptar.
 */
function DraftIntegrationBlock({ raw, t }: { raw: unknown; t: Translate }) {
  const r = asRecord(raw);
  if (!r) return null;
  const etapas = Array.isArray(r.etapas) ? r.etapas.filter(Array.isArray).map(recordList) : [];
  const added = recordList(r.pasos_anadidos);
  const removed = recordList(r.pasos_eliminados);
  const predAdded = recordList(r.predecesores_anadidos);
  const predRemoved = recordList(r.predecesores_eliminados);
  const cambios = recordList(r.cambios_etapa);
  const evidence = recordList(r.evidencia_cambiada);
  const against = asString(r.diff_contra_propuesta_id);
  const k = "systems.hitl.draft.integracion";
  const addedIds = new Set(added.map((s) => asString(s.step_id)));
  const changedIds = new Set(cambios.map((s) => asString(s.step_id)));
  const hasDiff = added.length + removed.length + predAdded.length + predRemoved.length + cambios.length + evidence.length > 0;
  return (
    <div data-system-draft-integration="" style={panelStyle}>
      <span style={{ ...labelStyle, color: "var(--ink-primary)" }}>{t(`${k}.title`)}</span>
      {against ? <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>{t(`${k}.againstProposal`, { id: against })}</span> : null}
      {etapas.length > 0 ? <Body>{t(`${k}.parallel`)}</Body> : null}
      {etapas.map((stage, i) => (
        <Block key={i} label={t(`${k}.stage`, { n: i + 1 })}>
          <ul style={{ ...listStyle, gap: 6 }}>
            {stage.map((step, j) => {
              const sid = asString(step.id);
              const preds = archStrings(step.predecesor_ids);
              const nodes = archStrings(step.node_ids);
              const ifaces = archStrings(step.interface_ids);
              const stepPredAdded = predAdded.filter((x) => asString(x.step_id) === sid);
              const stepPredRemoved = predRemoved.filter((x) => asString(x.step_id) === sid);
              return (
                <li key={`${sid}-${j}`} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <div style={rowStyle}>
                    <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{sid || "—"}</span>
                    {asString(step.nombre) ? <span style={textStyle}>{asString(step.nombre)}</span> : null}
                    {addedIds.has(sid) ? <Badge tone="ok">{t(`${k}.added`)}</Badge> : null}
                    {changedIds.has(sid) ? <Badge tone="warn">{t(`${k}.stageChanged`, stageChangeVars(cambios, sid))}</Badge> : null}
                  </div>
                  <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>
                    {t("systems.form.integration.predecessors")}: {preds.length ? preds.join(", ") : "—"}
                  </span>
                  {nodes.length ? (
                    <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>
                      {t("systems.form.integration.nodes")}: {nodes.join(", ")}
                    </span>
                  ) : null}
                  {ifaces.length ? (
                    <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>
                      {t("systems.form.integration.interfaces")}: {ifaces.join(", ")}
                    </span>
                  ) : null}
                  {asString(step.evidencia_esperada) ? (
                    <span data-step-evidence="" style={textStyle}>
                      <span style={{ color: "var(--ink-muted)" }}>{t("systems.form.integration.expectedEvidence")}:</span>{" "}
                      {asString(step.evidencia_esperada)}
                    </span>
                  ) : null}
                  {stepPredAdded.map((x, m) => (
                    <span key={`a${m}`} style={{ ...monoStyle, color: "var(--success)" }}>
                      + {t(`${k}.predecessorAdded`, { id: asString(x.predecesor_id, "—") })}
                    </span>
                  ))}
                  {stepPredRemoved.map((x, m) => (
                    <span key={`r${m}`} style={{ ...monoStyle, color: "var(--error)" }}>
                      − {t(`${k}.predecessorRemoved`, { id: asString(x.predecesor_id, "—") })}
                    </span>
                  ))}
                </li>
              );
            })}
          </ul>
        </Block>
      ))}
      {hasDiff ? (
        <div data-integration-diff="" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {added.map((s, i) => (
            <div key={`pa${i}`} style={rowStyle}>
              <Badge tone="ok">{t(`${k}.added`)}</Badge>
              <span style={monoStyle}>
                {valueText(s.step_id)} · {asString(s.nombre) || "—"} · {t(`${k}.stage`, { n: stageText(s.etapa_despues) })}
              </span>
            </div>
          ))}
          {removed.map((s, i) => (
            <div key={`pe${i}`} style={rowStyle}>
              <Badge tone="err">{t(`${k}.removed`)}</Badge>
              <span style={monoStyle}>
                {valueText(s.step_id)} · {asString(s.nombre) || "—"} · {t(`${k}.stage`, { n: stageText(s.etapa_antes) })}
              </span>
            </div>
          ))}
          {predAdded.map((x, i) => (
            <span key={`pda${i}`} style={{ ...monoStyle, color: "var(--success)" }}>
              {valueText(x.step_id)}: {t(`${k}.predecessorAdded`, { id: asString(x.predecesor_id, "—") })}
            </span>
          ))}
          {predRemoved.map((x, i) => (
            <span key={`pdr${i}`} style={{ ...monoStyle, color: "var(--error)" }}>
              {valueText(x.step_id)}: {t(`${k}.predecessorRemoved`, { id: asString(x.predecesor_id, "—") })}
            </span>
          ))}
          {cambios.map((s, i) => (
            <span key={`ce${i}`} style={{ ...monoStyle, color: "var(--warning)" }}>
              {valueText(s.step_id)} · {asString(s.nombre) || "—"}:{" "}
              {t(`${k}.stageChanged`, { before: stageText(s.etapa_antes), after: stageText(s.etapa_despues) })}
            </span>
          ))}
          {evidence.map((s, i) => (
            <span key={`ev${i}`} data-evidence-change="" style={{ ...monoStyle, color: "var(--warning)" }}>
              {valueText(s.step_id)} · {asString(s.nombre) || "—"}:{" "}
              {t(`${k}.evidenceChanged`, {
                before: asString(s.antes) || t(`${k}.noEvidence`),
                after: asString(s.despues) || t(`${k}.noEvidence`),
              })}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function stageChangeVars(cambios: Record<string, unknown>[], sid: string): { before: string; after: string } {
  const row = cambios.find((s) => asString(s.step_id) === sid);
  return { before: stageText(row?.etapa_antes), after: stageText(row?.etapa_despues) };
}

/** Tono de cada acción de `cambios`; una que no se conoce sale con su texto y sin color. */
const CHANGE_TONES: Readonly<Record<string, "ok" | "warn" | "err">> = {
  anadido: "ok",
  modificado: "warn",
  eliminado: "err",
  reordenado: "warn",
};
/** Listas de `lifecycle` y `as_built` que nombra `seccion` detrás del punto. */
const BLOCK_PARTS = new Set(["etapas", "gates", "componentes", "desviaciones"]);
/** Clases de cita de `_RegistrosDelSistema` (26-08). */
const CITATION_KINDS = new Set([
  "baseline",
  "unidad",
  "medicion",
  "desviacion",
  "incidencia",
  "entrega",
  "tarea",
  "especificacion",
  "validacion",
  "evidencia",
  "registro",
  "campana",
  "sha256",
  "elemento",
  "texto",
]);

/** `lifecycle.gates` → «Etapas y gates · Gates»; lo que no se conoce, tal cual. */
function blockSectionName(path: string, t: Translate): string {
  const [section, part] = path.split(".");
  if (!NAMED_SECTIONS.has(section)) return path;
  const name = sectionName(section, t);
  return part ? `${name} · ${BLOCK_PARTS.has(part) ? t(`systems.hitl.blocks.parts.${part}`) : part}` : name;
}

/**
 * `ciclo_vida` y `acuerdos` (D-551): la baseline publicada, los cambios y lo que cita la propuesta. Lo que no
 * consta en un registro real va primero, con su distintivo y el motivo del servidor: citar un acta no prueba
 * que exista. Una lista recortada por el servidor termina en un aviso, nunca como un cambio o una cita más.
 * `kind` elige los textos; la nota final recuerda que aceptar sólo cambia el borrador.
 */
function DraftLifecycleBlock({ raw, kind, t }: { raw: unknown; kind: "cicloVida" | "acuerdos"; t: Translate }) {
  const r = asRecord(raw);
  if (!r) return null;
  const k = `systems.hitl.${kind}`;
  const b = "systems.hitl.blocks";
  const baseline = asRecord(r.baseline);
  const changes = recordList(r.cambios);
  const rows = changes.filter((c) => c.accion !== "recortado");
  const citations = recordList(r.evidencia_referenciada);
  const cited = citations.filter((e) => e.tipo !== "sin_comprobar");
  const unverified = cited.filter((e) => e.verificada !== true);
  const ordered = [...unverified, ...cited.filter((e) => e.verificada === true)];
  return (
    <div data-system-draft-lifecycle={kind} style={panelStyle}>
      <span style={{ ...labelStyle, color: "var(--ink-primary)" }}>{t(`${k}.title`)}</span>
      <Block label={t(`${k}.baseline`)}>
        <span data-block-baseline="" style={{ ...monoStyle, color: "var(--ink-primary)" }}>
          {asString(baseline?.ref, "—")} · {t("systems.hitl.blocks.version", { v: asString(baseline?.version, "—") })} ·{" "}
          <span title={asString(baseline?.sha256)}>{asString(baseline?.sha256).slice(0, 12)}</span>
        </span>
      </Block>
      <Block label={t(`${k}.changes`)}>
        {changes.length === 0 ? <Body>{t(`${k}.noChanges`)}</Body> : null}
        <ul style={listStyle}>
          {rows.map((c, i) => {
            const accion = asString(c.accion);
            const known = Object.hasOwn(CHANGE_TONES, accion);
            return (
              <li key={i} data-block-change={accion} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <div style={rowStyle}>
                  <Badge tone={known ? CHANGE_TONES[accion] : "dim"}>{known ? t(`${b}.actions.${accion}`) : accion}</Badge>
                  <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>{blockSectionName(asString(c.seccion), t)}</span>
                  {asString(c.id) ? <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{asString(c.id)}</span> : null}
                </div>
                <span style={textStyle}>{asString(c.resumen) || t(`${b}.noSummary`)}</span>
              </li>
            );
          })}
        </ul>
        {changes
          .filter((c) => c.accion === "recortado")
          .map((c, i) => (
            <div key={i} data-block-trimmed="cambios">
              <Notice tone="warn">
                {t(`${b}.trimmed`)} {asString(c.resumen)}
              </Notice>
            </div>
          ))}
      </Block>
      <Block label={t(`${k}.evidence`)}>
        {citations.length === 0 ? <Body>{t(`${k}.noEvidence`)}</Body> : null}
        {unverified.length > 0 ? (
          <Notice tone="warn">{t(`${b}.unverifiedCount`, { n: unverified.length, total: cited.length })}</Notice>
        ) : null}
        <ul style={listStyle}>
          {ordered.map((e, i) => {
            const real = e.verificada === true;
            const tipo = asString(e.tipo);
            return (
              <li key={i} data-block-evidence={real ? "verificada" : "sin-registro"} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <div style={rowStyle}>
                  <Badge tone={real ? "ok" : "err"}>{t(`${k}.${real ? "verified" : "unverified"}`)}</Badge>
                  {tipo ? (
                    <span style={{ ...monoStyle, color: "var(--ink-muted)" }}>{CITATION_KINDS.has(tipo) ? t(`${b}.kinds.${tipo}`) : tipo}</span>
                  ) : null}
                  <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{asString(e.ref)}</span>
                </div>
                {asString(e.detalle) ? (
                  <span style={{ ...textStyle, color: real ? "var(--ink-muted)" : "var(--warning)" }}>{asString(e.detalle)}</span>
                ) : null}
              </li>
            );
          })}
        </ul>
        {citations
          .filter((e) => e.tipo === "sin_comprobar")
          .map((e, i) => (
            <div key={i} data-block-trimmed="evidencia">
              <Notice tone="warn">
                {t(`${b}.trimmed`)} {asString(e.ref)}: {asString(e.detalle)}
              </Notice>
            </div>
          ))}
      </Block>
      <Notice tone="info">{t(`${k}.draftOnly`)}</Notice>
    </div>
  );
}

function DraftBody({ p, payload, t, onUnreadable }: { p: Record<string, unknown>; payload: unknown; t: Translate; onUnreadable?: () => void }) {
  const name = asString(p.name, "—") || "—";
  const baseRef = asString(p.base_ref);
  const sections = readEditSections(p.sections);
  const aviso = asString(p.aviso);
  // Bloques de revisión presentes pero ilegibles (FE-CR-02, D-464): mismo predicado que la puerta.
  const badBlocks = unreadableDraftBlocks(p);
  // Diff o bloque ilegible: misma dirección segura del fallo que `SystemEditBody` (D-115), avisada en un efecto.
  const unreadable = sections === null || badBlocks.length > 0;
  const blockOrNotice = (key: DraftReviewBlock, block: ReactNode) =>
    badBlocks.includes(key) ? (
      <div data-system-draft-unreadable={key}>
        <Notice tone="err">
          {t("agent.diff.unreadable")} <span style={monoStyle}>{key}</span>
        </Notice>
      </div>
    ) : (
      block
    );
  useEffect(() => {
    if (unreadable && onUnreadable) onUnreadable();
  }, [unreadable, onUnreadable]);
  return (
    <div data-edit-kind={DRAFT_TOOL} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ ...labelStyle, color: "var(--ink-primary)" }}>{t("systems.hitl.draft.title")}</span>
        <div style={rowStyle}>
          {baseRef ? <Badge tone="dim">{baseRef}</Badge> : null}
          <Badge tone="dim">{name}</Badge>
        </div>
      </div>
      <Changelog text={asString(p.changelog)} t={t} />
      <PreparedBy payload={payload} t={t} />
      {sections ? <Body>{t("agent.systemEdit.summary", sectionCounts(sections))}</Body> : null}
      <SemanticChanges raw={p.semantic} t={t} />
      <Warnings raw={p.warnings} t={t} />
      {/* Aceptar incorpora al borrador del servidor; publicar y firmar siguen siendo actos de la persona. */}
      <Notice tone="info">{t("systems.hitl.draft.notPublished")}</Notice>
      {aviso ? <Notice tone="warn">{aviso}</Notice> : null}
      {p.blocking === true ? <Notice tone="err">{t("agent.systemEdit.blocked")}</Notice> : null}
      {blockOrNotice("conexiones", <DraftConnectionsBlock raw={p.conexiones} t={t} />)}
      {blockOrNotice("hoja_externa", <DraftExternalLeafBlock raw={p.hoja_externa} t={t} />)}
      {blockOrNotice("integracion", <DraftIntegrationBlock raw={p.integracion} t={t} />)}
      {blockOrNotice("ciclo_vida", <DraftLifecycleBlock raw={p.ciclo_vida} kind="cicloVida" t={t} />)}
      {blockOrNotice("acuerdos", <DraftLifecycleBlock raw={p.acuerdos} kind="acuerdos" t={t} />)}
      {sections ? (
        <DiffView
          sections={sections.map((s) => (NAMED_SECTIONS.has(s.id) ? { ...s, id: `${sectionName(s.id, t)} · ${s.id}` } : s))}
          mode="versions"
          baseLabel={baseRef || undefined}
          nextLabel={name}
          showFullContent
          onUnreadable={onUnreadable}
        />
      ) : (
        <Notice tone="err">{t("agent.diff.unreadable")}</Notice>
      )}
    </div>
  );
}

// ── Lanzamiento de campaña (WR-05) ─────────────────────────────────────────────────────

/** `system_campaign_run`: costosa con tarjeta propia; la variante se elige por NOMBRE, nunca por el hint. */
export const CAMPAIGN_HITL_TOOL = "system_campaign_run";

function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}

/**
 * Cuerpo de la tarjeta de `system_campaign_run`: hojas, topes, la deriva ACEPTADA resaltada y los avisos
 * del plan. Aceptar la deriva de hojas es una decisión que se ve antes de aprobar una acción costosa.
 * Con el payload ilegible lo dice, nunca un bloque vacío (D-115).
 */
export function CampaignRunContent({ payload }: { payload: unknown }): ReactNode {
  const t = useT();
  const p = asRecord(payload);
  const resumen = p && p.kind === CAMPAIGN_HITL_TOOL ? asRecord(p.resumen) : null;
  if (!p || !resumen) return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;
  const hojas = stringList(resumen.hojas);
  const deriva = stringList(resumen.deriva_aceptada);
  const topes = asRecord(resumen.topes);
  const planHash = asString(p.plan_hash);
  return (
    <div data-edit-kind={CAMPAIGN_HITL_TOOL} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Body>{t("agent.campaignRun.intro", { ref: asString(p.ref, "—") || "—" })}</Body>
      <Block label={t("agent.campaignRun.leaves", { n: hojas.length })}>
        <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{hojas.length ? hojas.join(" → ") : "—"}</span>
      </Block>
      {topes ? (
        <Block label={t("agent.campaignRun.caps")}>
          <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 2 }}>
            {Object.entries(topes).map(([clave, valor]) => (
              <li key={clave} style={{ ...monoStyle, color: "var(--ink-primary)" }}>
                {clave}: {valueText(valor)}
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
      {deriva.length ? (
        <Block label={t("agent.campaignRun.drift", { n: deriva.length })}>
          <span data-campaign-drift="" style={{ ...monoStyle, color: "var(--warning)" }}>{deriva.join(", ")}</span>
          <Notice tone="warn">{t("agent.campaignRun.driftNotice")}</Notice>
        </Block>
      ) : null}
      <Warnings raw={resumen.avisos} t={t} label={t("agent.campaignRun.warnings")} />
      {planHash ? (
        <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{t("agent.campaignRun.plan", { hash: planHash.slice(0, 12) })}</span>
      ) : null}
    </div>
  );
}

// ── Lanzamiento de campaña multipunto (fase 23, SYS-59, D-477..D-480) ───────────────────

/** `system_multipoint_campaign_run`: costosa con tarjeta propia; la variante se elige por NOMBRE. */
export const MULTIPOINT_CAMPAIGN_HITL_TOOL = "system_multipoint_campaign_run";

/**
 * Motivo por el que la aprobación de `system_multipoint_campaign_run` queda deshabilitada, o `null`.
 * Usa `unreadableMultipointHitl`, el MISMO predicado que `MultipointCampaignRunContent` (T-23-22): una carga
 * con forma rara bloquea la aprobación en vez de ocultar el coste, el origen de lo heredado o la deriva.
 */
export function multipointHitlBlockedReason(payload: unknown, t: Translate): string | null {
  const field = unreadableMultipointHitl(payload);
  return field === null ? null : t("systems.hitl.multipoint.unreadable", { field });
}

const MULTIPOINT_ACTIONS = new Set(["ejecutar", "heredar", "reintentar"]);
const MULTIPOINT_VERDICTS = new Set(["cumple", "no_cumple", "no_evaluable"]);

function baselineRefText(v: unknown): string {
  const b = asRecord(v);
  if (!b) return "—";
  return `${asString(b.name) || "—"}@${asString(b.version) || "—"}`;
}

/** Detalle de un modo: origen y veredicto heredado (también «No cumple»), o la causa del intento anterior. */
function MultipointModeDetail({ m, t }: { m: Record<string, unknown>; t: Translate }) {
  const accion = asString(m.accion);
  const failed = stringList(m.requisitos_incumplidos);
  if (accion === "heredar") {
    const origen = asRecord(m.origen);
    const verdict = asString(m.veredicto_heredado);
    const label = MULTIPOINT_VERDICTS.has(verdict) ? t(`systems.multipoint.verdict.${verdict}`) : verdict || "—";
    const bad = verdict === "no_cumple";
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span data-multipoint-inherited={verdict || ""} style={{ ...textStyle, color: bad ? "var(--error)" : "var(--ink-primary)", fontWeight: bad ? 600 : 400 }}>
          {t("systems.hitl.multipoint.inherited", {
            verdict: label,
            campaign: origen ? asString(origen.multipoint_id) || "—" : "—",
            baseline: origen ? baselineRefText(origen.baseline) : "—",
          })}
        </span>
        {failed.length ? <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{t("systems.hitl.multipoint.failedRequirements", { ids: failed.join(", ") })}</span> : null}
      </div>
    );
  }
  if (accion === "reintentar") {
    const previo = asRecord(m.intento_anterior);
    return (
      <span data-multipoint-retry="" style={{ ...textStyle, color: "var(--warning)" }}>
        {t("systems.hitl.multipoint.retry", { cause: previo ? asString(previo.causa) || "—" : "—" })}
      </span>
    );
  }
  return <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{asString(m.motivo) || "—"}</span>;
}

/**
 * Cuerpo de la tarjeta de `system_multipoint_campaign_run`: qué se hace con cada modo (ejecutar, heredar con
 * su origen y veredicto, reintentar con la causa anterior), el coste por modo y el TOTAL antes de aprobar,
 * la deriva aceptada, los avisos y el hash del plan. Con la carga ilegible lo dice con la ruta del campo y no
 * pinta nada más (D-115, T-23-22). Todo el texto como nodos de React (escapado).
 */
export function MultipointCampaignRunContent({ payload }: { payload: unknown }): ReactNode {
  const t = useT();
  const field = unreadableMultipointHitl(payload);
  const p = asRecord(payload);
  const resumen = p ? asRecord(p.resumen) : null;
  if (field !== null || !p || !resumen || !Array.isArray(resumen.modos)) {
    return <Notice tone="err">{t("systems.hitl.multipoint.unreadable", { field: field ?? "payload" })}</Notice>;
  }
  const modos = resumen.modos.map(asRecord).filter((m): m is Record<string, unknown> => m !== null);
  const deriva = stringList(resumen.deriva_aceptada);
  const planHash = asString(p.plan_hash);
  const total = asNumber(resumen.coste_total);
  return (
    <div data-edit-kind={MULTIPOINT_CAMPAIGN_HITL_TOOL} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Body>
        <span style={{ fontWeight: 600, color: "var(--ink-primary)" }}>{t("systems.hitl.multipoint.title")}</span>{" "}
        <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>{asString(p.ref)}</span>
      </Body>
      <Notice tone="warn">{t("systems.hitl.multipoint.costly")}</Notice>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {(["mode", "action", "cost", "detail"] as const).map((c) => (
                <th key={c} style={{ ...labelStyle, textAlign: "left", padding: "4px 8px" }}>
                  {t(`systems.hitl.multipoint.cols.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modos.map((m, i) => {
              const accion = asString(m.accion);
              const mid = asString(m.mode_id);
              const nombre = asString(m.nombre);
              return (
                <tr key={`${i}-${mid}`} data-multipoint-mode={mid} style={{ borderTop: "1px solid var(--border)" }}>
                  <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                    <span style={textStyle}>{nombre || mid}</span> <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{mid}</span>
                  </td>
                  <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                    <Badge tone={accion === "reintentar" ? "warn" : "dim"}>
                      {MULTIPOINT_ACTIONS.has(accion) ? t(`systems.multipoint.actions.${accion}`) : accion || "—"}
                    </Badge>
                  </td>
                  <td style={{ padding: "6px 8px", verticalAlign: "top", ...monoStyle, color: "var(--ink-primary)" }}>{valueText(m.coste_estimado)}</td>
                  <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                    <MultipointModeDetail m={m} t={t} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <span data-multipoint-total-cost="" style={{ ...textStyle, fontWeight: 600 }}>
        {t("systems.hitl.multipoint.totalCost", { cost: total === null ? "—" : total })}
      </span>
      {deriva.length ? (
        <Block label={t("agent.campaignRun.drift", { n: deriva.length })}>
          <span data-multipoint-drift="" style={{ ...monoStyle, color: "var(--warning)" }}>
            {t("systems.hitl.multipoint.drift", { leaves: deriva.join(", ") })}
          </span>
          <Notice tone="warn">{t("agent.campaignRun.driftNotice")}</Notice>
        </Block>
      ) : (
        <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{t("systems.hitl.multipoint.noDrift")}</span>
      )}
      <Warnings raw={resumen.avisos} t={t} label={t("systems.hitl.multipoint.warnings")} />
      {planHash ? <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>{t("systems.hitl.multipoint.planHash", { hash: planHash.slice(0, 12) })}</span> : null}
    </div>
  );
}

// ── Componente ──────────────────────────────────────────────────────────────────────────

export interface SystemHitlContentProps {
  tool: string;
  payload: unknown;
  /** Se invoca si el diff resulta ilegible (la tarjeta deshabilita la aprobación). */
  onUnreadable?: () => void;
}

/**
 * Cuerpo de la tarjeta HITL de `system_propose_edit` / `system_risk_propose` / `system_propose_draft` /
 * `system_change_propose`, por nombre de tool.
 */
export function SystemHitlContent({ tool, payload, onUnreadable }: SystemHitlContentProps): ReactNode {
  const t = useT();
  const p = asRecord(payload);
  if (!p || p.kind !== tool) return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;
  if (tool === "system_propose_edit") return <SystemEditBody p={p} payload={payload} t={t} onUnreadable={onUnreadable} />;
  if (tool === "system_risk_propose") return <RiskBody p={p} payload={payload} t={t} />;
  if (tool === DRAFT_TOOL) return <DraftBody p={p} payload={payload} t={t} onUnreadable={onUnreadable} />;
  if (tool === CHANGE_TOOL) return <ChangeProposeBody p={p} payload={payload} t={t} />;
  return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;
}

export default SystemHitlContent;
