// article-render.mts (10-10; PUB-7/PUB-10) — harness DURADERO del renderer canónico de
// artículos (`src/lib/quasar-render/ArticleRenderer`, espejo byte a byte de
// website/src/quasar-render) renderizado en servidor (`react-dom/server.renderToStaticMarkup`)
// SIN DOM, jsdom ni navegador: el espejo no toca APIs de navegador a nivel de módulo
// (Plotly se importa en diferido; `useMediaQuery` y los efectos no corren en SSR).
//
// Fija, con la fixture real `src/lib/quasar-render/__fixtures__/article.json`, que:
//   1. La estructura sale: `<h1`…`<h4`, listas, cita, código, separador, imagen propia.
//   2. Los embeds usan los marcadores de `WidgetCard` (`data-widget-type` / `data-widget-id`):
//      el widgetEmbed (PlotlyChart) y los widgets del dashboard resuelto (#7); el dashboard
//      NO resuelto (#99) cae al aviso "Dashboard no disponible" con su enlace.
//   3. La tarjeta de artefacto pinta kind/título/meta inocua y NUNCA un objeto anidado.
//   4. Seguridad: `href="javascript:` jamás (el texto del enlace se conserva como texto),
//      ni `<script` (texto y bloques de código llegan escapados), el nodo fuera de la
//      whitelist (`tableOfContents`) no se pinta y la marca desconocida conserva el texto.
//   5. Un widgetEmbed CustomJS (añadido aquí: la fixture no lo trae) renderiza el
//      `<iframe sandbox="allow-scripts" src="/sandbox.html">` con el placeholder
//      "Cargando widget…" y la leyenda de parámetros; nunca el código del autor inline.
//
// Se ejecuta con `bash scripts/check-pub-harness.sh` desde `frontend/` (tsx 4.23.13 vía
// `npx --yes`, `--tsconfig tsconfig.json`; sin dependencias nuevas). Sin JSX: `.mts` usa
// `createElement`.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}
const excerpt = (html: string, n = 240) => html.slice(0, n);

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { ArticleRenderer } = await import("@/lib/quasar-render");
type ArticleDoc = import("@/lib/quasar-render").ArticleDoc;
type PMNode = import("@/lib/quasar-render").PMNode;

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, "..", "..", "src", "lib", "quasar-render", "__fixtures__", "article.json");
const fixture = JSON.parse(readFileSync(fixturePath, "utf-8")) as ArticleDoc;

const render = (doc: ArticleDoc) => renderToStaticMarkup(createElement(ArticleRenderer, { doc }));

// ── 1-4. Fixture real ───────────────────────────────────────────────────────────────────
const html = render(fixture);
check("render: article root", html.includes('<article class="quasar-article') && html.includes(`data-article-slug="${fixture.slug}"`), excerpt(html));
check("render: h1", html.includes("<h1"));
check("render: h2", html.includes("<h2"));
check("render: h3 + h4", html.includes("<h3") && html.includes("<h4"));
check("render: marcas", html.includes("<strong") && html.includes("<em>") && html.includes("<u ") && html.includes("<s ") && html.includes("<code"));
check("render: enlace https", html.includes('href="https://example.com/calibracion"') && html.includes('rel="noopener nofollow noreferrer"'));
check("render: listas", html.includes("<ul") && html.includes("<ol") && (html.match(/<li/g) ?? []).length >= 6);
check("render: cita + código + hr", html.includes("<blockquote") && html.includes('data-language="python"') && html.includes("<hr"));
check("render: imagen propia", html.includes('src="/media/uploads/12/impulsor.webp"') && html.includes('loading="lazy"'), excerpt(html));
check("render: pie de imagen", html.includes("Impulsor de 64 mm"));

// 2. Embeds con los marcadores de WidgetCard.
check("widget: data-widget-type", html.includes('data-widget-type="PlotlyChart"') && html.includes('data-widget-id="w-plot"'), excerpt(html));
check("widget: caption", html.includes("Figura 1 — barrido"));
check("widget: alto en filas", html.includes("height:240px"), excerpt(html));
check("dashboard #7: resuelto", html.includes('data-widget-id="w-metric"') && html.includes('data-widget-id="w-table"'));
check("dashboard #7: enlace", html.includes('href="/u/nvazquez/d/compresor-centrifugo-demo"'));
check("dashboard #7: métrica", html.includes("84.27"), excerpt(html));
check("dashboard #99: no disponible", html.includes("Dashboard no disponible") && html.includes('href="/u/nvazquez/d/dashboard-privado"'));

