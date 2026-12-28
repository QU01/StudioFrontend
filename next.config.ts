import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { NextConfig } from "next";

// Aquí y no en un `prebuild` de npm: el instalador se construye con `npx next build --webpack`, que se lo salta, y
// sin esta copia no abre ningún editor de código (src/lib/monaco.ts ya no usa el CDN).
execFileSync(process.execPath, [join(process.cwd(), "scripts", "copy-monaco.mjs")], { stdio: "inherit" });

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
