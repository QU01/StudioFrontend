// cad-sketch-wires.mts (09-28; rediseño del editor CAD; CAD-16/CAD-19) — harness DURADERO del
// módulo puro `lib/cadSketch` (bocetos del árbol → wires 3D para el visor) y de `cubeMatrix`
// (`ViewCube`: orientación CSS a partir del quaternion de la cámara). Sin DOM, jsdom ni WebGL.
//
// Fija que:
//   1. `sketchProfile` traza `rect` (centrado y no centrado), `circle` (64 vértices en el radio),
//      `polygon` (circunscrito, primer vértice en +u), `slot` (estadio de longitud total `length`)
//      y `polyline`/`spline` (puntos tal cual, cierre según `close`/`periodic`); un op que no es
//      boceto devuelve null y un valor inválido (lado ≤ 0) también.
//   2. `nominalFrame` respeta plano + origen + offset sobre la normal (XY offset 15 ⇒ z = 15) y
//      `toWorld` lleva (u, v) al mundo con `y_dir = normal × x_dir` (en XZ, v va a +z).
//   3. `sketchWires` usa el frame del worker cuando existe (origen (110, 0, 0)) y el nominal si no;
//      pinta TODOS los bocetos de un cuerpo sin volumen, sólo el seleccionado en un cuerpo con
//      sólido, y nunca un paso deshabilitado.
//   4. `cubeMatrix` de la identidad es la identidad; una rotación de 90° alrededor de Z produce
//      la conjugación esperada (términos cruzados negados por el cambio de base three ⇄ CSS).
//
// Se ejecuta con `bash scripts/check-cad-harness.sh` desde `frontend/` (tsx 4.23.13 vía
// `npx --yes`, `--tsconfig tsconfig.json`; sin dependencias nuevas).

// ── Stubs (ANTES de importar los módulos del proyecto: imports dinámicos más abajo) ─────

const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}
const approx = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
const vecApprox = (a: number[], b: number[], eps = 1e-6) => a.length === b.length && a.every((x, i) => approx(x, b[i], eps));

const { sketchProfile, nominalFrame, toWorld, sketchWires } = await import("@/lib/cadSketch");
const { cubeMatrix } = await import("@/components/cad/ViewCube");
const { createDocument, stepsSummary } = await import("@/lib/cadDocument");
type OpTree = import("@/lib/cadGenerators").OpTree;
type CadSchemaResponse = import("@/lib/cadGenerators").CadSchemaResponse;

// ── 1 · perfiles 2D ────────────────────────────────────────────────────────────────────
{
  const rect = sketchProfile({ step_id: "r", op: "rect", x_len: 40, y_len: 30 });
  check("1 rect centrado: 4 vértices cerrados", !!rect && rect.points.length === 4 && rect.closed);
  check("1 rect centrado: esquina (−20, −15)", !!rect && vecApprox(rect.points[0], [-20, -15]), JSON.stringify(rect?.points[0]));
  const rect2 = sketchProfile({ step_id: "r", op: "rect", x_len: 40, y_len: 30, centered: false });
  check("1 rect no centrado: esquina (0, 0) y (40, 30)", !!rect2 && vecApprox(rect2.points[0], [0, 0]) && vecApprox(rect2.points[2], [40, 30]));
  check("1 rect con lado 0 ⇒ null", sketchProfile({ step_id: "r", op: "rect", x_len: 0, y_len: 30 }) === null);
  const circle = sketchProfile({ step_id: "c", op: "circle", radius: 8 });
  check("1 circle: 64 vértices a radio 8", !!circle && circle.points.length === 64 && circle.points.every(([u, v]) => approx(Math.hypot(u, v), 8)));
  const poly = sketchProfile({ step_id: "p", op: "polygon", n_sides: 6, diameter: 20 });
  check("1 polygon: 6 vértices, el primero en (10, 0)", !!poly && poly.points.length === 6 && vecApprox(poly.points[0], [10, 0]));
  const slot = sketchProfile({ step_id: "s", op: "slot", length: 30, diameter: 10 });
  check(
    "1 slot: longitud total 30 y ancho 10",
    !!slot && approx(Math.max(...slot.points.map((p) => p[0])) - Math.min(...slot.points.map((p) => p[0])), 30) && approx(Math.max(...slot.points.map((p) => p[1])) - Math.min(...slot.points.map((p) => p[1])), 10),
  );
  const pl = sketchProfile({ step_id: "l", op: "polyline", points: [[0, 0], [10, 0], [10, 5]], close: false });
  check("1 polyline abierta: 3 puntos, closed=false", !!pl && pl.points.length === 3 && !pl.closed);
  const sp = sketchProfile({ step_id: "l", op: "spline", points: [[0, 0], [10, 0], [10, 5]], periodic: true });
  check("1 spline periódica ⇒ closed", !!sp && sp.closed);
  check("1 extrude no es boceto ⇒ null", sketchProfile({ step_id: "e", op: "extrude", distance: 5 }) === null);
}

