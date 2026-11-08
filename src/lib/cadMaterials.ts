// Materiales por sólido del editor CAD: color de render y propiedades másicas.
//
// El inventario de sólidos sale del worker con el preview (`solids` de `/api/cad/preview`:
// volumen, centro de masas, inercia con densidad unidad respecto al c.d.m., caja). La
// librería de materiales es la del solver FEM (`/api/fem/materials`, SI: kg/m³), así que una
// pieza pesa aquí lo mismo que en su estudio estructural. Las asignaciones viven en el
// borrador (`materials = {default, by_solid}`); el script no cambia.
//
// Módulo PURO (sin React ni alias `@/`): lo compila y ejecuta `scripts/check-cad-materials.sh`.

/** Fila del inventario de sólidos del preview (`export.solid_rows` del worker). */
export interface CadSolidInfo {
  /** Índice en el inventario (= `solid` de las entradas del mesh_index). */
  index: number;
  /** Identidad estable para guardar el material: nombre de pieza o `solido-N`. */
  key: string;
  /** Nombre de la pieza del dict `parts` del script; null ⇒ sin nombre. */
  name: string | null;
  volume_mm3?: number | null;
  area_mm2?: number | null;
  /** Centro de masas (mm). */
  center_of_mass?: [number, number, number] | null;
  /** Tensor de inercia con densidad 1, respecto al c.d.m. (mm⁵). */
  inertia_mm5?: number[][] | null;
  bbox?: { min: [number, number, number]; max: [number, number, number] } | null;
  n_faces?: number;
  valid?: boolean;
  error?: string;
}

/** Asignaciones del borrador: material por defecto + por clave de sólido. */
export interface CadDraftMaterials {
  default: string | null;
  by_solid: Record<string, string>;
}

/** Lo que este módulo necesita de una entrada de la librería FEM. */
export interface MaterialLike {
  id: string;
  name: string;
  density: number;
  category?: string;
}

export type Rgb = readonly [number, number, number];

export const EMPTY_MATERIALS: CadDraftMaterials = { default: null, by_solid: {} };
export const STANDARD_GRAVITY = 9.80665;

/**
 * Color de render por material (sRGB 0–1). Son colores FÍSICOS aproximados del material
 * (acero gris, cobre anaranjado, PLA blanco…), no colores de marca: por eso viven aquí como
 * datos y no como tokens de la UI.
 */
const APPEARANCE: Record<string, Rgb> = {
  structural_steel: [0.48, 0.5, 0.53],
  steel_4340: [0.42, 0.44, 0.47],
  stainless_304: [0.72, 0.74, 0.76],
  stainless_316l: [0.7, 0.72, 0.75],
  stainless_17_4ph_h900: [0.62, 0.64, 0.66],
  aluminum_6061_t6: [0.8, 0.82, 0.85],
  aluminum_7075_t6: [0.76, 0.78, 0.82],
  aluminum_2024_t3: [0.78, 0.79, 0.8],
  alsi10mg_slm: [0.66, 0.67, 0.68],
  titanium_ti6al4v: [0.56, 0.55, 0.52],
  titanium_grade2: [0.6, 0.59, 0.56],
  inconel_718: [0.52, 0.51, 0.47],
  inconel_625: [0.55, 0.54, 0.5],
  maraging_18ni300: [0.36, 0.37, 0.4],
  ductile_iron_65_45_12: [0.3, 0.31, 0.32],
  magnesium_az31b: [0.74, 0.74, 0.7],
  copper_cucrzr: [0.78, 0.45, 0.3],
  copper_c110: [0.85, 0.5, 0.32],
  brass_c360: [0.84, 0.68, 0.32],
  pla: [0.92, 0.92, 0.88],
  petg: [0.42, 0.66, 0.78],
  abs: [0.86, 0.84, 0.78],
  asa: [0.82, 0.8, 0.74],
  polycarbonate_fdm: [0.78, 0.84, 0.88],
  pp_fdm: [0.9, 0.88, 0.8],
  tpu_95a: [0.25, 0.27, 0.3],
  nylon_pa12_sls: [0.86, 0.85, 0.8],
  nylon_pa12_cf: [0.18, 0.19, 0.2],
  pei_ultem_9085: [0.74, 0.55, 0.22],
  peek_fdm: [0.76, 0.68, 0.52],
  resin_standard_sla: [0.6, 0.62, 0.64],
  resin_tough_sla: [0.36, 0.38, 0.42],
  pom_delrin: [0.94, 0.94, 0.92],
};

