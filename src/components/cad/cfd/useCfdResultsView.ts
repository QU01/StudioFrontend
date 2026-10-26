"use client";

// useCfdResultsView — estado de la pantalla 5 «Resultados» (plan CFD nativo, 6.3 → 11.9 → 12).
//
// Lo comparten el visor (`CfdResultsViewer`) y el inspector (`CfdResultsInspector`):
// - Campos: uno de superficie y otro de volumen (corte y líneas), elegidos del catálogo de la corrida
//   (`GET .../fields`), con componente para los vectoriales y unidad de presentación (K/°C).
// - Capas: superficie, contexto iluminado, aristas, alambre, corte y líneas, cada una con opacidad 0–1
//   explícita. Zonas visibles, zona aislada y zona seleccionada (selección sólo visual: no cambia las
//   zonas que integran fuerzas).
// - Escalas: una por definición y unidad (`scaleKey`); las capas que comparten clave comparten barra
//   salvo que se desvinculen. Se resuelven con los datos visibles (`resolveScale`).
// - Corte y líneas: pedidos al backend con el aislamiento de la fase 11 (`useCfdDataset`).
// - Cámara: órdenes al visor (vistas, encuadre, proyección) y el último estado que informa.
// - Vistas: `toViewBody` / `applyView` (`quasar-cfd-view/1`).

import { useCallback, useMemo, useState } from "react";
import { postSlice, postStreamlines, type SliceResult, type StreamlinesResult, type SurfaceData, type VolumeField } from "@/lib/cfdNative";
import {
  displayConversion,
  faceAreas,
  fallbackCatalog,
  fieldById,
  surfaceValues,
  vertexAreas,
  type FieldCatalog,
  type FieldComponent,
  type FieldDescriptor,
} from "@/lib/cfdFields";
import { defaultScale, resolveScale, scaleKey, type ResolvedScale, type Sample, type ScaleSpec } from "@/lib/cfdScale";
import { DEFAULT_LAYERS, VIEW_SCHEMA, type CameraState, type FieldChoice, type LayerId, type LayerState, type Layers, type LegendState, type ViewBody, type ViewDoc } from "@/lib/cfdView";
import { useCfdDataset } from "./useCfdDataset";

export type SliceAxis = "x" | "y" | "z";
export type ColorLayer = "surface" | "slice" | "streamlines";
export type CameraPreset = "+x" | "-x" | "+y" | "-y" | "+z" | "-z" | "iso";
export type CameraOrder =
  | { kind: "preset"; preset: CameraPreset }
  | { kind: "frame"; target: "body" | "selection" | "domain" }
  | { kind: "projection"; projection: CameraState["projection"] }
  | { kind: "set"; state: CameraState };
export type CameraCommand = CameraOrder & { nonce: number };

export interface ScaleBar {
  key: string;
  field: FieldDescriptor;
  component: FieldComponent | null;
  unit: string;
  resolved: ResolvedScale;
  layers: ColorLayer[];
}

