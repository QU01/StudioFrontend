// MD-4: exploración de un sistema y su tarjeta de aprobación. Render de servidor, sin jsdom:
//   npx tsx scripts/harness/exploration.mts
// `fixtures/exploration.json` sale del backend de verdad (`exploration_service` sobre Sellar): plan, exploración
// terminada, sin ningún dato y cancelada. La carga de la tarjeta se monta aquí como la hace `agent_tools.system_exploration_run`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const FRONT = new URL("../../", import.meta.url).href;
const req = createRequire(FRONT + "package.json");
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
const { LocaleProvider, translate } = await import(FRONT + "src/lib/i18n/index.tsx");
const lib = await import(FRONT + "src/lib/systemsExploration.ts");
const V = await import(FRONT + "src/components/systems/ExplorationViews.tsx");
const P = await import(FRONT + "src/components/systems/ExplorationPanel.tsx");
const { CampaignsPanel } = await import(FRONT + "src/components/systems/CampaignsPanel.tsx");
const { HitlCard } = await import(FRONT + "src/components/agent/cockpit/HitlCard.tsx");
const { ExplorationHitlContent, readExplorationRun } = await import(FRONT + "src/components/agent/cockpit/ExplorationHitlContent.tsx");

type Detail = import("../../src/lib/systemsTypes").ExplorationDetail;
const fx = JSON.parse(readFileSync(new URL("./fixtures/exploration.json", import.meta.url), "utf8"));
const h = React.createElement;
const en = (k: string, v?: Record<string, unknown>) => translate("en", k, v); // el render de servidor sale en inglés
const seen: string[] = [];
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const html = (node: unknown) => {
  const out = renderToStaticMarkup(h(LocaleProvider, null, node)) as string;
  seen.push(out);
  return out;
};
const count = (s: string, needle: string) => s.split(needle).length - 1;
const clone = structuredClone;
const noop = () => {};

// ── Panel montado en la pestaña Campañas, también sin modos ni campañas ──────
const tab = (spec: unknown, onLaunch?: () => void) => html(h(CampaignsPanel, {
  name: "sellar", version: "1.0.0", spec, active: true, visible: true, campaigns: [], initialCampaignId: null, residualFilter: null,
  onClearResidualFilter: noop, onLaunch }));
const absent = tab(fx.spec_absent, noop);
assert.ok(absent.includes('data-exploration-problem="absent"') && text(absent).includes(en("exploration.problem.absent")));
assert.ok(absent.includes("metadatos.optimizacion") && absent.includes("mdo-problem/1.0") && !absent.includes(en("exploration.form.plan")));
const declared = tab(fx.spec, noop);
assert.ok(declared.includes('data-exploration-problem="ok"') && declared.includes(en("exploration.form.plan")));
assert.ok(declared.includes("REQ-Y1") && text(declared).includes("minimize f"));
const retired = tab(fx.spec);
assert.ok(!retired.includes(en("exploration.form.plan")) && retired.includes(en("exploration.form.retired")));
const broken = clone(fx.spec);
broken.metadatos.optimizacion.variables[0].min = 99;
assert.ok(tab(broken, noop).includes('data-exploration-problem="unreadable"'));

// ── Petición: el presupuesto es obligatorio y lo que queda en blanco no viaja ─
const form = { campaigns: "20", hours: "1,5", initialSamples: "", batch: "", seed: "", confirm: "", capIterations: "", capRuns: "", initialValues: "", templates: "", accel: "ninguna" };
const build = (patch: object) => P.buildExplorationRequest({ ...form, ...patch }, en);
assert.deepEqual(build({}).req, { presupuesto: { max_campanas: 20, max_horas: 1.5 } });
assert.deepEqual(JSON.parse(JSON.stringify(build({ initialValues: "IF-21.y2 = 5", accel: "anderson", seed: "7", confirm: "3" }).req)),
  { presupuesto: { max_campanas: 20, max_horas: 1.5 }, campana: { aceleracion: "anderson", valores_iniciales: { "IF-21.y2": 5 } }, busqueda: { semilla: 7, confirmar: 3 } });
for (const [patch, key] of [[{ campaigns: "" }, "campaigns"], [{ campaigns: "2.5" }, "campaigns"], [{ hours: "0" }, "hours"], [{ hours: "" }, "hours"],
  [{ templates: "[1]" }, "templates"], [{ batch: "99" }, "batch"], [{ initialValues: "IF" }, "initialValues"]] as const) {
  const r = build(patch);
  assert.ok(r.req === null && r.errors[key], key);
}

