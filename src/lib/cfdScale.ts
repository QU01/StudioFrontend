// Escalas de color del visor de resultados CFD (plan CFD nativo, 12.2: PP01–PP03).
//
// Una escala (`ScaleSpec`, la misma forma que `ScaleSpec` de `services/cfd/views.py`) se resuelve
// contra los datos de las capas que la comparten (`resolveScale`) y da un rango, una función que lleva
// cada valor a t ∈ [0, 1] (o a NaN / bajo rango / sobre rango) y una LUT de 256 colores sRGB. El
// visor, la leyenda y la exportación PNG usan la MISMA LUT y la misma función: así el color de un
// píxel coincide con la leyenda (lo comprueba la prueba WebGL de la 12.9).
//
// - Modos de rango: automático global (todas las entidades de la capa), automático visible (sólo las
//   zonas visibles), manual, bloqueado (un rango fijado que no cambia al ocultar zonas) y por
//   percentiles, por entidad o ponderado por área; nunca mezclando los dos pesos.
// - Transformaciones: lineal, log (sólo con dominio positivo) y symlog (umbral explícito).
// - Paletas secuenciales y divergentes (con centro), sin magenta; inversión y niveles discretos.
// - NaN, bajo rango y sobre rango llevan colores propios y se cuentan.
// - Las capas comparten escala sólo si el campo tiene la misma definición y unidad (`scaleKey`).

export type ScaleMode = "auto_global" | "auto_visible" | "manual" | "locked" | "percentile";
export type ScaleTransform = "linear" | "log" | "symlog";
export type PaletteId = "quasar-turbo" | "cividis" | "grays" | "blue-orange" | "blue-red";

export interface ScaleSpec {
  mode: ScaleMode;
  min: number | null;
  max: number | null;
  percentiles: [number, number];
  percentile_weight: "entity" | "area";
  palette: PaletteId;
  invert: boolean;
  center: number | null;
  levels: number;
  transform: ScaleTransform;
  symlog_threshold: number | null;
  nan_color: string;
  below_color: string;
  above_color: string;
  linked: boolean;
}

type Stop = [number, [number, number, number]];

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const even = (colors: string[]): Stop[] => colors.map((c, i) => [i / (colors.length - 1), hex(c)]);

/** Paletas en sRGB (0–1). Ninguna pasa por el magenta (manual de marca). */
export const PALETTES: Record<PaletteId, { kind: "sequential" | "diverging"; stops: Stop[] }> = {
  // La «turbo» sin magenta que ya usaba el visor (y el FEM).
  "quasar-turbo": {
    kind: "sequential",
    stops: [
      [0.0, [0.19, 0.07, 0.23]],
      [0.13, [0.27, 0.42, 0.89]],
      [0.27, [0.16, 0.73, 0.92]],
      [0.42, [0.18, 0.95, 0.6]],
      [0.58, [0.64, 0.99, 0.24]],
      [0.73, [0.98, 0.73, 0.22]],
      [0.87, [0.92, 0.33, 0.07]],
      [1.0, [0.48, 0.02, 0.01]],
    ],
  },
  cividis: { kind: "sequential", stops: even(["#00224E", "#35456C", "#666970", "#948E77", "#C8B866", "#FEE838"]) },
  grays: { kind: "sequential", stops: even(["#111827", "#F3F4F6"]) },
  "blue-orange": { kind: "diverging", stops: even(["#1D4ED8", "#3AA0FF", "#F1F5F9", "#F59E0B", "#B45309"]) },
  "blue-red": { kind: "diverging", stops: even(["#1E40AF", "#93C5FD", "#F8FAFC", "#FCA5A5", "#B91C1C"]) },
};
export const PALETTE_IDS = Object.keys(PALETTES) as PaletteId[];

/** Definiciones con signo natural alrededor de cero: por defecto, paleta divergente centrada en 0. */
const SIGNED = new Set(["cp", "pressure_gauge", "face_pressure_numeric_gauge", "wall_heat_flux"]);

export function defaultScale(definition: string, component?: string | null): ScaleSpec {
  const signed = SIGNED.has(definition) || (definition === "velocity" && !!component && component !== "magnitude");
  return {
    mode: "auto_visible",
    min: null,
    max: null,
    percentiles: [2, 98],
    percentile_weight: "entity",
    palette: signed ? "blue-orange" : "quasar-turbo",
    invert: false,
    center: signed ? 0 : null,
    levels: 0,
    transform: "linear",
    symlog_threshold: null,
    nan_color: "#6B7280",
    below_color: "#1E293B",
    above_color: "#F8FAFC",
    linked: true,
  };
}

