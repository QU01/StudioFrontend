// Rotación del caso CFD nativo (fase 19, pantalla 12 «Rotor (MRF)», `.planning/cfd/CFD-19-DESIGN.md`).
//
// Lógica pura, sin React (la prueba el arnés): formulario del bloque «Rotación», derivados en vivo
// (Ω, n, velocidad y Mach de punta, J), avisos y bloqueos, y la traducción al `system`
// (`cfd-system/1.0`) que entiende el backend, con el camino inverso para reabrir una corrida.
//
// Convenios (los del backend, `rotation.py`): marco `rotor` con eje unitario y Ω por la regla de la
// mano derecha; MRF en velocidad absoluta y rotor congelado; Q es el par del eje sobre +eje y
// P = Ω·Q, positiva si el rotor absorbe potencia.

import type { BoundarySpec, CfdSystemSpec, FluidSpec, MeshZone, Vec3 } from "./cfdNative";

export type RotationMode = "wall" | "mrf";
/** Movimiento de una pared: la del rotor, fija, o (sólo MRF) la de su región. */
export type WallMotion = "rotor" | "absolute" | "region";

export interface CellZoneInfo {
  name: string;
  kind: "fluid" | "solid";
  cells?: number | null;
}

export interface RotationForm {
  mode: RotationMode;
  axis: Vec3;
  origin: Vec3;
  rpm: number;
  /** MRF: zonas de celda que giran; las demás forman la región fija. */
  rotatingCellZones: string[];
  /** Paredes con movimiento explícito; las ausentes toman el de su región (MRF) o quedan fijas (R1). */
  walls: Record<string, WallMotion>;
  /** Paredes que forman el rotor (empuje, par y potencia). */
  rotorZones: string[];
  diameter: number | null;
  thrustDirection: Vec3 | null;
}

export const FRAME_ID = "rotor";
export const AXIS_PRESETS: Record<string, Vec3> = {
  "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1],
};
export const TIP_MACH_WARN = 0.8;

export function defaultRotation(mode: RotationMode = "mrf"): RotationForm {
  return { mode, axis: [1, 0, 0], origin: [0, 0, 0], rpm: 3000, rotatingCellZones: [], walls: {}, rotorZones: [], diameter: null, thrustDirection: null };
}

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const norm = (v: readonly number[]) => Math.hypot(v[0], v[1], v[2]);

export function unitAxis(axis: Vec3): Vec3 | null {
  const n = norm(axis);
  return axis.every(finite) && n > 1e-12 ? [axis[0] / n, axis[1] / n, axis[2] / n] : null;
}

/** Nombre de la pastilla del eje si coincide con un eje del sistema, o null (vector propio). */
export function axisPreset(axis: Vec3): string | null {
  const u = unitAxis(axis);
  if (!u) return null;
  return Object.entries(AXIS_PRESETS).find(([, v]) => v.every((c, i) => Math.abs(c - u[i]) < 1e-12))?.[0] ?? null;
}

export const isWallZone = (z: MeshZone) => z.kind === "wall" || z.kind === "patch";

export interface RotationDerived {
  omega: number;
  /** rev/s */
  n: number;
  tipSpeed: number | null;
  tipMach: number | null;
  /** J = V/(nD); null sin D, sin giro o en estático. */
  advance: number | null;
  static: boolean;
}

export function rotationDerived(rot: RotationForm, speed: number, sound: number): RotationDerived {
  const omega = (rot.rpm * 2 * Math.PI) / 60;
  const n = rot.rpm / 60;
  const D = rot.diameter && rot.diameter > 0 ? rot.diameter : null;
  const tipSpeed = D ? (Math.abs(omega) * D) / 2 : null;
  const stat = !(speed > 1e-12);
  return {
    omega,
    n,
    tipSpeed,
    tipMach: tipSpeed !== null && sound > 0 ? Math.hypot(tipSpeed, speed) / sound : null,
    advance: D && Math.abs(n) > 0 && !stat ? speed / (Math.abs(n) * D) : null,
    static: stat,
  };
}

export interface RotationNotice {
  key: string;
  vars?: Record<string, string>;
}

