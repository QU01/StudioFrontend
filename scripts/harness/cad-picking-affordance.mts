// cad-picking-affordance.mts (09-26; 09-VERIFICATION G3; CAD-24, D-159 slice final) — harness
// DURADERO de la barra de picking persistente sobre el visor (`PickingToolbar`), renderizada en
// servidor (`react-dom/server.renderToStaticMarkup`) SIN DOM, jsdom ni WebGL.
//
// Por qué existe: el toggle «Seleccionar en el visor» de 09-18 sólo se renderizaba dentro del
// panel de parámetros para un paso con campo `selector` y con paso previo; el fundador no lo
// encontró («lo único que me deja hacer el visor es rotar»). La barra deriva su estado de
// `cadDocument.pickTarget` (puro, probado en `cad-document`) y aquí se fija que:
//   1. `ready` + inactiva ⇒ botón habilitado, `aria-pressed="false"`, copy `cad.picking.button`.
//   2. `ready` + activa ⇒ `aria-pressed="true"` y la pill `cad.picking.hint`; `loading` ⇒ `cad.picking.loading`.
//   3. `no_step` ⇒ botón `disabled`, hint VISIBLE `cad.picking.hintNoStep` y CTA `cad.picking.addFillet`.
//   4. `no_selector` ⇒ hint `cad.picking.hintNoSelector` interpolado con la etiqueta + CTA «Add fillet».
//   5. `no_previous` ⇒ hint `cad.picking.hintNoPrevious` interpolado y SIN CTA.
//   6. `readOnly` ⇒ botón `disabled` con `title` = `cad.tree.readOnlyTitle`; sin CTA.
//   7. El markup NUNCA contiene `face_index` ni índices de cara (D-159): la barra sólo expone el modo.
//
// Se ejecuta con `bash scripts/check-cad-harness.sh` desde `frontend/` (tsx 4.23.13 vía
// `npx --yes`, `--tsconfig tsconfig.json`; sin dependencias nuevas). Sin JSX: `.mts` usa
// `createElement`. `LocaleProvider` arranca en `en`, así que las aserciones son sobre el
// copy inglés (es.ts se comprueba por forma con `tsc` y por claves con el gate `cad-i18n`).

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// ── Stubs (ANTES de importar los módulos del proyecto: imports dinámicos más abajo) ─────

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
const excerpt = (html: string, n = 320) => html.slice(0, n);

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────

const { LocaleProvider } = await import("@/lib/i18n");
const { PickingToolbar } = await import("@/components/cad/PickingToolbar");
type PickingToolbarProps = import("@/components/cad/PickingToolbar").PickingToolbarProps;

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const noop = () => {};

// Copy inglés (fuente `src/lib/i18n/en.ts`, sección `cad.picking` / `cad.tree`).
const COPY = {
  button: "Select in viewer",
  hint: "Click a face in the viewer; Esc cancels",
  loading: "preparing the geometry before this step…",
  hintNoStep: "Select a step with a face selector (fillet, chamfer, shell) to pick its faces in the viewer, or add one.",
  hintNoSelector: "«extrude» has no face selector. Add a fillet, chamfer or shell after it and select that step.",
  hintNoPrevious: "«fillet» needs a step that produces geometry before it: add a sketch and an extrude first.",
  addFillet: "Add fillet",
  toolbarLabel: "Face picking",
  readOnlyTitle: "Read-only: the tree cannot be edited now",
};

const base: PickingToolbarProps = {
  target: { kind: "ready", stepId: "fi1", field: "selector" },
  active: false,
  loading: false,
  readOnly: false,
  stepLabel: "fillet",
  onToggle: noop,
  onAddFillet: noop,
};
const toolbar = (props: Partial<PickingToolbarProps>) => render(createElement(PickingToolbar, { ...base, ...props }));
// `renderToStaticMarkup` emite `disabled=""` para los booleanos.
const disabledButtons = (html: string) => (html.match(/<button[^>]*\sdisabled=""/g) ?? []).length;
const pickButtonDisabled = (html: string) => /<button[^>]*aria-pressed="[a-z]+"[^>]*\sdisabled=""|<button[^>]*\sdisabled=""[^>]*aria-pressed="[a-z]+"/.test(html);

// ── 1 · ready, inactiva ─────────────────────────────────────────────────────────────────
{
  const html = toolbar({});
  check("1 role=group con aria-label", html.includes('role="group"') && html.includes(`aria-label="${COPY.toolbarLabel}"`), excerpt(html));
  check("1 aria-pressed=false", html.includes('aria-pressed="false"'), excerpt(html));
  check("1 copy del botón", html.includes(COPY.button), excerpt(html));
  check("1 sin atributo disabled", !html.includes('disabled=""'), excerpt(html));
  check("1 sin CTA «Add fillet» (ya hay un objetivo)", !html.includes(COPY.addFillet), excerpt(html));
  check("1 sin pill del modo (inactiva)", !html.includes(COPY.hint), excerpt(html));
}