/** Clave de escala: misma definición (y componente) y misma unidad. `layer` la desvincula. */
export function scaleKey(definition: string, component: string | null | undefined, unit: string, layer?: string): string {
  const base = `${definition}${component && component !== "magnitude" ? `.${component}` : ""}|${unit}`;
  return layer ? `${base}#${layer}` : base;
}

// ── datos de cada capa ───────────────────────────────────────────────────────

/** Valores de una capa: `visible` restringe a lo que se ve (zonas), `weights` son áreas si las hay. */
export interface Sample {
  values: ArrayLike<number | null>;
  visible?: (i: number) => boolean;
  weights?: ArrayLike<number>;
}

interface Stats {
  min: number;
  max: number;
  finite: number;
  nonfinite: number;
}

function stats(samples: Sample[], onlyVisible: boolean): Stats {
  let min = Infinity;
  let max = -Infinity;
  let finite = 0;
  let nonfinite = 0;
  for (const s of samples) {
    for (let i = 0; i < s.values.length; i++) {
      if (onlyVisible && s.visible && !s.visible(i)) continue;
      const v = s.values[i];
      if (v === null || !Number.isFinite(v)) {
        nonfinite++;
        continue;
      }
      finite++;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return { min, max, finite, nonfinite };
}

/** Percentil `p` (0–100) de las entidades visibles, por entidad o ponderado (sólo capas con pesos). */
export function percentile(samples: Sample[], p: number, weighted: boolean): number | null {
  const vals: number[] = [];
  const w: number[] = [];
  for (const s of samples) {
    if (weighted && !s.weights) continue;
    for (let i = 0; i < s.values.length; i++) {
      if (s.visible && !s.visible(i)) continue;
      const v = s.values[i];
      if (v === null || !Number.isFinite(v)) continue;
      vals.push(v);
      w.push(weighted ? Math.max(0, s.weights![i]) : 1);
    }
  }
  if (!vals.length) return null;
  const order = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b]);
  const total = w.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  const target = (p / 100) * total;
  let acc = 0;
  for (const i of order) {
    acc += w[i];
    if (acc >= target) return vals[i];
  }
  return vals[order[order.length - 1]];
}

// ── resolución ──────────────────────────────────────────────────────────────

export type ScaleError = "empty" | "logNonPositive" | "symlogThreshold" | "manualRange";

export interface ResolvedScale {
  spec: ScaleSpec;
  /** Rango aplicado [lo, hi], o null si la escala no se puede aplicar (`error`). */
  range: [number, number] | null;
  error: ScaleError | null;
  /** Extremos reales de lo visible (antes del rango), cuántos caen fuera y cuántos no son finitos. */
  extremes: { min: number; max: number } | null;
  below: number;
  above: number;
  nonfinite: number;
  /** Capas que no entran en un percentil ponderado por área (no tienen área). */
  unweighted: number;
  lut: Uint8Array;
}

const symF = (x: number, th: number) => Math.sign(x) * Math.log10(1 + Math.abs(x) / th);
const symInv = (y: number, th: number) => Math.sign(y) * th * (10 ** Math.abs(y) - 1);

function forward(v: number, spec: ScaleSpec): number {
  if (spec.transform === "log") return Math.log10(v);
  if (spec.transform === "symlog") return symF(v, spec.symlog_threshold ?? 1);
  return v;
}

function inverse(y: number, spec: ScaleSpec): number {
  if (spec.transform === "log") return 10 ** y;
  if (spec.transform === "symlog") return symInv(y, spec.symlog_threshold ?? 1);
  return y;
}

/** Rango estable para un campo constante: se abre alrededor del valor (el color queda en el centro). */
function widen(lo: number, hi: number, spec: ScaleSpec): [number, number] {
  if (lo < hi) return [lo, hi];
  if (spec.transform === "log") return [lo / 2, hi * 2];
  const d = 0.5 * (Math.abs(lo) || 1);
  return [lo - d, hi + d];
}

