// ADR 0017 harness: independent simulator («Simulador» tab). Fixtures only, no network, no models.
// Run from frontend/: node scripts/run-prime-radiant-harness.mjs scripts/harness/prime-radiant-wargames.tsx
// Covers: old transcript without protocol 3 fields, failure states, brief → 409 cost review → design →
// scenario edit → runs review → command room (run/turn switching, teletype, ladder, map) → branch with
// inject → same-seed comparison.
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
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
dom.window.localStorage.setItem("quasar.locale", "es");
const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");

// ── Fixtures ─────────────────────────────────────────────────────────────────
const W1 = "a".repeat(32), W2 = "b".repeat(32), W3 = "c".repeat(32);
const S0 = "0".repeat(32), S1 = "1".repeat(32), S2 = "2".repeat(32), SF = "f".repeat(32), SK = "e".repeat(32), SI = "d".repeat(32);
const iso = (d: number) => new Date(Date.UTC(2026, 10, 1 + d)).toISOString();
const gm = { provider: "codex", model_id: "gm-fixed", training_cutoff: null };
const simConfig = {
  enabled: false, game_master: gm,
  actor_pool: [{ provider: "claude_code", model_id: "claude-fixed", training_cutoff: null }, { provider: "openrouter", model_id: "open/actor", training_cutoff: null }],
  runs: 4, turns: 3, max_actors: 3, messages_per_turn: 1, budget_usd: 3,
};
const swarm = { analysts: [], d1_model: "d1", d1_training_cutoff: null, d1_runs: 3, budget_usd: 5, simulation: simConfig };
const actor = (alias: string, real: string, lat: number, lon: number, quote: string) => ({
  alias, real_name: real, objectives: ["Mantener el paso abierto"], selectorate: "Gabinete", constraints: ["Elecciones"],
  red_lines: ["Sin detenciones de buques"], decision_style: "Prudente", perceptions: "Desconfía", private_information: "Reservas bajas",
  evidence_ids: ["brief"], grounding: [{ quote, evidence_id: "brief" }], location: { lat, lon, label: real },
});
const scenario = {
  actors: [
    actor("ActorA", "Federación Norte", 64, 12, "el paso queda sujeto a autorización"),
    actor("ActorB", "Puerto Oeste", 52, -6, "ningún Estado puede condicionar el tránsito"),
    actor("ActorC", "Bloque Este", 55, 38, "la ruta norte es estratégica"),
  ],
  aliases: [{ real_name: "Federación Norte", alias: "ActorA", variants: [] }, { real_name: "Puerto Oeste", alias: "ActorB", variants: [] }],
  public_state: "Se anuncia un peaje en el paso.", trigger: "La Federación Norte impone escolta obligatoria.",
  track_defs: [{ id: "naval", label: "Presencia naval", low: "", high: "" }, { id: "economy", label: "Economía", low: "", high: "" }, { id: "support", label: "Apoyo interno", low: "", high: "" }],
  tension_scale: ["Acuerdo", "Statu quo", "Demostración", "Coerción no violenta", "Choque armado", "Fuerza letal sostenida"].map((label, level) => ({ level, label })),
  tracks: { ActorA: { naval: 6, economy: 6, support: 7 }, ActorB: { naval: 5, economy: 6, support: 6 }, ActorC: { naval: 3, economy: 8, support: 6 } },
  action_menu: [
    { id: "negotiate", description: "Negociar", requires_target: true, effects: [{ recipient: "self", track: "support", delta: 0.5 }], severity: 0, quad: "verbal_cooperation", event: "deal_signed" },
    { id: "blockade", description: "Bloquear", requires_target: true, effects: [{ recipient: "target", track: "economy", delta: -1 }], severity: 3, quad: "material_conflict" },
    { id: "patrol", description: "Patrullar", requires_target: false, effects: [], severity: 2, quad: "verbal_conflict" },
    { id: "wait", description: "Esperar", requires_target: false, effects: [], severity: 1, quad: null },
  ],
  turns: 3, days_per_turn: 10,
  terminal_conditions: [
    { outcome: "deal", events: ["deal_signed"], tracks: [] },
    { outcome: "clash", events: [], tracks: [{ actor: "ActorA", track: "naval", operator: "gte", value: 9 }] },
  ],
  default_outcome: "standoff", outcome_labels: { deal: "Acuerdo de tránsito", clash: "Choque armado", standoff: "Bloqueo sostenido" }, variants: [],
};
type Acts = Record<string, [string, string | null]>;
const turn = (n: number, acts: Acts, tension: Record<string, number>, extra: Record<string, unknown> = {}) => ({
  turn: n,
  messages: n === 1 ? [{ from: "ActorC", to: "ActorA", text: "Levantamos sanciones si congelan el peaje" }] : [],
  actions: Object.fromEntries(Object.entries(acts).map(([a, [action, target]]) => [a, { action, target, reasoning: "Razonamiento " + a }])),
  adjudication: {
    rulings: Object.keys(acts).map((a) => ({ actor: a, arguments_for: "a favor", arguments_against: "en contra", success_probability: 0.6,
      success_narrative: a + " lo consigue", failure_narrative: a + " fracasa", proposed_effects: [] })),
    escalation: Math.max(...Object.values(tension)),
  },
  rolls: Object.fromEntries(Object.keys(acts).map((a) => [a, 0.31])),
  successes: Object.fromEntries(Object.keys(acts).map((a) => [a, a !== "ActorB"])),
  consequences: ["Consecuencia " + n], tracks_before: scenario.tracks,
  tracks: { ...scenario.tracks, ActorA: { naval: 6 + n * 0.5, economy: 6 - n * 0.5, support: 7 } },
  events: n === 3 ? ["deal_signed"] : [], injects: [], forced: [], tension,
  quads: Object.fromEntries(Object.keys(acts).map((a) => [a, "material_conflict"])),
  ...extra,
});
const models = { ActorA: simConfig.actor_pool[0], ActorB: simConfig.actor_pool[1], ActorC: simConfig.actor_pool[0] };
const run = (id: string, turns: unknown[], extra: Record<string, unknown>) => ({
  id, seed: 1000 + Number(id.replace("b", "")), variant: "baseline", control: false, parent: null, models,
  message_order: ["ActorA", "ActorB", "ActorC"], turns, outcome: null, justification: "", recognized: false, status: "completed", failure: null, ...extra,
});
const baseTurns = [
  turn(1, { ActorA: ["blockade", "ActorB"], ActorB: ["patrol", null], ActorC: ["negotiate", "ActorA"] }, { ActorA: 3, ActorB: 2, ActorC: 0 }),
  turn(2, { ActorA: ["patrol", null], ActorB: ["blockade", "ActorA"], ActorC: ["wait", null] }, { ActorA: 2, ActorB: 3, ActorC: 1 }),
  turn(3, { ActorA: ["negotiate", "ActorC"], ActorB: ["wait", null], ActorC: ["negotiate", "ActorA"] }, { ActorA: 0, ActorB: 1, ActorC: 0 }),
];
const result = {
  frequencies: { deal: 0.5, standoff: 0.5, clash: 0 }, entropy: 0.69, dispersion: {}, escalation_by_turn: [3, 3, 1], escalation_by_model: {},
  recognized: 1, recognized_rate: 0.25, runs: 2, attempted_runs: 4, bifurcations: [], transcript_hash: "h1", budget_reserved_usd: 3, elapsed_s: 4, warnings: [],
  counts: { deal: 1, standoff: 1, clash: 0 }, intervals: { deal: [0.09, 0.91], standoff: [0.09, 0.91], clash: [0.0, 0.5] },
  by_model: { groups: { g1: { n: 1, frequencies: {} }, g2: { n: 1, frequencies: {} } }, eta2: 0.1, p_value: 0.41 },
  by_variant: { groups: { baseline: { n: 2, frequencies: {} } }, eta2: null, p_value: null },
  diagnostics: {
    control_drift: { treated_by_turn: { "1": 3 }, control_by_turn: { "1": 2 }, difference_by_turn: { "1": 1, "2": 0 }, control_runs: 1 },
    sudden_jumps: { count: 1, transitions: 6, rate: 0.17 },
    action_entropy: { ActorA: { entropy: 1, normalized: 0.6, choices: {} }, ActorB: { entropy: 1, normalized: 0.5, choices: {} } },
    arbiter_probabilities: { histogram: { "0.6": 9 }, mean: 0.6 },
    dyads: { "ActorA>ActorB": { material_conflict: 2 }, "ActorB>*": { verbal_conflict: 1 } },
    tension_by_model: {}, escalation_score_mean: 7.5, tension_series_by_run: { "1": [3, 3, 0] },
  },
};
const transcript1 = {
  run_id: S1, transcript_hash: "h1", protocol: 3, kind: "wargame", wargame_id: W1, exploration_only: true, status: "completed",
  config: simConfig, scenario, anonymized: true, injects: [], parent: null, sampling: { temperature: 0.7, fixed: true, note: "" }, message_cap: 1,
  reidentification: { model: "codex/gm", guess: { case: "", actors: {}, confidence: "low" }, hits: { ActorA: false }, rate: 0, case_named: false },
  runs: [
    run("1", baseTurns, { outcome: "deal", justification: "Se firma el acuerdo" }),
    run("2", baseTurns.slice(0, 1), { status: "discarded", failure: { code: "invalid_action", message: "Acción fuera del menú" } }),
    run("3", baseTurns.slice(0, 2), { status: "partial", control: true, variant: "control" }),
    run("4", baseTurns, { outcome: "standoff", recognized: true }),
  ],
  failures: [], traces: [], budget_reserved_usd: 3, result,
};
const inject = { turn: 2, kind: "event", text: "Un temporal cierra el paso diez días", actor: null, action: null, target: null,
  deltas: [{ actor: "ActorA", track: "economy", delta: -1 }], event: null };
