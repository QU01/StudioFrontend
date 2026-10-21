"use client";

/** Keep the default drawing identical to the private CAD mark. */
export function QuoMark({ size = 26, color = "var(--electric-bright)" }: { size?: number; color?: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-lg"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        background: "rgba(58,160,255,0.16)",
        color,
        fontFamily: "var(--quasar-font-display)",
        fontSize: `${Math.round(size * 0.42)}px`,
        fontWeight: 600,
        letterSpacing: "0.04em",
      }}
    >
      Q
    </span>
  );
}
