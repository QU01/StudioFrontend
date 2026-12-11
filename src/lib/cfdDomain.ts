// Dominio de un caso CFD (pantalla 1, contrato `cfd-mesh/1.1`): dirección del flujo por eje y
// ángulos, recinto alineado o girado, y etiquetado de sus caras. Sin React ni three.js: lo usan el
// inspector, el visor y el arnés de pruebas.
//
// La convención es la de `backend/app/services/meshing/worker/flowdir.py`, que es la que manda:
//   v = cos α cos β · a + sin β · (u × a) + sin α cos β · u
// con `a` el eje base y `u` el eje «arriba» (+z, o +y si el eje base es z). α > 0 inclina el flujo
// hacia arriba (ataque) y β > 0 hacia el lateral `u × a` (derrape). Cada cara del recinto es entrada
// si n·v < −cos 45°, salida si n·v > cos 45° y far-field en el resto.

import type { CfdMeshRequest, FlowAngles, FlowDirection, FlowDirectionSpec } from "./meshing";

export type Vec3 = [number, number, number];
export type EnclosureOrientation = "axis" | "flow";
export type FaceLabel = "inlet" | "outlet" | "farfield";
export type CfdEngine = "quasar" | "fluent";
export type FlowKind = "external" | "internal";

export const FLOW_AXES: FlowDirection[] = ["+x", "-x", "+y", "-y", "+z", "-z"];

/** Límite de los deslizadores de α y β (la petición admite hasta ±90°). */
export const ANGLE_LIMIT_DEG = 30;

/** Ángulo máximo que `cfd-solve/1.0` (Fluent) admite entre el flujo y el eje del recinto. */
export const FLUENT_MAX_ANGLE_DEG = 30;

export const LABEL_COS = Math.cos(Math.PI / 4);

export const AXIS_VEC: Record<FlowDirection, Vec3> = {
  "+x": [1, 0, 0],
  "-x": [-1, 0, 0],
  "+y": [0, 1, 0],
  "-y": [0, -1, 0],
  "+z": [0, 0, 1],
  "-z": [0, 0, -1],
};

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const add = (...vs: Vec3[]): Vec3 => vs.reduce<Vec3>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
export function normalize(a: Vec3): Vec3 {
  const n = Math.hypot(a[0], a[1], a[2]);
  return n > 1e-12 ? scale(a, 1 / n) : [1, 0, 0];
}
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function defaultUp(axis: FlowDirection): FlowDirection {
  return axis[1] === "z" ? "+y" : "+z";
}

/** Ejes que pueden ser «arriba» para un eje base: los cuatro perpendiculares. */
export function upCandidates(axis: FlowDirection): FlowDirection[] {
  return FLOW_AXES.filter((a) => a[1] !== axis[1]);
}

/** El «arriba» efectivo: el elegido si es perpendicular al eje base; si no, el de por defecto. */
export function upOf(axis: FlowDirection, up?: FlowDirection | null): FlowDirection {
  return up && up[1] !== axis[1] ? up : defaultUp(axis);
}

export function nearestAxis(v: Vec3): FlowDirection {
  const i = [0, 1, 2].reduce((best, k) => (Math.abs(v[k]) > Math.abs(v[best]) ? k : best), 0);
  return `${v[i] >= 0 ? "+" : "-"}${"xyz"[i]}` as FlowDirection;
}

/** Vector unitario del flujo para un eje base y los ángulos α (ataque, hacia «arriba») y β (derrape), en grados.
 *  Misma fórmula que `meshing/worker/flowdir.py`: v = cos α cos β · eje + sin β · (arriba × eje) + sin α cos β · arriba. */
export function flowVector(axis: FlowDirection, alphaDeg: number, betaDeg: number, up?: FlowDirection | null): Vec3 {
  const a = AXIS_VEC[axis];
  const u = AXIS_VEC[upOf(axis, up)];
  const s = cross(u, a);
  const al = rad(alphaDeg);
  const be = rad(betaDeg);
  return normalize(add(scale(a, Math.cos(al) * Math.cos(be)), scale(s, Math.sin(be)), scale(u, Math.sin(al) * Math.cos(be))));
}

export interface FlowState {
  axis: FlowDirection;
  alpha: number;
  beta: number;
  /** Hacia dónde inclina α (eje «arriba» del modelo); null/ausente ⇒ +z (+y si el eje base es z). */
  up?: FlowDirection | null;
}

/** Lo que viaja en la petición: el eje solo si no hay ángulos (válido también en `cfd-mesh/1.0`). */
export function flowSpec({ axis, alpha, beta, up }: FlowState): FlowDirectionSpec {
  if (alpha === 0 && beta === 0) return axis;
  const custom = up && up[1] !== axis[1] && up !== defaultUp(axis);
  return custom ? { axis, alpha_deg: alpha, beta_deg: beta, up } : { axis, alpha_deg: alpha, beta_deg: beta };
}

