"use client";

// PlanConfirmCard (D-89) — el plan parseado que llega en `tool_confirmation` con
// `payload.plan` se muestra como ARTEFACTO TIPADO EDITABLE, no como prosa. Reusa
// `ValidationPanel` (D-40, errores {campo, regla, mensaje}) y genera campos al
// estilo de `RunForm` (D-39) desde `entradas`/valores del plan — CERO editor nuevo.
//
// El usuario edita los campos y "Confirmar y ejecutar" devuelve el payload
// (posiblemente editado) por el WS vía sendConfirmation(id, true, {plan}); las
// acciones tipadas son la verdad (AG-10). Tras resolver, la card queda colapsada
// en el historial con badge "Confirmado"/"Rechazado" (patrón del drawer actual).
//
// ── Las PREGUNTAS del plan ─────────────────────────────────────────────────────
// Un plan puede llegar en estado "pendiente_de_aclaraciones": el agente lo manda con sus
// `decisiones_solicitadas` —las decisiones que NO puede tomar solo— y su propia puerta de
// ejecución ("sólo después de respuestas"). La primera versión de esta card sólo sabía
// pintar los ESCALARES de primer nivel: las preguntas, que viajan en una lista de objetos,
// se caían por el suelo sin dejar rastro. El humano veía tres campos sueltos, confirmaba,
// y el agente recibía un "confirmado" sin ninguna de las respuestas que había pedido.
//
// Aquí las preguntas son campos de primera clase: se responden, bloquean la confirmación
// mientras queden sin responder, y viajan de vuelta en `plan.respuestas` como
// [{id, pregunta, respuesta}] para que el modelo pueda casarlas con lo que preguntó.
//
// Todo el contenido del plan lo escribió un modelo → texto React escapado, jamás markdown
// ni HTML (misma regla que T-05.1-11).

import { useMemo, useState } from "react";
import { CheckCircle, XCircle, ChevronDown, ChevronRight, HelpCircle } from "lucide-react";
import { ValidationPanel } from "@/components/designers/ValidationPanel";
import type { SpecEntrada, ValidationError } from "@/lib/designers";
import { useT } from "@/lib/i18n";
import {
  CampoEstructurado,
  Etiqueta,
  JsonPlegable,
  estaVacio,
  humanizarClave,
} from "./StructuredValue";

export type PlanConfirmStatus = "pending" | "confirmed" | "rejected";

interface PlanConfirmCardProps {
  /** id de la confirmación (function-call id) devuelto por el WS. */
  confirmId: string;
  /** payload.plan parseado por el backend (04-04). Forma tolerada, no confiada. */
  plan: Record<string, unknown>;
  status: PlanConfirmStatus;
  /** Round-trip D-89: devuelve el plan editado (approved=true) o rechaza (false). */
  onRespond: (approved: boolean, payload?: Record<string, unknown>) => void;
}

// Meta-claves del payload que NO son campos editables (se preservan tal cual).
const META_KEYS = new Set(["entradas", "inputs", "values", "errors", "designer", "spec"]);

// Claves donde un plan deja las decisiones que el agente NO puede tomar solo. Se aceptan
// varios nombres a propósito: el plan lo redacta un modelo y el nombre exacto varía entre
// turnos; perder las preguntas por no acertar con la clave es el fallo que esto arregla.
const CLAVES_PREGUNTAS = [
  "decisiones_solicitadas",
  "preguntas_abiertas",
  "preguntas",
  "aclaraciones_solicitadas",
  "ambiguedades_obligatorias",
];

/** Clave donde viajan las respuestas de vuelta (contrato de `confirm_design_plan`). */
const CLAVE_RESPUESTAS = "respuestas";

interface Pregunta {
  /** Estable dentro de la card: el `id` del plan, o su posición si no lo trae. */
  id: string;
  texto: string;
  /** Clave del plan de la que salió — se muestra para que se sepa qué se responde. */
  origen: string;
}