/** Bloqueos: lo que el contrato rechazaría (o el motor no hace). */
export function rotationIssues(rot: RotationForm, zones: MeshZone[], cellZones: CellZoneInfo[], engine: "quasar" | "fluent"): RotationNotice[] {
  const out: RotationNotice[] = [];
  if (engine === "fluent") out.push({ key: "cad.cfd.rotation.issue.fluent" });
  if (!unitAxis(rot.axis)) out.push({ key: "cad.cfd.rotation.issue.axis" });
  if (!rot.origin.every(finite)) out.push({ key: "cad.cfd.rotation.issue.origin" });
  if (!finite(rot.rpm)) out.push({ key: "cad.cfd.rotation.issue.rpm" });
  if (rot.diameter !== null && (!finite(rot.diameter) || !(rot.diameter > 0))) out.push({ key: "cad.cfd.rotation.issue.diameter" });
  if (rot.thrustDirection && !unitAxis(rot.thrustDirection)) out.push({ key: "cad.cfd.rotation.issue.thrust" });
  const walls = new Set(zones.filter(isWallZone).map((z) => z.name));
  for (const z of rot.rotorZones) if (!walls.has(z)) out.push({ key: "cad.cfd.rotation.issue.rotorZone", vars: { zone: z } });
  for (const z of Object.keys(rot.walls)) if (!walls.has(z)) out.push({ key: "cad.cfd.rotation.issue.rotorZone", vars: { zone: z } });
  if (rot.mode === "mrf") {
    const known = new Set(cellZones.map((c) => c.name));
    const picked = rot.rotatingCellZones.filter((z) => known.has(z));
    if (cellZones.length < 1) out.push({ key: "cad.cfd.rotation.issue.noCellZones" });
    else if (picked.length === 0) out.push({ key: "cad.cfd.rotation.issue.noRotatingZone" });
    if (cellZones.some((c) => c.kind === "solid")) out.push({ key: "cad.cfd.rotation.issue.solid" });
  }
  return out;
}

/** Avisos (no bloquean). */
export function rotationWarnings(rot: RotationForm, d: RotationDerived, physics: string, cellZones: CellZoneInfo[]): RotationNotice[] {
  const out: RotationNotice[] = [];
  if (physics === "sa") out.push({ key: "cad.cfd.rotation.warn.sa" });
  if (d.tipMach !== null && d.tipMach > TIP_MACH_WARN) out.push({ key: "cad.cfd.rotation.warn.tipMach", vars: { mach: d.tipMach.toPrecision(3) } });
  if (rot.rpm === 0) out.push({ key: "cad.cfd.rotation.warn.zeroRpm" });
  if (rot.mode === "mrf" && cellZones.length === 1) out.push({ key: "cad.cfd.rotation.warn.singleRegion" });
  if (rot.mode === "mrf" && cellZones.length > 1 && rot.rotatingCellZones.length === cellZones.length) {
    out.push({ key: "cad.cfd.rotation.warn.allRotating" });
  }
  if (rot.rotorZones.length === 0) out.push({ key: "cad.cfd.rotation.warn.noRotor" });
  return out;
}

/** Movimiento efectivo de una pared (lo que la tabla de zonas enseña). */
export function wallMotion(rot: RotationForm, zone: string): WallMotion {
  return rot.walls[zone] ?? (rot.mode === "mrf" ? "region" : "absolute");
}

export interface SystemParts {
  system: CfdSystemSpec;
  /** Marco de cada pared con movimiento explícito (se mezcla en `boundaries`). */
  frames: Record<string, string>;
}

/** `system` y marcos de pared a partir del formulario. El gas es el del formulario, como material propio. */
export function caseGasMaterial(fluid: FluidSpec) {
  return {
    id: "gas",
    model: "ideal_gas" as const,
    name: "fluid of the case form",
    properties: { R: fluid.R, gamma: fluid.gamma, mu_law: fluid.viscosity_law, mu_ref: fluid.mu, mu_T_ref: fluid.sutherland_T_ref,
      mu_S: fluid.sutherland_S, prandtl: fluid.prandtl },
  };
}

