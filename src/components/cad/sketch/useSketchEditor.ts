"use client";

// useSketchEditor (CV-4) — el boceto en el visor, fuera de `CadEditor.tsx`.
//
// Ciclo: «Nuevo boceto» crea el `workplane` con la herramienta de la carcasa (`createStep`) y abre
// el boceto sobre él; «Editar» abre un `sketch` existente (o un `polyline`/`profile` de «Dibujar»)
// con `beginEdit`. Mientras el boceto está abierto, el modelo vive AQUÍ (estado local): arrastrar
// o dibujar resuelve en el cliente (`cadSketchSolver`) y no toca el documento, así que no hay
// regeneración ni llamada al backend en cada movimiento. Finalizar escribe el paso y acepta la
// herramienta en un solo gesto (`finishWith`: una entrada de deshacer para plano + boceto);
// Cancelar es el Cancelar de la herramienta (el documento queda como estaba).
//
// La lógica geométrica es pura (`lib/cadSketchModel`, `cadSketchSolver`, `cadSketchEdit`); este
// hook sólo guarda el estado de la sesión, las herramientas y la caja de valor.

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { CadCommand, CadCommandCatalog } from "@/lib/cadCommands";
import { addStep, findStep, type CadDocument, withRequiredVersion } from "@/lib/cadDocument";
import { contourFromStep } from "@/lib/cadDraw";
import { translateSelection, type CadSourceSpec, type CadStep, type CadWorkplane, type OpTree } from "@/lib/cadGenerators";
import { nominalFrame, toWorld, type PlaneFrame, type Vec3 } from "@/lib/cadSketch";
import {
  addArc3,
  addCircle,
  addLine,
  addPoint,
  addRect,
  addSlot,
  addSpline,
  constraintFor,
  deleteEntities,
  dimensionFor,
  filletCorner,
  hitTest,
  mirror,
  offset as offsetEntities,
  projectEdges,
  snapPoint,
  toggleConstruction,
  trim,
  type Guide,
  type Hit,
  type ProjectedEdge,
  type Snap,
} from "@/lib/cadSketchEdit";
import {
  angleOf,
  dist,
  EMPTY_SKETCH,
  entityById,
  isLineRef,
  parseLinkInput,
  parseValueInput,
  pointOf,
  sketchContours,
  sketchFromContour,
  sketchFromStep,
  sketchScale,
  sketchStepFields,
  splitRef,
  type ConstraintKind,
  type P2,
  type SkDimension,
  type SketchModel,
} from "@/lib/cadSketchModel";
import { applyLinks, isLinkTarget, sketchLinkValues } from "@/lib/cadSketchLinks";
import { dragPoint, isRedundant, sketchStatus, solveSketch, type SketchStatus } from "@/lib/cadSketchSolver";
import { needsRebuild, sketchFromContours } from "@/lib/cadSketchRebuild";
import {
  addArcCenter,
  addEllipse,
  addPolygonN,
  addRect3,
  addRectCenter,
  addTangentArc,
  boxSelect,
  chamferCorner,
  ellipseMinorFrom,
  extendEntity,
  patternCircular,
  patternLinear,
  POLYGON_MAX_SIDES,
  splitEntity,
  tangentOut,
} from "@/lib/cadSketchTools";
import { contourPointTotal, curveAt, insertCurve, MAX_CONTOUR_POINTS, replaceCurve, type CurveShape, type Placement } from "@/lib/cadCurves";
import type { CurveMeta } from "@/lib/cadSketchModel";
import type { Translate } from "@/lib/i18n";
import type { CadViewerApi } from "../CadViewer";
import type { CadRefsBridge } from "../shell/useCadRefs";
import type { SelectedFace, ShellSketchBridge } from "../shell/useCadShell";
import type { MeshEdgesData } from "../viewer/useEntityPicking";

export type DrawTool = "line" | "arc" | "arc_center" | "arc_tangent" | "rect" | "rect_center" | "rect_3pt" | "circle" | "ellipse" | "slot" | "spline" | "polygon" | "point";
export type SketchToolName =
  | "select" | DrawTool | "dimension" | "trim" | "extend" | "split" | "offset" | "mirror" | "fillet" | "chamfer" | "project"
  | "pattern_linear" | "pattern_circular" | `c:${ConstraintKind}`;

/** Herramientas que eligen geometría existente (sin enganche de dibujo ni vista previa de cursor). */
const PICK_TOOLS = ["dimension", "trim", "extend", "mirror", "fillet", "chamfer", "project", "offset"];

const TOOL_OF_ACTION: Record<string, SketchToolName> = {
  "sk.line": "line", "sk.arc": "arc", "sk.rect": "rect", "sk.circle": "circle", "sk.slot": "slot", "sk.spline": "spline",
  "sk.polygon": "polygon", "sk.dimension": "dimension", "sk.trim": "trim", "sk.offset": "offset", "sk.mirror": "mirror",
  "sk.fillet": "fillet", "sk.project": "project", "sk.point": "point",
  "sk.coincident": "c:coincident", "sk.tangent": "c:tangent", "sk.parallel": "c:parallel", "sk.equal": "c:equal",
  "sk.horizontal": "c:horizontal", "sk.vertical": "c:vertical", "sk.perpendicular": "c:perpendicular",
  "sk.concentric": "c:concentric", "sk.symmetric": "c:symmetric", "sk.fix": "c:fix",
  // BOCETO-EXTRA: variantes de dibujo, edición, patrones y restricciones nuevas.
  "sk.arc_center": "arc_center", "sk.arc_tangent": "arc_tangent", "sk.rect_center": "rect_center", "sk.rect_3pt": "rect_3pt",
  "sk.ellipse": "ellipse", "sk.extend": "extend", "sk.split": "split", "sk.chamfer": "chamfer",
  "sk.pattern_linear": "pattern_linear", "sk.pattern_circular": "pattern_circular",
  "sk.midpoint": "c:midpoint", "sk.collinear": "c:collinear",
};

/** Valor tecleado en un paso intermedio (ancho de un rectángulo, radio de un arco…) y su nombre o enlace. */
export interface Typed {
  value: number;
  param?: string;
  link?: string;
}

/** Opciones del polígono: lados (3 a 64) e inscrito (vértices en la circunferencia) o circunscrito. */
export interface PolygonOptions {
  sides: number;
  inscribed: boolean;
}

/** Recuadro de selección en curso, en píxeles del lienzo (inicio y punto actual). */
export interface SelectBox {
  s0: [number, number];
  s1: [number, number];
  add: boolean;
}

/** Restricciones de patrón a partir de las cuales se avisa de que arrastrar irá lento (banco de BOCETO-EXTRA). */
const PATTERN_SLOW = 120;

const tagOf = (t: Typed | undefined): { param?: string; link?: string } => (t?.param ? { param: t.param } : t?.link ? { link: t.link } : {});

/**
 * Esquina opuesta del rectángulo (por esquina o por centro) con el ancho ya tecleado: el ancho queda
 * fijo y el alto sigue al cursor. Sin ancho tecleado, el cursor.
 */
export function lockedRectCorner(name: string, p0: P2, cur: P2, typed: ToolState["typed"]): P2 {
  const w = typed?.w?.value;
  if (w === undefined) return cur;
  const sx = cur[0] >= p0[0] ? 1 : -1;
  return name === "rect_center" ? [p0[0] + (sx * w) / 2, cur[1]] : [p0[0] + sx * w, cur[1]];
}

export interface ShellForSketch {
  tool: { stepId: string; kind: string } | null;
  catalog: CadCommandCatalog;
  createStep: (cmd: CadCommand & { preset?: Record<string, unknown> }) => string | null;
  beginEdit: (stepId: string, commandId?: string | null) => void;
  finishWith: (kind: "accept" | "cancel", transform?: (d: CadDocument) => CadDocument) => void;
  cancelCurrent: () => void;
}

export interface SketchSession {
  /** Paso de la herramienta de la carcasa (el plano si es nuevo; el boceto si se edita). */
  toolStepId: string;
  mode: "new" | "edit";
  wpStepId: string | null;
  editStepId: string | null;
  legacy: boolean;
  original: SketchModel;
  model: SketchModel;
  status: SketchStatus;
  history: SketchModel[];
  future: SketchModel[];
  name: string;
}

export interface ToolState {
  name: SketchToolName;
  pts: P2[];
  snaps: Array<Snap | null>;
  /** Extremo de la última línea de una cadena (para encadenar con coincidencia). */
  chainFrom: string | null;
  /** Elecciones de una restricción o cota en curso. */
  picks: string[];
  /** Valores tecleados en pasos anteriores de la misma herramienta (`w` ancho, `len`, `r`, `major`, `step`). */
  typed?: Partial<Record<"w" | "len" | "r" | "major" | "step", Typed>>;
}

export interface ValueBox {
  /** Qué aplica: un valor de dibujo o editar la cota `index`. */
  kind: "draw" | "dimension" | "offset" | "fillet" | "chamfer" | "sides" | "pattern";
  label: string;
  /** Texto inicial (el valor actual). */
  initial: string;
  index?: number;
  anchor: P2;
  error: string | null;
}

export interface SketchCursor {
  q: P2;
  snap: Snap;
  guides: Guide[];
}

