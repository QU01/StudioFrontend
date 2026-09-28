"use client";

// DiffView (11-05; 11-UI-SPEC §S1, D-207, D-115, D-162; ARN-23) — el componente de diff COMÚN
// de las tarjetas que piden aprobar un cambio propuesto por un agente: el comando/script de
// `CommandDiff` (una sección), `domain_model_edit` y `cad_script_edit` (varias secciones) y la
// revisión antes de publicar del editor de modelos de dominio.
//
// Principio heredado de `CommandDiff` (no negociable): el diff LLEGA CALCULADO del backend
// (`difflib.unified_diff`). Aquí no se calcula nada ni se instala ningún diff-viewer: un diff
// casero es código que puede mentir sobre lo que cambió, y una librería de terceros es
// superficie nueva en el único control que queda (UI-SPEC §Registry Safety). Lo ÚNICO que se
// interpreta son las cabeceras `@@ -a,b +c,d @@`, y sólo para numerar las líneas (parseo).
//
// D-115: ninguna sección cambiada se colapsa, resume ni trunca; el alto máximo sólo existe
// para que los botones de la tarjeta no acaben a tres pantallas, y el scroll es interno. El
// diff es texto React escapado con `pre-wrap` — jamás markdown ni HTML: un script no puede
// estilizarse a sí mismo para parecer inocuo, ni esconder carga a la derecha del viewport.
//
// Un payload ilegible (secciones ausentes o con forma inesperada) NO se pinta a medias como si
// fuera un diff vacío: muestra el aviso de error y avisa a la tarjeta contenedora
// (`onUnreadable`) para que deshabilite su aprobación. La dirección segura del fallo es la que
// produce más lectura, nunca menos.

import { useEffect } from "react";

import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

// ── Contrato de datos (UI-SPEC §S1) ─────────────────────────────────────────────────────

export interface DiffSection {
  /** Identificador técnico, sin traducir: "spec" | "forward" | … | "# quasar-params" | "script". */
  id: string;
  status: "changed" | "unchanged" | "added" | "removed";
  /** Unified diff íntegro de ESA sección ("" si `unchanged`). */
  diff: string;
  /** Líneas `+` (del backend; si falta, se cuentan del diff). */
  added?: number;
  /** Líneas `−` (del backend; si falta, se cuentan del diff). */
  removed?: number;
  /** Contenido completo de la versión nueva (secciones `changed`/`added`). */
  fullContent?: string;
  fullContentKind?: "code" | "json" | "text";
}

export interface DiffViewProps {
  sections: DiffSection[];
  /** "gridded-ion-thruster@1.1.0". En `mode="versions"`, su ausencia significa modelo nuevo. */
  baseLabel?: string;
  nextLabel?: string;
  mode: "since_approval" | "versions";
  /** Sólo `mode="since_approval"`: deshace la ambigüedad de un diff vacío (semántica de CommandDiff). */
  firstExecution?: boolean;
  /** `true` en tarjetas de agente (D-115); `false` en la revisión antes de publicar. */
  showFullContent?: boolean;
  /** Se invoca (en efecto, no en render) cuando el payload no tiene la forma esperada. */
  onUnreadable?: () => void;
  /**
   * Con una sola sección, omite su cabecera: la apariencia de `CommandDiff` de siempre
   * (micro-label + bloque). Con varias secciones no tiene efecto — ninguna se oculta.
   */
  bareSingleSection?: boolean;
}

// ── Tono por línea (heredado de CommandDiff) ────────────────────────────────────────────

export type DiffTone = "add" | "del" | "meta" | "context";

/**
 * Clasifica por PREFIJO de línea, y el orden importa: `---`/`+++` son las cabeceras de
 * fichero del formato unificado. Si se miraran `+`/`-` primero, la cabecera se pintaría como
 * una línea borrada en rojo y otra añadida en verde — el diálogo estrenaría con dos cambios
 * que nadie hizo. Se usa FUERA de un hunk; dentro, manda el recuento de la cabecera `@@`
 * (ver `numberLines`), para que una línea borrada cuyo contenido empieza por `--` no se pinte
 * como cabecera gris.
 */
export function toneOf(line: string): DiffTone {
  if (line.startsWith("---") || line.startsWith("+++")) return "meta";
  if (line.startsWith("@@")) return "meta";
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "del";
  return "context";
}

export function colorOf(tone: DiffTone): string {
  if (tone === "add") return "var(--success)";
  if (tone === "del") return "var(--error)";
  if (tone === "meta") return "var(--ink-dim)";
  return "var(--ink-muted)";
}

export function backgroundOf(tone: DiffTone): string {
  if (tone === "add") return "color-mix(in oklch, var(--success) 8%, transparent)";
  if (tone === "del") return "color-mix(in oklch, var(--error) 8%, transparent)";
  return "transparent";
}

// ── Numeración por cabeceras `@@` (parseo, no cálculo) ──────────────────────────────────

export interface HunkHeader {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
}

