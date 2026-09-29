"use client";

// EditHitlContent (11-32; 11-UI-SPEC §S2, §S3; D-207, D-206, D-208, D-205, D-115, D-162; ARN-21..ARN-26)
// — el CUERPO de las tarjetas HITL de las propuestas de edición con diff de QUO. `HitlCard` despacha
// por NOMBRE de tool (`EDIT_HITL_TOOLS`), nunca por palabras del hint, igual que `CadHitlContent`:
//
//   · `domain_model_edit` (11-26): intro `{base} → {name}@{next}`, registro de cambios íntegro,
//     prueba previa con cada caso, valores numéricos cambiados, paquetes requeridos, hallazgos
//     (`RegistrationFindings`) y el `DiffView` por sección con las cambiadas expandidas y su
//     contenido nuevo completo (D-115).
//   · `cad_script_edit` (11-29): ver la rama CAD más abajo.
//
// `editHitlBlockedReason` es la ÚNICA fuente del bloqueo de la aprobación: hallazgos que bloquean,
// prueba fallida, vista previa fallida o diff ilegible. Es pura (no depende de efectos), así que la
// tarjeta nace ya deshabilitada: nunca hay un instante en que el botón funcione y luego se apague.
//
// Seguridad (reglas heredadas de `HitlCard`): todo es texto React escapado (jamás markdown/HTML),
// nada se recorta ni se colapsa, y la aprobación la pinta `HitlCard` NEUTRA y sin foco inicial.
//
// Contrato de 11-21/11-26/11-29: `unified_section_diff` emite `fullContentKind: "python"` para el
// código; el UI-SPEC S1 habla de `code`. El mapeo vive aquí (`readEditSections`).

import type { ReactNode } from "react";

import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import { DiffView, type DiffSection } from "./DiffView";
import { RegistrationFindings, hasBlockingFindings, parseFindings } from "./RegistrationFindings";

/** Tools de edición con diff que pinta este componente (11-26 y 11-29). */
export const EDIT_HITL_TOOLS = new Set(["domain_model_edit", "cad_script_edit"]);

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

const STATUSES = new Set(["changed", "unchanged", "added", "removed"]);

function kindOf(v: unknown): DiffSection["fullContentKind"] {
  if (v === "python" || v === "code") return "code";
  if (v === "json") return "json";
  return "text";
}

/**
 * Secciones del diff con la forma de `DiffSection` y `python → code`. `null` si el payload no es
 * legible (no es lista, está vacía o alguna sección no tiene la forma esperada): quien llama lo
 * trata como diff ilegible y deshabilita la aprobación (D-115).
 */
export function readEditSections(raw: unknown): DiffSection[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: DiffSection[] = [];
  for (const entry of raw) {
    const s = asRecord(entry);
    if (!s || typeof s.id !== "string" || typeof s.status !== "string" || !STATUSES.has(s.status) || typeof s.diff !== "string") {
      return null;
    }
    if (s.fullContent !== undefined && s.fullContent !== null && typeof s.fullContent !== "string") return null;
    out.push({
      id: s.id,
      status: s.status as DiffSection["status"],
      diff: s.diff,
      added: asNumber(s.added) ?? undefined,
      removed: asNumber(s.removed) ?? undefined,
      fullContent: typeof s.fullContent === "string" ? s.fullContent : undefined,
      fullContentKind: kindOf(s.fullContentKind),
    });
  }
  return out;
}

/** Versión de un `name@version` («1.0.1» de «toy@1.0.1»). */
function versionOf(ref: string): string {
  const i = ref.lastIndexOf("@");
  return i >= 0 ? ref.substring(i + 1) : ref;
}

// ── Números (D-85: toda cantidad en mono y con el separador del idioma) ─────────────────

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻", "+": "",
};

function superscript(exp: string): string {
  return Array.from(exp, (c) => SUPERSCRIPT[c] ?? c).join("");
}

function decimalSeparator(locale: string): string {
  const part = new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === "decimal");
  return part ? part.value : ".";
}

/**
 * El número EXACTO que manda el backend (sin redondear: «ningún número no tocado cambia» sólo se
 * comprueba si se ve entero), con el separador decimal del idioma y la notación `·10ⁿ`.
 */
export function formatExact(v: number, locale: string): string {
  if (!Number.isFinite(v)) return String(v);
  const sep = decimalSeparator(locale);
  const [mant, exp] = String(v).split("e");
  const m = mant.replace(".", sep);
  return exp === undefined ? m : `${m}·10${superscript(exp)}`;
}

/** Medida para leer de un vistazo: 3 cifras significativas en notación científica si es extrema. */
export function formatMeasure(v: number, locale: string, fractionDigits = 2): string {
  if (!Number.isFinite(v)) return String(v);
  const abs = Math.abs(v);
  if (abs !== 0 && (abs >= 1e5 || abs < 1e-2)) {
    let mant = "";
    let exp = "";
    let inExp = false;
    for (const p of new Intl.NumberFormat(locale, { notation: "scientific", maximumSignificantDigits: 3 }).formatToParts(v)) {
      if (p.type === "exponentSeparator") inExp = true;
      else if (inExp) exp += p.value;
      else mant += p.value;
    }
    return `${mant}·10${superscript(exp)}`;
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: fractionDigits }).format(v);
}

