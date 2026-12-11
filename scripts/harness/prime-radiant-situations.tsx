// ADR 0014 harness: situations view, numeric and conditional questions. Fixtures only.
// Run from frontend/: node scripts/run-prime-radiant-harness.mjs scripts/harness/prime-radiant-situations.tsx
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { JSDOM } = require(path.join(process.env.PR_HARNESS_MODULES!, "jsdom"));
const dom = new JSDOM(
  '<!doctype html><html class="dark"><head></head><body><p>Vista de prueba — datos simulados</p><div id="view"></div></body></html>',
  { url: "http://127.0.0.1:8000" },
);
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  self: dom.window,
  IS_REACT_ACT_ENVIRONMENT: true,
  // jsdom has no ResizeObserver; @xyflow (simulation graph) needs one.
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
dom.window.localStorage.setItem("quasar.locale", "es");
const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");

const S = "5".repeat(32);
const days = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const config = {
  analysts: [
    { lens: "Realismo", provider: "codex", model_id: "gpt-fixed", training_cutoff: null },
    { lens: "Economía", provider: "claude_code", model_id: "claude-fixed", training_cutoff: null },
  ],
  d1_model: "liquid/d1",
  d1_training_cutoff: "2026-10-03T00:00:00+00:00",
  d1_runs: 3,
  budget_usd: 5,
};
const decomposition = {
  drivers: [0, 1, 2].map((i) => ({ name: "Factor " + i, description: "Mecanismo " + i, evidence_ids: [] })),
  uncertainties: [
    { key: "ceasefire", text: "¿Habrá alto el fuego?", rules: "Fuente oficial.", closes_at: days(200), kind: "binary", search_queries: [],
      data_series: [{ source: "fred", id: "UNRATE" }] },
    { key: "sanctions", text: "¿Qué régimen de sanciones habrá?", rules: "Gaceta oficial.", closes_at: days(200), kind: "choice",
      options: [{ id: "lifted", label: "Levantadas" }, { id: "kept", label: "Mantenidas" }, { id: "tightened", label: "Endurecidas" }], search_queries: [] },
  ],
  branches: ["yes", "no"].flatMap((c) => ["lifted", "kept", "tightened"].map((s) => ({
    key: c + "_" + s, name: "Rama " + c + " " + s, narrative: "Narrativa de " + c + " " + s,
    outcomes: [{ uncertainty: "ceasefire", outcome: c }, { uncertainty: "sanctions", outcome: s }],
  }))),
  signposts: [{ key: "talks", text: "¿Se reanudan las conversaciones?", rules: "Comunicado.", closes_at: days(30), kind: "binary", favors: ["yes_lifted"], series: null, search_queries: [] }],
  wildcards: [{ key: "coup", text: "¿Habrá intento de golpe?", rules: "Prensa.", closes_at: days(300), kind: "binary", series: null, search_queries: [] }],
};
const q = (id: string, text: string, extra: Record<string, unknown> = {}) => ({
  id, text, rules: "Reglas.", closes_at: days(200), outcome: null, resolved_at: null, conditions: [], ...extra,
});
const sanctionsOptions = decomposition.uncertainties[1].options;
const memberQuestions = [
  q("1".repeat(32), "¿Habrá alto el fuego?"),
  q("2".repeat(32), "¿Qué régimen de sanciones habrá?", { kind: "choice", options: sanctionsOptions, conditions: [{ question_id: "1".repeat(32), outcome: 1 }], condition_status: "pending" }),
  q("3".repeat(32), "¿Qué régimen de sanciones habrá?", { kind: "choice", options: sanctionsOptions, conditions: [{ question_id: "1".repeat(32), outcome: 0 }], condition_status: "pending" }),
  q("4".repeat(32), "¿Qué régimen de sanciones habrá?", { kind: "choice", options: sanctionsOptions }),
  q("6".repeat(32), "¿Se reanudan las conversaciones?", { closes_at: days(30) }),
  q("7".repeat(32), "¿Habrá intento de golpe?", { closes_at: days(300) }),
];
const members = [
  { question_id: "1".repeat(32), key: "ceasefire", role: "uncertainty", uncertainty: "ceasefire", path: [], series: null, favors: [] },
  { question_id: "2".repeat(32), key: "sanctions__yes", role: "conditional", uncertainty: "sanctions", path: [{ uncertainty: "ceasefire", outcome: "yes" }], series: null, favors: [] },
  { question_id: "3".repeat(32), key: "sanctions__no", role: "conditional", uncertainty: "sanctions", path: [{ uncertainty: "ceasefire", outcome: "no" }], series: null, favors: [] },
  { question_id: "4".repeat(32), key: "sanctions__check", role: "check", uncertainty: "sanctions", path: [], series: null, favors: [] },
  { question_id: "6".repeat(32), key: "talks", role: "signpost", uncertainty: null, path: [], series: null, favors: ["yes_lifted"] },
  { question_id: "7".repeat(32), key: "coup", role: "wildcard", uncertainty: null, path: [], series: null, favors: [] },
];
const branchP: Record<string, number> = { yes_lifted: 0.33, yes_kept: 0.11, yes_tightened: 0.11, no_lifted: 0.09, no_kept: 0.09, no_tightened: 0.27 };
const snapshot = {
  computed_at: days(0),
  branches: decomposition.branches.map((b) => ({ key: b.key, name: b.name, p: branchP[b.key] })),
  complete: true, missing: [], derived_marginals: {}, realized_branch: null,
  coherence: { conditional: [{ uncertainty: "sanctions", direct: {}, derived: {}, gap: 0.21, flagged: true }], series: {} },
  members: [
    { key: "ceasefire", role: "uncertainty", question_id: "1".repeat(32), outcome: null, condition_status: "none", p: 0.55, distribution: null, as_of: days(0), calibrator: "identity", calibrator_guard: false },
    { key: "sanctions__yes", role: "conditional", question_id: "2".repeat(32), outcome: null, condition_status: "pending", p: null, distribution: { lifted: 0.6, kept: 0.2, tightened: 0.2 }, as_of: days(0), calibrator: "identity", calibrator_guard: true },
    { key: "talks", role: "signpost", question_id: "6".repeat(32), outcome: null, condition_status: "none", p: 0.4, distribution: null, as_of: days(0), calibrator: "identity", calibrator_guard: false },
  ],
  alerts: [],
};
let state: "proposed" | "approved" = "proposed";
const dataStatus = {
  enabled: ["fred", "worldbank", "imf"],
  fred: { configured: true, from_env: false },
  acled: { configured: false, email: null, expires_at: null },
};
const view = () => ({
  id: S, title: "Disputa comercial", description: "¿Cómo evolucionará la disputa?", horizon_end: days(700),
  created_at: days(-1), status: state, decomposition, approved_at: state === "approved" ? days(0) : null,
  members: state === "approved" ? members : [], tracking: null, memory_size: 4,
  ...(state === "proposed" ? { plan_problems: [], planned_questions: 7 } : { questions: memberQuestions, current: snapshot }),
  warnings: ["long_range"], live_run_id: null, data_sources: dataStatus,
  simulation: { run_id: "8".repeat(32), uncertainty: "ceasefire", status: "completed", revised: true,
    bifurcations: [{ text: "Si ActorA corta el crédito en el turno 2, hay recesión en 4 de 5 corridas.", citations: ["1:2"] }] },
});
const trajectory = () => state === "approved"
  ? [0.2, 0.33].map((p, i) => ({
      computed_at: days(i - 2), origin: i ? "tracking" : "manual", run_id: "r" + i, complete: true, realized_branch: null,
      branches: decomposition.branches.map((b) => ({ key: b.key, name: b.name, p: b.key === "yes_lifted" ? p : (1 - p) / 5 })),
      alerts: i ? [{ type: "branch_moved", branch: "yes_lifted", from: 0.2, to: 0.33 }] : [],
    }))
  : [];
