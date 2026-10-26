// Página de arnés WebGL de la fase CFD-12.9: monta el `CfdResultsViewer` real con una superficie
// fabricada (sin login ni backend) y comprueba en píxeles de verdad que:
//   - el color de cada cara coincide con la LUT de la escala (= la leyenda),
//   - la exportación PNG tiene los mismos píxeles en el modelo y en la barra de la leyenda,
//   - un campo constante sale estable (mismo color, el central de la paleta, en dos dibujos),
//   - NaN y valores fuera de rango salen con sus colores propios.
// La empaqueta `scripts/harness/cfd-webgl.mts`; el resultado queda en `window.__cfdWebgl` y en #result.

import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { SurfaceData, SurfaceIndex } from "@/lib/cfdNative";
import { colorBytes, defaultScale, legendColorAt, normalize, resolveScale, type ResolvedScale } from "@/lib/cfdScale";
import { DEFAULT_LAYERS } from "@/lib/cfdView";
import { LocaleProvider } from "@/lib/i18n";
import { CfdResultsViewer, type ViewerApi } from "@/components/cad/cfd/CfdResultsViewer";
import { legendBarBox } from "@/components/cad/cfd/CfdLegend";

type RGB = [number, number, number];
interface Check { name: string; ok: boolean; detail: string }

/** Rejilla de 2 × 2 caras cuadradas en z = 0, de 1 m de lado, una zona de pared. */
function grid(): Omit<SurfaceData, "fields"> {
  const pts: number[] = [];
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) pts.push(i, j, 0);
  const tri: number[] = [];
  const triFace: number[] = [];
  let f = 0;
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      const a = j * 3 + i, b = a + 1, c = a + 4, d = a + 3;
      tri.push(a, b, c, a, c, d);
      triFace.push(f, f);
      f++;
    }
  const index = { format: "quasar-cfd-surface/2", faces: 4, bytes: 0, blocks: {}, zones: [{ index: 0, name: "wall", kind: "wall", faces: 4 }], iteration: 1, partial: false } as unknown as SurfaceIndex;
  return { index, points: new Float32Array(pts), triangles: new Uint32Array(tri), triFace: new Uint32Array(triFace), faceZone: new Uint16Array(4) };
}
const CENTERS: [number, number, number][] = [[0.5, 0.5, 0], [1.5, 0.5, 0], [0.5, 1.5, 0], [1.5, 1.5, 0]];
const near = (a: ArrayLike<number>, b: ArrayLike<number>, tol = 2) => [0, 1, 2].every((k) => Math.abs(a[k] - b[k]) <= tol);
const frames = (n = 3) => new Promise<void>((r) => { let k = 0; const step = () => (++k >= n ? r() : requestAnimationFrame(step)); requestAnimationFrame(step); });

function Harness({ values, scale, apiRef }: { values: Float32Array; scale: ResolvedScale; apiRef: { current: ViewerApi | null } }) {
  const base = useRef(grid());
  const surface: SurfaceData = { ...base.current, fields: {} };
  return (
    <div style={{ position: "relative", width: 480, height: 360, display: "flex" }}>
      <CfdResultsViewer
        active
        surface={surface}
        surfaceValues={values}
        surfaceScale={scale}
        zoneShown={() => true}
        selectedZone={null}
        slice={null}
        sliceValues={null}
        sliceScale={null}
        lines={null}
        lineValues={null}
        linesScale={null}
        layers={DEFAULT_LAYERS}
        legendItems={[{ key: "k", title: "Cp", unit: "", resolved: scale }]}
        legend={{ show: true, title: null, ticks: 5 }}
        readout={{ surface: "Cp", surfaceUnit: "", volume: "", volumeUnit: "" }}
        vertical={[0, 0, 1]}
        cameraCommand={{ nonce: 1, kind: "set", state: { projection: "orthographic", position: [1, 1, 5], target: [1, 1, 0], up: [0, 1, 0], fov: 40, zoom: 1 } }}
        apiRef={apiRef}
      />
    </div>
  );
}

async function pngPixels(blob: Blob): Promise<ImageData> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}
const at = (img: ImageData, x: number, y: number): RGB => {
  const i = 4 * (Math.round(y) * img.width + Math.round(x));
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};

