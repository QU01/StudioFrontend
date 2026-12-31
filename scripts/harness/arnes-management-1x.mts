// arnes-management-1x.mts (27-06b; D-498, D-521) — harness DURADERO de «Gestión técnica» en una baseline 1.x,
// renderizado en servidor (`react-dom/server.renderToStaticMarkup`) SIN DOM ni jsdom.
//
// Qué fija:
//   1. `workspaceTabs`: «Gestión técnica» está UNA vez en 1.0, 1.1 y 2.0; la 2.0 sigue con 14 pestañas, la 1.1 con 8
//      (justo antes de «Decisiones») y la 1.0 con 6 (al final).
//   2. `ManagementView` con una spec 1.1 (y 1.0): un solo segmento, «Changes», aunque la spec traiga `variants` o el
//      foco pida «Seguimiento».
//   3. `ManagementView` con una spec 2.0: «Changes» y «Tracking»; con un origen autodeclarado, también «Variant».
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-management-1x.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX: `.mts` usa
// `createElement`. `LocaleProvider` arranca en `en`: las aserciones van sobre el copy inglés.

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";

// ── Stubs (ANTES de importar los módulos del proyecto) ──────────────────────────────────
// `WorkspaceView` arrastra hojas de estilo (`@xyflow/react/dist/style.css`): se cargan como módulos vacíos.
const nodeModule = createRequire(import.meta.url)("node:module") as { _extensions: Record<string, () => void> };
nodeModule._extensions[".css"] = () => {};
const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────
const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider } = await import("@/lib/i18n");
const { workspaceTabs } = await import("@/components/systems/WorkspaceView");
const { ManagementView } = await import("@/components/systems/ManagementView");
type SystemSpecJson = import("@/lib/systemsTypes").SystemSpecJson;
type ManagementFocus = import("@/components/systems/ManagementView").ManagementFocus;

const spec = (sys_schema_version: string | undefined, extra: Record<string, unknown> = {}) =>
  ({ ...(sys_schema_version ? { sys_schema_version } : {}), nombre: "turbojet_sistema", requirements: [], ...extra }) as unknown as SystemSpecJson;
const SPEC_1_0 = spec(undefined);
const SPEC_1_1 = spec("1.1", { variants: [{ id: "v1", baseline_ref: "otro_sistema@1.0.0" }] });
const SPEC_2_0 = spec("2.0");
const SPEC_2_0_ORIGEN = spec("2.0", { variants: [{ id: "v1", baseline_ref: "otro_sistema@1.0.0" }] });

// ── 1 · Pestañas por esquema ─────────────────────────────────────────────────────────────
const ids = (s: SystemSpecJson) => workspaceTabs(s).map((x) => x.id);
const count = (list: readonly string[], id: string) => list.filter((x) => x === id).length;
const t10 = ids(SPEC_1_0);
const t11 = ids(SPEC_1_1);
const t20 = ids(SPEC_2_0);
check("1.0 lleva management una vez", count(t10, "management") === 1, t10.join(","));
check("1.0 tiene 6 pestañas y management al final", t10.length === 6 && t10[5] === "management", t10.join(","));
check("1.1 lleva management una vez", count(t11, "management") === 1, t11.join(","));
check(
  "1.1 tiene 8 pestañas y management antes de decisions",
  t11.length === 8 && t11.indexOf("management") === t11.indexOf("decisions") - 1,
  t11.join(","),
);
check("2.0 lleva management una vez", count(t20, "management") === 1, t20.join(","));
check("2.0 sigue con 14 pestañas", t20.length === 14, t20.join(","));
check("1.x sin pestañas de la 2.0", !t11.includes("lifecycle") && !t11.includes("mission") && !t10.includes("needs"));

// ── 2 y 3 · Segmentos de ManagementView ──────────────────────────────────────────────────
const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const segments = (s: SystemSpecJson, focus: ManagementFocus | null = null) => {
  const html = render(createElement(ManagementView, { name: "turbojet_sistema", version: "1.1.0", spec: s, focus }));
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
  return { html, tabs };
};
const m11 = segments(SPEC_1_1);
check("1.1: sólo «Changes»", m11.tabs.length === 1 && m11.tabs[0] === "Changes", m11.tabs.join(","));
check("1.1: pinta el panel de cambios", m11.html.includes('role="tabpanel" aria-label="Changes"'));
const m11t = segments(SPEC_1_1, { kind: "tracking", ridId: "RID-1" });
check(
  "1.1 con foco de seguimiento: sigue en «Changes»",
  m11t.tabs.join(",") === "Changes" && m11t.html.includes('aria-label="Changes"') && !m11t.html.includes('aria-label="Tracking"'),
  m11t.tabs.join(","),
);
const m10 = segments(SPEC_1_0);
check("1.0: sólo «Changes»", m10.tabs.join(",") === "Changes", m10.tabs.join(","));
const m20 = segments(SPEC_2_0);
check("2.0 sin origen: «Changes» y «Tracking»", m20.tabs.join(",") === "Changes,Tracking", m20.tabs.join(","));
const m20o = segments(SPEC_2_0_ORIGEN);
check("2.0 con origen: los tres segmentos", m20o.tabs.join(",") === "Changes,Variant,Tracking", m20o.tabs.join(","));

console.log(`1.0: ${t10.join(",")}`);
console.log(`1.1: ${t11.join(",")}`);
console.log(`2.0: ${t20.length} pestañas`);
console.log(`segmentos 1.0=[${m10.tabs}] 1.1=[${m11.tabs}] 2.0=[${m20.tabs}] 2.0+origen=[${m20o.tabs}]`);
if (failures.length) {
  console.error(`arnes-management-1x: ${failures.length} fallo(s)`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("arnes-management-1x: OK");
