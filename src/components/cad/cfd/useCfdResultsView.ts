"use client";

// useCfdResultsView — estado de la pantalla 5 «Resultados» (plan CFD nativo, 6.3 → 11.9 → 12 → 13).
//
// Lo comparten el visor (`CfdResultsViewer`) y el inspector (`CfdResultsInspector`):
// - Campos: uno de superficie y otro de volumen (cortes y líneas), elegidos del catálogo de la corrida
//   (`GET .../fields`), con componente para los vectoriales y unidad de presentación (K/°C).
// - Capas: superficie, contexto iluminado, aristas, alambre, cortes y líneas, cada una con opacidad 0–1
//   explícita. Zonas visibles, zona aislada y zona seleccionada (selección sólo visual: no cambia las
//   zonas que integran fuerzas).
// - Escalas: una por definición y unidad (`scaleKey`); las capas que comparten clave comparten barra
//   salvo que se desvinculen. Se resuelven con los datos visibles (`resolveScale`).
// - Cortes con nombre (13.2): plano tipado (eje, normal o tres puntos; posición en fracción del ámbito,
//   en metros o en x/L; ámbito cuerpo o dominio), muestreo por celda o interpolado, duplicar, familia
//   con espaciado y barrido. Líneas (13.5): semillas automáticas, en un segmento o puntos, dirección,
//   límites de pasos y longitud, paso relativo e integrador; previsualización de semillas.
// - Pendiente frente a calculado (13.3): cada resultado guarda la clave con que se pidió; si los
//   parámetros cambian, sigue a la vista marcado «pendiente de actualizar» con su procedencia. Cambiar
//   sólo el campo vuelve a muestrear solo (el backend reutiliza la geometría); los cambios de plano o
//   de parámetros se aplican con «Aplicar» o, si se activa, solos tras una pausa (debounce).
// - Trabajos (13.7): `runPostJob`, cancelables; los resultados se aíslan por dataset
//   (`useCfdPostItems`).
// - Cámara: órdenes al visor (vistas, encuadre, proyección) y el último estado que informa.
// - Vistas: `toViewBody` / `applyView` (`quasar-cfd-view/1`, con los cortes y las líneas de la 13).
// - Extracciones (17.1): isosuperficies y umbrales con nombre, definidos por cualquier campo de volumen
//   que los admita y coloreados con el campo de volumen vigente (comparten capa y escala con los
//   cortes). Un barrido de valores (17.3) recorre valores del campo, no tiempo. Con `volumeEnabled`
//   falso (una instantánea parcial a la vista) no se piden: la solución por celda es la final.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  runPostJob,
  type ExtractResult,
  type PlaneInfo,
  type SliceResult,
  type SliceSpec,
  type StreamlineSpec,
  type StreamlinesResult,
  type SurfaceData,
  type VolumeField,
} from "@/lib/cfdNative";
import {
  displayConversion,
  faceAreas,
  fallbackCatalog,
  fieldById,
  surfaceValues,
  type FieldCatalog,
  type FieldComponent,
  type FieldDescriptor,
} from "@/lib/cfdFields";
import { defaultScale, resolveScale, scaleKey, type ResolvedScale, type Sample, type ScaleSpec } from "@/lib/cfdScale";
import {
  DEFAULT_LINES,
  MAX_SLICES,
  defaultSlice,
  draggedPlane,
  nextSliceId,
  requestKey,
  resolvePlane,
  scopeSize,
  sliceFamily,
  sliceGeometry,
  sliceWeights,
  sweepPositions,
  type LineSettings,
  type SliceDef,
} from "@/lib/cfdSlices";
import { DEFAULT_LAYERS, VIEW_SCHEMA, type CameraState, type FieldChoice, type LayerId, type LayerState, type Layers, type LegendState, type ViewBody } from "@/lib/cfdView";
import { MAX_EXTRACTS, defaultExtract, extractSpec, extractSummary, isoSweepValues, type ExtractDef, type ExtractKind, type ExtractSummary } from "@/lib/cfdExtracts";
import { useCfdPostItems, type PostEntry } from "./useCfdPostItems";
import { useCfdDiagnostics, type CfdDiagnosticsState } from "./useCfdDiagnostics";
import { defaultVofView } from "@/lib/cfdVofView";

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

