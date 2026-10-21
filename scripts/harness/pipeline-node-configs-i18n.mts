// 11.5-36 (D-230, D-162, SC-9): the node config editors read their copy from the dictionaries.
// Task 1 covers DomainModelNodeConfig and PhysicsNodeConfig; task 2 extends it to PhycoreDesign and CAD.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider, type Locale } from "../../src/lib/i18n/index";
import { en } from "../../src/lib/i18n/en";
import { es } from "../../src/lib/i18n/es";
import { DomainModelNodeConfig } from "../../src/components/pipeline/DomainModelNodeConfig";
import { PhysicsNodeConfig } from "../../src/components/pipeline/PhysicsNodeConfig";
import { PhycoreDesignNodeConfig } from "../../src/components/pipeline/PhycoreDesignNodeConfig";
import { CadGeometryNodeConfig } from "../../src/components/pipeline/CadGeometryNodeConfig";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale) =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));

/** Both locales must resolve the copy, read differently and leave no key path in the markup. */
function bothLocales(
  name: string,
  make: () => React.ReactNode,
  spanish: string,
  english: string,
  unresolved: string[],
) {
  const esHtml = render(make(), "es");
  const enHtml = render(make(), "en");
  assert.ok(esHtml.includes(spanish), `${name}: Spanish copy ${spanish}`);
  assert.ok(enHtml.includes(english), `${name}: English copy ${english}`);
  assert.notEqual(esHtml, enHtml, `${name}: locale changes the markup`);
  for (const html of [esHtml, enHtml]) {
    for (const prefix of unresolved) {
      assert.ok(!html.includes(prefix), `${name}: resolves ${prefix}`);
    }
  }
  return { esHtml, enHtml };
}

function leaves(value: unknown, prefix = ""): Record<string, string> {
  if (typeof value === "string") {
    assert.ok(value.trim(), `nonempty ${prefix}`);
    return { [prefix]: value };
  }
  return Object.assign(
    {},
    ...Object.entries(value as Record<string, unknown>).map(([key, child]) =>
      leaves(child, prefix ? `${prefix}.${key}` : key),
    ),
  );
}

const vars = (text: string) => [...text.matchAll(/(?<!%)\{(\w+)\}/g)].map((match) => match[1]).sort();

/** Same leaf keys and the same interpolation variables on both sides. */
function parity(name: string, spanish: unknown, english: unknown) {
  const esKeys = leaves(spanish);
  const enKeys = leaves(english);
  assert.deepEqual(Object.keys(enKeys), Object.keys(esKeys), `${name}: dictionary parity`);
  for (const key of Object.keys(enKeys)) {
    assert.deepEqual(vars(enKeys[key]), vars(esKeys[key]), `${name}: interpolation parity ${key}`);
  }
}

const source = (file: string) =>
  readFileSync(new URL(`../../src/components/pipeline/${file}`, import.meta.url), "utf8");

function joinsGate(file: string) {
  const code = source(file);
  assert.equal((code.match(/@pipeline-ui-gate/g) ?? []).length, 1, `${file} joins C-1`);
  assert.ok(!/#[0-9a-fA-F]{3,8}/.test(code), `${file}: all colours use tokens`);
}

// ---- DomainModelNodeConfig ------------------------------------------------------------------------------
bothLocales(
  "domain model editor",
  () => h(DomainModelNodeConfig, { params: {}, onChange: noop }),
  es.pipeline.nodeConfig.domainModel.loading,
  en.pipeline.nodeConfig.domainModel.loading,
  ["pipeline.nodeConfig."],
);
const domainModel = render(h(DomainModelNodeConfig, { params: {}, onChange: noop }), "es");
assert.ok(domainModel.includes(es.pipeline.nodeConfig.domainModel.fidelity), "fidelity label");
assert.ok(domainModel.includes(es.pipeline.nodeConfig.domainModel.fidelityAuto), "cheapest fidelity option");
joinsGate("DomainModelNodeConfig.tsx");

// ---- PhysicsNodeConfig (PINN) ---------------------------------------------------------------------------
bothLocales(
  "physics editor",
  () => h(PhysicsNodeConfig, { kind: "pinnResidual", params: {}, columnNames: [], onChange: noop }),
  es.pipeline.nodeConfig.physics.noTerms,
  en.pipeline.nodeConfig.physics.noTerms,
  ["pipeline.nodeConfig."],
);
const physics = render(
  h(PhysicsNodeConfig, { kind: "pinnResidual", params: {}, columnNames: [], onChange: noop }),
  "es",
);
assert.ok(physics.includes(es.pipeline.nodeConfig.physics.installHelper), "backend helper stays literal");
joinsGate("PhysicsNodeConfig.tsx");

// ---- PhycoreDesignNodeConfig ----------------------------------------------------------------------------
bothLocales(
  "phycore design editor",
  () => h(PhycoreDesignNodeConfig, { params: {}, onChange: noop }),
  es.pipeline.nodeConfig.phycore.loading,
  en.pipeline.nodeConfig.phycore.loading,
  ["pipeline.nodeConfig."],
);
const phycore = render(h(PhycoreDesignNodeConfig, { params: {}, onChange: noop }), "es");
assert.ok(phycore.includes(es.pipeline.nodeConfig.phycore.noRef), "no-reference hint");
assert.ok(phycore.includes(es.pipeline.nodeConfig.phycore.budget), "budget heading");
joinsGate("PhycoreDesignNodeConfig.tsx");

// ---- CadGeometryNodeConfig (copy already lives under cad.node.*, D-162 exception) ------------------------
bothLocales(
  "cad geometry editor",
  () => h(CadGeometryNodeConfig, { params: {}, onChange: noop }),
  es.cad.node.loadingRegistry,
  en.cad.node.loadingRegistry,
  ["cad.node."],
);
const cad = render(h(CadGeometryNodeConfig, { params: {}, onChange: noop }), "es");
assert.ok(cad.includes(es.cad.node.pipelineNotice), "pipeline-geometry notice");
joinsGate("CadGeometryNodeConfig.tsx");

parity("domainModel", es.pipeline.nodeConfig.domainModel, en.pipeline.nodeConfig.domainModel);
parity("physics", es.pipeline.nodeConfig.physics, en.pipeline.nodeConfig.physics);
parity("phycore", es.pipeline.nodeConfig.phycore, en.pipeline.nodeConfig.phycore);

console.log("pipeline-node-configs-i18n: OK");