/** Estado de la interfaz desde cualquier forma de `flow_direction` (un vector se lee en ángulos). */
export function readFlow(spec: FlowDirectionSpec | null | undefined): FlowState {
  if (!spec) return { axis: "+x", alpha: 0, beta: 0 };
  if (typeof spec === "string") return { axis: spec, alpha: 0, beta: 0 };
  if (!Array.isArray(spec)) {
    const ang = spec as FlowAngles;
    return { axis: ang.axis ?? "+x", alpha: ang.alpha_deg ?? 0, beta: ang.beta_deg ?? 0, up: ang.up ?? null };
  }
  const v = normalize(spec as Vec3);
  const axis = nearestAxis(v);
  const a = AXIS_VEC[axis];
  const u = AXIS_VEC[defaultUp(axis)];
  const s = cross(u, a);
  const round = (x: number) => Math.round(x * 100) / 100;
  return { axis, alpha: round(deg(Math.atan2(dot(v, u), dot(v, a)))), beta: round(deg(Math.asin(Math.max(-1, Math.min(1, dot(v, s)))))) };
}

export function specVector(spec: FlowDirectionSpec | null | undefined): Vec3 {
  if (Array.isArray(spec)) return normalize(spec as Vec3);
  const f = readFlow(spec);
  return flowVector(f.axis, f.alpha, f.beta, f.up);
}

/** Ángulo (grados) entre el flujo y el eje base. */
export function inclinationDeg(v: Vec3, axis: FlowDirection): number {
  return deg(Math.acos(Math.max(-1, Math.min(1, dot(v, AXIS_VEC[axis])))));
}

/** Marco del recinto (filas e1, e2, e3; e1 aguas abajo), igual que `flowdir.enclosure_frame`. */
export function enclosureFrame(axis: FlowDirection, v: Vec3, orientation: EnclosureOrientation): [Vec3, Vec3, Vec3] {
  if (orientation === "axis") {
    const e1 = AXIS_VEC[axis];
    const i = "xyz".indexOf(axis[1]);
    const e2: Vec3 = [0, 0, 0];
    e2[(i + 1) % 3] = 1;
    return [e1, e2, cross(e1, e2)];
  }
  const e1 = normalize(v);
  let u = AXIS_VEC[defaultUp(nearestAxis(e1))];
  if (Math.abs(dot(e1, u)) > 0.95) u = AXIS_VEC["+y"];
  const e3 = normalize(add(u, scale(e1, -dot(u, e1))));
  return [e1, cross(e3, e1), e3];
}

export interface EnclosureMargins {
  upstream: number;
  downstream: number;
  lateral: number;
}

export interface EnclosureFace {
  /** Índices en `corners` (en orden de recorrido). */
  quad: [number, number, number, number];
  normal: Vec3;
  label: FaceLabel;
}

export interface EnclosureBox {
  frame: [Vec3, Vec3, Vec3];
  lo: Vec3;
  hi: Vec3;
  /** 8 esquinas en el mundo: x del marco más rápido, luego y, luego z. */
  corners: Vec3[];
  faces: EnclosureFace[];
  /** Longitud del recinto a lo largo del flujo y de cada lateral, en múltiplos de L. */
  lengthL: number;
}

export function labelByNormal(n: Vec3, v: Vec3): FaceLabel {
  const c = dot(n, v);
  return c < -LABEL_COS ? "inlet" : c > LABEL_COS ? "outlet" : "farfield";
}

/** Caja del cuerpo de lado L centrada en el origen: lo que se dibuja si aún no se ha medido el CAD. */
export const UNIT_BODY: number[] = [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5];

/**
 * Recinto para una caja de cuerpo `[xmin, ymin, zmin, xmax, ymax, zmax]` y su longitud L, como hace
 * el mallador (`flowdir.enclosure_bounds`): la caja del cuerpo proyectada en el marco más los márgenes.
 */
export function enclosureBox(
  bodyBox: number[],
  bodyLength: number,
  axis: FlowDirection,
  v: Vec3,
  orientation: EnclosureOrientation,
  m: EnclosureMargins,
): EnclosureBox {
  const frame = enclosureFrame(axis, v, orientation);
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const x of [bodyBox[0], bodyBox[3]])
    for (const y of [bodyBox[1], bodyBox[4]])
      for (const z of [bodyBox[2], bodyBox[5]])
        for (let k = 0; k < 3; k++) {
          const q = dot(frame[k], [x, y, z]);
          lo[k] = Math.min(lo[k], q);
          hi[k] = Math.max(hi[k], q);
        }
  const L = bodyLength;
  lo[0] -= m.upstream * L;
  hi[0] += m.downstream * L;
  for (const k of [1, 2]) {
    lo[k] -= m.lateral * L;
    hi[k] += m.lateral * L;
  }
  const corners: Vec3[] = [];
  for (const z of [lo[2], hi[2]])
    for (const y of [lo[1], hi[1]])
      for (const x of [lo[0], hi[0]]) corners.push(add(scale(frame[0], x), scale(frame[1], y), scale(frame[2], z)));
  // Caras de la caja del marco: −e1, +e1, −e2, +e2, −e3, +e3.
  const quads: [EnclosureFace["quad"], Vec3][] = [
    [[0, 2, 6, 4], scale(frame[0], -1)],
    [[1, 3, 7, 5], frame[0]],
    [[0, 1, 5, 4], scale(frame[1], -1)],
    [[2, 3, 7, 6], frame[1]],
    [[0, 1, 3, 2], scale(frame[2], -1)],
    [[4, 5, 7, 6], frame[2]],
  ];
  return {
    frame,
    lo,
    hi,
    corners,
    faces: quads.map(([quad, normal]) => ({ quad, normal, label: labelByNormal(normal, v) })),
    lengthL: L > 0 ? (hi[0] - lo[0]) / L : 0,
  };
}

