"use client";

// CadEditor (09-15, 09-UI-SPEC §S2/§S2.1/§S2.4/§T; D-149, D-104, D-159, D-161, CAD-16/18/19/21)
// — el editor CAD ligero: cabecera (nombre editable, modo, guardado, deshacer/rehacer), tres
// paneles (árbol 280px · visor flex ≥ 480px · parámetros 320px; por debajo de 1280px pestañas
// «Árbol»/«Parámetros» en una columna) y el slot del panel de script (09-16).
//
// Reglas que este componente encarna:
//   · El documento en memoria es `lib/cadDocument` (puro); aquí sólo vive el estado React y la
//     red. Cada edición pasa por `edit()`, que coalesce pulsaciones consecutivas sobre el mismo
//     campo (una entrada de historia por «ráfaga», no por tecla).
//   · Autoguardado con debounce 1 s y `expected_rev` (`saveCadDraft`): el borrador en disco es
//     la verdad (D-149); un 409 ⇒ `Notice warn` + «Recargar», NUNCA sobrescritura silenciosa
//     (T-09-13). Recargar recupera nombre y pasos y pierde el historial de sesión.
//   · Regeneración incremental: debounce 300 ms, `AbortController` que cancela la petición en
//     vuelo (T-09-08), malla anterior visible bajo el overlay, cámara preservada (`CadViewer`).
//     `failed_step` ⇒ dot `--error` + mensaje ÍNTEGRO bajo la fila, visor con la última malla
//     válida + `Notice err`, pasos siguientes «no ejecutado» (D-104, CAD-19). Timeout/worker
//     caído ⇒ el mensaje literal del backend.
//   · Selector asistido: el conteo y el resaltado se piden al backend (`selectInDraft`) con el
//     árbol truncado ANTES del paso (el worker registra el estado DESPUÉS de cada `__step__`,
//     así que se deshabilitan el paso objetivo y los posteriores del cuerpo y se pregunta por
//     el anterior). Nada se aplica en silencio (D-159 slice base, CAD-17).
//   · Picking 3D (09-18, D-159 slice final, CAD-24): «Seleccionar en el visor» sobre un campo
//     `selector` pide el preview del árbol TRUNCADO antes del paso (la geometría sobre la que
//     el selector se aplica en el script; nonce propio, Pitfall 10) y lo muestra en el visor con
//     `pickMode`; el click ⇒ `translateSelection(face_index, step_id = paso previo)` ⇒ el
//     backend devuelve un selector textual verificado (entra al árbol por `updateStep` como
//     cualquier texto, `Badge ok` «traducido») o `null` con motivo ⇒ `Notice warn` y caída al
//     selector textual. El índice de cara nunca se guarda ni se muestra. Al salir del modo el
//     visor vuelve a la malla completa; Esc cancela. Desde 09-26 (G3) la affordance es
//     PERSISTENTE: `PickingToolbar` encima del visor, derivada de `cadDocument.pickTarget`
//     (puro), con el hint de por qué no está disponible y el CTA «Añadir fillet»; el toggle
//     del panel sigue existiendo y ambos comparten `startPick`.
//   · Un `session_id` por montaje; al desmontar se cierra el worker (`closePreviewSession`)
//     porque el backend no reaping periódico (09-08 diferido).
//   · Sin CadQuery: sólo lectura, `Notice err` fija arriba, visor `degraded` (§T, CAD-21).
//   · Panel de script (09-16, §S2.6, D-146/D-147, CAD-20): `ScriptPane` con el script derivado
//     íntegro y el badge de hash cruzado; `Editar como script libre` ⇒ POST convert-to-script
//     (IRREVERSIBLE: no hay vuelta al árbol en ningún sitio); en modo libre el script se
//     autoguarda a 1 s con `expected_rev` y `Ejecutar script` lo manda al MISMO sandbox del
//     worker por `previewCadDraft(source.kind = "script")` con los parámetros de la cabecera.
//   · Exportar CAD (único CTA electric) ⇒ `ExportCadDialog` con los formatos que declara el worker
//     (§S2.7); Publicar como generador (secundario) ⇒ `PublishGeneratorDialog` con la versión
//     MAJOR sugerida y el registry inmutable (§S2.8, D-149). Ambos leen el borrador EN DISCO, así
//     que quedan deshabilitados mientras hay cambios sin guardar o un paso en error.
//   · Propuestas de QUO (09-19, §S6.1, D-153, CAD-25): el editor sondea `GET /drafts/{id}/proposal`
//     cada 3 s (sólo `active`) y tras cada guardado. Con una propuesta `pending` el árbol pasa a
//     sólo lectura con `<OpTreeDiff/>` superpuesto (diff calculado en el backend); «Aceptar
//     cambios» ⇒ `acceptProposal(rev)` ⇒ el árbol que devuelve el backend entra al documento
//     como UN solo paso de undo (`replaceTree`) + toast; 409 obsoleta ⇒ aviso, nada se aplica;
//     «Rechazar» no toca nada; el preview de la propuesta (opcional) se muestra en el visor con
//     el badge «preview de la propuesta» y NO persiste. Si la card del cockpit aceptó/rechazó
//     antes, el editor converge con el estado de la propuesta (recarga el árbol como un paso).
//   · Sin `setState` síncrono en efectos (React Compiler): los efectos programan temporizadores
//     o `await`s y el estado se escribe desde sus callbacks. Copy por `t` (`cad.editor.*`).

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Activity, ArrowLeft, Box, Code2, Columns2, Download, Droplets, Layers, PackagePlus, PenLine, Redo2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type {
  CadDeviation,
  CadDraft,
  CadWorkplane,
  CadParamSpec,
  CadPreviewResult,
  CadProposal,
  CadSchemaResponse,
  CadSourceSpec,
  OpTree,
} from "@/lib/cadGenerators";
import {
  acceptProposal,
  closePreviewSession,
  convertDraftToScript,
  draftPreviewUrl,
  getCadDraft,
  getCadSchema,
  getDraftProposal,
  parseCadGeneratorRef,
  previewCadDraft,
  previewProposal,
  rejectProposal,
  saveCadDraft,
  selectInDraft,
  translateSelection,
} from "@/lib/cadGenerators";
import {
  addBody,
  addStep,
  createDocument,
  defaultStepFor,
  demoteField,
  derivedParams,
  failureHint,
  findStep,
  hasPreviousStep,
  moveStep,
  opFields,
  paramValues,
  pickTarget,
  promoteField,
  promotedNames,
  redo,
  removeBody,
  removeStep,
  renameParam,
  replaceTree,
  selectStep,
  setParamMeta,
  setParamValue,
  setResultBody,
  setStepEnabled,
  stepsSummary,
  toPatch,
  undo,
  updateStep,
  type CadDocument,
  type CadParamMeta,
} from "@/lib/cadDocument";
import { Badge, Notice, inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import { sketchWires, type SketchWire } from "@/lib/cadSketch";
import { useT } from "@/lib/i18n";
import { useAgentStream } from "@/stores/agentStream";
import { onAgentEvent, type AgentCadDraftChanged } from "@/lib/agent-events";
import type { CadBackendState } from "./BackendStatusBadge";
import { CadViewer, type CadFrameRequest, type CadMeshIndexEntry, type CadViewerHighlight } from "./CadViewer";
import { CategoryTile, OpTreePanel, opLabel, type StepState } from "./OpTreePanel";
import { FloatingPanel } from "./FloatingPanel";
import { QuoSuggestionsPanel } from "./QuoSuggestionsPanel";
import { PickingToolbar } from "./PickingToolbar";
import { ViewerStatus, deriveViewerStatus } from "./ViewerStatus";
import { OpTreeDiff } from "./OpTreeDiff";
import { ParamPanel, type ParamPanelSelectorHelper } from "./ParamPanel";
import { ScriptPane, type ScriptRunState } from "./ScriptPane";
import { ExportCadDialog } from "./ExportCadDialog";
import { SketchDrawDialog, type SketchDrawResult } from "./SketchDrawDialog";
import { contourFromStep, contourStepFields, contourSteps, type Contour, type DrawPlane } from "@/lib/cadDraw";
import { PublishGeneratorDialog } from "./PublishGeneratorDialog";
import { MeshStudio } from "./mesh/MeshStudio";
import { SolidsPanel, solidLabel } from "./SolidsPanel";
import { SolidChip } from "./SolidChip";
import { listFemMaterials } from "@/lib/fem";
import { EMPTY_MATERIALS, normalizeMaterials, solidColors as solidColorsOf, type CadDraftMaterials, type CadSolidInfo, type MaterialLike } from "@/lib/cadMaterials";

/** De dónde nace el borrador abierto — decide el `Notice info` de la cabecera. */
export type CadEditorOpenedFrom =
  | { kind: "generator"; ref: string }
  | { kind: "from_run"; runId: string; candidateId: string }
  | { kind: "from_node"; nodeId: string };

export interface CadEditorProps {
  draftId: string;
  /** Borrador ya leído por `CadStudioView` (evita una segunda lectura); si falta se lee. */
  initialDraft?: CadDraft | null;
  active: boolean;
  backend: CadBackendState;
  openedFrom?: CadEditorOpenedFrom | null;
  onBack: () => void;
  /** Etapa con la que abre el editor (p. ej. `mesh` cuando se pide mallar un borrador). */
  initialStage?: CadEditorStage;
}

/**
 * Etapas del editor: diseñar la pieza, mallarla (CFD o FEM) y simularla (FEM). Mallado y
 * Simulación son el `MeshStudio` embebido sobre ESTE borrador (se exporta su STEP al mallar).
 */
export type CadEditorStage = "design" | "mesh" | "solve";

const SAVE_DEBOUNCE_MS = 1000;
const REGEN_DEBOUNCE_MS = 300;
const SELECT_DEBOUNCE_MS = 400;
/** Sondeo de propuestas de QUO sobre el borrador abierto (09-19). */
const PROPOSAL_POLL_MS = 3000;
/** Ventana de coalescencia de ediciones sobre el mismo campo (una entrada de historia por ráfaga). */
const COALESCE_MS = 800;
/** Ancho por debajo del cual los paneles flotantes nacen plegados (09-28; antes, pestañas). */
const NARROW_QUERY = "(max-width: 1279px)";
/** Pestañas de la barra (09-28): visor a pantalla completa · código · mixta. */
type EditorView = "viewer" | "code" | "split";
const NO_SKETCHES: SketchWire[] = [];
function narrowInitial(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(NARROW_QUERY).matches : false;
}
/** `SourceSpec` exige `script` no vacío; con `kind="optree"` el backend lo RECOMPILA e ignora éste. */
const SOURCE_SCRIPT_PLACEHOLDER = "# derived from the tree — recompiled by the backend";

let schemaPromise: Promise<CadSchemaResponse | null> | null = null;
/** `GET /cad-generators/schema` una vez por sesión de la app (el catálogo no cambia en caliente). */
function loadSchema(): Promise<CadSchemaResponse | null> {
  if (!schemaPromise) {
    schemaPromise = getCadSchema().then((s) => {
      if (!s) schemaPromise = null; // reintenta en la próxima apertura si falló
      return s;
    });
  }
  return schemaPromise;
}

function newSessionId(): string {
  const c = typeof crypto !== "undefined" ? crypto : null;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function treeJson(tree: OpTree): string {
  return JSON.stringify(tree);
}

function errorMessage(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (typeof err === "object") {
    const e = err as { message?: unknown; code?: unknown };
    if (typeof e.message === "string") return e.message;
    if (typeof e.code === "string") return e.code;
  }
  return String(err);
}

/** `source.optree.bodies.0.steps.2.extrude.distance` → step_id, para atribuir un 422 al paso. */
function stepIdFromPath(tree: OpTree, campo: string | undefined): string | null {
  const m = campo?.match(/bodies\.(\d+)\.steps\.(\d+)/);
  if (!m) return null;
  return tree.bodies[Number(m[1])]?.steps[Number(m[2])]?.step_id ?? null;
}

/** Árbol truncado ANTES de `stepId` (el paso y los posteriores de su cuerpo deshabilitados) + paso anterior. */
function selectionSource(tree: OpTree, stepId: string): { tree: OpTree; prevStepId: string } | null {
  const loc = findStep(tree, stepId);
  if (!loc) return null;
  let prev: string | null = null;
  for (let i = loc.index - 1; i >= 0; i--) {
    if (loc.body.steps[i].enabled !== false) {
      prev = loc.body.steps[i].step_id;
      break;
    }
  }
  if (!prev) return null;
  const copy: OpTree = JSON.parse(treeJson(tree));
  const steps = copy.bodies[loc.bodyIndex].steps;
  for (let i = loc.index; i < steps.length; i++) steps[i].enabled = false;
  return { tree: copy, prevStepId: prev };
}

/** Estado del picking 3D (09-18): el preview truncado sobre el que se clica. */
interface PickState {
  stepId: string;
  field: string;
  prevStepId: string;
  /** Árbol truncado ANTES del paso (la misma fuente que se manda a `translateSelection`). */
  tree: OpTree;
  nonce: string | null;
  url: string | null;
  meshIndexUrl: string | null;
  workplanes: CadWorkplane[];
  loading: boolean;
}

interface PickResult {
  stepId: string | null;
  field: string | null;
  translated: boolean;
  notice: string | null;
}

const EMPTY_PICK_RESULT: PickResult = { stepId: null, field: null, translated: false, notice: null };

const displayStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-display)",
  fontSize: "14px",
  fontWeight: 600,
  color: "var(--ink-primary)",
  letterSpacing: "0.04em",
  lineHeight: 1.15,
  margin: 0,
};

const ghostButtonClass =
  "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};
const iconButtonClass =
  "flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
