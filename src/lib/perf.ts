// Instrumentación TEMPORAL de rendimiento. Sólo se activa si el preload de Electron publica
// `window.__quasar__.perf` (QUASAR_PERF=1); en cualquier otro caso cada función es un no-op.
//
// Acumula en memoria y main lo recoge con `window.__quasarPerf.drain()` (electron/perf.js):
//   - `events`: por evento de WebSocket, emisión en el backend → recepción → siguiente pintado.
//   - `longtasks` / `frames`: tareas >50 ms y Long Animation Frames, con el script culpable.
//   - `inputs`: latencia de interacción (Event Timing).
//   - `commits`: commits de React >16 ms (requiere `next build --profile`).

import type { ProfilerOnRenderCallback } from "react";

interface PerfMark { id: number; t: number }
interface PerfBuffer {
  events: { ch: string; type: string; id: number; net: number; paint: number }[];
  longtasks: { at: number; ms: number }[];
  frames: { at: number; ms: number; block: number; script: string }[];
  inputs: { name: string; ms: number }[];
  commits: { id: string; ms: number; phase: string }[];
  commitCount: Record<string, { n: number; ms: number }>;
}

const MAX = 20_000;
const empty = (): PerfBuffer => ({ events: [], longtasks: [], frames: [], inputs: [], commits: [], commitCount: {} });

export const PERF_ENABLED =
  typeof window !== "undefined" &&
  Boolean((window as unknown as { __quasar__?: { perf?: boolean } }).__quasar__?.perf);

let buf = empty();
const push = <T,>(list: T[], item: T) => { if (list.length < MAX) list.push(item); };

function observe(type: string, cb: (e: PerformanceEntry) => void, extra: object = {}) {
  try {
    new PerformanceObserver((l) => l.getEntries().forEach(cb)).observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
  } catch { /* tipo de entrada no soportado por este Chromium */ }
}

if (PERF_ENABLED) {
  observe("longtask", (e) => push(buf.longtasks, { at: Math.round(e.startTime), ms: Math.round(e.duration) }));
  observe("long-animation-frame", (e) => {
    const f = e as PerformanceEntry & { blockingDuration: number; scripts?: { duration: number; sourceURL: string; sourceFunctionName: string; invoker: string }[] };
    const top = [...(f.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
    push(buf.frames, {
      at: Math.round(f.startTime), ms: Math.round(f.duration), block: Math.round(f.blockingDuration),
      script: top ? `${top.invoker} ${top.sourceFunctionName} ${top.sourceURL.split("/").pop()} ${Math.round(top.duration)}ms` : "",
    });
  });
  observe("event", (e) => push(buf.inputs, { name: e.name, ms: e.duration }), { durationThreshold: 16 });
  (window as unknown as { __quasarPerf: unknown }).__quasarPerf = {
    drain: () => {
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      const out = { ...buf, heapMb: memory ? Math.round(memory.usedJSHeapSize / 1048576) : null, dom: document.getElementsByTagName("*").length };
      buf = empty();
      return out;
    },
  };
}

/** Un evento recién parseado del WebSocket `ch`: mide emisión → recepción → pintado. */
export function perfEvent(ch: string, event: unknown): void {
  if (!PERF_ENABLED) return;
  const mark = (event as { _perf?: PerfMark } | null)?._perf;
  if (!mark) return;
  const got = Date.now();
  const t0 = performance.now();
  // rAF + macrotarea: el instante siguiente al pintado del frame que incluye este evento.
  requestAnimationFrame(() => {
    const c = new MessageChannel();
    c.port1.onmessage = () => push(buf.events, {
      ch, type: (event as { type?: string }).type ?? "?", id: mark.id,
      net: Math.round((got - mark.t) * 10) / 10, paint: Math.round((performance.now() - t0) * 10) / 10,
    });
    c.port2.postMessage(0);
  });
}

export const perfOnRender: ProfilerOnRenderCallback = (id, phase, actual) => {
  const c = (buf.commitCount[id] ??= { n: 0, ms: 0 });
  c.n += 1;
  c.ms += actual;
  if (actual > 16) push(buf.commits, { id, ms: Math.round(actual), phase });
};
