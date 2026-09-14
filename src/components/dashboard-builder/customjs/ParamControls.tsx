"use client";

// Controles auto-generados desde el esquema de parámetros de un widget CustomJS (DW-2).

import { paramValuesWithDefaults, type ParamSpec } from "../types";

const inputClass =
  "w-full bg-[#1a2030] border border-white/10 rounded-md px-2.5 py-1.5 text-[12px] text-white/80 focus:outline-none focus:border-[#007bff] transition-colors";

interface Props {
  params: ParamSpec[];
  values: Record<string, unknown>;
  onChange: (name: string, value: unknown) => void;
  /** Layout compacto (vista previa dentro del editor). */
  dense?: boolean;
}

export function ParamControls({ params, values, onChange, dense }: Props) {
  if (params.length === 0) {
    return (
      <p className="text-[11px] text-white/30 leading-snug">
        Este widget no declara parámetros. Añádelos en el editor (esquema JSON).
      </p>
    );
  }
  const current = paramValuesWithDefaults(params, values);

  return (
    <div className={dense ? "grid grid-cols-2 gap-x-3 gap-y-2" : "flex flex-col gap-2.5"}>
      {params.map((spec) => {
        const value = current[spec.name];
        const label = spec.label || spec.name;
        return (
          <div key={spec.name} className="flex flex-col gap-1" title={spec.description}>
            <label className="flex items-center justify-between text-[10px] text-white/40 uppercase tracking-wider font-bold">
              <span className="truncate">{label}</span>
              {(spec.type === "range" || spec.type === "number") && (
                <span className="font-mono normal-case tracking-normal text-white/50">{String(value)}</span>
              )}
            </label>
            {spec.type === "range" && (
              <input
                type="range"
                min={spec.min}
                max={spec.max}
                step={spec.step ?? "any"}
                value={Number(value)}
                onChange={(e) => onChange(spec.name, Number(e.target.value))}
                className="w-full accent-[var(--electric)]"
              />
            )}
            {spec.type === "number" && (
              <input
                type="number"
                min={spec.min}
                max={spec.max}
                step={spec.step ?? "any"}
                value={Number(value)}
                onChange={(e) => onChange(spec.name, e.target.value === "" ? 0 : Number(e.target.value))}
                className={inputClass}
              />
            )}
            {spec.type === "boolean" && (
              <label className="flex items-center gap-2 text-[12px] text-white/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(value)}
                  onChange={(e) => onChange(spec.name, e.target.checked)}
                  className="accent-[var(--electric)]"
                />
                {Boolean(value) ? "Sí" : "No"}
              </label>
            )}
            {spec.type === "string" && (
              <input
                type="text"
                value={String(value ?? "")}
                onChange={(e) => onChange(spec.name, e.target.value)}
                className={inputClass}
              />
            )}
            {spec.type === "select" && (
              <select
                value={String(value ?? "")}
                onChange={(e) => {
                  const raw = e.target.value;
                  const match = (spec.options ?? []).find((o) => String(o) === raw);
                  onChange(spec.name, match ?? raw);
                }}
                className={inputClass}
              >
                {(spec.options ?? []).map((o) => (
                  <option key={String(o)} value={String(o)}>
                    {String(o)}
                  </option>
                ))}
              </select>
            )}
            {spec.type === "color" && (
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#3aa0ff"}
                  onChange={(e) => onChange(spec.name, e.target.value)}
                  className="h-7 w-9 rounded border border-white/10 bg-transparent cursor-pointer"
                />
                <span className="font-mono text-[11px] text-white/50">{String(value)}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
