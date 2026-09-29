"use client";

// Render legible de DATO ESTRUCTURADO desconocido (spec candidato, plan, resultado de
// una tool). El cockpit ya sabía pintar lo que conocía —veredicto, progreso, gráfico— y
// volcaba TODO lo demás como un `str(dict)` de Python en un <pre>: el spec de
// `compile_spec` aterrizaba como un muro de varios kilobytes con comillas simples que el
// ingeniero tenía que leer a ojo. Esto es lo que faltaba: un renderizador tolerante que
// no exige conocer las claves de antemano.
//
// Todo lo que entra aquí lo escribió un MODELO: se pinta como texto React escapado,
// nunca como markdown ni HTML (misma regla que T-05.1-11 para los adjuntos).
//
// Tipografía dentro del contrato de la casa: labels mono 11 uppercase --ink-dim
// (excepción de metadatos), texto sans 14, cantidades y booleanos mono 12.

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";

/** `criterios_exito` → "Criterios exito". Sin inventar acentos que no están en el dato. */
export function humanizarClave(clave: string): string {
  const limpia = clave.replace(/[_-]+/g, " ").trim();
  if (!limpia) return clave;
  return limpia.charAt(0).toUpperCase() + limpia.slice(1);
}

function esEscalar(v: unknown): v is string | number | boolean {
  return typeof v === "string" || typeof v === "number" || typeof v === "boolean";
}

/** Vacío honesto: `null`, `""`, `[]` y `{}` NO se pintan como "null" ni como una fila muda. */
export function estaVacio(v: unknown): boolean {
  if (v == null) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v as object).length === 0;
  return false;
}

/** Un objeto plano (todos sus valores escalares) se lee mejor en UNA línea. */
function resumenDeObjeto(obj: Record<string, unknown>): string | null {
  const partes: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (!esEscalar(v)) return null;
    partes.push(`${humanizarClave(k)}: ${String(v)}`);
  }
  return partes.length > 0 ? partes.join(" · ") : null;
}

export function Etiqueta({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "11px",
        lineHeight: 1.5,
        textTransform: "uppercase",
        letterSpacing: "0.12em",
        color: "var(--ink-dim)",
      }}
    >
      {children}
    </span>
  );
}

function Texto({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "14px",
        lineHeight: 1.5,
        color: "var(--ink-primary)",
        wordBreak: "break-word",
      }}
    >
      {children}
    </span>
  );
}

function Cantidad({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        lineHeight: 1.5,
        color: "var(--ink-primary)",
        wordBreak: "break-all",
      }}
    >
      {children}
    </span>
  );
}

// Un plan de diseño trae listas de 15-20 elementos; más de esto en UNA lista es ruido
// dentro del timeline. El corte se DICE (nunca se trunca en silencio: quien lee tiene
// que saber que hay más y dónde mirarlo — el JSON completo sigue plegado en la card).
const MAX_ITEMS = 24;
// Profundidad máxima antes de caer al JSON crudo. Un plan de 5 niveles anidados no se
// lee mejor por seguir indentando.
const MAX_PROFUNDIDAD = 3;

