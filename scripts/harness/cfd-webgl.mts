// Empaqueta la página de arnés WebGL de la fase CFD-12.9 (`cfd-webgl/page.tsx`) con esbuild, fuera de
// Next: sin login, sin backend y sin depender de quién ocupe :3000. esbuild vive fuera del proyecto
// (ESBUILD_DIR, como JSDOM_DIR en los arneses jsdom). Desde frontend/:
//   ESBUILD_DIR=<carpeta con node_modules/esbuild> OUT_DIR=<carpeta> npx --yes tsx scripts/harness/cfd-webgl.mts
// Después se sirve OUT_DIR (p. ej. `python -m http.server`) y se abre index.html en un navegador con
// WebGL (el panel del navegador de la app o Chromium con SwiftShader): el resultado queda en
// `window.__cfdWebgl` ({passed, checks}) y en el bloque #result de la página.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

if (!process.env.ESBUILD_DIR) throw new Error("ESBUILD_DIR: carpeta con esbuild instalado (npm i esbuild)");
if (!process.env.OUT_DIR) throw new Error("OUT_DIR: carpeta de salida (fuera del repositorio)");
const esbuild = createRequire(pathToFileURL(`${process.env.ESBUILD_DIR}/`).href)("esbuild");
const FRONT = fileURLToPath(new URL("../../", import.meta.url));
const out = process.env.OUT_DIR;
mkdirSync(out, { recursive: true });

await esbuild.build({
  entryPoints: [join(FRONT, "scripts/harness/cfd-webgl/page.tsx")],
  bundle: true,
  format: "esm",
  outfile: join(out, "bundle.js"),
  tsconfig: join(FRONT, "tsconfig.json"),
  jsx: "automatic",
  nodePaths: [join(FRONT, "node_modules")],
  define: { "process.env.NODE_ENV": '"development"', "process.env.NEXT_PUBLIC_API_URL": '""' },
  // otros `process.env.*` de la app (URLs del backend) quedan vacíos: la página no habla con él
  banner: { js: "var process = globalThis.process ?? { env: {} };" },
  logLevel: "warning",
});
writeFileSync(
  join(out, "index.html"),
  `<!doctype html><html><head><meta charset="utf-8"><title>CFD-12.9 WebGL</title>
<style>body{margin:0;background:#0A0E14;color:#E6EDF3;font:12px monospace}#result{white-space:pre-wrap;padding:8px}
/* sin Tailwind: las pocas clases de maquetación que usa el visor */
.relative{position:relative}.absolute{position:absolute}.inset-0{top:0;right:0;bottom:0;left:0}.flex-1{flex:1 1 0%}
.flex{display:flex}.flex-col{flex-direction:column}.bottom-3{bottom:12px}.right-3{right:12px}.left-3{left:12px}.top-3{top:12px}</style></head>
<body><div id="root"></div><pre id="result">corriendo…</pre><script type="module" src="./bundle.js"></script></body></html>`,
);
console.log(`ok ${join(out, "index.html")}`);
