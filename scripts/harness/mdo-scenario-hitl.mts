// MD-12: tarjeta de aprobación de los escenarios. Render de servidor, sin jsdom:
//   MDO_PAYLOAD=<json con {sweep, optimize, evaluate}: lo que pide mdo_scenario_start> npx tsx scripts/harness/mdo-scenario-hitl.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const FRONT = new URL("../../", import.meta.url).href;
const req = createRequire(FRONT + "package.json");
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
const { HitlCard } = await import(FRONT + "src/components/agent/cockpit/HitlCard.tsx");
const { MdoScenarioHitlContent, mdoScenarioBlockedReason, mdoScenarioApproveLabel, readMdoScenario } = await import(
  FRONT + "src/components/agent/cockpit/MdoScenarioHitlContent.tsx");
const { LocaleProvider, translate } = await import(FRONT + "src/lib/i18n/index.tsx");

if (!process.env.MDO_PAYLOAD) throw new Error("MDO_PAYLOAD: JSON con los payloads del backend");
const asked = JSON.parse(readFileSync(process.env.MDO_PAYLOAD, "utf8"));
const es = (k: string, v?: Record<string, unknown>) => translate("es", k, v);
const h = React.createElement;
const html0 = (node: unknown) => renderToStaticMarkup(h(LocaleProvider, null, node)) as string;
const content = (payload: unknown) => html0(h(MdoScenarioHitlContent, { payload }));
const card = (payload: unknown) => html0(h(HitlCard, {
  confirmId: "c1", tool: "mdo_scenario_start", hint: "h", payload, status: "pending", verdicts: {}, onRespond: () => {} }));

const sweep = asked.sweep.payload, html = content(sweep);
// Lo supuesto va antes que lo dicho, y lo dicho antes que lo que quedó por defecto.
const order = [...html.matchAll(/data-origin="([^"]+)"/g)].map((m) => m[1]);
assert.deepEqual(order, ["supuesto", "usuario", "usuario", "usuario", "defecto"]);
assert.ok(html.includes("«cl entre 0,3 y 0,5»") && html.includes("no diste el número de puntos"));
assert.equal([...html.matchAll(/data-state="matched"/g)].length, 2);
assert.equal([...html.matchAll(/data-state="unmatched"/g)].length, 1); // la θ que se barre es una palabra
assert.ok(html.includes("21") && html.includes("7")); // corridas como mucho y el número que nadie usó
assert.ok(!/cards\.mdo\./.test(html), "claves de i18n sin traducir");

// El tope de horas no corta un punto en marcha: con uno solo, manda el límite de la corrida.
const en = (k: string, v?: Record<string, unknown>) => translate("en", k, v); // el render de servidor sale en inglés
assert.ok(html.includes(en("cards.mdo.maxHours", { n: "1" })) && html.includes(en("cards.mdo.betweenPoints", { n: "6" })));
const one = content(asked.evaluate.payload);
assert.ok(one.includes(en("cards.mdo.singlePoint", { n: "6" })) && !one.includes(en("cards.mdo.betweenPoints", { n: "6" })));
for (const tr of [en, es]) assert.ok(!/stops at|se detiene/.test(tr("cards.mdo.maxHours", { n: "1" })));
assert.ok(one.includes("la cita es sólo un número") && [...one.matchAll(/data-state="unmatched"/g)].length === 1);

const opt = content(asked.optimize.payload);
assert.ok(opt.includes("60") && opt.includes("cd"));
assert.equal(mdoScenarioApproveLabel(sweep, es), "Lanzar escenario");
assert.equal(mdoScenarioApproveLabel({ ...sweep, summary: { ...sweep.summary, correction: { points: ["p0000"], patch: {} } } }, es), "Lanzar corrección");

// Un payload ilegible no se puede aprobar, y el texto del modelo no se interpreta como HTML.
const approveButton = (s: string) => s.match(/<button[^>]*>/)![0];
assert.ok(!/ disabled/.test(approveButton(card(sweep))));
for (const bad of [null, {}, { ...sweep, kind: "otro" }, { ...sweep, summary: { ...sweep.summary, interpretation: [{}] } }, { ...sweep, plan_sha256: "" }]) {
  assert.equal(readMdoScenario(bad), null);
  assert.ok(mdoScenarioBlockedReason(bad, es) && / disabled/.test(approveButton(card(bad))));
}
const evil = structuredClone(sweep);
evil.summary.interpretation[0].quote = "<img src=x onerror=alert(1)>";
assert.ok(!content(evil).includes("<img"));
console.log("mdo-scenario-hitl: OK");