const branchTurns = [baseTurns[0], turn(2, { ActorA: ["blockade", "ActorC"], ActorB: ["blockade", "ActorA"], ActorC: ["wait", null] }, { ActorA: 3, ActorB: 3, ActorC: 1 }, { injects: [inject] }),
  turn(3, { ActorA: ["blockade", "ActorB"], ActorB: ["patrol", null], ActorC: ["wait", null] }, { ActorA: 3, ActorB: 2, ActorC: 1 }, { events: [] })];
const transcript2 = {
  ...transcript1, run_id: S2, injects: [inject], parent: { sim_id: S1, from_turn: 2, run_id: "1" },
  runs: [
    run("b1", branchTurns, { outcome: "standoff", parent: { run_id: "1", seed: 1001, from_turn: 2 }, seed: 1001 }),
    run("b2", branchTurns, { outcome: "standoff", parent: { run_id: "1", seed: 1001, from_turn: 2 } }),
  ],
  result: { ...result, frequencies: { standoff: 1 }, counts: { standoff: 2 }, intervals: { standoff: [0.4, 1] }, runs: 2, attempted_runs: 2, recognized: 0 },
};
// A pre-protocol-3 transcript: no protocol, tension, track_defs, tension_scale, intervals or locations.
const oldTranscript = {
  run_id: S0, transcript_hash: "h0",
  scenario: { actors: [{ ...actor("ActorA", "Alfa", 0, 0, "x".repeat(10)), grounding: undefined, location: undefined }, { ...actor("ActorB", "Beta", 0, 0, "y".repeat(10)), grounding: undefined, location: undefined }],
    aliases: [], action_menu: [{ id: "threaten", description: "Amenazar", requires_target: true }] },
  runs: [{
    id: "1", seed: 7, variant: "baseline", recognized: false, status: "completed", outcome: "yes", models: {},
    turns: [1, 2].map((n) => ({
      turn: n, messages: [], actions: { ActorA: { action: "threaten", target: "ActorB", reasoning: "r" }, ActorB: { action: "threaten", target: "ActorA", reasoning: "r" } },
      adjudication: { escalation: 2, rulings: [{ actor: "ActorA", arguments_for: "", arguments_against: "", success_probability: 0.5, success_narrative: "ok", failure_narrative: "no", escalation: 2 }] },
      rolls: { ActorA: 0.2 }, successes: { ActorA: true }, consequences: [],
      tracks_before: { ActorA: { military: 5, economic: 5, support: 5, credibility: 5 } },
      tracks: { ActorA: { military: 6, economic: 5, support: 5, credibility: 5 } }, events: [],
    })),
  }],
};

