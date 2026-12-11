"use client";

// useCadShell (CV-1) — orquestación de la carcasa convencional fuera de `CadEditor.tsx`:
//   · catálogo de comandos del schema (`lib/cadCommands`) ⇒ cinta, paleta, menú contextual, atajos;
//   · ciclo de herramienta empezar → ajustar → Aceptar/Cancelar (`lib/cadTool`): la base es el
//     documento comprometido, las ediciones van a la copia de trabajo (el editor no autoguarda
//     mientras hay herramienta), Aceptar = una entrada de deshacer, Cancelar = como estaba;
//   · marcador de retroceso (`lib/cadRollback`) y su vista previa (`useRollbackPreview`);
//   · estado de vista (preajuste de ratón, botón izquierdo, proyección, visualización, filtro,
//     planos de origen) recordado por visor en localStorage;
//   · despacho de acciones: las operaciones abren su herramienta; las acciones de interfaz se
//     resuelven en `actions` (una acción que este cliente no sabe hacer queda apagada con motivo).
//
// Los atajos salen del catálogo. Sólo el ciclo común (Intro/Esc con herramienta) y Ctrl+Z/Ctrl+Y
// tienen respaldo fijo cuando el catálogo no los trae, para no perder lo que el editor ya hacía.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activeScopes,
  chordFromEvent,
  chordId,
  commandState,
  contextMenuModel,
  insertionEnv,
  parseCommandCatalog,
  resolveShortcut,
  ribbonModel,
  shortcutMap,
  sketchModeFilter,
  visibleCommands,
  type CadCommand,
  type CommandEnv,
  type CommandState,
  type ContextKind,
} from "@/lib/cadCommands";
import { addStep, defaultStepFor, findStep, removeStep, selectStep, setStepEnabled, type CadDocument, type StepSummary } from "@/lib/cadDocument";
import type { CadSchemaResponse, OpTree } from "@/lib/cadGenerators";
import { displayFromAction, filterFromAction, filterSupported, parseViewSettings, DEFAULT_VIEW, type ViewSettings } from "@/lib/cadNavigation";
import { pushRecent, stepOrdinals, type PaletteItem } from "@/lib/cadPalette";
import { insertionPoint, isRolledBack, normalizeRollback, notEvaluatedWithTool, previewUntil, truncateTree, ROLLBACK_END, type Rollback } from "@/lib/cadRollback";
import { acceptTool, beginTool, canUndoInTool, cancelTool, type ToolSession } from "@/lib/cadTool";
import type { Translate } from "@/lib/i18n";
import type { CadMeshIndexEntry } from "../CadViewer";
import type { OriginPlane } from "./CadDesignTree";
import { commandLabel, isMacPlatform, shortcutText, tOrNull } from "./shellUi";
import { stepKind } from "./stepKinds";
import "./scriptStepKind"; // CV-2: registra el tipo de paso `script` (fila, marcas y panel)

const RECENTS_KEY = "quasar.cad.recentCommands";
const VIEW_KEY = "quasar.cad.viewSettings";

function readJson(key: string): unknown {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* almacenamiento bloqueado: la preferencia vale sólo para esta sesión */
  }
}

export interface ShellActions {
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  exportCad: (() => void) | null;
  publish: (() => void) | null;
  openDraw: () => void;
  askQuo: () => void;
  setView: (v: "viewer" | "code" | "split") => void;
  setStage: (s: "design" | "mesh" | "solve") => void;
  showSolids: () => void;
  showAllSolids: () => void;
  fit: () => void;
  viewAt: (v: "top" | "front" | "right" | "iso") => void;
  normalTo: (face: number) => boolean;
  toggleSection: () => void;
  sectionAvailable: boolean;
  /** Selección de un paso (resaltado del selector, etc.: lo que ya hacía el editor). */
  selectStep: (stepId: string) => void;
  /** CV-3: «Seleccionar otra» (siguiente entidad bajo el cursor); false si no hay otra. */
  selectOther?: () => boolean;
  /** CV-3: «Volver a elegir» la primera referencia perdida del paso (abre el paso y su campo). */
  repick?: (stepId: string) => void;
  /** CV-3: «Comprobar referencias»: va al primer paso con una referencia perdida o por revisar. */
  refsCheck?: () => void;
  /** CV-3: «Nuevo boceto» sobre la cara plana seleccionada; false si no hay cara plana. */
  sketchOnFace?: () => boolean;
  /** CV-5: Inspeccionar › Medir (activa o desactiva la herramienta de medir del visor). */
  toggleMeasure?: () => void;
  /** CV-6: «Convertir en operaciones» de un paso script (backend + worker; no guarda hasta aplicar). */
  scriptToOps?: (stepId: string) => void;
  /** CV-6: hay una conversión en curso. */
  scriptToOpsBusy?: boolean;
}

