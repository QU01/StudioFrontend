"use client";

// Resolución a tres vías compartida (fase 25, SYS-65 y SYS-64; D-501, D-502, D-503, D-504, D-522).
//
// - D-503: pinta una propuesta de `merge3` tal como la da el servidor. Lo que se aplica solo (compatibles, propias y
//   coincidentes) sale plegado con su cuenta. Cada discrepancia sale con el valor del origen común, el de la variante
//   (o del borrador de la orden) y el de la base nueva, con su unidad. La persona elige uno de los dos cambios o
//   escribe otro valor.
// - Las elecciones viven en `merge3Reducer` y el botón de aplicar sólo se habilita con `unresolvedKeys` vacío. Una
//   elección «otro valor» sin un valor legible deja la discrepancia abierta (25-16). En una discrepancia de
//   elemento (`campo` nulo) el valor es el elemento entero con su id, o `null` para quitarlo.
// - D-501: el mismo componente sirve para actualizar una variante a una baseline posterior de su origen (D-502) y
//   para rebasar el borrador de una orden tras una reevaluación (`context`).
// - D-522: sigue la decisión por ítem de `ReqifImportDialog` (ninguna opción marcada de entrada, rechazos del
//   servidor marcados en su ítem, «Rehacer la propuesta» si quedó obsoleta) y las primitivas de `ui.tsx`. Todo el
//   texto sale de `i18n/systems.ts` en los dos idiomas (D-162).
// - El componente se monta con `key` por `proposal_sha256`: una propuesta nueva empieza sin elecciones.
//
// Amenazas:
// - T-25-1901: aplicar con discrepancias abiertas. El botón se deshabilita mientras `unresolvedKeys` no esté vacío,
//   y el servidor rechaza igual con `discrepancias_sin_resolver` (sus `claves` se marcan en cada fila).
// - T-25-1902: aplicar una propuesta obsoleta. Su `proposal_sha256` viaja de vuelta con las resoluciones; el
//   servidor responde `propuesta_obsoleta` y aquí se ofrece rehacerla.
// - T-25-1903: valores, unidades y claves del spec son datos no confiables: sólo nodos de texto de React.

import { useId, useMemo, useReducer, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, CircleAlert, RefreshCw } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { merge3Reducer, merge3ResolutionList, ruleCopyKey, unresolvedKeys } from "@/lib/systemsModel";
import type { Finding, Merge3Item, Merge3Proposal, Merge3Resolution } from "@/lib/systemsTypes";
import { traceSectionLabel } from "./TraceGraphCanvas";
import { FOCUS_RING, SysButton, TONES } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
const H4: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" };
const LABEL: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const INPUT: CSSProperties = {
  minHeight: 36,
  padding: "6px 8px",
  borderRadius: 8,
  border: "1px solid var(--sys-control-border)",
  background: "var(--surface-1)",
  color: "var(--ink-primary)",
  fontFamily: SANS,
  fontSize: 14,
  lineHeight: 1.5,
  width: "100%",
};
/** Tope del texto de un valor compuesto en pantalla; el `title` lleva algo más. */
const VALUE_MAX = 300;
const TITLE_MAX = 2000;

/** Dónde se usa: actualizar una variante (D-502, D-503) o rebasar el borrador de una orden (D-501). */
export type ThreeWayContext = "variant" | "rebase";

// ── Piezas compartidas con VariantComparison y ChangesPanel ──────────────────

/** Un valor del spec como texto acotado, con su unidad si es un escalar; `—` si falta. */
export function valueWithUnit(t: Translate, v: unknown, unidad: string | null | undefined, max = VALUE_MAX): string {
  if (v === null || v === undefined) return t("systems.threeWay.absent");
  if (typeof v === "boolean") return v ? t("systems.threeWay.yes") : t("systems.threeWay.no");
  if (typeof v === "number" || typeof v === "string") {
    const text = String(v);
    return unidad ? `${text} ${unidad}` : text;
  }
  const json = JSON.stringify(v) ?? "";
  return json.length > max ? `${json.slice(0, max - 1)}…` : json;
}

