"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadNativeSurface, type SurfaceData } from "@/lib/cfdNative";
import { displayConversion, surfaceValues } from "@/lib/cfdFields";
import { defaultScale, resolveScale } from "@/lib/cfdScale";
import { getFieldCatalog, type FieldCatalog } from "@/lib/cfdFields";
import { CfdResultsViewer, type CfdResultsViewerProps } from "./CfdResultsViewer";
import type { CfdResultsView, CameraCommand } from "./useCfdResultsView";
import { Note } from "./cfdUi";
import type { CameraState } from "@/lib/cfdView";

export function sameComparisonCamera(a: CameraState | null, b: CameraState): boolean {
  if (!a || a.projection !== b.projection) return false;
  const av = [...a.position, ...a.target, ...a.up, a.fov, a.zoom], bv = [...b.position, ...b.target, ...b.up, b.fov, b.zoom];
  return av.every((v, i) => Math.abs(v - bv[i]) <= 1e-10 * Math.max(1, Math.abs(v), Math.abs(bv[i])));
}

/** Zone indices are local to each dataset; only names can link their visibility. */
export function comparisonZones(a: SurfaceData, b: SurfaceData, shown: (zone: number) => boolean) {
  const visibleNames = new Set(a.index.zones.filter(z => shown(z.index)).map(z => z.name));
  const bNames = new Set(b.index.zones.map(z => z.name));
  return { bIndices: new Set(b.index.zones.filter(z => visibleNames.has(z.name)).map(z => z.index)),
    missing: [...visibleNames].filter(name => !bNames.has(name)) };
}

export function CfdCompareViewer({ a, b, props, view }: { a: string; b: string; props: CfdResultsViewerProps; view: CfdResultsView }) {
  const { surface: surfaceA, surfaceValues: valuesA, surfaceScale: scaleA, zoneShown: zoneShownA } = props;
  const [data, setData] = useState<{ surface: SurfaceData; catalog: FieldCatalog } | null>(null);
  const [error, setError] = useState("");
  const [linked, setLinked] = useState<{ base: CameraCommand | null | undefined; a: CameraCommand | null; b: CameraCommand | null }>({ base: props.cameraCommand, a: null, b: null });
  const lastCamera = useRef<{ base: CameraCommand | null | undefined; value: CameraState } | null>(null);
  const sequence = useRef(1_000_000);
  const cameraA = linked.base === props.cameraCommand ? linked.a : null;
  const cameraB = linked.base === props.cameraCommand ? linked.b : null;
  const broadcast = (from: "a" | "b", c: CameraState) => {
    const previous = lastCamera.current;
    if (previous && previous.base === props.cameraCommand && sameComparisonCamera(previous.value, c)) return;
    lastCamera.current = { base: props.cameraCommand, value: c };
    view.onCamera(c);
    const command: CameraCommand = { kind: "set", state: c, nonce: ++sequence.current };
    setLinked(prev => ({ base: props.cameraCommand,
      a: from === "b" ? command : prev.base === props.cameraCommand ? prev.a : null,
      b: from === "a" ? command : prev.base === props.cameraCommand ? prev.b : null }));
  };
  useEffect(() => {
    const c = new AbortController();
    void Promise.all([loadNativeSurface(b, false, c.signal), getFieldCatalog(b, c.signal)]).then(([surface, catalog]) => {
      if (!c.signal.aborted) {
        if (!surface || !catalog) throw new Error("B: campos no disponibles / fields unavailable");
        setData({ surface, catalog });
      }
    }).catch(e => { if (!c.signal.aborted) setError(String(e)); });
    return () => c.abort();
  }, [b]);
  const zones = useMemo(() => data && surfaceA ? comparisonZones(surfaceA, data.surface, zoneShownA) : null,
    [data, surfaceA, zoneShownA]);
  const comparison = useMemo(() => {
    if (!data || !view.surfaceField || !surfaceA || !zones) return null;
    const field = data.catalog.fields.find(f => f.id === view.surfaceField?.id && f.definition === view.surfaceField.definition && f.unit === view.surfaceField.unit);
    if (!field?.available) return null;
    const values = surfaceValues(data.surface, field, view.surfaceChoice.component, data.catalog.references, displayConversion(field, view.surfaceChoice.display_unit));
    if (!values) return null;
    // Auto uses the union. Manual ranges preserve the exact range chosen for A.
    const base = scaleA?.spec ?? defaultScale(field.definition);
    const spec = base.mode === "manual" || base.mode === "locked" ? base : { ...base, mode: "auto_visible" as const };
    const resolved = resolveScale(spec, [
      { values: valuesA ?? [], visible: i => zoneShownA(surfaceA.faceZone[i]) },
      { values, visible: i => zones.bIndices.has(data.surface.faceZone[i]) },
    ]);
    return { values, resolved, zones };
  }, [data, zones, view.surfaceField, view.surfaceChoice, surfaceA, valuesA, scaleA, zoneShownA]);
  const common = { ...props, slices: [], lines: null, planePreview: null, seedPoints: null, glyphs: null, probePoint: null,
    diagnosticEntity: null, legendItems: props.legendItems.map(i => ({ ...i, resolved: comparison?.resolved ?? i.resolved })) };
  return <div className="flex min-h-0 flex-1 flex-col">
    {error && <Note tone="error">{error}</Note>}
    {!comparison && <Note tone="warn">A/B: el campo no está disponible con la misma definición y unidad / matching field pending or unavailable.</Note>}
    {!!zones?.missing.length && <Note tone="warn">B: zonas visibles de A sin correspondencia por nombre / visible A zones missing in B: {zones.missing.join(", ")}</Note>}
    <div className="grid min-h-[360px] flex-1 grid-cols-1 md:grid-cols-2">
      <div className="flex min-h-[300px] flex-col"><span className="p-2 text-xs">A · {a}</span><CfdResultsViewer {...common} surfaceValues={comparison ? props.surfaceValues : null} surfaceScale={comparison?.resolved ?? null} cameraCommand={cameraA ?? props.cameraCommand} onCamera={c => broadcast("a", c)} /></div>
      <div className="flex min-h-[300px] flex-col"><span className="p-2 text-xs">B · {b}</span><CfdResultsViewer {...common} surface={data?.surface ?? null} surfaceValues={comparison?.values ?? null} surfaceScale={comparison?.resolved ?? null} zoneShown={z => zones?.bIndices.has(z) ?? false} selectedZone={null} onSelectZone={undefined} onPickFace={undefined} cameraCommand={cameraB ?? props.cameraCommand} onCamera={c => broadcast("b", c)} apiRef={undefined} annotation={`${b} · ${data?.surface.index.sha256 ?? ""}`} /></div>
    </div>
  </div>;
}
