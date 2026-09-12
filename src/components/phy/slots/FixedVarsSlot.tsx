"use client";

// FixedVarsSlot (08-12, UI-SPEC §S2.2 `fixed_vars`) — diseño custom: variables
// de diseño CLAVADAS por el ingeniero; el optimizador busca sobre el resto.
// Extraído de `FixedVarsForm` (vista legacy de Phy-RP, retirada en 08-16) y
// generalizado: la lista de
// variables con `lo/hi` viene de `design_vars` de la familia activa (schema), el
// backend valida nombres y rechaza fijar el punto de operación.
//
// Reglas duras: una variable `operating_point: true` aparece DESHABILITADA con
// la razón "se fija con los campos del spec"; una `fixable: false` nunca se
// puede clavar. Copy: micro-label `variables clavadas` · `Badge ok` `{n}
// clavadas` · acción `Limpiar`.

import type { PhyDesignVar, PhySlot } from "@/lib/phyModels";
import { Badge, inputStyle, labelStyle, monoStyle } from "../ui";

function fmtBound(v: number): string {
  if (!Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e6)) return v.toExponential(2);
  return Number(v.toPrecision(3)).toString();
}

export function FixedVarsSlot({
  slot,
  designVars,
  value,
  onChange,
}: {
  slot: PhySlot;
  designVars: PhyDesignVar[];
  /** Valores clavados por nombre; una clave presente = variable clavada. */
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  const pinned = Object.keys(value).length;
  if (!designVars.length) return null;

  const setPinned = (name: string, on: boolean) => {
    const next = { ...value };
    if (on) next[name] = next[name] ?? "";
    else delete next[name];
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3 flex-wrap">
        <span style={labelStyle}>variables clavadas</span>
        {pinned > 0 ? <Badge tone="ok">{pinned} clavadas</Badge> : null}
        {pinned > 0 ? (
          <button
            type="button"
            onClick={() => onChange({})}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            style={{
              ...monoStyle,
              fontSize: "11px",
              background: "transparent",
              border: "none",
              color: "var(--ink-dim)",
              cursor: "pointer",
              textDecoration: "underline",
            }}
          >
            Limpiar
          </button>
        ) : null}
      </div>
      {slot.note ? (
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{slot.note}</span>
      ) : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {designVars.map((v) => {
          // Nunca se clava el punto de operación ni una variable no fijable.
          const fixable = v.fixable !== false && !v.operating_point;
          const isPinned = fixable && v.name in value;
          const reason = v.operating_point
            ? "se fija con los campos del spec"
            : !fixable
              ? "no se puede clavar"
              : null;
          return (
            <div
              key={v.name}
              className={`flex flex-col gap-1.5 rounded-lg p-3 ${fixable ? "" : "opacity-55"}`}
              style={{
                background: "var(--surface-0)",
                border: `1px solid ${isPinned ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
              }}
            >
              <label className="flex items-center gap-2" style={{ cursor: fixable ? "pointer" : "not-allowed" }}>
                <input
                  type="checkbox"
                  checked={isPinned}
                  disabled={!fixable}
                  onChange={(e) => setPinned(v.name, e.target.checked)}
                  aria-label={`clavar ${v.name}`}
                />
                <span style={{ ...labelStyle, textTransform: "none", letterSpacing: "0.04em" }}>
                  {v.name}
                </span>
                <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
                  {fmtBound(v.lo)} … {fmtBound(v.hi)}
                </span>
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={isPinned ? value[v.name] ?? "" : ""}
                disabled={!isPinned}
                min={v.lo}
                max={v.hi}
                step="any"
                placeholder={fixable ? `${fmtBound(v.lo)} … ${fmtBound(v.hi)}` : ""}
                onChange={(e) => onChange({ ...value, [v.name]: e.target.value })}
                style={{ ...inputStyle, opacity: isPinned ? 1 : 0.6 }}
              />
              {reason ? (
                <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{reason}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default FixedVarsSlot;