const CATEGORY_APPEARANCE: Record<string, Rgb> = {
  metal: [0.6, 0.62, 0.65],
  polymer_3d: [0.86, 0.86, 0.82],
  polymer: [0.9, 0.9, 0.88],
};

/** HSL → sRGB (0–1) para los materiales propios sin color conocido. */
function hsl(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

/** Color estable (por hash del id) para un material propio: tono variado, saturación baja. */
function hashedColor(id: string): Rgb {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return hsl(h % 360, 0.35, 0.6);
}

/** Color de render de un material (por id; si no se conoce, por categoría o por hash). */
export function materialColor(id: string, lib?: readonly MaterialLike[] | null): Rgb {
  const known = APPEARANCE[id];
  if (known) return known;
  const entry = lib?.find((m) => m.id === id);
  const byCategory = entry?.category ? CATEGORY_APPEARANCE[entry.category] : undefined;
  return byCategory ?? hashedColor(id);
}

/** Material efectivo de un sólido: el suyo, o el por defecto, o null. */
export function solidMaterialId(materials: CadDraftMaterials | null | undefined, key: string): string | null {
  if (!materials) return null;
  return materials.by_solid[key] ?? materials.default ?? null;
}

/** Normaliza lo que venga del borrador (campo ausente en borradores antiguos). */
export function normalizeMaterials(raw: unknown): CadDraftMaterials {
  if (!raw || typeof raw !== "object") return EMPTY_MATERIALS;
  const r = raw as { default?: unknown; by_solid?: unknown };
  const by: Record<string, string> = {};
  if (r.by_solid && typeof r.by_solid === "object") {
    for (const [k, v] of Object.entries(r.by_solid as Record<string, unknown>)) if (typeof v === "string") by[k] = v;
  }
  return { default: typeof r.default === "string" ? r.default : null, by_solid: by };
}

/** Asigna (o quita, con `id === null`) el material de un sólido; inmutable. */
export function assignMaterial(materials: CadDraftMaterials, key: string, id: string | null): CadDraftMaterials {
  const by = { ...materials.by_solid };
  if (id === null) delete by[key];
  else by[key] = id;
  return { ...materials, by_solid: by };
}

/** Cambia el material por defecto; inmutable. */
export function setDefaultMaterial(materials: CadDraftMaterials, id: string | null): CadDraftMaterials {
  return { ...materials, default: id };
}

/** Quita las asignaciones a claves que ya no existen en el inventario. */
export function pruneMaterials(materials: CadDraftMaterials, solids: readonly CadSolidInfo[]): CadDraftMaterials {
  const keys = new Set(solids.map((s) => s.key));
  const by: Record<string, string> = {};
  for (const [k, v] of Object.entries(materials.by_solid)) if (keys.has(k)) by[k] = v;
  return { ...materials, by_solid: by };
}

/** Colores de render por índice de sólido (null ⇒ sin material: color neutro del visor). */
export function solidColors(
  solids: readonly CadSolidInfo[],
  materials: CadDraftMaterials | null | undefined,
  lib?: readonly MaterialLike[] | null,
): (Rgb | null)[] {
  const out: (Rgb | null)[] = [];
  for (const s of solids) {
    const id = solidMaterialId(materials, s.key);
    out[s.index] = id ? materialColor(id, lib) : null;
  }
  return out;
}

export interface SolidMass {
  index: number;
  key: string;
  materialId: string | null;
  /** null ⇒ sin material (o material desconocido / sin volumen): no suma. */
  massKg: number | null;
  weightN: number | null;
  densityKgM3: number | null;
  /** El id asignado no está en la librería (material propio borrado). */
  unknownMaterial: boolean;
}

export interface MassSummary {
  rows: SolidMass[];
  /** Masa de los sólidos con material (kg). */
  totalMassKg: number;
  totalWeightN: number;
  /** Volumen de TODOS los sólidos (mm³). */
  totalVolumeMm3: number;
  /** Centro de masas del conjunto (mm); null si nada tiene masa. */
  centerOfMassMm: [number, number, number] | null;
  /** Tensor de inercia del conjunto respecto a SU centro de masas (kg·m²). */
  inertiaKgM2: number[][] | null;
  /** Momentos principales (kg·m², ascendentes). */
  principalKgM2: [number, number, number] | null;
  /** Sólidos sin material asignado (no suman masa). */
  unassigned: number;
}

const finite3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x));