// ── Plan ─────────────────────────────────────────────────────────────────────
const planView = (plan: unknown, accepted = {}) => html(h(V.ExplorationPlanView, { plan, accepted, busy: false, onAccept: noop, onLaunch: noop }));
const launchButton = (s: string) => s.match(new RegExp(`<button[^>]*>(?=${en("exploration.plan.launch")})`))?.[0] ?? null;
for (const plan of [fx.plan_blocked, fx.plan_loop]) {
  const s = planView(plan);
  assert.ok(s.includes('data-exploration-plan="blocked"') && text(s).includes(plan.errores[0].mensaje.slice(0, 40)) && launchButton(s) === null);
}
const plan = planView(fx.plan);
assert.ok(launchButton(plan) && !/ disabled/.test(launchButton(plan)!));
for (const needle of [en("exploration.plan.maxCampaigns", { n: 5 }), en("exploration.plan.maxHours", { n: 1 }), en("exploration.plan.formulations.monolitica"),
  en("exploration.plan.levels.S1"), "es un muestreo, no una optimización", "REQ-Y1, REQ-Y2", fx.plan.plan_hash.slice(0, 12)]) assert.ok(text(plan).includes(needle), needle);
const drifted = { ...fx.plan, deriva: [{ node_id: "disciplina_1", hash: "abc", cambios: ["modelo"] }], modos: ["crucero", "despegue"] };
assert.ok(/ disabled/.test(launchButton(planView(drifted))!) && !/ disabled/.test(launchButton(planView(drifted, { disciplina_1: true }))!));
assert.ok(text(planView(drifted)).includes(en("exploration.plan.perPoint", { n: 2 })));

// ── Resultado ────────────────────────────────────────────────────────────────
const result = (detail: Detail) => html(h(V.ExplorationResultView, { detail, problem: lib.readProblem(detail.plan?.problema) }));
const status = (s: unknown) => html(h(P.ExplorationStatusView, { status: s }));

// En marcha: lo mejor hasta ahora, sin llamarlo recomendado.
const running = { ...clone(fx.cancelled), estado: "en_marcha", causa: null, terminada_en: null };
assert.ok(status(running).includes('data-exploration-state="en_marcha"') && text(status(running)).includes("5 of 9"));
const live = result(running);
assert.ok(live.includes('data-exploration-outcome="soFar"') && !live.includes(en("exploration.result.recommended")));
assert.ok(text(live).includes("8.1544"));
// Durante el muestreo inicial no hay `ronda`, y entre rondas va atrasada: mandan las filas.
for (const estado of ["en_marcha", "interrumpida"]) {
  const sampling = result({ ...clone(running), estado, ronda: null });
  assert.ok(sampling.includes('data-exploration-outcome="soFar"') && text(sampling).includes("8.1544"));
}
const lagging = clone(running);
lagging.ronda.mejor = { x: lagging.evaluaciones[1].x, objetivos: lagging.evaluaciones[1].objetivos };
assert.equal(lib.outcomeOf(lagging, lagging.plan.problema.objetivos).best.n, 4);
const early = { ...clone(running), ronda: null, evaluaciones: [] };
assert.equal(text(result(early)).trim(), "");
const notYet = { ...clone(running), ronda: null, evaluaciones: clone(fx.none.evaluaciones) };
assert.ok(result(notYet).includes('data-exploration-outcome="noneYet"'));

// Terminada con mejor: recomendado frente a la partida, con la mejora y el requisito al límite.
const done = result(fx.done);
assert.ok(done.includes('data-exploration-outcome="recommended"') && text(done).includes(en("exploration.result.better", { p: "83.9 %" })));
assert.ok(text(done).includes(en("exploration.result.atLimit", { ids: "REQ-Y1" })));
assert.ok(done.includes('data-exploration-chart="trend"') && count(done, 'data-exploration-row="cumple"') === 13);

// Confirmada con otras semillas: pierde con la segunda, así que se dice y se enseña cada pareja. Un bundle anterior no la trae.
assert.ok(!done.includes("data-exploration-confirmation"));
const point = (f: number, factible = true) => ({ estado: "dato", causa: null, detalle: "", objetivos: { f }, factible });
const repeated = clone(fx.done);
repeated.bundle.confirmacion = { objetivo: "f", semillas: [6, 7], confirmada: false, motivo: null, dispersion_partida: 0.021,
  pares: [{ semilla: 6, partida: point(30), mejor: point(20), gana: true }, { semilla: 7, partida: point(30), mejor: point(19, false), gana: false }] };