const report = { members: [], resolved_scored: 0, signposts_resolved: 0, branch_score: null, snapshots: 2, note: "Solo se puntúa lo resuelto." };

const calls: { method: string; url: string; body: unknown }[] = [];
globalThis.fetch = (async (input: RequestInfo, init?: RequestInit) => {
  const url = String(input);
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  calls.push({ method, url, body });
  let payload: unknown = {};
  const base = "/api/prime-radiant/situations/" + S;
  if (url.endsWith("/api/prime-radiant/data-sources")) payload = dataStatus;
  else if (url.endsWith("/data-sources/preview")) payload = { id: "e", source: "FRED", url: "https://fred.stlouisfed.org/series/UNRATE",
    event_time: days(-30), known_time: days(0), summary: "Unemployment Rate (Percent)\nLatest observed: 4.3 on 2025-09-01" };
  else if (url.endsWith("/api/prime-radiant/situations")) payload = [{ id: S, title: "Disputa comercial", status: state, horizon_end: days(700), created_at: days(-1), members: 0, tracking: null }];
  else if (url.endsWith(base) || url.endsWith(base + "/decomposition")) payload = view();
  else if (url.endsWith(base + "/approve")) { state = "approved"; payload = view(); }
  else if (url.endsWith(base + "/trajectory")) payload = trajectory();
  else if (url.endsWith(base + "/report")) payload = report;
  else if (url.endsWith(base + "/forecast")) payload = { run_id: "9".repeat(32), status: "started", n: 6 };
  else if (url.endsWith(base + "/tracking") || url.endsWith(base + "/resolve")) payload = view();
  else if (url.includes("/forecasts/")) payload = { run_id: "9".repeat(32), status: "running", phase: "forecast", completed: 2, n: 6, current: "sanctions__no" };
  return { ok: true, status: 200, json: async () => payload } as Response;
}) as typeof fetch;