export interface CfdResultsView {
  catalog: FieldCatalog | null;
  surfaceChoice: FieldChoice;
  setSurfaceChoice: (c: FieldChoice) => void;
  surfaceField: FieldDescriptor | null;
  volumeChoice: FieldChoice;
  setVolumeChoice: (c: FieldChoice) => void;
  volumeField: FieldDescriptor | null;
  /** El campo de volumen admite corte y líneas en esta corrida. */
  volumeReady: boolean;
  surfaceValues: Float32Array | null;
  /** Valores del corte y de las líneas en la unidad de presentación (null = no definido). */
  sliceValues: (number | null)[] | null;
  lineValues: (number | null)[][] | null;
  layers: Layers;
  setLayer: (k: LayerId, patch: Partial<LayerState>) => void;
  toggleLayer: (k: LayerId) => void;
  visibleZones: Set<number>;
  toggleZone: (i: number) => void;
  isolatedZone: number | null;
  isolateZone: (i: number | null) => void;
  selectedZone: number | null;
  selectZone: (i: number | null) => void;
  /** La cara de zona `z` se dibuja con el campo (visible y, si hay una aislada, es ésa). */
  zoneShown: (z: number) => boolean;
  axis: SliceAxis;
  setAxis: (a: SliceAxis) => void;
  position: number;
  setPosition: (p: number) => void;
  seeds: number;
  setSeeds: (n: number) => void;
  slice: SliceResult | null;
  lines: StreamlinesResult | null;
  busy: "slice" | "streamlines" | null;
  error: string | null;
  computeSlice: () => Promise<void>;
  computeLines: () => Promise<void>;
  scales: Record<string, ScaleSpec>;
  setScale: (key: string, patch: Partial<ScaleSpec>) => void;
  lockScale: (key: string) => void;
  unlinked: Record<ColorLayer, boolean>;
  setUnlinked: (layer: ColorLayer, on: boolean) => void;
  bars: ScaleBar[];
  layerScale: Partial<Record<ColorLayer, ScaleBar>>;
  legend: LegendState;
  setLegend: (patch: Partial<LegendState>) => void;
  camera: CameraState | null;
  onCamera: (c: CameraState) => void;
  cameraCommand: CameraCommand | null;
  commandCamera: (c: CameraOrder) => void;
  /** Un análisis de la vista abierta que hay que volver a calcular (el corte y las líneas no se guardan). */
  pendingAnalysis: ("slice" | "streamlines")[];
  toViewBody: (title: string) => ViewBody | null;
  applyView: (doc: ViewDoc) => string[];
}

const DEFAULT_SURFACE: FieldChoice = { id: "surface.cp", component: null, display_unit: null };
const DEFAULT_VOLUME: FieldChoice = { id: "cell.cp", component: null, display_unit: null };

function defaultZones(surface: SurfaceData): Set<number> {
  const walls = surface.index.zones.filter((z) => z.kind === "wall" || z.kind === "patch").map((z) => z.index);
  return new Set(walls.length ? walls : surface.index.zones.map((z) => z.index));
}

const componentOf = (d: FieldDescriptor | null, c: FieldChoice) => (d && d.components.length ? c.component ?? "magnitude" : null);

