// Fixtures are confined to this test harness, never written to the application ledger.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { JSDOM } = require(path.join(process.env.PR_HARNESS_MODULES!, "jsdom"));
const dom = new JSDOM(
  '<!doctype html><html class="dark"><head></head><body><p>Vista de prueba — datos simulados</p><div id="indicator"></div><div id="view"></div></body></html>',
  { url: "http://127.0.0.1:8000" },
);
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  self: dom.window,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
// The view is translatable; the harness asserts the Spanish copy.
dom.window.localStorage.setItem("quasar.locale", "es");
const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");
const { renderToStaticMarkup } = require("react-dom/server");

const catalog = [
  {
    provider: "claude_code",
    label: "Claude Code",
    status: "ok",
    models: [{ id: "claude-fixed", label: "Claude fijado", vision: true }],
  },
  {
    provider: "codex",
    label: "Codex",
    status: "ok",
    models: [{ id: "gpt-fixed", label: "GPT fijado", vision: true }],
  },
  {
    provider: "openrouter",
    label: "OpenRouter",
    status: "ok",
    models: [{ id: "deepseek/fixed", label: "DeepSeek fijado", vision: null }],
  },
  {
    provider: "gemini",
    label: "Gemini",
    status: "error",
    error: "Catálogo no disponible",
    models: [],
  },
];
let status = {
  provider: "claude_code",
  model_id: "claude-fixed",
  api_base: null,
  configured: true,
};
const question = {
  id: "a".repeat(32),
  text: "¿Habrá un acuerdo firmado antes del 1 de noviembre?",
  rules: "Sí si el acuerdo se publica en el registro oficial.",
  closes_at: "2026-11-01T00:00:00+00:00",
  outcome: null,
  resolved_at: null,
};
let run: unknown = null;
// Multiple-choice question with a finished run (distribution per option).
const choiceQuestion = {
  id: "c".repeat(32),
  text: "¿Qué tipo de acuerdo se anunciará?",
  rules: "El comunicado oficial decide.",
  closes_at: "2026-12-01T00:00:00+00:00",
  kind: "choice",
  options: [
    { id: "acuerdo_total", label: "Acuerdo total" },
    { id: "acuerdo_parcial", label: "Acuerdo parcial" },
    { id: "ninguna", label: "Ninguna de las anteriores" },
  ],
  outcome: null,
  resolved_at: null,
};
const simulation = {
  frequencies: { acuerdo_total: 0.25, acuerdo_parcial: 0.5, ninguna: 0.25 }, entropy: 0.7,
  dispersion: { acuerdo_total: 0, acuerdo_parcial: 0.25, ninguna: 0.25 },
  escalation_by_turn: [1, 2], escalation_by_model: { "codex/gpt-fixed": 1.5 },
  recognized: 0, recognized_rate: 0, recognized_completed: 0, recognized_frequencies: {}, runs: 2, attempted_runs: 2,
  bifurcations: [{ text: "La concesión abrió una bifurcación de negociación.", citations: ["1:1", "2:2"] }],
  transcript_hash: "fixture-only".repeat(6), budget_reserved_usd: 0, elapsed_s: 5, warnings: [],
};
const turnFixture = (turn: number) => ({
  turn, messages: [{ from: "ActorA", to: "ActorB", text: "Oferta de negociación" }],
  actions: { ActorA: { action: "negotiate", target: "ActorB", reasoning: "Evitar escalada" } },
  adjudication: { escalation: turn, rulings: [{ actor: "ActorA", arguments_for: "Hay incentivos económicos",
    arguments_against: "Presión doméstica", success_probability: 0.6, success_narrative: "Avance", failure_narrative: "Espera" }] },
  rolls: { ActorA: 0.25 }, successes: { ActorA: true }, consequences: ["Negociación avanza"],
  tracks_before: { ActorA: { military: 5, economic: 5, support: 5, credibility: 5 } },
  tracks: { ActorA: { military: 5, economic: 5, support: 6, credibility: 5 } }, events: ["agreement"],
});
const simulationTranscript = {
  run_id: "d".repeat(32), transcript_hash: simulation.transcript_hash,
  scenario: {
    actors: [{ alias: "ActorA", real_name: "México", objectives: ["Comercio"], selectorate: "Exportadores",
      constraints: ["Presupuesto"], red_lines: ["Intervención"], decision_style: "Consenso",
      perceptions: "ActorB quiere negociar", private_information: "Préstamo", evidence_ids: ["e1"] }],
    aliases: [{ alias: "ActorA", real_name: "México", variants: ["Mexico"] }],
  },
  runs: [1, 2].map(i => ({ id: String(i), seed: i * 100, variant: "Inicial", recognized: false, status: "completed",
    outcome: "acuerdo_parcial", models: { ActorA: { provider: "codex", model_id: "gpt-fixed", training_cutoff: null } },
    turns: [turnFixture(1), turnFixture(2)] })),
};
const choiceRun = {
  run_id: "d".repeat(32),
  question_id: choiceQuestion.id,
  status: "completed",
  phase: "completed",
  ledger_hash: "fixture-only",
  result: {
    simulation, simulation_run_id: "d".repeat(32), simulation_feeds_d1: false,
    options: choiceQuestion.options,
    distribution_nosim: { acuerdo_total: 0.2, acuerdo_parcial: 0.55, ninguna: 0.25 },
    distribution_withsim: { acuerdo_total: 0.15, acuerdo_parcial: 0.65, ninguna: 0.2 },
    kind: "choice",
    as_of: "2026-10-03T01:00:00+00:00",
    distribution: { acuerdo_total: 0.2, acuerdo_parcial: 0.55, ninguna: 0.25 },
    distribution_d1: { acuerdo_total: 0.2, acuerdo_parcial: 0.55, ninguna: 0.25 },
    distribution_aggregate: { acuerdo_total: 0.3, acuerdo_parcial: 0.45, ninguna: 0.25 },
    distribution_base: { acuerdo_total: 0.25, acuerdo_parcial: 0.25, ninguna: 0.5 },
    calibrator: { method: "identity", n: 0 },
    analysts: [
      {
        lens: "Teoría de juegos",
        provider: "codex",
        resolved_model: "gpt-fixed",
        probabilities: { acuerdo_total: 0.1, acuerdo_parcial: 0.7, ninguna: 0.2 },
        rationale: "Argumento de opción múltiple.",
      },
    ],
    traces: [],
  },
};
const mutations: { url: string; body: Record<string, unknown> }[] = [];
globalThis.fetch = async (input, init) => {
  const url = String(input);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (body) mutations.push({ url, body });
  let payload: unknown = {};
  if (url.endsWith("/api/system/provider") && init?.method === "POST") {
    status = { ...status, ...body };
    payload = { ok: true };
  } else if (url.endsWith("/api/system/provider")) payload = status;
  else if (url.endsWith("/providers/catalog")) payload = catalog;
  else if (url.endsWith("/prime-radiant/config"))
    payload = {
      enabled: true,
      swarm: null,
      d1_model: "liquid/d1",
      max_budget_usd: 5,
    };
  else if (url.endsWith("/prime-radiant/questions")) payload = [question, choiceQuestion];
  else if (url.endsWith("/prime-radiant/report"))
    payload = { n: 0, groups: {} };
  else if (url.endsWith("/prime-radiant/simulations/" + "d".repeat(32))) payload = simulationTranscript;
  else if (url.endsWith("/prime-radiant/forecasts")) payload = run ? [run, choiceRun] : [choiceRun];
  else if (url.endsWith("/forecast")) {
    payload = { run_id: "b".repeat(32), status: "started" };
    run = payload;
  } else if (url.endsWith("/forecasts/" + "b".repeat(32))) {
    payload = {
      run_id: "b".repeat(32),
      question_id: question.id,
      status: "completed",
      phase: "completed",
      ledger_hash: "fixture-only",
      result: {
        p_final: 0.67,
        p_d1: 0.67,
        aggregate: 0.62,
        base_rate: 0.25,
        as_of: "2026-10-03T01:00:00+00:00",
        calibrator: { method: "identity", n: 0 },
        analysts: [
          {
            lens: "Negociación racionalista",
            provider: "codex",
            resolved_model: "gpt-fixed",
            p: 0.65,
            rationale: "Ejemplo de argumento en el harness [1ea3209a2c94dd3efae0b00d5a96632bd89592f69ec8ab43c0a504f32980c265].",
          },
          {
            lens: "Economía y sanciones",
            provider: "openrouter",
            resolved_model: "deepseek/fixed",
            p: 0.59,
            rationale: "Ejemplo alternativo en el harness.",
          },
        ],
        traces: [],
      },
    };
    run = payload;
  }
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
const { ProviderIndicator } = await import(
  "../../src/components/agent/ProviderIndicator"
);
const { LocaleProvider } = await import("../../src/lib/i18n");
const { PrimeRadiantView, CalibrationChart, FailurePanel } = await import(
  "../../src/components/prime-radiant/PrimeRadiantView"
);
const indicator = createRoot(document.getElementById("indicator")!);
const view = createRoot(document.getElementById("view")!);
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
await act(async () => {
  indicator.render(
    React.createElement(
      LocaleProvider,
      null,
      React.createElement(ProviderIndicator),
    ),
  );
  view.render(
    React.createElement(
      LocaleProvider,
      null,
      React.createElement(PrimeRadiantView),
    ),
  );
  await delay(50);
});
async function click(element: Element | null) {
  assert(element);
  await act(async () => {
    (element as HTMLElement).click();
    await delay(40);
  });
}
function byText(scope: string, text: string) {
  return (
    [...document.querySelectorAll(scope + " button")].find((b) =>
      b.textContent?.includes(text),
    ) ?? null
  );
}
function snapshot(name: string) {
  const output = process.env.PR_ARTIFACT_DIR!;
  const css = fs.readFileSync(path.join(output, "styles.css"), "utf8");
  document.documentElement.setAttribute("lang", "es");
  document.documentElement.style.setProperty("--font-inter", "Arial");
  document.documentElement.style.setProperty("--font-jetbrains-mono", "monospace");
  for (const option of document.querySelectorAll("option")) {
    if (option.selected) option.setAttribute("selected", "");
    else option.removeAttribute("selected");
  }
  for (const checkbox of document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) {
    if (checkbox.checked) checkbox.setAttribute("checked", "");
    else checkbox.removeAttribute("checked");
  }
  fs.writeFileSync(path.join(output, name + ".html"), dom.serialize().replace("</head>", "<style>" + css + "</style></head>"));
}
await click(document.querySelector("#indicator button[aria-haspopup]"));
assert(document.querySelector("#indicator [aria-label='Claude Code']"));
assert(document.querySelector("#indicator [aria-label='OpenRouter']"));
assert(
  document
    .querySelector("#indicator [aria-label='Gemini']")
    ?.textContent?.includes("Error"),
);
await click(byText("#indicator", "DeepSeek fijado"));
const switchCall = mutations.find((m) =>
  m.url.endsWith("/api/system/provider"),
);
assert.equal(switchCall?.body.provider, "openrouter");
assert.equal(switchCall?.body.model_id, "deepseek/fixed");
assert(!("api_key" in switchCall!.body));
assert(
  !("api_base" in switchCall!.body),
  "Different providers cannot inherit the previous base",
);
async function typeLens(value: string) {
  const lensInput = [...document.querySelectorAll("#view label")]
    .find((l) => l.textContent?.startsWith("Lente del próximo"))
    ?.querySelector("input");
  assert(lensInput);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      "value",
    )!.set!.call(lensInput, value);
    lensInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    await delay(30);
  });
}
await typeLens("Negociación racionalista");
await click(byText("#view", "GPT fijado"));
await typeLens("Economía y sanciones");
await click(byText("#view", "DeepSeek fijado"));
await click(byText("#view", "Configurar simulador"));
const simulatorSettings = document.querySelector("#view section[aria-label='Simulación de actores']")!;
assert.equal(simulatorSettings.querySelectorAll("[role=listbox]").length, 0);
await click(byText("#view", "Cambiar game master"));
assert.equal(simulatorSettings.querySelectorAll("[role=listbox]").length, 1);
await click([...simulatorSettings.querySelectorAll("[role=listbox] button")].find(b => b.textContent?.includes("DeepSeek fijado")) ?? null);
await click(byText("#view", "Añadir modelo actor"));
await click([...simulatorSettings.querySelectorAll("[role=listbox] button")].find(b => b.textContent?.includes("GPT fijado")) ?? null);
await click([...simulatorSettings.querySelectorAll("[role=listbox] button")].find(b => b.textContent?.includes("Claude fijado")) ?? null);
await click(byText("#view", "Cerrar selector de modelos"));
assert.equal(simulatorSettings.querySelectorAll("[role=listbox]").length, 0);
assert.equal(simulatorSettings.querySelectorAll("input[type=date]").length, 3);
assert.equal(simulatorSettings.querySelector("input[step='0.01']")?.getAttribute("max"), "5");
await click([...simulatorSettings.querySelectorAll("button")].find(b => b.textContent === "Rápido") ?? null);
snapshot("prime-radiant-simulation-settings");
await click(byText("#view", "Guardar enjambre"));
const configCall = mutations.find((m) =>
  m.url.endsWith("/prime-radiant/config"),
);
assert.equal((configCall?.body.analysts as unknown[]).length, 2);
await click(byText("#view", question.text));
await click(byText("#view", "Pronosticar"));
const dialog = document.querySelector("#view [role=dialog]");
await click(dialog?.querySelector("input[type=checkbox]") ?? null);
assert(dialog?.textContent?.includes("USD 8"));
assert(dialog?.textContent?.includes("118 llamadas"));
assert(dialog?.textContent?.includes("cupo de tu suscripción"));
snapshot("prime-radiant-simulation-review");
await click(byText("#view", "Confirmar y lanzar"));
await act(async () => {
  await delay(2200);
});
assert(
  mutations.find((m) => m.url.endsWith("/forecast"))?.body.accept_cost === true,
);
assert.equal(mutations.find(m => m.url.endsWith("/forecast"))?.body.simulate, true);
assert(document.getElementById("view")?.textContent?.includes("67.0%"));
// Las citas con hash completo se muestran como etiqueta corta, sin desbordar el texto.
const viewText = document.getElementById("view")?.textContent ?? "";
assert(!viewText.includes("1ea3209a2c94dd3efae0b00d5a96632bd89592f69ec8ab43c0a504f32980c265") && viewText.includes("1ea3209a…"));
assert(
  document
    .getElementById("view")
    ?.textContent?.includes("Calibrador identidad"),
);
const chart = renderToStaticMarkup(
  React.createElement(LocaleProvider, null, React.createElement(CalibrationChart, {
    report: {
      n: 20,
      models: {
        p_final: {
          n: 20,
          brier: 0.18,
          log_score: 0.5,
          brier_ci95: [0.1, 0.25],
          reliability: [
            { predicted: 0.3, observed: 0.25, n: 12 },
            { predicted: 0.7, observed: 0.75, n: 8 },
          ],
        },
      },
    },
  })),
);
// Static render: LocaleProvider stays on its default (English) without effects.
assert(chart.includes("Reliability"));
assert(chart.includes("Brier"));
// Multiple choice: top option, distribution and one resolve button per option.
await click(byText("#view", choiceQuestion.text));
const choiceText = document.getElementById("view")?.textContent ?? "";
assert(choiceText.includes("mayoría Acuerdo parcial"));
assert(!choiceText.includes("mayoría acuerdo_parcial"));
assert(choiceText.includes("Opción más probable") && choiceText.includes("55.0%"));
assert(choiceText.includes("Probabilidad por opción") && choiceText.includes("Ninguna de las anteriores"));
assert(byText("#view", "Acuerdo total") && byText("#view", "Acuerdo parcial"));
await click(byText("#view", "Abrir reproductor de corridas"));
assert(document.getElementById("view")?.textContent?.includes("Dado 0.2500"));
assert(document.getElementById("view")?.textContent?.includes("Validación S5 pendiente"));
await click(byText("#view", "Turno siguiente"));
const panel = document.querySelector("#view section[aria-label='Simulación de actores']")!;
assert(panel.textContent?.includes("Turno 2"));
await act(async () => {
  const select = panel.querySelector("select")!;
  select.value = "2";
  select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await delay(30);
});
assert(panel.textContent?.includes("Semilla 200") && panel.textContent?.includes("Turno 1"));
const aliasDetails = [...panel.querySelectorAll("details")].find(d => d.textContent?.includes("Mapa nombre real"))!;
await click(aliasDetails.querySelector("summary"));
assert(aliasDetails.open && aliasDetails.textContent?.includes("México"));
const diagnosis = renderToStaticMarkup(
  React.createElement(LocaleProvider, null, React.createElement(FailurePanel, {
    failure: {
      stage: "independent_analysts",
      code: "invalid_citation",
      message: "El analista «economics» citó evidencia inexistente.",
      details: {
        lens: "economics",
        provider: "codex",
        model: "gpt-fixed",
        invalid_ids: ["e1-truncat"],
        near_matches: { "e1-truncat": ["e1-truncated-full-id"] },
        cited: 2,
        valid_ids: 5,
        window_ids: 4,
        attempts: 3,
      },
    },
  })),
);
assert(diagnosis.includes("An analyst cited evidence that does not exist"));
assert(diagnosis.includes("e1-truncat") && diagnosis.includes("shortened ID"));
assert(diagnosis.includes("Failed stage: Analysts"));
const output = process.env.PR_ARTIFACT_DIR!;
fs.mkdirSync(output, { recursive: true });
const css = fs.readFileSync(path.join(output, "styles.css"), "utf8");
document.documentElement.setAttribute("lang", "es");
document.documentElement.style.setProperty("--font-inter", "Arial");
document.documentElement.style.setProperty(
  "--font-jetbrains-mono",
  "monospace",
);
fs.writeFileSync(
  path.join(output, "prime-radiant-fixture.html"),
  dom.serialize().replace("</head>", "<style>" + css + "</style></head>"),
);
snapshot("prime-radiant-fixture");
await act(async () => {
  indicator.unmount();
  view.unmount();
});
console.log(
  "Prime Radiant jsdom: provider switching, swarm/simulation settings, cost review, forecast, calibration and simulation player passed.",
);