export function buildRotationSystem(rot: RotationForm, fluid: FluidSpec, cellZones: CellZoneInfo[]): SystemParts {
  const material = caseGasMaterial(fluid);
  const frame = { id: FRAME_ID, kind: "rotating" as const, origin: [...rot.origin], axis: unitAxis(rot.axis) ?? [1, 0, 0], rpm: rot.rpm };
  let regions: CfdSystemSpec["regions"];
  let interfaces: NonNullable<CfdSystemSpec["interfaces"]> = [];
  if (rot.mode === "mrf") {
    const spinning = cellZones.filter((c) => rot.rotatingCellZones.includes(c.name)).map((c) => c.name);
    const fixed = cellZones.filter((c) => !rot.rotatingCellZones.includes(c.name)).map((c) => c.name);
    regions = [{ id: "rotor", cell_zones: spinning, material: "gas", frame: FRAME_ID }];
    if (fixed.length) {
      regions.push({ id: "stator", cell_zones: fixed, material: "gas" });
      interfaces = [{ id: "mrf", type: "fluid_fluid", method: "shared", sides: [{ region: "rotor" }, { region: "stator" }] }];
    }
  } else {
    regions = [{ id: "fluid", material: "gas" }];
  }
  const frames: Record<string, string> = {};
  for (const [zone, m] of Object.entries(rot.walls)) {
    if (m === "rotor") frames[zone] = FRAME_ID;
    else if (m === "absolute" && rot.mode === "mrf") frames[zone] = "absolute";
  }
  const system: CfdSystemSpec = {
    contract: "cfd-system/1.0",
    regions,
    interfaces,
    materials: [material],
    frames: [frame],
    rotors: rot.rotorZones.length
      ? [{ id: "rotor", frame: FRAME_ID, zones: [...rot.rotorZones], diameter: rot.diameter, thrust_direction: rot.thrustDirection ? unitAxis(rot.thrustDirection) : null }]
      : [],
  };
  return { system, frames };
}

/** Pared con su marco en `boundaries`: conserva la condición elegida o crea la de su tipo. */
export function withWallFrames(boundaries: Record<string, BoundarySpec>, frames: Record<string, string>, zones: MeshZone[],
  defaultType: (z: MeshZone) => BoundarySpec["type"]): Record<string, BoundarySpec> {
  const out = { ...boundaries };
  for (const z of zones) {
    const frame = frames[z.name];
    if (!frame) continue;
    const b = out[z.name] ?? { type: defaultType(z) };
    if (b.type !== "no_slip_wall" && b.type !== "slip_wall") continue;
    out[z.name] = { ...b, frame, velocity: null };
  }
  return out;
}

/** Formulario de rotación y gas a partir del `system` de una corrida (o null si no gira). */
export function rotationFromSystem(system: CfdSystemSpec | null | undefined, boundaries: Record<string, BoundarySpec>): { rotation: RotationForm; fluid: Partial<FluidSpec> } | null {
  const frame = system?.frames?.find((f) => f.kind === "rotating");
  if (!system || !frame) return null;
  const rotating = system.regions.find((r) => r.frame === frame.id);
  const rot = defaultRotation(rotating ? "mrf" : "wall");
  rot.axis = (frame.axis as Vec3 | undefined) ?? rot.axis;
  rot.origin = (frame.origin as Vec3 | undefined) ?? rot.origin;
  rot.rpm = frame.rpm ?? ((frame.omega ?? 0) * 60) / (2 * Math.PI);
  rot.rotatingCellZones = rotating?.cell_zones ?? [];
  for (const [zone, b] of Object.entries(boundaries)) {
    if (b.frame === frame.id) rot.walls[zone] = "rotor";
    else if (b.frame === "absolute") rot.walls[zone] = "absolute";
  }
  const rotor = system.rotors?.find((r) => r.frame === frame.id);
  if (rotor) {
    rot.rotorZones = [...rotor.zones];
    rot.diameter = rotor.diameter ?? null;
    rot.thrustDirection = (rotor.thrust_direction as Vec3 | null | undefined) ?? null;
  }
  return { rotation: rot, fluid: fluidFromSystem(system) };
}

export function fluidFromSystem(system: CfdSystemSpec | null | undefined): Partial<FluidSpec> {
  const props = system?.materials.find((m) => m.model === "ideal_gas")?.properties ?? {};
  const num = (k: string) => (typeof props[k] === "number" ? (props[k] as number) : undefined);
  const fluid: Partial<FluidSpec> = {};
  if (num("R") !== undefined) fluid.R = num("R");
  if (num("gamma") !== undefined) fluid.gamma = num("gamma");
  if (props.mu_law === "constant" || props.mu_law === "sutherland") fluid.viscosity_law = props.mu_law;
  if (num("mu_ref") !== undefined) fluid.mu = num("mu_ref");
  if (num("mu_T_ref") !== undefined) fluid.sutherland_T_ref = num("mu_T_ref");
  if (num("mu_S") !== undefined) fluid.sutherland_S = num("mu_S");
  if (num("prandtl") !== undefined) fluid.prandtl = num("prandtl");
  return fluid;
}
