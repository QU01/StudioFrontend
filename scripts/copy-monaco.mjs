// Copia Monaco a public/monaco/vs para que los editores de código funcionen sin internet.
// @monaco-editor/react lo descarga de cdn.jsdelivr.net si no se le dice otra cosa (ver src/lib/monaco.ts).
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "monaco-editor");
const target = join(root, "public", "monaco");
const stamp = join(target, "version.txt");

const { version } = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
if (existsSync(stamp) && readFileSync(stamp, "utf8") === version) process.exit(0);
rmSync(target, { recursive: true, force: true });
cpSync(join(source, "min", "vs"), join(target, "vs"), { recursive: true });
writeFileSync(stamp, version);
console.log(`Monaco ${version} copiado a public/monaco`);