function JsonCrudo({ value }: { value: unknown }) {
  return (
    <pre
      style={{
        margin: 0,
        padding: "8px 12px",
        borderRadius: "var(--radius-sm)",
        background: "var(--surface-3)",
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        lineHeight: 1.5,
        color: "var(--ink-muted)",
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        overflowX: "auto",
      }}
    >
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** Valor de forma DESCONOCIDA pintado legible: escalar, lista, objeto o anidado. */
export function ValorEstructurado({
  value,
  profundidad = 0,
}: {
  value: unknown;
  profundidad?: number;
}) {
  const t = useT();
  if (estaVacio(value)) {
    return (
      <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-dim)" }}>
        —
      </span>
    );
  }

  if (typeof value === "string") return <Texto>{value}</Texto>;
  if (typeof value === "number" || typeof value === "boolean") {
    return <Cantidad>{String(value)}</Cantidad>;
  }

  if (profundidad >= MAX_PROFUNDIDAD) return <JsonCrudo value={value} />;

  if (Array.isArray(value)) {
    const visibles = value.slice(0, MAX_ITEMS);
    const restantes = value.length - visibles.length;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {visibles.map((item, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
            <span style={{ color: "var(--ink-dim)", fontFamily: "var(--quasar-font-mono)", fontSize: "12px", flexShrink: 0 }}>
              ·
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              {esEscalar(item) ? (
                <ValorEstructurado value={item} profundidad={profundidad + 1} />
              ) : item && typeof item === "object" && !Array.isArray(item) ? (
                <ObjetoEnLinea obj={item as Record<string, unknown>} profundidad={profundidad + 1} />
              ) : (
                <ValorEstructurado value={item} profundidad={profundidad + 1} />
              )}
            </div>
          </div>
        ))}
        {restantes > 0 && (
          <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-dim)" }}>
            {t("cards.artifacts.structured.moreItems", { n: restantes })}
          </span>
        )}
      </div>
    );
  }

  return <ObjetoEnBloque obj={value as Record<string, unknown>} profundidad={profundidad} />;
}

/** Objeto dentro de una lista: una línea si es plano, si no un bloque indentado. */
function ObjetoEnLinea({
  obj,
  profundidad,
}: {
  obj: Record<string, unknown>;
  profundidad: number;
}) {
  const resumen = resumenDeObjeto(obj);
  if (resumen) return <Texto>{resumen}</Texto>;
  return <ObjetoEnBloque obj={obj} profundidad={profundidad} />;
}

function ObjetoEnBloque({
  obj,
  profundidad,
}: {
  obj: Record<string, unknown>;
  profundidad: number;
}) {
  const entradas = Object.entries(obj).filter(([, v]) => !estaVacio(v));
  if (entradas.length === 0) {
    return (
      <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-dim)" }}>
        —
      </span>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        ...(profundidad > 0
          ? {
              paddingLeft: 10,
              borderLeft: "2px solid color-mix(in oklch, var(--ink-dim) 30%, transparent)",
            }
          : {}),
      }}
    >
      {entradas.map(([k, v]) => (
        <CampoEstructurado key={k} etiqueta={humanizarClave(k)} value={v} profundidad={profundidad + 1} />
      ))}
    </div>
  );
}

/** Fila etiqueta + valor. Es la unidad con la que se leen spec, plan y resultado. */
export function CampoEstructurado({
  etiqueta,
  value,
  profundidad = 0,
}: {
  etiqueta: string;
  value: unknown;
  profundidad?: number;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <Etiqueta>{etiqueta}</Etiqueta>
      <ValorEstructurado value={value} profundidad={profundidad} />
    </div>
  );
}

/** Sección plegable con el JSON íntegro — la auditoría de lo que se acaba de leer. */
export function JsonPlegable({ value, label }: { value: unknown; label: string }) {
  return (
    <details>
      <summary
        style={{
          cursor: "pointer",
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color: "var(--ink-muted)",
        }}
      >
        {label}
      </summary>
      <div style={{ marginTop: 6 }}>
        <JsonCrudo value={value} />
      </div>
    </details>
  );
}

/**
 * Parsea el `output` de un `tool_end` a dato estructurado, o `null` si es texto plano.
 *
 * El backend serializa los resultados no-string en JSON (`_serialize_tool_output`). Los
 * chats VIEJOS guardan el `str(dict)` de Python —comillas simples, `True`/`None`— que
 * `JSON.parse` no acepta: esos siguen cayendo al render de texto de siempre en vez de
 * romper la vista al reabrir un historial.
 */
export function parsearResultado(output: string): Record<string, unknown> | unknown[] | null {
  const texto = output?.trim();
  if (!texto) return null;
  if (!texto.startsWith("{") && !texto.startsWith("[")) return null;
  try {
    const parsed = JSON.parse(texto);
    if (parsed && typeof parsed === "object") return parsed as Record<string, unknown> | unknown[];
    return null;
  } catch {
    return null;
  }
}
