// Estudios MDO desde la app: unidades de pantalla, petición que sale del formulario y lo que se enseña del plan y del resultado.
//   npx -y tsx@4.23.13 scripts/harness/mdao-scenarios.mts
// `fixtures/mdao-scenarios.json` sale del backend de verdad: el modelo creado desde un lazo aeroelástico pequeño, el plan de un
// barrido de ángulo y sus dos puntos resueltos con el solver.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { ScenModel, ScenPlan, ScenStatus } from "../../src/lib/mdaoScenarios";

const FRONT = new URL("../../", import.meta.url).href;
const req = createRequire(FRONT + "package.json");
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
const lib = await import(FRONT + "src/lib/mdaoScenarios.ts");
const V = await import(FRONT + "src/components/cad/mdao/ScenarioViews.tsx");
const P = await import(FRONT + "src/components/cad/mdao/ScenarioPanel.tsx");
const L = await import(FRONT + "src/components/cad/mdao/LoopModelForm.tsx");
const { mdaoScenariosEn, mdaoScenariosEs } = await import(FRONT + "src/lib/i18n/mdaoScenarios.ts");
const { en } = await import(FRONT + "src/lib/i18n/en.ts");
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");

const fx = JSON.parse(readFileSync(new URL("./fixtures/mdao-scenarios.json", import.meta.url), "utf8")) as { model: ScenModel; plan: ScenPlan; optimize: ScenPlan; queued: ScenStatus; done: ScenStatus; loops: unknown[] };
const m = fx.model;
const theta = (n: string) => m.theta.find((x) => x.name === n)!;
const value = (r: { request: { values: { field: string; value: unknown }[] } }, f: string) => r.request.values.find((v) => v.field === f)?.value;

// Unidades: el ángulo se escribe en grados y al modelo va su tangente; el módulo, en GPa.
assert.equal(lib.showTheta(Math.tan(Math.PI / 60), theta("tan_alpha")), "3°");
assert.equal(lib.showTheta(7e10, { ...theta("modulo_E") }), "70 GPa");
for (const x of m.theta) assert.ok(Math.abs(lib.toModel(lib.fromModel(x.max, x.input), x.input) / x.max - 1) < 1e-12);

// El formulario parte del punto del lazo y sus topes redondeados no se salen del rango.
const form = lib.initialForm(m);
assert.deepEqual(form.theta, { tan_alpha: "2", mach: "0.5", modulo_E: "1" });
const point = lib.buildRequest(m, form);
assert.equal(value(point, "theta.tan_alpha"), theta("tan_alpha").start);
const edge = lib.buildRequest(m, { ...form, theta: { ...form.theta, tan_alpha: "5" } });
assert.equal(value(edge, "theta.tan_alpha"), theta("tan_alpha").max);
assert.deepEqual(lib.buildRequest(m, { ...form, theta: { ...form.theta, mach: "" } }), { missing: "theta" });

// El barrido va repartido en grados, y la variable barrida no viaja además como fija.
const sweep = lib.buildRequest(m, { ...form, scenario: "sweep", sweep: { theta: "tan_alpha", lo: "1", hi: "3", n: "3" } });
const angles = (value(sweep, "sweep.values") as number[]).map((v) => (Math.atan(v) * 180) / Math.PI);
assert.ok([1, 2, 3].every((a, i) => Math.abs(angles[i] - a) < 1e-9));
assert.equal(value(sweep, "theta.tan_alpha"), undefined);
for (const bad of [{ lo: "3", hi: "1", n: "3" }, { lo: "1", hi: "3", n: "1" }, { lo: "", hi: "3", n: "3" }]) assert.deepEqual(lib.buildRequest(m, { ...form, scenario: "sweep", sweep: { theta: "mach", ...bad } }), { missing: "sweep" });

// Optimizar pide un objetivo y no lleva θ fijas.
assert.deepEqual(lib.buildRequest(m, { ...form, scenario: "optimize" }), { missing: "objective" });
const opt = lib.buildRequest(m, { ...form, scenario: "optimize", objective: { cl: "max", cd: "" }, limits: { margen: { min: "0.5", max: "" } } });
assert.deepEqual([value(opt, "objective.cl"), value(opt, "objective.cd"), value(opt, "limit.margen.min"), value(opt, "bounds.modulo_E.hi")], ["max", undefined, 0.5, theta("modulo_E").max]);
assert.ok(!opt.request.values.some((v: { field: string }) => v.field.startsWith("theta.")));

assert.equal(lib.fineChange(1.1, 1)!.toFixed(3), "0.100");
assert.equal(lib.fineChange(1, 0), null);
assert.deepEqual(lib.recommendedTheta({ request: { bounds: { a: [0, 1], b: [0, 1] } }, recommended: { theta: [0.1, 0.2] } }), { a: 0.1, b: 0.2 });
assert.equal(lib.progress(fx.done), 1);

// Render de servidor, que sale en inglés. El fragmento se cuelga aquí de su sitio por si la pestaña aún no está registrada.
const keys = (o: object, base = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [base + k] : keys(v, `${base}${k}.`)));
assert.deepEqual(keys(mdaoScenariosEn), keys(mdaoScenariosEs));
(en.mdao as Record<string, unknown>).scen = mdaoScenariosEn;
const html = (node: unknown) => (renderToStaticMarkup(React.createElement(LocaleProvider, null, node)) as string).replace(/&#x27;/g, "'");
const noop = () => {};
const card = (st: ScenStatus) => html(React.createElement(V.StatusCard, { st, model: m, busy: false, onStop: noop, onFix: noop }));
const plan = html(React.createElement(V.PlanView, { plan: fx.plan, model: m, busy: false, onLaunch: noop, onDiscard: noop }));
const done = card(fx.done);
const pages = [plan, done, card({ ...fx.done, status: "running", verdict: undefined }), html(React.createElement(V.PlanView, { plan: fx.optimize, model: m, busy: false, onLaunch: noop, onDiscard: noop })),
  html(React.createElement(L.LoopModelForm, { loops: fx.loops, onCreated: noop })), ...lib.SCENARIOS.map((scenario: string) => html(React.createElement(P.ScenarioForm, { model: m, form: { ...form, scenario }, edit: noop })))];
assert.ok(plan.includes("1° · 3°") && plan.includes("1 GPa"), "el plan va en grados y GPa");
assert.equal((done.match(/data-state="done"/g) ?? []).length, 2);
assert.ok(done.includes("Angle of attack") && done.includes("See the air") && done.includes(mdaoScenariosEn.verdict.warn));
for (const page of pages) assert.equal(page.match(/mdao\.scen\.[\w.-]+|\{\w+\}/), null, "clave sin texto o hueco sin rellenar");
console.log("mdao-scenarios: OK");