/** «REQ REQ-SYS-001» o «Campos generales» para la sección `general`. */
export function itemLabel(t: Translate, seccion: string, id: string): string {
  if (seccion === "general") return t("systems.threeWay.general");
  return id ? `${traceSectionLabel(t, seccion)} ${id}` : traceSectionLabel(t, seccion);
}

/** Banda de aviso (info, aviso o error) con el contenido en columna. */
export function ResolutionBand({ tone = "warning", children }: { tone?: "warning" | "error" | "info"; children: ReactNode }) {
  const palette = TONES[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "note"}
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "8px 12px",
        borderRadius: 10,
        fontSize: 12,
        lineHeight: 1.45,
        color: palette.emphasis?.text ?? palette.text,
        background: palette.emphasis?.bg ?? palette.chipBg,
        border: `1px solid ${palette.emphasis?.border ?? palette.text}`,
      }}
    >
      <CircleAlert size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0, wordBreak: "break-word" }}>{children}</div>
    </div>
  );
}

/** Un hallazgo del servidor: la regla con su texto traducido (o el código) y el mensaje del servidor. */
export function RuleText({ finding }: { finding: Finding }) {
  const t = useT();
  const key = ruleCopyKey(finding.regla);
  const label = key ? t(key) : finding.regla;
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 2, minWidth: 0, wordBreak: "break-word" }}>
      {label ? <span style={{ fontWeight: 600 }}>{label}</span> : null}
      {finding.mensaje && finding.mensaje !== label ? <span style={{ opacity: 0.85 }}>{finding.mensaje}</span> : null}
    </span>
  );
}

/** Lista de hallazgos en una banda de error (o de aviso). */
export function FindingList({ findings, title, tone = "error" }: { findings: readonly Finding[]; title?: string; tone?: "warning" | "error" }) {
  if (findings.length === 0) return null;
  return (
    <ResolutionBand tone={tone}>
      {title ? <strong style={{ fontWeight: 600 }}>{title}</strong> : null}
      <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
        {findings.map((f, i) => (
          <li key={`${f.campo}\u0000${f.regla}\u0000${i}`}>
            <RuleText finding={f} />
          </li>
        ))}
      </ul>
    </ResolutionBand>
  );
}

// ── «Otro valor» ─────────────────────────────────────────────────────────────

type ValueMode = "number" | "text" | "boolean" | "json";

/**
 * Cómo se lee «otro valor» según los dos lados: número si los valores presentes son números, texto si son
 * cadenas, sí/no si son booleanos y JSON en cualquier otro caso (elemento entero, lista entera, objeto).
 */
function valueMode(d: Merge3Item): ValueMode {
  if (d.campo === null) return "json";
  const sides = [d.variante, d.nueva, d.origen].filter((v) => v !== null && v !== undefined);
  if (sides.length === 0) return "json";
  if (sides.every((v) => typeof v === "number")) return "number";
  if (sides.every((v) => typeof v === "string")) return "text";
  if (sides.every((v) => typeof v === "boolean")) return "boolean";
  return "json";
}

/** El texto escrito como valor; `ok: false` si aún no es un valor legible (la discrepancia sigue abierta). */
function parseValue(mode: ValueMode, text: string): { ok: true; value: unknown } | { ok: false } {
  if (mode === "text") return text === "" ? { ok: false } : { ok: true, value: text };
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false };
  if (mode === "number") {
    const n = Number(trimmed.replace(",", "."));
    return Number.isFinite(n) ? { ok: true, value: n } : { ok: false };
  }
  if (mode === "boolean") {
    if (trimmed === "true") return { ok: true, value: true };
    if (trimmed === "false") return { ok: true, value: false };
    return { ok: false };
  }
  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown };
  } catch {
    return { ok: false };
  }
}

function valueHintKey(mode: ValueMode, element: boolean): string {
  if (element) return "systems.threeWay.otherHint.element";
  return `systems.threeWay.otherHint.${mode}`;
}

/** Claves de las discrepancias que el servidor dio por abiertas (`discrepancias_sin_resolver`, con `claves`). */
function serverOpenKeys(findings: readonly Finding[] | null): ReadonlySet<string> {
  const out = new Set<string>();
  for (const f of findings ?? []) {
    if (f.regla !== "discrepancias_sin_resolver" || !Array.isArray(f.claves)) continue;
    for (const c of f.claves) if (typeof c === "string") out.add(c);
  }
  return out;
}

