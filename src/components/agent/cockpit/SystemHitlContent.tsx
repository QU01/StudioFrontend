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
import { agentMeta } from "../agentMeta";
import { DiffView, type DiffSection } from "./DiffView";
import { readEditSections } from "./EditHitlContent";

/** Tools de propuesta de Systems Engineering que pinta este componente (16-02). */
export const SYSTEM_HITL_TOOLS = new Set(["system_propose_edit", "system_risk_propose"]);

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

/** `Publish {ref}` para una propuesta de sistema; `Record risk {id}` para una de riesgo. */
export function systemHitlApproveLabel(tool: string, payload: unknown, t: Translate): string {
  const p = asRecord(payload);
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
    return null;
  }
  return unreadable;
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

// ── Componente ──────────────────────────────────────────────────────────────────────────

export interface SystemHitlContentProps {
  tool: string;
  payload: unknown;
  /** Se invoca si el diff resulta ilegible (la tarjeta deshabilita la aprobación). */
  onUnreadable?: () => void;
}

/** Cuerpo de la tarjeta HITL de `system_propose_edit` / `system_risk_propose`, por nombre de tool. */
export function SystemHitlContent({ tool, payload, onUnreadable }: SystemHitlContentProps): ReactNode {
  const t = useT();
  const p = asRecord(payload);
  if (!p || p.kind !== tool) return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;
  if (tool === "system_propose_edit") return <SystemEditBody p={p} payload={payload} t={t} onUnreadable={onUnreadable} />;
  if (tool === "system_risk_propose") return <RiskBody p={p} payload={payload} t={t} />;
  return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;
}

export default SystemHitlContent;
