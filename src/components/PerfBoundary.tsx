"use client";

import { Profiler, type ReactNode } from "react";
import { PERF_ENABLED, perfOnRender } from "@/lib/perf";

/** TEMPORAL: mide los commits de una vista con React Profiler. Sin QUASAR_PERF=1 sólo pinta `children`. */
export function PerfBoundary({ id, children }: { id: string; children: ReactNode }) {
  if (!PERF_ENABLED) return <>{children}</>;
  return <Profiler id={id} onRender={perfOnRender}>{children}</Profiler>;
}