const twice = result(repeated);
assert.ok(twice.includes('data-exploration-confirmation="no"') && text(twice).includes(en("exploration.confirm.no", { won: 1, total: 2 })));
assert.ok(text(twice).includes(en("exploration.confirm.fails")) && text(twice).includes("2.1 %"));

// Tras reanudar, un punto repetido llega fuera de orden: la partida sigue siendo el primero y la tabla va por número.
const resumed = clone(fx.cancelled);
resumed.evaluaciones[0].n = 9;
assert.equal(lib.outcomeOf(resumed, resumed.plan.problema.objetivos).reference.objetivos.f, fx.done.bundle.referencia.objetivos.f);
assert.ok(/ 2 +Complies/.test(text(result(resumed)).split(en("exploration.table.time"))[1].slice(0, 20)));

// Terminada sin ningún dato: no se afirma que no exista un diseño válido.
const none = result(fx.none);
assert.ok(none.includes('data-exploration-outcome="noneData"') && !none.includes(en("exploration.result.noneFeasible")));
assert.equal(count(none, 'data-exploration-row="sin_dato"'), 4);
assert.ok(!none.includes('data-exploration-row="incumple"') && text(none).includes(en("exploration.cause.sin_acoplar")) && none.includes("IF-21.y2"));
const allFail = clone(fx.none);
allFail.evaluaciones = [fx.done.evaluaciones.find((r: Detail["evaluaciones"][number]) => r.estado === "dato" && !r.factible)];
assert.ok(result(allFail).includes('data-exploration-outcome="noneFeasible"'));

// Sin dato frente a incumple en la misma exploración: etiqueta, porqué y sitio en el gráfico distintos.
const mixed = clone(fx.done);
mixed.evaluaciones.push({ ...clone(fx.none.evaluaciones[0]), n: 15, causa: "causa_nueva", detalle: "d" });
const both = result(mixed);
assert.deepEqual(lib.countKinds(mixed.evaluaciones), { cumple: 13, incumple: 1, sin_dato: 1 });
assert.equal(count(both, 'data-exploration-row="incumple"'), 1);
assert.equal(count(both, 'data-exploration-row="sin_dato"'), 1);
assert.ok(text(both).includes(en("exploration.table.over", { id: "REQ-Y1", p: "0.0301 %" })) && text(both).includes("causa_nueva: d"));
assert.equal(count(both, 'data-chart-point="sin_dato"'), 1);
assert.equal(count(both, 'data-chart-point="incumple"'), 1);
// El punto que incumple tiene el f más bajo de todos y no puede ser el mejor.
const fail = mixed.evaluaciones.find((r: Detail["evaluaciones"][number]) => lib.pointKind(r) === "incumple");
assert.ok(lib.bestSoFar(mixed.evaluaciones, { qoi: "f", direccion: "min" }).at(-1).best > fail.objetivos.f);
assert.equal(lib.bestSoFar(mixed.evaluaciones, { qoi: "f", direccion: "min" }).at(-1).best, fx.done.bundle.mejor.objetivos.f);

// Dos objetivos: frente sólo con los que cumplen; tres: tabla.
const two = clone(mixed);
two.plan.problema.objetivos.push({ qoi: "h", direccion: "max" });
two.bundle = null;
for (const r of two.evaluaciones) if (r.estado === "dato") r.objetivos.h = r.objetivos.f;
const objectives = two.plan.problema.objetivos;
assert.equal(lib.front(two.evaluaciones, objectives).length, 13); // f mínimo y h = f máximo: nadie domina a nadie
assert.equal(lib.front(two.evaluaciones, [objectives[0], { qoi: "h", direccion: "min" }]).length, 1);
// Compromiso: con f mínimo y h = f máximo, el más cercano al ideal está a mitad de camino y no en un extremo.
const middle = lib.bestOf(two.evaluaciones, objectives).objetivos.f;
assert.equal(middle, 20.763999140329126);
const pareto = result(two);
assert.ok(pareto.includes('data-exploration-chart="front"') && text(pareto).includes(en("exploration.chart.noDataCount", { n: 1 })));
two.plan.problema.objetivos.push({ qoi: "k", direccion: "min" });
assert.ok(text(result(two)).includes(en("exploration.chart.three")));

// Reanudar: sólo lo que paró antes de tiempo y con el plan aprobado todavía vigente. Un punto es el mismo por su x.
assert.deepEqual([fx.cancelled, fx.done, running, { estado: "cancelada", causa: "plan_obsoleto_en_cola" }, { estado: "interrumpida", causa: "reinicio" }].map(lib.canResume),
  [true, false, false, false, true]);
