"use client";

// MLOverridesSection (02-UI-SPEC Screen 5, D-50) — configuración ML de la corrida.
//   - Defaults del Modelo de Dominio en READ-ONLY (procedencia del artefacto).
//   - Switch "Override en esta corrida (queda registrado)" → habilita
//     backend / K del ensemble / familia de surrogate. Los overrides quedan
//     registrados (D-50) — el copy "queda registrado" es exacto (checker gate).
// Colores solo vía variables CSS. Español.

import type { MLDefaults } from "@/lib/domainModels";
import type { DesignMLOverrides } from "@/lib/designers";

interface MLOverridesSectionProps {
  defaults: MLDefaults;
  enabled: boolean;
  overrides: DesignMLOverrides;
  onToggle: (enabled: boolean) => void;
  onChange: (o: DesignMLOverrides) => void;
}

const FAMILIES: Array<{ value: "deep_ensemble" | "automl"; label: string }> = [
  { value: "deep_ensemble", label: "Deep ensemble" },
  { value: "automl", label: "AutoML (FLAML)" },
];

const BACKENDS: Array<{ value: "core" | "physicsnemo"; label: string }> = [
  { value: "core", label: "Core" },
  { value: "physicsnemo", label: "PhysicsNeMo" },
];

export function MLOverridesSection({
  defaults,
  enabled,
  overrides,
  onToggle,
  onChange,
}: MLOverridesSectionProps) {
  const family = overrides.surrogate_family ?? defaults.surrogate_family;
  const backend = overrides.backend ?? defaults.backend;
  const k = overrides.ensemble_k ?? defaults.ensemble_k;

  return (
    <div className="flex flex-col gap-4">
      {/* Defaults del artefacto — read-only. */}
      <div
        className="rounded-md px-4 py-3 flex flex-col gap-2"
        style={{ background: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            textTransform: "uppercase",
            letterSpacing: "0.15em",
            color: "var(--ink-dim)",
          }}
        >
          Defaults del Modelo de Dominio
        </span>
        <div className="grid grid-cols-3 gap-3">
          <ReadonlyPill label="Familia" value={defaults.surrogate_family} />
          <ReadonlyPill label="K ensemble" value={String(defaults.ensemble_k)} />
          <ReadonlyPill label="Backend" value={defaults.backend} />
        </div>
      </div>

      {/* Switch de override — copy EXACTO "queda registrado" (D-50). */}
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        onClick={() => onToggle(!enabled)}
        className="flex items-center gap-3 text-left"
      >
        <span
          className="relative inline-flex flex-shrink-0 rounded-full transition-colors"
          style={{
            width: 38,
            height: 22,
            background: enabled ? "var(--electric)" : "var(--surface-3)",
            border: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <span
            className="absolute rounded-full transition-all"
            style={{
              width: 16,
              height: 16,
              top: 2,
              left: enabled ? 18 : 2,
              background: enabled ? "var(--surface-0)" : "var(--ink-dim)",
            }}
          />
        </span>
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            color: "var(--ink-primary)",
          }}
        >
          Override en esta corrida (queda registrado)
        </span>
      </button>

      {/* Controles de override (solo cuando está habilitado). */}
      {enabled && (
        <div className="grid grid-cols-3 gap-3">
          <SelectField
            label="Familia"
            value={family}
            options={FAMILIES}
            onChange={(v) => onChange({ ...overrides, surrogate_family: v as "deep_ensemble" | "automl" })}
          />
          <div className="flex flex-col gap-1.5">
            <label
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "13px",
                fontWeight: 600,
                color: "var(--ink-primary)",
              }}
            >
              K ensemble
            </label>
            <input
              type="number"
              min={1}
              value={k}
              onChange={(ev) =>
                onChange({ ...overrides, ensemble_k: Math.max(1, Math.round(Number(ev.target.value) || 1)) })
              }
              className="rounded-lg px-3 py-2 outline-none"
              style={{
                background: "var(--surface-3)",
                border: "1px solid var(--surface-3)",
                color: "var(--ink-primary)",
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
              }}
            />
          </div>
          <SelectField
            label="Backend"
            value={backend}
            options={BACKENDS}
            onChange={(v) => onChange({ ...overrides, backend: v as "core" | "physicsnemo" })}
          />
        </div>
      )}
    </div>
  );
}

function ReadonlyPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "12px",
          color: "var(--ink-dim)",
        }}
      >
        {label}
      </span>
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color: "var(--ink-muted)",
        }}
      >
        {value}
      </span>
    </div>
  );
}

function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "13px",
          fontWeight: 600,
          color: "var(--ink-primary)",
        }}
      >
        {label}
      </label>
      <select
        value={value}
        onChange={(ev) => onChange(ev.target.value as T)}
        className="rounded-lg px-3 py-2 outline-none"
        style={{
          background: "var(--surface-3)",
          border: "1px solid var(--surface-3)",
          color: "var(--ink-primary)",
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "13px",
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
