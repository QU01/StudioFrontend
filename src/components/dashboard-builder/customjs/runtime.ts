/**
 * Runtime de widgets CustomJS (260913-dqw, DW-3).
 *
 * Ejecuta el cuerpo de `function (api) { ... }` en la página (D-DW-1: sin iframe — three.js
 * viene del bundle y un iframe same-process tampoco aislaría un bucle infinito). El código
 * sólo ve `api`: contenedor, tamaño, three + OrbitControls, Plotly perezoso, parámetros,
 * datos del binding, lectores de Studio (`api.sources`), tokens de marca, bucle RAF
 * gestionado y consola. Todo lo que crea el widget se limpia en `dispose()`.
 *
 * Contrato del código:
 *   - puede ser async (AsyncFunction): `await api.sources.latestRun()` funciona;
 *   - puede devolver `{ update({params, data}), dispose() }`;
 *   - si no expone `update`, el host re-monta el widget cuando cambian params/datos.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { widgetSources, type WidgetSources } from "@/lib/dashboardSources";

// ── Tema (tokens de marca leídos del DOM — RQ-G-5: cero hex hardcodeado) ─────
export interface WidgetTheme {
  electric: string;
  cyan: string;
  magenta: string;
  surface0: string;
  surface1: string;
  surface2: string;
  surface3: string;
  inkPrimary: string;
  inkMuted: string;
  inkDim: string;
  success: string;
  warning: string;
  error: string;
}

const TOKENS: ReadonlyArray<[keyof WidgetTheme, string, string]> = [
  ["electric", "--electric", "rgb(58,160,255)"],
  ["cyan", "--cyan", "rgb(92,200,232)"],
  ["magenta", "--magenta", "rgb(232,62,140)"],
  ["surface0", "--surface-0", "rgb(15,19,24)"],
  ["surface1", "--surface-1", "rgb(24,29,35)"],
  ["surface2", "--surface-2", "rgb(26,35,50)"],
  ["surface3", "--surface-3", "rgb(34,42,53)"],
  ["inkPrimary", "--ink-primary", "rgb(226,228,231)"],
  ["inkMuted", "--ink-muted", "rgb(176,190,197)"],
  ["inkDim", "--ink-dim", "rgb(120,144,156)"],
  ["success", "--success", "rgb(74,222,128)"],
  ["warning", "--warning", "rgb(245,158,11)"],
  ["error", "--error", "rgb(248,113,113)"],
];

export function readTheme(): WidgetTheme {
  const out = {} as WidgetTheme;
  const styles = typeof document !== "undefined" ? getComputedStyle(document.documentElement) : null;
  for (const [key, token, fallback] of TOKENS) {
    const v = styles?.getPropertyValue(token).trim();
    out[key] = v || fallback;
  }
  return out;
}

// ── Contrato api / handle ────────────────────────────────────────────────────
export interface WidgetSize {
  width: number;
  height: number;
}

export interface WidgetUpdateCtx {
  params: Record<string, unknown>;
  data: unknown;
}

export interface WidgetHandle {
  update?: (ctx: WidgetUpdateCtx) => void;
  dispose?: () => void;
}

export interface WidgetApi {
  /** Contenedor del widget (ocupa la celda del grid). */
  readonly el: HTMLDivElement;
  width: number;
  height: number;
  readonly THREE: typeof THREE;
  readonly addons: { OrbitControls: typeof OrbitControls };
  params: Record<string, unknown>;
  data: unknown;
  readonly sources: WidgetSources;
  readonly theme: WidgetTheme;
  /** Bucle requestAnimationFrame gestionado: `cb(t, dt)` en segundos. Devuelve `stop()`. */
  animate(cb: (t: number, dt: number) => void): () => void;
  onResize(cb: (size: WidgetSize) => void): () => void;
  loadPlotly(): Promise<typeof import("plotly.js")>;
  log(...args: unknown[]): void;
}

export interface MountOptions {
  host: HTMLElement;
  code: string;
  params: Record<string, unknown>;
  data: unknown;
  onLog?: (line: string) => void;
  onError?: (err: Error) => void;
}

export interface MountedWidget {
  /** Se resuelve cuando el setup terminó (con o sin error). */
  readonly ready: Promise<void>;
  /** `false` → el widget no expone `update`: el host debe re-montar. */
  update(ctx: WidgetUpdateCtx): boolean;
  dispose(): void;
}