export interface SketchEditorOptions {
  t: Translate;
  /** Documento de este render (lecturas en render) y su ref (lecturas en los manejadores). */
  doc: CadDocument;
  docRef: { current: CadDocument };
  /** Sesión del boceto: la guarda el editor (antes de crear la carcasa, que necesita saber si hay boceto). */
  session: SketchSession | null;
  setSession: (s: SketchSession | null) => void;
  /** Herramienta abierta en la carcasa en este render. */
  shellTool: { stepId: string; kind: string } | null;
  readOnly: boolean;
  shellRef: MutableRefObject<ShellForSketch | null>;
  refsBridge: MutableRefObject<CadRefsBridge | null>;
  viewerApi: MutableRefObject<CadViewerApi | null>;
  workplanes: CadWorkplane[];
  face: SelectedFace | null;
  regen: { nonce: string | null; tree: OpTree | null; edges: MeshEdgesData | null };
  draftId: string;
  sessionId: string;
  paramValues: (d: CadDocument) => Record<string, number>;
}

/** Panel «Curvas» abierto: insertar una nueva o recolocar la curva seleccionada (`edit`). */
export interface CurvesOpen {
  edit: ReturnType<typeof curveAt>;
}

const BLOCKING = new Set(["abierto", "ramificado", "cruce", "isla", "vacio", "demasiados", "elipse"]);
const HISTORY_MAX = 100;

function sameModel(a: SketchModel, b: SketchModel): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Marco del plano del boceto: el que devolvió el worker o el nominal de un plano con nombre. */
export function frameFor(tree: OpTree, wpStepId: string | null, workplanes: readonly CadWorkplane[]): PlaneFrame | null {
  if (!wpStepId) return nominalFrame({ step_id: "", op: "workplane" } as CadStep);
  const wp = workplanes.find((w) => w.step_id === wpStepId);
  if (wp) {
    const nx = Math.hypot(...wp.x_dir);
    const nn = Math.hypot(...wp.normal);
    if (nx > 0 && nn > 0) return { origin: wp.origin, xDir: wp.x_dir.map((c) => c / nx) as Vec3, normal: wp.normal.map((c) => c / nn) as Vec3 };
  }
  const step = findStep(tree, wpStepId)?.step;
  if (!step || step.op !== "workplane") return null;
  const rot = Array.isArray(step.rotate) ? (step.rotate as number[]) : [0, 0, 0];
  const plain = step.plane && !step.face_ref && !step.points_refs && rot.every((v) => !v);
  return plain ? nominalFrame(step) : null;
}

/** Plano del boceto: el `workplane` habilitado más cercano antes del paso en su cuerpo. */
function planeBefore(tree: OpTree, stepId: string): string | null {
  const loc = findStep(tree, stepId);
  if (!loc) return null;
  return [...loc.body.steps.slice(0, loc.index)].reverse().find((s) => s.enabled !== false && s.op === "workplane")?.step_id ?? null;
}

/** Parámetros con nombre que ya existen en el documento (promovidos y cotas de otros bocetos). */
function docParamNames(tree: OpTree, exceptStep: string | null): Set<string> {
  const out = new Set<string>();
  for (const b of tree.bodies)
    for (const s of b.steps) {
      for (const p of Object.values(s.promotions ?? {})) out.add(p);
      if (s.op === "sketch" && s.step_id !== exceptStep && Array.isArray(s.dimensions))
        for (const d of s.dimensions as Array<{ param?: unknown }>) if (typeof d.param === "string") out.add(d.param);
    }
  for (const name of Object.keys(tree.param_meta ?? {})) out.add(name);
  for (const b of tree.bodies) out.add(b.name);
  return out;
}