function textoDePregunta(item: unknown): string | null {
  if (typeof item === "string") return item.trim() || null;
  if (!item || typeof item !== "object") return null;
  const obj = item as Record<string, unknown>;
  for (const k of ["pregunta", "texto", "question", "descripcion", "detalle"]) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/** Extrae las preguntas del plan y las claves de las que salieron (para no repetirlas). */
function derivarPreguntas(plan: Record<string, unknown>): {
  preguntas: Pregunta[];
  claves: Set<string>;
} {
  const preguntas: Pregunta[] = [];
  const claves = new Set<string>();

  for (const clave of CLAVES_PREGUNTAS) {
    const valor = plan[clave];
    if (!Array.isArray(valor) || valor.length === 0) continue;
    let encontradas = 0;
    valor.forEach((item, i) => {
      const texto = textoDePregunta(item);
      if (!texto) return;
      const idCrudo =
        item && typeof item === "object" ? (item as Record<string, unknown>).id : undefined;
      const id = typeof idCrudo === "string" && idCrudo ? idCrudo : `${clave}.${i}`;
      preguntas.push({ id, texto, origen: clave });
      encontradas += 1;
    });
    // Sólo se consume la clave si de verdad se pudo leer como preguntas: si no, sigue
    // pintándose abajo como contexto en vez de desaparecer.
    if (encontradas === valor.length) claves.add(clave);
  }

  return { preguntas, claves };
}

function isScalarTipo(tipo: string): boolean {
  return tipo === "float" || tipo === "int";
}

/** Deriva la lista de campos editables del plan: preferir `entradas` tipadas
 *  (contrato SpecEntrada de RunForm); si no hay, exponer los escalares/strings
 *  de primer nivel del plan como campos genéricos. */
function deriveFields(plan: Record<string, unknown>): SpecEntrada[] {
  const entradas = plan.entradas;
  if (Array.isArray(entradas) && entradas.length > 0) {
    return entradas.filter(
      (e): e is SpecEntrada => Boolean(e) && typeof (e as SpecEntrada).nombre === "string",
    );
  }
  // Fallback genérico: cada escalar/string de primer nivel es un campo.
  const out: SpecEntrada[] = [];
  for (const [k, v] of Object.entries(plan)) {
    if (META_KEYS.has(k)) continue;
    if (typeof v === "number") out.push({ nombre: k, tipo: Number.isInteger(v) ? "int" : "float" });
    else if (typeof v === "string") out.push({ nombre: k, tipo: "str" });
  }
  return out;
}

/** Valor inicial de un campo: de `inputs`/`values` si existen, si no del propio plan. */
function initialValue(plan: Record<string, unknown>, nombre: string): string {
  const inputs = (plan.inputs ?? plan.values) as Record<string, unknown> | undefined;
  const raw = inputs && nombre in inputs ? inputs[nombre] : plan[nombre];
  if (raw == null) return "";
  return String(raw);
}

export function PlanConfirmCard({ plan, status, onRespond }: PlanConfirmCardProps) {
  const t = useT();
  const { preguntas, claves: clavesPregunta } = useMemo(() => derivarPreguntas(plan), [plan]);
  const fields = useMemo(() => deriveFields(plan), [plan]);
  const errors = useMemo<ValidationError[]>(() => {
    const e = plan.errors;
    return Array.isArray(e) ? (e as ValidationError[]) : [];
  }, [plan]);

  // El resto del plan —listas de modos, balances, verificación, prohibiciones…— es lo que
  // da sentido a lo que se está aprobando. Se pinta en sólo lectura: editable sólo es lo
  // que la card sabe reconstruir sin deformar el artefacto.
  const contexto = useMemo(() => {
    const editables = new Set(fields.map((f) => f.nombre));
    return Object.entries(plan).filter(
      ([k, v]) =>
        !META_KEYS.has(k) &&
        !clavesPregunta.has(k) &&
        !editables.has(k) &&
        k !== CLAVE_RESPUESTAS &&
        !estaVacio(v),
    );
  }, [plan, fields, clavesPregunta]);

  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of fields) init[f.nombre] = initialValue(plan, f.nombre);
    return init;
  });
  const [respuestas, setRespuestas] = useState<Record<string, string>>({});
  const [collapsed, setCollapsed] = useState(false);

  const resolved = status !== "pending";
  const sinResponder = preguntas.filter((p) => !(respuestas[p.id] ?? "").trim()).length;

  function buildEditedPlan(): Record<string, unknown> {
    // Reconstruye el payload con los valores editados, coaccionando escalares.
    const editedInputs: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = (values[f.nombre] ?? "").trim();
      if (raw === "") continue;
      editedInputs[f.nombre] = isScalarTipo(f.tipo) && !Number.isNaN(Number(raw)) ? Number(raw) : raw;
    }
    const hasEntradas = Array.isArray(plan.entradas) && plan.entradas.length > 0;
    // entradas tipadas → los valores van en `inputs`; genérico → al nivel del plan.
    const base = hasEntradas
      ? { ...plan, inputs: { ...(plan.inputs as object), ...editedInputs } }
      : { ...plan, ...editedInputs };

    if (preguntas.length === 0) return base;
    // Las respuestas viajan CON su pregunta, no como un mapa de ids sueltos: el modelo
    // tiene que poder casar cada respuesta con lo que preguntó aunque haya reescrito
    // los ids entre turnos.
    return {
      ...base,
      [CLAVE_RESPUESTAS]: preguntas.map((p) => ({
        id: p.id,
        pregunta: p.texto,
        respuesta: (respuestas[p.id] ?? "").trim(),
      })),
    };
  }

  // ── Estado resuelto: card colapsada con badge en el historial del stream. ──
  if (resolved) {
    const ok = status === "confirmed";
    return (
      <div
        style={{
          padding: "12px",
          borderRadius: "var(--radius-md)",
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.06)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        {ok ? (
          <CheckCircle size={14} style={{ color: "var(--success)" }} />
        ) : (
          <XCircle size={14} style={{ color: "var(--error)" }} />
        )}
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            textTransform: "uppercase",
            letterSpacing: "0.1em",
            color: "var(--ink-muted)",
          }}
        >
          {t("cards.plan.planLabel")}
        </span>
        <span style={{ flex: 1 }} />
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: ok ? "var(--success)" : "var(--error)",
          }}
        >
          {ok ? t("cards.plan.confirmed") : t("cards.plan.rejected")}
        </span>
      </div>
    );
  }

  // ── Estado pendiente: artefacto tipado editable (borde --warning sutil). ──
  return (
    <div
      style={{
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: "1px solid color-mix(in oklch, var(--warning) 45%, transparent)",
        overflow: "hidden",
      }}
    >
      <button
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        className="hitl-focusable"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          textAlign: "left",
          padding: "12px 14px",
          background: "color-mix(in oklch, var(--warning) 8%, transparent)",
          border: "none",
          cursor: "pointer",
        }}
      >
        {collapsed ? (
          <ChevronRight size={14} style={{ color: "var(--warning)" }} />
        ) : (
          <ChevronDown size={14} style={{ color: "var(--warning)" }} />
        )}
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "16px",
            fontWeight: 600,
            color: "var(--ink-primary)",
            lineHeight: 1.15,
          }}
        >
          {t("cards.plan.title")}
        </span>
        {/* Cuántas preguntas quedan, visible AUNQUE la card esté plegada: si no, plegarla
            esconde el único trabajo pendiente y el botón parece roto sin decir por qué. */}
        {preguntas.length > 0 && (
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              lineHeight: 1.5,
              color: sinResponder > 0 ? "var(--warning)" : "var(--success)",
            }}
          >
            {sinResponder > 0
              ? t("cards.plan.questionsUnanswered", { n: sinResponder, total: preguntas.length })
              : t("cards.plan.questionsAnswered", { total: preguntas.length })}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            textTransform: "uppercase",
            letterSpacing: "0.12em",
            color: "var(--warning)",
          }}
        >
          {t("cards.plan.pending")}
        </span>
      </button>

      {!collapsed && (
        <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: 14 }}>
          {errors.length > 0 && <ValidationPanel errors={errors} />}

          {/* ── Preguntas del agente: lo primero, porque son la puerta ── */}
          {preguntas.length > 0 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
                padding: "12px",
                borderRadius: "var(--radius-md)",
                background: "color-mix(in oklch, var(--warning) 8%, transparent)",
                border: "1px solid color-mix(in oklch, var(--warning) 30%, transparent)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <HelpCircle size={14} style={{ color: "var(--warning)", flexShrink: 0 }} />
                <span
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "14px",
                    fontWeight: 600,
                    color: "var(--ink-primary)",
                  }}
                >
                  {t("cards.plan.questionsHeading")}
                </span>
              </div>
              {preguntas.map((p) => (
                <PreguntaField
                  key={p.id}
                  pregunta={p}
                  value={respuestas[p.id] ?? ""}
                  onChange={(v) => setRespuestas((s) => ({ ...s, [p.id]: v }))}
                />
              ))}
            </div>
          )}

          {fields.length === 0 && preguntas.length === 0 && contexto.length === 0 ? (
            <p style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", color: "var(--ink-muted)", lineHeight: 1.5, margin: 0 }}>
              {t("cards.plan.noEditableFields")}
            </p>
          ) : (
            fields.map((f) => (
              <PlanField
                key={f.nombre}
                entrada={f}
                value={values[f.nombre] ?? ""}
                onChange={(v) => setValues((s) => ({ ...s, [f.nombre]: v }))}
              />
            ))
          )}

          {/* ── El resto del plan, en sólo lectura ── */}
          {contexto.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <Etiqueta>{t("cards.plan.restOfPlan")}</Etiqueta>
              {contexto.map(([k, v]) => (
                <CampoEstructurado key={k} etiqueta={humanizarClave(k)} value={v} />
              ))}
            </div>
          )}

          <JsonPlegable value={plan} label={t("cards.plan.viewFullPlan")} />

          <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
            {/* Único CTA electric visible en este momento (D-89). Deshabilitado mientras
                queden preguntas sin responder: confirmar sin ellas manda al agente un
                "adelante" que no contesta nada de lo que preguntó — la propia puerta de
                ejecución del plan dice que sólo después de las respuestas. */}
            <button
              onClick={() => onRespond(true, { plan: buildEditedPlan() })}
              disabled={sinResponder > 0}
              className="hitl-focusable"
              style={{
                flex: 1,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                padding: "9px 12px",
                borderRadius: "var(--radius-md)",
                border: "none",
                cursor: sinResponder > 0 ? "not-allowed" : "pointer",
                opacity: sinResponder > 0 ? 0.5 : 1,
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                fontWeight: 600,
                color: "#0A0E14",
                background: "var(--electric)",
                boxShadow: sinResponder > 0 ? "none" : "var(--glow-electric)",
              }}
            >
              <CheckCircle size={15} /> {t("cards.plan.confirmAndRun")}
            </button>
            {/* "Rechazar" ghost, texto --error. Siempre disponible: no responder también
                es una salida, y dejarla cerrada convertiría la card en una trampa. */}
            <button
              onClick={() => onRespond(false)}
              className="hitl-focusable"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                padding: "9px 14px",
                borderRadius: "var(--radius-md)",
                cursor: "pointer",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                fontWeight: 600,
                color: "var(--error)",
                background: "transparent",
                border: "1px solid color-mix(in oklch, var(--error) 40%, transparent)",
              }}
            >
              <XCircle size={15} /> {t("cards.plan.reject")}
            </button>
          </div>
          {sinResponder > 0 && (
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "13px",
                lineHeight: 1.5,
                color: "var(--ink-muted)",
              }}
            >
              {t("cards.plan.answerToConfirm", { n: sinResponder })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// ── Pregunta del plan: textarea con la pregunta ÍNTEGRA como label ────────────
function PreguntaField({
  pregunta,
  value,
  onChange,
}: {
  pregunta: Pregunta;
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useT();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label
        htmlFor={`pregunta-${pregunta.id}`}
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
          lineHeight: 1.5,
          color: "var(--ink-primary)",
        }}
      >
        {pregunta.texto}
      </label>
      <textarea
        id={`pregunta-${pregunta.id}`}
        value={value}
        rows={2}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("cards.plan.answerPlaceholder")}
        className="hitl-focusable"
        style={{
          borderRadius: "var(--radius-md)",
          padding: "8px 12px",
          background: "var(--surface-3)",
          border: "1px solid var(--surface-3)",
          color: "var(--ink-primary)",
          outline: "none",
          resize: "vertical",
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
          lineHeight: 1.5,
        }}
      />
      {/* El id viaja con la respuesta: es lo que permite al agente casar cada una con la
          decisión que pidió. Mono 11 --ink-dim, la excepción de metadatos. */}
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "11px",
          lineHeight: 1.5,
          color: "var(--ink-dim)",
        }}
      >
        {pregunta.id}
      </span>
    </div>
  );
}