export interface SelectedFace {
  face: number;
  entry: CadMeshIndexEntry | null;
  /** Nonce del preview en el que se eligió (los índices de cara no sobreviven a una regeneración). */
  nonce: string | null;
}

export interface UseCadShellOptions {
  t: Translate;
  schema: CadSchemaResponse | null | undefined;
  doc: CadDocument;
  docRef: { current: CadDocument };
  rows: StepSummary[];
  stepStatus: Record<string, string>;
  /** Edición normal del editor (historia, coalescencia, contador de cambios). */
  edit: (key: string | null, fn: (d: CadDocument) => CadDocument) => boolean;
  /** Sustituye el documento tal cual (Aceptar/Cancelar de la herramienta). */
  setDocument: (d: CadDocument) => void;
  readOnly: boolean;
  degraded: boolean;
  active: boolean;
  /** Etapa Diseño y vista con visor (no la de código). */
  designVisible: boolean;
  /** Hay un diálogo o un modo propio que se queda las teclas (Dibujar, Exportar, picking…). */
  keyboardBusy: boolean;
  proposalPending: boolean;
  draftId: string;
  actions: ShellActions;
  /** CV-3: pasos con una referencia perdida (alimenta `not_after_lost_ref` y «Volver a elegir»). */
  lostSteps?: readonly string[];
  /** CV-4: boceto en el visor (`sketch/useSketchEditor`). */
  sketch?: ShellSketchBridge;
}

/**
 * CV-4 · Lo que la carcasa necesita del boceto abierto en el visor. Con un boceto abierto el
 * contexto de edición es `sketch`: las herramientas `sk.*`, Suprimir, Deshacer/Rehacer e
 * Intro/Esc van al boceto, y las operaciones del árbol se apagan con su motivo.
 */
export interface ShellSketchBridge {
  active: boolean;
  /** null = disponible; si no, la clave del motivo. Recibe `sk.*`, `undo`, `redo`, `delete`, `accept`, `cancel`. */
  actionState: (action: string) => string | null;
  run: (action: string) => void;
  /** Abre en el visor un paso de boceto (`sketch`, o `polyline`/`profile` de «Dibujar»); false si no. */
  editStep: (stepId: string) => boolean;
  /** «Nuevo boceto»: sobre la cara plana elegida o sobre un plano de origen; false si no se pudo. */
  newSketch: () => boolean;
}

/** Acciones de interfaz que siguen disponibles con un boceto abierto (vistas, navegación, paleta). */
const SKETCH_SAFE_ACTIONS = new Set(["palette", "view.top", "view.front", "view.right", "view.iso", "view.fit", "view.normal_to", "view.projection", "view.section", "nav.preset", "nav.orbit", "nav.pan", "show.planes", "show.bodies"]);
/** Acciones que, con un boceto abierto, son del boceto. */
const SKETCH_OWNED_ACTIONS = new Set(["undo", "redo", "delete", "accept", "cancel"]);

export interface ContextMenuState {
  kind: ContextKind;
  x: number;
  y: number;
  stepId?: string;
  header?: string | null;
}