const finiteMatrix = (m: unknown): m is number[][] =>
  Array.isArray(m) && m.length === 3 && m.every((r) => finite3(r));

/** Autovalores de una matriz simétrica 3×3 (método trigonométrico), ascendentes. */
export function symmetricEigenvalues(m: number[][]): [number, number, number] {
  const p1 = m[0][1] ** 2 + m[0][2] ** 2 + m[1][2] ** 2;
  if (p1 === 0) return [m[0][0], m[1][1], m[2][2]].sort((a, b) => a - b) as [number, number, number];
  const q = (m[0][0] + m[1][1] + m[2][2]) / 3;
  const p2 = (m[0][0] - q) ** 2 + (m[1][1] - q) ** 2 + (m[2][2] - q) ** 2 + 2 * p1;
  const p = Math.sqrt(p2 / 6);
  const b = m.map((row, i) => row.map((v, j) => (v - (i === j ? q : 0)) / p));
  const detB =
    b[0][0] * (b[1][1] * b[2][2] - b[1][2] * b[2][1]) -
    b[0][1] * (b[1][0] * b[2][2] - b[1][2] * b[2][0]) +
    b[0][2] * (b[1][0] * b[2][1] - b[1][1] * b[2][0]);
  const r = Math.max(-1, Math.min(1, detB / 2));
  const phi = Math.acos(r) / 3;
  const e1 = q + 2 * p * Math.cos(phi);
  const e3 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  const e2 = 3 * q - e1 - e3;
  return [e1, e2, e3].sort((a, c) => a - c) as [number, number, number];
}

/**
 * Masa, peso, centro de masas e inercia del conjunto a partir del inventario y los
 * materiales. Sólo suman los sólidos con material conocido; los demás cuentan en
 * `unassigned`. La inercia de cada sólido (densidad unidad, mm⁵, respecto a su c.d.m.) se
 * escala por su densidad y se traslada al c.d.m. del conjunto (Steiner).
 */
