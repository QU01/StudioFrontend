// article-markdown.mts (10-09; PUB-10) — harness DURADERO de `src/lib/articleMarkdown.ts`
// SIN DOM: ida y vuelta JSON tiptap → Markdown → JSON del artículo.
//
// Fija que:
//   1. `toMarkdown` exporta TODO: títulos, marcas, listas, cita, código, separador,
//      la imagen con su directiva `::quasar-image {…}` y los tres nodos propios como
//      cercos ```quasar-widget / quasar-dashboard / quasar-artifact.
//   2. `fromMarkdown` de esa exportación devuelve el MISMO recuento de nodos por tipo,
//      y los attrs de los nodos propios y de la imagen sobreviven.
//   3. Markdown estándar (sin directivas) importa la estructura esperada; una imagen
//      externa (fuera del `/media/` propio) queda como párrafo con enlace, y un enlace
//      con esquema no permitido (`ftp:`) pierde la marca.
//
// Se ejecuta con `bash scripts/check-pub-harness.sh` desde `frontend/` (tsx 4.23.13 vía
// `npx --yes`, `--tsconfig tsconfig.json`; sin dependencias nuevas de verificación).

// ── Stubs (ANTES de importar módulos del proyecto: imports dinámicos más abajo) ─────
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

const { toMarkdown, fromMarkdown, countNodes } = await import("@/lib/articleMarkdown");
type JSONContent = import("@tiptap/core").JSONContent;

const MEDIA = "http://localhost:8001/media/";

// ── 1+2. Ida y vuelta de un documento con todos los tipos ────────────────────────────
const widget = {
  id: "w1",
  type: "LineChart",
  binding: { run_id: 7, node_id: "train", field_path: "history.loss" },
  config: { title: "Pérdida por época" },
};
const sample: JSONContent = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Título con acento" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Negrita", marks: [{ type: "bold" }] },
        { type: "text", text: " y " },
        { type: "text", text: "cursiva", marks: [{ type: "italic" }] },
        { type: "text", text: " y " },
        { type: "text", text: "tachado", marks: [{ type: "strike" }] },
        { type: "text", text: " y " },
        { type: "text", text: "código", marks: [{ type: "code" }] },
        { type: "text", text: " y " },
        { type: "text", text: "enlace", marks: [{ type: "link", attrs: { href: "https://quasar.dev/x" } }] },
        { type: "text", text: "." },
      ],
    },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Sección" }] },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "uno" }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "dos" }] }] },
      ],
    },
    {
      type: "orderedList",
      attrs: { start: 3 },
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "tres" }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "cuatro" }] }] },
      ],
    },
    { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "Una cita." }] }] },
    { type: "codeBlock", attrs: { language: "python" }, content: [{ type: "text", text: "print('hola')\nx = 1" }] },
    { type: "horizontalRule" },
    {
      type: "image",
      attrs: { src: `${MEDIA}uploads/1/foto.webp`, upload_id: 12, alt: "Foto", width: 800, height: 600, caption: "Pie de foto" },
    },
    { type: "widgetEmbed", attrs: { schema: 1, h: 6, caption: "Curva", widget } },
    {
      type: "dashboardEmbed",
      attrs: { schema: 1, published_dashboard_id: 5, slug: "cfd", username: "nick", title: "CFD", display: "compact" },
    },
    {
      type: "artifactCard",
      attrs: { schema: 1, kind: "dataset", id: 3, published_artifact_id: 9, title: "Iris", summary: "150 filas", meta: { rows: 150, columns: 5 } },
    },
    { type: "paragraph", content: [{ type: "text", text: "Fin." }] },
  ],
};

const md = toMarkdown(sample);
check("md: heading", md.includes("# Título con acento"));
check("md: marks", md.includes("**Negrita**") && md.includes("*cursiva*") && md.includes("~~tachado~~") && md.includes("`código`"));
check("md: link", md.includes("[enlace](https://quasar.dev/x)"));
check("md: bullet list", md.includes("- uno\n- dos"));
check("md: ordered list", md.includes("3. tres\n4. cuatro"));
check("md: blockquote", md.includes("> Una cita."));
check("md: code fence", md.includes("```python\nprint('hola')\nx = 1\n```"));
check("md: hr", md.includes("\n---\n"));
check("md: image", md.includes(`![Foto](${MEDIA}uploads/1/foto.webp "Pie de foto")\n::quasar-image {"upload_id":12,"width":800,"height":600}`), md);
check("md: widget fence", md.includes("```quasar-widget\n{"));
check("md: dashboard fence", md.includes("```quasar-dashboard\n{"));
check("md: artifact fence", md.includes("```quasar-artifact\n{"));
check("md: sin HTML", !/<[a-z]+[\s>]/i.test(md), md);

