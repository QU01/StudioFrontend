// arnes-diff-view.mts (11-05; 11-UI-SPEC §S1, D-207, D-115, D-162; ARN-23) — harness DURADERO
// del componente de diff común `DiffView` y de su envoltorio `CommandDiff`, renderizados en
// servidor (`react-dom/server.renderToStaticMarkup`) SIN DOM ni jsdom.
//
// Qué fija:
//   1. Seis secciones en el orden del backend; las `unchanged` dicen «no changes» y NO pintan
//      bloque; `added`/`removed` llevan su badge.
//   2. Un diff de 320 líneas pinta 320 filas (`data-diff-line`): nada se colapsa ni se trunca.
//   3. El gutter doble se deriva de las cabeceras `@@` (parseo, no cálculo).
//   4. `showFullContent` expande el contenido nuevo íntegro; sin la bandera no aparece.
//   5. `mode="versions"` sin base ⇒ aviso de modelo nuevo.
//   6. Una sección con `diff` no-string ⇒ `Notice` de error `agent.diff.unreadable`.
//   7. `CommandDiff` conserva su API: primera ejecución / label / conteo de líneas.
//   8. Colores por token (`var(--success)` / `var(--error)`), cero hex en estilos.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-diff-view.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX:
// `.mts` usa `createElement`. `LocaleProvider` arranca en `en`: las aserciones van sobre el
// copy inglés (es.ts se comprueba por forma con `tsc` y por claves con el gate `i18n`).

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// ── Stubs (ANTES de importar los módulos del proyecto) ──────────────────────────────────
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
const excerpt = (html: string, n = 300) => html.slice(0, n);
const count = (html: string, needle: string) => html.split(needle).length - 1;

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider } = await import("@/lib/i18n");
const { DiffView } = await import("@/components/agent/cockpit/DiffView");
const { CommandDiff } = await import("@/components/agent/cockpit/CommandDiff");
type DiffSection = import("@/components/agent/cockpit/DiffView").DiffSection;
type DiffViewProps = import("@/components/agent/cockpit/DiffView").DiffViewProps;

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const view = (props: DiffViewProps) => render(createElement(DiffView, props));

/** Bloque de diff de una sección: desde su marcador hasta el siguiente marcador de sección. */
function blockOf(html: string, id: string): string {
  const start = html.indexOf(`data-diff-block="${id}"`);
  if (start < 0) return "";
  const next = html.indexOf("data-diff-section=", start);
  return next < 0 ? html.slice(start) : html.slice(start, next);
}

const SPEC_DIFF = [
  "--- spec@1.1.0",
  "+++ spec@1.2.0",
  "@@ -10,3 +12,4 @@",
  '   "nombre": "empuje",',
  '-  "unidad": "N",',
  '+  "unidad": "mN",',
  '+  "tolerancia": 0.05,',
  '   "dominio": "propulsion"',
].join("\n");

// ── 1 · seis secciones en orden; unchanged sin bloque ────────────────────────────────────
const SIX: DiffSection[] = [
  { id: "spec", status: "changed", diff: SPEC_DIFF },
  { id: "forward", status: "unchanged", diff: "" },
  { id: "features", status: "unchanged", diff: "" },
  { id: "suite", status: "changed", diff: "@@ -1,2 +1,2 @@\n def test():\n-    assert x\n+    assert x == 1" },
  { id: "reference_cases", status: "added", diff: "@@ -0,0 +1,2 @@\n+[\n+]" },
  { id: "params", status: "removed", diff: "@@ -1,1 +0,0 @@\n-{}" },
];
{
  const html = view({ sections: SIX, mode: "versions", baseLabel: "m@1.1.0", nextLabel: "m@1.2.0" });
  const ids = ["spec", "forward", "features", "suite", "reference_cases", "params"];
  const pos = ids.map((id) => html.indexOf(`data-diff-section="${id}"`));
  check("1 los seis ids presentes", pos.every((p) => p >= 0), JSON.stringify(pos));
  check("1 orden del backend", pos.every((p, i) => i === 0 || p > pos[i - 1]), JSON.stringify(pos));
  check("1 «no changes» exactamente 2 veces", count(html, "no changes") === 2, String(count(html, "no changes")));
  check("1 «new section» una vez", count(html, "new section") === 1, String(count(html, "new section")));
  check("1 «section removed» una vez", count(html, "section removed") === 1, String(count(html, "section removed")));
  check("1 sin bloque para forward", !html.includes('data-diff-block="forward"'));
  check("1 sin bloque para features", !html.includes('data-diff-block="features"'));
  for (const id of ["spec", "suite", "reference_cases", "params"]) {
    check(`1 bloque para ${id}`, html.includes(`data-diff-block="${id}"`));
  }
  check("1 label por versión", html.includes("Changes by section — m@1.1.0 → m@1.2.0"), excerpt(html));
  check("1 contador +2 de spec", blockOf(html, "spec") !== "" && html.includes("+2"), excerpt(html));
  check("1 contador −1 de spec", html.includes("−1"), excerpt(html));
}

// ── 2 · 320 líneas ⇒ 320 filas ──────────────────────────────────────────────────────────
{
  const body = Array.from({ length: 318 }, (_, i) => (i % 3 === 0 ? `+linea ${i}` : ` linea ${i}`));
  const adds = body.filter((l) => l.startsWith("+")).length;
  const ctx = body.length - adds;
  const diff = ["@@ -1," + ctx + " +1," + (ctx + adds) + " @@", ...body, "\\ No newline at end of file"].join("\n");
  check("2 fixture de 320 líneas", diff.split("\n").length === 320);
  const html = view({ sections: [{ id: "script", status: "changed", diff }], mode: "since_approval" });
  const block = blockOf(html, "script");
  check("2 320 filas pintadas", count(block, "data-diff-line") === 320, String(count(block, "data-diff-line")));
  // Un salto final (difflib lo emite) no añade una fila fantasma.
  const html2 = view({ sections: [{ id: "script", status: "changed", diff: diff + "\n" }], mode: "since_approval" });
  check("2 salto final no añade fila", count(blockOf(html2, "script"), "data-diff-line") === 320);
}