// ── Fila de una discrepancia ─────────────────────────────────────────────────

function DiscrepancyRow({
  item,
  context,
  resolution,
  text,
  flagged,
  disabled,
  onChoose,
  onText,
}: {
  item: Merge3Item;
  context: ThreeWayContext;
  resolution: Merge3Resolution | undefined;
  text: string;
  flagged: boolean;
  disabled: boolean;
  onChoose: (eleccion: "variante" | "nueva" | "valor") => void;
  onText: (text: string) => void;
}) {
  const t = useT();
  const uid = useId();
  const mode = valueMode(item);
  const element = item.campo === null;
  const parsed = resolution?.eleccion === "valor" ? parseValue(mode, text) : null;
  const invalid = resolution?.eleccion === "valor" && text.trim() !== "" && parsed !== null && !parsed.ok;
  const palette = TONES.error;
  const sides: { key: "origen" | "variante" | "nueva"; label: string; value: unknown }[] = [
    { key: "origen", label: t("systems.threeWay.origin"), value: item.origen },
    { key: "variante", label: t(`systems.threeWay.${context}.ours`), value: item.variante },
    { key: "nueva", label: t(`systems.threeWay.${context}.theirs`), value: item.nueva },
  ];
  const choices: { value: "variante" | "nueva" | "valor"; label: string }[] = [
    { value: "variante", label: t(`systems.threeWay.${context}.keepOurs`) },
    { value: "nueva", label: t(`systems.threeWay.${context}.takeTheirs`) },
    { value: "valor", label: t("systems.threeWay.other") },
  ];

  return (
    <li
      style={{
        listStyle: "none",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 12,
        borderRadius: 12,
        border: `1px solid ${flagged ? palette.emphasis?.border ?? palette.text : "var(--surface-3)"}`,
        background: flagged ? palette.emphasis?.rowTint : "var(--surface-1)",
      }}
    >
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-primary)", wordBreak: "break-word" }}>
          {itemLabel(t, item.seccion, item.id)}
        </span>
        <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)", wordBreak: "break-all" }}>
          {element ? t("systems.threeWay.wholeElement") : item.campo}
        </span>
        {item.unidad ? <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{t("systems.threeWay.unit", { unit: item.unidad })}</span> : null}
        {flagged ? (
          <span style={{ fontSize: 12, fontWeight: 600, color: palette.text }}>{t("systems.threeWay.flagged")}</span>
        ) : null}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 }}>
        {sides.map((s) => {
          const full = valueWithUnit(t, s.value, item.unidad, TITLE_MAX);
          return (
            <div key={s.key} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <span style={LABEL}>{s.label}</span>
              <span title={full} style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.45, color: "var(--ink-primary)", wordBreak: "break-word" }}>
                {valueWithUnit(t, s.value, item.unidad)}
              </span>
            </div>
          );
        })}
      </div>
      <fieldset style={{ border: "none", margin: 0, padding: 0, display: "flex", gap: 16, flexWrap: "wrap" }} disabled={disabled}>
        <legend className="sr-only">{t("systems.threeWay.choiceLegend", { item: itemLabel(t, item.seccion, item.id) })}</legend>
        {choices.map((c) => (
          <label key={c.value} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--ink-primary)", cursor: "pointer" }}>
            <input
              type="radio"
              name={`${uid}-choice`}
              value={c.value}
              checked={resolution?.eleccion === c.value}
              onChange={() => onChoose(c.value)}
              className={FOCUS_RING}
            />
            {c.label}
          </label>
        ))}
      </fieldset>
      {resolution?.eleccion === "valor" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label htmlFor={`${uid}-value`} style={LABEL}>
            {item.unidad && !element ? t("systems.threeWay.otherLabelUnit", { unit: item.unidad }) : t("systems.threeWay.otherLabel")}
          </label>
          {mode === "boolean" ? (
            <select
              id={`${uid}-value`}
              value={text}
              disabled={disabled}
              onChange={(e) => onText(e.target.value)}
              className={FOCUS_RING}
              style={INPUT}
            >
              <option value="">{t("systems.threeWay.choose")}</option>
              <option value="true">{t("systems.threeWay.yes")}</option>
              <option value="false">{t("systems.threeWay.no")}</option>
            </select>
          ) : mode === "json" ? (
            <textarea
              id={`${uid}-value`}
              value={text}
              disabled={disabled}
              rows={4}
              spellCheck={false}
              onChange={(e) => onText(e.target.value)}
              className={FOCUS_RING}
              aria-invalid={invalid || undefined}
              style={{ ...INPUT, fontFamily: MONO, fontSize: 12, resize: "vertical" }}
            />
          ) : (
            <input
              id={`${uid}-value`}
              type="text"
              inputMode={mode === "number" ? "decimal" : undefined}
              value={text}
              disabled={disabled}
              onChange={(e) => onText(e.target.value)}
              className={FOCUS_RING}
              aria-invalid={invalid || undefined}
              style={INPUT}
            />
          )}
          <span style={HINT}>{t(valueHintKey(mode, element))}</span>
          {invalid ? (
            <span role="alert" style={{ fontSize: 12, color: palette.text }}>
              {t(mode === "number" ? "systems.threeWay.invalidNumber" : "systems.threeWay.invalidJson")}
            </span>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

// ── Lo que se aplica solo ────────────────────────────────────────────────────

/** Ítems que se aplican solos, plegados; `side` es el lado cuyo valor queda (la base nueva o la variante). */
function AutoList({ title, items, side }: { title: string; items: readonly Merge3Item[]; side: "nueva" | "variante" }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span>
        <SysButton variant="ghost" size="compact" icon={open ? ChevronDown : ChevronRight} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {title}
        </SysButton>
      </span>
      {open ? (
        <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4, fontSize: 12, lineHeight: 1.45, color: "var(--ink-primary)" }}>
          {items.map((it) => (
            <li key={it.clave} style={{ wordBreak: "break-word" }}>
              {t("systems.threeWay.autoItem", {
                item: itemLabel(t, it.seccion, it.id),
                field: it.campo ?? t("systems.threeWay.wholeElement"),
                value: valueWithUnit(t, side === "nueva" ? it.nueva : it.variante, it.unidad),
              })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ── Componente ───────────────────────────────────────────────────────────────

export interface ThreeWayResolutionProps {
  /** Propuesta de `merge3` tal cual la dio el servidor. Montar con `key={proposal.proposal_sha256}`. */
  proposal: Merge3Proposal;
  /** Actualizar una variante o rebasar el borrador de una orden: cambia los nombres de los lados. */
  context: ThreeWayContext;
  /** Aplica: recibe sólo las resoluciones de las discrepancias de la propuesta, en su orden. */
  onApply: (resoluciones: Merge3Resolution[]) => void;
  /** Aplicación en curso. */
  busy: boolean;
  /** Rechazo del servidor al aplicar, o `null`. */
  serverError: readonly Finding[] | null;
  /** «Rehacer la propuesta» (tras `propuesta_obsoleta` o un borrador que cambió). */
  onRebuild?: () => void;
  /** Texto del botón de aplicar. */
  applyLabel: string;
  /** Bloque que va justo antes del botón (p. ej. el aviso de que se sustituye un borrador). */
  beforeApply?: ReactNode;
  /** Aplicar bloqueado por una condición del padre (p. ej. falta confirmar la sustitución). */
  applyBlocked?: boolean;
}

/** Comparación a tres vías con una decisión por discrepancia (D-503). */
export function ThreeWayResolution({
  proposal,
  context,
  onApply,
  busy,
  serverError,
  onRebuild,
  applyLabel,
  beforeApply,
  applyBlocked = false,
}: ThreeWayResolutionProps) {
  const t = useT();
  const [resolutions, dispatch] = useReducer(merge3Reducer, {});
  const [texts, setTexts] = useState<Readonly<Record<string, string>>>({});

  const open = unresolvedKeys(proposal, resolutions);
  const flagged = useMemo(() => serverOpenKeys(serverError), [serverError]);
  const obsolete = (serverError ?? []).some((f) => f.regla === "propuesta_obsoleta" || f.regla === "borrador_conflicto");
  const others = (serverError ?? []).filter((f) => f.regla !== "propuesta_obsoleta" && f.regla !== "borrador_conflicto");
  const autoCount = proposal.compatibles.length + proposal.propias.length + proposal.coincidentes.length;

  const textOf = (clave: string) => (Object.hasOwn(texts, clave) ? texts[clave] : "");

  const choose = (item: Merge3Item, eleccion: "variante" | "nueva" | "valor") => {
    if (eleccion !== "valor") {
      dispatch({ type: "choose", clave: item.clave, eleccion });
      return;
    }
    const parsed = parseValue(valueMode(item), textOf(item.clave));
    dispatch(parsed.ok ? { type: "value", clave: item.clave, valor: parsed.value } : { type: "choose", clave: item.clave, eleccion: "valor" });
  };

  const typeValue = (item: Merge3Item, text: string) => {
    setTexts((prev) => ({ ...prev, [item.clave]: text }));
    const parsed = parseValue(valueMode(item), text);
    // Un texto que no es un valor legible deja la elección «valor» sin valor: la discrepancia sigue abierta.
    dispatch(parsed.ok ? { type: "value", clave: item.clave, valor: parsed.value } : { type: "choose", clave: item.clave, eleccion: "valor" });
  };

  const blocked = busy || open.length > 0 || proposal.truncado || applyBlocked;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={HINT}>
        {t("systems.threeWay.summary", {
          auto: autoCount,
          discrepancies: proposal.discrepancias.length,
          excluded: proposal.resumen.excluidos,
        })}
      </p>

      {proposal.truncado ? (
        <ResolutionBand tone="error">
          <span>{t("systems.threeWay.truncated")}</span>
        </ResolutionBand>
      ) : null}

      <AutoList title={t(`systems.threeWay.${context}.compatibles`, { n: proposal.compatibles.length })} items={proposal.compatibles} side="nueva" />
      <AutoList title={t(`systems.threeWay.${context}.propias`, { n: proposal.propias.length })} items={proposal.propias} side="variante" />
      <AutoList title={t("systems.threeWay.coincidentes", { n: proposal.coincidentes.length })} items={proposal.coincidentes} side="variante" />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h4 style={H4}>{t("systems.threeWay.discrepanciesTitle", { n: proposal.discrepancias.length })}</h4>
        {proposal.discrepancias.length === 0 ? (
          <p style={HINT}>{t("systems.threeWay.noDiscrepancies")}</p>
        ) : (
          <>
            <p style={HINT}>{t(`systems.threeWay.${context}.intro`)}</p>
            <ul style={{ margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {proposal.discrepancias.map((d) => (
                <DiscrepancyRow
                  key={d.clave}
                  item={d}
                  context={context}
                  resolution={Object.hasOwn(resolutions, d.clave) ? resolutions[d.clave] : undefined}
                  text={textOf(d.clave)}
                  flagged={flagged.has(d.clave)}
                  disabled={busy}
                  onChoose={(e) => choose(d, e)}
                  onText={(text) => typeValue(d, text)}
                />
              ))}
            </ul>
          </>
        )}
      </div>

      {obsolete ? (
        <ResolutionBand>
          <span>{t("systems.threeWay.obsolete")}</span>
          {onRebuild ? (
            <span>
              <SysButton variant="secondary" size="compact" icon={RefreshCw} onClick={onRebuild} disabled={busy}>
                {t("systems.threeWay.rebuild")}
              </SysButton>
            </span>
          ) : null}
        </ResolutionBand>
      ) : null}
      <FindingList findings={others} title={t("systems.threeWay.rejected")} />

      {beforeApply}

      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <SysButton variant="primary" size="compact" loading={busy} disabled={blocked} onClick={() => onApply(merge3ResolutionList(proposal, resolutions))}>
          {applyLabel}
        </SysButton>
        {open.length > 0 ? <span style={HINT}>{t("systems.threeWay.pending", { n: open.length })}</span> : null}
      </div>
    </div>
  );
}
