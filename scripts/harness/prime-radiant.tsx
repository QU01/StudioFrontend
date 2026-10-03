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
  else if (url.endsWith("/prime-radiant/questions")) payload = [question];
  else if (url.endsWith("/prime-radiant/report"))
    payload = { n: 0, groups: {} };
  else if (url.endsWith("/prime-radiant/forecasts")) payload = run ? [run] : [];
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
            rationale: "Ejemplo de argumento en el harness.",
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
const { PrimeRadiantView, CalibrationChart } = await import(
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
  view.render(React.createElement(PrimeRadiantView));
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
await click(byText("#view", "GPT fijado"));
const lensInput = [...document.querySelectorAll("#view label")]
  .find((l) => l.textContent?.startsWith("Lente del próximo"))
  ?.querySelector("input");
assert(lensInput);
await act(async () => {
  Object.getOwnPropertyDescriptor(
    dom.window.HTMLInputElement.prototype,
    "value",
  )!.set!.call(lensInput, "Economía y sanciones");
  lensInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await delay(30);
});
await click(byText("#view", "DeepSeek fijado"));
await click(byText("#view", "Guardar enjambre"));
const configCall = mutations.find((m) =>
  m.url.endsWith("/prime-radiant/config"),
);
assert.equal((configCall?.body.analysts as unknown[]).length, 2);
await click(byText("#view", question.text));
await click(byText("#view", "Pronosticar"));
const dialog = document.querySelector("#view [role=dialog]");
assert(dialog?.textContent?.includes("USD 5"));
assert(dialog?.textContent?.includes("cupo de tu suscripción"));
await click(byText("#view", "Confirmar y lanzar"));
await act(async () => {
  await delay(2200);
});
assert(
  mutations.find((m) => m.url.endsWith("/forecast"))?.body.accept_cost === true,
);
assert(document.getElementById("view")?.textContent?.includes("67.0%"));
assert(
  document
    .getElementById("view")
    ?.textContent?.includes("Calibrador identidad"),
);
const chart = renderToStaticMarkup(
  React.createElement(CalibrationChart, {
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
  }),
);
assert(chart.includes("Fiabilidad"));
assert(chart.includes("Brier"));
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
await act(async () => {
  indicator.unmount();
  view.unmount();
});
console.log(
  "Prime Radiant jsdom: grouped switching, swarm editor, HITL budget, forecast and calibration chart passed.",
);
