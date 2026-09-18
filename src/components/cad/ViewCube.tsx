"use client";

// ViewCube (09-28, rediseño del editor CAD; CAD-19) — cubo de orientación del visor 3D, en la
// esquina inferior derecha del lienzo. Es un cubo CSS 3D (seis `<button>` con `preserve-3d`)
// girado con la rotación INVERSA de la cámara, así que siempre enseña cómo está orientado el
// modelo sin un segundo contexto WebGL ni otro bucle de render. Cada cara es un botón real
// (Tab llega, `aria-label` con la vista) que pide a `CadViewer` una vista ortogonal alineada;
// «casa» vuelve a la isométrica encuadrada. Convención del visor: Z arriba (el plano XY es el
// suelo), X a la derecha, −Y es el frente. Texto vía `t` bajo `cad.viewer.cube.*` (D-162); cero
// hex (tokens) y sin estado sólo por color: cada cara lleva su etiqueta.

import type { CSSProperties } from "react";
import { Home } from "lucide-react";
import { useT } from "@/lib/i18n";

export type CubeView = "front" | "back" | "left" | "right" | "top" | "bottom";

/** Quaternion de la cámara `[x, y, z, w]` (three.js: rotación cámara → mundo). */
export type Quat = [number, number, number, number];

export interface ViewCubeProps {
  quaternion: Quat;
  onView: (view: CubeView) => void;
  onHome: () => void;
  size?: number;
}

/**
 * `matrix3d` CSS que orienta el cubo como lo ve la cámara: la INVERSA de la rotación de la
 * cámara (mundo → cámara), conjugada con el cambio de base three ⇄ CSS (CSS tiene +y hacia
 * ABAJO), que niega los términos cruzados de y. Columna-mayor, como exige `matrix3d`.
 */
export function cubeMatrix([x, y, z, w]: Quat): string {
  // Rotación mundo→cámara = inversa (conjugado) del quaternion de la cámara.
  const qx = -x;
  const qy = -y;
  const qz = -z;
  const qw = w;
  const xx = qx * qx;
  const yy = qy * qy;
  const zz = qz * qz;
  const xy = qx * qy;
  const xz = qx * qz;
  const yz = qy * qz;
  const wx = qw * qx;
  const wy = qw * qy;
  const wz = qw * qz;
  // Matriz 3×3 (fila-mayor) de la rotación.
  const m = [
    [1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy)],
    [2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx)],
    [2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy)],
  ];
  // Conjugación con S = diag(1, −1, 1): niega m[0][1], m[1][0], m[1][2], m[2][1].
  m[0][1] = -m[0][1];
  m[1][0] = -m[1][0];
  m[1][2] = -m[1][2];
  m[2][1] = -m[2][1];
  const f = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v).toFixed(6);
  // matrix3d(a1, b1, c1, d1, a2, …): columnas.
  return `matrix3d(${f(m[0][0])}, ${f(m[1][0])}, ${f(m[2][0])}, 0, ${f(m[0][1])}, ${f(m[1][1])}, ${f(m[2][1])}, 0, ${f(m[0][2])}, ${f(m[1][2])}, ${f(m[2][2])}, 0, 0, 0, 0, 1)`;
}

/** Caras: rotación CSS que orienta el frente de la cara hacia el eje del MUNDO (three, Z arriba). */
const FACES: Array<{ view: CubeView; rotate: string; key: string }> = [
  { view: "top", rotate: "rotateX(0deg)", key: "top" }, // +Z (CSS +z)
  { view: "bottom", rotate: "rotateY(180deg)", key: "bottom" }, // −Z
  { view: "right", rotate: "rotateY(90deg)", key: "right" }, // +X
  { view: "left", rotate: "rotateY(-90deg)", key: "left" }, // −X
  { view: "back", rotate: "rotateX(90deg)", key: "back" }, // +Y (CSS −y)
  { view: "front", rotate: "rotateX(-90deg)", key: "front" }, // −Y (CSS +y)
];

const faceBase: CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "9px",
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "var(--ink-muted)",
  background: "color-mix(in oklch, var(--surface-2) 92%, transparent)",
  border: "1px solid rgba(255,255,255,0.28)",
  backfaceVisibility: "hidden",
  cursor: "pointer",
  padding: 0,
};

export function ViewCube({ quaternion, onView, onHome, size = 132 }: ViewCubeProps) {
  const t = useT();
  const edge = Math.round(size * 0.42);
  const half = edge / 2;
  return (
    <div
      role="group"
      aria-label={t("cad.viewer.cube.label")}
      className="relative flex flex-col items-center"
      style={{ width: `${size}px`, height: `${size}px`, borderRadius: "12px", background: "rgba(24,29,35,0.55)", border: "1px solid rgba(255,255,255,0.08)" }}
    >
      <div
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", perspective: "none" }}
      >
        <div
          style={{
            width: `${edge}px`,
            height: `${edge}px`,
            transformStyle: "preserve-3d",
            transform: cubeMatrix(quaternion),
            position: "relative",
          }}
        >
          {FACES.map((f) => (
            <button
              key={f.key}
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => onView(f.view)}
              className="transition-colors hover:bg-[color-mix(in_oklch,var(--electric)_35%,transparent)] hover:text-[var(--ink-primary)]"
              style={{ ...faceBase, transform: `${f.rotate} translateZ(${half}px)` }}
            >
              {t(`cad.viewer.cube.${f.key}`)}
            </button>
          ))}
        </div>
      </div>
      {/* Botones accesibles (lista lineal, fuera del 3D) — la misma acción que las caras. */}
      <div className="sr-only">
        {FACES.map((f) => (
          <button key={`a11y-${f.key}`} type="button" onClick={() => onView(f.view)}>
            {t(`cad.viewer.cube.${f.key}`)}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onHome}
        aria-label={t("cad.viewer.cube.home")}
        title={t("cad.viewer.cube.home")}
        className="absolute flex items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        style={{ right: "6px", top: "6px", width: "24px", height: "24px", background: "rgba(10,14,20,0.6)", border: "1px solid rgba(255,255,255,0.12)", color: "var(--ink-muted)", padding: 0 }}
      >
        <Home size={13} aria-hidden="true" />
      </button>
      <span
        className="absolute"
        style={{ left: "8px", bottom: "6px", fontFamily: "var(--quasar-font-mono)", fontSize: "9px", color: "var(--ink-dim)", letterSpacing: "0.04em" }}
      >
        {t("cad.viewer.cube.hint")}
      </span>
    </div>
  );
}

export default ViewCube;
