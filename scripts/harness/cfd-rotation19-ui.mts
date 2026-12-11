import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!process.env.ESBUILD_DIR || !process.env.OUT_DIR) throw new Error("ESBUILD_DIR and OUT_DIR required");
const esbuild = createRequire(pathToFileURL(`${process.env.ESBUILD_DIR}/`).href)("esbuild");
const front = fileURLToPath(new URL("../../", import.meta.url)), out = process.env.OUT_DIR;
mkdirSync(out, { recursive: true });
await esbuild.build({ entryPoints: [join(front, process.env.ENTRY_POINT ?? "scripts/harness/cfd-rotation19-ui.tsx")], bundle: true, format: "esm", outfile: join(out, "bundle.js"),
  tsconfig: join(front, "tsconfig.json"), jsx: "automatic", nodePaths: [join(front, "node_modules")],
  define: { "process.env.NODE_ENV": '"development"', "process.env.NEXT_PUBLIC_API_URL": '""' }, banner: { js: "var process = globalThis.process ?? { env: {} };" }, logLevel: "warning" });
const chunks = join(front, ".next/static/chunks");
const css = readdirSync(chunks).filter(n => n.endsWith(".css"));
for (const name of css) copyFileSync(join(chunks, name), join(out, name));
writeFileSync(join(out, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CFD-19 UI fixture</title>${css.map(n => `<link rel="stylesheet" href="./${n}">`).join("")}<style>
body{margin:0;background:#0b1018;font-family:Arial,sans-serif}:root{--surface-1:#10161f;--surface-2:#161e29;--surface-3:#222a35;--ink-primary:#dce4ef;--ink-muted:#a6b2c2;--ink-dim:#78889d;--electric:#3aa0ff;--quasar-font-mono:monospace}
button{cursor:pointer}input,select{background:#161e29;color:#dce4ef}h2{font-size:14px;margin:12px 0}.fixture-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;align-items:start}.fixture-grid>section{min-width:0}@media(max-width:1050px){.fixture-grid{grid-template-columns:1fr 1fr}.fixture-grid>section:last-child{grid-column:1/-1}}@media(max-width:650px){.fixture-grid{grid-template-columns:1fr}.fixture-grid>section:last-child{grid-column:auto}}
</style></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>`);
console.log(join(out, "index.html"));
