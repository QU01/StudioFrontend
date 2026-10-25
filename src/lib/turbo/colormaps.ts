// Color ramps as a 256-entry LUT.
//
// They live here, in TypeScript, and not in the backend, for two reasons: color is applied
// on the GPU (changing the palette or the range is two uniforms, zero bytes over the
// network), and this way matplotlib doesn't end up in the Python bundle — that's ~40 MB
// less in the installer.
//
// The control points are matplotlib's; they're linearly interpolated to 256 steps, which
// is indistinguishable to the eye from the full table and takes four lines instead of a
// thousand.

export type ColormapName = "turbo" | "viridis" | "inferno" | "magma" | "gray";

type Stop = [number, number, number];

const STOPS: Record<ColormapName, Stop[]> = {
  // Turbo: for Mach. Perceptually ordered rainbow, without jet's yellow band.
  turbo: [
    [0.19, 0.07, 0.23], [0.27, 0.31, 0.71], [0.11, 0.66, 0.87],
    [0.20, 0.90, 0.55], [0.75, 0.98, 0.19], [0.99, 0.71, 0.13],
    [0.90, 0.31, 0.05], [0.48, 0.02, 0.01],
  ],
  // Viridis: for pressure. Monotonic in luminance and colorblind-safe.
  viridis: [
    [0.267, 0.005, 0.329], [0.283, 0.141, 0.458], [0.254, 0.265, 0.530],
    [0.207, 0.372, 0.553], [0.164, 0.471, 0.558], [0.128, 0.567, 0.551],
    [0.135, 0.659, 0.518], [0.267, 0.749, 0.441], [0.478, 0.821, 0.318],
    [0.741, 0.873, 0.150], [0.993, 0.906, 0.144],
  ],
  inferno: [
    [0.001, 0.000, 0.014], [0.159, 0.044, 0.329], [0.359, 0.074, 0.432],
    [0.551, 0.132, 0.427], [0.735, 0.216, 0.330], [0.881, 0.392, 0.184],
    [0.961, 0.612, 0.055], [0.973, 0.855, 0.325], [0.988, 0.998, 0.645],
  ],
  magma: [
    [0.001, 0.000, 0.014], [0.148, 0.061, 0.315], [0.354, 0.086, 0.485],
    [0.559, 0.147, 0.507], [0.769, 0.216, 0.468], [0.929, 0.360, 0.386],
    [0.988, 0.588, 0.443], [0.996, 0.812, 0.624], [0.987, 0.991, 0.749],
  ],
  gray: [[0.08, 0.08, 0.09], [0.95, 0.96, 0.98]],
};

/** Default ramp for each quantity. */
export const DEFAULT_MAP: Record<string, ColormapName> = {
  MACH_REL: "turbo", MACH_ABS: "turbo",
  PS: "viridis", P0: "viridis", RO: "viridis",
  T0: "inferno", TS: "inferno", T0rel: "inferno",
  ENT_FUN: "magma",
};

/**
 * `Uint8Array(256*4)` ready for a three.js `DataTexture`.
 *
 * RGBA and not RGB: `THREE.RGBFormat` was REMOVED in three r137 and is `undefined` in r185.
 * Passing it produces a texture that doesn't fail — it just comes out black, and the whole
 * field renders black without a single console error. With RGBA that ambiguity is gone.
 */
export function lut(name: ColormapName): Uint8Array {
  const stops = STOPS[name] ?? STOPS.turbo;
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1);
    const k = Math.min(Math.floor(t), stops.length - 2);
    const f = t - k;
    for (let c = 0; c < 3; c++) {
      const v = stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f;
      out[i * 4 + c] = Math.round(Math.max(0, Math.min(1, v)) * 255);
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The same color, in CSS, for the bar and the legends. */
export function cssColor(name: ColormapName, t: number): string {
  const table = lut(name);
  const i = Math.round(Math.max(0, Math.min(1, t)) * 255) * 4;
  return `rgb(${table[i]},${table[i + 1]},${table[i + 2]})`;
}