assert.ok(status({ ...fx.done, estado: "raro", causa: "otra" }).includes("raro"));
assert.equal(lib.formatSig(2.1e-5, "es"), "2,1E-5");

// ── Tarjeta ──────────────────────────────────────────────────────────────────
const payload = {
  kind: "system_exploration_run", ref: "sellar@1.0.0", plan_hash: fx.plan.plan_hash, request_sha256: "a".repeat(64),
  resumen: {
    objetivos: fx.plan.problema.objetivos, variables: fx.plan.problema.variables, restricciones: fx.plan.restricciones, formulacion: "monolitica", escalon: "S1",
    presupuesto: { max_campanas: 24, max_horas: 6.5 }, referencia: fx.plan.referencia, hojas: Object.keys(fx.plan.hojas), deriva_aceptada: ["disciplina_2"], avisos: fx.plan.avisos,
    multipunto: null as unknown, modos: [] as unknown[], avisos_total: fx.plan.avisos.length,
  },
};
const card = (p: unknown) => html(h(HitlCard, { confirmId: "c1", tool: "system_exploration_run", hint: "elimina sellar", payload: p, status: "pending", verdicts: {}, onRespond: noop }));
const approve = (s: string) => s.match(/<button[^>]*>/)![0];
const good = card(payload), body = text(good);
assert.ok(!/ disabled/.test(approve(good)) && body.includes(en("exploration.hitl.approve")));
const budget = text(good.slice(good.indexOf('data-testid="exploration-budget"')));
assert.ok(/24 +campaigns at most/.test(budget) && /6\.5 +hours at most/.test(budget));
for (const needle of ["minimize f", "sellar@1.0.0", "REQ-Y1, REQ-Y2", "es un muestreo", "disciplina_2", "z1"]) assert.ok(body.includes(needle), needle);
assert.ok(readExplorationRun({ ...payload, resumen: { ...payload.resumen, deriva_aceptada: { disciplina_2: "abc" } } })!.drift[0] === "disciplina_2");
const r = payload.resumen;
const multi = text(card({ ...payload, resumen: { ...r, multipunto: { agregado: "peor_caso", pesos: { crucero: 2, despegue: 1 } }, modos: ["crucero", "despegue"], avisos_total: r.avisos.length + 3 } }));
for (const needle of ["crucero × 2, despegue × 1", "Each point costs 2 campaigns", "3 more warnings", en("exploration.problem.worst")]) assert.ok(multi.includes(needle), needle);
assert.ok(!body.includes("Each point costs") && !body.includes("more warnings"));
for (const bad of [null, {}, { ...payload, kind: "otro" }, { ...payload, plan_hash: "" }, { ...payload, resumen: null },
  ...[{ presupuesto: undefined }, { presupuesto: { max_campanas: 24 } }, { presupuesto: { max_campanas: "24", max_horas: 1 } }, { objetivos: [] }, { variables: [{}] },
    { restricciones: undefined }, { deriva_aceptada: undefined }, { deriva_aceptada: [{}] }, { avisos: undefined }, { formulacion: "x" },
    { multipunto: undefined }, { multipunto: { agregado: "x", pesos: { a: 1 } } }, { multipunto: { agregado: "ponderado", pesos: { a: 1 } }, modos: [] }, { modos: undefined }, { avisos_total: 0 }].map((p) => ({ ...payload, resumen: { ...r, ...p } }))]) {
  const s = card(bad);
  assert.ok(readExplorationRun(bad) === null && / disabled/.test(approve(s)) && s.includes(en("exploration.hitl.unreadable")), JSON.stringify(bad)?.slice(0, 80));
}
const evil = clone(payload);
evil.resumen.avisos_total = 1;
evil.resumen.avisos = [{ campo: "", regla: "x", mensaje: "<img src=x onerror=alert(1)>" }];
assert.ok(!html(h(ExplorationHitlContent, { payload: evil })).includes("<img"));

// ── Claves de i18n, en los dos idiomas ───────────────────────────────────────
for (const s of seen) assert.ok(!/exploration\.[a-zA-Z_]+[.\w]*/.test(text(s)), text(s).match(/.{30}exploration\.[a-zA-Z_.]+/)?.[0]);
if (process.env.HTML_OUT) (await import("node:fs")).writeFileSync(process.env.HTML_OUT, JSON.stringify({ absent, declared, plan: planView(drifted), live, done, both, pareto, none, good, status: status(running) }));
console.log("exploration: OK");
