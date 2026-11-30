// cadNavigation (CV-1; propuesta CV-1 criterio 6, CV-0-CONTRATO-VISUAL §3.5/§3.10) — estado de
// vista del visor que no es del documento: preajuste de ratón (tipo SolidWorks / tipo Fusion 360),
// botón izquierdo orbitar/desplazar, proyección perspectiva/ortográfica, modo de visualización y
// filtro de selección. Puro: el visor (three.js) traduce estos valores a OrbitControls y cámaras.

export type NavPreset = "solidworks" | "fusion";
export type LeftDrag = "orbit" | "pan";
export type Projection = "perspective" | "orthographic";
export type DisplayMode = "shaded" | "shaded_edges" | "wireframe" | "hidden_edges";
export type SelectionFilter = "faces" | "edges" | "vertices" | "bodies";
export type MouseAction = "rotate" | "pan" | "dolly";

export const NAV_PRESETS: readonly NavPreset[] = ["solidworks", "fusion"];
export const PROJECTIONS: readonly Projection[] = ["perspective", "orthographic"];
export const DISPLAY_MODES: readonly DisplayMode[] = ["shaded", "shaded_edges", "wireframe", "hidden_edges"];
export const SELECTION_FILTERS: readonly SelectionFilter[] = ["faces", "edges", "vertices", "bodies"];

export interface ViewSettings {
  preset: NavPreset;
  leftDrag: LeftDrag;
  projection: Projection;
  display: DisplayMode;
  filter: SelectionFilter;
}

export const DEFAULT_VIEW: ViewSettings = {
  preset: "solidworks",
  leftDrag: "orbit",
  projection: "perspective",
  display: "shaded_edges",
  filter: "faces",
};

export interface MouseMapping {
  LEFT: MouseAction;
  MIDDLE: MouseAction;
  RIGHT: MouseAction;
  /** Zoom hacia el cursor (Fusion) o hacia el centro de la vista (SolidWorks). */
  zoomToCursor: boolean;
}

/**
 * Botones del ratón por preajuste. Los OrbitControls de three.js ya intercambian órbita y
 * desplazamiento con Ctrl/Mayús pulsado, así que:
 *   · SolidWorks: rueda pulsada = orbitar, Ctrl + rueda pulsada = desplazar, derecho = desplazar.
 *   · Fusion 360: rueda pulsada = desplazar, Mayús + rueda pulsada = orbitar, zoom al cursor.
 * El botón izquierdo arrastrado hace lo que diga la barra de navegación (Orbitar/Desplazar); un
 * clic sin arrastre sigue siendo seleccionar en los dos.
 */
export function mouseMapping(preset: NavPreset, left: LeftDrag): MouseMapping {
  const LEFT: MouseAction = left === "pan" ? "pan" : "rotate";
  return preset === "fusion"
    ? { LEFT, MIDDLE: "pan", RIGHT: "pan", zoomToCursor: true }
    : { LEFT, MIDDLE: "rotate", RIGHT: "pan", zoomToCursor: false };
}

/**
 * Semialtura del volumen ortográfico que encuadra lo mismo que la perspectiva a esa distancia:
 * `d·tan(fov/2)`. Así orbitar y hacer zoom (que mueven la cámara en perspectiva) siguen valiendo
 * en ortográfica sin otro camino de cámara.
 */
export function orthoHalfHeight(distance: number, fovDeg: number): number {
  const d = Number.isFinite(distance) && distance > 0 ? distance : 1;
  return d * Math.tan(((fovDeg > 0 && fovDeg < 179 ? fovDeg : 45) * Math.PI) / 360);
}

export function orthoFrustum(distance: number, fovDeg: number, aspect: number): { left: number; right: number; top: number; bottom: number } {
  const h = orthoHalfHeight(distance, fovDeg);
  const w = h * (Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
  return { left: -w, right: w, top: h, bottom: -h };
}

/** Acción de interfaz del catálogo ⇒ modo de visualización (`view.display.wireframe` ⇒ `wireframe`). */
export function displayFromAction(action: string): DisplayMode | null {
  const m = /^view\.display\.(.+)$/.exec(action);
  return m && (DISPLAY_MODES as readonly string[]).includes(m[1]) ? (m[1] as DisplayMode) : null;
}

export function filterFromAction(action: string): SelectionFilter | null {
  const m = /^select\.filter\.(.+)$/.exec(action);
  return m && (SELECTION_FILTERS as readonly string[]).includes(m[1]) ? (m[1] as SelectionFilter) : null;
}

/** Filtros que esta versión sabe aplicar (aristas y vértices llegan con CV-3). */
export function filterSupported(f: SelectionFilter): boolean {
  // CV-3: aristas y vértices se eligen con `viewer/useEntityPicking` (`mesh_edges.json`).
  return f === "faces" || f === "bodies" || f === "edges" || f === "vertices";
}

/** Lee la preferencia guardada (localStorage del visor) tolerando basura. */
export function parseViewSettings(raw: unknown): ViewSettings {
  const o = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
  return {
    preset: pick(o.preset, NAV_PRESETS, DEFAULT_VIEW.preset),
    leftDrag: pick(o.leftDrag, ["orbit", "pan"] as const, DEFAULT_VIEW.leftDrag),
    projection: pick(o.projection, PROJECTIONS, DEFAULT_VIEW.projection),
    display: pick(o.display, DISPLAY_MODES, DEFAULT_VIEW.display),
    filter: pick(o.filter, SELECTION_FILTERS.filter(filterSupported), DEFAULT_VIEW.filter),
  };
}
