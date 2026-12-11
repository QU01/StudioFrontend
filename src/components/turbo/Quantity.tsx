// Quantity — an engineering quantity, ALWAYS in mono and ALWAYS with a unit.
//
// It's a hard rule of Quasar's UI-SPEC ("70 mm", never "70"), and in this app it's the
// difference between a datum and a loose number: an efficiency with no unit gets confused
// with a percentage, and a pressure with no unit gets confused between bar and pascals —
// which is exactly the trap the MEANGEN deck itself sets.
//
// Wrapping it in a component is the only thing that makes the rule enforce itself: whoever
// writes a new screen doesn't have to remember it.

import type { ReactNode } from "react";

/** Unit "-" or empty = dimensionless quantity; shown with no suffix but still in mono. */
export interface QuantityProps {
  value: number | null | undefined;
  unit?: string | null;
  /** Decimal digits. Defaults to 4, the precision MULTALL publishes with. */
  decimals?: number;
  /** Scientific notation (residuals, convergence limits). */
  exponential?: boolean;
  /** Text shown when the value doesn't exist. NEVER filled in with a zero. */
  absent?: string;
  className?: string;
  title?: string;
}

function format(value: number, decimals: number, exponential: boolean): string {
  if (!Number.isFinite(value)) return "NaN";
  if (exponential) return value.toExponential(Math.min(decimals, 6));
  const abs = Math.abs(value);
  // Outside these orders of magnitude, fixed notation is illegible: 0.0000001 and
  // 9725452 aren't readable at a glance, and the user compares figures by eye constantly.
  if (abs !== 0 && (abs < 1e-4 || abs >= 1e7)) return value.toExponential(3);
  return value.toFixed(decimals);
}

export function Quantity({
  value,
  unit,
  decimals = 4,
  exponential = false,
  absent = "—",
  className = "",
  title,
}: QuantityProps) {
  const dimensionless = !unit || unit === "-" || unit === "—";
  // Absent is NOT zero. The engine declares what's missing instead of filling it in, and
  // the UI has to show that difference or the engine's work is worthless.
  if (value === null || value === undefined) {
    return (
      <span
        className={className}
        style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
        title={title ?? "no data: the solver did not publish it"}
      >
        {absent}
      </span>
    );
  }
  return (
    <span
      className={className}
      style={{ fontFamily: "var(--quasar-font-mono)" }}
      title={title}
    >
      {format(value, decimals, exponential)}
      {dimensionless ? null : (
        <span style={{ color: "var(--ink-muted)" }}>{" "}{unit}</span>
      )}
    </span>
  );
}

/** Field label: 12px mono, uppercase, one of the four allowed sizes. */
export function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "var(--text-xs)",
        letterSpacing: "0.15em",
        textTransform: "uppercase",
        color: "var(--ink-dim)",
      }}
    >
      {children}
    </span>
  );
}

export default Quantity;