type WidgetFn = (api: WidgetApi) => Promise<unknown>;

// AsyncFunction no es global: se obtiene del prototipo de una función async.
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => WidgetFn;

/** Compila el cuerpo del widget. Lanza `SyntaxError` sin ejecutar nada (el editor lo usa). */
export function compileWidget(code: string): WidgetFn {
  return new AsyncFunction("api", `"use strict";\n${code}`);
}

function fmt(v: unknown): string {
  if (typeof v === "string") return v;
  if (v instanceof Error) return v.message;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function mountCustomWidget(opts: MountOptions): MountedWidget {
  const root = document.createElement("div");
  root.style.cssText = "position:relative;width:100%;height:100%;overflow:hidden;";
  opts.host.appendChild(root);

  let disposed = false;
  let handle: WidgetHandle | null = null;
  let pending: WidgetUpdateCtx | null = null;
  const stops = new Set<() => void>();
  const resizeCbs = new Set<(size: WidgetSize) => void>();

  const fail = (e: unknown) => {
    const err = e instanceof Error ? e : new Error(String(e));
    opts.onError?.(err);
  };

  const api: WidgetApi = {
    el: root,
    width: root.clientWidth || opts.host.clientWidth || 300,
    height: root.clientHeight || opts.host.clientHeight || 200,
    THREE,
    addons: { OrbitControls },
    params: { ...opts.params },
    data: opts.data,
    sources: widgetSources,
    theme: readTheme(),
    animate(cb) {
      let id = 0;
      let stopped = false;
      // El reloj es el del propio requestAnimationFrame (timeline del documento): mezclarlo
      // con performance.now() da dt negativos en entornos donde no coinciden.
      let start = -1;
      let last = 0;
      const tick = (now: number) => {
        if (disposed || stopped) return;
        if (start < 0) {
          start = now;
          last = now;
        }
        const dt = (now - last) / 1000;
        last = now;
        try {
          cb((now - start) / 1000, dt);
        } catch (e) {
          fail(e);
          return; // un error en el frame detiene el bucle: no se spamea la consola
        }
        id = requestAnimationFrame(tick);
      };
      id = requestAnimationFrame(tick);
      const stop = () => {
        stopped = true;
        cancelAnimationFrame(id);
        stops.delete(stop);
      };
      stops.add(stop);
      return stop;
    },
    onResize(cb) {
      resizeCbs.add(cb);
      return () => resizeCbs.delete(cb);
    },
    async loadPlotly() {
      const mod = await import("plotly.js/dist/plotly");
      return ((mod as { default?: unknown }).default ?? mod) as typeof import("plotly.js");
    },
    log(...args) {
      opts.onLog?.(args.map(fmt).join(" "));
    },
  };

  const observer =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          const width = root.clientWidth;
          const height = root.clientHeight;
          if (!width || !height) return;
          api.width = width;
          api.height = height;
          for (const cb of resizeCbs) {
            try {
              cb({ width, height });
            } catch (e) {
              fail(e);
            }
          }
        })
      : null;
  observer?.observe(root);

  const ready = (async () => {
    try {
      const fn = compileWidget(opts.code);
      const result = await fn(api);
      if (disposed) {
        (result as WidgetHandle | null)?.dispose?.();
        return;
      }
      handle = result && typeof result === "object" ? (result as WidgetHandle) : {};
      if (pending && typeof handle.update === "function") {
        const ctx = pending;
        pending = null;
        handle.update(ctx);
      }
    } catch (e) {
      fail(e);
      handle = {};
    }
  })();

  return {
    ready,
    update(ctx) {
      if (disposed) return true;
      api.params = { ...ctx.params };
      api.data = ctx.data;
      if (!handle) {
        pending = ctx; // el setup sigue corriendo: se aplica al terminar
        return true;
      }
      if (typeof handle.update !== "function") return false;
      try {
        handle.update(ctx);
      } catch (e) {
        fail(e);
      }
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      for (const stop of [...stops]) stop();
      stops.clear();
      resizeCbs.clear();
      try {
        handle?.dispose?.();
      } catch (e) {
        fail(e);
      }
      root.replaceChildren();
      root.remove();
    },
  };
}