const back = fromMarkdown(md, { mediaPrefix: MEDIA });
const before = countNodes(sample);
const after = countNodes(back);
for (const type of Object.keys(before)) {
  check(`roundtrip: ${type}`, before[type] === after[type], `${before[type]} → ${after[type] ?? 0}`);
}
for (const type of Object.keys(after)) {
  check(`roundtrip: sin nodos extra (${type})`, type in before, `${after[type]} nodos inesperados`);
}

const find = (doc: JSONContent, type: string): JSONContent[] => {
  const out: JSONContent[] = [];
  const walk = (n: JSONContent) => {
    if (n.type === type) out.push(n);
    n.content?.forEach(walk);
  };
  walk(doc);
  return out;
};
const img = find(back, "image")[0];
check("roundtrip: image attrs", !!img && img.attrs?.upload_id === 12 && img.attrs?.width === 800 && img.attrs?.caption === "Pie de foto", JSON.stringify(img));
const w = find(back, "widgetEmbed")[0];
check("roundtrip: widget attrs", !!w && w.attrs?.h === 6 && JSON.stringify(w.attrs?.widget) === JSON.stringify(widget), JSON.stringify(w));
const d = find(back, "dashboardEmbed")[0];
check("roundtrip: dashboard attrs", !!d && d.attrs?.published_dashboard_id === 5 && d.attrs?.display === "compact", JSON.stringify(d));
const a = find(back, "artifactCard")[0];
check("roundtrip: artifact attrs", !!a && a.attrs?.published_artifact_id === 9 && a.attrs?.kind === "dataset", JSON.stringify(a));
const ol = find(back, "orderedList")[0];
check("roundtrip: ordered start", !!ol && ol.attrs?.start === 3, JSON.stringify(ol?.attrs));
const h1 = find(back, "heading")[0];
check("roundtrip: heading level", !!h1 && h1.attrs?.level === 1);
const marks = find(back, "text").flatMap((t) => (t.marks ?? []).map((m) => m.type));
for (const m of ["bold", "italic", "strike", "code", "link"]) check(`roundtrip: mark ${m}`, marks.includes(m));

// El segundo viaje debe ser estable (idempotencia del formato).
check("roundtrip: idempotente", toMarkdown(back) === md);

// ── 3. Markdown estándar ─────────────────────────────────────────────────────────────
const standard = `# Hola

Un párrafo con **negrita**, [un enlace](https://example.org) y ![externa](https://cdn.example.org/a.png).

Enlace [peligroso](ftp://example.org/f) sin marca (esquema no permitido).

##### Nivel cinco se acota

* a
* b

1. uno
2. dos

> cita

\`\`\`
sin lenguaje
\`\`\`

---

| col | col |
|-----|-----|
| 1   | 2   |
`;
const std = fromMarkdown(standard, { mediaPrefix: MEDIA });
const c = countNodes(std);
check("std: doc", std.type === "doc");
check("std: headings", c.heading === 2, JSON.stringify(c));
check("std: heading acotado a 4", find(std, "heading")[1]?.attrs?.level === 4);
check("std: sin nodo image externo", !c.image, JSON.stringify(c));
const extLink = find(std, "text").find((t) => t.text === "externa");
check("std: imagen externa → enlace", !!extLink && !!extLink.marks?.some((m) => m.type === "link" && m.attrs?.href === "https://cdn.example.org/a.png"), JSON.stringify(extLink));
// Sin marca, el texto se fusiona con sus vecinos en un único nodo de texto plano.
const danger = find(std, "text").find((t) => t.text?.includes("peligroso"));
check("std: ftp: sin marca link", !!danger && !(danger.marks ?? []).some((m) => m.type === "link"), JSON.stringify(danger));
check("std: listas", c.bulletList === 1 && c.orderedList === 1 && c.listItem === 4, JSON.stringify(c));
check("std: blockquote + codeBlock + hr", c.blockquote === 1 && c.codeBlock === 1 && c.horizontalRule === 1, JSON.stringify(c));
check("std: code sin lenguaje", find(std, "codeBlock")[0]?.attrs?.language === null);
check("std: tabla como párrafo (sin nodos table)", !Object.keys(c).some((k) => k.startsWith("table")), JSON.stringify(c));
check("std: nodos permitidos", Object.keys(c).every((k) => ["doc", "paragraph", "heading", "text", "bulletList", "orderedList", "listItem", "blockquote", "codeBlock", "horizontalRule", "hardBreak", "image", "widgetEmbed", "dashboardEmbed", "artifactCard"].includes(k)), JSON.stringify(c));
// Lo importado debe volver a exportarse sin lanzar (encaja en el esquema).
check("std: re-export", typeof toMarkdown(std) === "string");
check("vacío: doc con párrafo", countNodes(fromMarkdown("")).paragraph === 1);

if (failures.length) {
  console.error(`FAIL article-markdown (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("article-markdown: OK");