// ── Campo tipado generado del plan (estilo FieldRow de RunForm) ──────────────
function PlanField({
  entrada,
  value,
  onChange,
}: {
  entrada: SpecEntrada;
  value: string;
  onChange: (v: string) => void;
}) {
  const scalar = isScalarTipo(entrada.tipo);
  const helper =
    entrada.min != null || entrada.max != null
      ? `min ${entrada.min ?? "—"} · max ${entrada.max ?? "—"}`
      : "";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
          fontWeight: 600,
          color: "var(--ink-primary)",
        }}
      >
        {humanizarClave(entrada.nombre)}
        {entrada.unidad ? (
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)", fontWeight: 400 }}>
            {entrada.unidad}
          </span>
        ) : null}
      </label>
      <input
        type={scalar ? "number" : "text"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="hitl-focusable"
        style={{
          borderRadius: "var(--radius-md)",
          padding: "8px 12px",
          background: "var(--surface-3)",
          border: "1px solid var(--surface-3)",
          color: "var(--ink-primary)",
          outline: "none",
          fontFamily: scalar ? "var(--quasar-font-mono)" : "var(--quasar-font-sans)",
          fontSize: scalar ? "12px" : "14px",
        }}
      />
      {helper ? (
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>{helper}</span>
      ) : null}
    </div>
  );
}

export default PlanConfirmCard;