// ── 3 · gutter doble desde `@@` ─────────────────────────────────────────────────────────
{
  const html = view({ sections: [{ id: "spec", status: "changed", diff: SPEC_DIFF }], mode: "since_approval" });
  const block = blockOf(html, "spec");
  // Las cabeceras `---`/`+++`/`@@` llevan el gutter vacío: la primera fila NUMERADA es el contexto.
  const m = block.match(/data-diff-old="(\d+)"[^>]*>[^<]*<\/span><span[^>]*data-diff-new="(\d*)"/);
  check("3 primera fila numerada es 10/12", !!m && m[1] === "10" && m[2] === "12", m ? `${m[1]}/${m[2]}` : excerpt(block, 600));
  // La línea borrada lleva sólo número viejo (11) y las añadidas sólo nuevo (13, 14).
  check("3 borrada ⇒ viejo 11", block.includes('data-diff-old="11"'), excerpt(block, 800));
  check("3 añadidas ⇒ nuevo 13 y 14", block.includes('data-diff-new="13"') && block.includes('data-diff-new="14"'));
  check("3 contexto final ⇒ 12/15", block.includes('data-diff-old="12"') && block.includes('data-diff-new="15"'));
  check("3 gutter no seleccionable", block.includes("user-select:none"), excerpt(block, 600));
}

// ── 4 · contenido nuevo íntegro ─────────────────────────────────────────────────────────
{
  const full = '{\n  "nombre": "empuje",\n  "unidad": "mN"\n}';
  const sec: DiffSection = { id: "spec", status: "changed", diff: SPEC_DIFF, fullContent: full, fullContentKind: "json" };
  const on = view({ sections: [sec], mode: "versions", baseLabel: "a", nextLabel: "b", showFullContent: true });
  check("4 micro-label «spec — full new version»", on.includes("spec — full new version"), excerpt(on));
  check("4 contenido íntegro (4 filas)", count(on, "data-full-line") === 4, String(count(on, "data-full-line")));
  check("4 texto escapado del contenido", on.includes("&quot;unidad&quot;: &quot;mN&quot;"), excerpt(on));
  const off = view({ sections: [sec], mode: "versions", baseLabel: "a", nextLabel: "b", showFullContent: false });
  check("4 sin showFullContent no aparece", !off.includes("full new version") && !off.includes("data-full-line"));
}

// ── 5 · modelo nuevo ────────────────────────────────────────────────────────────────────
{
  const html = view({ sections: [{ id: "spec", status: "unchanged", diff: "" }], mode: "versions" });
  check("5 aviso de modelo nuevo", html.includes("New model — no previous version to compare. All content is new."), excerpt(html));
}

// ── 6 · payload ilegible ────────────────────────────────────────────────────────────────
{
  const bad = [{ id: "spec", status: "changed", diff: 42 }] as unknown as DiffSection[];
  const html = view({ sections: bad, mode: "versions", baseLabel: "a", nextLabel: "b" });
  check("6 aviso unreadable", html.includes("The diff for this change could not be read. Without it in view, approving would be signing blind."), excerpt(html));
  check("6 en tono error", html.includes("var(--error)"), excerpt(html));
  const notArray = view({ sections: null as unknown as DiffSection[], mode: "versions", baseLabel: "a", nextLabel: "b" });
  check("6 sections no-array ⇒ unreadable", notArray.includes("could not be read"), excerpt(notArray));
}

// ── 7 · CommandDiff (API intacta) ───────────────────────────────────────────────────────
{
  const first = render(createElement(CommandDiff, { diff: "", firstExecution: true }));
  check("7 primera ejecución", first.includes("First run — no previous approval. All content is new."), excerpt(first));
  check("7 label siempre presente", first.includes("Changes since the last approval"), excerpt(first));
  const same = render(createElement(CommandDiff, { diff: "", firstExecution: false }));
  check("7 sin cambios", same.includes("No changes since your last approval."), excerpt(same));
  const three = render(createElement(CommandDiff, { diff: "--- a\n+++ b\n+x = 1", firstExecution: false }));
  check("7 label con diff", three.includes("Changes since the last approval"), excerpt(three));
  check("7 tres líneas", count(three, "data-diff-line") === 3, String(count(three, "data-diff-line")));
  check("7 sin cabecera de sección (una sola)", !three.includes(">script<"), excerpt(three, 600));
}

// ── 8 · colores por token, cero hex ─────────────────────────────────────────────────────
{
  const html = view({ sections: SIX, mode: "versions", baseLabel: "a", nextLabel: "b", showFullContent: true });
  const add = html.match(/<div[^>]*data-diff-line="add"[^>]*>/);
  const del = html.match(/<div[^>]*data-diff-line="del"[^>]*>/);
  check("8 línea + en var(--success)", !!add && add[0].includes("var(--success)"), add?.[0]);
  check("8 línea − en var(--error)", !!del && del[0].includes("var(--error)"), del?.[0]);
  const styles = html.match(/style="[^"]*"/g) ?? [];
  const hex = styles.filter((s) => /#[0-9a-fA-F]{3,8}/.test(s));
  check("8 cero hex en estilos", hex.length === 0, hex.slice(0, 3).join(" | "));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-diff-view: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-diff-view: OK");
