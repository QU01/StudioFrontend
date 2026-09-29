"use client";

// RegistrationFindings (11-32; 11-UI-SPEC §S2.6, §S3.5, §S4.3; D-208, D-205, C-10, C-11; ARN-24..ARN-26)
// — los hallazgos de las puertas del registro, COMPARTIDOS por la tarjeta de `domain_model_edit`,
// la de `cad_script_edit` y la revisión antes de publicar del editor de modelos de dominio.
//
//   · Datos personales (D-208) — BLOQUEA: `Notice err` + filas `{ruta} · {tipo} · {enmascarado}`.
//     Sólo se pinta `masked`, el valor que el backend ya enmascaró (C-10): aunque un payload trajera
//     el valor completo en otra clave, aquí no se lee. Mostrarlo lo re-propagaría en capturas.
//   · Números sin fuente (D-205, ARN-26) — BLOQUEA: `Notice err` + filas `{ruta} = {valor} {unidad}`.
//   · Metadatos inválidos (11-21: también bloquean) — `Notice err` + el error literal del backend.
//     El UI-SPEC no lo enumera, pero sin este bloque una tarjeta bloqueada sólo por metadatos diría
//     «corrige los hallazgos de arriba» sin ningún hallazgo arriba.
//   · Supuestos declarados (C-11) — INFORMA: `Notice warn` + filas `{ruta} = {valor} {unidad} · {texto}`.
//
// Sin hallazgos (o con un payload ilegible) no se renderiza nada. Todo es texto React escapado.

import type { ReactNode } from "react";

import { Notice } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";

// ── Contrato de datos (11-21 `edit_preview.findings`, 11-29 `{pii}`) ────────────────────

export interface PiiFindingRow {
  path: string;
  kind: string;
  masked: string;
}

export interface NumberFindingRow {
  path: string;
  value: string;
  unit: string | null;
}

export interface AssumptionFindingRow extends NumberFindingRow {
  text: string;
}

export interface RegistrationFindingsData {
  pii: PiiFindingRow[];
  unsourced: NumberFindingRow[];
  assumptions: AssumptionFindingRow[];
  metadataErrors: string[];
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function records(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.map(asRecord).filter((r): r is Record<string, unknown> => r !== null) : [];
}

/** El valor tal cual lo manda el backend: un número se muestra exacto, sin redondear. */
function rawValue(v: unknown): string {
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return String(v);
  if (v === null || v === undefined) return "—";
  return JSON.stringify(v);
}

function unitOf(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

/** Lectura DEFENSIVA de `findings` (llega como `unknown` del WS o del REST). */
export function parseFindings(raw: unknown): RegistrationFindingsData {
  const r = asRecord(raw);
  if (!r) return { pii: [], unsourced: [], assumptions: [], metadataErrors: [] };
  return {
    pii: records(r.pii).map((p) => ({
      path: typeof p.path === "string" ? p.path : "—",
      kind: typeof p.kind === "string" ? p.kind : "other",
      // Sólo `masked`. Sin él, la máscara genérica: nunca se busca el dato en otra clave.
      masked: typeof p.masked === "string" && p.masked ? p.masked : "•••",
    })),
    unsourced: records(r.unsourced).map((u) => ({
      path: typeof u.path === "string" ? u.path : "—",
      value: rawValue(u.value),
      unit: unitOf(u.unit),
    })),
    assumptions: records(r.assumptions).map((a) => ({
      path: typeof a.path === "string" ? a.path : "—",
      value: rawValue(a.value),
      unit: unitOf(a.unit),
      text: typeof a.text === "string" ? a.text : "",
    })),
    metadataErrors: Array.isArray(r.metadata_errors)
      ? r.metadata_errors.filter((e): e is string => typeof e === "string")
      : [],
  };
}

/** Hay algo que pintar. */
export function hasFindings(f: RegistrationFindingsData): boolean {
  return f.pii.length + f.unsourced.length + f.assumptions.length + f.metadataErrors.length > 0;
}

/** Hay hallazgos que BLOQUEAN el registro (los supuestos sólo informan, C-11). */
export function hasBlockingFindings(f: RegistrationFindingsData): boolean {
  return f.pii.length + f.unsourced.length + f.metadataErrors.length > 0;
}

function kindLabel(kind: string, t: Translate): string {
  if (kind === "email") return t("agent.findings.kindEmail");
  if (kind === "phone") return t("agent.findings.kindPhone");
  return t("agent.findings.kindOther");
}

function withUnit(value: string, unit: string | null): string {
  return unit ? `${value} ${unit}` : value;
}

// ── Presentación ────────────────────────────────────────────────────────────────────────

const MONO = "var(--quasar-font-mono)";
const SANS = "var(--quasar-font-sans)";

function Block({ tone, title, body, rows }: { tone: "err" | "warn"; title: string; body: string; rows: string[] }) {
  return (
    <Notice tone={tone}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, whiteSpace: "normal" }}>
        <span style={{ fontFamily: SANS, fontSize: "14px", fontWeight: 600, lineHeight: 1.5 }}>{title}</span>
        <span style={{ fontFamily: SANS, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{body}</span>
        <div data-findings-rows="" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {rows.map((row, i) => (
            <span
              key={i}
              style={{
                fontFamily: MONO,
                fontSize: "12px",
                lineHeight: 1.5,
                color: "var(--ink-primary)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {row}
            </span>
          ))}
        </div>
      </div>
    </Notice>
  );
}

export interface RegistrationFindingsProps {
  /** `findings` crudo del payload (11-21/11-26/11-29) o ya leído con `parseFindings`. */
  findings: unknown;
}

export function RegistrationFindings({ findings }: RegistrationFindingsProps): ReactNode {
  const t = useT();
  const f = parseFindings(findings);
  if (!hasFindings(f)) return null;
  return (
    <div data-registration-findings="" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {f.pii.length > 0 ? (
        <Block
          tone="err"
          title={t("agent.findings.piiTitle")}
          body={t("agent.findings.piiBody")}
          rows={f.pii.map((p) => `${p.path} · ${kindLabel(p.kind, t)} · ${p.masked}`)}
        />
      ) : null}
      {f.unsourced.length > 0 ? (
        <Block
          tone="err"
          title={t("agent.findings.lintTitle", { n: f.unsourced.length })}
          body={t("agent.findings.lintBody")}
          rows={f.unsourced.map((u) => `${u.path} = ${withUnit(u.value, u.unit)}`)}
        />
      ) : null}
      {f.metadataErrors.length > 0 ? (
        <Block
          tone="err"
          title={t("agent.findings.metadataTitle", { n: f.metadataErrors.length })}
          body={t("agent.findings.metadataBody")}
          rows={f.metadataErrors}
        />
      ) : null}
      {f.assumptions.length > 0 ? (
        <Block
          tone="warn"
          title={t("agent.findings.assumptionsTitle", { n: f.assumptions.length })}
          body={t("agent.findings.assumptionsBody")}
          rows={f.assumptions.map((a) => `${a.path} = ${withUnit(a.value, a.unit)}${a.text ? ` · ${a.text}` : ""}`)}
        />
      ) : null}
    </div>
  );
}

export default RegistrationFindings;