export function resolveScale(spec: ScaleSpec, samples: Sample[]): ResolvedScale {
  const lut = buildLut(spec);
  const visible = stats(samples, true);
  const base = { spec, lut, extremes: visible.finite ? { min: visible.min, max: visible.max } : null, nonfinite: visible.nonfinite, unweighted: 0 };
  const fail = (error: ScaleError): ResolvedScale => ({ ...base, range: null, error, below: 0, above: 0 });
  if (spec.transform === "symlog" && !(spec.symlog_threshold && spec.symlog_threshold > 0)) return fail("symlogThreshold");
  let lo: number;
  let hi: number;
  if (spec.mode === "manual" || spec.mode === "locked") {
    if (spec.min === null || spec.max === null || !(spec.min < spec.max)) return fail("manualRange");
    [lo, hi] = [spec.min, spec.max];
  } else if (spec.mode === "percentile") {
    const weighted = spec.percentile_weight === "area";
    const a = percentile(samples, spec.percentiles[0], weighted);
    const b = percentile(samples, spec.percentiles[1], weighted);
    if (a === null || b === null) return fail("empty");
    [lo, hi] = widen(a, b, spec);
    base.unweighted = weighted ? samples.filter((s) => !s.weights).length : 0;
  } else {
    const st = spec.mode === "auto_global" ? stats(samples, false) : visible;
    if (!st.finite) return fail("empty");
    [lo, hi] = widen(st.min, st.max, spec);
  }
  if (spec.transform === "log" && lo <= 0) return fail("logNonPositive");
  let below = 0;
  let above = 0;
  for (const s of samples) {
    for (let i = 0; i < s.values.length; i++) {
      if (s.visible && !s.visible(i)) continue;
      const v = s.values[i];
      if (v === null || !Number.isFinite(v)) continue;
      if (v < lo) below++;
      else if (v > hi) above++;
    }
  }
  return { ...base, range: [lo, hi], error: null, below, above };
}

export const BELOW = -1;
export const ABOVE = 2;

/** t ∈ [0, 1] del valor, NaN si no es finito, `BELOW` / `ABOVE` fuera del rango. Con niveles, discreto. */
export function normalize(v: number | null, r: ResolvedScale): number {
  if (v === null || !Number.isFinite(v) || !r.range) return NaN;
  const [lo, hi] = r.range;
  if (v < lo) return BELOW;
  if (v > hi) return ABOVE;
  if (r.spec.transform === "log" && v <= 0) return BELOW;
  const s = r.spec;
  const flo = forward(lo, s);
  const fhi = forward(hi, s);
  const fv = forward(v, s);
  let t: number;
  if (s.center !== null && s.center > lo && s.center < hi && PALETTES[s.palette].kind === "diverging") {
    const fc = forward(s.center, s);
    t = fv <= fc ? 0.5 * (fv - flo) / (fc - flo) : 0.5 + 0.5 * (fv - fc) / (fhi - fc);
  } else {
    t = (fv - flo) / (fhi - flo || 1);
  }
  t = Math.min(1, Math.max(0, t));
  if (s.levels > 0) t = Math.min(s.levels - 1, Math.floor(t * s.levels)) / Math.max(1, s.levels - 1);
  return s.invert ? 1 - t : t;
}

/** Valor de la escala en la posición t de la barra (sin niveles ni inversión): para las marcas. */
export function denormalize(t: number, r: ResolvedScale): number {
  if (!r.range) return NaN;
  const s = r.spec;
  const [lo, hi] = r.range;
  const flo = forward(lo, s);
  const fhi = forward(hi, s);
  let y: number;
  if (s.center !== null && s.center > lo && s.center < hi && PALETTES[s.palette].kind === "diverging") {
    const fc = forward(s.center, s);
    y = t <= 0.5 ? flo + (2 * t) * (fc - flo) : fc + (2 * t - 1) * (fhi - fc);
  } else {
    y = flo + t * (fhi - flo);
  }
  return inverse(y, s);
}

/** Marcas de la leyenda, de abajo (mínimo) arriba (máximo). Invertir cambia la paleta, no el eje. */
export function legendTicks(r: ResolvedScale, n: number): { t: number; value: number }[] {
  if (!r.range) return [];
  const out = [];
  for (let i = 0; i < n; i++) out.push({ t: i / (n - 1), value: denormalize(i / (n - 1), r) });
  return out;
}