export function massSummary(
  solids: readonly CadSolidInfo[],
  materials: CadDraftMaterials | null | undefined,
  lib: readonly MaterialLike[] | null | undefined,
): MassSummary {
  const byId = new Map((lib ?? []).map((m) => [m.id, m]));
  const rows: SolidMass[] = [];
  let totalMass = 0;
  let totalVolume = 0;
  const moment = [0, 0, 0];
  let unassigned = 0;
  const contributing: { m: number; com: [number, number, number]; inertia: number[][] | null; rho: number }[] = [];
  for (const s of solids) {
    const vol = typeof s.volume_mm3 === "number" && Number.isFinite(s.volume_mm3) ? s.volume_mm3 : null;
    if (vol !== null) totalVolume += vol;
    const id = solidMaterialId(materials, s.key);
    const mat = id ? byId.get(id) : undefined;
    const rho = mat && Number.isFinite(mat.density) && mat.density > 0 ? mat.density : null;
    const massKg = rho !== null && vol !== null ? rho * vol * 1e-9 : null;
    rows.push({
      index: s.index,
      key: s.key,
      materialId: id,
      massKg,
      weightN: massKg !== null ? massKg * STANDARD_GRAVITY : null,
      densityKgM3: rho,
      unknownMaterial: id !== null && !mat && byId.size > 0,
    });
    if (massKg === null) {
      unassigned += 1;
      continue;
    }
    totalMass += massKg;
    if (finite3(s.center_of_mass)) {
      for (let k = 0; k < 3; k++) moment[k] += massKg * s.center_of_mass[k];
      contributing.push({ m: massKg, com: s.center_of_mass, inertia: finiteMatrix(s.inertia_mm5) ? s.inertia_mm5 : null, rho: rho as number });
    }
  }
  const comMass = contributing.reduce((a, c) => a + c.m, 0);
  const center: [number, number, number] | null = comMass > 0 ? [moment[0] / comMass, moment[1] / comMass, moment[2] / comMass] : null;
  let inertia: number[][] | null = null;
  if (center && contributing.every((c) => c.inertia !== null)) {
    inertia = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const c of contributing) {
      // mm⁵ × kg/m³ → kg·m² (1 mm⁵ = 1e-15 m⁵); distancia al c.d.m. del conjunto en m.
      const d = [0, 1, 2].map((k) => (c.com[k] - center[k]) * 1e-3);
      const d2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const own = (c.inertia as number[][])[i][j] * c.rho * 1e-15;
          inertia[i][j] += own + c.m * ((i === j ? d2 : 0) - d[i] * d[j]);
        }
      }
    }
  }
  // Ruido de coma flotante (p. ej. 1e-16 mm en un eje de simetría) ⇒ 0 exacto.
  const comOut = center ? snapTiny(center, Math.max(...center.map(Math.abs), ...boxScale(solids))) as [number, number, number] : null;
  const inertiaOut = inertia ? inertia.map((row) => snapTiny(row, Math.max(...inertia.flat().map(Math.abs)))) : null;
  return {
    rows,
    totalMassKg: totalMass,
    totalWeightN: totalMass * STANDARD_GRAVITY,
    totalVolumeMm3: totalVolume,
    centerOfMassMm: comOut,
    inertiaKgM2: inertiaOut,
    principalKgM2: inertiaOut ? symmetricEigenvalues(inertiaOut) : null,
    unassigned,
  };
}

/** Pone a 0 las componentes despreciables (< 1e-9 de `scale`). */
function snapTiny(values: number[], scale: number): number[] {
  const tol = Math.abs(scale) * 1e-9;
  return values.map((v) => (Math.abs(v) < tol ? 0 : v));
}

/** Tamaño característico del inventario (mm) para decidir qué es ruido en el c.d.m. */
function boxScale(solids: readonly CadSolidInfo[]): number[] {
  const out: number[] = [];
  for (const s of solids) {
    if (s.bbox && finite3(s.bbox.min) && finite3(s.bbox.max)) out.push(...s.bbox.min.map(Math.abs), ...s.bbox.max.map(Math.abs));
  }
  return out.length ? out : [1];
}

/** Masa legible: g por debajo de 1 kg, t por encima de 1000 kg. */
export function formatMass(kg: number): string {
  if (!Number.isFinite(kg)) return "—";
  if (kg === 0) return "0 g";
  if (Math.abs(kg) < 1) return `${trim(kg * 1000)} g`;
  if (Math.abs(kg) >= 1000) return `${trim(kg / 1000)} t`;
  return `${trim(kg)} kg`;
}

/** Volumen legible en mm³ / cm³ / m³. */
export function formatVolume(mm3: number): string {
  if (!Number.isFinite(mm3)) return "—";
  if (Math.abs(mm3) < 1e3) return `${trim(mm3)} mm³`;
  if (Math.abs(mm3) < 1e9) return `${trim(mm3 / 1e3)} cm³`;
  return `${trim(mm3 / 1e9)} m³`;
}

/** 4 cifras significativas sin ceros de cola. */
export function trim(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (v === 0) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e6 || abs < 1e-3) return v.toExponential(3).replace(/\.?0+e/, "e");
  return String(Number(v.toPrecision(4)));
}