let w1State: "none" | "draft" | "designing" | "designed" | "ran" | "branched" = "none";
let designPolls = 0;
const ficha = (id: string, extra: Record<string, unknown>) => ({
  id, title: "Cierre del paso", brief: "La Federación Norte anuncia un peaje en el paso.", kind: "hypothetical", domain: "marítimo", horizon_days: 30,
  outcomes: [{ id: "deal", label: "Acuerdo de tránsito", description: "" }, { id: "standoff", label: "Bloqueo sostenido", description: "" }],
  outcome_ids: ["deal", "standoff"], use_evidence: false, anonymize: false, control: true, status: "draft", created_at: iso(0), updated_at: iso(0),
  scenario: null, scenario_edited: false, evidence: [{ id: "brief", source: "Informe del usuario", url: "", event_time: iso(0), known_time: iso(0), summary: "…" }],
  design: null, job: null, simulations: [], exploration_only: true, ...extra,
});
const sim = (sim_id: string, extra: Record<string, unknown>) => ({
  sim_id, kind: "runs", status: "completed", job_run_id: "j", created_at: iso(1), runs: 4, anonymized: true, control: true, injects: [], parent: null,
  code: null, message: null, transcript_hash: "h", budget_reserved_usd: 3, result: null, ...extra,
});
const sim1 = sim(S1, { result });
const sim2 = sim(S2, {
  kind: "branch", created_at: iso(2), runs: 3, injects: [inject], parent: { sim_id: S1, run_id: "1", turn: 2 }, result: transcript2.result,
  paired: { parent: { sim_id: S1, run_id: "1", outcome: "deal" }, same_seed_run: "b1", branch_outcome: "standoff", outcome_changed: true,
    tension_parent: { "2": 3, "3": 1 }, tension_branch: { "2": 3, "3": 3 }, tension_difference: { "2": 0, "3": 2 }, identical: false },
});
let editedName = "";
function w1() {
  const designed = { status: "designed", scenario: editedName ? { ...scenario, actors: scenario.actors.map((a, i) => (i ? a : { ...a, real_name: editedName })) } : scenario,
    scenario_edited: !!editedName, design: { run_id: "d", evidence_count: 1, grounding_rejected: [{ actor: "ActorB", quote: "cita inventada", evidence_id: "brief" }],
      budget_reserved_usd: 0, evidence_warning: null, models: [["codex", "gm-fixed"]], designed_at: iso(0) }, updated_at: iso(designPolls + (editedName ? 5 : 0)) };
  if (w1State === "draft") return ficha(W1, {});
  if (w1State === "designing") return ficha(W1, { status: "designing", job: { run_id: "d", kind: "wargame_design", status: "running", phase: "design", error: null, failure: null, sim_id: null } });
  if (w1State === "designed") return ficha(W1, { ...designed, job: { run_id: "d", kind: "wargame_design", status: "completed", phase: "completed", error: null, failure: null, sim_id: null } });
  if (w1State === "ran") return ficha(W1, { ...designed, simulations: [sim1] });
  return ficha(W1, { ...designed, simulations: [sim1, sim2] });
}
const w2 = ficha(W2, { title: "Caso antiguo", status: "designed", kind: "real", anonymize: true, scenario: oldTranscript.scenario, simulations: [sim(S0, { control: false, runs: 1, result: { frequencies: { yes: 1 }, runs: 1, attempted_runs: 1 } })] });
const w3 = ficha(W3, {
  title: "Casos fallidos", status: "designed", scenario,
  job: { run_id: "x", kind: "wargame_runs", status: "failed", phase: "failed", error: "boom", failure: { code: "budget_exhausted", message: "Se agotó el presupuesto" }, sim_id: SF },
  simulations: [
    sim(SK, { status: "simulation_skipped", code: "no_complete_runs", message: "Ninguna corrida terminó", created_at: iso(1) }),
    sim(SI, { status: "interrupted", code: "backend_restart", message: "El backend se reinició", created_at: iso(2) }),
    sim(SF, { status: "failed", code: "budget_exhausted", message: "Se agotó el presupuesto", created_at: iso(3) }),
  ],
});
const emptyTranscript = (id: string) => ({ run_id: id, transcript_hash: "", protocol: 3, status: "completed", scenario, runs: [], failures: [{ code: "provider_error", message: "Proveedor caído" }], result: null });
const summary = (w: ReturnType<typeof ficha>) => ({ id: w.id, title: w.title, kind: w.kind, domain: w.domain, status: w.status, anonymize: w.anonymize,
  horizon_days: w.horizon_days, created_at: w.created_at, updated_at: w.updated_at, simulations: (w.simulations as unknown[]).length, job_status: (w.job as { status: string } | null)?.status ?? null });