/** Estado de un corte con nombre: lo calculado, su procedencia y si está pendiente. */
export interface SliceState {
  result: SliceResult | null;
  busy: boolean;
  error: string | null;
  /** Hora (ms) a la que llegó lo que se ve. */
  at: number | null;
  /** Lo que se ve se calculó con otros parámetros o con otro campo. */
  pending: boolean;
  /** …en concreto, con otro plano o muestreo (cambiar sólo el campo se recalcula solo). */
  pendingGeometry: boolean;
  /** Lo que se ve es del campo de volumen elegido (si no, se dibuja en gris hasta recalcular). */
  fieldMatches: boolean;
  /** Plano resuelto en el cliente con los parámetros vigentes (ecuación y previsualización). */
  plane: PlaneInfo | null;
}

/** Un corte tal como lo dibuja el visor. */
export interface SliceLayerView {
  id: string;
  points: Float32Array;
  triangles: Uint32Array | null;
  /** Valores por vértice en la unidad de presentación; null: gris (otro campo o pendiente de recolorear). */
  values: (number | null)[] | null;
  active: boolean;
  pending: boolean;
}

/** Estado de una isosuperficie o un umbral: lo calculado, si está pendiente y lo que declara. */
export interface ExtractState {
  result: ExtractResult | null;
  busy: boolean;
  error: string | null;
  at: number | null;
  pending: boolean;
  fieldMatches: boolean;
  summary: ExtractSummary | null;
  /** El campo que la define admite esta operación en la corrida. */
  supported: boolean;
}

export interface CfdResultsView {
  diagnostics: CfdDiagnosticsState;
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
  /** Valores de los cortes y de las líneas en la unidad de presentación (null = no definido). */
  sliceLayers: SliceLayerView[];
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
  // cortes
  slices: SliceDef[];
  activeSlice: string;
  setActiveSlice: (id: string) => void;
  sliceStates: Record<string, SliceState>;
  addSlice: () => void;
  duplicateSlice: (id: string) => void;
  removeSlice: (id: string) => void;
  updateSlice: (id: string, patch: Partial<SliceDef>) => void;
  addFamily: (id: string, count: number, spacing: number) => boolean;
  startSweep: (steps: number) => Promise<void>;
  stopSweep: () => void;
  sweep: { total: number; step: number } | null;
  /** Plano del corte activo para el visor (previsualización y manipulador). */
  planePreview: { origin: number[]; normal: number[]; size: number; pending: boolean } | null;
  dragPlane: (d: number) => void;
  /** Resultado del corte activo (compatibilidad con la fase 12). */
  slice: SliceResult | null;
  computeSlice: () => Promise<void>;
  computeAllSlices: () => Promise<void>;
  // líneas
  lineSettings: LineSettings;
  setLineSettings: (patch: Partial<LineSettings>) => void;
  lines: StreamlinesResult | null;
  linesPending: boolean;
  linesAt: number | null;
  computeLines: () => Promise<void>;
  seedPreview: StreamlinesResult | null;
  previewSeeds: () => Promise<void>;
  /** Semillas para el visor: las de la previsualización vigente o las de las líneas a la vista. */
  seedPoints: { points: number[]; ok: boolean[] } | null;
  autoApply: boolean;
  setAutoApply: (on: boolean) => void;
  busy: "slice" | "streamlines" | "seeds" | "extract" | null;
  error: string | null;
  cancelAll: () => void;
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
  // extracciones (17.1) y barrido de valores (17.3)
  extracts: ExtractDef[];
  extractStates: Record<string, ExtractState>;
  addExtract: (kind: ExtractKind) => void;
  updateExtract: (id: string, patch: Partial<ExtractDef>) => void;
  removeExtract: (id: string) => void;
  computeExtract: (id: string) => Promise<void>;
  startIsoSweep: (id: string, steps: number) => Promise<void>;
  isoSweep: { id: string; total: number; step: number; value: number } | null;
  /** Las operaciones de volumen están disponibles (no con una instantánea parcial a la vista). */
  volumeEnabled: boolean;
  /** Un análisis de la vista abierta que hay que volver a calcular (los cortes y las líneas no se guardan). */
  pendingAnalysis: ("slice" | "streamlines" | "extract")[];
  toViewBody: (title: string) => ViewBody | null;
  applyView: (doc: ViewBody) => string[];
}

const DEFAULT_SURFACE: FieldChoice = { id: "surface.cp", component: null, display_unit: null };
const DEFAULT_VOLUME: FieldChoice = { id: "cell.cp", component: null, display_unit: null };

function defaultZones(surface: SurfaceData): Set<number> {
  const walls = surface.index.zones.filter((z) => z.kind === "wall" || z.kind === "patch").map((z) => z.index);
  return new Set(walls.length ? walls : surface.index.zones.map((z) => z.index));
}