const { LocaleProvider } = await import("../../src/lib/i18n");
const { SituationsView } = await import("../../src/components/prime-radiant/SituationsView");
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const root = createRoot(document.getElementById("view")!);
await act(async () => {
  root.render(React.createElement(LocaleProvider, null, React.createElement(SituationsView, {
    config, validSwarm: true, enabled: true, onOpenQuestion: () => {}, onChanged: () => {},
  })));
  await delay(80);
});
const text = () => document.getElementById("view")!.textContent ?? "";
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(label)) ?? null;
async function click(element: Element | null) {
  assert(element, "missing element");
  await act(async () => { (element as HTMLElement).click(); await delay(60); });
}
async function type(element: Element | null, value: string) {
  assert(element);
  const proto = element instanceof dom.window.HTMLTextAreaElement ? dom.window.HTMLTextAreaElement.prototype
    : element instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new dom.window.Event(element instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
    await delay(30);
  });
}
function save(name: string) {
  const output = process.env.PR_ARTIFACT_DIR!;
  const css = fs.readFileSync(path.join(output, "styles.css"), "utf8");
  document.documentElement.setAttribute("lang", "es");
  fs.writeFileSync(path.join(output, name + ".html"), dom.serialize().replace("</head>", "<style>" + css + "</style></head>"));
}

// Proposal to review.
assert(text().includes("Propuesta por revisar"));
assert(text().includes("las ramas a más de un año son exploratorias"));
assert(text().includes("Se crearán 7 preguntas"));
assert(button("Aprobar y crear 7 preguntas"));
// ADR 0015: data sources, series and the simulator proposer.
assert(text().includes("Fuentes de datos") && text().includes("Habilitadas: fred, worldbank, imf"));
assert(text().includes("Clave de FRED configurada") && text().includes("Conectar ACLED"));
assert(text().includes("fred:UNRATE"));
assert(text().includes("Propuestas del simulador") && text().includes("La propuesta se revisó con estas bifurcaciones."));
assert(text().includes("Si ActorA corta el crédito"));
assert(text().includes("Configura el simulador en la pestaña Enjambre"), "no simulator configured in this swarm");
await click(button("Comprobar"));
assert(text().includes("Latest observed: 4.3"));
const editor = [...document.querySelectorAll("div")].find((d) => d.firstElementChild?.textContent === "Series de datos")!;
await type(editor.querySelector("select"), "worldbank");
const inputs = editor.querySelectorAll("input");
await type(inputs[0], "NY.GDP.MKTP.KD.ZG");
await type(inputs[1], "mex");
await click([...editor.querySelectorAll("button")].find((b) => b.textContent === "Añadir serie")!);
assert(text().includes("worldbank:NY.GDP.MKTP.KD.ZG:MEX"));
save("situations-proposed");
const nameInput = [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith("Nombre"))?.querySelector("input");
await type(nameInput!, "Tregua con alivio");
assert(text().includes("Cambios sin guardar"));
await click(button("Aprobar y crear 7 preguntas"));
const order = calls.filter((c) => c.method !== "GET" && c.url.includes("/situations/")).map((c) => c.method + " " + c.url.split("/").pop());
assert.deepEqual(order.slice(0, 2), ["PUT decomposition", "POST approve"]);
const saved = calls.find((c) => c.url.endsWith("/decomposition"))!.body as typeof decomposition;
assert.equal(saved.branches[0].name, "Tregua con alivio");
assert.deepEqual(
  (saved.uncertainties[0] as { data_series: { source: string; id: string; country?: string }[] }).data_series,
  [{ source: "fred", id: "UNRATE" }, { source: "worldbank", id: "NY.GDP.MKTP.KD.ZG", country: "MEX" }],
);