export function useCfdResultsView(runId: string | null, surface: SurfaceData | null, catalogIn?: FieldCatalog | null): CfdResultsView {
  const catalog = useMemo(() => catalogIn ?? (surface && runId ? fallbackCatalog(surface, runId) : null), [catalogIn, surface, runId]);
  const [choice, setChoice] = useState<{ surface: FieldChoice; volume: FieldChoice }>({ surface: DEFAULT_SURFACE, volume: DEFAULT_VOLUME });
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [zonesFor, setZonesFor] = useState<{ surface: SurfaceData | null; visible: Set<number>; isolated: number | null; selected: number | null; names: string[] | null }>({ surface: null, visible: new Set(), isolated: null, selected: null, names: null });
  const [axis, setAxis] = useState<SliceAxis>("z");
  const [position, setPosition] = useState(0.5);
  const [seeds, setSeeds] = useState(25);
  const [scales, setScales] = useState<Record<string, ScaleSpec>>({});
  const [unlinked, setUnlinkedState] = useState<Record<ColorLayer, boolean>>({ surface: false, slice: false, streamlines: false });
  const [legend, setLegendState] = useState<LegendState>({ show: true, title: null, ticks: 5 });
  const [camera, setCamera] = useState<CameraState | null>(null);
  const [cameraCommand, setCameraCommand] = useState<CameraCommand | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<("slice" | "streamlines")[]>([]);
  const [revision, setRevision] = useState({ surface, value: 0 });
  if (revision.surface !== surface) setRevision({ surface, value: revision.value + 1 });

  // Zonas por defecto (las paredes) cada vez que llega otra superficie; una vista abierta antes de que
  // llegara la superficie deja sus nombres para aplicarlos aquí. Ajuste en render, sin efectos.
  if (surface && zonesFor.surface !== surface) {
    const byName = zonesFor.names ? surface.index.zones.filter((z) => zonesFor.names!.includes(z.name)).map((z) => z.index) : null;
    setZonesFor({ surface, visible: byName && byName.length ? new Set(byName) : defaultZones(surface), isolated: null, selected: null, names: null });
  }
  const { visible: visibleZones, isolated: isolatedZone, selected: selectedZone } = zonesFor;
  const zoneShown = useCallback((z: number) => visibleZones.has(z) && (isolatedZone === null || z === isolatedZone), [visibleZones, isolatedZone]);

  const surfaceField = fieldById(catalog, choice.surface.id);
  const volumeField = fieldById(catalog, choice.volume.id);
  const sComp = componentOf(surfaceField, choice.surface);
  const vComp = componentOf(volumeField, choice.volume);
  const volumeName = volumeField?.source.kind === "cell" ? (volumeField.source.name as VolumeField) : null;
  const volumeReady = !!volumeField && volumeField.available && !!volumeName && volumeField.operations.includes("slice");

  const key = JSON.stringify([runId, "surface", revision.value, choice.volume.id, vComp, axis, position, seeds, [...visibleZones].sort(), isolatedZone]);
  const { state: dataset, request, invalidate } = useCfdDataset(key);
  const slice = dataset.slice.data as SliceResult | null;
  const lines = dataset.streamlines.data as StreamlinesResult | null;
  const busy = dataset.slice.busy ? "slice" : dataset.streamlines.busy ? "streamlines" : null;
  const error = dataset.slice.error ?? dataset.streamlines.error;

  const computeSlice = useCallback(async () => {
    if (!runId || !volumeReady || !volumeName) return;
    const ok = await request("slice", (signal) => postSlice(runId, { axis, position, field: volumeName, ...(vComp ? { component: vComp } : {}) }, signal));
    if (ok) {
      setLayers((l) => ({ ...l, slice: { ...l.slice, visible: true } }));
      setPendingAnalysis((p) => p.filter((x) => x !== "slice"));
    }
  }, [runId, volumeReady, volumeName, vComp, axis, position, request]);

  const computeLines = useCallback(async () => {
    if (!runId || !volumeReady || !volumeName) return;
    const ok = await request("streamlines", (signal) => postStreamlines(runId, { count: seeds, field: volumeName, ...(vComp ? { component: vComp } : {}) }, signal));
    if (ok) {
      setLayers((l) => ({ ...l, streamlines: { ...l.streamlines, visible: true } }));
      setPendingAnalysis((p) => p.filter((x) => x !== "streamlines"));
    }
  }, [runId, volumeReady, volumeName, vComp, seeds, request]);

  // ── valores y escalas ──
  const sDisplay = useMemo(() => (surfaceField ? displayConversion(surfaceField, choice.surface.display_unit) : null), [surfaceField, choice.surface.display_unit]);
  const vDisplay = useMemo(() => (volumeField ? displayConversion(volumeField, choice.volume.display_unit) : null), [volumeField, choice.volume.display_unit]);
  const sValues = useMemo(
    () => (surface && surfaceField && surfaceField.available && sDisplay ? surfaceValues(surface, surfaceField, sComp, catalog?.references ?? null, sDisplay) : null),
    [surface, surfaceField, sComp, catalog, sDisplay],
  );
  const areas = useMemo(() => (surface ? faceAreas(surface) : null), [surface]);
  const sliceAreas = useMemo(() => (slice ? vertexAreas(slice.points ?? [], slice.triangles ?? []) : null), [slice]);
  const sliceValues = useMemo(() => (slice && vDisplay ? (slice.values ?? []).map((v) => (v === null ? null : v * vDisplay.scale + vDisplay.offset)) : null), [slice, vDisplay]);
  const lineValues = useMemo(() => (lines && vDisplay ? (lines.lines ?? []).map((l) => (l.values ?? []).map((v) => (v === null ? null : v * vDisplay.scale + vDisplay.offset))) : null), [lines, vDisplay]);

  const { bars, layerScale } = useMemo(() => {
    const entries: { layer: ColorLayer; field: FieldDescriptor; comp: FieldComponent | null; unit: string; sample: Sample }[] = [];
    if (layers.surface.visible && surface && surfaceField && sValues && sDisplay) {
      const fz = surface.faceZone;
      entries.push({ layer: "surface", field: surfaceField, comp: sComp, unit: sDisplay.unit, sample: { values: sValues, visible: (f) => zoneShown(fz[f]), weights: areas ?? undefined } });
    }
    if (layers.slice.visible && sliceValues && volumeField && vDisplay) {
      entries.push({ layer: "slice", field: volumeField, comp: vComp, unit: vDisplay.unit, sample: { values: sliceValues, weights: sliceAreas ?? undefined } });
    }
    if (layers.streamlines.visible && lineValues && volumeField && vDisplay) {
      entries.push({ layer: "streamlines", field: volumeField, comp: vComp, unit: vDisplay.unit, sample: { values: lineValues.flat() } });
    }
    const groups = new Map<string, typeof entries>();
    for (const e of entries) {
      const k = scaleKey(e.field.definition, e.comp, e.unit, unlinked[e.layer] ? e.layer : undefined);
      groups.set(k, [...(groups.get(k) ?? []), e]);
    }
    const out: ScaleBar[] = [];
    const byLayer: Partial<Record<ColorLayer, ScaleBar>> = {};
    for (const [k, es] of groups) {
      const spec = scales[k] ?? defaultScale(es[0].field.definition, es[0].comp);
      const bar: ScaleBar = { key: k, field: es[0].field, component: es[0].comp, unit: es[0].unit, resolved: resolveScale(spec, es.map((e) => e.sample)), layers: es.map((e) => e.layer) };
      out.push(bar);
      for (const e of es) byLayer[e.layer] = bar;
    }
    return { bars: out, layerScale: byLayer };
  }, [layers.surface.visible, layers.slice.visible, layers.streamlines.visible, surface, surfaceField, sValues, sComp, sDisplay, zoneShown, areas, sliceValues, sliceAreas, lineValues, volumeField, vComp, vDisplay, unlinked, scales]);

  const setScale = useCallback((k: string, patch: Partial<ScaleSpec>) => {
    setScales((s) => {
      const bar = bars.find((b) => b.key === k);
      const base = s[k] ?? (bar ? bar.resolved.spec : defaultScale(k.split("|")[0]));
      return { ...s, [k]: { ...base, ...patch } };
    });
  }, [bars]);

  const lockScale = useCallback((k: string) => {
    const bar = bars.find((b) => b.key === k);
    if (!bar?.resolved.range) return;
    setScale(k, { mode: "locked", min: bar.resolved.range[0], max: bar.resolved.range[1] });
  }, [bars, setScale]);

  // ── vistas ──
  const toViewBody = useCallback((title: string): ViewBody | null => {
    if (!runId || !surface || !camera) return null;
    const name = (i: number | null) => (i === null ? null : surface.index.zones.find((z) => z.index === i)?.name ?? null);
    return {
      schema: VIEW_SCHEMA,
      title,
      dataset: { run_id: runId, kind: surface.index.partial ? "partial" : "final", surface_sha256: surface.index.sha256 ?? null, generation: surface.index.generation ?? null },
      camera,
      layers,
      zones: { visible: surface.index.zones.filter((z) => visibleZones.has(z.index)).map((z) => z.name), isolated: name(isolatedZone), selected: name(selectedZone) },
      surface_field: { id: choice.surface.id, component: sComp, display_unit: choice.surface.display_unit ?? null },
      volume_field: { id: choice.volume.id, component: vComp, display_unit: choice.volume.display_unit ?? null },
      scales: Object.fromEntries(bars.map((b) => [b.key, b.resolved.spec])),
      slice: { axis, position },
      streamlines: { count: seeds },
      legend,
    };
  }, [runId, surface, camera, layers, visibleZones, isolatedZone, selectedZone, choice, sComp, vComp, bars, axis, position, seeds, legend]);

  const applyView = useCallback((doc: ViewDoc): string[] => {
    const notes: string[] = [];
    invalidate("slice");
    invalidate("streamlines");
    setChoice({ surface: doc.surface_field ?? DEFAULT_SURFACE, volume: doc.volume_field ?? DEFAULT_VOLUME });
    setLayers({ ...DEFAULT_LAYERS, ...doc.layers });
    setScales((s) => ({ ...s, ...doc.scales }));
    setLegendState(doc.legend);
    setAxis(doc.slice.axis);
    setPosition(doc.slice.position);
    setSeeds(doc.streamlines.count);
    if (surface) {
      const idx = (n: string | null) => (n === null ? null : surface.index.zones.find((z) => z.name === n)?.index ?? null);
      const visible = surface.index.zones.filter((z) => doc.zones.visible.includes(z.name)).map((z) => z.index);
      for (const n of doc.zones.visible) if (!surface.index.zones.some((z) => z.name === n)) notes.push(`zone:${n}`);
      setZonesFor({ surface, visible: new Set(visible), isolated: idx(doc.zones.isolated), selected: idx(doc.zones.selected), names: null });
    } else {
      setZonesFor((z) => ({ ...z, names: doc.zones.visible }));
    }
    for (const c of [doc.surface_field, doc.volume_field]) {
      const f = c ? fieldById(catalog, c.id) : null;
      if (c && (!f || !f.available)) notes.push(`field:${c.id}`);
    }
    setPendingAnalysis((["slice", "streamlines"] as const).filter((k) => doc.layers[k]?.visible));
    setCameraCommand((c) => ({ nonce: (c?.nonce ?? 0) + 1, kind: "set", state: doc.camera }));
    return notes;
  }, [catalog, invalidate, surface]);

  return {
    catalog,
    surfaceChoice: choice.surface,
    setSurfaceChoice: (c) => setChoice((x) => ({ ...x, surface: c })),
    surfaceField,
    volumeChoice: choice.volume,
    setVolumeChoice: (c) => {
      setChoice((x) => ({ ...x, volume: c }));
      // El corte y las líneas eran de otro campo: se apagan hasta volver a calcularlos.
      setLayers((l) => ({ ...l, slice: { ...l.slice, visible: false }, streamlines: { ...l.streamlines, visible: false } }));
    },
    volumeField,
    volumeReady,
    surfaceValues: sValues,
    sliceValues,
    lineValues,
    layers,
    setLayer: (k, patch) => setLayers((l) => ({ ...l, [k]: { ...l[k], ...patch } })),
    toggleLayer: (k) => {
      if (k === "slice" || k === "streamlines") invalidate(k);
      setLayers((l) => ({ ...l, [k]: { ...l[k], visible: !l[k].visible } }));
    },
    visibleZones,
    toggleZone: (i) =>
      setZonesFor((z) => {
        const next = new Set(z.visible);
        if (next.has(i)) next.delete(i);
        else next.add(i);
        return { ...z, visible: next };
      }),
    isolatedZone,
    isolateZone: (i) => setZonesFor((z) => ({ ...z, isolated: i })),
    selectedZone,
    selectZone: (i) => setZonesFor((z) => ({ ...z, selected: i })),
    zoneShown,
    axis,
    setAxis,
    position,
    setPosition,
    seeds,
    setSeeds,
    slice,
    lines,
    busy,
    error,
    computeSlice,
    computeLines,
    scales,
    setScale,
    lockScale,
    unlinked,
    setUnlinked: (layer, on) => setUnlinkedState((u) => ({ ...u, [layer]: on })),
    bars,
    layerScale,
    legend,
    setLegend: (patch) => setLegendState((l) => ({ ...l, ...patch })),
    camera,
    onCamera: setCamera,
    cameraCommand,
    commandCamera: (c) => setCameraCommand((prev) => ({ ...c, nonce: (prev?.nonce ?? 0) + 1 })),
    pendingAnalysis,
    toViewBody,
    applyView,
  };
}