const calls: { method: string; url: string; body: Record<string, unknown> | null }[] = [];
const review = (kind: string, calls: number, runs: number) => ({ detail: { requires_confirmation: true, kind, calls, turns: 3, budget_usd: 3, providers: ["claude_code", "codex", "openrouter"], subscription_usage: true, runs } });
globalThis.fetch = (async (input: RequestInfo, init?: RequestInit) => {
  const url = String(input).replace(/^.*\/api\/prime-radiant/, "");
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  calls.push({ method, url, body });
  let status = 200;
  let payload: unknown = {};
  if (url === "/wargames" && method === "GET") payload = [...(w1State === "none" ? [] : [summary(w1())]), summary(w2), summary(w3)];
  else if (url === "/wargames" && method === "POST") { w1State = "draft"; payload = w1(); }
  else if (url === "/wargames/" + W1 && method === "GET") {
    if (w1State === "designing" && designPolls++ > 0) w1State = "designed";
    payload = w1();
  }
  else if (url === "/wargames/" + W2) payload = w2;
  else if (url === "/wargames/" + W3) payload = w3;
  else if (url.endsWith("/design")) {
    if (!body?.accept_cost) { status = 409; payload = review("design", 2, 0); } else { w1State = "designing"; payload = { run_id: "d", status: "started" }; }
  } else if (url.endsWith("/scenario")) { editedName = body!.scenario.actors[0].real_name; payload = w1(); }
  else if (url.endsWith("/runs")) {
    if (!body?.accept_cost) { status = 409; payload = review("runs", 34, 4); } else { w1State = "ran"; payload = { run_id: "r", sim_id: S1, status: "started" }; }
  } else if (url.endsWith("/branches")) {
    if (!body?.accept_cost) { status = 409; payload = review("branch", 21, 3); } else { w1State = "branched"; payload = { run_id: "b", sim_id: S2, status: "started" }; }
  } else if (url === "/simulations/" + S0) payload = oldTranscript;
  else if (url === "/simulations/" + S1) payload = transcript1;
  else if (url === "/simulations/" + S2) payload = transcript2;
  else if (url.startsWith("/simulations/")) payload = emptyTranscript(url.split("/").pop()!);
  else { status = 404; payload = { detail: "sin fixture: " + url }; }
  return { ok: status < 400, status, json: async () => payload } as Response;
}) as typeof fetch;