// Textos de la barra que se ocultan (queda el icono, con title y aria-label) cuando la barra
// no cabe: primero vistas, selección, extraer y publicar; luego etapas y exportar.
const TOOLBAR_LABEL_WIDE = "@max-[112rem]:hidden";
const TOOLBAR_LABEL_NARROW = "@max-[76rem]:hidden";
/** Pausa tras teclear un parámetro del script antes de regenerar la geometría. */
const PARAM_RUN_DEBOUNCE_MS = 600;

type SaveState = "saved" | "saving" | "conflict" | "error";

const EMPTY_RUN: ScriptRunState = { running: false, elapsedS: 0, error: null, stderr: null };

/** Valores por defecto de la cabecera declarativa del script (`draft.params`). */
function headerDefaults(params: CadParamSpec[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of params) out[p.nombre] = p.default;
  return out;
}

/**
 * Modo libre (§S2.6): el panel derecho muestra SÓLO el bloque «Parámetros del generador» leído
 * de la cabecera declarativa del script (`draft.params`, que el backend recompila al guardar),
 * con valores editables para ejecutar. Nombres/rangos no se editan aquí: manda la cabecera.
 */
function HeaderParamsBlock({
  params,
  values,
  readOnly,
  onChange,
}: {
  params: CadParamSpec[];
  values: Record<string, number>;
  readOnly: boolean;
  onChange: (nombre: string, value: number) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}>{t("cad.params.generatorTitle")}</span>
        {params.length > 0 ? <Badge tone="dim">{t("cad.tree.paramChip", { k: params.length })}</Badge> : null}
      </div>
      <Notice tone="warn">{t("cad.tree.freeModeNotice")}</Notice>
      {params.length === 0 ? (
        <Notice tone="info">{t("cad.params.empty")}</Notice>
      ) : (
        <div className="flex flex-col gap-3">
          {params.map((p) => {
            const id = `header-param-${p.nombre}`;
            const v = values[p.nombre] ?? p.default;
            const bad = (typeof p.min === "number" && v < p.min) || (typeof p.max === "number" && v > p.max);
            return (
              <div key={p.nombre} className="flex flex-col gap-1">
                <label htmlFor={id} style={labelStyle}>
                  {p.nombre} [{p.unidad}]
                  {p.requerido === false ? "" : ` · ${t("cad.params.required")}`}
                </label>
                <input
                  id={id}
                  type="number"
                  value={v}
                  readOnly={readOnly}
                  min={p.min ?? undefined}
                  max={p.max ?? undefined}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) onChange(p.nombre, n);
                  }}
                  className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  style={{ ...inputStyle, padding: "6px 10px", borderColor: bad ? "var(--error)" : undefined }}
                />
                {bad ? (
                  <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--error)" }}>
                    {t("cad.common.outOfRange", { lo: p.min ?? "−∞", hi: p.max ?? "∞", unit: p.unidad })}
                  </span>
                ) : p.min == null && p.max == null ? (
                  <Badge tone="warn">{t("cad.params.noRange")}</Badge>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface RegenResult {
  nonce: string | null;
  url: string | null;
  meshIndexUrl: string | null;
  workplanes: CadWorkplane[];
  triangles: number | null;
  toleranceMm: number | null;
  /** Árbol con el que se regeneró (para detectar pasos obsoletos). */
  tree: OpTree | null;
  failedStep: string | null;
  stepErrors: Record<string, string>;
  /** Mensaje para el visor (`Notice err`): detenido en el paso n, timeout, worker, 422. */
  notice: string | null;
  /** Ids de pasos registrados por el worker en la última ejecución. */
  ran: Set<string>;
  /** 09-25 (G4): `step_id → status` geométrico del worker (`CadStepStatus`: sketch/empty/noop/invalid/ok). */
  stepStatus: Record<string, string>;
  /** 09-25 (G4): deviations estructuradas del worker (`solido_invalido`/`solido_vacio`/`operacion_sin_efecto`). */
  deviations: CadDeviation[];
  /** Inventario de sólidos del último preview correcto (lista de sólidos y materiales). */
  solids: CadSolidInfo[];
}

/** `steps[].status` del worker como mapa por paso (`ok` si el worker no lo informó). */
function stepStatusOf(steps: CadPreviewResult["steps"]): Record<string, string> {
  return Object.fromEntries(steps.map((s) => [s.step_id, String(s.status ?? "ok")]));
}

const EMPTY_REGEN: RegenResult = {
  nonce: null,
  url: null,
  meshIndexUrl: null,
  workplanes: [],
  triangles: null,
  toleranceMm: null,
  tree: null,
  failedStep: null,
  stepErrors: {},
  notice: null,
  ran: new Set(),
  stepStatus: {},
  deviations: [],
  solids: [],
};

/** Inventario del preview tal como llega (filas con índice y clave). */
function solidsOf(v: CadPreviewResult): CadSolidInfo[] {
  return Array.isArray(v.solids) ? v.solids.filter((x) => x && typeof x.index === "number" && typeof x.key === "string") : [];
}

const NO_SOLID_KEYS: ReadonlySet<string> = new Set();
const NO_LABELS: Record<string, string> = {};

/** `solid_labels` del borrador saneado (sólo pares texto → texto no vacío). */
function normalizeLabels(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return NO_LABELS;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === "string" && v.trim()) out[k] = v;
  return out;
}

/** Instantánea estable de lo que guarda el panel de sólidos (patch del borrador). */
function solidMetaJson(materials: CadDraftMaterials, labels: Record<string, string>): string {
  return JSON.stringify({ materials, solid_labels: labels });
}

export function CadEditor({
  draftId,
  initialDraft = null,
  active,
  backend,
  openedFrom = null,
  onBack,
  initialStage = "design",
}: CadEditorProps) {
  const t = useT();

  // ── Estado principal ────────────────────────────────────────────────────────
  const [draft, setDraft] = useState<CadDraft | null>(initialDraft);
  const [draftMissing, setDraftMissing] = useState(false);
  const [doc, setDoc] = useState<CadDocument>(() =>
    createDocument(initialDraft?.optree ?? initialDraft?.optree_frozen ?? null),
  );
  const [schema, setSchema] = useState<CadSchemaResponse | null | undefined>(undefined);
  const [sessionId] = useState(newSessionId);

  const revRef = useRef<number>(initialDraft?.rev ?? 0);
  // WR-01 (09-24): PUT en vuelo. Los dos efectos de autoguardado dependen de `saved.state`;
  // sin este ref, `setSaved(saving)` re-ejecutaba el efecto, que (con `currentJson !== savedJson`
  // todavía) programaba OTRO temporizador con el MISMO `revRef.current`; si el primer PUT tardaba
  // más que el debounce, el segundo salía con el `rev` obsoleto y el backend devolvía un 409
  // `conflicto_revision` fabricado por el propio editor, que lo congelaba en «otra pestaña guardó
  // antes». El ref se escribe SÓLO dentro del temporizador y del `.then` (nunca en render), se
  // pone a true ANTES de `setSaved(saving)` y a false ANTES del `setSaved` final para que, si el
  // árbol cambió durante el PUT, el efecto vuelva a programar ya con el `rev` actualizado. Es
  // el MISMO ref para el árbol y el script libre: nunca hay dos PUT en vuelo aunque cambie el modo.
  const saveInFlight = useRef(false);
  const docRef = useRef(doc);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  // Guardado: `savedJson` = último árbol confirmado en disco; `editSeq`/`savedSeq` = contador
  // de ediciones para «sin guardar — {n} cambios».
  const [savedJson, setSavedJson] = useState<string>(() => treeJson(doc.tree));
  const [editSeq, setEditSeq] = useState(0);
  const [saved, setSaved] = useState<{ state: SaveState; seq: number; at: number | null; error: string | null }>({
    state: "saved",
    seq: 0,
    at: null,
    error: null,
  });
  const editSeqRef = useRef(0);
  const [clock, setClock] = useState(() => Date.now());

  // Regeneración.
  const [regen, setRegen] = useState<RegenResult>(EMPTY_REGEN);
  const [running, setRunning] = useState<{ startedAt: number } | null>(null);
  const [elapsedS, setElapsedS] = useState(0);
  const regenCtrl = useRef<AbortController | null>(null);
  const regenSeq = useRef(0);
  const lastRegenJson = useRef<string | null>(null);

  // Selector asistido.
  const [highlight, setHighlight] = useState<CadViewerHighlight | null>(null);
  const [selector, setSelector] = useState<Omit<ParamPanelSelectorHelper, "onSelectorChange">>({
    stepId: null,
    field: null,
    count: null,
    kind: null,
    error: null,
    checking: false,
  });
  const selectCtrl = useRef<AbortController | null>(null);
  const selectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectSeq = useRef(0);

  // Picking 3D (09-18).
  const [pick, setPick] = useState<PickState | null>(null);
  const [pickResult, setPickResult] = useState<PickResult>(EMPTY_PICK_RESULT);
  const pickRef = useRef<PickState | null>(null);
  useEffect(() => {
    pickRef.current = pick;
  }, [pick]);
  const pickCtrl = useRef<AbortController | null>(null);
  const pickSeq = useRef(0);

  // Cabecera y layout.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(NARROW_QUERY).matches : false,
  );
  // 09-28: pestaña de la barra y paneles flotantes (en pantallas estrechas nacen plegados).
  const [view, setView] = useState<EditorView>("viewer");
  const [stage, setStageState] = useState<CadEditorStage>(initialStage);
  // `MeshStudio` se monta la primera vez que se entra en Mallado/Simulación y sigue montado
  // (oculto) al volver a Diseño: la configuración, la malla y los resultados no se pierden.
  const [meshMounted, setMeshMounted] = useState(initialStage !== "design");
  const setStage = useCallback((next: CadEditorStage) => {
    setStageState(next);
    if (next !== "design") setMeshMounted(true);
  }, []);
  // «Extraer fluido» (CFD nativo, fase 5): abre Mallado en la pantalla «Extraer volumen de fluido».
  const [extractSignal, setExtractSignal] = useState(0);
  const [treeOpen, setTreeOpen] = useState<boolean>(() => !narrowInitial());
  const [paramsOpen, setParamsOpen] = useState<boolean>(() => !narrowInitial());
  const [quoOpen, setQuoOpen] = useState(false);
  const lastEdit = useRef<{ key: string; at: number } | null>(null);

  // Panel de script (09-16): hash del último árbol compilado en disco, texto libre en edición,
  // último texto libre confirmado, parámetros de la cabecera y estado de la ejecución.
  const [savedHash, setSavedHash] = useState<string | null>(initialDraft?.script_sha256 ?? null);
  // Leído por el aviso «QUO cambió el borrador» para no regenerar si el script es el mismo.
  const savedHashRef = useRef<string | null>(savedHash);
  useEffect(() => {
    savedHashRef.current = savedHash;
  }, [savedHash]);
  const [freeScript, setFreeScript] = useState<string | null>(null);
  const [scriptSaved, setScriptSaved] = useState<string | null>(null);
  const [headerParams, setHeaderParams] = useState<Record<string, number>>(() => headerDefaults(initialDraft?.params ?? []));
  /** El ingeniero cambió un parámetro de la cabecera (no la carga del borrador): dispara la regeneración. */
  const paramsTouched = useRef(false);
  const [scriptRun, setScriptRun] = useState<ScriptRunState>(EMPTY_RUN);
  const scriptCtrl = useRef<AbortController | null>(null);
  const scriptSeq = useRef(0);

  // Diálogos de export / publicación (09-16, §S2.7/§S2.8).
  const [exportOpen, setExportOpen] = useState(false);
  // Caras del DXF elegidas sobre el preview completo; sólo valen para el `nonce` en que se eligieron.
  const [dxfPick, setDxfPick] = useState<{ nonce: string | null; faces: CadMeshIndexEntry[]; active: boolean; notice: string | null }>({
    nonce: null,
    faces: [],
    active: false,
    notice: null,
  });
  // Dibujo libre con líneas: nuevo (stepId null) o edición de una polilínea.
  const [draw, setDraw] = useState<{ stepId: string | null; initial: { contour: Contour; plane: DrawPlane | null } | null } | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);

  // Propuesta de QUO sobre el borrador abierto (09-19, D-153): última conocida (cualquier
  // estado), petición en vuelo, error, preview opcional del árbol propuesto (no persiste).
  const [proposal, setProposal] = useState<CadProposal | null>(null);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState<string | null>(null);
  // ── Sólidos: pestaña del panel izquierdo, materiales (guardados en el borrador), visibilidad ──
  const [leftTab, setLeftTab] = useState<"tree" | "solids">("tree");
  const [materials, setMaterials] = useState<CadDraftMaterials>(EMPTY_MATERIALS);
  /** Nombres visibles por clave de sólido (`solid_labels` del borrador). */
  const [labels, setLabels] = useState<Record<string, string>>(NO_LABELS);
  /** Último `{materials, solid_labels}` guardado (JSON): el guardado corto compara contra él. */
  const [materialsSaved, setMaterialsSaved] = useState<string>(solidMetaJson(EMPTY_MATERIALS, NO_LABELS));
  /** Aislar el sólido destacado (los demás, en fantasma) y petición de encuadre del visor. */
  const [isolate, setIsolate] = useState(false);
  const [frameRequest, setFrameRequest] = useState<CadFrameRequest | null>(null);
  const [materialsError, setMaterialsError] = useState<string | null>(null);
  const [materialLib, setMaterialLib] = useState<MaterialLike[] | null>(null);
  const [materialLibError, setMaterialLibError] = useState(false);
  /** Ocultos y destacado por CLAVE de sólido: sobreviven a una regeneración que reordena. */
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(NO_SOLID_KEYS);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [proposalPreview, setProposalPreview] = useState<{ proposalId: string; url: string | null; meshIndexUrl: string | null; workplanes: CadWorkplane[]; loading: boolean } | null>(null);
  const proposalCtrl = useRef<AbortController | null>(null);
  const proposalSeq = useRef(0);
  /** Propuestas ya convergidas en este montaje (aceptadas/rechazadas aquí o desde el cockpit). */
  const handledProposals = useRef<Set<string>>(new Set());
  const [proposalTick, setProposalTick] = useState(0);

  const freeMode = draft?.mode === "script";
  const degraded = !backend.loading && !backend.available;
  const pendingProposal = proposal !== null && proposal.status === "pending" && !freeMode ? proposal : null;
  const readOnly = degraded || freeMode || draft === null || pendingProposal !== null;
  const catalog = useMemo(() => schema?.catalog ?? [], [schema]);
  const currentJson = useMemo(() => treeJson(doc.tree), [doc.tree]);
  const rows = useMemo(() => stepsSummary(doc, schema ?? null), [doc, schema]);
  const selectorTemplates = useMemo(() => {
    const extra = schema?.optree_schema?.["x-cad-selectors"];
    return Array.isArray(extra) && extra.every((s) => typeof s === "string") ? (extra as string[]) : undefined;
  }, [schema]);

  // ── Carga: schema (cacheado) y borrador (si no vino resuelto) ─────────────────
  useEffect(() => {
    let alive = true;
    void loadSchema().then((s) => {
      if (alive) setSchema(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  const applyDraft = useCallback((next: CadDraft) => {
    revRef.current = next.rev;
    const nextDoc = createDocument(next.optree ?? next.optree_frozen ?? null);
    lastEdit.current = null;
    setSavedJson(treeJson(nextDoc.tree));
    setSavedHash(next.script_sha256 ?? null);
    setFreeScript(null);
    setScriptSaved(null);
    setHeaderParams(headerDefaults(next.params ?? []));
    paramsTouched.current = false; // los valores por defecto del borrador no son una edición
    setDraft(next);
    setDoc(nextDoc);
    setSaved({ state: "saved", seq: editSeqRef.current, at: Date.now(), error: null });
    const mats = normalizeMaterials(next.materials);
    const names = normalizeLabels(next.solid_labels);
    setMaterials(mats);
    setLabels(names);
    setMaterialsSaved(solidMetaJson(mats, names));
    setMaterialsError(null);
  }, []);

  const reload = useCallback(() => {
    void getCadDraft(draftId).then((d) => {
      if (d) applyDraft(d);
      else setDraftMissing(true);
    });
  }, [draftId, applyDraft]);

  useEffect(() => {
    if (initialDraft) return;
    let alive = true;
    void getCadDraft(draftId).then((d) => {
      if (!alive) return;
      if (d) applyDraft(d);
      else setDraftMissing(true);
    });
    return () => {
      alive = false;
    };
  }, [draftId, initialDraft, applyDraft]);

  // ── Layout responsive ───────────────────────────────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = (e: MediaQueryListEvent) => setNarrow(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // ── Ediciones (coalescencia + contador) ─────────────────────────────────────
  const edit = useCallback((key: string | null, fn: (d: CadDocument) => CadDocument): boolean => {
    const before = docRef.current;
    let next: CadDocument;
    try {
      next = fn(before);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return false;
    }
    if (next === before) return true;
    const now = Date.now();
    if (key && lastEdit.current && lastEdit.current.key === key && now - lastEdit.current.at < COALESCE_MS && next.history.length > before.history.length) {
      // Misma ráfaga sobre el mismo campo: no se apila otra entrada de historia.
      next = { ...next, history: before.history };
    }
    lastEdit.current = key ? { key, at: now } : null;
    setActionError(null);
    setDoc(next);
    if (next.tree !== before.tree) {
      editSeqRef.current += 1;
      setEditSeq(editSeqRef.current);
    }
    return true;
  }, []);

  /** Devuelve la clave de error (para que los paneles la traduzcan) o null si aplicó. */
  const tryEdit = useCallback(
    (fn: (d: CadDocument) => CadDocument): string | null => {
      try {
        const before = docRef.current;
        const next = fn(before);
        if (next === before) return null;
        lastEdit.current = null;
        setDoc(next);
        setActionError(null);
        if (next.tree !== before.tree) {
          editSeqRef.current += 1;
          setEditSeq(editSeqRef.current);
        }
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    },
    [],
  );

  // ── Autoguardado (debounce 1 s, expected_rev; WR-01: nunca con un PUT en vuelo) ──────────
  useEffect(() => {
    if (!draft || draftMissing) return;
    if (currentJson === savedJson) return;
    if (saved.state === "conflict" || saved.state === "saving" || saveInFlight.current) return;
    const seqAtSchedule = editSeqRef.current;
    const timer = setTimeout(() => {
      saveInFlight.current = true;
      setSaved((s) => ({ ...s, state: "saving" }));
      void saveCadDraft(draftId, toPatch(docRef.current), revRef.current).then((out) => {
        // El ref cae ANTES de cualquier `setSaved`: el efecto que ese setState dispara ya ve el
        // `rev` nuevo y sólo reprograma si el árbol cambió durante el PUT (WR-01).
        saveInFlight.current = false;
        if ("ok" in out) {
          revRef.current = out.value.rev;
          setSavedJson(currentJson);
          setSavedHash(out.value.script_sha256 ?? null);
          setDraft(out.value);
          setSaved({ state: "saved", seq: seqAtSchedule, at: Date.now(), error: null });
          setProposalTick((n) => n + 1); // una propuesta calculada sobre la rev anterior es obsoleta
          return;
        }
        if ("conflict" in out) {
          setSaved((s) => ({ ...s, state: "conflict", error: null }));
          return;
        }
        const message = "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
        setSaved((s) => ({ ...s, state: "error", error: message }));
      });
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [currentJson, savedJson, draft, draftId, draftMissing, saved.state]);

  // ── Librería de materiales (la del solver FEM, SI): una vez por editor ─────────────────
  useEffect(() => {
    let alive = true;
    void listFemMaterials()
      .then((lib) => {
        if (!alive) return;
        setMaterialLib(lib);
        setMaterialLibError(lib.length === 0);
      })
      .catch(() => {
        if (!alive) return;
        setMaterialLib([]);
        setMaterialLibError(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // ── Materiales por sólido: guardado corto con expected_rev (WR-01: un solo PUT en vuelo) ──
  const materialsJson = solidMetaJson(materials, labels);
  useEffect(() => {
    if (!draft || draftMissing || materialsJson === materialsSaved) return;
    if (saved.state === "conflict" || saved.state === "saving" || saveInFlight.current) return;
    const snapshot = materialsJson;
    const timer = setTimeout(() => {
      saveInFlight.current = true;
      setSaved((st) => ({ ...st, state: "saving" }));
      void saveCadDraft(draftId, JSON.parse(snapshot) as { materials: CadDraftMaterials; solid_labels: Record<string, string> }, revRef.current).then((out) => {
        saveInFlight.current = false;
        if ("ok" in out) {
          revRef.current = out.value.rev;
          setMaterialsSaved(snapshot);
          setMaterialsError(null);
          setDraft(out.value);
          setSaved((st) => ({ ...st, state: "saved", at: Date.now(), error: null }));
          return;
        }
        if ("conflict" in out) {
          setSaved((st) => ({ ...st, state: "conflict", error: null }));
          return;
        }
        const message = "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
        setMaterialsError(message);
        // No se reintenta en bucle: se da por «guardado» el intento fallido y el error queda visible.
        setMaterialsSaved(snapshot);
        setSaved((st) => ({ ...st, state: "saved" }));
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [materialsJson, materialsSaved, draft, draftId, draftMissing, saved.state]);

  // Colores, ocultos y destacado por ÍNDICE para el visor (memo: el visor rehace la sección
  // y el color por vértice cuando cambian, no en cada render del editor).
  const viewerSolidColors = useMemo(() => solidColorsOf(regen.solids, materials, materialLib), [regen.solids, materials, materialLib]);
  const viewerHidden = useMemo(
    () => new Set(regen.solids.filter((x) => hiddenKeys.has(x.key)).map((x) => x.index)),
    [regen.solids, hiddenKeys],
  );
  const viewerFocus = useMemo(() => regen.solids.find((x) => x.key === focusKey)?.index ?? null, [regen.solids, focusKey]);
  const viewerSolidNames = useMemo(() => {
    const out: string[] = [];
    for (const x of regen.solids) out[x.index] = solidLabel(t, x, labels);
    return out;
  }, [regen.solids, labels, t]);

  // ── Script libre: autoguardado 1 s con expected_rev (D-147: sólo `{script}` en modo script) ──
  const scriptDirty = freeMode && freeScript !== null && freeScript !== (scriptSaved ?? draft?.script ?? "");
  useEffect(() => {
    if (!draft || draftMissing || !freeMode || freeScript === null) return;
    if (freeScript === (scriptSaved ?? draft.script)) return;
    // WR-01: mismo ref que el efecto del árbol — un solo PUT en vuelo aunque cambie el modo.
    if (saved.state === "conflict" || saved.state === "saving" || saveInFlight.current) return;
    const text = freeScript;
    const timer = setTimeout(() => {
      saveInFlight.current = true;
      setSaved((s) => ({ ...s, state: "saving" }));
      void saveCadDraft(draftId, { script: text }, revRef.current).then((out) => {
        saveInFlight.current = false;
        if ("ok" in out) {
          revRef.current = out.value.rev;
          setScriptSaved(text);
          setDraft(out.value);
          setHeaderParams((prev) => {
            const next = headerDefaults(out.value.params ?? []);
            for (const k of Object.keys(next)) if (k in prev) next[k] = prev[k];
            return next;
          });
          setSaved({ state: "saved", seq: editSeqRef.current, at: Date.now(), error: null });
          return;
        }
        if ("conflict" in out) {
          setSaved((s) => ({ ...s, state: "conflict", error: null }));
          return;
        }
        const message = "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
        setSaved((s) => ({ ...s, state: "error", error: message }));
      });
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [freeScript, scriptSaved, draft, draftId, draftMissing, freeMode, saved.state]);

  // Reloj de «guardado hace {t}» (10 s) — sólo mientras hay algo guardado que fechar.
  useEffect(() => {
    if (saved.state !== "saved" || saved.at === null) return;
    const id = setInterval(() => setClock(Date.now()), 10_000);
    return () => clearInterval(id);
  }, [saved.state, saved.at]);

  // ── Regeneración (debounce 300 ms, AbortController) ─────────────────────────
  const canRegen = active && !!draft && draft.mode === "optree" && !degraded && !backend.loading;

  const runSelect = useCallback(
    (stepId: string, field: string, value: string, immediate = false) => {
      if (selectTimer.current) clearTimeout(selectTimer.current);
      const go = () => {
        selectTimer.current = null;
        const d = docRef.current;
        const src = selectionSource(d.tree, stepId);
        const seq = ++selectSeq.current;
        selectCtrl.current?.abort();
        if (!src || !value.trim()) {
          setSelector({ stepId, field, count: null, kind: null, error: null, checking: false });
          setHighlight(null);
          return;
        }
        const ctrl = new AbortController();
        selectCtrl.current = ctrl;
        setSelector({ stepId, field, count: null, kind: null, error: null, checking: true });
        const source: CadSourceSpec = { kind: "optree", optree: src.tree, script: SOURCE_SCRIPT_PLACEHOLDER };
        void selectInDraft(
          { draft_id: draftId, session_id: sessionId, source, params: {}, step_id: src.prevStepId, selector: value.trim(), nonce: regen.nonce },
          ctrl.signal,
        ).then((out) => {
          if (seq !== selectSeq.current) return;
          if ("aborted" in out) return;
          if ("ok" in out) {
            const v = out.value;
            setSelector({ stepId, field, count: v.count, kind: v.kind, error: v.error ? errorMessage(v.error) : null, checking: false });
            setHighlight(v.count > 0 ? { faces: v.faces ?? [], edges: v.edges ?? [] } : null);
            return;
          }
          const message =
            "unavailable" in out
              ? out.unavailable.reason
              : "errors" in out
                ? out.errors.map((e) => e.mensaje).join(" · ")
                : out.error;
          setSelector({ stepId, field, count: null, kind: null, error: message, checking: false });
          setHighlight(null);
        });
      };
      if (immediate) go();
      else selectTimer.current = setTimeout(go, SELECT_DEBOUNCE_MS);
    },
    [draftId, sessionId, regen.nonce],
  );
  const runSelectRef = useRef(runSelect);
  useEffect(() => {
    runSelectRef.current = runSelect;
  }, [runSelect]);
  const selectorRef = useRef(selector);
  useEffect(() => {
    selectorRef.current = selector;
  }, [selector]);

  useEffect(() => {
    if (!canRegen) return;
    if (currentJson === lastRegenJson.current) return;
    const timer = setTimeout(() => {
      regenCtrl.current?.abort();
      const ctrl = new AbortController();
      regenCtrl.current = ctrl;
      const seq = ++regenSeq.current;
      const tree: OpTree = JSON.parse(currentJson);
      const d = docRef.current;
      lastRegenJson.current = currentJson;
      setRunning({ startedAt: Date.now() });
      setElapsedS(0);
      const source: CadSourceSpec = { kind: "optree", optree: tree, script: SOURCE_SCRIPT_PLACEHOLDER };
      void previewCadDraft(
        { draft_id: draftId, session_id: sessionId, source, params: paramValues(d) },
        ctrl.signal,
      ).then((out) => {
        if (seq !== regenSeq.current) return; // llegó otra regeneración después
        if ("aborted" in out) return;
        setRunning(null);
        const labels = new Map(stepsSummary({ ...d, tree }, schema ?? null).map((r) => [r.step_id, r]));
        if ("ok" in out) {
          const v: CadPreviewResult = out.value;
          const ran = new Set(v.steps.map((s) => s.step_id));
          const preview = v.preview && typeof v.preview === "object" ? (v.preview as { triangles?: unknown }) : null;
          const triangles = preview && typeof preview.triangles === "number" ? preview.triangles : null;
          const tol = v.tolerances?.linear_mm ?? null;
          if (v.status !== "error") {
            setRegen({
              nonce: v.nonce,
              url: v.stl_name ? draftPreviewUrl(draftId, v.nonce, v.stl_name) : null,
              meshIndexUrl: v.mesh_index_name ? draftPreviewUrl(draftId, v.nonce, v.mesh_index_name) : null,
              workplanes: v.workplanes ?? [],
              triangles,
              toleranceMm: tol,
              tree,
              failedStep: null,
              stepErrors: {},
              notice: null,
              ran,
              stepStatus: stepStatusOf(v.steps),
              deviations: v.deviations ?? [],
              solids: solidsOf(v),
            });
            // El resaltado del selector se recalcula sobre la malla nueva.
            const sel = selectorRef.current;
            if (sel.stepId && sel.field) {
              const step = findStep(docRef.current.tree, sel.stepId)?.step;
              const value = step ? String(step[sel.field] ?? "") : "";
              if (value) runSelectRef.current(sel.stepId, sel.field, value, true);
            }
            return;
          }
          const failed = v.failed_step ?? null;
          const message = errorMessage(v.error) || t("cad.editor.unknownError");
          const code = v.error && typeof v.error === "object" && typeof v.error.code === "string" ? v.error.code : "";
          if (failed && labels.has(failed)) {
            const row = labels.get(failed)!;
            const label = opLabel(t, row.label_key, row.op);
            // 09-27: «BRep_API: command not done» en fillet/chamfer/shell no explica nada por sí
            // solo (radio que no cabe, aristas de costura); la pista va detrás del mensaje íntegro.
            const hintKey = failureHint(row.op, message);
            const stepError = hintKey ? `${t("cad.editor.stepFailed", { label, message })}
${t(hintKey)}` : t("cad.editor.stepFailed", { label, message });
            setRegen((r) => ({
              ...r,
              nonce: v.nonce,
              workplanes: v.workplanes ?? [],
              tree,
              failedStep: failed,
              stepErrors: { [failed]: stepError },
              notice:
                row.n > 1
                  ? t("cad.editor.stoppedAt", { n: row.n, label, prev: row.n - 1 })
                  : t("cad.editor.stoppedAtFirst", { n: row.n, label }),
              ran,
              // Los pasos anteriores al fallo tienen estado válido: se conservan.
              stepStatus: stepStatusOf(v.steps),
              deviations: v.deviations ?? [],
            }));
            return;
          }
          const isTimeout = code === "preview_worker_died" && /no respondi/i.test(message);
          const lastN = ran.size > 0 ? ran.size : 1;
          setRegen((r) => ({
            ...r,
            nonce: v.nonce,
            workplanes: v.workplanes ?? [],
            tree,
            failedStep: null,
            stepErrors: {},
            notice: isTimeout
              ? t("cad.editor.timeout", { t: message.match(/\d+\s*s/)?.[0] ?? "900 s", n: lastN })
              : t("cad.editor.regenError", { code: code || "error", message }),
            ran,
            stepStatus: stepStatusOf(v.steps),
            deviations: v.deviations ?? [],
          }));
          return;
        }
        if ("unavailable" in out) {
          setRegen((r) => ({ ...r, tree, notice: out.unavailable.reason, failedStep: null, stepErrors: {}, stepStatus: {}, deviations: [] }));
          return;
        }
        if ("errors" in out) {
          // 422 del árbol: se atribuye al paso cuando la ruta lo permite.
          const stepErrors: Record<string, string> = {};
          const rest: string[] = [];
          for (const e of out.errors) {
            const sid = stepIdFromPath(tree, e.campo);
            if (sid) {
              const row = labels.get(sid);
              const label = row ? opLabel(t, row.label_key, row.op) : sid;
              stepErrors[sid] = t("cad.editor.stepFailed", { label, message: e.mensaje });
            } else rest.push(e.mensaje);
          }
          const firstFailed = Object.keys(stepErrors)[0] ?? null;
          setRegen((r) => ({
            ...r,
            tree,
            failedStep: firstFailed,
            stepErrors,
            notice: rest.length ? t("cad.editor.regenFailed", { message: rest.join(" · ") }) : firstFailed ? t("cad.editor.regenFailed", { message: stepErrors[firstFailed] }) : null,
            stepStatus: {},
            deviations: [],
          }));
          return;
        }
        setRegen((r) => ({ ...r, tree, notice: t("cad.editor.regenFailed", { message: out.error }), failedStep: null, stepErrors: {}, stepStatus: {}, deviations: [] }));
      });
    }, REGEN_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [canRegen, currentJson, draftId, sessionId, schema, t]);

  // Cronómetro de la regeneración (badge «{t} s — pieza compleja», D-107).
  useEffect(() => {
    if (!running) return;
    const startedAt = running.startedAt;
    const id = setInterval(() => setElapsedS(Math.round((Date.now() - startedAt) / 1000)), 500);
    return () => clearInterval(id);
  }, [running]);

  // Cierre de la sesión de preview al desmontar (el backend no reaping periódico, 09-08).
  useEffect(() => {
    return () => {
      regenCtrl.current?.abort();
      selectCtrl.current?.abort();
      scriptCtrl.current?.abort();
      pickCtrl.current?.abort();
      proposalCtrl.current?.abort();
      if (selectTimer.current) clearTimeout(selectTimer.current);
      void closePreviewSession(sessionId);
    };
  }, [sessionId]);

  // ── Script libre (09-16, D-147/CAD-20) ──────────────────────────────────────
  /** Árbol → script libre. IRREVERSIBLE: no existe el camino inverso (ni aquí ni en el backend). */
  const convertToFree = useCallback(async () => {
    const out = await convertDraftToScript(draftId, revRef.current);
    if ("ok" in out) {
      regenCtrl.current?.abort();
      applyDraft(out.value);
      setScriptRun(EMPTY_RUN);
      return;
    }
    if ("conflict" in out) {
      setSaved((s) => ({ ...s, state: "conflict", error: null }));
      return;
    }
    const message = "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
    setScriptRun({ running: false, elapsedS: 0, error: t("cad.script.convertFailed", { error: message }), stderr: null });
  }, [draftId, applyDraft, t]);

  const onScriptChange = useCallback((text: string) => {
    setFreeScript(text);
  }, []);

  /** Ejecuta el script libre en el sandbox del worker (nunca en el navegador, T-09-03). */
  const runScript = useCallback(() => {
    if (!draft || draft.mode !== "script" || degraded) return;
    const text = freeScript ?? draft.script;
    if (!text.trim()) return;
    scriptCtrl.current?.abort();
    const ctrl = new AbortController();
    scriptCtrl.current = ctrl;
    const seq = ++scriptSeq.current;
    setRunning({ startedAt: Date.now() });
    setElapsedS(0);
    setScriptRun({ running: true, elapsedS: 0, error: null, stderr: null });
    const source: CadSourceSpec = { kind: "script", script: text };
    void previewCadDraft({ draft_id: draftId, session_id: sessionId, source, params: headerParams }, ctrl.signal).then((out) => {
      if (seq !== scriptSeq.current) return;
      if ("aborted" in out) return;
      setRunning(null);
      if ("ok" in out) {
        const v = out.value;
        if (v.status !== "error") {
          const preview = v.preview && typeof v.preview === "object" ? (v.preview as { triangles?: unknown }) : null;
          setRegen({
            nonce: v.nonce,
            url: v.stl_name ? draftPreviewUrl(draftId, v.nonce, v.stl_name) : null,
            meshIndexUrl: v.mesh_index_name ? draftPreviewUrl(draftId, v.nonce, v.mesh_index_name) : null,
            workplanes: v.workplanes ?? [],
            triangles: preview && typeof preview.triangles === "number" ? preview.triangles : null,
            toleranceMm: v.tolerances?.linear_mm ?? null,
            tree: null,
            failedStep: null,
            stepErrors: {},
            notice: null,
            ran: new Set(v.steps.map((s) => s.step_id)),
            stepStatus: stepStatusOf(v.steps),
            deviations: v.deviations ?? [],
            solids: solidsOf(v),
          });
          setScriptRun(EMPTY_RUN);
          return;
        }
        setRegen((r) => ({ ...r, workplanes: v.workplanes ?? [] }));
        // Error del sandbox / de OCCT / del worker: código + mensaje + stderr ÍNTEGROS (§S2.6).
        const err = v.error && typeof v.error === "object" ? v.error : null;
        const code = err && typeof err.code === "string" ? err.code : "error";
        const message = errorMessage(v.error) || t("cad.editor.unknownError");
        const stderr = err && typeof err.stderr_tail === "string" && err.stderr_tail ? err.stderr_tail : null;
        setScriptRun({ running: false, elapsedS: 0, error: t("cad.script.runFailed", { code, message }), stderr });
        return;
      }
      const message =
        "unavailable" in out ? out.unavailable.reason : "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
      setScriptRun({ running: false, elapsedS: 0, error: message, stderr: null });
    });
  }, [draft, degraded, freeScript, draftId, sessionId, headerParams, t]);

  // Al abrir un borrador en modo script libre se genera la geometría sin pulsar «Ejecutar script»
  // (en modo árbol ya se regenera sola). Una vez por borrador; el temporizador evita el setState
  // síncrono en el efecto.
  const autoRanDraft = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !draft || draft.mode !== "script" || degraded || backend.loading) return;
    if (autoRanDraft.current === draftId) return;
    if (!(freeScript ?? draft.script).trim()) return;
    const timer = setTimeout(() => {
      autoRanDraft.current = draftId;
      runScript();
    }, 0);
    return () => clearTimeout(timer);
  }, [active, draft, draftId, degraded, backend.loading, freeScript, runScript]);

  // Cambiar un parámetro en modo script regenera la geometría sola, como en modo árbol, tras una
  // pausa al teclear (cada ejecución nueva aborta la anterior). Con un valor fuera de rango no se
  // lanza: el campo ya lo marca en rojo. `runScript` va por ref para que editar el CÓDIGO no
  // dispare ejecuciones: eso sigue siendo «Ejecutar script».
  const runScriptRef = useRef(runScript);
  const paramSpecsRef = useRef(draft?.params ?? []);
  useEffect(() => {
    runScriptRef.current = runScript;
    paramSpecsRef.current = draft?.params ?? [];
  }, [runScript, draft]);
  useEffect(() => {
    if (!paramsTouched.current || !active || degraded) return;
    const fuera = paramSpecsRef.current.some((p) => {
      const v = headerParams[p.nombre] ?? p.default;
      return (typeof p.min === "number" && v < p.min) || (typeof p.max === "number" && v > p.max);
    });
    if (fuera) return;
    const timer = setTimeout(() => runScriptRef.current(), PARAM_RUN_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [headerParams, active, degraded]);

  // QUO guardó un script nuevo en ESTE borrador (`cad_script_edit` aprobado desde el drawer, el
  // cockpit o el panel): se recarga y se vuelve a generar la geometría. Con cambios locales sin
  // guardar no se pisan: se marca el conflicto de rev y el ingeniero decide con «Recargar».
  const unsavedRef = useRef(false);
  useEffect(
    () =>
      onAgentEvent<AgentCadDraftChanged>("cad:draftChanged", ({ draftId: changed, rev }) => {
        if (changed !== draftId || (rev !== null && rev <= revRef.current)) return;
        if (unsavedRef.current) {
          setSaved((s) => ({ ...s, state: "conflict", error: null }));
          return;
        }
        void getCadDraft(draftId).then((d) => {
          if (!d) return;
          // Script nuevo ⇒ el efecto de arriba regenera la geometría. Si sólo cambiaron nombres
          // o materiales de los sólidos (`cad_solids_update`), la malla vigente sigue valiendo.
          if (d.script_sha256 !== savedHashRef.current) autoRanDraft.current = null;
          applyDraft(d);
        });
      }),
    [draftId, applyDraft],
  );

  // ── Propuestas de QUO (09-19, D-153, CAD-25) ────────────────────────────────
  const canPollProposals = active && !!draft && draft.mode === "optree" && !draftMissing;
  useEffect(() => {
    if (!canPollProposals) return;
    let alive = true;
    const tick = () => {
      void getDraftProposal(draftId).then((p) => {
        if (alive) setProposal(p);
      });
    };
    tick();
    const id = setInterval(tick, PROPOSAL_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [canPollProposals, draftId, proposalTick]);

  const refreshProposal = useCallback(() => setProposalTick((n) => n + 1), []);

  /**
   * 09-28: la decisión del editor también RESUELVE la confirmación HITL que `cad_optree_edit`
   * dejó pendiente en el agente. Sin esto la tool sigue pausada (el drawer se queda en
   * «pensando…» y la card del cockpit viva) aunque el borrador ya cambió. Se manda por el WS
   * único (`sendConfirmation`, con el session_id); al reanudar, el backend ve la propuesta ya
   * resuelta y devuelve `resolved_in: "editor"` sin aplicar nada dos veces. Sólo se toca la
   * confirmación cuyo payload apunta a ESTA propuesta.
   */
  const resolveAgentConfirmation = useCallback((proposalId: string, approved: boolean) => {
    const st = useAgentStream.getState();
    const pc = st.pendingConfirmation;
    if (!pc || pc.status !== "pending" || pc.tool !== "cad_optree_edit") return;
    if (pc.payload?.proposal_id !== proposalId) return;
    st.sendConfirmation(pc.id, approved);
  }, []);

  /** El árbol aceptado (ya aplicado en disco por el backend) entra como UN solo paso de undo. */
  const applyAcceptedDraft = useCallback(
    (next: CadDraft) => {
      if (!next.optree) return;
      revRef.current = next.rev;
      const nextDoc = replaceTree(docRef.current, next.optree);
      lastEdit.current = null;
      setDoc(nextDoc);
      setSavedJson(treeJson(nextDoc.tree));
      setSavedHash(next.script_sha256 ?? null);
      setDraft(next);
      setSaved({ state: "saved", seq: editSeqRef.current, at: Date.now(), error: null });
      proposalCtrl.current?.abort();
      proposalSeq.current += 1;
      setProposalPreview(null);
      toast.success(t("cad.diff.appliedToast"));
    },
    [t],
  );

  // Convergencia: si la card del cockpit (u otra pestaña) aceptó la propuesta, el borrador en
  // disco ya cambió — se recarga como un paso de undo; rechazada/reemplazada ⇒ nada que hacer.
  useEffect(() => {
    if (!proposal || proposal.status === "pending") return;
    if (handledProposals.current.has(proposal.proposal_id)) return;
    handledProposals.current.add(proposal.proposal_id);
    if (proposal.status === "accepted" && proposal.applied_rev != null && proposal.applied_rev > revRef.current) {
      void getCadDraft(draftId).then((d) => {
        if (d && d.optree) applyAcceptedDraft(d);
      });
    }
  }, [proposal, draftId, applyAcceptedDraft]);

  const onAcceptProposal = useCallback(() => {
    const p = pendingProposal;
    if (!p || proposalBusy) return;
    setProposalBusy(true);
    setProposalError(null);
    void acceptProposal(draftId, p.proposal_id, revRef.current).then((out) => {
      setProposalBusy(false);
      if ("ok" in out) {
        handledProposals.current.add(p.proposal_id);
        resolveAgentConfirmation(p.proposal_id, true);
        applyAcceptedDraft(out.value);
        setProposal((cur) => (cur && cur.proposal_id === p.proposal_id ? { ...cur, status: "accepted", applied_rev: out.value.rev } : cur));
        return;
      }
      if ("stale" in out) {
        if (out.errors.some((e) => e.regla === "conflicto_revision")) setSaved((s) => ({ ...s, state: "conflict", error: null }));
        else setProposalError(t("cad.diff.staleError"));
        refreshProposal();
        return;
      }
      if ("resolved" in out) {
        // El cockpit (u otra pestaña) decidió antes: se converge con el estado en disco.
        refreshProposal();
        return;
      }
      setProposalError("errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error);
    });
  }, [pendingProposal, proposalBusy, draftId, applyAcceptedDraft, refreshProposal, resolveAgentConfirmation, t]);

  const onRejectProposal = useCallback(() => {
    const p = pendingProposal;
    if (!p || proposalBusy) return;
    setProposalBusy(true);
    setProposalError(null);
    void rejectProposal(draftId, p.proposal_id).then((out) => {
      setProposalBusy(false);
      if ("ok" in out || "resolved" in out) {
        handledProposals.current.add(p.proposal_id);
        resolveAgentConfirmation(p.proposal_id, false);
        proposalCtrl.current?.abort();
        proposalSeq.current += 1;
        setProposalPreview(null);
        if ("ok" in out) setProposal(out.value);
        refreshProposal();
        return;
      }
      setProposalError("errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error);
    });
  }, [pendingProposal, proposalBusy, draftId, refreshProposal, resolveAgentConfirmation]);

  /** Preview del árbol PROPUESTO en el visor (no persiste; el mismo botón lo quita). */
  const onPreviewProposal = useCallback(() => {
    const p = pendingProposal;
    if (!p || degraded) return;
    if (proposalPreview && proposalPreview.proposalId === p.proposal_id) {
      proposalCtrl.current?.abort();
      proposalSeq.current += 1;
      setProposalPreview(null);
      return;
    }
    proposalCtrl.current?.abort();
    const ctrl = new AbortController();
    proposalCtrl.current = ctrl;
    const seq = ++proposalSeq.current;
    setProposalError(null);
    setProposalPreview({ proposalId: p.proposal_id, url: null, meshIndexUrl: null, workplanes: [], loading: true });
    void previewProposal(draftId, p.proposal_id, sessionId, ctrl.signal).then((out) => {
      if (seq !== proposalSeq.current) return;
      if ("aborted" in out) return;
      if ("ok" in out && out.value.status !== "error" && out.value.stl_name) {
        const v = out.value;
        const stlName = v.stl_name as string;
        setProposalPreview({
          proposalId: p.proposal_id,
          url: draftPreviewUrl(draftId, v.nonce, stlName),
          meshIndexUrl: v.mesh_index_name ? draftPreviewUrl(draftId, v.nonce, v.mesh_index_name) : null,
          workplanes: v.workplanes ?? [],
          loading: false,
        });
        return;
      }
      const message =
        "ok" in out
          ? errorMessage(out.value.error) || t("cad.editor.unknownError")
          : "unavailable" in out
            ? out.unavailable.reason
            : "errors" in out
              ? out.errors.map((e) => e.mensaje).join(" · ")
              : out.error;
      setProposalError(t("cad.diff.previewFailed", { message }));
      setProposalPreview(null);
    });
  }, [pendingProposal, degraded, proposalPreview, draftId, sessionId, t]);

  // ── Deshacer / rehacer (botones + Ctrl+Z / Ctrl+Shift+Z fuera de Monaco e inputs) ───
  const doUndo = useCallback(() => edit(null, undo), [edit]);
  const doRedo = useCallback(() => edit(null, redo), [edit]);
  useEffect(() => {
    if (!active || readOnly || stage !== "design") return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const el = document.activeElement as HTMLElement | null;
      if (el) {
        if (el.closest(".monaco-editor")) return;
        const tag = el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable) return;
      }
      e.preventDefault();
      if (key === "y" || e.shiftKey) doRedo();
      else doUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, readOnly, stage, doUndo, doRedo]);

  // ── Estados por paso (dot del árbol) ────────────────────────────────────────
  const staleIds = useMemo(() => {
    const out = new Set<string>();
    const prev = new Map<string, string>();
    if (regen.tree) for (const b of regen.tree.bodies) for (const s of b.steps) prev.set(s.step_id, JSON.stringify(s));
    for (const b of doc.tree.bodies)
      for (const s of b.steps) if (prev.get(s.step_id) !== JSON.stringify(s)) out.add(s.step_id);
    return out;
  }, [doc.tree, regen.tree]);

  const stepStates = useMemo(() => {
    const states: Record<string, StepState> = {};
    const failedN = regen.failedStep ? rows.find((r) => r.step_id === regen.failedStep)?.n ?? null : null;
    for (const r of rows) {
      if (!r.enabled) states[r.step_id] = "disabled";
      else if (regen.failedStep === r.step_id) states[r.step_id] = "failed";
      else if (failedN !== null && r.n > failedN) states[r.step_id] = "disabled";
      else if (staleIds.has(r.step_id) || regen.tree === null) states[r.step_id] = running ? "running" : "stale";
      else states[r.step_id] = "ok";
    }
    return states;
  }, [rows, regen.failedStep, regen.tree, staleIds, running]);

  const hasFailedStep = regen.failedStep !== null;
  const isStale = regen.tree !== null && staleIds.size > 0 && !running;

  // 09-25 (G4): deviations del worker agrupadas por paso (línea bajo la fila del árbol).
  const stepDeviations = useMemo(() => {
    const out: Record<string, CadDeviation[]> = {};
    for (const dev of regen.deviations) {
      const sid = typeof dev.step_id === "string" ? dev.step_id : "";
      if (!sid) continue;
      (out[sid] ??= []).push(dev);
    }
    return out;
  }, [regen.deviations]);

  // 09-25 (G4): estado explicativo del visor (boceto sin volumen, sólido vacío/sin efecto/
  // inválido) derivado del ÚLTIMO paso ejecutado; nunca compite con `regen.notice`.
  const viewerStatus = useMemo(
    () =>
      deriveViewerStatus({
        url: regen.url,
        triangles: regen.triangles,
        notice: regen.notice,
        regenerating: running !== null,
        failedStep: regen.failedStep,
        stepStatus: regen.stepStatus,
        order: rows.map((r) => r.step_id),
      }),
    [regen.url, regen.triangles, regen.notice, regen.failedStep, regen.stepStatus, running, rows],
  );

  // ── Handlers de los paneles ─────────────────────────────────────────────────
  const onAdd = useCallback(
    (op: string, afterStepId: string | null, bodyName: string) => {
      edit(null, (d) => addStep(d, bodyName, defaultStepFor(schema, op, d.tree, bodyName), afterStepId));
    },
    [edit, schema],
  );
  const onAddBody = useCallback(() => {
    edit(null, (d) => {
      const used = new Set(d.tree.bodies.map((b) => b.name));
      for (const n of promotedNames(d.tree)) used.add(n);
      let n = d.tree.bodies.length + 1;
      let name = t("cad.editor.bodyDefaultName", { n });
      while (used.has(name)) name = t("cad.editor.bodyDefaultName", { n: ++n });
      return addBody(d, name);
    });
  }, [edit, t]);
  // Dibujo libre: un cuerpo con `workplane` + `polyline` + `extrude`/`revolve` en UNA entrada de historia.
  // Si el cuerpo resultado sólo tiene planos de trabajo (documento recién creado), se rellena ése.
  const onDrawCreate = useCallback(
    (r: SketchDrawResult) => {
      const ok = edit(null, (d) => {
        const [wp, ...rest] = contourSteps(r.plane, r.contour, r.operation);
        const target = d.tree.bodies.find((b) => b.name === d.tree.result_body);
        let work = d;
        let name: string;
        if (target && target.steps.every((s) => s.op === "workplane")) {
          name = target.name;
          const tree = structuredClone(d.tree);
          tree.bodies.find((b) => b.name === name)!.steps = [];
          work = replaceTree(d, tree);
        } else {
          const used = new Set(d.tree.bodies.map((b) => b.name));
          for (const n of promotedNames(d.tree)) used.add(n);
          let n = d.tree.bodies.length + 1;
          name = t("cad.editor.bodyDefaultName", { n });
          while (used.has(name)) name = t("cad.editor.bodyDefaultName", { n: ++n });
          work = addBody(work, name);
          const tree = structuredClone(work.tree);
          tree.bodies.find((b) => b.name === name)!.steps = [];
          work = replaceTree(work, tree);
        }
        let after: string | null = null;
        let sketchId: string | null = null;
        for (const step of [wp, ...rest]) {
          work = addStep(work, name, step, after);
          after = work.selectedStepId;
          if (step.op === "polyline") sketchId = after;
        }
        if (r.makeResult) work = setResultBody(work, name);
        return selectStep(replaceTree(d, work.tree), sketchId);
      });
      if (ok) setDraw(null);
    },
    [edit, t],
  );
  const onEditDrawing = useCallback((stepId: string) => {
    const loc = findStep(docRef.current.tree, stepId);
    const contour = loc ? contourFromStep(loc.step as unknown as Record<string, unknown>) : null;
    if (!loc || !contour) return;
    const steps = loc.body.steps.slice(0, loc.index).reverse();
    const wp = steps.find((s) => s.op === "workplane");
    const plane = wp && ["XZ", "XY", "YZ"].includes(String(wp.plane)) ? (wp.plane as DrawPlane) : null;
    setDraw({ stepId, initial: { contour, plane } });
  }, []);
  // 09-26 (G3, CAD-24): objetivo del picking derivado del documento — una sola verdad para la
  // barra persistente sobre el visor y el toggle del panel (`canPick`).
  const target = useMemo(() => pickTarget(doc, schema ?? null), [doc, schema]);
  const onAddFillet = useCallback(() => {
    const d = docRef.current;
    const loc = d.selectedStepId ? findStep(d.tree, d.selectedStepId) : null;
    const body = loc?.body.name ?? d.tree.bodies[0]?.name;
    if (!body) return;
    // `addStep` deja seleccionado el paso nuevo ⇒ la barra pasa a `ready` sin más.
    onAdd("fillet", loc?.step.step_id ?? null, body);
  }, [onAdd]);
  // ── Picking 3D (09-18, D-159 slice final) ───────────────────────────────────
  const cancelPick = useCallback(() => {
    pickSeq.current += 1;
    pickCtrl.current?.abort();
    setPick(null);
  }, []);

  const startPick = useCallback(
    (stepId: string, field: string) => {
      const current = pickRef.current;
      if (current && current.stepId === stepId && current.field === field) {
        cancelPick();
        return;
      }
      const d = docRef.current;
      const src = selectionSource(d.tree, stepId);
      if (!src) return;
      pickCtrl.current?.abort();
      const ctrl = new AbortController();
      pickCtrl.current = ctrl;
      const seq = ++pickSeq.current;
      setPick({ stepId, field, prevStepId: src.prevStepId, tree: src.tree, nonce: null, url: null, meshIndexUrl: null, workplanes: [], loading: true });
      setPickResult({ stepId, field, translated: false, notice: null });
      // Preview del árbol truncado ANTES del paso: es la geometría sobre la que el selector se
      // aplica en el script, así que los índices de cara del click y los del worker coinciden.
      const source: CadSourceSpec = { kind: "optree", optree: src.tree, script: SOURCE_SCRIPT_PLACEHOLDER };
      void previewCadDraft(
        { draft_id: draftId, session_id: sessionId, source, params: paramValues(d) },
        ctrl.signal,
      ).then((out) => {
        if (seq !== pickSeq.current) return;
        if ("aborted" in out) return;
        if ("ok" in out && out.value.status !== "error" && out.value.stl_name) {
          const v = out.value;
          setPick((p) =>
            p && p.stepId === stepId && p.field === field
              ? {
                  ...p,
                  nonce: v.nonce,
                  url: draftPreviewUrl(draftId, v.nonce, v.stl_name as string),
                  meshIndexUrl: v.mesh_index_name ? draftPreviewUrl(draftId, v.nonce, v.mesh_index_name) : null,
                  workplanes: v.workplanes ?? [],
                  loading: false,
                }
              : p,
          );
          return;
        }
        const message =
          "ok" in out
            ? errorMessage(out.value.error) || t("cad.editor.unknownError")
            : "unavailable" in out
              ? out.unavailable.reason
              : "errors" in out
                ? out.errors.map((e) => e.mensaje).join(" · ")
                : out.error;
        setPickResult({ stepId, field, translated: false, notice: message });
        setPick(null);
      });
    },
    [cancelPick, draftId, sessionId, t],
  );

  const onPick = useCallback(
    (faceIndex: number) => {
      const p = pickRef.current;
      if (!p || !p.url || p.loading) return;
      const { stepId, field } = p;
      pickCtrl.current?.abort();
      const ctrl = new AbortController();
      pickCtrl.current = ctrl;
      const seq = ++pickSeq.current;
      setPick({ ...p, loading: true });
      const source: CadSourceSpec = { kind: "optree", optree: p.tree, script: SOURCE_SCRIPT_PLACEHOLDER };
      void translateSelection(
        {
          draft_id: draftId,
          session_id: sessionId,
          source,
          params: paramValues(docRef.current),
          step_id: p.prevStepId,
          face_index: faceIndex,
          nonce: p.nonce,
        },
        ctrl.signal,
      ).then((out) => {
        if (seq !== pickSeq.current) return;
        if ("aborted" in out) return;
        if ("ok" in out && out.value.selector) {
          const selector = out.value.selector;
          // El selector traducido entra al árbol como cualquier texto (nunca el índice).
          edit(`${stepId}:${field}`, (d) => updateStep(d, stepId, { [field]: selector }));
          runSelectRef.current(stepId, field, selector, true);
          setPickResult({ stepId, field, translated: true, notice: null });
        } else {
          const message =
            "ok" in out
              ? t("cad.picking.noTranslation")
              : "unavailable" in out
                ? out.unavailable.reason
                : "errors" in out
                  ? out.errors.map((e) => e.mensaje).join(" · ")
                  : out.error;
          setPickResult({ stepId, field, translated: false, notice: message });
        }
        // Un click confirma: se sale del modo y el visor vuelve a la malla completa.
        setPick(null);
      });
    },
    [draftId, sessionId, edit, t],
  );

  // Esc cancela el modo de picking.
  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelPick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick, cancelPick]);

  const canPick = useCallback((stepId: string) => hasPreviousStep(doc.tree, stepId), [doc.tree]);

  // ── Caras del DXF (export): selección múltiple en el visor ───────────────────
  const dxfFaces = useMemo(() => (dxfPick.nonce !== null && dxfPick.nonce === regen.nonce ? dxfPick.faces : []), [dxfPick, regen.nonce]);
  // Los índices de cara son los del preview del árbol entero: sin preview al día no hay qué pinchar.
  const dxfPickable = regen.url !== null && regen.meshIndexUrl !== null && regen.nonce !== null && !isStale && running === null;
  const startDxfPick = useCallback(() => {
    cancelPick();
    if (view === "code") setView("split");
    setDxfPick((p) => ({ nonce: regen.nonce, faces: p.nonce === regen.nonce ? p.faces : [], active: true, notice: null }));
  }, [cancelPick, view, regen.nonce]);
  const finishDxfPick = useCallback(() => setDxfPick((p) => ({ ...p, active: false, notice: null })), []);
  const onDxfPick = useCallback(
    (faceIndex: number, entry: CadMeshIndexEntry | null) => {
      if (!entry) return;
      if (entry.geom !== "PLANE") {
        setDxfPick((p) => ({ ...p, notice: t("cad.export.dxfNotPlanar", { geom: entry.geom ?? "?" }) }));
        return;
      }
      setDxfPick((p) => {
        // Si el preview se regeneró mientras tanto, lo elegido antes ya no indexa estas caras.
        const faces = p.nonce === regen.nonce ? p.faces : [];
        return {
          ...p,
          nonce: regen.nonce,
          notice: null,
          faces: faces.some((f) => f.face === faceIndex) ? faces.filter((f) => f.face !== faceIndex) : [...faces, entry],
        };
      });
    },
    [t, regen.nonce],
  );
  // Esc termina la selección (vuelve al diálogo con lo elegido).
  useEffect(() => {
    if (!dxfPick.active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finishDxfPick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dxfPick.active, finishDxfPick]);
  const dxfPicking = dxfPick.active && exportOpen;
  const dxfHighlight = useMemo<CadViewerHighlight>(() => ({ faces: dxfFaces.map((f) => f.face), edges: [] }), [dxfFaces]);

  const onSelect = useCallback(
    (stepId: string) => {
      edit(null, (d) => selectStep(d, stepId));
      cancelPick();
      setPickResult(EMPTY_PICK_RESULT);
      // Al seleccionar un paso con selector, el visor resalta lo que captura (UI-SPEC §S2.2).
      const step = findStep(docRef.current.tree, stepId)?.step;
      const selField = step ? opFields(schema, step.op).find((f) => f.type === "selector") : null;
      if (step && selField && typeof step[selField.name] === "string" && (step[selField.name] as string).trim()) {
        runSelect(stepId, selField.name, step[selField.name] as string, true);
      } else {
        if (selectTimer.current) clearTimeout(selectTimer.current);
        selectCtrl.current?.abort();
        selectSeq.current += 1;
        setSelector({ stepId: null, field: null, count: null, kind: null, error: null, checking: false });
        setHighlight(null);
      }
      if (narrow) {
        setTreeOpen(false);
        setParamsOpen(true);
      }
    },
    [edit, schema, runSelect, narrow, cancelPick],
  );

  const selectorHelper: ParamPanelSelectorHelper = useMemo(
    () => ({
      ...selector,
      onSelectorChange: (stepId, field, value) => {
        // Editar a mano invalida el badge «traducido» y el aviso del picking.
        setPickResult((r) => (r.translated || r.notice ? { stepId, field, translated: false, notice: null } : r));
        runSelect(stepId, field, value);
      },
      picking: {
        stepId: pick?.stepId ?? null,
        field: pick?.field ?? null,
        loading: pick?.loading ?? false,
        translated: pickResult.translated,
        notice: pickResult.notice,
        canPick,
        onToggle: startPick,
      },
    }),
    [selector, runSelect, pick, pickResult, canPick, startPick],
  );

  const commitName = () => {
    if (!draft || nameDraft === null) return;
    const name = nameDraft.trim();
    setNameDraft(null);
    if (!name || name === draft.name) return;
    setSaved((s) => ({ ...s, state: "saving" }));
    void saveCadDraft(draftId, { name }, revRef.current).then((out) => {
      if ("ok" in out) {
        revRef.current = out.value.rev;
        setDraft(out.value);
        setSaved((s) => ({ ...s, state: "saved", at: Date.now(), error: null }));
      } else if ("conflict" in out) setSaved((s) => ({ ...s, state: "conflict" }));
      else setSaved((s) => ({ ...s, state: "error", error: "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error }));
    });
  };

  // ── Copy derivado ───────────────────────────────────────────────────────────
  const dirtyCount = Math.max(0, editSeq - saved.seq);
  const treeDirty = currentJson !== savedJson;
  const saveLabel = (() => {
    if (saved.state === "saving") return t("cad.editor.saving");
    if (saved.state === "conflict" || saved.state === "error") return t("cad.editor.unsaved", { n: Math.max(dirtyCount, 1) });
    if (scriptDirty) return t("cad.editor.unsaved", { n: Math.max(dirtyCount, 1) });
    if (dirtyCount > 0 && treeDirty) return t("cad.editor.unsaved", { n: dirtyCount });
    if (saved.at === null) return t("cad.editor.savedNow");
    const secs = Math.max(0, Math.round((clock - saved.at) / 1000));
    if (secs < 5) return t("cad.editor.savedNow");
    if (secs < 60) return t("cad.editor.savedAgo", { t: `${secs} s` });
    if (secs < 3600) return t("cad.editor.savedAgo", { t: `${Math.round(secs / 60)} min` });
    return t("cad.editor.savedAgo", { t: `${Math.round(secs / 3600)} h` });
  })();
  const saveWarn = saved.state === "conflict" || saved.state === "error" || scriptDirty || (dirtyCount > 0 && treeDirty);

  const fromNotice = openedFrom
    ? openedFrom.kind === "generator"
      ? (() => {
          const parsed = parseCadGeneratorRef(openedFrom.ref);
          return t("cad.home.openedCopyNotice", { name: parsed?.name ?? openedFrom.ref, version: parsed?.version ?? "—" });
        })()
      : openedFrom.kind === "from_run"
        ? t("cad.fromRun.openInCadNotice", { id: openedFrom.runId.slice(0, 12), i: openedFrom.candidateId })
        : t("cad.studio.fromNodeNotice", { node: openedFrom.nodeId })
    : null;

  const unsaved = treeDirty || scriptDirty || saved.state === "saving" || saved.state === "conflict" || saved.state === "error";
  useEffect(() => {
    unsavedRef.current = unsaved;
  }, [unsaved]);
  const disabledTitle = degraded
    ? t("cad.degraded.disabledTitle", { reason: backend.reason ?? t("cad.backend.unavailable") })
    : hasFailedStep
      ? t("cad.editor.stepInErrorTitle")
      : unsaved
        ? t("cad.editor.unsavedTitle")
        : null;
  const actionsDisabled = degraded || hasFailedStep || unsaved || backend.loading;
  const declaredOutputs = ["step", "stl", ...["dxf", "svg"].filter((f) => backend.capabilities.map((c) => c.toLowerCase()).includes(f))];
  const publishParams = useMemo(
    () => (draft?.mode === "script" ? (draft.params ?? []) : derivedParams(doc, schema ?? null)),
    [draft, doc, schema],
  );

  /** Tras publicar el backend sube `rev` y marca `published_as`: se relee el borrador sin tocar el documento. */
  const onPublished = useCallback(() => {
    setPublishOpen(false);
    void getCadDraft(draftId).then((d) => {
      if (!d) return;
      revRef.current = d.rev;
      setDraft(d);
    });
  }, [draftId]);

  // 09-28: wires de los bocetos del árbol para el visor (puro: `cadSketch`). Con el preview del
  // picking o de una propuesta el árbol mostrado es OTRO, así que no se superponen.
  const sketches = useMemo(
    () =>
      sketchWires({
        tree: doc.tree,
        rows,
        workplanes: regen.workplanes,
        stepStatus: regen.stepStatus,
        selectedStepId: doc.selectedStepId,
      }),
    [doc.tree, rows, regen.workplanes, regen.stepStatus, doc.selectedStepId],
  );

  // ── Render ──────────────────────────────────────────────────────────────────
  if (draftMissing) {
    return (
      <div className="flex h-full flex-col gap-6 overflow-y-auto p-6">
        <button type="button" onClick={onBack} className={ghostButtonClass} style={{ ...ghostButtonStyle, width: "fit-content" }}>
          <ArrowLeft size={14} aria-hidden="true" />
          {t("cad.nav.label")}
        </button>
        <Notice tone="err">{t("cad.editor.draftGone")}</Notice>
      </div>
    );
  }
  if (!draft) {
    return (
      <div className="flex h-full flex-col gap-6 overflow-y-auto p-6">
        <span style={{ ...monoStyle, fontSize: "12px" }} aria-busy="true">
          {t("cad.editor.loading")}
        </span>
      </div>
    );
  }

  const solidsList = regen.solids;
  const solidsPanel = (
    <SolidsPanel
      solids={solidsList}
      materials={materials}
      library={materialLib}
      libraryError={materialLibError}
      hidden={viewerHidden}
      onToggleHidden={(index) => {
        const key = solidsList.find((x) => x.index === index)?.key;
        if (!key) return;
        setHiddenKeys((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      }}
      onShowAll={() => setHiddenKeys(NO_SOLID_KEYS)}
      focus={viewerFocus}
      onFocus={(index) => setFocusKey(index === null ? null : solidsList.find((x) => x.index === index)?.key ?? null)}
      onChangeMaterials={setMaterials}
      labels={labels}
      onRename={(key, name) =>
        setLabels((prev) => {
          const next = { ...prev };
          if (name && name.trim()) next[key] = name.trim().slice(0, 120);
          else delete next[key];
          return next;
        })
      }
      onFrame={(index) => {
        const box = solidsList.find((x) => x.index === index)?.bbox;
        if (box) setFrameRequest((prev) => ({ box: [box.min, box.max], seq: (prev?.seq ?? 0) + 1 }));
      }}
      readOnly={degraded}
      outdated={regen.notice !== null || isStale}
      freeMode={freeMode}
      saveError={materialsError}
    />
  );

  const leftTabs = (
    <div role="tablist" aria-label={t("cad.solids.title")} className="flex shrink-0 gap-1 px-3 pt-2">
      {(["tree", "solids"] as const).map((key) => {
        const on = leftTab === key;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => setLeftTab(key)}
            className="h-7 rounded-md px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              color: on ? "var(--electric-bright)" : "var(--ink-dim)",
              background: on ? "var(--surface-2)" : "transparent",
              border: `1px solid ${on ? "var(--electric)" : "transparent"}`,
            }}
          >
            {key === "tree" ? t("cad.tree.title") : t("cad.solids.tab", { n: solidsList.length })}
          </button>
        );
      })}
    </div>
  );

  const treePanel = (
    <OpTreePanel
      doc={doc}
      catalog={catalog}
      schema={schema ?? null}
      stepStates={stepStates}
      stepErrors={regen.stepErrors}
      stepStatus={regen.stepStatus}
      stepDeviations={stepDeviations}
      readOnly={readOnly}
      freeMode={freeMode}
      onAdd={onAdd}
      onMove={(stepId, idx) => edit(null, (d) => moveStep(d, stepId, idx))}
      onRemove={(stepId) => edit(null, (d) => removeStep(d, stepId))}
      onToggle={(stepId) => edit(null, (d) => setStepEnabled(d, stepId, !(findStep(d.tree, stepId)?.step.enabled !== false)))}
      onSelect={onSelect}
      onAddBody={onAddBody}
      onDraw={() => setDraw({ stepId: null, initial: null })}
      onRemoveBody={(name) => edit(null, (d) => removeBody(d, name))}
      onSetResultBody={(name) => edit(null, (d) => setResultBody(d, name))}
      diffOverlay={
        pendingProposal ? (
          <OpTreeDiff
            proposal={pendingProposal}
            doc={doc}
            schema={schema ?? null}
            currentRev={draft.rev}
            busy={proposalBusy}
            previewing={proposalPreview !== null && proposalPreview.proposalId === pendingProposal.proposal_id}
            previewDisabledTitle={degraded ? t("cad.degraded.disabledTitle", { reason: backend.reason ?? t("cad.backend.unavailable") }) : null}
            error={proposalError}
            onAccept={onAcceptProposal}
            onReject={onRejectProposal}
            onPreview={onPreviewProposal}
          />
        ) : undefined
      }
    />
  );

  const paramPanel = freeMode ? (
    <HeaderParamsBlock
      params={draft.params ?? []}
      values={headerParams}
      readOnly={degraded}
      onChange={(nombre, value) => {
        paramsTouched.current = true;
        setHeaderParams((prev) => ({ ...prev, [nombre]: value }));
      }}
    />
  ) : (
    <ParamPanel
      doc={doc}
      schema={schema ?? null}
      selectedStepId={doc.selectedStepId}
      readOnly={readOnly}
      onUpdateStep={(stepId, patch) => {
        const key = `${stepId}:${Object.keys(patch).join(",")}`;
        edit(key, (d) => updateStep(d, stepId, patch));
      }}
      onPromote={(stepId, field, meta) => tryEdit((d) => promoteField(d, stepId, field, meta))}
      onDemote={(stepId, field) => edit(null, (d) => demoteField(d, stepId, field))}
      onDemoteParam={(nombre) =>
        edit(null, (d) => {
          let next = d;
          for (const b of d.tree.bodies)
            for (const s of b.steps)
              for (const [f, p] of Object.entries(s.promotions ?? {})) if (p === nombre) next = demoteField(next, s.step_id, f);
          // Una sola entrada de historia para el conjunto.
          return next === d ? d : { ...next, history: [...d.history, d.tree] };
        })
      }
      onParamMetaChange={(nombre, meta: CadParamMeta) => {
        let err: string | null = null;
        edit(`meta:${nombre}:${Object.keys(meta).join(",")}`, (d) => {
          try {
            return setParamMeta(d, nombre, meta);
          } catch (e) {
            err = e instanceof Error ? e.message : String(e);
            return d;
          }
        });
        return err;
      }}
      onParamValueChange={(nombre, value) => edit(`value:${nombre}`, (d) => setParamValue(d, nombre, value))}
      onParamRename={(oldName, newName) => tryEdit((d) => renameParam(d, oldName, newName))}
      selectorHelper={selectorHelper}
      selectorTemplates={selectorTemplates}
      onEditDrawing={onEditDrawing}
    />
  );

  // En modo picking el visor muestra la geometría PREVIA al paso (preview truncado, 09-18).
  const pickReady = pick !== null && pick.url !== null;
  // Preview de la propuesta de QUO (09-19): sólo mientras sigue pendiente; nunca persiste.
  const proposalPreviewReady =
    proposalPreview !== null && proposalPreview.url !== null && pendingProposal !== null && proposalPreview.proposalId === pendingProposal.proposal_id;
  // Etiqueta del paso que explica el visor (`cad.ops.*`; el id si el árbol ya no lo tiene).
  const viewerStatusRow = viewerStatus ? rows.find((r) => r.step_id === viewerStatus.stepId) : undefined;
  const viewerStatusLabel = viewerStatusRow ? opLabel(t, viewerStatusRow.label_key, viewerStatusRow.op) : (viewerStatus?.stepId ?? "");
  const selectedRow = doc.selectedStepId ? rows.find((r) => r.step_id === doc.selectedStepId) : undefined;
  const pickStepLabel = selectedRow ? opLabel(t, selectedRow.label_key, selectedRow.op) : null;
  const previewDisabledTitle = degraded ? t("cad.degraded.disabledTitle", { reason: backend.reason ?? t("cad.backend.unavailable") }) : null;

  // Bandas: degradación fija (§T), conflicto de rev, error de guardado, origen, catálogo, acción.
  const notices = (
    <>
      {degraded ? (
        <Notice tone="err">
          {t("cad.degraded.heading")}
          {backend.reason ? ` — ${backend.reason}` : ""}
          {"\n"}
          {t("cad.editor.degradedReadOnly")}
          {backend.remedy ? `\n${backend.remedy}` : ""}
        </Notice>
      ) : null}
      {saved.state === "conflict" ? (
        <Notice tone="warn">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex-1">{t("cad.editor.conflict")}</span>
            <button type="button" onClick={reload} className={ghostButtonClass} style={{ ...ghostButtonStyle, color: "var(--warning)", borderColor: "var(--warning)" }}>
              {t("cad.editor.reload")}
            </button>
          </div>
        </Notice>
      ) : null}
      {saved.state === "error" && saved.error ? <Notice tone="err">{t("cad.editor.saveFailed", { error: saved.error })}</Notice> : null}
      {fromNotice ? <Notice tone="info">{fromNotice}</Notice> : null}
      {schema === null && !freeMode ? <Notice tone="warn">{t("cad.editor.schemaMissing")}</Notice> : null}
      {actionError ? <Notice tone="err">{t(actionError)}</Notice> : null}
    </>
  );

  const treeWidth = narrow ? 280 : 300;
  const paramsWidth = narrow ? 320 : 340;
  const stepsBadge = <Badge tone="dim">{t("cad.tree.steps", { n: rows.length })}</Badge>;

  // Colores/visibilidad por sólido sólo cuando el visor muestra la malla del preview vigente
  // (no la del picking ni la de una propuesta: sus índices de sólido no son los mismos).
  const viewerOnRegen = dxfPicking || (!pickReady && !proposalPreviewReady);
  const focusedSolid = solidsList.find((x) => x.key === focusKey) ?? null;
  /** Clic sobre una pieza en el visor: la destaca (y la lista la muestra); vacío ⇒ nada. */
  const onSolidClick = (index: number | null) => {
    if (index === null) {
      setFocusKey(null);
      return;
    }
    const key = solidsList.find((x) => x.index === index)?.key ?? null;
    setFocusKey((prev) => (prev === key ? null : key));
  };

  /** Visor a pantalla completa con el árbol y los parámetros FLOTANDO encima (09-28). */
  const viewerBlock = (
    <div className="relative h-full min-h-0 w-full overflow-hidden" style={{ background: "var(--surface-0)" }}>
      <CadViewer
        url={dxfPicking ? regen.url : pickReady ? pick.url : proposalPreviewReady ? proposalPreview.url : regen.url}
        meshIndexUrl={dxfPicking ? regen.meshIndexUrl : pickReady ? pick.meshIndexUrl : proposalPreviewReady ? proposalPreview.meshIndexUrl : regen.meshIndexUrl}
        workplanes={dxfPicking ? regen.workplanes : pickReady ? pick.workplanes : proposalPreviewReady ? proposalPreview.workplanes : regen.workplanes}
        active={active && stage === "design" && view !== "code"}
        height="100%"
        highlight={dxfPicking ? dxfHighlight : highlight}
        pickMode={dxfPicking || (pickReady && !pick.loading)}
        onPick={dxfPicking ? onDxfPick : onPick}
        regenerating={running !== null || (pick !== null && pick.loading) || (proposalPreview !== null && proposalPreview.loading)}
        elapsedS={elapsedS}
        triangles={regen.triangles}
        toleranceMm={regen.toleranceMm}
        degraded={degraded}
        stale={isStale}
        error={regen.notice}
        sketches={pickReady || proposalPreviewReady ? NO_SKETCHES : sketches}
        solidColors={viewerOnRegen ? viewerSolidColors : undefined}
        hiddenSolids={viewerOnRegen ? viewerHidden : undefined}
        focusSolid={viewerOnRegen ? viewerFocus : null}
        isolateFocus={viewerOnRegen && isolate}
        solidNames={viewerOnRegen ? viewerSolidNames : undefined}
        onSolidClick={viewerOnRegen ? onSolidClick : undefined}
        frameRequest={frameRequest}
      />
      {viewerOnRegen && focusedSolid ? (
        <div className="pointer-events-none absolute inset-x-0 flex justify-center px-3" style={{ top: "70px", zIndex: 15 }}>
          <div className="pointer-events-auto">
            <SolidChip
              solid={focusedSolid}
              name={solidLabel(t, focusedSolid, labels)}
              total={solidsList.length}
              materials={materials}
              library={materialLib}
              isolated={isolate}
              hidden={hiddenKeys.has(focusedSolid.key)}
              onIsolate={() => setIsolate((v) => !v)}
              onFrame={() => {
                const box = focusedSolid.bbox;
                if (box) setFrameRequest((prev) => ({ box: [box.min, box.max], seq: (prev?.seq ?? 0) + 1 }));
              }}
              onHide={() => {
                setHiddenKeys((prev) => new Set(prev).add(focusedSolid.key));
                setFocusKey(null);
              }}
              onShowInList={() => {
                setLeftTab("solids");
                setTreeOpen(true);
              }}
              onClose={() => setFocusKey(null)}
            />
          </div>
        </div>
      ) : null}
      {viewerStatus && pick === null && !proposalPreviewReady ? (
        <ViewerStatus kind={viewerStatus.kind} label={viewerStatusLabel} />
      ) : null}

      {/* Selección de caras del DXF: el diálogo de export queda oculto (montado) hasta «Listo» o Esc. */}
      {dxfPicking ? (
        <div className="absolute bottom-4 left-1/2 z-20 flex w-full max-w-xl -translate-x-1/2 flex-col gap-2 px-3">
          {dxfPick.notice ? <Notice tone="warn">{dxfPick.notice}</Notice> : null}
          <div
            role="toolbar"
            aria-label={t("cad.export.dxfPick")}
            className="flex items-center gap-3 flex-wrap rounded-xl px-4 py-3"
            style={{ background: "var(--surface-2)", border: "1px solid var(--electric)" }}
          >
            <span className="flex-1" style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>
              {t("cad.export.dxfPickHint")}
            </span>
            <Badge tone={dxfFaces.length > 0 ? "ok" : "dim"}>{t("cad.export.dxfPickCount", { n: dxfFaces.length })}</Badge>
            {dxfFaces.length > 0 ? (
              <button
                type="button"
                onClick={() => setDxfPick((p) => ({ ...p, faces: [], notice: null }))}
                className={ghostButtonClass}
                style={ghostButtonStyle}
              >
                {t("cad.export.dxfClear")}
              </button>
            ) : null}
            <button
              type="button"
              onClick={finishDxfPick}
              className={ghostButtonClass}
              style={{ ...ghostButtonStyle, color: "var(--surface-0)", background: "var(--electric)", borderColor: "var(--electric)", fontWeight: 600 }}
            >
              {t("cad.export.dxfDone")}
            </button>
          </div>
        </div>
      ) : null}

      {/* Columna central: avisos + badge del preview de la propuesta (la barra de picking vive en la barra superior). */}
      <div className="pointer-events-none absolute left-1/2 top-3 flex w-full max-w-2xl -translate-x-1/2 flex-col items-center gap-2 px-3">
        {proposalPreviewReady ? <Badge tone="warn">{t("cad.diff.previewBadge")}</Badge> : null}
        <div className="pointer-events-auto flex w-full flex-col gap-2">{notices}</div>
      </div>

      <FloatingPanel
        label={leftTab === "solids" ? t("cad.solids.title") : t("cad.tree.title")}
        title={leftTab === "solids" ? t("cad.solids.title") : t("cad.tree.title")}
        badges={
          <>
            {leftTab === "solids" ? <Badge tone="dim">{t("cad.solids.count", { n: solidsList.length })}</Badge> : stepsBadge}
            {pendingProposal ? <Badge tone="warn">{t("cad.diff.badge")}</Badge> : null}
          </>
        }
        side="left"
        width={treeWidth}
        bottomReserve={62}
        open={treeOpen}
        onToggle={() => setTreeOpen((o) => !o)}
        collapsedSummary={leftTab === "solids" ? t("cad.solids.count", { n: solidsList.length }) : t("cad.tree.steps", { n: rows.length })}
        collapsedIcon={<Layers size={16} aria-hidden="true" style={{ color: "var(--electric-bright)" }} />}
      >
        {leftTabs}
        {leftTab === "solids" ? solidsPanel : treePanel}
      </FloatingPanel>

      <FloatingPanel
        label={t("cad.editor.tabParams")}
        title={t("cad.editor.tabParams")}
        badges={
          selectedRow ? (
            <span className="truncate" style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)" }}>
              {t("cad.params.stepShort", { n: selectedRow.n })}
            </span>
          ) : null
        }
        side="right"
        width={paramsWidth}
        bottomReserve={164}
        open={paramsOpen}
        onToggle={() => setParamsOpen((o) => !o)}
        collapsedSummary={
          selectedRow ? `${t("cad.params.stepShort", { n: selectedRow.n })} · ${opLabel(t, selectedRow.label_key, selectedRow.op)}` : t("cad.params.noStepTitle")
        }
        collapsedIcon={<CategoryTile category={selectedRow?.category ?? null} size={26} />}
      >
        {paramPanel}
      </FloatingPanel>
    </div>
  );

  /** Pestaña «Código»: el script a todo el alto + las sugerencias de QUO (09-28). */
  const codeBlock = (
    <ScriptPane
      draft={draft}
      treeHash={savedHash}
      treeDirty={treeDirty || saved.state === "saving"}
      readOnly={degraded}
      fill
      onConvertToFree={convertToFree}
      script={freeScript}
      onScriptChange={onScriptChange}
      onRunScript={runScript}
      runState={scriptRun.running ? { ...scriptRun, elapsedS } : scriptRun}
      quo={{ open: quoOpen, pending: pendingProposal ? 1 : 0, onToggle: () => setQuoOpen((o) => !o) }}
      aside={
        quoOpen ? (
          <QuoSuggestionsPanel
            draft={draft}
            doc={doc}
            schema={schema ?? null}
            proposal={proposal}
            pendingProposal={pendingProposal}
            currentRev={draft.rev}
            busy={proposalBusy}
            previewing={proposalPreview !== null && pendingProposal !== null && proposalPreview.proposalId === pendingProposal.proposal_id}
            previewDisabledTitle={previewDisabledTitle}
            error={proposalError}
            onAccept={onAcceptProposal}
            onReject={onRejectProposal}
            onPreview={() => {
              onPreviewProposal();
              if (view === "code") setView("split");
            }}
            onClose={() => setQuoOpen(false)}
            freeMode={freeMode}
            width={view === "split" ? 380 : 440}
          />
        ) : null
      }
    />
  );

  const viewTab = (key: EditorView, label: string, Icon: typeof Box) => {
    const on = view === key;
    return (
      <button
        key={key}
        type="button"
        role="tab"
        aria-selected={on}
        aria-label={label}
        title={label}
        onClick={() => setView(key)}
        className="inline-flex h-[30px] shrink-0 items-center gap-2 whitespace-nowrap rounded-[7px] px-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] @max-[112rem]:px-2.5"
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "12.5px",
          fontWeight: 600,
          cursor: "pointer",
          background: on ? "var(--surface-3)" : "transparent",
          color: on ? "var(--electric-bright)" : "var(--ink-muted)",
          border: `1px solid ${on ? "rgba(255,255,255,0.12)" : "transparent"}`,
        }}
      >
        <Icon size={15} aria-hidden="true" />
        <span className={TOOLBAR_LABEL_WIDE}>{label}</span>
      </button>
    );
  };

  /** Etapas Diseño · Mallado · Simulación (mismo estilo que las pestañas de vista). */
  const stageTab = (key: CadEditorStage, label: string, Icon: typeof Box) => {
    const on = stage === key;
    return (
      <button
        key={key}
        type="button"
        role="tab"
        aria-selected={on}
        aria-label={label}
        title={label}
        onClick={() => setStage(key)}
        className="inline-flex h-[30px] shrink-0 items-center gap-2 whitespace-nowrap rounded-[7px] px-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] @max-[76rem]:px-2.5"
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "12.5px",
          fontWeight: 600,
          cursor: "pointer",
          background: on ? "var(--surface-3)" : "transparent",
          color: on ? (key === "solve" ? "#F59E0B" : "var(--electric-bright)") : "var(--ink-muted)",
          border: `1px solid ${on ? "rgba(255,255,255,0.12)" : "transparent"}`,
        }}
      >
        <Icon size={15} aria-hidden="true" />
        <span className={TOOLBAR_LABEL_NARROW}>{label}</span>
      </button>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Barra de herramientas única (09-28): lo que antes era la cabecera + las pestañas de vista.
          Es un contenedor (`@container`): con el drawer de QUO abierto el editor estrecha sin que
          cambie la ventana, así que los textos se ocultan por el ancho de la BARRA, no del viewport. */}
      <header
        className="@container flex shrink-0 items-center gap-3 px-4"
        style={{ height: "52px", background: "var(--surface-1)", borderBottom: "1px solid rgba(255,255,255,0.08)" }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button type="button" onClick={onBack} title={t("cad.editor.backTitle")} className={ghostButtonClass} style={ghostButtonStyle}>
            <ArrowLeft size={14} aria-hidden="true" />
            {t("cad.nav.label")}
          </button>
          {nameDraft !== null ? (
            <input
              type="text"
              value={nameDraft}
              autoFocus
              aria-label={t("cad.editor.nameLabel")}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitName();
                } else if (e.key === "Escape") setNameDraft(null);
              }}
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "14px",
                color: "var(--ink-primary)",
                background: "var(--surface-0)",
                border: "1px solid rgba(255,255,255,0.10)",
                borderRadius: "8px",
                padding: "4px 10px",
                minWidth: "240px",
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => (readOnly ? undefined : setNameDraft(draft.name))}
              disabled={readOnly && !freeMode}
              title={t("cad.editor.rename")}
              aria-label={t("cad.editor.rename")}
              className="min-w-0 truncate rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-default"
              style={{ background: "transparent", border: "none" }}
            >
              <h1 className="truncate" style={displayStyle}>
                {draft.name || t("cad.editor.untitled")}
              </h1>
            </button>
          )}
          <span className="shrink-0 whitespace-nowrap" title={freeMode ? t("cad.studio.modeScript") : undefined}>
            {freeMode ? <Badge tone="warn">{t("cad.studio.modeScriptShort")}</Badge> : <Badge tone="dim">{t("cad.studio.modeTree")}</Badge>}
          </span>
          {draft.published_as ? (
            <span className={`shrink-0 whitespace-nowrap ${TOOLBAR_LABEL_NARROW}`}>
              <Badge tone="ok">{t("cad.editor.publishedAs", { ref: draft.published_as })}</Badge>
            </span>
          ) : null}
          <span
            role="status"
            className="truncate"
            style={{ ...labelStyle, textTransform: "none", letterSpacing: 0, color: saveWarn ? "var(--warning)" : "var(--ink-dim)" }}
          >
            {saveLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div
            role="tablist"
            aria-label={t("cad.editor.stageTabs")}
            className="flex shrink-0 items-center gap-0.5 rounded-[10px] p-[3px]"
            style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.08)" }}
          >
            {stageTab("design", t("cad.editor.stageDesign"), PenLine)}
            {stageTab("mesh", t("cad.editor.stageMesh"), Layers)}
            {stageTab("solve", t("cad.editor.stageSolve"), Activity)}
          </div>
          {stage === "design" ? (
            <div
              role="tablist"
              aria-label={t("cad.editor.viewTabs")}
              className="flex shrink-0 items-center gap-0.5 rounded-[10px] p-[3px]"
              style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.08)" }}
            >
              {viewTab("viewer", t("cad.editor.viewViewer"), Box)}
              {viewTab("code", t("cad.editor.viewCode"), Code2)}
              {viewTab("split", t("cad.editor.viewSplit"), Columns2)}
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          {stage === "design" ? (
          <>
          <button
            type="button"
            onClick={doUndo}
            disabled={readOnly || doc.history.length === 0}
            aria-label={t("cad.editor.undo")}
            title={`${t("cad.editor.undo")} (Ctrl+Z)`}
            className={iconButtonClass}
            style={{ color: "var(--ink-muted)", background: "transparent", border: "1px solid var(--surface-3)" }}
          >
            <Undo2 size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={doRedo}
            disabled={readOnly || doc.future.length === 0}
            aria-label={t("cad.editor.redo")}
            title={`${t("cad.editor.redo")} (Ctrl+Shift+Z)`}
            className={iconButtonClass}
            style={{ color: "var(--ink-muted)", background: "transparent", border: "1px solid var(--surface-3)" }}
          >
            <Redo2 size={16} aria-hidden="true" />
          </button>
          <span aria-hidden="true" style={{ width: "1px", height: "22px", background: "rgba(255,255,255,0.12)", margin: "0 4px" }} />
          {/* Picking persistente (G3) en modo compacto: botón siempre visible, motivo en el tooltip. */}
          {view !== "code" ? (
            <PickingToolbar
              compact
              target={target}
              active={pick !== null}
              loading={pick?.loading ?? false}
              readOnly={readOnly}
              stepLabel={pickStepLabel}
              onToggle={startPick}
              onAddFillet={schema ? onAddFillet : undefined}
            />
          ) : null}
          </>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setStage("mesh");
              setExtractSignal((n) => n + 1);
            }}
            disabled={actionsDisabled}
            aria-label={t("cad.cfd.extract.openFromEditor")}
            title={disabledTitle ?? t("cad.cfd.extract.intro")}
            className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", background: "transparent", color: "var(--ink-muted)", border: "1px solid var(--surface-3)" }}
          >
            <Droplets size={14} aria-hidden="true" />
            <span className={TOOLBAR_LABEL_WIDE}>{t("cad.cfd.extract.openFromEditor")}</span>
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            disabled={actionsDisabled}
            aria-label={t("cad.editor.export")}
            title={disabledTitle ?? t("cad.editor.export")}
            className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50 @max-[76rem]:px-3"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "13px",
              background: "var(--electric)",
              color: "var(--surface-0)",
              border: "1px solid var(--electric)",
              fontWeight: 600,
            }}
          >
            <Download size={14} aria-hidden="true" />
            <span className={TOOLBAR_LABEL_NARROW}>{t("cad.editor.export")}</span>
          </button>
          <button
            type="button"
            onClick={() => setPublishOpen(true)}
            disabled={actionsDisabled}
            aria-label={t("cad.editor.publish")}
            title={disabledTitle ?? t("cad.editor.publish")}
            className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50 @max-[112rem]:px-3"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "13px",
              background: "var(--surface-3)",
              color: "var(--ink-primary)",
              border: "1px solid rgba(255,255,255,0.10)",
            }}
          >
            <PackagePlus size={14} aria-hidden="true" />
            <span className={TOOLBAR_LABEL_WIDE}>{t("cad.editor.publish")}</span>
          </button>
        </div>
      </header>

      {/* Mallado / Simulación: el estudio de malla embebido sobre este borrador. Oculto (no
          desmontado) en Diseño para conservar configuración, malla y resultados. */}
      {meshMounted ? (
        <div className="min-h-0 flex-1" style={{ display: stage === "design" ? "none" : "flex", flexDirection: "column" }}>
          <MeshStudio
            active={active && stage !== "design"}
            target={{ kind: "mesh_new", draftId, draftName: draft.name || draftId }}
            embedded
            focus={stage === "solve" ? "solve" : "mesh"}
            exportBlockedReason={actionsDisabled ? (disabledTitle ?? t("cad.editor.loading")) : null}
            onFocusSolve={() => setStage("solve")}
            onFocusMesh={() => setStage("mesh")}
            extractSignal={extractSignal}
          />
        </div>
      ) : null}

      {/* Cuerpo: visor a pantalla completa · código · mixta (visor + código). */}
      <div className="relative min-h-0 flex-1" style={stage === "design" ? undefined : { display: "none" }}>
        {view === "viewer" ? viewerBlock : null}
        {view === "code" ? (
          <div className="flex h-full min-h-0 flex-col">
            {degraded || saved.state === "conflict" || (saved.state === "error" && saved.error) || actionError ? (
              <div className="flex shrink-0 flex-col gap-2 px-3 pt-3">{notices}</div>
            ) : null}
            <div className="min-h-0 flex-1">{codeBlock}</div>
          </div>
        ) : null}
        {view === "split" ? (
          <div className="flex h-full min-h-0">
            <div className="relative min-w-0" style={{ flex: "11 1 0" }}>
              {viewerBlock}
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              className="flex shrink-0 items-center justify-center"
              style={{ width: "8px", background: "var(--surface-1)", borderLeft: "1px solid rgba(255,255,255,0.12)" }}
            >
              <span aria-hidden="true" style={{ width: "2px", height: "36px", borderRadius: "2px", background: "var(--ink-dim)" }} />
            </div>
            <div className="min-w-0" style={{ flex: "9 1 0" }}>
              {codeBlock}
            </div>
          </div>
        ) : null}
      </div>

      {/* Diálogos (§S2.7 / §S2.8): montados sólo al abrir para que arranquen con el borrador actual. */}
      {draw ? (
        <SketchDrawDialog
          open
          initial={draw.initial}
          onClose={() => setDraw(null)}
          onCreate={onDrawCreate}
          onApply={(contour) => {
            const id = draw.stepId;
            // Con curvas, una `polyline` pasa a `profile` (y al revés): se sustituye el paso entero, mismo id.
            const ok = id && edit(null, (d) => {
              const loc = findStep(d.tree, id);
              if (!loc) return d;
              const tree = structuredClone(d.tree);
              const old = tree.bodies[loc.bodyIndex].steps[loc.index];
              tree.bodies[loc.bodyIndex].steps[loc.index] = {
                ...contourStepFields(contour), step_id: id, enabled: old.enabled ?? true,
              } as typeof old;
              return replaceTree(d, tree);
            });
            if (ok) setDraw(null);
          }}
        />
      ) : null}
      {exportOpen ? (
        <ExportCadDialog
          open={!dxfPicking}
          draftId={draftId}
          capabilities={backend.capabilities}
          onClose={() => setExportOpen(false)}
          dxfFaces={dxfFaces}
          onPickDxfFaces={dxfPickable ? startDxfPick : undefined}
          onClearDxfFaces={() => setDxfPick((p) => ({ ...p, faces: [] }))}
        />
      ) : null}
      {publishOpen ? (
        <PublishGeneratorDialog
          open
          draft={draft}
          derivedParams={publishParams}
          outputs={declaredOutputs}
          suggestedBindings={draft.bindings ?? []}
          onPublished={onPublished}
          onClose={() => setPublishOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default CadEditor;