export function useSketchEditor(o: SketchEditorOptions) {
  const { t, docRef, readOnly, shellRef, refsBridge, viewerApi, session, setSession } = o;
  const paramValuesOf = o.paramValues;
  const [tool, setToolState] = useState<ToolState>({ name: "select", pts: [], snaps: [], chainFrom: null, picks: [] });
  const [selection, setSelection] = useState<string[]>([]);
  const [hover, setHover] = useState<Hit>({ point: null, entity: null });
  const [cursor, setCursor] = useState<SketchCursor | null>(null);
  const [valueBox, setValueBox] = useState<ValueBox | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ ref: string; base: SketchModel } | null>(null);
  // Equidistancia: hacia qué lado sale la copia (`toward` = cursor; un clic lo fija) y el texto
  // tecleado en la caja, para que la vista previa enseñe lo que se va a crear.
  // Confirmación de «salir sin guardar» abierta (Esc o Cancelar con cambios en el boceto).
  const [confirmExit, setConfirmExit] = useState(false);
  const [offsetAim, setOffsetAim] = useState<{ toward: P2 | null; locked: boolean; text: string | null }>({ toward: null, locked: false, text: null });
  const [pendingFace, setPendingFace] = useState(false);
  // Curvas: panel abierto y punto de inserción elegido con un clic (`picked.n` cambia en cada clic
  // para que el panel lo recoja una vez). La vista previa la pinta el propio panel.
  const [curves, setCurves] = useState<CurvesOpen | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<{ p: P2; n: number } | null>(null);
  // Polígono: lados e inscrito/circunscrito (se recuerdan entre usos). Arco por centro: barrido
  // acumulado por el cursor (con signo: antihorario > 0). Recuadro de selección en curso.
  const [poly, setPoly] = useState<PolygonOptions>({ sides: 6, inscribed: true });
  const [arcSweep, setArcSweep] = useState(0);
  const sweepLast = useRef<number | null>(null);
  const [box, setBoxState] = useState<SelectBox | null>(null);
  // El cursor y el recuadro también en refs: los leen `setTool` y `run`, que van en el puente de la
  // carcasa y no deben cambiar con cada movimiento del ratón.
  const boxRef = useRef<SelectBox | null>(null);
  const cursorRef = useRef<SketchCursor | null>(null);
  const setBox = useCallback((b: SelectBox | null) => {
    boxRef.current = b;
    setBoxState(b);
  }, []);
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  /** Nueva sesión: el ref se actualiza ya (varias ediciones seguidas en un mismo gesto no se pisan). */
  const put = useCallback(
    (next: SketchSession) => {
      sessionRef.current = next;
      setSession(next);
    },
    [setSession],
  );

  // ── Plano ────────────────────────────────────────────────────────────────────
  const tree = o.doc.tree;
  const frame = useMemo(
    () => (session ? frameFor(tree, session.wpStepId, o.workplanes) : null),
    [session, tree, o.workplanes],
  );
  const framed = useRef<string | null>(null);
  useEffect(() => {
    if (!session) {
      framed.current = null; // cerrado: el próximo boceto vuelve a encuadrar
      viewerApi.current?.releasePose?.();
    }
    if (!session || !frame) return;
    const key = `${session.toolStepId}`;
    if (framed.current === key) return;
    framed.current = key;
    const s = sketchScale(session.model);
    const pts = session.model.entities.flatMap((e) => [e.p, e.a, e.b, e.c, ...(e.pts ?? [])].filter((p): p is P2 => !!p));
    const cu = pts.length ? (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2 : 0;
    const cv = pts.length ? (Math.min(...pts.map((p) => p[1])) + Math.max(...pts.map((p) => p[1]))) / 2 : 0;
    viewerApi.current?.lookAtPlane?.(toWorld(frame, cu, cv), frame.normal, pts.length ? s : 100);
  }, [session, frame, viewerApi]);

  // ── Abrir / cerrar ───────────────────────────────────────────────────────────
  const start = useCallback((s: Omit<SketchSession, "status" | "history" | "future">) => {
    // Sin tocar refs: se llama también durante el render (boceto pendiente sobre una cara).
    setSession({ ...s, status: sketchStatus(s.model), history: [], future: [] });
    setToolState({ name: "select", pts: [], snaps: [], chainFrom: null, picks: [] });
    setSelection([]);
    setValueBox(null);
    setNotice(null);
  }, [setSession]);

  const close = useCallback(() => {
    sessionRef.current = null;
    setSession(null);
    setValueBox(null);
    setCursor(null);
    setDrag(null);
    setNotice(null);
    setCurves(null);
    setPicking(false);
  }, [setSession]);

  const sketchName = useCallback(
    (d: CadDocument, editStepId: string | null): string => {
      let n = 0;
      for (const b of d.tree.bodies) for (const s of b.steps) {
        if (s.op === "sketch" || s.op === "polyline" || s.op === "profile") n++;
        if (s.step_id === editStepId) return `${t("cad.ops.sketch")} ${n}`;
      }
      return `${t("cad.ops.sketch")} ${n + 1}`;
    },
    [t],
  );

  const newSketch = useCallback((): boolean => {
    const shell = shellRef.current;
    if (!shell || readOnly) return false;
    const face = o.face;
    if (face && face.entry?.geom === "PLANE" && face.nonce === o.regen.nonce) {
      // El plano sobre la cara lo crea CV-3 (`sketchOnFace`): el boceto se abre cuando tenga cara.
      if (refsBridge.current?.sketchOnFace()) {
        setPendingFace(true);
        return true;
      }
    }
    const wp = shell.catalog.commands.find((c) => c.kind === "op" && c.op === "workplane" && !c.variantOf);
    if (!wp) return false;
    const id = shell.createStep({ ...wp, preset: { plane: "XY" } });
    if (!id) return false;
    start({ toolStepId: id, mode: "new", wpStepId: id, editStepId: null, legacy: false, original: EMPTY_SKETCH, model: EMPTY_SKETCH, name: sketchName(docRef.current, null) });
    return true;
  }, [shellRef, readOnly, o.face, o.regen.nonce, refsBridge, start, sketchName, docRef]);

  // «Nuevo boceto» sobre una cara: cuando la herramienta del plano tiene ya su cara, se abre el boceto.
  // Se decide en el render (estado derivado del render anterior, sin efecto que encadene renders).
  const toolStepId = o.shellTool?.stepId ?? null;
  const toolKind = o.shellTool?.kind ?? null;
  const toolStep = toolStepId ? findStep(tree, toolStepId)?.step ?? null : null;
  const faceReady = toolKind === "create" && toolStep?.op === "workplane" && !!toolStep.face_ref;
  if (pendingFace && !session && toolStepId && faceReady) {
    setPendingFace(false);
    start({ toolStepId, mode: "new", wpStepId: toolStepId, editStepId: null, legacy: false, original: EMPTY_SKETCH, model: EMPTY_SKETCH, name: sketchName(o.doc, null) });
  } else if (pendingFace && toolKind !== "create") {
    // El plano sobre la cara se canceló antes de tener cara: no queda boceto pendiente.
    setPendingFace(false);
  }

  const editStep = useCallback(
    (stepId: string): boolean => {
      const shell = shellRef.current;
      if (!shell || readOnly) return false;
      const d = docRef.current;
      const step = findStep(d.tree, stepId)?.step;
      if (!step) return false;
      let model: SketchModel | null = null;
      let legacy = false;
      if (step.op === "sketch") {
        const raw = step as unknown as Record<string, unknown>;
        model = sketchFromStep(raw);
        // CV-6: un boceto cuyos contornos cambió QUO llega sin entidades de trazo (el backend las
        // vació): se reconstruyen desde los contornos para no abrir un boceto vacío.
        if (needsRebuild(raw, model)) model = sketchFromContours(raw);
      }
      else if (step.op === "polyline" || step.op === "profile") {
        const c = contourFromStep(step as unknown as Record<string, unknown>);
        model = c ? sketchFromContour(c) : null;
        legacy = true;
      }
      if (!model) return false;
      shell.beginEdit(stepId, "sketch.edit");
      start({ toolStepId: stepId, mode: "edit", wpStepId: planeBefore(d.tree, stepId), editStepId: stepId, legacy, original: model, model, name: sketchName(d, stepId) });
      return true;
    },
    [shellRef, readOnly, docRef, start, sketchName],
  );

  // Si la herramienta se cerró por otra vía (propuesta de QUO, recarga), el boceto se cierra.
  if (session && toolStepId !== session.toolStepId) {
    setSession(null);
    if (valueBox) setValueBox(null);
  }

  // ── Ediciones del modelo ─────────────────────────────────────────────────────
  /** Aplica un modelo nuevo resolviendo; con `strict`, un conflicto lo rechaza (se nombra). */
  const commit = useCallback(
    (next: SketchModel, opts: { strict?: boolean; what?: string } = {}): boolean => {
      const s = sessionRef.current;
      if (!s) return false;
      // Las cotas ligadas toman el valor vigente de su parámetro (una cota con nombre de este
      // boceto que acaba de cambiar arrastra a las que la siguen) antes de resolver.
      const linked = applyLinks(next, sketchLinkValues(docRef.current.tree, paramValuesOf(docRef.current), s.editStepId)).model;
      const res = solveSketch(linked);
      if (!res.status.ok && opts.strict) {
        setNotice(t("cad.skEditor.notice.conflicting", { name: opts.what ?? "" }));
        return false;
      }
      put({ ...s, model: res.model, status: res.status, history: [...s.history, s.model].slice(-HISTORY_MAX), future: [] });
      setNotice(null);
      return true;
    },
    [t, put, docRef, paramValuesOf],
  );

  const resetTool = useCallback((name?: SketchToolName) => {
    setToolState((cur) => ({ name: name ?? cur.name, pts: [], snaps: [], chainFrom: null, picks: [] }));
    setValueBox(null);
  }, []);

  const constraintName = useCallback((kind: ConstraintKind) => t(`cad.skEditor.constraint.${kind}`), [t]);

  const tryConstraint = useCallback(
    (kind: ConstraintKind, refs: string[]): "done" | "wait" | "bad" => {
      const s = sessionRef.current;
      if (!s) return "bad";
      const c = constraintFor(s.model, kind, refs);
      if (!c) return refs.length >= (kind === "symmetric" ? 3 : 2) ? "bad" : "wait";
      if (isRedundant(s.model, { constraint: c }) && sketchStatus(s.model).ok) {
        // Redundante pero compatible: no se añade (y se dice por qué).
        const probe = solveSketch({ ...s.model, constraints: [...s.model.constraints, c] });
        if (probe.status.ok) {
          setNotice(t("cad.skEditor.notice.redundant", { name: constraintName(kind) }));
          return "done";
        }
      }
      commit({ ...s.model, constraints: [...s.model.constraints, c] }, { strict: true, what: constraintName(kind) });
      return "done";
    },
    [commit, t, constraintName],
  );

  const setTool = useCallback(
    (name: SketchToolName) => {
      setNotice(null);
      setValueBox(null);
      const s = sessionRef.current;
      if (name.startsWith("c:") && s && selection.length) {
        const kind = name.slice(2) as ConstraintKind;
        const r = tryConstraint(kind, selection);
        if (r === "done") {
          setSelection([]);
          resetTool("select");
          return;
        }
        if (r === "bad") setNotice(t("cad.skEditor.notice.notApplicable", { name: constraintName(kind) }));
      }
      if (name === "offset" && s) {
        if (!selection.length) setNotice(t("cad.skEditor.notice.nothingSelected"));
        else {
          setToolState({ name, pts: [], snaps: [], chainFrom: null, picks: [] });
          setOffsetAim((a) => ({ toward: a.toward, locked: false, text: null }));
          setValueBox({ kind: "offset", label: t("cad.skEditor.value.distance"), initial: "5", anchor: [0, 0], error: null });
          return;
        }
      }
      setToolState({ name, pts: [], snaps: [], chainFrom: null, picks: [] });
      if (name === "polygon") {
        // Los lados se eligen en la caja (Intro); un clic en el plano empieza con los que haya.
        setValueBox({ kind: "sides", label: t("cad.skEditor.value.sides"), initial: `${poly.sides}${poly.inscribed ? "" : " c"}`, anchor: cursorRef.current?.snap.p ?? [0, 0], error: null });
      }
    },
    [selection, tryConstraint, resetTool, t, constraintName, poly],
  );

  // ── Puntero (coordenadas del plano, `tol` = radio de captura en mm) ─────────────
  const snapAt = useCallback(
    (q: P2, tol: number, exclude?: Set<string>): { snap: Snap; guides: Guide[] } => {
      const s = sessionRef.current;
      const grid = tol > 0 ? niceStep(tol * 4) : null;
      return snapPoint(s?.model ?? EMPTY_SKETCH, q, { tol, grid, exclude });
    },
    [],
  );

  const onMove = useCallback(
    (q: P2, tol: number, screen?: [number, number]) => {
      const s = sessionRef.current;
      if (!s) return;
      if (box && screen) {
        setBox({ ...box, s1: screen });
        return;
      }
      if (drag) {
        const res = dragPoint(drag.base, drag.ref, q);
        put({ ...s, model: res.model, status: res.status });
        return;
      }
      // Equidistancia: la copia sale hacia el lado del cursor hasta que un clic lo fija.
      if (tool.name === "offset") setOffsetAim((a) => (a.locked ? a : { ...a, toward: q }));
      // Arco por centro: el barrido sigue al cursor (con signo), así se elige el sentido y pasa de 180°.
      if (tool.name === "arc_center" && tool.pts.length === 2) {
        const c = tool.pts[0];
        const ang = angleOf(c, q);
        const last = sweepLast.current ?? angleOf(c, tool.pts[1]);
        let d = ang - last;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d <= -Math.PI) d += 2 * Math.PI;
        sweepLast.current = ang;
        setArcSweep((sw) => Math.max(-2 * Math.PI + 1e-3, Math.min(2 * Math.PI - 1e-3, sw + d)));
      }
      const drawing = picking || tool.name !== "select" && !tool.name.startsWith("c:") && !PICK_TOOLS.includes(tool.name);
      const sn = drawing ? snapAt(q, tol) : { snap: { p: q, kind: "free" as const }, guides: [] };
      cursorRef.current = { q, snap: sn.snap, guides: sn.guides };
      setCursor(cursorRef.current);
      setHover(hitTest(s.model, q, tol));
    },
    [drag, tool, snapAt, put, picking, box, setBox],
  );

  const addDrawn = useCallback(
    (created: { model: SketchModel; ids: string[] }) => {
      if (!created.ids.length) return false;
      return commit(created.model);
    },
    [commit],
  );

  const projectAt = useCallback(
    (q: P2, tol: number) => {
      const s = sessionRef.current;
      const f = frame;
      const edges = o.regen.edges;
      if (!s || !f) return;
      if (!edges) {
        setNotice(t("cad.skEditor.notice.noEdges"));
        return;
      }
      const y: Vec3 = [f.normal[1] * f.xDir[2] - f.normal[2] * f.xDir[1], f.normal[2] * f.xDir[0] - f.normal[0] * f.xDir[2], f.normal[0] * f.xDir[1] - f.normal[1] * f.xDir[0]];
      const toLocal = (p: number[]): P2 => {
        const d = [p[0] - f.origin[0], p[1] - f.origin[1], p[2] - f.origin[2]];
        return [d[0] * f.xDir[0] + d[1] * f.xDir[1] + d[2] * f.xDir[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]];
      };
      let best: { edge: MeshEdgesData["edges"][number]; pts: P2[]; d: number } | null = null;
      for (const e of edges.edges) {
        const pts = e.points.map(toLocal);
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const ab: P2 = [b[0] - a[0], b[1] - a[1]];
          const l2 = ab[0] ** 2 + ab[1] ** 2;
          const tt = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1]) / l2)) : 0;
          const d = dist(q, [a[0] + ab[0] * tt, a[1] + ab[1] * tt]);
          if (d <= tol * 1.5 && (!best || d < best.d)) best = { edge: e, pts, d };
        }
      }
      if (!best) return;
      const chosen = best;
      const apply = (ref?: Record<string, unknown>) => {
        const cur = sessionRef.current;
        if (!cur) return;
        const pe: ProjectedEdge = { points: chosen.pts, geom: chosen.edge.geom, ...(ref ? { ref } : {}) };
        const created = projectEdges(cur.model, [pe]);
        if (!created.ids.length) setNotice(t("cad.skEditor.notice.projectNone"));
        else commit(created.model);
      };
      // La arista se guarda como referencia (selector o huella, ADR §5) si el backend la traduce;
      // la geometría proyectada es la de ahora (el backend no proyecta: ver CV-4-RESUMEN).
      const rt = o.regen.tree;
      const body = rt ? rt.bodies.find((b) => b.name === rt.result_body) ?? rt.bodies[rt.bodies.length - 1] : null;
      const last = body ? [...body.steps].reverse().find((st) => st.enabled !== false)?.step_id ?? null : null;
      if (!rt || !last) {
        apply();
        return;
      }
      const source: CadSourceSpec = { kind: "optree", optree: withRequiredVersion(rt), script: "# recompilado" };
      void translateSelection({ draft_id: o.draftId, session_id: o.sessionId, source, params: o.paramValues(docRef.current), step_id: last, kind: "edge", index: chosen.edge.edge, nonce: o.regen.nonce ?? undefined })
        .then((out) => apply("ok" in out && out.value.ref ? (out.value.ref as unknown as Record<string, unknown>) : undefined))
        .catch(() => apply());
    },
    [frame, o, docRef, commit, t],
  );

  const onDown = useCallback(
    (q: P2, tol: number, shift: boolean, screen?: [number, number]) => {
      const s = sessionRef.current;
      if (!s || readOnly) return;
      // Panel «Curvas» eligiendo el punto de inserción: el clic (con enganche) sólo da ese punto.
      if (picking) {
        const p = snapAt(q, tol).snap.p;
        setPicked((prev) => ({ p, n: (prev?.n ?? 0) + 1 }));
        setPicking(false);
        return;
      }
      const name = tool.name;
      const hit = hitTest(s.model, q, tol);
      const pick = hit.point ?? hit.entity;
      if (name === "select") {
        if (hit.point && hit.point !== "origin" && !entityById(s.model, splitRef(hit.point).id)?.fixed) {
          setDrag({ ref: hit.point, base: s.model });
        }
        if (!pick) {
          // En vacío empieza un recuadro (al soltar: ventana o cruce); un clic sin arrastre vacía la selección.
          if (screen) setBox({ s0: screen, s1: screen, add: shift });
          else if (!shift) setSelection([]);
          return;
        }
        setSelection((sel) => (shift ? (sel.includes(pick) ? sel.filter((x) => x !== pick) : [...sel, pick]) : [pick]));
        return;
      }
      if (name.startsWith("c:")) {
        if (!pick) return;
        const picks = [...tool.picks, pick];
        const r = tryConstraint(name.slice(2) as ConstraintKind, picks);
        if (r === "wait") setToolState({ ...tool, picks });
        else {
          if (r === "bad") setNotice(t("cad.skEditor.notice.notApplicable", { name: constraintName(name.slice(2) as ConstraintKind) }));
          setToolState({ ...tool, picks: [] });
        }
        return;
      }
      if (name === "dimension") {
        if (pick && tool.picks.length < 2 && !(tool.picks.length === 1 && tool.picks[0] === pick)) {
          const picks = [...tool.picks, pick];
          // Una recta o un círculo bastan; con un punto se espera el segundo elemento.
          const single = picks.length === 1 && !hit.point && pick !== "axis_x" && pick !== "axis_y" ? dimensionFor(s.model, picks) : null;
          if (single || picks.length === 2) {
            setToolState({ ...tool, picks });
            return;
          }
          setToolState({ ...tool, picks });
          return;
        }
        if (tool.picks.length) {
          // Clic de colocación: crea la cota con el valor medido y abre la caja para cambiarlo.
          const d = dimensionFor(s.model, tool.picks, q);
          if (!d) {
            setNotice(t("cad.skEditor.notice.noDimension"));
            setToolState({ ...tool, picks: [] });
            return;
          }
          if (isRedundant(s.model, { dimension: d })) {
            setNotice(t("cad.skEditor.notice.redundant", { name: t(`cad.skEditor.dim.${d.kind}`) }));
            setToolState({ ...tool, picks: [] });
            return;
          }
          if (commit({ ...s.model, dimensions: [...s.model.dimensions, d] }, { strict: true, what: t(`cad.skEditor.dim.${d.kind}`) })) {
            setValueBox({ kind: "dimension", label: t(`cad.skEditor.dim.${d.kind}`), initial: fmt(d.value), index: s.model.dimensions.length, anchor: q, error: null });
          }
          setToolState({ ...tool, picks: [] });
        }
        return;
      }
      if (name === "trim") {
        if (!hit.entity || hit.entity.startsWith("axis_")) return;
        const out = trim(s.model, hit.entity, q);
        if (!out) setNotice(t("cad.skEditor.notice.trimUnsupported"));
        else commit(out);
        return;
      }
      if (name === "mirror") {
        if (!selection.length) {
          setNotice(t("cad.skEditor.notice.nothingSelected"));
          return;
        }
        if (!hit.entity || !isLineRef(s.model, hit.entity)) {
          setNotice(t("cad.skEditor.notice.noAxis"));
          return;
        }
        const ids = [...new Set(selection.map((r) => splitRef(r).id))].filter((id) => id !== hit.entity && entityById(s.model, id));
        if (addDrawn(mirror(s.model, ids, hit.entity))) setSelection([]);
        return;
      }
      if (name === "fillet") {
        if (!hit.point || hit.point === "origin") return;
        setToolState({ ...tool, picks: [hit.point] });
        setValueBox({ kind: "fillet", label: t("cad.skEditor.value.radius"), initial: fmt(Math.max(1, sketchScale(s.model) / 20)), anchor: q, error: null });
        return;
      }
      if (name === "project") {
        projectAt(q, tol);
        return;
      }
      if (name === "extend") {
        if (!hit.entity || hit.entity.startsWith("axis_")) return;
        const out = extendEntity(s.model, hit.entity, q);
        if (!out) setNotice(t("cad.skEditor.notice.extendNone"));
        else commit(out.model);
        return;
      }
      if (name === "split") {
        if (!hit.entity || hit.entity.startsWith("axis_")) return;
        // Con enganche (punto medio, intersección con otra curva…); sin él, donde está el cursor.
        const at = snapAt(q, tol).snap;
        const out = splitEntity(s.model, hit.entity, at.kind === "free" || at.kind === "grid" ? q : at.p);
        if (!out) setNotice(t("cad.skEditor.notice.splitUnsupported"));
        else if (commit(out.model)) setSelection(out.ids);
        return;
      }
      if (name === "chamfer") {
        if (!hit.point || hit.point === "origin") return;
        setToolState({ ...tool, picks: [hit.point] });
        setValueBox({ kind: "chamfer", label: t("cad.skEditor.value.distance"), initial: fmt(Math.max(1, sketchScale(s.model) / 20)), anchor: q, error: null });
        return;
      }
      if (name === "pattern_linear" || name === "pattern_circular") {
        if (!selection.length) {
          setNotice(t("cad.skEditor.notice.nothingSelected"));
          return;
        }
        if (valueBox?.kind === "pattern") return; // ya se está tecleando la cantidad
        const sn = snapAt(q, tol).snap;
        const pts = [...tool.pts, sn.p];
        const snaps = [...tool.snaps, sn];
        setToolState({ ...tool, pts, snaps });
        if (name === "pattern_circular" || pts.length === 2) {
          setOffsetAim((a) => ({ ...a, text: null }));
          setValueBox({ kind: "pattern", label: t("cad.skEditor.value.count"), initial: name === "pattern_circular" ? "6" : "3", anchor: sn.p, error: null });
        }
        return;
      }
      if (name === "offset") {
        // Un clic fija el lado (otro clic lo cambia); el valor se teclea y se acepta con Intro.
        setOffsetAim((a) => ({ ...a, toward: q, locked: true }));
        return;
      }
      // Herramientas de dibujo.
      const sn = snapAt(q, tol).snap;
      // Con el ancho ya tecleado, el clic sólo decide el alto (y el lado).
      const p = (name === "rect" || name === "rect_center") && tool.pts.length === 1 ? lockedRectCorner(name, tool.pts[0], sn.p, tool.typed) : sn.p;
      const pts = [...tool.pts, p];
      const snaps = [...tool.snaps, sn];
      const withTypedDims = (created: { model: SketchModel; ids: string[] }, dims: Array<SkDimension | null>) =>
        created.ids.length ? { ...created, model: { ...created.model, dimensions: [...created.model.dimensions, ...dims.filter((d): d is SkDimension => d !== null)] } } : created;
      const done = (created: { model: SketchModel; ids: string[] } & { endRef?: string }, keepChain = false) => {
        addDrawn(created);
        if (keepChain && created.ids.length) setToolState({ name, pts: [p], snaps: [null], chainFrom: created.endRef ?? `${created.ids[0]}.end`, picks: [] });
        else setToolState({ name, pts: [], snaps: [], chainFrom: null, picks: [] });
        setValueBox(null);
      };
      switch (name) {
        case "line": {
          if (pts.length < 2) {
            setToolState({ ...tool, pts, snaps });
            return;
          }
          const created = addLine(s.model, pts[0], p, { snapA: snaps[0], snapB: sn, chainFrom: tool.chainFrom });
          // Cerrar sobre el inicio de la cadena (o en otro extremo) termina la cadena.
          const closes = sn.kind === "endpoint" || sn.kind === "origin";
          done(created, !closes);
          return;
        }
        case "rect":
        case "rect_center": {
          if (pts.length < 2) {
            setToolState({ ...tool, pts, snaps });
            return;
          }
          const created = name === "rect" ? addRect(s.model, pts[0], p, { snapA: snaps[0] }) : addRectCenter(s.model, pts[0], p, { snapC: snaps[0] });
          const w = tool.typed?.w;
          done(withTypedDims(created, [w && created.ids.length ? { kind: "distance", refs: [`${created.ids[0]}.start`, `${created.ids[0]}.end`], value: w.value, ...tagOf(w) } : null]));
          return;
        }
        case "rect_3pt": {
          if (pts.length < 3) {
            setToolState({ ...tool, pts, snaps });
            return;
          }
          const created = addRect3(s.model, pts[0], pts[1], p, { snapA: snaps[0], snapB: snaps[1] });
          const l = tool.typed?.len;
          done(withTypedDims(created, [l && created.ids.length ? { kind: "distance", refs: [`${created.ids[0]}.start`, `${created.ids[0]}.end`], value: l.value, ...tagOf(l) } : null]));
          return;
        }
        case "arc_center": {
          if (pts.length < 3) {
            if (pts.length === 2) {
              sweepLast.current = null;
              setArcSweep(0);
            }
            setToolState({ ...tool, pts, snaps });
            return;
          }
          let sweep = arcSweep;
          if (Math.abs(sweep) < 1e-6) {
            // Sin recorrido registrado: antihorario hasta el punto pulsado.
            sweep = angleOf(pts[0], p) - angleOf(pts[0], pts[1]);
            if (sweep <= 0) sweep += 2 * Math.PI;
          }
          const created = addArcCenter(s.model, pts[0], pts[1], sweep, { snapC: snaps[0], snapA: snaps[1] });
          const r = tool.typed?.r;
          done(withTypedDims(created, [r && created.ids.length ? { kind: "radius", refs: [created.ids[0]], value: r.value, ...tagOf(r) } : null]));
          return;
        }
        case "arc_tangent": {
          if (!tool.chainFrom) {
            // Primer clic: el extremo de una recta, un arco o una spline del que sale tangente.
            if (sn.kind === "endpoint" && sn.ref && tangentOut(s.model, sn.ref)) setToolState({ ...tool, pts: [sn.p], snaps: [sn], chainFrom: sn.ref });
            else setNotice(t("cad.skEditor.notice.tangentNeedsEnd"));
            return;
          }
          const created = addTangentArc(s.model, tool.chainFrom, p, { snapB: sn });
          if (!created.ids.length) {
            setNotice(t("cad.skEditor.notice.tangentFailed"));
            return;
          }
          done(created, !(sn.kind === "endpoint" || sn.kind === "origin"));
          return;
        }
        case "ellipse": {
          if (pts.length < 3) {
            setToolState({ ...tool, pts, snaps });
            return;
          }
          const created = addEllipse(s.model, pts[0], pts[1], ellipseMinorFrom(pts[0], pts[1], p), { snapC: snaps[0] });
          const mj = tool.typed?.major;
          done(withTypedDims(created, [mj && created.ids.length ? { kind: "distance", refs: [`${created.ids[0]}.center`, `${created.ids[0]}.start`], value: mj.value, ...tagOf(mj) } : null]));
          return;
        }
        case "circle":
          if (pts.length < 2) setToolState({ ...tool, pts, snaps });
          else done(addCircle(s.model, pts[0], dist(pts[0], p), { snapC: snaps[0] }));
          return;
        case "arc":
          if (pts.length < 3) setToolState({ ...tool, pts, snaps });
          else done(addArc3(s.model, pts[0], pts[1], p, { snapA: snaps[0], snapB: snaps[1] }));
          return;
        case "slot":
          if (pts.length < 3) setToolState({ ...tool, pts, snaps });
          else done(addSlot(s.model, pts[0], pts[1], distToSegment(p, pts[0], pts[1])));
          return;
        case "polygon":
          if (pts.length < 2) {
            if (valueBox?.kind === "sides") setValueBox(null); // empieza con los lados que haya
            setToolState({ ...tool, pts, snaps });
          } else done(addPolygonN(s.model, pts[0], p, poly.sides, { inscribed: poly.inscribed, snapC: snaps[0] }));
          return;
        case "spline":
          setToolState({ ...tool, pts, snaps });
          return;
        case "point": // CV-5: un clic, un punto (centros de taladro)
          done(addPoint(s.model, p, { snap: sn }));
          return;
      }
    },
    [readOnly, tool, selection, tryConstraint, commit, addDrawn, snapAt, projectAt, t, constraintName, picking, valueBox, arcSweep, poly, setBox],
  );

  /**
   * Suelta el recuadro de selección: `poly` son sus cuatro esquinas llevadas al plano (o null si no
   * se pudieron proyectar). De izquierda a derecha en pantalla: lo contenido; al revés: lo que cruza.
   * Un clic sin arrastre (menos de 4 px) vacía la selección, como antes.
   */
  const finishBox = useCallback(
    (poly: P2[] | null) => {
      const s = sessionRef.current;
      const b = box;
      setBox(null);
      if (!s || !b) return;
      const tiny = Math.hypot(b.s1[0] - b.s0[0], b.s1[1] - b.s0[1]) < 4;
      if (tiny || !poly) {
        if (!b.add) setSelection([]);
        return;
      }
      const found = boxSelect(s.model, poly, b.s1[0] < b.s0[0]);
      setSelection((sel) => (b.add ? [...sel, ...found.filter((id) => !sel.includes(id))] : found));
    },
    [box, setBox],
  );

  const onUp = useCallback(() => {
    const s = sessionRef.current;
    if (!drag || !s) return;
    setDrag(null);
    if (!sameModel(drag.base, s.model)) {
      // El arrastre entero es UNA entrada de deshacer del boceto.
      put({ ...s, history: [...s.history, drag.base].slice(-HISTORY_MAX), future: [] });
    }
  }, [drag, put]);

  /** Termina la herramienta de dibujo en curso (Intro/Esc): la spline se crea; el resto se descarta. */
  const endTool = useCallback((): boolean => {
    const s = sessionRef.current;
    if (!s) return false;
    if (tool.name === "spline" && tool.pts.length >= 2) {
      addDrawn(addSpline(s.model, tool.pts, { snapA: tool.snaps[0], snapB: tool.snaps[tool.snaps.length - 1] }));
      resetTool();
      return true;
    }
    if (tool.pts.length || tool.picks.length || tool.chainFrom || valueBox) {
      resetTool();
      return true;
    }
    if (tool.name !== "select") {
      resetTool("select");
      return true;
    }
    return false;
  }, [tool, valueBox, addDrawn, resetTool]);

  // ── Caja de valor ────────────────────────────────────────────────────────────
  /** El valor que se puede teclear mientras se dibuja (y su etiqueta), o null. */
  const drawValue = useMemo((): { label: string; initial: number } | null => {
    if (!cursor || !tool.pts.length) return null;
    const p0 = tool.pts[0];
    const q = cursor.snap.p;
    const k = tool.pts.length;
    const V = (key: string, initial: number) => ({ label: t(`cad.skEditor.value.${key}`), initial });
    switch (tool.name) {
      case "line":
        return V("length", dist(p0, q));
      case "circle":
        return V("diameter", 2 * dist(p0, q));
      case "rect":
        return tool.typed?.w ? V("height", Math.abs(q[1] - p0[1])) : V("width", Math.abs(q[0] - p0[0]));
      case "rect_center":
        return tool.typed?.w ? V("height", 2 * Math.abs(q[1] - p0[1])) : V("width", 2 * Math.abs(q[0] - p0[0]));
      case "rect_3pt":
        return k === 1 ? V("length", dist(p0, q)) : V("width", distToLine(q, tool.pts[0], tool.pts[1]));
      case "slot":
        return k === 2 ? V("width", 2 * distToSegment(q, tool.pts[0], tool.pts[1])) : null;
      case "arc_center":
        return k === 1 ? V("radius", dist(p0, q)) : V("angle", (Math.abs(arcSweep) * 180) / Math.PI);
      case "ellipse":
        return k === 1 ? V("major", dist(p0, q)) : V("minor", Math.min(ellipseMinorFrom(tool.pts[0], tool.pts[1], q), dist(tool.pts[0], tool.pts[1])));
      case "polygon":
        return V("radius", dist(p0, q));
      case "pattern_linear":
        return k === 1 && valueBox?.kind !== "pattern" ? V("step", dist(p0, q)) : null;
      default:
        return null;
    }
  }, [cursor, tool, t, arcSweep, valueBox]);

  const submitValue = useCallback(
    (text: string, box: ValueBox | { kind: "draw" }): string | null => {
      const s = sessionRef.current;
      if (!s) return null;
      const dimIndex = box.kind === "dimension" && "index" in box && box.index !== undefined ? box.index : null;
      let value: number;
      let param: string | null = null;
      let link: string | null = null;
      // Sólo un nombre (`ancho`) ⇒ la cota SIGUE a un parámetro que ya existe (`lib/cadSketchLinks`).
      // Lados del polígono (`6`, `8 c` circunscrito, `5 i` inscrito) y cantidad de un patrón: enteros.
      if (box.kind === "sides") {
        const mt = /^\s*(\d+)\s*([icIC])?\s*$/.exec(text);
        const n = mt ? Number(mt[1]) : NaN;
        if (!(n >= 3 && n <= POLYGON_MAX_SIDES)) return t("cad.skEditor.value.error.sides", { max: POLYGON_MAX_SIDES });
        setPoly((pv) => ({ sides: n, inscribed: mt![2] ? mt![2].toLowerCase() === "i" : pv.inscribed }));
        setValueBox(null);
        return null;
      }
      if (box.kind === "pattern") {
        // `6` = copias ligadas al original (por defecto); `6 r` = copias sueltas que sólo repiten
        // sus restricciones internas: mucho más baratas de arrastrar en un patrón grande (banco de BOCETO-EXTRA).
        const mt = /^\s*(\d+)\s*([rR])?\s*$/.exec(text);
        const n = mt ? Number(mt[1]) : NaN;
        if (!(n >= 2 && n <= 100)) return t("cad.skEditor.value.error.count");
        const link = mt![2] ? "internal" : "pattern";
        const ids = [...new Set(selection.map((r) => splitRef(r).id))].filter((id) => entityById(s.model, id));
        if (!ids.length) return t("cad.skEditor.notice.nothingSelected");
        const out = tool.name === "pattern_circular"
          ? patternCircular(s.model, ids, tool.pts[0], n, { snapC: tool.snaps[0], link })
          : patternLinear(s.model, ids, tool.pts[0], tool.pts[1], n, { snapA: tool.snaps[0], snapB: tool.snaps[1], link });
        if (out.error === "limit") return t("cad.skEditor.notice.patternLimit");
        if (!out.ids.length) return t("cad.skEditor.notice.patternFailed");
        const st = tool.typed?.step;
        if (st && out.stepDim !== null) out.model.dimensions[out.stepDim] = { ...out.model.dimensions[out.stepDim], value: st.value, ...tagOf(st) };
        if (!commit(out.model, { strict: true, what: t(`cad.sk.${tool.name}`) })) return t("cad.skEditor.value.error.conflict");
        // Medido: con unas 140 restricciones de patrón, arrastrar ya cuesta unos 50 ms por movimiento.
        const linked = out.model.constraints.filter((c) => c.kind === "pattern_linear" || c.kind === "pattern_circular").length;
        if (link === "pattern" && linked > PATTERN_SLOW) setNotice(t("cad.skEditor.notice.patternSlow", { n: linked }));
        setValueBox(null);
        setSelection([]);
        resetTool("select");
        return null;
      }
      const linkName = parseLinkInput(text);
      if (linkName) {
        if (box.kind === "offset" || box.kind === "fillet") return t("cad.skEditor.value.error.linkNotHere");
        const ownNamed = s.model.dimensions.find((d, i) => i !== dimIndex && d.param === linkName);
        const v = ownNamed ? ownNamed.value : sketchLinkValues(docRef.current.tree, paramValuesOf(docRef.current), s.editStepId)[linkName];
        if (v === undefined) return t("cad.skEditor.value.error.unknownParam", { name: linkName });
        if (!(v >= 0)) return t("cad.skEditor.value.error.negativo");
        value = v;
        link = linkName;
      } else {
        const parsed = parseValueInput(text);
        if ("error" in parsed) return t(`cad.skEditor.value.error.${parsed.error}`);
        value = parsed.value;
        param = parsed.param;
      }
      if (param) {
        const taken = docParamNames(docRef.current.tree, s.editStepId);
        const own = s.model.dimensions.filter((d, i) => i !== dimIndex).map((d) => d.param);
        const typedNames = Object.values(tool.typed ?? {}).map((x) => x?.param);
        if (taken.has(param) || own.includes(param) || typedNames.includes(param)) return t("cad.skEditor.value.error.repeated");
      }
      if (dimIndex !== null) {
        const self = s.model.dimensions[dimIndex];
        // La cota con nombre que deja de llamarse así (se liga a otro, o se renombra) no puede
        // dejar colgadas a las que la siguen desde OTRO boceto; las de este se renombran con ella.
        const loses = self?.param && (link || (param && param !== self.param)) ? self.param : null;
        if (loses && isLinkTarget(docRef.current.tree, loses, s.editStepId)) return t("cad.skEditor.value.error.paramInUse", { name: loses });
        if (loses && link && s.model.dimensions.some((d) => d.link === loses)) return t("cad.skEditor.value.error.paramInUse", { name: loses });
        const dims = s.model.dimensions.map((d, i): SkDimension => {
          if (i === dimIndex) {
            if (link) return { kind: d.kind, refs: d.refs, value, link };
            const { link: _unlinked, ...rest } = d; // un número tecleado suelta la ligadura
            void _unlinked;
            return { ...rest, value, ...(param ? { param } : {}) };
          }
          return loses && param && d.link === loses ? { ...d, link: param } : d;
        });
        const next = { ...s.model, dimensions: dims };
        if (!commit(next, { strict: true, what: t(`cad.skEditor.dim.${dims[dimIndex].kind}`) })) return t("cad.skEditor.value.error.conflict");
        setValueBox(null);
        return null;
      }
      if (box.kind === "offset") {
        const ids = [...new Set(selection.map((r) => splitRef(r).id))].filter((id) => entityById(s.model, id));
        if (!ids.length) return t("cad.skEditor.notice.nothingSelected");
        if (!value) return t("cad.skEditor.value.error.negativo");
        addDrawn(offsetEntities(s.model, ids, Math.abs(value), offsetAim.toward ?? undefined));
        setValueBox(null);
        resetTool("select");
        return null;
      }
      if (box.kind === "chamfer") {
        const corner = tool.picks[0];
        const out = corner ? chamferCorner(s.model, corner, value) : null;
        if (!out) return t("cad.skEditor.notice.chamferFailed");
        // Las dos cotas de retroceso: la primera lleva el nombre (o el enlace) y la segunda la sigue.
        const n = out.model.dimensions.length;
        if (param) {
          out.model.dimensions[n - 2] = { ...out.model.dimensions[n - 2], param };
          out.model.dimensions[n - 1] = { ...out.model.dimensions[n - 1], link: param };
        } else if (link) {
          out.model.dimensions[n - 2] = { ...out.model.dimensions[n - 2], link };
          out.model.dimensions[n - 1] = { ...out.model.dimensions[n - 1], link };
        }
        addDrawn(out);
        setValueBox(null);
        resetTool();
        return null;
      }
      if (box.kind === "fillet") {
        const corner = tool.picks[0];
        const out = corner ? filletCorner(s.model, corner, value) : null;
        if (!out) return t("cad.skEditor.notice.filletFailed");
        if (param) out.model.dimensions[out.model.dimensions.length - 1].param = param;
        addDrawn(out);
        setValueBox(null);
        resetTool();
        return null;
      }
      // Valor tecleado al dibujar ⇒ la entidad con su cota (la cota lleva el nombre si se promovió).
      const cur = cursor?.snap.p;
      if (!cur || !tool.pts.length || !(value > 0)) return t("cad.skEditor.value.error.negativo");
      const p0 = tool.pts[0];
      const withDim = (created: { model: SketchModel; ids: string[] }, mk: (ids: string[]) => SkDimension) => {
        if (!created.ids.length) return created;
        const d = mk(created.ids);
        return { ...created, model: { ...created.model, dimensions: [...created.model.dimensions, { ...d, ...(param ? { param } : link ? { link } : {}) }] } };
      };
      let created: { model: SketchModel; ids: string[] } | null = null;
      if (tool.name === "line") {
        const dir: P2 = dist(p0, cur) > 1e-9 ? [(cur[0] - p0[0]) / dist(p0, cur), (cur[1] - p0[1]) / dist(p0, cur)] : [1, 0];
        const end: P2 = [p0[0] + dir[0] * value, p0[1] + dir[1] * value];
        created = withDim(addLine(s.model, p0, end, { snapA: tool.snaps[0], chainFrom: tool.chainFrom }), (ids) => ({ kind: "distance", refs: [`${ids[0]}.start`, `${ids[0]}.end`], value }));
        addDrawn(created);
        setToolState({ name: "line", pts: [end], snaps: [null], chainFrom: created.ids.length ? `${created.ids[0]}.end` : null, picks: [] });
        return null;
      }
      const here: Typed = { value, ...(param ? { param } : link ? { link } : {}) };
      const dir: P2 = dist(p0, cur) > 1e-9 ? [(cur[0] - p0[0]) / dist(p0, cur), (cur[1] - p0[1]) / dist(p0, cur)] : [1, 0];
      const along = (d: number): P2 => [p0[0] + dir[0] * d, p0[1] + dir[1] * d];
      const extraDim = (d: SkDimension | null) => (c: { model: SketchModel; ids: string[] }) =>
        d && c.ids.length ? { ...c, model: { ...c.model, dimensions: [...c.model.dimensions, d] } } : c;
      if (tool.name === "circle") created = withDim(addCircle(s.model, p0, value / 2, { snapC: tool.snaps[0] }), (ids) => ({ kind: "diameter", refs: [ids[0]], value }));
      else if (tool.name === "rect" || tool.name === "rect_center") {
        // Dos cajas seguidas: la primera fija el ancho (el alto sigue al cursor) y la segunda pide el alto.
        const w = tool.typed?.w;
        if (!w) {
          setToolState({ ...tool, typed: { ...tool.typed, w: here } });
          return null;
        }
        const sx = cur[0] >= p0[0] ? 1 : -1;
        const sy = cur[1] >= p0[1] ? 1 : -1;
        const half = tool.name === "rect_center" ? 0.5 : 1;
        const corner: P2 = [p0[0] + sx * w.value * half, p0[1] + sy * value * half];
        const base = tool.name === "rect" ? addRect(s.model, p0, corner, { snapA: tool.snaps[0] }) : addRectCenter(s.model, p0, corner, { snapC: tool.snaps[0] });
        const wDim = (ids: string[]): SkDimension => ({ kind: "distance", refs: [`${ids[0]}.start`, `${ids[0]}.end`], value: w.value, ...tagOf(w) });
        created = withDim(extraDim(base.ids.length ? wDim(base.ids) : null)(base), (ids) => ({ kind: "distance", refs: [`${ids[1]}.start`, `${ids[1]}.end`], value }));
      } else if (tool.name === "rect_3pt") {
        if (tool.pts.length === 1) {
          setToolState({ ...tool, pts: [p0, along(value)], snaps: [tool.snaps[0], null], typed: { ...tool.typed, len: here } });
          return null;
        }
        const [a, b] = tool.pts;
        const u = dist(a, b) > 0 ? [(b[0] - a[0]) / dist(a, b), (b[1] - a[1]) / dist(a, b)] : [1, 0];
        const n: P2 = [-u[1], u[0]];
        const side = (cur[0] - a[0]) * n[0] + (cur[1] - a[1]) * n[1] >= 0 ? 1 : -1;
        const base = addRect3(s.model, a, b, [b[0] + n[0] * side * value, b[1] + n[1] * side * value], { snapA: tool.snaps[0], snapB: tool.snaps[1] });
        const l = tool.typed?.len;
        created = withDim(extraDim(l && base.ids.length ? { kind: "distance", refs: [`${base.ids[0]}.start`, `${base.ids[0]}.end`], value: l.value, ...tagOf(l) } : null)(base), (ids) => ({ kind: "distance", refs: [`${ids[1]}.start`, `${ids[1]}.end`], value }));
      } else if (tool.name === "arc_center") {
        if (tool.pts.length === 1) {
          sweepLast.current = null;
          setArcSweep(0);
          setToolState({ ...tool, pts: [p0, along(value)], snaps: [tool.snaps[0], null], typed: { ...tool.typed, r: here } });
          return null;
        }
        // Ángulo del arco en grados, en el sentido que lleva el cursor (antihorario si no se movió).
        if (!(value > 0 && value < 360)) return t("cad.skEditor.value.error.angle");
        const sweep = (arcSweep < 0 ? -1 : 1) * (value * Math.PI) / 180;
        const base = addArcCenter(s.model, tool.pts[0], tool.pts[1], sweep, { snapC: tool.snaps[0] });
        const r = tool.typed?.r;
        created = extraDim(r && base.ids.length ? { kind: "radius", refs: [base.ids[0]], value: r.value, ...tagOf(r) } : null)(base);
      } else if (tool.name === "ellipse") {
        if (tool.pts.length === 1) {
          setToolState({ ...tool, pts: [p0, along(value)], snaps: [tool.snaps[0], null], typed: { ...tool.typed, major: here } });
          return null;
        }
        const major = dist(tool.pts[0], tool.pts[1]);
        if (value > major * (1 + 1e-9)) return t("cad.skEditor.value.error.minor");
        const base = addEllipse(s.model, tool.pts[0], tool.pts[1], value, { snapC: tool.snaps[0] });
        const mj = tool.typed?.major;
        created = withDim(extraDim(mj && base.ids.length ? { kind: "distance", refs: [`${base.ids[0]}.center`, `${base.ids[0]}.start`], value: mj.value, ...tagOf(mj) } : null)(base), (ids) => ({ kind: "radius", refs: [ids[0]], value }));
      } else if (tool.name === "polygon") {
        const base = addPolygonN(s.model, p0, along(value), poly.sides, { inscribed: poly.inscribed, snapC: tool.snaps[0] });
        created = withDim(base, (ids) => ({ kind: "radius", refs: [ids[ids.length - 1]], value }));
      } else if (tool.name === "pattern_linear" && tool.pts.length === 1) {
        // El paso tecleado fija el segundo punto; luego se pide la cantidad.
        const p1 = along(value);
        setToolState({ ...tool, pts: [p0, p1], snaps: [tool.snaps[0], null], typed: { ...tool.typed, step: here } });
        setOffsetAim((a) => ({ ...a, text: null }));
        setValueBox({ kind: "pattern", label: t("cad.skEditor.value.count"), initial: "3", anchor: p1, error: null });
        return null;
      } else if (tool.name === "slot" && tool.pts.length === 2) {
        created = withDim(addSlot(s.model, tool.pts[0], tool.pts[1], value / 2), (ids) => ({ kind: "radius", refs: [ids.find((id) => id.startsWith("a"))!], value: value / 2 }));
      }
      if (!created) return null;
      addDrawn(created);
      resetTool();
      return null;
    },
    [t, docRef, commit, selection, addDrawn, resetTool, tool, cursor, offsetAim.toward, paramValuesOf, arcSweep, poly],
  );

  const editDimension = useCallback(
    (index: number, anchor: P2) => {
      const s = sessionRef.current;
      const d = s?.model.dimensions[index];
      if (!s || !d) return;
      setValueBox({ kind: "dimension", label: t(`cad.skEditor.dim.${d.kind}`), initial: d.link ? d.link : d.param ? `${d.param} = ${fmt(d.value)}` : fmt(d.value), index, anchor, error: null });
    },
    [t],
  );

  const removeConstraint = useCallback(
    (index: number) => {
      const s = sessionRef.current;
      if (!s) return;
      commit({ ...s.model, constraints: s.model.constraints.filter((_, i) => i !== index) });
    },
    [commit],
  );
  const removeDimension = useCallback(
    (index: number) => {
      const s = sessionRef.current;
      if (!s) return;
      commit({ ...s.model, dimensions: s.model.dimensions.filter((_, i) => i !== index) });
    },
    [commit],
  );

  // ── Curvas (biblioteca NACA, ficheros) ──────────────────────────────────────
  /** Abre el panel: recoloca la curva seleccionada si la hay; si no, inserta una nueva. */
  const openCurves = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    const id = selection.map((r) => splitRef(r).id).find((x) => entityById(s.model, x)?.curve);
    setCurves({ edit: id ? curveAt(s.model, id) : null });
    setPicking(false);
    setNotice(null);
    resetTool("select");
  }, [selection, resetTool]);

  const closeCurves = useCallback(() => {
    setCurves(null);
    setPicking(false);
  }, []);

  /** Inserta (o recoloca, con `group`) la curva; devuelve el texto del error o null. */
  const applyCurve = useCallback(
    (shape: CurveShape, pl: Placement, meta: Omit<CurveMeta, keyof Placement>, group: string | null): string | null => {
      const s = sessionRef.current;
      if (!s || readOnly) return null;
      const next = group ? replaceCurve(s.model, group, shape, pl, meta) : insertCurve(s.model, shape, pl, meta);
      const total = contourPointTotal(sketchContours(next.model).contours);
      if (total > MAX_CONTOUR_POINTS) return t("cad.skCurves.error.tooMany", { n: total, max: MAX_CONTOUR_POINTS });
      commit(next.model);
      setSelection(next.ids);
      closeCurves();
      return null;
    },
    [readOnly, commit, closeCurves, t],
  );

  // ── Finalizar / Cancelar / deshacer ─────────────────────────────────────────
  const contours = useMemo(() => (session ? sketchContours(session.model) : null), [session]);
  const unchanged = session ? sameModel(session.model, session.original) && session.mode === "edit" : false;
  const blockReason = useMemo((): string | null => {
    if (!session || !contours) return null;
    if (unchanged) return null;
    if (session.status.conflicts.length) return t("cad.skEditor.problems.conflict");
    const p = contours.problems.find((x) => BLOCKING.has(x.kind));
    return p ? t(`cad.skEditor.problems.${p.kind}`) : null;
  }, [session, contours, unchanged, t]);

  const finish = useCallback(() => {
    const s = sessionRef.current;
    const shell = shellRef.current;
    if (!s || !shell || !contours) return;
    if (blockReason) {
      setNotice(t("cad.skEditor.cannotFinish", { reason: blockReason }));
      return;
    }
    if (unchanged) {
      shell.finishWith("accept");
      close();
      return;
    }
    const fields = sketchStepFields(s.model, contours.contours, s.status.dof);
    shell.finishWith("accept", (d) => {
      if (s.editStepId) {
        const loc = findStep(d.tree, s.editStepId);
        if (!loc) return d;
        const tree = structuredClone(d.tree);
        const old = tree.bodies[loc.bodyIndex].steps[loc.index];
        tree.bodies[loc.bodyIndex].steps[loc.index] = { ...fields, step_id: old.step_id, enabled: old.enabled ?? true, ...(old.note ? { note: old.note } : {}) } as typeof old;
        // El paso `sketch` es una pieza de optree/1.1: un documento que declara 1.0 se rechazaría.
        tree.optree_schema_version = "1.1";
        return { ...d, tree, selectedStepId: old.step_id };
      }
      const loc = s.wpStepId ? findStep(d.tree, s.wpStepId) : null;
      if (!loc) return d;
      const added = addStep(d, loc.body.name, fields, s.wpStepId);
      return { ...added, tree: { ...added.tree, optree_schema_version: "1.1" } };
    });
    close();
  }, [shellRef, contours, blockReason, unchanged, close, t]);

  const cancel = useCallback(() => {
    setConfirmExit(false);
    shellRef.current?.cancelCurrent();
    close();
  }, [shellRef, close]);

  /**
   * Salir sin guardar pide confirmación si el boceto tiene cambios: un Esc de más (o el botón
   * Cancelar) tiraba todo lo dibujado sin avisar. Sin cambios sale directamente.
   */
  const requestCancel = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    if (sameModel(s.model, s.original)) cancel();
    else setConfirmExit(true);
  }, [cancel]);

  const undo = useCallback(() => {
    const s = sessionRef.current;
    if (!s || !s.history.length) return;
    const prev = s.history[s.history.length - 1];
    put({ ...s, model: prev, status: sketchStatus(prev), history: s.history.slice(0, -1), future: [s.model, ...s.future] });
  }, [put]);
  const redo = useCallback(() => {
    const s = sessionRef.current;
    if (!s || !s.future.length) return;
    const next = s.future[0];
    put({ ...s, model: next, status: sketchStatus(next), history: [...s.history, s.model], future: s.future.slice(1) });
  }, [put]);

  // ── Puente con la carcasa ────────────────────────────────────────────────────
  const actionState = useCallback(
    (action: string): string | null => {
      const s = sessionRef.current;
      if (!s) return "cad.disabled.onlyIn.sketch";
      if (readOnly) return "cad.disabled.readOnly";
      switch (action) {
        case "undo":
          return s.history.length ? null : "cad.disabled.noUndo";
        case "redo":
          return s.future.length ? null : "cad.disabled.noRedo";
        case "delete":
        case "sk.construction":
          return selection.length ? null : "cad.disabled.noSketchSelection";
        case "accept":
        case "cancel":
        case "sk.finish":
        case "sk.cancel":
          return null;
        case "sk.offset":
        case "sk.mirror":
        case "sk.curves":
          return null;
        default:
          return TOOL_OF_ACTION[action] ? null : "cad.disabled.notInClient";
      }
    },
    [readOnly, selection.length],
  );

  const run = useCallback(
    (action: string) => {
      const s = sessionRef.current;
      if (!s) return;
      // Con la confirmación de salida abierta, Esc e Intro la cierran («seguir editando») y el
      // resto de atajos no hace nada: descartar exige pulsar su botón.
      if (confirmExit) {
        if (action === "cancel" || action === "sk.cancel" || action === "accept" || action === "sk.finish") setConfirmExit(false);
        return;
      }
      // Con el panel «Curvas» abierto, Esc lo cierra (primero deja de elegir el punto de inserción).
      if (curves && (action === "cancel" || action === "sk.cancel")) {
        if (picking) setPicking(false);
        else closeCurves();
        return;
      }
      // Intro o Supr con el foco fuera del panel no terminan el boceto ni borran la selección a
      // medias de insertar: se inserta con el botón del panel (o Intro dentro de él).
      if (curves && (action === "accept" || action === "sk.finish" || action === "delete")) return;
      switch (action) {
        case "sk.curves":
          openCurves();
          return;
        case "undo":
          undo();
          return;
        case "redo":
          redo();
          return;
        case "delete": {
          const ids = new Set(selection.map((r) => splitRef(r).id).filter((id) => entityById(s.model, id)));
          if (ids.size) commit(deleteEntities(s.model, ids));
          setSelection([]);
          return;
        }
        case "sk.construction": {
          const ids = new Set(selection.map((r) => splitRef(r).id));
          commit(toggleConstruction(s.model, ids));
          return;
        }
        case "accept":
        case "sk.finish":
          // Intro con una herramienta en curso la termina; sin herramienta, termina el boceto.
          if (!endTool()) finish();
          return;
        case "cancel":
        case "sk.cancel":
          // Esc: suelta un recuadro en curso; termina la herramienta; si no hay, vacía la selección;
          // sólo entonces cancela el boceto.
          if (boxRef.current) {
            setBox(null);
            return;
          }
          if (endTool()) return;
          if (selection.length) {
            setSelection([]);
            return;
          }
          requestCancel();
          return;
        default: {
          const name = TOOL_OF_ACTION[action];
          if (name) setTool(name);
        }
      }
    },
    [undo, redo, selection, commit, endTool, finish, requestCancel, setTool, confirmExit, curves, picking, closeCurves, openCurves, setBox],
  );

  const bridge = useMemo<ShellSketchBridge>(
    () => ({ active: session !== null, actionState, run, editStep, newSketch }),
    [session, actionState, run, editStep, newSketch],
  );

  // Puntos con nombre elegidos ⇒ posiciones (para pintar la selección).
  const selectionPoints = useMemo(
    () => (session ? selection.map((r) => pointOf(session.model, r)).filter((p): p is P2 => !!p) : []),
    [session, selection],
  );

  return {
    session,
    frame,
    bridge,
    tool,
    selection,
    selectionPoints,
    hover,
    cursor,
    valueBox,
    drawValue,
    notice,
    setNotice,
    contours,
    blockReason,
    unchanged,
    onMove,
    onDown,
    onUp,
    endTool,
    submitValue,
    closeValueBox: () => setValueBox(null),
    offsetAim,
    setOffsetText: (text: string) => setOffsetAim((a) => (a.text === text ? a : { ...a, text })),
    poly,
    arcSweep,
    box,
    finishBox,
    editDimension,
    removeConstraint,
    removeDimension,
    finish,
    /** Cancelar desde la interfaz: pide confirmación si hay cambios. */
    cancel: requestCancel,
    confirmExit,
    keepEditing: () => setConfirmExit(false),
    /** Descarta los cambios y sale (lo confirma el diálogo). */
    discard: cancel,
    finishFromConfirm: () => {
      setConfirmExit(false);
      finish();
    },
    setTool,
    dragging: drag !== null,
    // Curvas
    curves,
    openCurves,
    closeCurves,
    applyCurve,
    picking,
    setPicking,
    picked,
  };
}

/** Paso de rejilla «redondo» (1, 2, 5 × 10ⁿ) a partir de un tamaño en mm. */
export function niceStep(mm: number): number {
  if (!(mm > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(mm));
  const m = mm / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

function distToLine(p: P2, a: P2, b: P2): number {
  const l = dist(a, b);
  return l > 0 ? Math.abs(((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l) : dist(p, a);
}

function distToSegment(p: P2, a: P2, b: P2): number {
  const ab: P2 = [b[0] - a[0], b[1] - a[1]];
  const l2 = ab[0] ** 2 + ab[1] ** 2;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2)) : 0;
  return dist(p, [a[0] + ab[0] * t, a[1] + ab[1] * t]);
}

/** Número para la caja de valor (hasta 4 decimales, sin ceros de cola). */
export function fmt(v: number): string {
  return String(Math.round(v * 1e4) / 1e4);
}