/** `@@ -a,b +c,d @@` ⇒ números; un recuento omitido vale 1 (formato unificado). */
export function parseHunkHeader(line: string): HunkHeader | null {
  const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
  if (!m) return null;
  return {
    oldStart: Number(m[1]),
    oldCount: m[2] === undefined ? 1 : Number(m[2]),
    newStart: Number(m[3]),
    newCount: m[4] === undefined ? 1 : Number(m[4]),
  };
}

interface NumberedLine {
  text: string;
  tone: DiffTone;
  oldNo: number | null;
  newNo: number | null;
}

/**
 * Parte en líneas lógicas. Un único salto final (difflib lo emite) no es una línea: sin
 * quitarlo, el DOM tendría una fila fantasma y el conteo de filas dejaría de cuadrar con el
 * del payload (V1).
 */
function splitLines(text: string): string[] {
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  return body.length > 0 ? body.split("\n") : [];
}

function numberLines(diff: string): NumberedLine[] {
  const out: NumberedLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  let oldLeft = 0;
  let newLeft = 0;
  for (const text of splitLines(diff)) {
    // `\ No newline at end of file` es metadato estés donde estés.
    if (text.startsWith("\\")) {
      out.push({ text, tone: "meta", oldNo: null, newNo: null });
      continue;
    }
    if (oldLeft > 0 || newLeft > 0) {
      if (text.startsWith("+")) {
        out.push({ text, tone: "add", oldNo: null, newNo });
        newNo += 1;
        newLeft -= 1;
        continue;
      }
      if (text.startsWith("-")) {
        out.push({ text, tone: "del", oldNo, newNo: null });
        oldNo += 1;
        oldLeft -= 1;
        continue;
      }
      // Contexto: ` x`, o "" cuando algún transporte recortó el espacio final.
      if (text.startsWith(" ") || text === "") {
        out.push({ text, tone: "context", oldNo, newNo });
        oldNo += 1;
        newNo += 1;
        oldLeft -= 1;
        newLeft -= 1;
        continue;
      }
      // Cualquier otra cosa cierra el hunk (malformado): se trata como fuera de hunk.
      oldLeft = 0;
      newLeft = 0;
    }
    const hunk = parseHunkHeader(text);
    if (hunk) {
      oldNo = hunk.oldStart;
      newNo = hunk.newStart;
      oldLeft = hunk.oldCount;
      newLeft = hunk.newCount;
      out.push({ text, tone: "meta", oldNo: null, newNo: null });
      continue;
    }
    out.push({ text, tone: toneOf(text), oldNo: null, newNo: null });
  }
  return out;
}

// ── Validación de forma (payload ilegible ⇒ aprobación deshabilitada) ───────────────────

const STATUSES = new Set(["changed", "unchanged", "added", "removed"]);

function optional(value: unknown, type: "string" | "number"): boolean {
  return value === undefined || value === null || typeof value === type;
}

function isSection(value: unknown): value is DiffSection {
  if (value === null || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.id === "string" &&
    typeof s.status === "string" &&
    STATUSES.has(s.status) &&
    typeof s.diff === "string" &&
    optional(s.added, "number") &&
    optional(s.removed, "number") &&
    optional(s.fullContent, "string")
  );
}

// ── Presentación ────────────────────────────────────────────────────────────────────────

const MONO = "var(--quasar-font-mono)";

/** Bloque mono sobre `--surface-3`: padding `10px 12px` heredado verbatim (V7, única excepción). */
const blockStyle: React.CSSProperties = {
  maxHeight: "45vh",
  overflowY: "auto",
  padding: "10px 12px",
  borderRadius: "var(--radius-sm)",
  background: "var(--surface-3)",
};

const rowTextStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

const gutterStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  flexShrink: 0,
  color: "var(--ink-dim)",
  userSelect: "none",
};

/** Una línea vacía colapsaría a 0px: se le da cuerpo con un espacio duro. La línea ES vacía. */
function lineText(text: string): string {
  return text === "" ? " " : text;
}

function digitsOf(n: number): string {
  return `${String(Math.max(n, 1)).length}ch`;
}

function DiffBlock({ id, lines }: { id: string; lines: NumberedLine[] }) {
  const maxNo = lines.reduce((m, l) => Math.max(m, l.oldNo ?? 0, l.newNo ?? 0), 0);
  const width = digitsOf(maxNo);
  const withGutter = maxNo > 0;
  return (
    <div data-diff-block={id} style={blockStyle}>
      {lines.map((line, i) => (
        <div
          key={i}
          data-diff-line={line.tone}
          style={{
            display: "flex",
            gap: 4,
            fontFamily: MONO,
            fontSize: "12px",
            lineHeight: 1.5,
            color: colorOf(line.tone),
            background: backgroundOf(line.tone),
          }}
        >
          {withGutter ? (
            <span aria-hidden="true" style={gutterStyle}>
              <span data-diff-old={line.oldNo ?? ""} style={{ minWidth: width, textAlign: "right" }}>
                {line.oldNo ?? ""}
              </span>
              <span data-diff-new={line.newNo ?? ""} style={{ minWidth: width, textAlign: "right" }}>
                {line.newNo ?? ""}
              </span>
            </span>
          ) : null}
          <span style={rowTextStyle}>{lineText(line.text)}</span>
        </div>
      ))}
    </div>
  );
}