async function run(): Promise<{ passed: boolean; checks: Check[]; dpr: number }> {
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, detail: unknown) => checks.push({ name, ok, detail: JSON.stringify(detail) });
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const apiRef: { current: ViewerApi | null } = { current: null };
  const values = new Float32Array([0, 10, NaN, 20]);
  const spec = { ...defaultScale("pressure"), mode: "manual" as const, min: 0, max: 10 };
  const scale = resolveScale(spec, [{ values }]);
  await act(async () => root.render(<LocaleProvider defaultLocale="es"><Harness values={values} scale={scale} apiRef={apiRef} /></LocaleProvider>));
  await frames();
  const api = apiRef.current;
  if (!api) return { passed: false, checks: [{ name: "visor", ok: false, detail: "sin API (¿WebGL?)" }], dpr: devicePixelRatio };
  const screen: RGB[] = [];
  CENTERS.forEach((c, k) => {
    const p = api.project(c)!;
    const px = api.readPixel(p[0], p[1])!;
    const want = colorBytes(values[k], scale);
    screen.push([px[0], px[1], px[2]]);
    check(`píxel cara ${k} (valor ${values[k]})`, near(px, want), { px, want, at: p });
  });
  check("NaN con su color", near(screen[2], colorBytes(NaN, scale)), screen[2]);
  check("fuera de rango con su color", near(screen[3], colorBytes(20, scale)) && !near(screen[3], colorBytes(10, scale), 0), screen[3]);
  // Exportación: los mismos píxeles del modelo y la barra de la leyenda con el color de cada valor.
  const blob = await api.exportPng();
  const glCanvas = document.querySelector("canvas");
  if (blob) {
    const img = await pngPixels(blob);
    let drawn = 0;
    for (let i = 0; i < img.data.length; i += 4) if (img.data[i] !== 10 || img.data[i + 1] !== 14 || img.data[i + 2] !== 20) drawn++;
    check("exportación PNG", drawn > 0, { size: blob.size, img: [img.width, img.height], gl: [glCanvas?.width, glCanvas?.height], drawn });
    const dpr = img.width / 480;
    CENTERS.forEach((c, k) => {
      const p = api.project(c)!;
      const px = at(img, p[0] * dpr, p[1] * dpr);
      check(`exportación = pantalla, cara ${k}`, near(px, screen[k]), { px, screen: screen[k] });
    });
    const box = legendBarBox(img.width, img.height, dpr, 0);
    for (const v of [0.5, 5, 9.5]) {
      const t = normalize(v, scale);
      const y = box.barY + (1 - t) * box.barH;
      const px = at(img, box.barX + box.barW / 2, y);
      check(`leyenda exportada en ${v}`, near(px, legendColorAt(scale, t), 3) && near(px, colorBytes(v, scale), 4), { px, legend: legendColorAt(scale, t), value: colorBytes(v, scale) });
    }
  }
  // Campo constante: rango abierto alrededor del valor, color central de la paleta y estable.
  const constant = new Float32Array([7, 7, 7, 7]);
  const cScale = resolveScale(defaultScale("pressure"), [{ values: constant }]);
  await act(async () => root.render(<LocaleProvider defaultLocale="es"><Harness values={constant} scale={cScale} apiRef={apiRef} /></LocaleProvider>));
  await frames();
  const p0 = api.project(CENTERS[0])!;
  const a = apiRef.current!.readPixel(p0[0], p0[1])!;
  await frames();
  const b = apiRef.current!.readPixel(p0[0], p0[1])!;
  const mid = [...cScale.lut.slice(3 * 128, 3 * 128 + 3)];
  check("campo constante estable y central", near(a, mid) && near(a, b, 0), { a, b, mid, range: cScale.range });
  // Leyenda HTML: el degradado CSS usa la misma LUT.
  const grad = document.querySelector('[data-testid="cfd-colorbar-gradient"]') as HTMLElement | null;
  const css = grad ? getComputedStyle(grad).backgroundImage : "";
  const lo = cScale.lut.slice(0, 3);
  check("leyenda HTML con la misma LUT", css.includes(`rgb(${lo[0]}, ${lo[1]}, ${lo[2]})`), css.slice(0, 120));
  return { passed: checks.every((c) => c.ok), checks, dpr: devicePixelRatio };
}

void run().then(
  (out) => {
    (window as unknown as { __cfdWebgl: unknown }).__cfdWebgl = out;
    document.getElementById("result")!.textContent = JSON.stringify(out, null, 1);
  },
  (e) => {
    (window as unknown as { __cfdWebgl: unknown }).__cfdWebgl = { passed: false, error: String(e?.stack ?? e) };
    document.getElementById("result")!.textContent = String(e?.stack ?? e);
  },
);
