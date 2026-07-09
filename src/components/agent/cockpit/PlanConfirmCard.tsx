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

import { useMemo, useState } from "react";
import { CheckCircle, XCircle, ChevronDown, ChevronRight } from "lucide-react";
import { ValidationPanel } from "@/components/designers/ValidationPanel";
import type { SpecEntrada, ValidationError } from "@/lib/designers";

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

export function PlanConfirmCard({ confirmId, plan, status, onRespond }: PlanConfirmCardProps) {
  const fields = useMemo(() => deriveFields(plan), [plan]);
  const errors = useMemo<ValidationError[]>(() => {
    const e = plan.errors;
    return Array.isArray(e) ? (e as ValidationError[]) : [];
  }, [plan]);

  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of fields) init[f.nombre] = initialValue(plan, f.nombre);
    return init;
  });
  const [collapsed, setCollapsed] = useState(false);

  const resolved = status !== "pending";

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
    return hasEntradas
      ? { ...plan, inputs: { ...(plan.inputs as object), ...editedInputs } }
      : { ...plan, ...editedInputs };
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
          Plan
        </span>
        <span style={{ flex: 1 }} />
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: ok ? "var(--success)" : "var(--error)",
          }}
        >
          {ok ? "Confirmado" : "Rechazado"}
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
          Plan a confirmar
        </span>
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
          pendiente
        </span>
      </button>

      {!collapsed && (
        <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: 14 }}>
          {errors.length > 0 && <ValidationPanel errors={errors} />}

          {fields.length === 0 ? (
            <p style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", color: "var(--ink-muted)", lineHeight: 1.5, margin: 0 }}>
              El plan no declara campos editables. Revisa la propuesta y confirma para ejecutar.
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

          <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
            {/* Único CTA electric visible en este momento (D-89). */}
            <button
              onClick={() => onRespond(true, buildEditedPlan())}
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
                cursor: "pointer",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                fontWeight: 600,
                color: "#0A0E14",
                background: "var(--electric)",
                boxShadow: "var(--glow-electric)",
              }}
            >
              <CheckCircle size={15} /> Confirmar y ejecutar
            </button>
            {/* "Rechazar" ghost, texto --error. */}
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
              <XCircle size={15} /> Rechazar
            </button>
          </div>
        </div>
      )}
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
        {entrada.nombre}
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
