import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!process.env.ESBUILD_DIR || !process.env.OUT_DIR) throw new Error("ESBUILD_DIR and OUT_DIR required");
const esbuild = createRequire(pathToFileURL(`${process.env.ESBUILD_DIR}/`).href)("esbuild");
const front = fileURLToPath(new URL("../../", import.meta.url)), out = process.env.OUT_DIR;
mkdirSync(out, { recursive: true });
await esbuild.build({ entryPoints: [join(front, "scripts/harness/cfd-advanced17-webgl.tsx")], bundle: true, format: "esm", outfile: join(out, "bundle.js"),
  tsconfig: join(front, "tsconfig.json"), jsx: "automatic", nodePaths: [join(front,"node_modules")],
  define: { "process.env.NODE_ENV": '"development"', "process.env.NEXT_PUBLIC_API_URL": '""' }, banner: { js: "var process = globalThis.process ?? { env: {} };" }, logLevel: "warning" });
const chunks = join(front, ".next/static/chunks");
const css = readdirSync(chunks).filter(n => n.endsWith(".css"));
for (const name of css) copyFileSync(join(chunks, name), join(out, name));
writeFileSync(join(out, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><title>CFD-17 UI fixture</title>${css.map(n => `<link rel="stylesheet" href="./${n}">`).join("")}<style>body{margin:0} :root{--surface-1:#10161f;--surface-2:#161e29;--surface-3:#222a35;--ink:#dce4ef;--ink-muted:#a6b2c2;--ink-dim:#78889d;--electric:#3aa0ff}button{cursor:pointer}input,select{background:#161e29;color:#dce4ef}</style></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>`);
console.log(join(out, "index.html"));
