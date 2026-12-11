"use client";

// CadIcon (CV-1) — pinta un icono del juego `lib/cadIcons` por el nombre que manda el schema.
// 20 px con trazo 1,5 (cinta, barra de navegación) o 14 px con trazo 1,6 (filas, chips). Un
// nombre desconocido pinta el genérico y lo avisa una vez en consola de desarrollo; nunca rompe.

import { iconShapes, CAD_ICONS } from "@/lib/cadIcons";

const warned = new Set<string>();

export function CadIcon({ name, size = 14, className, style }: { name: string; size?: 14 | 20 | 16 | 18; className?: string; style?: React.CSSProperties }) {
  let shapes = iconShapes(name);
  if (!shapes) {
    if (process.env.NODE_ENV !== "production" && !warned.has(name)) {
      warned.add(name);
      console.warn(`[cad] icono desconocido en el catálogo: ${name}`);
    }
    shapes = CAD_ICONS.generic;
  }
  const stroke = size >= 18 ? 1.5 : 1.6;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
      style={{ flex: "none", fill: "none", stroke: "currentColor", strokeWidth: stroke, strokeLinecap: "round", strokeLinejoin: "round", ...style }}
    >
      {shapes.map((s, i) =>
        s.tag === "path" ? (
          <path key={i} d={s.d} style={s.dashed ? { strokeDasharray: "2 2.5" } : undefined} />
        ) : s.tag === "circle" ? (
          <circle key={i} cx={s.cx} cy={s.cy} r={s.r} style={s.dashed ? { strokeDasharray: "2 2.5" } : undefined} />
        ) : (
          <ellipse key={i} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} />
        ),
      )}
    </svg>
  );
}
