// Forma por gradiente (MD-9): propuesta desde la partida, coste, gráfica y diccionarios.
import assert from "node:assert/strict";
import { canLaunch, change, estimate, plot, progress, startDefaults, suggest, variables, type ShapeJob, type ShapePoint, type ShapeStart } from "../../src/lib/mdaoShape";
import { mdaoShapeEn, mdaoShapeEs } from "../../src/lib/i18n/mdaoShape";

const start: ShapeStart = { job_id: "aj-1", title: "Ala", created_at: "", cl: 0.4, cd: 0.02, min_safety_factor: 5, order: 2, size_m: 1.24, up: "z", laps: 4, lap_seconds: 30 };
const r = suggest([start], "Forma");
assert.deepEqual([r.start_job_id, r.direction, r.max_move_mm, r.stress], ["aj-1", "z", 3.7, "yield"]);
assert.equal(canLaunch(r), true);
assert.equal(canLaunch(suggest([], "Forma")), false); // sin lazo convergido no se lanza
for (const bad of [{ steps: 0 }, { steps: 2.5 }, { max_move_mm: 0 }, { points: [0, 1, 1] }, { points: [6, 6, 6] }, { title: " " }]) assert.equal(canLaunch({ ...r, ...bad } as typeof r), false);
assert.equal(variables(r), 12);
// Sin límite elástico no se puede dejar pedido «margen ≥ 0» al cambiar de partida.
assert.equal(startDefaults({ ...start, min_safety_factor: null }, "yield").stress, "keep");
assert.equal(startDefaults(start, "yield").stress, "yield");
// La partida también es un lazo entero.
assert.deepEqual(estimate(start, { ...r, steps: 5 }), { cfd: 24, fem: 6, adjoints: 15, minutes: 12 });
assert.equal(estimate(undefined, r), null);

assert.equal(change(0.02, 0.019)?.toFixed(6), "-5.000000");
assert.equal(change(-2, -1), 50);
assert.equal(change(0, 1), null);

const point = (k: number, verdict: ShapePoint["verdict"], q?: number): ShapePoint => ({ k, verdict, q, violation: 0 });
assert.equal(plot([point(0, "start", 2)], 100, 10), null);
const p = plot([point(0, "start", 2), point(1, "violates", 1), point(2, "failed"), point(3, "best", 1.5), point(4, "rejected", 3)], 100, 10)!;
assert.deepEqual(p.dots.map((d) => [d.k, d.x, d.y]), [[0, 0, 5], [1, 25, 10], [3, 75, 7.5], [4, 100, 0]]);
assert.equal(p.best, "M0,5H75V7.5H100"); // el que incumple no baja la línea del mejor
assert.ok(plot([point(0, "start", 2), point(1, "best", 2)], 100, 10)!.dots.every((d) => d.y === 5));

const job = (n: number, status: ShapeJob["status"]) => ({ status, request: { steps: 3 }, points: Array(n) }) as unknown as ShapeJob;
assert.deepEqual([progress(job(0, "running")), progress(job(2, "running")), progress(job(4, "running")), progress(job(2, "done"))], [0, 0.5, 0.97, 1]);

const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [`${k}:${[...v.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort()}`] : keys(v).map((x) => `${k}.${x}`)));
assert.deepEqual(keys(mdaoShapeEs), keys(mdaoShapeEn)); // mismas claves y mismos huecos
console.log("mdao-shape: OK");
