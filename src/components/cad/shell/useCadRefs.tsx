"use client";

// useCadRefs (CV-3) — selección directa y referencias en el editor, en un solo sitio.
//
// Junta las piezas para que `CadEditor` sólo las enhebre (no crece con la lógica):
//   · campos de selección del paso abierto (`RefSlots`) conectados al visor (`useRefPicking`);
//   · aristas y vértices elegibles con preselección (`viewer/useEntityPicking`), con el filtro de
//     la barra de estado fuera de herramienta y con lo que acepte el slot dentro;
//   · estado de referencia por paso para el árbol (conservada · por revisar · perdida · sin evaluar);
//   · «Volver a elegir», «Comprobar referencias», «Seleccionar otra» y «Nuevo boceto» sobre una cara.

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import type { CadWorkplane, OpTree } from "@/lib/cadGenerators";
import type { CadCommand, CadCommandCatalog } from "@/lib/cadCommands";
import { findStep, updateStep, type CadDocument, type StepSummary } from "@/lib/cadDocument";
import type { Candidate, PickKind } from "@/lib/cadPick";
import {
  acceptApproximate,
  afterScript,
  deltaParts,
  isRefField,
  lostReferenceSteps,
  parseAt,
  refsAt,
  refsPatch,
  removeRefAt,
  slotAccepts,
  stepRefState,
  visibleSlots,
  type CadRefRow,
  type StepRefState,
} from "@/lib/cadRefs";
import type { SelectionFilter } from "@/lib/cadNavigation";
import type { Translate } from "@/lib/i18n";
import type { CadViewerApi } from "../CadViewer";
import { useEntityPicking, useMeshEdges, type PickGhost } from "../viewer/useEntityPicking";
import { RefSlots, type RefSlot } from "./RefSlots";
import { SOLID_SLOT, useRefPicking } from "./useRefPicking";

export interface CadRefsOptions {
  t: Translate;
  draftId: string;
  sessionId: string;
  doc: CadDocument;
  docRef: { current: CadDocument };
  edit: (key: string | null, fn: (d: CadDocument) => CadDocument) => boolean;
  paramValues: (d: CadDocument) => Record<string, number>; // cad-copy-allow (tipo, no texto)
  readOnly: boolean;
  rows: StepSummary[];
  regen: { nonce: string | null; tree: OpTree | null; edgesUrl: string | null; refs: CadRefRow[]; stepStatus: Record<string, string> };
  shell: {
    tool: { stepId: string; kind?: string } | null;
    catalog: CadCommandCatalog;
    filter: SelectionFilter;
    face: { face: number; entry: { geom?: string } | null; nonce: string | null } | null;
    createStep: (cmd: CadCommand) => string | null;
    beginEdit: (stepId: string, commandId?: string | null) => void;
  };
  viewerApi: MutableRefObject<CadViewerApi | null>;
  /** El visor muestra la malla principal (sin retroceso, picking de selector ni propuesta). */
  viewerOnRegen: boolean;
}

export interface CadRefsBridge {
  selectOther: () => boolean;
  repick: (stepId: string) => void;
  refsCheck: () => void;
  sketchOnFace: () => boolean;
}

function opCommand(catalog: CadCommandCatalog, op: string): CadCommand | null {
  return catalog.commands.find((c) => c.kind === "op" && c.op === op && !c.variantOf) ?? null;
}