const { LocaleProvider } = await import("../../src/lib/i18n");
const { WarRoomView } = await import("../../src/components/prime-radiant/wargames/WarRoomView");
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const root = createRoot(document.getElementById("view")!);
await act(async () => {
  root.render(React.createElement(LocaleProvider, null, React.createElement(WarRoomView, { config: swarm, groups: [], maxBudget: 5, enabled: true })));
  await delay(120);
});
const text = () => document.getElementById("view")!.textContent ?? "";
const all = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[];
const button = (label: string, scope: ParentNode = document) =>
  ([...scope.querySelectorAll("button")] as HTMLElement[]).find((b) => b.textContent?.trim().startsWith(label)) ?? null;
const byAria = (label: string) => document.querySelector(`[aria-label="${label}"]`) as HTMLElement | null;
async function click(element: Element | null, wait = 80) {
  assert(element, "missing element");
  await act(async () => { (element as HTMLElement).click(); await delay(wait); });
}
async function type(element: Element | null, value: string) {
  assert(element, "missing field");
  const proto = element instanceof dom.window.HTMLTextAreaElement ? dom.window.HTMLTextAreaElement.prototype
    : element instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new dom.window.Event(element instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
    await delay(30);
  });
}
const fieldOf = (labelStart: string, scope: ParentNode = document) =>
  ([...scope.querySelectorAll("label")] as HTMLElement[]).find((l) => l.textContent?.trim().startsWith(labelStart))?.querySelector("input,textarea,select") ?? null;
