// Monaco desde la propia aplicación y no desde un CDN: Studio es local y tiene que abrir sus editores sin internet.
// `page.tsx` importa este módulo antes que ninguna vista; el ajuste es global y vale para todos los editores.
// Los ficheros los pone en public/ `scripts/copy-monaco.mjs`, que lanza `next.config.ts` en cada `dev` y `build`.
import { loader } from "@monaco-editor/react";

loader.config({ paths: { vs: "/monaco/vs" } });