export type DomainWarningCode = "inclined_axis_quasar" | "inclined_axis_fluent" | "fluent_over_limit" | "label_shift";

export interface DomainWarning {
  code: DomainWarningCode;
  tone: "info" | "warn" | "err";
  angle: number;
}

/**
 * Avisos de la pantalla 1. Con el recinto alineado y el flujo inclinado: con Quasar no hay límite
 * (el far-field característico lo admite); con Fluent conviene girar el recinto y, pasados 30°,
 * `cfd-solve/1.0` rechaza la corrida. Si el flujo inclinado cambia qué cara es la entrada, se avisa.
 */
export function domainWarnings(p: {
  kind: FlowKind;
  engine: CfdEngine;
  axis: FlowDirection;
  v: Vec3;
  orientation: EnclosureOrientation;
}): DomainWarning[] {
  if (p.kind !== "external" || p.orientation !== "axis") return [];
  const angle = Math.round(inclinationDeg(p.v, p.axis) * 10) / 10;
  if (angle < 0.05) return [];
  const out: DomainWarning[] = [];
  if (p.engine === "quasar") out.push({ code: "inclined_axis_quasar", tone: "info", angle });
  else out.push({ code: angle > FLUENT_MAX_ANGLE_DEG ? "fluent_over_limit" : "inclined_axis_fluent", tone: angle > FLUENT_MAX_ANGLE_DEG ? "err" : "warn", angle });
  if (angle >= 45) out.push({ code: "label_shift", tone: "warn", angle });
  return out;
}

/** Subtítulo del paso «Dominio»: «Externo · +X · α 6° · β −2°». */
export function domainSummary(kind: FlowKind, f: FlowState, labels: { external: string; internal: string }): string {
  if (kind === "internal") return labels.internal;
  const parts = [labels.external, f.axis.toUpperCase()];
  if (f.alpha) parts.push(`α ${fmtDeg(f.alpha)}${f.up && f.up !== defaultUp(f.axis) ? ` (↑${f.up.toUpperCase()})` : ""}`);
  if (f.beta) parts.push(`β ${fmtDeg(f.beta)}`);
  return parts.join(" · ");
}

export function fmtDeg(x: number): string {
  const r = Math.round(x * 10) / 10;
  return `${r < 0 ? "−" : ""}${Math.abs(r)}°`;
}

export function fmtVec(v: Vec3, digits = 3): string {
  return `(${v.map((x) => (Math.abs(x) < 5e-4 ? 0 : x).toFixed(digits).replace("-", "−")).join(", ")})`;
}

/** Dominio de la petición desde el estado del inspector; el contrato sube a 1.1 sólo si hace falta. */
export function applyDomain(
  req: CfdMeshRequest,
  p: { kind: FlowKind; flow: FlowState; orientation: EnclosureOrientation; margins: EnclosureMargins },
): CfdMeshRequest {
  const flow_direction = flowSpec(p.flow);
  const enclosure = { ...p.margins, orientation: p.orientation };
  // Una región por sólido sólo existe en el dominio interno (el contrato la rechaza en externo).
  const volume_regions = p.kind === "internal" ? req.volume_regions : undefined;
  return { ...req, contract: "cfd-mesh/1.1", domain: { ...req.domain, mode: p.kind, flow_direction, enclosure }, volume_regions,
    periodic: p.kind === "internal" ? req.periodic : undefined };
}

export const DEFAULT_MARGINS: EnclosureMargins = { upstream: 5, downstream: 10, lateral: 5 };

export interface CfdTemplate {
  id: "external_aero" | "external_bluff" | "internal_duct";
  kind: FlowKind;
  margins: EnclosureMargins;
}

/** Plantillas del caso (tarjeta al pie de la barra lateral). */
export const CFD_TEMPLATES: CfdTemplate[] = [
  { id: "external_aero", kind: "external", margins: DEFAULT_MARGINS },
  { id: "external_bluff", kind: "external", margins: { upstream: 5, downstream: 20, lateral: 8 } },
  { id: "internal_duct", kind: "internal", margins: DEFAULT_MARGINS },
];

export function matchTemplate(kind: FlowKind, m: EnclosureMargins | undefined): CfdTemplate | null {
  return (
    CFD_TEMPLATES.find(
      (tp) => tp.kind === kind && (kind === "internal" || (m && tp.margins.upstream === m.upstream && tp.margins.downstream === m.downstream && tp.margins.lateral === m.lateral)),
    ) ?? null
  );
}