export function useCadRefs(o: CadRefsOptions) {
  const { t, doc, docRef, edit, readOnly, rows, regen, shell, viewerApi } = o;
  const picking = useRefPicking({ t, draftId: o.draftId, sessionId: o.sessionId, docRef, edit, paramValues: o.paramValues });
  const [entitySel, setEntitySel] = useState<{ cand: Candidate; nonce: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Cerrar la herramienta (o cambiar de paso) cierra el slot activo.
  const toolStepId = shell.tool?.stepId ?? null;
  const pickingStep = picking.active?.stepId ?? null;
  const deactivate = picking.deactivate;
  useEffect(() => {
    if (pickingStep !== null && pickingStep !== toolStepId) deactivate();
  }, [pickingStep, toolStepId, deactivate]);

  // ── Estado de referencia por paso ────────────────────────────────────────────
  const stateOf = useCallback((stepId: string): StepRefState | null => stepRefState(stepId, regen.refs, regen.stepStatus), [regen.refs, regen.stepStatus]);
  const titleOf = useCallback(
    (stepId: string): string | undefined => {
      const row = regen.refs.find((r) => r.step_id === stepId && r.status === "aproximada");
      if (!row) return undefined;
      const p = deltaParts(row);
      const diff = [p.moved ? t("cad.refs.moved", { mm: p.moved }) : null, p.radius ? t("cad.refs.radius", { pct: p.radius }) : null, p.size ? t("cad.refs.size", { pct: p.size }) : null].filter(Boolean).join(", ");
      return `${t("cad.refs.state.aproximada")}: ${diff || t("cad.refs.unchanged")}`;
    },
    [regen.refs, t],
  );
  const lostSteps = useMemo(() => lostReferenceSteps(regen.refs, regen.stepStatus), [regen.refs, regen.stepStatus]);

  // ── Visor: aristas/vértices de la malla principal y del estado anterior al paso ─────────
  const mainEdges = useMeshEdges(regen.edgesUrl);
  const pickEdges = useMeshEdges(picking.preview?.edgesUrl ?? null);
  const filterKind: PickKind | null = shell.filter === "edges" ? "edge" : shell.filter === "vertices" ? "vertex" : null;
  const outsideActive = o.viewerOnRegen && shell.tool === null && filterKind !== null && !picking.active;
  const selectedMain = useMemo(() => (entitySel && entitySel.nonce === regen.nonce && filterKind === entitySel.cand.kind ? [entitySel.cand] : []), [entitySel, regen.nonce, filterKind]);
  const onMainPick = useCallback(
    (c: Candidate, info: { other: boolean }) => setEntitySel((cur) => (!info.other && cur && cur.cand.kind === c.kind && cur.cand.index === c.index ? null : { cand: c, nonce: regen.nonce })),
    [regen.nonce],
  );
  const main = useEntityPicking({
    apiRef: viewerApi,
    active: outsideActive,
    accepts: filterKind ? [filterKind] : [],
    edges: mainEdges,
    selected: selectedMain,
    meshKey: regen.nonce,
    onPick: onMainPick,
  });

  // Fantasmas «Aquí estaba» del paso abierto con referencias perdidas.
  const ghosts = useMemo((): PickGhost[] => {
    if (!toolStepId) return [];
    const step = findStep(doc.tree, toolStepId)?.step;
    const out: PickGhost[] = [];
    for (const row of regen.refs) {
      if (row.step_id !== toolStepId || row.status !== "perdida") continue;
      const at = parseAt(row.at);
      const ref = at ? refsAt(step, at.field)[at.index] : null;
      if (ref && "fp" in ref) out.push({ fp: ref.fp, tone: "error" });
      if (row.nearest) out.push({ fp: row.nearest, tone: "warning" });
    }
    return out;
  }, [toolStepId, doc.tree, regen.refs]);
  const NO_SELECTED = useMemo<Candidate[]>(() => [], []);
  const slot = useEntityPicking({
    apiRef: viewerApi,
    active: picking.ready,
    accepts: picking.kinds,
    edges: pickEdges,
    selected: NO_SELECTED,
    ghosts: picking.active ? undefined : ghosts,
    meshKey: picking.preview?.nonce ?? regen.nonce,
    onPick: picking.onPick,
  });

  // ── Panel del paso abierto ───────────────────────────────────────────────────
  const toolStep = toolStepId ? (findStep(doc.tree, toolStepId)?.step ?? null) : null;
  const slots = useMemo((): RefSlot[] => {
    if (!toolStep) return [];
    const cmd = opCommand(shell.catalog, toolStep.op);
    return cmd ? visibleSlots(toolStep, cmd.slots.filter((s) => isRefField(s.field))) : [];
  }, [toolStep, shell.catalog]);
  const showSolid = !!toolStep && afterScript(doc.tree, toolStep.step_id);

  // La cara elegida ANTES de lanzar el comando ocupa el primer slot que acepta caras (CV-1, paso 6),
  // si el paso nuevo va justo detrás del estado que mallaba la vista previa principal.
  const autoFilled = useRef<string | null>(null);
  const toolKind = shell.tool?.kind ?? null;
  const fillFromFace = picking.fillFromFace;
  useEffect(() => {
    if (!toolStepId || toolKind !== "create" || autoFilled.current === toolStepId) return;
    autoFilled.current = toolStepId;
    const face = shell.face;
    const first = slots[0];
    const tree = regen.tree;
    // Lo elegido antes: una cara (filtro Caras) o una arista/vértice (filtros Aristas/Vértices).
    const ent = selectedMain[0];
    const pre = face && face.nonce === regen.nonce
      ? { kind: "face" as const, index: face.face, geom: face.entry?.geom ?? null }
      : ent && (ent.kind === "edge" || ent.kind === "vertex") ? { kind: ent.kind, index: ent.index, geom: ent.geom ?? null } : null;
    if (!pre || !first || !tree || !slotAccepts(first, pre.kind, pre.geom)) return;
    const loc = findStep(docRef.current.tree, toolStepId);
    const body = tree.bodies.find((b) => b.name === loc?.body.name);
    const last = [...(body?.steps ?? [])].reverse().find((s) => s.enabled !== false)?.step_id ?? null;
    const prev = loc ? [...loc.body.steps.slice(0, loc.index)].reverse().find((s) => s.enabled !== false)?.step_id ?? null : null;
    if (!loc || !last || prev !== last || loc.body.name !== tree.result_body) return;
    void Promise.resolve().then(() => fillFromFace(toolStepId, first.field, tree, last, pre.index, regen.nonce, pre.kind, first));
  }, [toolStepId, toolKind, slots, shell.face, selectedMain, regen.nonce, regen.tree, docRef, fillFromFace]);
  const panel: ReactNode = toolStep && (slots.length > 0 || showSolid) ? (
    <RefSlots
      step={toolStep}
      slots={slots}
      rows={regen.refs}
      active={picking.active && picking.active.stepId === toolStep.step_id ? { field: picking.active.field, replaceIndex: picking.active.replaceIndex } : null}
      loading={!!picking.preview?.loading}
      readOnly={readOnly}
      onActivate={(s, replaceIndex) => picking.activate(toolStep.step_id, s.field, s, replaceIndex)}
      onRemove={(field, index) =>
        edit(`${toolStep.step_id}:${field}`, (d) => {
          const step = findStep(d.tree, toolStep.step_id)?.step;
          return step ? updateStep(d, toolStep.step_id, refsPatch(field, removeRefAt(refsAt(step, field), index))) : d;
        })
      }
      onAcceptApprox={(field, index, row) =>
        edit(`${toolStep.step_id}:${field}`, (d) => {
          const step = findStep(d.tree, toolStep.step_id)?.step;
          return step ? updateStep(d, toolStep.step_id, refsPatch(field, acceptApproximate(refsAt(step, field), index, row))) : d;
        })
      }
      solid={showSolid ? {
        set: !!toolStep.solid_ref,
        active: picking.active?.field === "solid_ref",
        onActivate: () => picking.activate(toolStep.step_id, "solid_ref", SOLID_SLOT),
        onClear: () => edit(`${toolStep.step_id}:solid_ref`, (d) => updateStep(d, toolStep.step_id, { solid_ref: null })),
      } : null}
    />
  ) : null;

  // ── Selección de arista o vértice fuera de herramienta (panel «Selección») ──────
  const selection = useMemo(() => {
    const c = selectedMain[0];
    if (!c || !mainEdges) return null;
    if (c.kind === "edge") {
      const e = mainEdges.edges.find((x) => x.edge === c.index);
      if (!e) return null;
      const typeKey = `cad.refs.geom.edge.${e.geom}`;
      const type = t(typeKey) === typeKey ? t("cad.refs.kind.edge") : t(typeKey);
      return { title: t("cad.refs.selection.edge"), rows: [[t("cad.refs.selection.type"), type], [t("cad.refs.selection.length"), typeof e.length === "number" ? `${Math.round(e.length * 100) / 100} mm` : "—"]] as Array<[string, string]> };
    }
    const v = mainEdges.vertices.find((x) => x.vertex === c.index);
    if (!v) return null;
    return { title: t("cad.refs.selection.vertex"), rows: [[t("cad.refs.selection.position"), `(${v.p.map((n) => Math.round(n * 100) / 100).join(", ")})`]] as Array<[string, string]> };
  }, [selectedMain, mainEdges, t]);

  // ── Puente con la carcasa (acciones de la cinta, paleta y menú contextual) ─────
  const repick = useCallback(
    (stepId: string) => {
      const row = regen.refs.find((r) => r.step_id === stepId && r.status === "perdida");
      const at = parseAt(row?.at);
      shell.beginEdit(stepId);
      const step = findStep(docRef.current.tree, stepId)?.step;
      const cmd = step ? opCommand(shell.catalog, step.op) : null;
      const s = cmd?.slots.find((x) => x.field === (at?.field ?? "refs")) ?? cmd?.slots.find((x) => isRefField(x.field));
      if (s) picking.activate(stepId, s.field, s, at ? at.index : null);
    },
    [regen.refs, shell, docRef, picking],
  );
  const refsCheck = useCallback(() => {
    const target = rows.find((r) => stateOf(r.step_id) === "perdida") ?? rows.find((r) => stateOf(r.step_id) === "aproximada");
    if (!target) {
      setNotice(t("cad.refs.noProblems"));
      return;
    }
    setNotice(null);
    shell.beginEdit(target.step_id);
  }, [rows, stateOf, shell, t]);
  const sketchOnFace = useCallback((): boolean => {
    const face = shell.face;
    if (!face || face.nonce !== regen.nonce || face.entry?.geom !== "PLANE" || !regen.tree) return false;
    const wp = opCommand(shell.catalog, "workplane");
    if (!wp) return false;
    const tree = regen.tree;
    const body = tree.bodies.find((b) => b.name === tree.result_body) ?? tree.bodies[tree.bodies.length - 1];
    const last = [...(body?.steps ?? [])].reverse().find((s) => s.enabled !== false)?.step_id ?? null;
    const id = shell.createStep({ ...wp, preset: { plane: null } });
    if (!id) return true;
    const loc = findStep(docRef.current.tree, id);
    const prev = loc ? [...loc.body.steps.slice(0, loc.index)].reverse().find((s) => s.enabled !== false)?.step_id ?? null : null;
    const slotDef = wp.slots.find((s) => s.field === "face_ref") ?? { field: "face_ref", accepts: ["face"], geom: ["PLANE"], max: 1 };
    // La cara se eligió en la malla del árbol completo: sólo vale si el plano va justo detrás del
    // último paso de ese cuerpo; si no, se pide en el visor sobre el estado anterior al plano.
    if (loc && body && loc.body.name === body.name && prev === last && last) picking.fillFromFace(id, "face_ref", tree, last, face.face, regen.nonce);
    else picking.activate(id, "face_ref", slotDef);
    return true;
  }, [shell, regen.nonce, regen.tree, docRef, picking]);
  const selectOther = useCallback((): boolean => (picking.ready ? slot.selectOther() : main.selectOther()), [picking.ready, slot, main]);
  const bridge: CadRefsBridge = { selectOther, repick, refsCheck, sketchOnFace };

  const viewer: { url: string; meshIndexUrl: string | null; workplanes: CadWorkplane[] } | null =
    picking.active && picking.preview?.url ? { url: picking.preview.url, meshIndexUrl: picking.preview.meshIndexUrl, workplanes: [] } : null;
  return {
    panel,
    viewer,
    /** El visor espera la malla del estado anterior al paso (overlay «Regenerando»). */
    viewerLoading: !!picking.active && !!picking.preview?.loading,
    /** Hay un slot activo: el visor no debe hacer su propio picking de caras. */
    slotActive: picking.active !== null,
    entityActive: outsideActive,
    stateOf,
    titleOf,
    lostSteps,
    selection,
    /** CV-5 (Medir): arista o vértice elegido en la malla principal (filtros Aristas/Vértices). */
    selectedEntity: selectedMain[0] ?? null,
    hoverMain: main.hover,
    notice: picking.notice ?? notice,
    clearNotice: () => {
      picking.setNotice(null);
      setNotice(null);
    },
    bridge,
  };
}