// ── 2 · ready, activa / cargando ────────────────────────────────────────────────────────
{
  const html = toolbar({ active: true });
  check("2 aria-pressed=true", html.includes('aria-pressed="true"'), excerpt(html));
  check("2 pill cad.picking.hint", html.includes(COPY.hint), excerpt(html));
  check("2 sin atributo disabled", !html.includes('disabled=""'), excerpt(html));
  const loading = toolbar({ active: true, loading: true });
  check("2 loading ⇒ cad.picking.loading", loading.includes(COPY.loading), excerpt(loading));
  check("2 loading ⇒ aria-pressed=true", loading.includes('aria-pressed="true"'), excerpt(loading));
}

// ── 3 · no_step ─────────────────────────────────────────────────────────────────────────
{
  const html = toolbar({ target: { kind: "no_step" }, stepLabel: null });
  check("3 botón de picking disabled", pickButtonDisabled(html), excerpt(html));
  check("3 aria-pressed=false", html.includes('aria-pressed="false"'), excerpt(html));
  check("3 hint visible cad.picking.hintNoStep", html.includes(COPY.hintNoStep), excerpt(html));
  check("3 CTA «Add fillet»", html.includes(COPY.addFillet), excerpt(html));
  check("3 el CTA no está disabled", disabledButtons(html) === 1, excerpt(html));
  // El hint visible es TEXTO (no sólo `title`): aparece justo tras un `>` de apertura.
  check("3 hint como texto (no sólo title)", new RegExp(`>${COPY.hintNoStep.slice(0, 24)}`).test(html), excerpt(html));
}

// ── 4 · no_selector ─────────────────────────────────────────────────────────────────────
{
  const html = toolbar({ target: { kind: "no_selector", stepId: "ex1", op: "extrude" }, stepLabel: "extrude" });
  check("4 botón de picking disabled", pickButtonDisabled(html), excerpt(html));
  check("4 hint interpolado con «extrude»", html.includes(COPY.hintNoSelector), excerpt(html));
  check("4 hint como texto", new RegExp(`>${COPY.hintNoSelector.slice(0, 24)}`).test(html), excerpt(html));
  check("4 CTA «Add fillet»", html.includes(COPY.addFillet), excerpt(html));
  // Sin `onAddFillet` no hay CTA (el editor decide).
  const noCta = toolbar({ target: { kind: "no_selector", stepId: "ex1", op: "extrude" }, stepLabel: "extrude", onAddFillet: undefined });
  check("4 sin onAddFillet ⇒ sin CTA", !noCta.includes(COPY.addFillet), excerpt(noCta));
}

// ── 5 · no_previous ─────────────────────────────────────────────────────────────────────
{
  const html = toolbar({ target: { kind: "no_previous", stepId: "fi1", field: "selector" }, stepLabel: "fillet" });
  check("5 botón de picking disabled", pickButtonDisabled(html), excerpt(html));
  check("5 hint interpolado con «fillet»", html.includes(COPY.hintNoPrevious), excerpt(html));
  check("5 SIN CTA «Add fillet»", !html.includes(COPY.addFillet), excerpt(html));
}

// ── 6 · readOnly ────────────────────────────────────────────────────────────────────────
{
  const html = toolbar({ readOnly: true });
  check("6 botón de picking disabled", pickButtonDisabled(html), excerpt(html));
  check("6 title = cad.tree.readOnlyTitle", html.includes(`title="${COPY.readOnlyTitle}"`), excerpt(html));
  check("6 sin CTA", !html.includes(COPY.addFillet), excerpt(html));
  const ro = toolbar({ readOnly: true, target: { kind: "no_step" }, stepLabel: null });
  check("6 readOnly + no_step ⇒ sin CTA", !ro.includes(COPY.addFillet), excerpt(ro));
}

// ── 7 · nunca índices de cara (D-159) ───────────────────────────────────────────────────
{
  const all = [
    toolbar({}),
    toolbar({ active: true }),
    toolbar({ target: { kind: "no_step" }, stepLabel: null }),
    toolbar({ target: { kind: "no_selector", stepId: "ex1", op: "extrude" }, stepLabel: "extrude" }),
    toolbar({ target: { kind: "no_previous", stepId: "fi1", field: "selector" } }),
  ].join("\n");
  check("7 sin face_index", !all.includes("face_index"), excerpt(all));
  check("7 sin «face #n» ni «cara n»", !/\b(face|cara)\s*#?\d+/i.test(all), excerpt(all));
  check("7 mono 12 como la cabecera del visor", all.includes("font-size:12px"), excerpt(all));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("cad-picking-affordance: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("cad-picking-affordance: OK");