/** Un valor del payload como texto: número exacto, cadena tal cual, `—` si falta. */
function valueText(v: unknown, locale: string): string {
  if (typeof v === "number") return formatExact(v, locale);
  if (typeof v === "string") return v;
  if (v === null || v === undefined) return "—";
  return JSON.stringify(v);
}

// ── Etiqueta y bloqueo de la aprobación (los usa HitlCard) ──────────────────────────────

/** `Register {name}@{next}` (S2) o `Save script` (S3, clave existente `cad.hitl.saveScript`). */
export function editHitlApproveLabel(tool: string, payload: unknown, t: Translate): string {
  if (tool === "cad_script_edit") return t("cad.hitl.saveScript");
  const p = asRecord(payload);
  const ref = p ? asString(p.next_ref, "—") : "—";
  return t("agent.edit.approve", { ref });
}

/**
 * Motivo por el que la aprobación queda deshabilitada, o `null` si se puede aprobar. Orden: lo
 * ilegible primero (sin material no hay decisión posible), luego la prueba o la vista previa, y
 * al final los hallazgos. `tool` manda sobre `payload.kind`; si no coinciden, el payload no es de
 * esta tarjeta y se trata como ilegible.
 */
export function editHitlBlockedReason(payload: unknown, t: Translate, tool?: string): string | null {
  const unreadable = t("agent.diff.unreadable");
  const p = asRecord(payload);
  if (!p) return unreadable;
  const kind = tool ?? asString(p.kind);
  if (typeof p.kind === "string" && p.kind !== kind) return unreadable;
  if (!readEditSections(p.sections)) return unreadable;
  if (kind === "domain_model_edit") {
    if (typeof p.next_ref !== "string" || !p.next_ref) return unreadable;
    const check = asRecord(p.check);
    if (!check || check.passed !== true) return t("agent.edit.checkBlocked");
    if (p.blocking === true || hasBlockingFindings(parseFindings(p.findings))) return t("agent.edit.blocked");
    return null;
  }
  return unreadable;
}

// ── Primitivas de presentación (tokens del kit; cero hex) ───────────────────────────────

const MONO = "var(--quasar-font-mono)";
const SANS = "var(--quasar-font-sans)";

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

function Changelog({ text, t }: { text: string; t: Translate }) {
  return (
    <Block label={t("agent.edit.changelog")}>
      {text.trim() ? (
        <div
          data-changelog=""
          style={{ fontFamily: SANS, fontSize: "14px", lineHeight: 1.5, color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}
        >
          {text}
        </div>
      ) : (
        <span style={{ fontFamily: SANS, fontSize: "14px", lineHeight: 1.5, color: "var(--warning)" }}>{t("agent.edit.changelogMissing")}</span>
      )}
    </Block>
  );
}

function Dot({ ok }: { ok: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, marginTop: 6, background: ok ? "var(--success)" : "var(--error)" }}
    />
  );
}