// Approved: branches by the chain rule, tree, coherence, trajectory.
await act(async () => { await delay(80); });
assert(text().includes("Aprobada"));
const branchOrder = [...document.querySelectorAll("li .text-\\[14px\\]")].map((e) => e.textContent);
assert.equal(branchOrder[0], "Rama yes lifted", "branches are sorted by probability");
assert(text().includes("33.0%") && text().includes("27.0%"));
assert(text().includes("Condicional") && text().includes("si ceasefire = Sí") && text().includes("si ceasefire = No"));
assert(text().includes("Verificación (sin condición)"));
assert(text().includes("Levantadas 60.0%"));
assert(document.querySelector("[title='Calibrador no aplicado fuera de su horizonte']"));
assert(text().includes("Diferencia grande"));
assert.equal(document.querySelectorAll("svg[aria-label=trajectory] polyline").length, 6);
assert(text().includes("seguimiento") && text().includes("Rama yes lifted: 20.0% → 33.0%"));
save("situations-approved");

// Forecast review: one budget per open question.
await click(button("Repronosticar situación"));
let dialog = document.querySelector("[role=dialog]")!;
assert(dialog.textContent?.includes("6 preguntas × USD 5.00 = tope USD 30.00"), dialog.textContent ?? "");
assert(dialog.textContent?.includes("nunca ejecutan el simulador"));
await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Confirmar")!);
const launch = calls.find((c) => c.url.endsWith("/forecast"))!;
assert.equal((launch.body as { accept_cost: boolean }).accept_cost, true);

// Tracking: recurring approval with total cap.
const endsInput = [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith("Hasta"))?.querySelector("input");
await type(endsInput!, "2027-03-01T12:00");
await click(button("Programar seguimiento"));
dialog = document.querySelector("[role=dialog]")!;
assert(dialog.textContent?.includes("aprobación de gasto recurrente"));
assert(dialog.textContent?.includes("Cada 14 días") && dialog.textContent?.includes("tope total USD 20.00"));
assert(dialog.textContent?.includes("no limita el cupo"), "CLI note for subscription providers");
save("situations-tracking-review");
await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Confirmar")!);
const plan = calls.find((c) => c.url.endsWith("/tracking") && c.method === "PUT")!.body as Record<string, unknown>;
assert.equal(plan.cadence_days, 14);
assert.equal(plan.budget_total_usd, 20);
assert.equal(plan.accept_cost, true);

// Resolving an uncertainty uses the draft ids.
const resolveRow = [...document.querySelectorAll("div")].find((d) => d.textContent?.startsWith("Resolver «ceasefire» como"));
await click([...resolveRow!.querySelectorAll("button")].find((b) => b.textContent === "Sí")!);
const resolved = calls.find((c) => c.url.endsWith("/resolve"))!.body as Record<string, unknown>;
assert.equal(resolved.key, "ceasefire");
assert.equal(resolved.outcome, "yes");

console.log("situations harness: ok · artifacts in " + process.env.PR_ARTIFACT_DIR);
process.exit(0);