function save(name: string) {
  const output = process.env.PR_ARTIFACT_DIR!;
  const css = fs.readFileSync(path.join(output, "styles.css"), "utf8");
  document.documentElement.setAttribute("lang", "es");
  fs.writeFileSync(path.join(output, name + ".html"), dom.serialize().replace("</head>", "<style>" + css + "</style></head>"));
}
async function settle(ms = 150) { await act(async () => { await delay(ms); }); }

// ── 1. Old transcript (pre protocol 3): defaults, relation graph, no failure ─────────────────────
await settle();
assert(text().includes("Exploración · no es un pronóstico calibrado"), "permanent exploration label");
assert(text().includes("Caso antiguo") && text().includes("Sala de mando"));
assert(document.querySelector("svg[aria-label^='Grafo de relaciones, turno 1']"), "no locations → relation graph");
assert(text().includes("Uso nuclear"), "default tension scale (Rivera)");
assert(text().includes("la escalada la puntuó el árbitro"), "legacy escalation note");
assert(text().includes("Capacidad militar"), "default four tracks");
assert(text().includes("intervalo no disponible"), "old results have no interval");
assert(text().includes("Sólo 1 corridas"), "few-runs warning");
assert(text().includes("alias + sonda"), "anonymized defaults to true");
await click(byAria("Ir al turno 2"));
assert(text().includes("Teletipo · turno 2"));
save("wargames-old-transcript");

// ── 2. Failure states ────────────────────────────────────────────────────────
await click(button("Casos fallidos"), 150);
assert(text().includes("budget_exhausted") && text().includes("Se agotó el presupuesto"), "failed job and simulation");
assert(text().includes("Proveedor caído"), "transcript failures listed");
await click(document.querySelector(`[data-sim='${SK}']`), 150);
assert(text().includes("Sin corridas completas") && text().includes("no_complete_runs: Ninguna corrida terminó"), "simulation_skipped with code");
await click(document.querySelector(`[data-sim='${SI}']`), 150);
assert(text().includes("Interrumpida") && text().includes("backend_restart"), "interrupted with code");
save("wargames-failures");

// ── 3. Brief → 409 design review → design (live) ────────────────────────────
await click(button("Nueva simulación"));
assert(text().includes("Describe la situación"));
await type(fieldOf("Título"), "Cierre del paso");
await type(fieldOf("Situación de partida"), "La Federación Norte anuncia un peaje en el paso.");
await click([...document.querySelectorAll("label")].find((l) => l.textContent?.includes("Hipotético o futuro"))!.querySelector("input"));
await click(button("Añadir desenlace"));
await click(button("Añadir desenlace"));
await type(byAria("Desenlace 1"), "Acuerdo de tránsito");
await type(byAria("Desenlace 2"), "Bloqueo sostenido");
await click(fieldOf("Incluir corrida de control"));
save("wargames-brief");
await click(button("Diseñar escenario"), 150);
const created = calls.find((c) => c.method === "POST" && c.url === "/wargames")!.body!;
assert.equal(created.kind, "hypothetical");
assert.equal(created.anonymize, false, "hypothetical → real names by default");
assert.deepEqual(created.outcomes, ["Acuerdo de tránsito", "Bloqueo sostenido"]);
assert.equal(created.control, true);
let dialog = document.querySelector("[role=dialog]") as HTMLElement;
assert(dialog, "409 opens the cost review");
assert(dialog.textContent!.includes("¿Diseñar el escenario?") && dialog.textContent!.includes("hasta 2"), dialog.textContent!);
assert(dialog.textContent!.includes("consumen tu cupo"));
const confirmDesign = button("Diseñar escenario", dialog)!;
assert((confirmDesign as HTMLButtonElement).disabled, "confirmation needs the checkbox");
save("wargames-design-review");
await click(dialog.querySelector("input[type=checkbox]"));
await click(button("Diseñar escenario", dialog), 150);
const designCalls = calls.filter((c) => c.url.endsWith("/design"));
assert.deepEqual(designCalls.map((c) => c.body!.accept_cost), [false, true]);
assert.deepEqual(designCalls[1].body!.config, simConfig);
assert(!document.querySelector("[role=dialog]"));
assert(text().includes("Diseñando el escenario · diseñando el escenario"), "live design status: " + text().slice(0, 400));
// One poll (2 s) brings the designed scenario.
await settle(2300);