export function useCadShell(o: UseCadShellOptions) {
  const { t, schema, doc, docRef, rows, stepStatus, edit, setDocument, readOnly, degraded, actions } = o;
  const catalog = useMemo(() => parseCommandCatalog(schema ?? null), [schema]);
  const sketchActive = o.sketch?.active === true;
  const visible = useMemo(() => visibleCommands(catalog).filter(sketchModeFilter(sketchActive)), [catalog, sketchActive]);
  const [tool, setTool] = useState<ToolSession<CadDocument> | null>(null);
  // CV-2: con un paso de script abierto en la herramienta aparece la pestaña contextual Script.
  const scriptTool = tool !== null && findStep(doc.tree, tool.stepId)?.step.op === "script";
  const tabs = useMemo(
    () => ribbonModel(catalog, { contexts: scriptTool ? ["script"] : [], filter: sketchModeFilter(sketchActive) }),
    [catalog, scriptTool, sketchActive],
  );
  const keymap = useMemo(() => shortcutMap(visible), [visible]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  // CV-4: al abrir un boceto la pestaña Boceto se activa sola; al cerrarlo se vuelve a la primera.
  const [sketchWas, setSketchWas] = useState(sketchActive);
  if (sketchWas !== sketchActive) {
    setSketchWas(sketchActive);
    setActiveTab(sketchActive ? "sketch" : null);
  }
  const currentTab = tabs.some((x) => x.tab === activeTab) ? activeTab : (tabs[0]?.tab ?? null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [recents, setRecents] = useState<string[]>(() => {
    const r = readJson(RECENTS_KEY);
    return Array.isArray(r) ? r.filter((x): x is string => typeof x === "string").slice(0, 5) : [];
  });
  const [viewSettings, setViewSettings] = useState<ViewSettings>(() => parseViewSettings(readJson(VIEW_KEY) ?? DEFAULT_VIEW));
  const [planes, setPlanes] = useState<Record<OriginPlane, boolean>>({ XY: true, XZ: true, YZ: true });
  const [face, setFace] = useState<SelectedFace | null>(null);
  const toolRef = useRef(tool);
  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  const [toolNotice, setToolNotice] = useState<string | null>(null);
  const [rollbackRaw, setRollback] = useState<Rollback>(ROLLBACK_END);
  const rollback = normalizeRollback(rows, rollbackRaw);
  const rolledBack = isRolledBack(rows, rollback);

  const updateView = useCallback((patch: Partial<ViewSettings>) => {
    setViewSettings((v) => {
      const next = { ...v, ...patch };
      writeJson(VIEW_KEY, next);
      return next;
    });
  }, []);

  // ── Herramienta ──────────────────────────────────────────────────────────────
  const finishTool = useCallback(
    (kind: "accept" | "cancel", transform?: (d: CadDocument) => CadDocument) => {
      const s = toolRef.current;
      if (!s) return;
      // CV-4: Finalizar boceto escribe el paso en la copia de trabajo y acepta en el mismo gesto
      // (una sola entrada de deshacer para plano + boceto).
      const current = kind === "accept" && transform ? transform(docRef.current) : docRef.current;
      const out = kind === "accept" ? acceptTool(s, current) : cancelTool(s, docRef.current);
      toolRef.current = null;
      setTool(null);
      if (out.stale) setToolNotice(t("cad.shell.panel.staleTool"));
      else {
        setToolNotice(null);
        setDocument(out.doc);
        // Con el marcador retrocedido la operación nueva queda justo encima de él.
        if (kind === "accept" && s.kind === "create" && out.changed) setRollback((rb) => (rb.kind === "end" ? rb : { kind: "after", stepId: s.stepId }));
      }
    },
    [docRef, setDocument, t],
  );
  const acceptCurrent = useCallback(() => finishTool("accept"), [finishTool]);
  const cancelCurrent = useCallback(() => finishTool("cancel"), [finishTool]);

  // Una propuesta de QUO que llega con la herramienta abierta la cancela (el árbol pasa a sólo lectura).
  useEffect(() => {
    if (!o.proposalPending || !toolRef.current) return;
    let alive = true;
    void Promise.resolve().then(() => {
      if (alive) finishTool("cancel");
    });
    return () => {
      alive = false;
    };
  }, [o.proposalPending, finishTool]);

  const insertion = useMemo(
    () => insertionPoint(rows, rollback, doc.selectedStepId, doc.tree.result_body),
    [rows, rollback, doc.selectedStepId, doc.tree.result_body],
  );

  const beginCreate = useCallback(
    (cmd: CadCommand): string | null => {
      if (!cmd.op || readOnly) return null;
      if (toolRef.current) finishTool("cancel");
      const base = docRef.current;
      const at = insertionPoint(rows, rollback, base.selectedStepId, base.tree.result_body);
      if (!at) return null;
      let newId: string | null = null;
      const ok = edit(null, (d) => {
        const step = { ...defaultStepFor(schema, cmd.op as string, d.tree, at.body, at.afterStepId), ...(cmd.preset ?? {}) };
        const next = addStep(d, at.body, step, at.afterStepId);
        newId = next.selectedStepId;
        return next;
      });
      if (!ok || !newId) return null;
      const s = beginTool(base, "create", newId, cmd.id);
      toolRef.current = s;
      setTool(s);
      setToolNotice(null);
      actions.selectStep(newId);
      return newId as string | null;
    },
    [readOnly, finishTool, docRef, rows, rollback, edit, schema, actions],
  );

  const beginEdit = useCallback(
    (stepId: string, commandId: string | null = "ui.edit_step") => {
      if (readOnly) return;
      if (toolRef.current?.stepId === stepId) return;
      // CV-4: un boceto (y los `polyline`/`profile` de «Dibujar») se edita en el visor.
      const op = findStep(docRef.current.tree, stepId)?.step.op;
      if (commandId !== "sketch.edit" && (op === "sketch" || op === "polyline" || op === "profile") && o.sketch?.editStep(stepId)) return;
      if (toolRef.current) finishTool("cancel");
      const base = docRef.current;
      if (!findStep(base.tree, stepId)) return;
      const s = beginTool(base, "edit", stepId, commandId);
      toolRef.current = s;
      setTool(s);
      setToolNotice(null);
      if (findStep(base.tree, stepId)?.step.op === "script") setActiveTab("script");
      actions.selectStep(stepId);
    },
    [readOnly, finishTool, docRef, actions, o.sketch],
  );

  // ── Nombres visibles de los pasos e iconos ───────────────────────────────────
  const ordinals = useMemo(() => stepOrdinals(rows), [rows]);
  const nameOf = useCallback(
    (row: StepSummary): string => {
      const label = tOrNull(t, row.label_key) ?? tOrNull(t, `cad.ops.${row.op}`) ?? row.op;
      return `${label} ${ordinals.get(row.step_id) ?? row.n}`;
    },
    [t, ordinals],
  );
  const iconFor = useCallback(
    (op: string): string | null => stepKind(op)?.icon ?? catalog.commands.find((c) => c.kind === "op" && c.op === op && !c.variantOf)?.icon ?? null,
    [catalog],
  );

  // ── Condiciones y despacho ───────────────────────────────────────────────────
  const env: CommandEnv = useMemo(() => {
    const at = insertion ?? { body: doc.tree.result_body, afterStepId: null };
    return {
      ...insertionEnv(rows, at.body, at.afterStepId, stepStatus),
      bodies: doc.tree.bodies.length,
      // `selection_matches_slot` sólo cuenta si el comando se lanza desde el menú contextual de lo elegido.
      selection: menu && ["face", "edge", "vertex", "body", "plane"].includes(menu.kind) ? menu.kind : null,
      backendAvailable: !degraded,
      editable: !readOnly,
      // CV-4: el contexto `sketch` es tener un boceto abierto (no tener la pestaña seleccionada).
      context: sketchActive ? "sketch" : currentTab === "script" ? "script" : "model",
      lostReference: (o.lostSteps?.length ?? 0) > 0,
    };
  }, [insertion, doc.tree, rows, stepStatus, menu, degraded, readOnly, currentTab, o.lostSteps, sketchActive]);

  const selectedStepId = doc.selectedStepId;
  const targetStep = useCallback((): string | null => menu?.stepId ?? selectedStepId, [menu, selectedStepId]);
  const toolOpen = tool !== null;

  const actionState = useCallback(
    (action: string): string | null => {
      const step = targetStep();
      if (action.startsWith("sk.")) return o.sketch?.active ? o.sketch.actionState(action) : "cad.disabled.onlyIn.sketch";
      if (o.sketch?.active) {
        if (SKETCH_OWNED_ACTIONS.has(action)) return o.sketch.actionState(action);
        if (!SKETCH_SAFE_ACTIONS.has(action) && !displayFromAction(action)) return "cad.disabled.sketchOpen";
      }
      switch (action) {
        case "palette":
        case "rollback_end":
        case "code_view":
        case "mixed_view":
        case "nav.preset":
        case "nav.orbit":
        case "nav.pan":
        case "view.top":
        case "view.front":
        case "view.right":
        case "view.iso":
        case "view.fit":
        case "view.projection":
        case "show.planes":
        case "show.bodies":
        case "solids":
        case "mass_properties":
        case "stage.design":
        case "stage.mesh":
        case "stage.simulation":
          return null;
        case "undo":
          return actions.canUndo ? null : "cad.disabled.noUndo";
        case "redo":
          return actions.canRedo ? null : "cad.disabled.noRedo";
        case "accept":
        case "cancel":
          return toolOpen ? null : "cad.disabled.noTool";
        case "edit_step":
          if (!step) return "cad.disabled.noStep";
          return readOnly ? "cad.disabled.readOnly" : null;
        case "suppress":
        case "delete":
          if (!step) return "cad.disabled.noStep";
          return readOnly ? "cad.disabled.readOnly" : null;
        case "rollback_here":
          return step ? null : "cad.disabled.noStep";
        case "rename":
          // `optree/1.0` no tiene un campo para el nombre del paso: llega con el esquema 1.1.
          return "cad.disabled.notInClient";
        case "export":
          return actions.exportCad ? null : "cad.disabled.actionsBlocked";
        case "publish":
          return actions.publish ? null : "cad.disabled.actionsBlocked";
        case "sketch.new":
          return readOnly ? "cad.disabled.readOnly" : null;
        case "quo.ask":
          return null;
        // CV-2: pestaña contextual Script y menú de un paso de script.
        case "script.run":
        case "script.close":
          return toolOpen ? null : "cad.disabled.noTool";
        case "script.open":
        case "script.edit_params":
          if (!step || findStep(doc.tree, step)?.step.op !== "script") return "cad.disabled.noStep";
          return readOnly ? "cad.disabled.readOnly" : null;
        case "script.mark_step":
        case "script.new_param":
          // Escriben código del bloque: pasan por el diálogo de código íntegro (QUO / editor de código).
          return "cad.disabled.scriptCode";
        case "script.to_ops":
          if (!step || findStep(doc.tree, step)?.step.op !== "script" || !actions.scriptToOps) return "cad.disabled.noStep";
          if (actions.scriptToOpsBusy) return "cad.disabled.busy";
          return readOnly ? "cad.disabled.readOnly" : null;
        case "view.normal_to":
          return face && face.entry?.geom === "PLANE" ? null : "cad.disabled.noFace";
        case "view.section":
          return actions.sectionAvailable ? null : "cad.disabled.needSolid";
        // CV-3: selección directa y referencias.
        case "select.other":
          return actions.selectOther ? null : "cad.disabled.notInClient";
        case "ref.repick":
          if (!step || !actions.repick) return "cad.disabled.noStep";
          if (!(o.lostSteps ?? []).includes(step)) return "cad.disabled.noStep";
          return readOnly ? "cad.disabled.readOnly" : null;
        case "refs.check":
          return actions.refsCheck ? null : "cad.disabled.notInClient";
        // CV-5: inspección (no toca el árbol).
        case "measure":
          return actions.toggleMeasure ? null : "cad.disabled.notInClient";
        default:
          if (displayFromAction(action)) return null;
          {
            const f = filterFromAction(action);
            if (f) return filterSupported(f) ? null : "cad.disabled.notInClient";
          }
          return "cad.disabled.notInClient";
      }
    },
    [targetStep, actions, readOnly, face, toolOpen, doc.tree, o.lostSteps, o.sketch],
  );

  const stateOf = useCallback(
    (cmd: CadCommand): CommandState => {
      // CV-2: un paso de script nuevo es CÓDIGO; entra por QUO o abriendo un script existente
      // (que se migra a un paso), con su diálogo de código íntegro, no desde la cinta.
      if (cmd.kind === "op" && cmd.op === "script") return { enabled: false, reasonKey: "cad.disabled.scriptNew" };
      if (cmd.kind === "op" && sketchActive) return { enabled: false, reasonKey: "cad.disabled.sketchOpen" };
      if (cmd.kind === "op" && !insertion) return { enabled: false, reasonKey: "cad.disabled.rollbackStart" };
      return commandState(cmd, { ...env, actionState });
    },
    [env, actionState, insertion, sketchActive],
  );

  const runAction = useCallback(
    (action: string) => {
      const step = targetStep();
      if (o.sketch?.active && (action.startsWith("sk.") || SKETCH_OWNED_ACTIONS.has(action))) {
        o.sketch.run(action);
        return;
      }
      switch (action) {
        case "palette":
          setPaletteOpen(true);
          return;
        case "undo":
          if (toolRef.current && !canUndoInTool(toolRef.current, docRef.current)) return;
          actions.undo();
          return;
        case "redo":
          actions.redo();
          return;
        case "accept":
          acceptCurrent();
          return;
        case "cancel":
          cancelCurrent();
          return;
        case "edit_step":
          if (step) beginEdit(step);
          return;
        case "suppress":
          if (step) edit(null, (d) => setStepEnabled(d, step, findStep(d.tree, step)?.step.enabled === false));
          return;
        case "delete": {
          if (!step) return;
          const loc = findStep(docRef.current.tree, step);
          if (!loc) return;
          const row = rows.find((r) => r.step_id === step);
          const later = loc.index < loc.body.steps.length - 1;
          if (later && typeof window !== "undefined" && !window.confirm(t("cad.shell.deleteConfirm", { label: row ? nameOf(row) : step }))) return;
          if (toolRef.current?.stepId === step) finishTool("cancel");
          edit(null, (d) => (findStep(d.tree, step) ? removeStep(d, step) : d));
          return;
        }
        case "rollback_here":
          if (step) setRollback({ kind: "after", stepId: step });
          return;
        case "rollback_end":
          setRollback(ROLLBACK_END);
          return;
        case "export":
          actions.exportCad?.();
          return;
        case "publish":
          actions.publish?.();
          return;
        case "sketch.new":
          // CV-4: el boceto se abre en el visor (sobre la cara plana elegida o un plano de origen).
          // Sin boceto en el visor (cliente degradado) queda el diálogo «Dibujar».
          if (o.sketch?.newSketch()) return;
          if (actions.sketchOnFace?.()) return;
          actions.openDraw();
          return;
        case "select.other":
          actions.selectOther?.();
          return;
        case "ref.repick":
          if (step) actions.repick?.(step);
          return;
        case "refs.check":
          actions.refsCheck?.();
          return;
        case "quo.ask":
          actions.askQuo();
          return;
        case "script.run":
          acceptCurrent();
          return;
        case "script.close":
          cancelCurrent();
          return;
        case "script.open":
        case "script.edit_params":
          if (step) beginEdit(step);
          return;
        case "script.to_ops":
          if (step) actions.scriptToOps?.(step);
          return;
        case "code_view":
          actions.setView("code");
          return;
        case "mixed_view":
          actions.setView("split");
          return;
        case "view.top":
        case "view.front":
        case "view.right":
        case "view.iso":
          actions.viewAt(action.slice(5) as "top" | "front" | "right" | "iso");
          return;
        case "view.fit":
          actions.fit();
          return;
        case "view.normal_to":
          if (face) actions.normalTo(face.face);
          return;
        case "view.projection":
          updateView({ projection: viewSettings.projection === "perspective" ? "orthographic" : "perspective" });
          return;
        case "view.section":
          actions.toggleSection();
          return;
        case "show.planes": {
          const any = Object.values(planes).some(Boolean);
          setPlanes({ XY: !any, XZ: !any, YZ: !any });
          return;
        }
        case "show.bodies":
          actions.showAllSolids();
          return;
        case "solids":
        case "mass_properties": // CV-5: el panel Sólidos lleva volumen, área, masa y centro de masas
          actions.showSolids();
          return;
        case "measure":
          actions.toggleMeasure?.();
          return;
        case "stage.design":
          actions.setStage("design");
          return;
        case "stage.mesh":
          actions.setStage("mesh");
          return;
        case "stage.simulation":
          actions.setStage("solve");
          return;
        case "nav.preset":
          updateView({ preset: viewSettings.preset === "solidworks" ? "fusion" : "solidworks" });
          return;
        case "nav.orbit":
          updateView({ leftDrag: "orbit" });
          return;
        case "nav.pan":
          updateView({ leftDrag: "pan" });
          return;
        default: {
          const d = displayFromAction(action);
          if (d) return updateView({ display: d });
          const f = filterFromAction(action);
          if (f && filterSupported(f)) {
            setFace(null);
            updateView({ filter: f });
          }
        }
      }
    },
    [targetStep, actions, acceptCurrent, cancelCurrent, beginEdit, edit, docRef, rows, t, finishTool, face, viewSettings, planes, updateView, nameOf, o.sketch],
  );

  const run = useCallback(
    (cmd: CadCommand) => {
      const st = stateOf(cmd);
      if (!st.enabled) return;
      setRecents((r) => {
        const next = pushRecent(r, cmd.id);
        writeJson(RECENTS_KEY, next);
        return next;
      });
      if (cmd.kind === "op") {
        // Línea / Contorno se dibujan en el diálogo «Dibujar» hasta CV-4 (boceto en el visor).
        if (cmd.op === "polyline" || cmd.op === "profile") actions.openDraw();
        else beginCreate(cmd);
        return;
      }
      if (cmd.action) runAction(cmd.action);
    },
    [stateOf, actions, beginCreate, runAction],
  );

  // ── Paleta y menú contextual ─────────────────────────────────────────────────
  const paletteItems = useMemo((): PaletteItem[] => {
    const items: PaletteItem[] = [];
    for (const c of visible) {
      const st = stateOf(c);
      const tab = tOrNull(t, `cad.ribbon.tabs.${c.tab}`) ?? c.tab;
      const group = tOrNull(t, `cad.ribbon.groups.${c.tab}_${c.group}`) ?? c.group;
      items.push({
        kind: "command",
        id: c.id,
        label: commandLabel(t, c),
        path: `${tab} › ${group}`,
        keywords: [tOrNull(t, c.keywords_key) ?? "", c.op ?? "", c.action ?? "", c.id].filter(Boolean),
        shortcut: shortcutText(t, c.shortcut),
        enabled: st.enabled,
        reason: st.reasonKey ? (tOrNull(t, st.reasonKey) ?? st.reasonKey) : null,
        icon: c.icon,
        tab: c.tab,
      });
    }
    for (const r of rows) {
      items.push({ kind: "step", id: `step:${r.step_id}`, label: nameOf(r), path: r.body, keywords: [r.op, r.step_id, r.summary], enabled: true, icon: iconFor(r.op) ?? "generic" });
    }
    const params = new Set<string>();
    for (const b of doc.tree.bodies) for (const s of b.steps) for (const p of Object.values(s.promotions ?? {})) params.add(p);
    for (const p of params) items.push({ kind: "param", id: `param:${p}`, label: p, path: t("cad.shell.palette.paramPath"), keywords: [], enabled: true });
    return items;
  }, [visible, stateOf, t, rows, nameOf, iconFor, doc.tree.bodies]);

  const runPaletteItem = useCallback(
    (it: PaletteItem) => {
      setPaletteOpen(false);
      if (it.kind === "command") {
        const c = catalog.commands.find((x) => x.id === it.id);
        if (c) run(c);
      } else if (it.kind === "step") {
        const id = it.id.slice("step:".length);
        actions.selectStep(id);
        beginEdit(id, null);
      } else {
        // Parámetros: el panel derecho sin herramienta los muestra todos.
        if (toolRef.current) finishTool("cancel");
        edit(null, (d) => selectStep(d, null));
      }
    },
    [catalog, run, actions, beginEdit, finishTool, edit],
  );

  const menuModel = useMemo(() => (menu ? contextMenuModel(catalog, menu.kind) : null), [menu, catalog]);

  /** Abre el menú sólo si el catálogo le da filas; si no, devuelve false y queda el menú nativo. */
  const openMenu = useCallback(
    (m: ContextMenuState): boolean => {
      if (contextMenuModel(catalog, m.kind).sections.length === 0) return false;
      setMenu(m);
      return true;
    },
    [catalog],
  );
  const openStepMenu = useCallback(
    (stepId: string, x: number, y: number): boolean => {
      const row = rows.find((r) => r.step_id === stepId);
      return openMenu({ kind: "step", stepId, x, y, header: row ? nameOf(row) : stepId });
    },
    [rows, nameOf, openMenu],
  );

  // ── Teclado ──────────────────────────────────────────────────────────────────
  const runRef = useRef(run);
  const runActionRef = useRef(runAction);
  const stateOfRef = useRef(stateOf);
  const currentTabRef = useRef(currentTab);
  const sketchRef = useRef(sketchActive);
  useEffect(() => {
    runRef.current = run;
    runActionRef.current = runAction;
    stateOfRef.current = stateOf;
    currentTabRef.current = currentTab;
    sketchRef.current = sketchActive;
  }, [run, runAction, stateOf, currentTab, sketchActive]);
  const enabledKeys = o.active && o.designVisible && !o.keyboardBusy && !paletteOpen && menu === null;
  useEffect(() => {
    if (!enabledKeys) return;
    const mac = isMacPlatform();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable || !!el.closest(".monaco-editor"));
      if (el?.closest('[role="dialog"]')) return;
      const chord = chordFromEvent(e, mac);
      if (!chord) return;
      const tabNow = currentTabRef.current;
      const cmd = resolveShortcut(keymap, chord, activeScopes(sketchRef.current ? "sketch" : tabNow === "script" ? "script" : "model"), typing);
      // Un comando apagado no se traga la tecla (Esc sin herramienta sigue vaciando la selección).
      if (cmd && stateOfRef.current(cmd).enabled) {
        e.preventDefault();
        runRef.current(cmd);
        return;
      }
      // Respaldo del ciclo común y de deshacer cuando el catálogo no trae esas teclas.
      const id = chordId(chord);
      if (!typing && id === "Enter" && toolRef.current) {
        e.preventDefault();
        runActionRef.current("accept");
      } else if (!typing && id === "Escape") {
        if (toolRef.current) {
          e.preventDefault();
          runActionRef.current("cancel");
        } else setFace(null);
      } else if (!typing && (id === "Mod+Z" || id === "Mod+Y" || id === "Mod+Shift+Z")) {
        e.preventDefault();
        runActionRef.current(id === "Mod+Z" ? "undo" : "redo");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabledKeys, keymap]);

  // ── Retroceso: árbol truncado para la vista previa ───────────────────────────
  const toolStepId = tool?.stepId ?? null;
  const offIds = useMemo(() => {
    if (!rolledBack) return null;
    const off = notEvaluatedWithTool(rows, rollback, toolStepId);
    return off.size > 0 ? off : null;
  }, [rolledBack, rows, rollback, toolStepId]);
  // CV-2: con el marcador en una marca de script (y sin herramienta abierta) la vista previa pide
  // `preview_until`; el árbol va truncado tras el paso de script (o entero si es el último).
  const until = toolStepId === null ? previewUntil(rollback) : null;
  const truncated: OpTree | null = useMemo(
    () => (offIds ? truncateTree(doc.tree, offIds) : until ? doc.tree : null),
    [offIds, doc.tree, until],
  );

  const paletteShortcut = shortcutText(t, catalog.commands.find((c) => c.action === "palette")?.shortcut ?? null);

  return {
    catalog,
    tabs,
    activeTab: currentTab,
    setActiveTab,
    stateOf,
    run,
    runAction,
    paletteOpen,
    setPaletteOpen,
    paletteItems,
    runPaletteItem,
    recents,
    paletteShortcut,
    menu,
    setMenu,
    openMenu,
    menuModel,
    openStepMenu,
    tool,
    toolNotice,
    /** CV-3: crea un paso con el comando (y su `preset`) y abre la herramienta; devuelve su id. */
    createStep: beginCreate,
    /** CV-4: cierra la herramienta aplicando antes `transform` a la copia de trabajo (Finalizar boceto). */
    finishWith: finishTool,
    acceptCurrent,
    cancelCurrent,
    beginEdit,
    rollback,
    setRollback,
    rolledBack,
    notEvaluatedIds: offIds,
    truncatedTree: truncated,
    previewUntil: until,
    viewSettings,
    updateView,
    planes,
    setPlanes,
    face,
    setFace,
    nameOf,
    iconFor,
    insertion,
  };
}
