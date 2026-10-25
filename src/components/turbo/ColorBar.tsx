"use client";

// ColorBar — the field's scale, in the DOM and not in WebGL.
//
// It uses the same LUT as the shader, so it can never fall out of sync with the viewer.
// And the labels ALWAYS carry a unit, even when the quantity is dimensionless (it's
// written as "—", never omitted: a bare number invites people to assume a percentage).
//
// The default extremes are p01/p99, not min/max: a single stagnation node crushes the
// whole scale and the field comes out as a single color. The real min/max is shown below,
// so it's clear the scale is being clipped, and by how much.

import { useMemo } from "react";
import { cssColor, type ColormapName } from "@/lib/turbo/colormaps";
import { Quantity } from "./Quantity";

export function ColorBar({
  colormap,
  label,
  unit,
  min,
  max,
  dataMin,
  dataMax,
}: {
  colormap: ColormapName;
  label: string;
  unit: string;
  min: number;
  max: number;
  dataMin?: number;
  dataMax?: number;
}) {
  const gradient = useMemo(() => {
    const stops: string[] = [];
    for (let i = 0; i <= 10; i++) {
      stops.push(`${cssColor(colormap, i / 10)} ${(i / 10) * 100}%`);
    }
    // Top to bottom: the maximum on top, as in any contour scale.
    return `linear-gradient(to top, ${stops.join(",")})`;
  }, [colormap]);

  const clipped =
    (dataMin !== undefined && dataMin < min) || (dataMax !== undefined && dataMax > max);

  return (
    <div className="flex items-stretch gap-3" style={{ height: 220 }}>
      <div
        aria-hidden="true"
        style={{
          width: 18, borderRadius: 4, background: gradient,
          border: "1px solid rgba(255,255,255,0.10)",
        }}
      />
      <div className="flex flex-col justify-between py-0.5">
        <Quantity value={max} unit={unit} className="text-xs" />
        <Quantity value={(min + max) / 2} unit={unit} className="text-xs" />
        <Quantity value={min} unit={unit} className="text-xs" />
      </div>
      <div className="flex flex-col justify-between">
        <span
          style={{
            fontSize: "var(--text-xs)", color: "var(--ink-muted)",
            maxWidth: 190, lineHeight: 1.35,
          }}
        >
          {label}
        </span>
        {clipped && (
          // That the scale is clipped gets SAID. Otherwise, a local out-of-range
          // maximum reads as if it sat at the end of the ramp.
          <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
            actual field{" "}
            <Quantity value={dataMin ?? null} unit={unit} decimals={3} /> …{" "}
            <Quantity value={dataMax ?? null} unit={unit} decimals={3} />
          </span>
        )}
      </div>
    </div>
  );
}

export default ColorBar;