const cellStyle: React.CSSProperties = {
  fontFamily: MONO,
  fontSize: "12px",
  lineHeight: 1.5,
  padding: "4px 8px",
  textAlign: "left",
  verticalAlign: "top",
  color: "var(--ink-primary)",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

// ── Rama `domain_model_edit` (S2) ───────────────────────────────────────────────────────

interface CheckCase {
  name: string;
  qoi: string;
  got: unknown;
  unit: string;
  expected: unknown;
  tol: unknown;
  ok: boolean;
  nonFinite: boolean;
}

function readCases(check: Record<string, unknown> | null): CheckCase[] {
  if (!check || !Array.isArray(check.cases)) return [];
  const out: CheckCase[] = [];
  for (const entry of check.cases) {
    const c = asRecord(entry);
    if (!c) continue;
    out.push({
      name: asString(c.name, "—"),
      qoi: asString(c.qoi, "—"),
      got: c.got,
      unit: asString(c.unit),
      expected: c.expected,
      tol: c.tol,
      ok: c.ok === true,
      nonFinite: c.non_finite === true,
    });
  }
  return out;
}

function CheckBlock({ check, t, locale }: { check: Record<string, unknown> | null; t: Translate; locale: string }) {
  const passed = check?.passed === true;
  const cases = readCases(check);
  const errors = check && Array.isArray(check.errors) ? check.errors.filter((e): e is string => typeof e === "string") : [];
  const n = new Set(cases.map((c) => c.name)).size;
  return (
    <Block label={t("agent.edit.check")}>
      <div>
        {passed ? <Badge tone="ok">{t("agent.edit.checkPassed", { n })}</Badge> : <Badge tone="err">{t("agent.edit.checkFailed")}</Badge>}
      </div>
      {cases.length > 0 ? (
        <div data-check-cases="" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {cases.map((c, i) => {
            const name = c.name === "nominal" ? t("agent.edit.caseNominal") : c.name;
            const got = valueText(c.got, locale);
            const vars = { name, qoi: c.qoi, got, unit: c.unit };
            const row =
              c.expected === null || c.expected === undefined
                ? t("agent.edit.caseRowNoRef", vars)
                : t("agent.edit.caseRow", { ...vars, expected: valueText(c.expected, locale), tol: valueText(c.tol, locale) });
            const good = c.ok && !c.nonFinite;
            return (
              <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontFamily: MONO, fontSize: "12px", lineHeight: 1.5 }}>
                <Dot ok={good} />
                <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                  <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{row.replace(/ {2,}/g, " ").trim()}</span>
                    <span style={{ color: good ? "var(--success)" : "var(--error)" }}>{good ? t("agent.edit.caseOk") : t("agent.edit.caseFail")}</span>
                  </span>
                  {c.nonFinite ? <span style={{ color: "var(--error)" }}>{t("agent.edit.nonFinite")}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {!passed ? (
        <Notice tone="err">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontFamily: SANS, fontSize: "14px", lineHeight: 1.5 }}>{t("agent.edit.checkBlocked")}</span>
            {errors.map((e, i) => (
              <span key={i} style={{ wordBreak: "break-word" }}>
                {e}
              </span>
            ))}
          </div>
        </Notice>
      ) : null}
    </Block>
  );
}

function NumericChanges({ raw, t, locale }: { raw: unknown; t: Translate; locale: string }) {
  // Sin la clave el bloque no se pinta: sin dato no se inventa uno (RQ-G-3).
  if (!Array.isArray(raw)) return null;
  const rows = raw.map(asRecord).filter((r): r is Record<string, unknown> => r !== null);
  if (rows.length === 0) {
    return <span style={{ fontFamily: SANS, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-dim)" }}>{t("agent.edit.numericNone")}</span>;
  }
  return (
    <Block label={t("agent.edit.numeric", { n: rows.length })}>
      <table data-numeric-changes="" style={{ borderCollapse: "collapse", width: "100%", background: "var(--surface-3)", borderRadius: "var(--radius-sm)" }}>
        <tbody>
          {rows.map((r, i) => {
            const unit = asString(r.unit);
            const change = `${valueText(r.before, locale)} → ${valueText(r.after, locale)}${unit ? ` ${unit}` : ""}`;
            return (
              <tr key={i}>
                <td style={{ ...cellStyle, color: "var(--ink-muted)" }}>{asString(r.path, "—")}</td>
                <td style={cellStyle}>{change}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Block>
  );
}

function ModelEditBody({ p, t, locale, onUnreadable }: { p: Record<string, unknown>; t: Translate; locale: string; onUnreadable?: () => void }) {
  const baseRef = asString(p.base_ref, "—");
  const nextRef = asString(p.next_ref, "—");
  const name = asString(p.name, nextRef.split("@")[0] || "—");
  const sections = readEditSections(p.sections);
  const requirements = Array.isArray(p.requirements) ? p.requirements.filter((r): r is string => typeof r === "string") : [];
  return (
    <div data-edit-kind="domain_model_edit" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Body>{t("agent.edit.intro", { next: versionOf(nextRef), name, base: baseRef })}</Body>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge tone="dim">{baseRef}</Badge>
          <span aria-hidden="true" style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-dim)" }}>
            →
          </span>
          <Badge tone="dim">{nextRef}</Badge>
        </div>
      </div>
      <Changelog text={asString(p.changelog)} t={t} />
      <CheckBlock check={asRecord(p.check)} t={t} locale={locale} />
      <NumericChanges raw={p.numeric_changes} t={t} locale={locale} />
      {requirements.length > 0 ? (
        <Block label={t("agent.edit.requirements")}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {requirements.map((r) => (
              <Badge key={r} tone="dim">
                {r}
              </Badge>
            ))}
          </div>
        </Block>
      ) : null}
      <RegistrationFindings findings={p.findings} />
      {sections ? (
        <DiffView sections={sections} mode="versions" baseLabel={baseRef} nextLabel={nextRef} showFullContent onUnreadable={onUnreadable} />
      ) : (
        <Notice tone="err">{t("agent.diff.unreadable")}</Notice>
      )}
    </div>
  );
}

// ── Componente ──────────────────────────────────────────────────────────────────────────

export interface EditHitlContentProps {
  tool: string;
  payload: unknown;
  /** Se invoca si `DiffView` detecta un payload ilegible (la tarjeta deshabilita la aprobación). */
  onUnreadable?: () => void;
}

/** Cuerpo de la tarjeta HITL de `domain_model_edit` / `cad_script_edit`, por nombre de tool. */
export function EditHitlContent({ tool, payload, onUnreadable }: EditHitlContentProps): ReactNode {
  const t = useT();
  const { locale } = useLocale();
  const p = asRecord(payload);
  if (!p || (typeof p.kind === "string" && p.kind !== tool)) return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;
  if (tool === "domain_model_edit") return <ModelEditBody p={p} t={t} locale={locale} onUnreadable={onUnreadable} />;
  return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;
}

export default EditHitlContent;