// ── colores ─────────────────────────────────────────────────────────────────

export const LUT_SIZE = 256;

function paletteAt(id: PaletteId, x: number): [number, number, number] {
  const stops = PALETTES[id].stops;
  const v = Math.min(1, Math.max(0, x));
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i];
    if (v <= t1) {
      const [t0, c0] = stops[i - 1];
      const f = (v - t0) / (t1 - t0 || 1);
      return [c0[0] + f * (c1[0] - c0[0]), c0[1] + f * (c1[1] - c0[1]), c0[2] + f * (c1[2] - c0[2])];
    }
  }
  return stops[stops.length - 1][1];
}

/** LUT sRGB de 8 bits (256 × RGB) de la paleta. La inversión y los niveles se aplican al calcular t. */
export function buildLut(spec: Pick<ScaleSpec, "palette">): Uint8Array {
  const lut = new Uint8Array(LUT_SIZE * 3);
  for (let i = 0; i < LUT_SIZE; i++) {
    const c = paletteAt(spec.palette, i / (LUT_SIZE - 1));
    for (let k = 0; k < 3; k++) lut[3 * i + k] = Math.round(255 * c[k]);
  }
  return lut;
}

const hexBytes = (h: string): [number, number, number] => hex(h).map((x) => Math.round(255 * x)) as [number, number, number];

/** Color sRGB (0–255) de un valor: la entrada de la LUT, o el de NaN / bajo / sobre rango. */
export function colorBytes(v: number | null, r: ResolvedScale): [number, number, number] {
  const t = normalize(v, r);
  if (Number.isNaN(t)) return hexBytes(r.spec.nan_color);
  if (t === BELOW) return hexBytes(r.spec.below_color);
  if (t === ABOVE) return hexBytes(r.spec.above_color);
  const i = Math.round(t * (LUT_SIZE - 1));
  return [r.lut[3 * i], r.lut[3 * i + 1], r.lut[3 * i + 2]];
}

/** sRGB (0–1) → lineal: three.js trata los colores de vértice como lineales y codifica la salida en sRGB. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));

/** Escribe en `out[offset..offset+2]` el color lineal del valor (para el atributo `color` de three.js). */
export function writeLinear(v: number | null, r: ResolvedScale, out: Float32Array, offset: number): void {
  const [a, b, c] = colorBytes(v, r);
  out[offset] = LINEAR[a];
  out[offset + 1] = LINEAR[b];
  out[offset + 2] = LINEAR[c];
}

/** Degradado CSS de la barra (de abajo arriba) con la misma LUT; con niveles, tramos discretos. */
export function legendGradient(r: ResolvedScale): string {
  const n = r.spec.levels > 0 ? r.spec.levels : 16;
  const parts: string[] = [];
  const rgb = (t: number) => {
    const i = Math.round(Math.min(1, Math.max(0, r.spec.invert ? 1 - t : t)) * (LUT_SIZE - 1));
    return `rgb(${r.lut[3 * i]},${r.lut[3 * i + 1]},${r.lut[3 * i + 2]})`;
  };
  if (r.spec.levels > 0) {
    for (let k = 0; k < n; k++) {
      const c = rgb(k / Math.max(1, n - 1));
      parts.push(`${c} ${(100 * k) / n}%`, `${c} ${(100 * (k + 1)) / n}%`);
    }
  } else {
    for (let k = 0; k <= n; k++) parts.push(`${rgb(k / n)} ${(100 * k) / n}%`);
  }
  return `linear-gradient(to top, ${parts.join(", ")})`;
}

/** Color de la barra en la posición t (de abajo arriba), el mismo que dibuja `legendGradient`. */
export function legendColorAt(r: ResolvedScale, t: number): [number, number, number] {
  let x = Math.min(1, Math.max(0, t));
  if (r.spec.levels > 0) x = Math.min(r.spec.levels - 1, Math.floor(x * r.spec.levels)) / Math.max(1, r.spec.levels - 1);
  const i = Math.round((r.spec.invert ? 1 - x : x) * (LUT_SIZE - 1));
  return [r.lut[3 * i], r.lut[3 * i + 1], r.lut[3 * i + 2]];
}

/** Formato corto de un valor de escala. */
export function fmtScale(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(2);
  return Number(v.toPrecision(4)).toString();
}