// ── 2 · frame nominal y paso al mundo ──────────────────────────────────────────────────
{
  const f = nominalFrame({ step_id: "wp", op: "workplane", plane: "XY", offset: 15 });
  check("2 XY offset 15 ⇒ origen z = 15", vecApprox(f.origin, [0, 0, 15]), JSON.stringify(f.origin));
  check("2 XY: (u, v) = (3, 4) ⇒ (3, 4, 15)", vecApprox(toWorld(f, 3, 4), [3, 4, 15]));
  const xz = nominalFrame({ step_id: "wp", op: "workplane", plane: "XZ" });
  // XZ: x_dir = +x, normal = −y ⇒ y_dir = normal × x_dir = (−y) × x = +z.
  check("2 XZ: v va a +z", vecApprox(toWorld(xz, 0, 5), [0, 0, 5]), JSON.stringify(toWorld(xz, 0, 5)));
  const o = nominalFrame({ step_id: "wp", op: "workplane", plane: "XY", origin: [110, 0, 0] });
  check("2 origen (110, 0, 0) se respeta", vecApprox(toWorld(o, 1, 1), [111, 1, 0]));
}

// ── 3 · sketchWires sobre un árbol con dos cuerpos ─────────────────────────────────────
{
  const tree: OpTree = {
    optree_schema_version: "optree/1.0",
    result_body: "cuerpo1",
    bodies: [
      {
        name: "cuerpo1",
        steps: [
          { step_id: "wp", op: "workplane", plane: "XY" },
          { step_id: "rect1", op: "rect", x_len: 120, y_len: 80 },
          { step_id: "ex", op: "extrude", distance: 15 },
        ],
      },
      {
        name: "cuerpo2",
        steps: [
          { step_id: "wp2", op: "workplane", plane: "XY", origin: [50, 0, 0] },
          { step_id: "rect2", op: "rect", x_len: 40, y_len: 30 },
          { step_id: "circ", op: "circle", radius: 8 },
          { step_id: "off", op: "circle", radius: 3, enabled: false },
        ],
      },
    ],
  };
  const schema: CadSchemaResponse = {
    catalog: [
      { op: "workplane", category: "workplane" },
      { op: "rect", category: "sketch" },
      { op: "circle", category: "sketch" },
      { op: "extrude", category: "solid" },
    ],
    optree_schema: { $defs: {} },
  } as unknown as CadSchemaResponse;
  const doc = createDocument(tree);
  const rows = stepsSummary(doc, schema);
  const stepStatus = { wp: "sketch", rect1: "sketch", ex: "ok", wp2: "sketch", rect2: "sketch", circ: "sketch" };
  const wires = sketchWires({ tree, rows, workplanes: [{ step_id: "wp2", origin: [110, 0, 0], x_dir: [1, 0, 0], normal: [0, 0, 1] }], stepStatus, selectedStepId: null });
  const ids = wires.map((w) => w.stepId);
  check("3 cuerpo con sólido: sus bocetos no se pintan (rect1 ausente)", !ids.includes("rect1"), ids.join(","));
  check("3 cuerpo sin volumen: rect2 y circ pintados, `off` deshabilitado no", ids.join(",") === "rect2,circ", ids.join(","));
  check("3 énfasis sketch sin selección", wires.every((w) => w.emphasis === "sketch"));
  const rect2 = wires.find((w) => w.stepId === "rect2");
  check("3 frame del worker (origen 110) manda sobre el nominal (50)", !!rect2 && vecApprox(rect2.points[0], [90, -15, 0]), JSON.stringify(rect2?.points[0]));
  const noWp = sketchWires({ tree, rows, workplanes: [], stepStatus, selectedStepId: "rect1" });
  const r1 = noWp.find((w) => w.stepId === "rect1");
  check("3 seleccionado en cuerpo con sólido ⇒ se pinta con énfasis selected", !!r1 && r1.emphasis === "selected");
  const r2 = noWp.find((w) => w.stepId === "rect2");
  check("3 sin frame del worker ⇒ nominal (origen 50 ⇒ esquina 30)", !!r2 && vecApprox(r2.points[0], [30, -15, 0]), JSON.stringify(r2?.points[0]));
}

// ── 4 · cubeMatrix ─────────────────────────────────────────────────────────────────────
{
  const nums = (m: string) => m.replace(/^matrix3d\(|\)$/g, "").split(",").map((x) => Number(x.trim()));
  const id = cubeMatrix([0, 0, 0, 1]);
  check("4 identidad ⇒ matrix3d identidad", vecApprox(nums(id), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), id);
  // Cámara girada 90° alrededor de Z (q = [0, 0, sin45, cos45]); inversa = −90° ⇒ R = [[0,1,0],[-1,0,0],[0,0,1]];
  // conjugada con diag(1,−1,1) ⇒ m01 = −1, m10 = 1 ⇒ columnas: (0, 1, 0), (−1, 0, 0), (0, 0, 1).
  const s = Math.SQRT1_2;
  const m = cubeMatrix([0, 0, s, s]);
  check("4 giro 90° Z ⇒ columnas (0,1,0), (−1,0,0), (0,0,1)", vecApprox(nums(m), [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), m);
}

if (failures.length) {
  console.error("cad-sketch-wires: FAIL\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("cad-sketch-wires: OK");