const componentOf = (d: FieldDescriptor | null, c: FieldChoice) => (d && d.components.length ? c.component ?? "magnitude" : null);
const display = (vals: (number | null)[], conv: { scale: number; offset: number }) => vals.map((v) => (v === null ? null : v * conv.scale + conv.offset));

export function useCfdResultsView(runId: string | null, surface: SurfaceData | null, catalogIn?: FieldCatalog | null, refLength?: number | null, volumeEnabled = true): CfdResultsView {
  const diagnostics = useCfdDiagnostics(runId, surface?.index.sha256, !!surface && !surface.index.partial);
  const catalog = useMemo(() => catalogIn ?? (surface && runId ? fallbackCatalog(surface, runId) : null), [catalogIn, surface, runId]);
  const [choice, setChoice] = useState<{ surface: FieldChoice; volume: FieldChoice }>({ surface: DEFAULT_SURFACE, volume: DEFAULT_VOLUME });
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [zonesFor, setZonesFor] = useState<{ surface: SurfaceData | null; visible: Set<number>; isolated: number | null; selected: number | null; names: string[] | null }>({ surface: null, visible: new Set(), isolated: null, selected: null, names: null });
  const [scales, setScales] = useState<Record<string, ScaleSpec>>({});
  const [unlinked, setUnlinkedState] = useState<Record<ColorLayer, boolean>>({ surface: false, slice: false, streamlines: false });
  const [legend, setLegendState] = useState<LegendState>({ show: true, title: null, ticks: 5 });
  const [camera, setCamera] = useState<CameraState | null>(null);
  const [cameraCommand, setCameraCommand] = useState<CameraCommand | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<("slice" | "streamlines" | "extract")[]>([]);
  const [restoredDataset, setRestoredDataset] = useState("");
  const initializedRun = useRef<string | null>(null);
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
  const volumeReady = volumeEnabled && !!volumeField && volumeField.available && !!volumeName && volumeField.operations.includes("slice");

  // ── cortes con nombre y líneas (fase 13) ──
  const [slices, setSlices] = useState<SliceDef[]>([defaultSlice()]);
  const [activeSlice, setActiveSlice] = useState("s1");
  const [lineSettings, setLineSettingsState] = useState<LineSettings>(DEFAULT_LINES);
  const [autoApply, setAutoApply] = useState(false);
  const [sweep, setSweep] = useState<{ total: number; step: number } | null>(null);
  const sweepStop = useRef(false);

  // Aislamiento (H05): otra corrida u otra revisión de la superficie descarta todo lo calculado.
  const datasetKey = JSON.stringify([runId, "surface", revision.value]);
  const { items, request, cancel, drop } = useCfdPostItems<SliceResult | StreamlinesResult | ExtractResult>(datasetKey);
  const fieldKey = requestKey([volumeName, vComp]);
  const geomOf = useCallback((d: SliceDef) => requestKey([d.plane, d.sampling]), []);
  const lineGeom = requestKey([lineSettings]);

  const sliceSpec = useCallback((d: SliceDef): SliceSpec | null => (volumeName ? { field: volumeName, ...(vComp ? { component: vComp } : {}), plane: d.plane, sampling: d.sampling } : null), [volumeName, vComp]);

  const computeSliceDef = useCallback(async (d: SliceDef) => {
    const spec = sliceSpec(d);
    if (!runId || !volumeReady || !spec) return false;
    const ok = await request(`slice:${d.id}`, `${geomOf(d)}§${fieldKey}`, (signal) => runPostJob<SliceResult>(runId, "slice", spec, signal));
    if (ok) {
      setLayers((l) => (l.slice.visible ? l : { ...l, slice: { ...l.slice, visible: true } }));
      setPendingAnalysis((p) => p.filter((x) => x !== "slice"));
    }
    return ok;
  }, [runId, volumeReady, sliceSpec, request, geomOf, fieldKey]);

  const lineSpec = useCallback((preview: boolean): StreamlineSpec | null => {
    if (!volumeName) return null;
    const { max_length, ...rest } = lineSettings;
    return { field: volumeName, ...(vComp ? { component: vComp } : {}), ...rest, ...(max_length ? { max_length } : {}), ...(preview ? { preview: true } : {}) };
  }, [volumeName, vComp, lineSettings]);

  const computeLines = useCallback(async () => {
    const spec = lineSpec(false);
    if (!runId || !volumeReady || !spec) return;
    const ok = await request("lines", `${lineGeom}§${fieldKey}`, (signal) => runPostJob<StreamlinesResult>(runId, "streamlines", spec, signal));
    if (ok) {
      setLayers((l) => (l.streamlines.visible ? l : { ...l, streamlines: { ...l.streamlines, visible: true } }));
      setPendingAnalysis((p) => p.filter((x) => x !== "streamlines"));
    }
  }, [runId, volumeReady, lineSpec, request, lineGeom, fieldKey]);

  const previewSeeds = useCallback(async () => {
    const spec = lineSpec(true);
    if (!runId || !volumeReady || !spec) return;
    await request("seeds", lineGeom, (signal) => runPostJob<StreamlinesResult>(runId, "streamlines", spec, signal));
  }, [runId, volumeReady, lineSpec, request, lineGeom]);

  // ── isosuperficies y umbrales (17.1) ──
  const [extracts, setExtracts] = useState<ExtractDef[]>([]);
  const [isoSweep, setIsoSweep] = useState<{ id: string; total: number; step: number; value: number } | null>(null);
  const extractGeom = useCallback((d: ExtractDef) => requestKey([d.kind, d.field.id, d.field.component, d.value, d.lower, d.upper]), []);
  const extractField = useCallback((d: ExtractDef) => {
    const f = fieldById(catalog, d.field.id);
    const name = f?.source.kind === "cell" ? (f.source.name as VolumeField) : null;
    const ok = volumeEnabled && !!f && f.available && !!name && f.operations.includes(d.kind);
    return { f, name, ok, comp: f && f.components.length ? d.field.component ?? "magnitude" : null };
  }, [catalog, volumeEnabled]);
  const computeExtractDef = useCallback(async (d: ExtractDef) => {
    const { name, ok, comp } = extractField(d);
    if (!runId || !ok || !name) return false;
    const spec = extractSpec(d, name, comp, volumeReady && volumeName ? { name: volumeName, component: vComp } : null);
    if (!spec) return false;
    const done = await request(`extract:${d.id}`, `${extractGeom(d)}§${fieldKey}`, (signal) => runPostJob<ExtractResult>(runId, d.kind, spec, signal));
    if (done) {
      setLayers((l) => (l.slice.visible ? l : { ...l, slice: { ...l.slice, visible: true } }));
      setPendingAnalysis((p) => p.filter((x) => x !== "extract"));
    }
    return done;
  }, [runId, extractField, volumeReady, volumeName, vComp, request, extractGeom, fieldKey]);

  const active = slices.find((s) => s.id === activeSlice) ?? slices[0];
  const computeSlice = useCallback(async () => { if (active) await computeSliceDef(active); }, [active, computeSliceDef]);
  const computeAllSlices = useCallback(async () => { await Promise.all(slices.filter((s) => s.visible).map((s) => computeSliceDef(s))); }, [slices, computeSliceDef]);

  // Recalcular solo: al cambiar el campo de volumen, lo ya calculado (el backend reutiliza la geometría
  // del corte y de las líneas y sólo vuelve a muestrear); con «aplicar al cambiar», también lo que
  // cambió de plano o de parámetros, tras una pausa (debounce): mover un control deprisa lanza un solo
  // trabajo, y cada petición nueva de un elemento cancela la anterior en el servidor.
  const latestCompute = useRef({ computeSliceDef, computeLines, computeExtractDef });
  useEffect(() => { latestCompute.current = { computeSliceDef, computeLines, computeExtractDef }; });
  const toRun: { id: string; debounce: boolean }[] = [];
  const restoring = restoredDataset === datasetKey;
  for (const d of slices) {
    const e = items[`slice:${d.id}`];
    const cur = `${geomOf(d)}§${fieldKey}`;
    if (!e || e.tried === cur) {
      if (!e && d.visible && !sweep && (autoApply || (restoring && layers.slice.visible && pendingAnalysis.includes("slice")))) {
        toRun.push({ id: d.id, debounce: autoApply && !restoring });
      }
      continue;
    }
    const sameGeom = (e.applied ?? "").split("§")[0] === geomOf(d);
    if (sameGeom && e.applied) toRun.push({ id: d.id, debounce: false });
    else if (autoApply && d.visible && !sweep) toRun.push({ id: d.id, debounce: true });
  }
  // una extracción ya calculada sólo se vuelve a pedir sola si cambia el campo de color
  for (const d of extracts) {
    const e = items[`extract:${d.id}`];
    if (!e && restoring && d.visible && layers.slice.visible && pendingAnalysis.includes("extract")) {
      toRun.push({ id: `x:${d.id}`, debounce: false });
    }
    if (!e || e.tried === `${extractGeom(d)}§${fieldKey}` || isoSweep) continue;
    if (e.applied && e.applied.split("§")[0] === extractGeom(d)) toRun.push({ id: `x:${d.id}`, debounce: false });
  }
  const le = items.lines;
  if (!le && restoring && layers.streamlines.visible && pendingAnalysis.includes("streamlines")) {
    toRun.push({ id: "lines", debounce: false });
  }
  if (le && le.tried !== `${lineGeom}§${fieldKey}`) {
    const sameGeom = (le.applied ?? "").split("§")[0] === lineGeom;
    if (sameGeom && le.applied) toRun.push({ id: "lines", debounce: false });
    else if (autoApply) toRun.push({ id: "lines", debounce: true });
  }
  const runKey = JSON.stringify([toRun, fieldKey, autoApply ? [slices.map(geomOf), lineGeom] : null]);
  useEffect(() => {
    if (!toRun.length || !volumeReady) return;
    const timer = setTimeout(() => {
      for (const { id } of toRun) {
        if (id === "lines") void latestCompute.current.computeLines();
        else if (id.startsWith("x:")) {
          const d = extracts.find((x) => x.id === id.slice(2));
          if (d) void latestCompute.current.computeExtractDef(d);
        } else {
          const d = slices.find((s) => s.id === id);
          if (d) void latestCompute.current.computeSliceDef(d);
        }
      }
    }, toRun.some((x) => x.debounce) ? 400 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `runKey` resume qué hay que recalcular y con qué parámetros
  }, [runKey, volumeReady]);

  const updateSlice = useCallback((id: string, patch: Partial<SliceDef>) => setSlices((all) => all.map((s) => (s.id === id ? { ...s, ...patch } : s))), []);
  const addSlice = useCallback(() => {
    if (slices.length >= MAX_SLICES) return;
    const id = nextSliceId(slices);
    setSlices([...slices, { ...defaultSlice(), id }]);
    setActiveSlice(id);
  }, [slices]);
  const duplicateSlice = useCallback((id: string) => {
    const src = slices.find((s) => s.id === id);
    if (!src || slices.length >= MAX_SLICES) return;
    const copy = { ...src, id: nextSliceId(slices), name: src.name ? `${src.name} (2)` : "" };
    setSlices([...slices, copy]);
    setActiveSlice(copy.id);
  }, [slices]);
  const removeSlice = useCallback((id: string) => {
    drop(`slice:${id}`);
    const rest = slices.filter((s) => s.id !== id);
    const next = rest.length ? rest : [{ ...defaultSlice(), id: nextSliceId(slices) }];
    setSlices(next);
    if (activeSlice === id || !rest.length) setActiveSlice(next[0].id);
  }, [slices, activeSlice, drop]);

  const planeOf = useCallback((d: SliceDef) => resolvePlane(d.plane, surface, refLength ?? null), [surface, refLength]);
  const addFamily = useCallback((id: string, count: number, spacing: number) => {
    const base = slices.find((s) => s.id === id);
    const info = base ? planeOf(base) : null;
    const room = MAX_SLICES - slices.length;
    if (!base || !info || !(count >= 1) || !Number.isFinite(spacing) || spacing === 0 || room <= 0) return false;
    setSlices([...slices, ...sliceFamily(base, info, Math.min(Math.round(count), room), spacing, slices)]);
    return true;
  }, [slices, planeOf]);

  const startSweep = useCallback(async (steps: number) => {
    if (!active || sweep) return;
    const positions = sweepPositions(steps);
    sweepStop.current = false;
    const { axis, normal, scope } = active.plane;
    const base = normal ? { normal, scope } : { axis: axis ?? "z", scope };
    for (let k = 0; k < positions.length && !sweepStop.current; k++) {
      setSweep({ total: positions.length, step: k + 1 });
      const def: SliceDef = { ...active, plane: { ...base, position: positions[k] } };
      updateSlice(active.id, { plane: def.plane });
      if (!(await computeSliceDef(def))) break;
    }
    setSweep(null);
  }, [active, sweep, updateSlice, computeSliceDef]);
  const stopSweep = useCallback(() => { sweepStop.current = true; }, []);

  const addExtract = useCallback((kind: ExtractKind) => {
    if (extracts.length >= MAX_EXTRACTS) return;
    const usable = (catalog?.fields ?? []).find((f) => f.available && f.association === "cell" && f.operations.includes(kind));
    const field = fieldById(catalog, choice.volume.id)?.operations.includes(kind) ? choice.volume : usable ? { id: usable.id, component: null, display_unit: null } : choice.volume;
    setExtracts([...extracts, defaultExtract(kind, extracts, field)]);
  }, [extracts, catalog, choice.volume]);
  const updateExtract = useCallback((id: string, patch: Partial<ExtractDef>) => setExtracts((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x))), []);
  const removeExtract = useCallback((id: string) => {
    drop(`extract:${id}`);
    setExtracts((all) => all.filter((x) => x.id !== id));
  }, [drop]);
  const computeExtract = useCallback(async (id: string) => {
    const d = extracts.find((x) => x.id === id);
    if (d) await computeExtractDef(d);
  }, [extracts, computeExtractDef]);
  const startIsoSweep = useCallback(async (id: string, steps: number) => {
    const d = extracts.find((x) => x.id === id);
    if (!d || d.kind !== "isosurface" || isoSweep || sweep) return;
    const last = items[`extract:${id}`]?.data as ExtractResult | null | undefined;
    const stats = extractField(d).f?.stats;
    const lo = last?.iso_range?.[0] ?? stats?.min ?? null;
    const hi = last?.iso_range?.[1] ?? stats?.max ?? null;
    const values = isoSweepValues(lo, hi, steps);
    sweepStop.current = false;
    for (let k = 0; k < values.length && !sweepStop.current; k++) {
      setIsoSweep({ id, total: values.length, step: k + 1, value: values[k] });
      updateExtract(id, { value: values[k] });
      if (!(await computeExtractDef({ ...d, value: values[k] }))) break;
    }
    setIsoSweep(null);
  }, [extracts, isoSweep, sweep, items, extractField, updateExtract, computeExtractDef]);

  const setLineSettings = useCallback((patch: Partial<LineSettings>) => setLineSettingsState((s) => ({ ...s, ...patch })), []);

  // ── estado de cada corte: resultado, procedencia y si está pendiente ──
  const sliceStates = useMemo(() => {
    const out: Record<string, SliceState> = {};
    for (const d of slices) {
      const e = items[`slice:${d.id}`] as PostEntry<SliceResult> | undefined;
      const result = (e?.data as SliceResult | null) ?? null;
      const applied = e?.applied ?? "";
      out[d.id] = {
        result,
        busy: !!e?.busy,
        error: e?.error ?? null,
        at: e?.at ?? null,
        pending: !!result && applied !== `${geomOf(d)}§${fieldKey}`,
        pendingGeometry: !!result && applied.split("§")[0] !== geomOf(d),
        fieldMatches: !!result && result.field === volumeName && (result.component ?? null) === (vComp ?? null),
        plane: planeOf(d),
      };
    }
    return out;
  }, [slices, items, geomOf, fieldKey, volumeName, vComp, planeOf]);
  const extractStates = useMemo(() => {
    const out: Record<string, ExtractState> = {};
    for (const d of extracts) {
      const e = items[`extract:${d.id}`] as PostEntry<ExtractResult> | undefined;
      const result = (e?.data as ExtractResult | null) ?? null;
      out[d.id] = {
        result,
        busy: !!e?.busy,
        error: e?.error ?? null,
        at: e?.at ?? null,
        pending: !!result && (e?.applied ?? "") !== `${extractGeom(d)}§${fieldKey}`,
        fieldMatches: !!result && result.field === volumeName && (result.component ?? null) === (vComp ?? null),
        summary: result ? extractSummary(result) : null,
        supported: extractField(d).ok,
      };
    }
    return out;
  }, [extracts, items, extractGeom, fieldKey, volumeName, vComp, extractField]);
  const linesEntry = items.lines as PostEntry<StreamlinesResult> | undefined;
  const linesData = (linesEntry?.data as StreamlinesResult | null) ?? null;
  const linesPending = !!linesData && linesEntry?.applied !== `${lineGeom}§${fieldKey}`;
  const linesFieldMatches = !!linesData && linesData.field === volumeName && (linesData.component ?? null) === (vComp ?? null);
  const seedEntry = items.seeds as PostEntry<StreamlinesResult> | undefined;
  const seedPreview = seedEntry?.data && seedEntry.applied === lineGeom ? (seedEntry.data as StreamlinesResult) : null;
  const slice = sliceStates[active?.id ?? ""]?.result ?? null;
  const busy = Object.entries(items).some(([k, e]) => e.busy && k.startsWith("slice:")) ? "slice" : items.lines?.busy ? "streamlines" : items.seeds?.busy ? "seeds" : Object.entries(items).some(([k, e]) => e.busy && k.startsWith("extract:")) ? "extract" : null;
  const error = items[`slice:${active?.id}`]?.error ?? items.lines?.error ?? items.seeds?.error ?? null;
  const cancelAll = useCallback(() => {
    sweepStop.current = true;
    for (const [k, e] of Object.entries(items)) if (e.busy) cancel(k);
  }, [items, cancel]);

  const seedPoints = useMemo(() => {
    const src = seedPreview ?? (linesData && !linesPending ? linesData : null);
    if (!src?.seed_points || !src.seed_status) return null;
    return { points: src.seed_points, ok: src.seed_status.map((s) => s.status !== "rejected") };
  }, [seedPreview, linesData, linesPending]);

  const activeState = active ? sliceStates[active.id] : null;
  const planePreview = useMemo(() => {
    const info = activeState?.plane;
    if (!info || !active) return null;
    return { origin: info.origin, normal: info.normal, size: scopeSize(surface, info.scope ?? active.plane.scope ?? "domain"), pending: !activeState?.result || activeState.pendingGeometry };
  }, [activeState, active, surface]);
  const dragPlane = useCallback((d: number) => {
    const info = activeState?.plane;
    if (!active || !info) return;
    updateSlice(active.id, { plane: draggedPlane(active.plane, info, d) });
  }, [active, activeState, updateSlice]);

  // ── valores y escalas ──
  const sDisplay = useMemo(() => (surfaceField ? displayConversion(surfaceField, choice.surface.display_unit) : null), [surfaceField, choice.surface.display_unit]);
  const vDisplay = useMemo(() => (volumeField ? displayConversion(volumeField, choice.volume.display_unit) : null), [volumeField, choice.volume.display_unit]);
  const sValues = useMemo(
    () => (surface && surfaceField && surfaceField.available && sDisplay ? surfaceValues(surface, surfaceField, sComp, catalog?.references ?? null, sDisplay) : null),
    [surface, surfaceField, sComp, catalog, sDisplay],
  );
  const areas = useMemo(() => (surface ? faceAreas(surface) : null), [surface]);

  const sliceLayers = useMemo(() => {
    const out: (SliceLayerView & { raw: (number | null)[] | null; weights: Float64Array })[] = [];
    for (const d of slices) {
      const st = sliceStates[d.id];
      if (!d.visible || !st?.result?.triangles?.length) continue;
      const raw = st.fieldMatches && vDisplay ? display(st.result.values ?? [], vDisplay) : null;
      const geo = sliceGeometry(st.result, raw ?? []);
      out.push({ id: d.id, points: geo.points, triangles: geo.triangles, values: raw ? geo.values : null, active: d.id === active?.id, pending: st.pending, raw, weights: sliceWeights(st.result) });
    }
    for (const d of extracts) {
      const st = extractStates[d.id];
      if (!d.visible || !st?.result?.triangles?.length) continue;
      const raw = st.fieldMatches && vDisplay ? display(st.result.values ?? [], vDisplay) : null;
      const geo = sliceGeometry(st.result, raw ?? []);
      out.push({ id: `x:${d.id}`, points: geo.points, triangles: geo.triangles, values: raw ? geo.values : null, active: false, pending: st.pending, raw, weights: sliceWeights(st.result) });
    }
    return out;
  }, [slices, sliceStates, extracts, extractStates, vDisplay, active]);
  const lineValues = useMemo(() => (linesData && linesFieldMatches && vDisplay ? (linesData.lines ?? []).map((l) => display(l.values ?? [], vDisplay)) : null), [linesData, linesFieldMatches, vDisplay]);

  const { bars, layerScale } = useMemo(() => {
    const entries: { layer: ColorLayer; field: FieldDescriptor; comp: FieldComponent | null; unit: string; sample: Sample }[] = [];
    if (layers.surface.visible && surface && surfaceField && sValues && sDisplay) {
      const fz = surface.faceZone;
      entries.push({ layer: "surface", field: surfaceField, comp: sComp, unit: sDisplay.unit, sample: { values: sValues, visible: (f) => zoneShown(fz[f]), weights: areas ?? undefined } });
    }
    const colored = sliceLayers.filter((s) => s.raw);
    if (layers.slice.visible && colored.length && volumeField && vDisplay) {
      const values = colored.flatMap((s) => s.raw!);
      const weights = new Float64Array(values.length);
      let o = 0;
      for (const s of colored) { weights.set(s.weights, o); o += s.weights.length; }
      entries.push({ layer: "slice", field: volumeField, comp: vComp, unit: vDisplay.unit, sample: { values, weights } });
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
  }, [layers.surface.visible, layers.slice.visible, layers.streamlines.visible, surface, surfaceField, sValues, sComp, sDisplay, zoneShown, areas, sliceLayers, lineValues, volumeField, vComp, vDisplay, unlinked, scales]);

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
    const legacy = active?.plane.axis && active.plane.position !== undefined ? { axis: active.plane.axis, position: active.plane.position } : { axis: "z" as const, position: 0.5 };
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
      slice: legacy,
      streamlines: { count: lineSettings.seeding.kind === "auto" ? lineSettings.seeding.count : 25 },
      slices,
      active_slice: active?.id ?? null,
      line_params: lineSettings,
      extracts,
      legend,
    };
  }, [runId, surface, camera, layers, visibleZones, isolatedZone, selectedZone, choice, sComp, vComp, bars, active, slices, lineSettings, extracts, legend]);

  const applyView = useCallback((doc: ViewBody): string[] => {
    initializedRun.current = runId;
    setRestoredDataset(datasetKey);
    const notes: string[] = [];
    for (const k of Object.keys(items)) drop(k);
    setChoice({ surface: doc.surface_field ?? DEFAULT_SURFACE, volume: doc.volume_field ?? DEFAULT_VOLUME });
    setLayers({ ...DEFAULT_LAYERS, ...doc.layers });
    setScales((s) => ({ ...s, ...doc.scales }));
    setLegendState(doc.legend);
    // Vistas de la fase 12: un solo corte por eje y posición, y sólo la cantidad de semillas.
    const restored = doc.slices?.length ? doc.slices : [{ ...defaultSlice(), plane: { axis: doc.slice.axis, position: doc.slice.position, scope: "domain" as const } }];
    setSlices(restored);
    setActiveSlice(doc.active_slice && restored.some((s) => s.id === doc.active_slice) ? doc.active_slice : restored[0].id);
    setLineSettingsState(doc.line_params ?? { ...DEFAULT_LINES, seeding: { kind: "auto", count: doc.streamlines.count } });
    setExtracts(doc.extracts ?? []);
    for (const x of doc.extracts ?? []) {
      const f = fieldById(catalog, x.field.id);
      if (!f || !f.available) notes.push(`field:${x.field.id}`);
    }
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
    setPendingAnalysis([...(["slice", "streamlines"] as const).filter((k) => doc.layers[k]?.visible), ...(doc.extracts?.some(x => x.visible) ? (["extract"] as const) : [])]);
    setCameraCommand((c) => ({ nonce: (c?.nonce ?? 0) + 1, kind: "set", state: doc.camera }));
    return notes;
  }, [catalog, items, drop, surface, runId, datasetKey]);

  // The catalog arrives asynchronously. Initialize once, then preserve edits and explicit saved views.
  useEffect(() => {
    if (!runId || !surface || !catalog || initializedRun.current === runId) return;
    const initial = defaultVofView(runId, surface, catalog);
    if (initial) applyView(initial);
  }, [runId, surface, catalog, applyView]);

  return {
    diagnostics,
    catalog,
    surfaceChoice: choice.surface,
    setSurfaceChoice: (c) => setChoice((x) => ({ ...x, surface: c })),
    surfaceField,
    volumeChoice: choice.volume,
    // Lo calculado con otro campo se dibuja en gris y, si el campo nuevo se puede cortar, se vuelve
    // a muestrear solo (misma geometría en el backend).
    setVolumeChoice: (c) => setChoice((x) => ({ ...x, volume: c })),
    volumeField,
    volumeReady,
    surfaceValues: sValues,
    sliceLayers,
    lineValues,
    layers,
    setLayer: (k, patch) => setLayers((l) => ({ ...l, [k]: { ...l[k], ...patch } })),
    toggleLayer: (k) => setLayers((l) => ({ ...l, [k]: { ...l[k], visible: !l[k].visible } })),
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
    slices,
    activeSlice: active?.id ?? activeSlice,
    setActiveSlice,
    sliceStates,
    addSlice,
    duplicateSlice,
    removeSlice,
    updateSlice,
    addFamily,
    startSweep,
    stopSweep,
    sweep,
    planePreview,
    dragPlane,
    slice,
    computeSlice,
    computeAllSlices,
    lineSettings,
    setLineSettings,
    lines: linesData,
    linesPending,
    linesAt: linesEntry?.at ?? null,
    computeLines,
    seedPreview,
    previewSeeds,
    seedPoints,
    autoApply,
    setAutoApply,
    busy,
    error,
    cancelAll,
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
    extracts,
    extractStates,
    addExtract,
    updateExtract,
    removeExtract,
    computeExtract,
    startIsoSweep,
    isoSweep,
    volumeEnabled,
    pendingAnalysis,
    toViewBody,
    applyView,
  };
}