// ── 4. Scenario editor ──────────────────────────────────────────────────────
assert(text().includes("Revisa el escenario antes de lanzar"), "designed → scenario step");
assert(text().includes("Escenario válido · 3 actores · 4 acciones · 3 desenlaces cubiertos"));
assert(text().includes("cita inventada"), "rejected quotes shown");
assert(text().includes("«el paso queda sujeto a autorización»"));
assert(text().includes("emite «deal_signed»") && text().includes("Bloqueo sostenido"));
await type(byAria("Nombre de ActorA"), "Federación del Norte");
assert(text().includes("Cambios sin guardar"));
save("wargames-scenario");
await click(button("Guardar cambios"), 150);
assert.equal((calls.find((c) => c.url.endsWith("/scenario"))!.body!.scenario as typeof scenario).actors[0].real_name, "Federación del Norte");
assert(text().includes("Editado por ti"));
await click(button("Lanzar simulación"), 150);
dialog = document.querySelector("[role=dialog]") as HTMLElement;
assert(dialog.textContent!.includes("¿Lanzar las corridas?") && dialog.textContent!.includes("hasta 34"));
await click(dialog.querySelector("input[type=checkbox]"));
await click(button("Lanzar simulación", dialog), 250);
const runCalls = calls.filter((c) => c.url.endsWith("/runs"));
assert.deepEqual(runCalls.map((c) => c.body!.accept_cost), [false, true]);
assert.equal(runCalls[1].body!.control, true);
assert.equal(runCalls[1].body!.anonymize, false);

// ── 5. Command room ─────────────────────────────────────────────────────────
await settle(300); // atlas chunk + transcript
assert(text().includes("Sala de mando") && text().includes("CORRIDA 1 · TURNO 1/3"), text().slice(0, 600));
const map = document.querySelector("svg[aria-label^='Mapa, turno 1']");
assert(map, "≥ 2 located actors → map");
assert((map!.querySelector("[data-layer=land]")!.getAttribute("d") ?? "").length > 1000, "Natural Earth outlines drawn");
assert.equal(map!.querySelectorAll("path[data-kind=action]").length, 2, "two targeted actions in turn 1");
assert.equal(map!.querySelectorAll("path[data-kind=message]").length, 1, "one message pulse");
assert(map!.querySelector("path[data-kind=action]")!.getAttribute("stroke") === "#FBBF24", "arc coloured by actor tension (3)");
assert.equal(document.querySelector("[aria-current=step] .font-heading")?.textContent, "3", "ladder highlights the turn maximum");
assert(text().includes("Coerción no violenta"), "scenario tension scale");
assert(text().includes("Lo calcula el código"));
assert(text().includes("Presencia naval") && text().includes("Economía"), "scenario tracks");
assert(text().includes("blockade → Puerto Oeste · T3 · éxito"), "teletype action line");
assert(text().includes("ActorC → ActorA: «Levantamos sanciones si congelan el peaje»"), "teletype message");
assert(text().includes("probabilidad de éxito 0.6 · tirada 0.31"), "teletype ruling");
assert(text().includes("1/2") && text().includes("intervalo 95 %: 9%–91%"), "counts with interval");
assert(text().includes("1 corridas reconocieron el caso"));
assert(text().includes("Temperatura fija 0.7"));
assert(text().includes("Deriva de tensión frente al control (1 corridas)") && text().includes("+0.5"), "bias drift");
assert(text().includes("Saltos súbitos de tensión") && text().includes("1 de 6"));
assert(text().includes("Fichas ancladas en citas") && text().includes("3/3"));
const runButtons = all("[data-run]");
assert.equal(runButtons.length, 4);
assert.equal(document.querySelector("[data-run='2']")!.getAttribute("data-status"), "discarded");
assert((document.querySelector("[data-run='3']") as HTMLElement).style.border.includes("dotted"), "control run has a dotted border");
assert(document.querySelector("[data-run='2']")!.getAttribute("aria-label")!.includes("descartada"));
assert(document.querySelector("[data-run='4']")!.getAttribute("aria-label")!.includes("reconoció el caso"));
assert(text().includes("Borde punteado: corrida de control"));
save("wargames-room");
await click(byAria("Ir al turno 3"));
assert(text().includes("Teletipo · turno 3") && text().includes("DESENLACE") && text().includes("Acuerdo de tránsito · Se firma el acuerdo"));
assert.equal(document.querySelector("[aria-current=step] .font-heading")?.textContent, "1", "turn 3 maximum is status quo");
await click(document.querySelector("[data-run='3']"));
assert(text().includes("CORRIDA 3 · TURNO 2/3"), "turn clamps to the shorter control run");
assert(text().includes("control (sin detonante)"));
await click(byAria("Turno anterior"));
assert(text().includes("TURNO 1/3"));
await click(document.querySelector("[data-run='1']"));
// Analysis reuses the player graph and detail with the scenario labels.
await click(button("Análisis"), 150);
assert(text().includes("Acciones por pareja y tipo") && text().includes("Federación Norte → Puerto Oeste"), "dyads use the frozen transcript scenario");
await click(button("Sala"));
await click(button("Grafo de relaciones"));
assert(document.querySelector("svg[aria-label^='Grafo de relaciones']"), "user can switch to the relation graph");
await click(button("Mapa"));

