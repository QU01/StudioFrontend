// Refinamiento por gradiente con restricciones (MD-8), con los tres pasos reales del ala del piloto de MD-9.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const FRONT = new URL("../../", import.meta.url).href;
const req = createRequire(FRONT + "package.json");
const { createElement: h } = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");
const { readSimulation, SimulationLevelsCard } = await import(FRONT + "src/components/design-workflows/run/SimulationLevelsCard.tsx");
const fixture = JSON.parse(readFileSync(new URL("./fixtures/adjoint-refine.json", import.meta.url), "utf8"));
const draw = (refine: unknown) => {
  const report = readSimulation({ simulation: { levels: {}, ladder: [] }, fidelity_schedule_report: { adjoint_refine: refine } });
  assert.ok(report);
  return (renderToStaticMarkup(h(LocaleProvider, null, h(SimulationLevelsCard, { report }))) as string).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
};

const real = fixture.fidelity_schedule_report.adjoint_refine;
const page = draw(real);
for (const s of ["Constraints: sustentacion, tension", "in 3 steps", "accepted"]) assert.ok(page.includes(s), s);
assert.ok(!page.includes("violates a constraint") && !page.includes("No refined point") && !page.includes("designWorkflows."));

const bad = JSON.parse(JSON.stringify(real));
bad.candidates[0].steps[1].feasible = false;
bad.candidates[0].feasible = false;
const page2 = draw(bad);
assert.ok(page2.includes("violates a constraint") && page2.includes("No refined point meets every constraint"));

// Un refinamiento anterior a MD-8 no trae ni restricciones ni factibilidad.
const old = JSON.parse(JSON.stringify(real, (k, v) => (k === "constraints" || k === "feasible" ? undefined : v)));
const page3 = draw(old);
assert.ok(!page3.includes("Constraints:") && !page3.includes("violates") && page3.includes("in 3 steps"));
console.log("adjoint-refine: OK");