// 3. Tarjeta de artefacto.
check("artifact: kind + título", html.includes("Diseñador") && html.includes("Diseñador de compresores centrífugos"));
check("artifact: meta inocua", html.includes("n_versions") && html.includes("3 elementos"));
check("artifact: sin objetos anidados", !html.includes("secret_path") && !html.includes("nested"), excerpt(html));

// 4. Seguridad.
check("seguridad: sin <script", !/<script/i.test(html));
check("seguridad: sin href javascript:", !/href\s*=\s*["']\s*javascript:/i.test(html));
check("seguridad: texto del enlace peligroso conservado (sin <a>)", html.includes("javascript:alert(1)") && !html.includes('<a href="javascript:'));
check("seguridad: nodo desconocido no se pinta", !html.includes("nodo desconocido"));
check("seguridad: marca desconocida conserva el texto", html.includes("resaltado"));
check("fixture: sin iframes (no trae CustomJS)", !html.includes("<iframe"));

// ── 5. CustomJS: iframe sandbox + placeholder ───────────────────────────────────────────
const customJs: PMNode = {
  type: "widgetEmbed",
  attrs: {
    schema: 1,
    h: 5,
    caption: "Widget JS",
    widget: {
      id: "w-js",
      type: "CustomJS",
      binding: { run_id: 42, node_id: "eval", field_path: "metrics" },
      config: {
        title: "Resumen JS",
        code: "api.el.textContent = '<script>alert(1)</script>' + JSON.stringify(api.data);",
        params: [{ name: "scale", type: "range", label: "Escala", min: 0.5, max: 2, step: 0.1, default: 1.2 }],
        values: { scale: 1.5 },
      },
      data_snapshot: { schema: 1, value: { eta_is: 0.84 }, sources: null, bytes: 20 },
    },
  },
};
const withJs: ArticleDoc = { ...fixture, content: { type: "doc", content: [...(fixture.content.content ?? []), customJs] } };
const htmlJs = render(withJs);
check("customjs: data-widget-type", htmlJs.includes('data-widget-type="CustomJS"') && htmlJs.includes('data-widget-id="w-js"'));
check("customjs: iframe sandbox", /<iframe[^>]*sandbox="allow-scripts"/.test(htmlJs), excerpt(htmlJs.slice(htmlJs.indexOf("<iframe"))));
check("customjs: sandbox.html", /<iframe[^>]*src="\/sandbox\.html"/.test(htmlJs));
check("customjs: referrerpolicy", /<iframe[^>]*referrerpolicy="no-referrer"/i.test(htmlJs));
check("customjs: placeholder", htmlJs.includes("Cargando widget…"));
check("customjs: leyenda de parámetros", htmlJs.includes("Escala") && htmlJs.includes("1.5"));
check("customjs: código nunca inline", !htmlJs.includes("alert(1)</script>") && !/<script/i.test(htmlJs), excerpt(htmlJs));

// Texto y bloque de código con HTML crudo: siempre escapados.
const hostile: ArticleDoc = {
  ...fixture,
  embedded_dashboards: {},
  content: {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "<script>alert('x')</script><img src=x onerror=alert(1)>" }] },
      { type: "codeBlock", attrs: { language: "html" }, content: [{ type: "text", text: "<script>alert('y')</script>" }] },
      { type: "image", attrs: { src: "javascript:alert(1)", alt: "mala" } },
      { type: "image", attrs: { src: "//evil.example/x.png", alt: "protocolo relativo" } },
    ],
  },
};
const htmlHostile = render(hostile);
check("hostil: sin <script", !/<script/i.test(htmlHostile), excerpt(htmlHostile));
check("hostil: sin <img onerror", !/<img[^>]*onerror/i.test(htmlHostile), excerpt(htmlHostile));
check("hostil: texto escapado", htmlHostile.includes("&lt;script&gt;"));
check("hostil: imagen javascript: no se pinta", !htmlHostile.includes("javascript:alert"), excerpt(htmlHostile));
check("hostil: imagen //evil no se pinta", !htmlHostile.includes("evil.example"), excerpt(htmlHostile));
check("hostil: sin contenido → aviso", render({ ...fixture, content: { type: "paragraph" } }).includes("no tiene contenido"));

if (failures.length) {
  console.error(`FAIL article-render (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("article-render: OK");
