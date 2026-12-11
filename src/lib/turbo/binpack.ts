// Decoder for the TSM1 format — the field's binary contract.
//
//   [0..3]    "TSM1"
//   [4..7]    uint32 LE: header length
//   [8..8+H]  JSON header (UTF-8)
//   rest      float32 LE
//
// Zero copies: each block is a `Float32Array` view over the same ArrayBuffer, at its
// offset. That's what makes switching quantity cost nothing appreciable.
//
// The INDICES don't come from the server: every surface is a regular grid, so they're
// generated here and cached by size. That alone already saves ~60% of the payload.

export interface Tsm1Slot {
  offset: number;
  bytes: number;
}

export interface Tsm1Surface {
  name: string;
  label?: string;
  rows: number;
  cols: number;
  pos?: Tsm1Slot;
  val?: Tsm1Slot;
  a0?: Tsm1Slot;
  a1?: Tsm1Slot;
}

export interface Tsm1Header {
  format: "TSM1";
  var: {
    key: string; label: string; unit: string;
    min: number; max: number; p01: number; p99: number; mean: number;
  };
  surfaces: Tsm1Surface[];
  row?: { index: number; j0: number; j1: number; nblades: number };
  slice?: { kind: string; index?: number; span_pct?: number; average?: string; note?: string };
  stride?: { j: number; k: number };
  decimated?: boolean;
  nstep: number;
  units: string;
  warning?: string;
}

export interface Tsm1 {
  header: Tsm1Header;
  /** Float32 view over a block, without copying. */
  view: (slot: Tsm1Slot | undefined) => Float32Array;
}

export function decodeTsm1(buffer: ArrayBuffer): Tsm1 {
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 4));
  if (magic !== "TSM1") {
    throw new Error(`response is not TSM1 (magic "${magic}")`);
  }
  const headerLen = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 8, headerLen)),
  ) as Tsm1Header;
  const base = 8 + headerLen;
  return {
    header,
    view: (slot) =>
      slot ? new Float32Array(buffer, base + slot.offset, slot.bytes / 4)
        : new Float32Array(0),
  };
}

// The indices of a `rows x cols` grid, as two triangles per cell. Cached because every
// surface of the same mesh shares a size, and regenerating them on every quantity change
// would be wasted work.
const indexCache = new Map<string, Uint32Array>();

export function gridIndices(rows: number, cols: number): Uint32Array {
  const key = `${rows}x${cols}`;
  const hit = indexCache.get(key);
  if (hit) return hit;
  const out = new Uint32Array(Math.max(0, (rows - 1) * (cols - 1) * 6));
  let n = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      out[n++] = a; out[n++] = d; out[n++] = e;
      out[n++] = a; out[n++] = e; out[n++] = b;
    }
  }
  indexCache.set(key, out);
  return out;
}
