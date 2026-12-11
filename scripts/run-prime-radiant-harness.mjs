// Run from frontend/. The toolchain lives outside package.json/lockfile.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const modules = process.env.PR_HARNESS_MODULES;
if (!modules)
  throw new Error(
    "Set PR_HARNESS_MODULES to a Node toolchain containing jsdom and esbuild.",
  );
const output = process.env.PR_ARTIFACT_DIR;
if (!output) throw new Error("Set PR_ARTIFACT_DIR to the output directory.");
fs.mkdirSync(output, { recursive: true });
const esbuild = require(path.join(modules, "esbuild"));
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");
const css = await postcss([tailwind()]).process(
  fs.readFileSync("src/app/globals.css", "utf8"),
  { from: path.resolve("src/app/globals.css") },
);
fs.writeFileSync(path.join(output, "styles.css"), css.css);
await esbuild.build({
  // Optional entry: node scripts/run-prime-radiant-harness.mjs scripts/harness/<file>.tsx
  entryPoints: [process.argv[2] ?? "scripts/harness/prime-radiant.tsx"],
  outfile: path.join(output, "harness.mjs"),
  bundle: true,
  format: "esm",
  platform: "node",
  packages: "external",
  tsconfig: "tsconfig.json",
  plugins: [
    {
      name: "test-seams",
      setup(build) {
        // Node cannot import stylesheets (e.g. @xyflow/react/dist/style.css); the harness has its own CSS.
        build.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "stub-css" }));
        // Node cannot import JSON or the UMD build of topojson-client by name: bundle the map data.
        build.onResolve({ filter: /^(world-atlas|topojson-client)(\/|$)/ }, (args) => ({
          path: createRequire(path.join(args.resolveDir, "index.js")).resolve(args.path),
        }));
        build.onLoad({ filter: /.*/, namespace: "stub-css" }, () => ({ contents: "", loader: "js" }));
        build.onLoad({ filter: /[/\\]lib[/\\]auth\.ts$/ }, () => ({
          contents:
            "export const fetchWithAuth=(...args)=>fetch(...args); export const getAccessToken=()=>null; export const getCurrentUser=()=>null; export const renewAccessToken=async()=>false; export const getAuthGeneration=()=>\"0\"; export const subscribeAuthGeneration=()=>()=>{};",
          loader: "ts",
        }));
        build.onLoad(
          { filter: /[/\\]settings[/\\]SettingsPanel\.tsx$/ },
          () => ({
            contents: "export function SettingsPanel(){return null;}",
            loader: "tsx",
          }),
        );
      },
    },
  ],
});
await import(pathToFileURL(path.join(output, "harness.mjs")).href);