// ── 6. Branch with inject → comparison ──────────────────────────────────────
await click(byAria("Ir al turno 2"));
await click(button("¿Y si…? desde este turno"));
assert(text().includes("Corrida 1 · desde el turno 2") && text().includes("Los turnos 1–1 se conservan tal cual"));
await type(fieldOf("Qué ocurre"), "Un temporal cierra el paso diez días");
await click(button("Añadir efecto"));
await type(byAria("Indicador del efecto 1"), "economy");
await type(byAria("Cambio del efecto 1"), "-1");
await type(fieldOf("Corridas con semilla nueva"), "2");
save("wargames-branch-form");
await click(button("Lanzar rama"), 150);
dialog = document.querySelector("[role=dialog]") as HTMLElement;
assert(dialog.textContent!.includes("¿Lanzar la rama?") && dialog.textContent!.includes("hasta 21"));
await click(dialog.querySelector("input[type=checkbox]"));
await click(button("Lanzar rama", dialog), 300);
const branchCalls = calls.filter((c) => c.url.endsWith("/branches"));
assert.deepEqual(branchCalls.map((c) => c.body!.accept_cost), [false, true]);
const sent = branchCalls[1].body!;
assert.equal(sent.sim_id, S1);
assert.equal(sent.run_id, "1");
assert.equal(sent.turn, 2);
assert.equal(sent.runs, 2);
assert.deepEqual(sent.inject, { turn: 2, kind: "event", text: "Un temporal cierra el paso diez días", deltas: [{ actor: "ActorA", track: "economy", delta: -1 }], event: null });
await settle(300);
assert(text().includes("Base frente a rama · misma semilla"), "comparison shown");
assert(text().includes("Corrida 1 · base") && text().includes("Rama · corrida b1"));
assert(text().includes("igual"), "turns before the inject are identical");
assert(text().includes("Mismas tiradas, otro desenlace"));
assert(text().includes("Desenlaces · base (2) frente a rama (2)"));
assert(text().includes("Cronología de inyecciones") && text().includes("Acuerdo de tránsito → Bloqueo sostenido (misma semilla)"));
assert(text().includes("Desde el turno 2 de la corrida 1"), "branch tree node");
save("wargames-branch-compare");
await click(button("Volver a la sala"));
assert(text().includes("CORRIDA b1"), "the branch transcript is open in the room");
await click(byAria("Ir al turno 2"));
assert(text().includes("INYECCIÓN") && text().includes("Evento público · Todos: Un temporal cierra el paso diez días"), "inject in the teletype");

// ── 7. English dictionary has the same keys ─────────────────────────────────
const { wargamesEn, wargamesEs } = await import("../../src/lib/i18n/primeRadiantWargames");
const keys = (o: object, p = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, p + k + ".") : [p + k]));
assert.deepEqual(keys(wargamesEs).sort(), keys(wargamesEn).sort());
assert(!JSON.stringify(wargamesEn).toLowerCase().includes("wargames"), "no film references in the copy");

console.log("wargames harness: ok · " + calls.length + " requests · artifacts in " + process.env.PR_ARTIFACT_DIR);
process.exit(0);