/** Contenido nuevo íntegro con números de línea (mismo tratamiento que `FileBlock` de HitlCard). */
function FullContentBlock({ id, content }: { id: string; content: string }) {
  const t = useT();
  const lines = splitLines(content);
  const width = digitsOf(lines.length);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={labelStyle}>{t("agent.diff.fullSection", { section: id })}</span>
      <div data-full-block={id} style={blockStyle}>
        {lines.map((line, i) => (
          <div
            key={i}
            data-full-line=""
            style={{ display: "flex", gap: 12, fontFamily: MONO, fontSize: "12px", lineHeight: 1.5 }}
          >
            <span
              aria-hidden="true"
              style={{ minWidth: width, flexShrink: 0, textAlign: "right", color: "var(--ink-dim)", userSelect: "none" }}
            >
              {i + 1}
            </span>
            <span style={{ ...rowTextStyle, color: "var(--ink-primary)" }}>{lineText(line)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SectionHeader({ section, lines }: { section: DiffSection; lines: NumberedLine[] }) {
  const t = useT();
  const idStyle: React.CSSProperties = { fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)" };
  if (section.status === "unchanged") {
    return (
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={idStyle}>{section.id}</span>
        <span style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-dim)" }}>{t("agent.diff.unchanged")}</span>
      </div>
    );
  }
  const added = section.added ?? lines.filter((l) => l.tone === "add").length;
  const removed = section.removed ?? lines.filter((l) => l.tone === "del").length;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span style={idStyle}>{section.id}</span>
      <span style={{ fontFamily: MONO, fontSize: "12px", color: "var(--success)" }}>{`+${added}`}</span>
      <span style={{ fontFamily: MONO, fontSize: "12px", color: "var(--error)" }}>{`−${removed}`}</span>
      {section.status === "added" ? <Badge tone="ok">{t("agent.diff.sectionAdded")}</Badge> : null}
      {section.status === "removed" ? <Badge tone="err">{t("agent.diff.sectionRemoved")}</Badge> : null}
    </div>
  );
}

export function DiffView({
  sections,
  baseLabel,
  nextLabel,
  mode,
  firstExecution = false,
  showFullContent = false,
  onUnreadable,
  bareSingleSection = false,
}: DiffViewProps) {
  const t = useT();

  // Forma defensiva: el payload viene de un agente vía backend y se tipa en tiempo de
  // compilación, pero lo que llega por el WS no está obligado a cumplirlo.
  const list: unknown = sections;
  const readable = Array.isArray(list) ? list.filter(isSection) : [];
  const unreadable = !Array.isArray(list) || list.length === 0 || readable.length !== list.length;

  useEffect(() => {
    if (unreadable) onUnreadable?.();
  }, [unreadable, onUnreadable]);

  const rows = readable.map((section) => ({ section, lines: numberLines(section.diff) }));
  const noLines = rows.every(({ section, lines }) => section.status === "unchanged" || lines.length === 0);
  const bare = bareSingleSection && rows.length === 1;
  const newModel = mode === "versions" && !baseLabel;

  let label: string | null = null;
  if (mode === "since_approval") label = t("agent.diff.sinceApproval");
  else if (baseLabel) label = t("agent.diff.byVersion", { base: baseLabel, next: nextLabel ?? "—" });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {label ? <span style={labelStyle}>{label}</span> : null}

      {unreadable ? <Notice tone="err">{t("agent.diff.unreadable")}</Notice> : null}

      {newModel ? <Notice tone="warn">{t("agent.diff.newModel")}</Notice> : null}

      {/* Primera ejecución manda sobre "sin cambios": sin aprobación previa NO hay contra qué
          comparar y el humano tiene que leerse el contenido entero. "Sin cambios" va en tono
          neutro: no es una buena noticia que celebrar, es un dato. */}
      {mode === "since_approval" && !unreadable && noLines ? (
        firstExecution ? (
          <Notice tone="warn">{t("agent.diff.firstExecution")}</Notice>
        ) : (
          <Notice tone="info">{t("agent.diff.noChanges")}</Notice>
        )
      ) : null}

      {rows.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Una fila por sección, en el orden del backend. Ninguna se omite: "ningún número no
              tocado cambia" sólo se comprueba si se ve qué se comparó. */}
          {rows.map(({ section, lines }, i) => {
            const withBlock = section.status !== "unchanged" && lines.length > 0;
            const withFull =
              showFullContent &&
              typeof section.fullContent === "string" &&
              section.fullContent.length > 0 &&
              (section.status === "changed" || section.status === "added");
            if (bare && !withBlock && !withFull) return null;
            return (
              <div key={`${section.id}-${i}`} data-diff-section={section.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {bare ? null : <SectionHeader section={section} lines={lines} />}
                {withBlock ? <DiffBlock id={section.id} lines={lines} /> : null}
                {withFull ? <FullContentBlock id={section.id} content={section.fullContent as string} /> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default DiffView;
