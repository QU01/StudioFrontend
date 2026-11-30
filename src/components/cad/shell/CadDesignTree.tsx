"use client";

// CadDesignTree (CV-1; CV-0-CONTRATO-VISUAL §3.4) — árbol del diseño acoplado a la izquierda:
// raíz con el nombre del diseño · Origen (planos XY/XZ/YZ con su ojo y el punto de origen) ·
// Parámetros · Cuerpos (resultado, añadir, quitar, «Dibujar») · Historial con el marcador de
// retroceso. Sustituye a `OpTreePanel` en el editor (que se conserva por sus exportaciones).
//
// Reglas:
//   · Clic selecciona; doble clic (o Intro sobre la fila) edita: abre la herramienta de edición.
//   · Clic derecho / tecla Menú / Mayús+F10: menú contextual de paso (lo pinta el editor).
//   · Reordenar arrastrando dentro del mismo cuerpo (como antes).
//   · El marcador «Retroceso» se arrastra entre filas o se mueve con ↑/↓/Inicio/Fin con el foco en
//     su etiqueta; los pasos por debajo se ven en `--ink-dim` con «sin evaluar» (texto, no sólo color).
//   · Cada tipo de paso se pinta con `stepKinds` (registro por op; genérico por defecto).
//   · Con una propuesta de QUO pendiente el historial cede su sitio al diff (`diffOverlay`).

import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import type { CadDeviation, CadStep } from "@/lib/cadGenerators";
import type { StepSummary } from "@/lib/cadDocument";
import { evaluatedCount, moveRollback, rollbackAt, type Rollback } from "@/lib/cadRollback";
import { useT } from "@/lib/i18n";
import type { StepState } from "../OpTreePanel";
import { CadIcon } from "./CadIcon";
import { stepKind } from "./stepKinds";
import { MONO, focusRing } from "./shellUi";

export type OriginPlane = "XY" | "XZ" | "YZ";
const KNOWN_CAUSES: ReadonlySet<string> = new Set(["solido_invalido", "solido_vacio", "operacion_sin_efecto"]);
const DRAG_STEP = "application/x-cad-step";
const DRAG_ROLLBACK = "application/x-cad-rollback";

export interface CadDesignTreeProps {
  designName: string;
  rows: StepSummary[];
  bodies: string[];
  resultBody: string;
  stepStates: Record<string, StepState>;
  stepErrors: Record<string, string>;
  stepDeviations: Record<string, CadDeviation[]>;
  /** Icono del catálogo para un op (o null ⇒ el del registro o el genérico). */
  iconFor: (op: string) => string | null;
  /** Nombre visible del paso («Redondeo 2»). */
  nameOf: (row: StepSummary) => string;
  /** El schema conoce el op (si no, no se puede editar). */
  known: (op: string) => boolean;
  selectedStepId: string | null;
  toolStepId: string | null;
  rollback: Rollback;
  /** Pasos que la vista previa no evalúa (con herramienta abierta, su paso sí se evalúa). */
  notEvaluatedIds?: ReadonlySet<string> | null;
  onRollback: (rb: Rollback) => void;
  readOnly: boolean;
  paramsCount: number;
  originPlanes: Record<OriginPlane, boolean>;
  onTogglePlane: (plane: OriginPlane) => void;
  onSelect: (stepId: string) => void;
  onEdit: (stepId: string) => void;
  /** Abre el menú contextual del paso; false si el catálogo no le da filas. */
  onStepMenu: (stepId: string, x: number, y: number) => boolean;
  onMove: (stepId: string, newIndex: number) => void;
  onAddBody: () => void;
  onRemoveBody: (name: string) => void;
  onSetResultBody: (name: string) => void;
  onDraw: () => void;
  onShowParams: () => void;
  /** Con propuesta de QUO pendiente: el diff sustituye al historial. */
  diffOverlay?: ReactNode;
  /**
   * Sustituye el historial (degradación: sin catálogo de comandos completo el editor pone aquí el
   * árbol clásico con su menú «Añadir», suprimir y borrar).
   */
  historyOverride?: ReactNode;
  tab: "tree" | "solids";
  onTab: (tab: "tree" | "solids") => void;
  solidsCount: number;
  solidsPanel: ReactNode;
  /** Cajón (pantallas estrechas): se superpone al visor. */
  overlay?: boolean;
  /** CV-2: paso completo (los tipos registrados, p. ej. `script`, leen sus campos). */
  stepOf?: (stepId: string) => CadStep | null;
  /** CV-2: estado del worker por id de estado, también `"<step_id>:<marca>"`. */
  stateOf?: (stateId: string) => string | undefined;
  /** CV-2: fallo de la última regeneración dentro de un paso (`{stepId, mark}`). */
  failedMark?: { stepId: string; mark: string } | null;
  /** CV-3: estado de referencia del paso (conservada, por revisar, perdida, sin evaluar por una perdida). */
  refStateOf?: (stepId: string) => "coincide" | "aproximada" | "perdida" | "skipped" | null;
  /** CV-3: texto del aviso de una referencia por revisar (diferencia medida). */
  refTitleOf?: (stepId: string) => string | undefined;
}

const rowBase = "flex w-full items-center text-left hover:bg-[var(--surface-2)] hover:text-[var(--ink-primary)]";

export function CadDesignTree(props: CadDesignTreeProps) {
  const t = useT();
  const { rows, rollback, onRollback, readOnly } = props;
  const [openOrigin, setOpenOrigin] = useState(true);
  const [openBodies, setOpenBodies] = useState(false);
  const [dropHint, setDropHint] = useState<{ stepId: string; after: boolean } | null>(null);
  const evaluated = evaluatedCount(rows, rollback);

  const segment = (key: "tree" | "solids", label: string) => {
    const on = props.tab === key;
    return (
      <button
        key={key}
        type="button"
        role="tab"
        aria-selected={on}
        onClick={() => props.onTab(key)}
        className={focusRing}
        style={{ height: 26, padding: "0 10px", border: 0, borderRadius: "var(--radius-sm)", background: on ? "var(--surface-3)" : "transparent", color: on ? "var(--ink-primary)" : "var(--ink-muted)", fontWeight: on ? 600 : 400, fontSize: "12px", cursor: "pointer" }}
      >
        {label}
      </button>
    );
  };

  const onRowDrop = (e: DragEvent, row: StepSummary, index: number) => {
    e.preventDefault();
    setDropHint(null);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    if (e.dataTransfer.types.includes(DRAG_ROLLBACK)) {
      onRollback(rollbackAt(rows, after ? index + 1 : index));
      return;
    }
    const stepId = e.dataTransfer.getData(DRAG_STEP);
    if (!stepId || readOnly) return;
    const from = rows.find((r) => r.step_id === stepId);
    if (!from || from.body !== row.body || from.step_id === row.step_id) return;
    let target = row.index + (after ? 1 : 0);
    if (from.index < target) target -= 1;
    props.onMove(stepId, target);
  };

  const marker = (
    <div
      key="rollback"
      className="flex items-center"
      style={{ padding: "5px 10px", gap: 8 }}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_ROLLBACK, "1");
        e.dataTransfer.effectAllowed = "move";
      }}
      title={t("cad.shell.tree.rollbackTitle")}
    >
      <span aria-hidden="true" style={{ flex: 1, height: 2, background: "var(--electric)" }} />
      <button
        type="button"
        aria-label={`${t("cad.shell.tree.rollback")} · ${t("cad.shell.tree.rollbackTitle")}`}
        onKeyDown={(e: KeyboardEvent) => {
          const map: Record<string, "up" | "down" | "home" | "end"> = { ArrowUp: "up", ArrowDown: "down", Home: "home", End: "end" };
          const m = map[e.key];
          if (!m) return;
          e.preventDefault();
          onRollback(moveRollback(rows, rollback, m));
        }}
        className={focusRing}
        style={{ cursor: "grab", border: 0, background: "var(--electric)", color: "var(--surface-0)", fontSize: "10.5px", fontWeight: 600, borderRadius: "var(--radius-xs)", padding: "1px 8px" }}
      >
        {t("cad.shell.tree.rollback")}
      </button>
    </div>
  );

  const stepRow = (row: StepSummary, index: number) => {
    const kind = stepKind(row.op);
    const editing = props.toolStepId === row.step_id;
    const selected = props.selectedStepId === row.step_id;
    const below = props.notEvaluatedIds !== undefined ? !!props.notEvaluatedIds?.has(row.step_id) : index >= evaluated;
    const state = props.stepStates[row.step_id];
    const known = props.known(row.op) || !!kind;
    const name = props.nameOf(row);
    const icon = kind?.icon ?? props.iconFor(row.op) ?? "generic";
    const failed = state === "failed";
    const refState = props.refStateOf?.(row.step_id) ?? null;
    const color = below || !row.enabled ? "var(--ink-dim)" : editing || selected ? "var(--ink-primary)" : kind?.tone === "script" ? "var(--script)" : "var(--ink-muted)";
    const status = editing
      ? { text: t("cad.shell.tree.editing"), color: "var(--electric-bright)" }
      : failed
        ? { text: t("cad.shell.tree.failed"), color: "var(--error)" }
        : refState === "perdida"
          ? { text: t("cad.refs.state.perdida"), color: "var(--error)" }
          : refState === "skipped"
            ? { text: t("cad.refs.state.skipped"), color: "var(--ink-dim)" }
            : below
          ? { text: t("cad.shell.tree.notEvaluated"), color: "var(--ink-dim)" }
          : !row.enabled
            ? { text: t("cad.shell.tree.disabled"), color: "var(--ink-dim)" }
            : null;
    const ctx = {
      step: props.stepOf?.(row.step_id) ?? { step_id: row.step_id, op: row.op },
      name,
      selected,
      editing,
      notEvaluated: below,
      stateOf: props.stateOf,
      rollbackMark: rollback.kind === "mark" && rollback.stepId === row.step_id ? rollback.mark : null,
      onRollbackMark: (mark: string | null) => onRollback(mark ? { kind: "mark", stepId: row.step_id, mark } : { kind: "after", stepId: row.step_id }),
      failedMark: props.failedMark && props.failedMark.stepId === row.step_id ? props.failedMark.mark : null,
    };
    const hint = dropHint?.stepId === row.step_id ? dropHint : null;
    const devs = props.stepDeviations[row.step_id] ?? [];
    return (
      <div key={row.step_id} className="flex flex-col">
        <div
          role="treeitem"
          aria-selected={selected}
          aria-level={2}
          tabIndex={0}
          title={known ? undefined : t("cad.shell.tree.unknownStep")}
          draggable={!readOnly}
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_STEP, row.step_id);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => {
            e.preventDefault();
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const after = e.clientY > rect.top + rect.height / 2;
            if (!hint || hint.after !== after) setDropHint({ stepId: row.step_id, after });
          }}
          onDragLeave={() => setDropHint(null)}
          onDrop={(e) => onRowDrop(e, row, index)}
          onClick={() => props.onSelect(row.step_id)}
          onDoubleClick={() => (known && !readOnly ? props.onEdit(row.step_id) : undefined)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && known && !readOnly) {
              e.preventDefault();
              props.onEdit(row.step_id);
            } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
              e.preventDefault();
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              props.onStepMenu(row.step_id, r.left + 24, r.bottom);
            }
          }}
          onContextMenu={(e) => {
            props.onSelect(row.step_id);
            // Sin filas en el catálogo para «paso» queda el menú nativo (degradación).
            if (props.onStepMenu(row.step_id, e.clientX, e.clientY)) e.preventDefault();
          }}
          className={`${rowBase} ${focusRing}`}
          style={{
            minHeight: 28,
            padding: "0 10px",
            gap: 8,
            fontSize: "12.5px",
            color,
            cursor: "pointer",
            background: editing ? "var(--selection-bg)" : selected ? "var(--surface-2)" : undefined,
            boxShadow: editing ? "inset 2px 0 0 var(--electric)" : hint ? `inset 0 ${hint.after ? -2 : 2}px 0 var(--electric-dim)` : undefined,
          }}
        >
          <span aria-hidden="true" style={{ width: 14, flex: "none" }} />
          <CadIcon name={icon} style={failed ? { color: "var(--error)" } : undefined} />
          <span className="min-w-0 flex-1 truncate" style={{ textDecoration: !row.enabled ? "line-through" : undefined }}>
            {name}
          </span>
          {kind?.renderBadge ? kind.renderBadge(ctx) : null}
          {refState === "coincide" || refState === "aproximada" ? (
            <span
              role="img"
              aria-label={t(`cad.refs.state.${refState}`)}
              title={refState === "aproximada" ? (props.refTitleOf?.(row.step_id) ?? t("cad.refs.state.aproximada")) : t("cad.refs.state.coincide")}
              className="inline-flex shrink-0"
              style={{ color: refState === "coincide" ? "var(--success)" : "var(--warning)" }}
            >
              <CadIcon name={refState === "coincide" ? "check" : "warning"} />
            </span>
          ) : null}
          {status ? (
            <span className="shrink-0" style={{ fontSize: "11px", color: status.color }}>
              {failed ? <CadIcon name="cancel" style={{ verticalAlign: "-2px", marginRight: 3 }} /> : null}
              {refState === "perdida" && !failed ? (
                <span role="img" aria-label={t("cad.refs.state.perdidaLabel")} className="inline-flex" style={{ verticalAlign: "-2px", marginRight: 3 }}>
                  <CadIcon name="link-broken" />
                </span>
              ) : null}
              {status.text}
            </span>
          ) : (
            <span className="max-w-[45%] shrink truncate" style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-dim)" }}>
              {row.summary}
            </span>
          )}
        </div>
        {kind?.renderChildren ? kind.renderChildren(ctx) : null}
        {props.stepErrors[row.step_id] ? (
          <div role="alert" style={{ padding: "2px 10px 6px 46px", fontSize: "11.5px", color: "var(--error)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {props.stepErrors[row.step_id]}
          </div>
        ) : null}
        {devs.map((dev, i) => {
          const causa = typeof dev.causa === "string" ? dev.causa : "";
          const text = KNOWN_CAUSES.has(causa) ? t(`cad.tree.deviation.${causa}`) : typeof dev.detalle === "string" && dev.detalle ? dev.detalle : causa;
          return text ? (
            <div key={i} style={{ padding: "0 10px 4px 46px", fontSize: "11px", color: causa === "solido_invalido" ? "var(--error)" : "var(--warning)" }}>
              <CadIcon name="warning" style={{ verticalAlign: "-2px", marginRight: 4 }} />
              {text}
            </div>
          ) : null;
        })}
      </div>
    );
  };

  const history: ReactNode[] = [];
  let lastBody: string | null = null;
  rows.forEach((row, i) => {
    if (i === evaluated && evaluated < rows.length) history.push(marker);
    if (props.bodies.length > 1 && row.body !== lastBody) {
      history.push(
        <div key={`body:${row.body}`} style={{ padding: "6px 12px 2px", fontSize: "11px", color: "var(--ink-dim)", fontFamily: MONO }}>
          {t("cad.shell.tree.bodyHeader", { name: row.body })}
        </div>,
      );
    }
    lastBody = row.body;
    history.push(stepRow(row, i));
  });
  if (evaluated >= rows.length && rows.length > 0) history.push(marker);

  const planeLabel: Record<OriginPlane, string> = { XY: t("cad.shell.tree.planeXY"), XZ: t("cad.shell.tree.planeXZ"), YZ: t("cad.shell.tree.planeYZ") };
  const planeIcon: Record<OriginPlane, string> = { XY: "plane", XZ: "plane-front", YZ: "plane-side" };

  return (
    <aside
      aria-label={t("cad.shell.tree.label")}
      className="flex min-h-0 flex-col"
      style={{
        flex: "1 1 280px",
        maxWidth: 300,
        minWidth: 240,
        background: "var(--surface-1)",
        borderRight: "1px solid var(--border)",
        ...(props.overlay ? { position: "absolute", left: 0, top: 0, bottom: 0, zIndex: 30, width: 300, boxShadow: "var(--cad-shadow-float)" } : {}),
      }}
    >
      <div role="tablist" aria-label={t("cad.shell.tree.tabs")} className="flex shrink-0 items-center" style={{ height: 36, padding: "0 8px", gap: 2, borderBottom: "1px solid var(--border)" }}>
        {segment("tree", t("cad.shell.tree.tree"))}
        {segment("solids", `${t("cad.shell.tree.solids")} · ${props.solidsCount}`)}
      </div>
      {props.tab === "solids" ? (
        <div className="min-h-0 flex-1 overflow-y-auto">{props.solidsPanel}</div>
      ) : (
        <div role="tree" aria-label={t("cad.shell.tree.label")} className="min-h-0 flex-1 overflow-y-auto">
          <div style={{ padding: "6px 0" }}>
            <div className={rowBase} style={{ minHeight: 28, padding: "0 10px", gap: 8, fontSize: "12.5px", fontWeight: 600, color: "var(--ink-primary)" }}>
              <CadIcon name="chevron-down" />
              <span className="truncate" style={{ fontFamily: MONO }}>{props.designName}</span>
            </div>
            <button type="button" aria-expanded={openOrigin} onClick={() => setOpenOrigin((o) => !o)} className={`${rowBase} ${focusRing}`} style={{ minHeight: 28, padding: "0 10px 0 26px", gap: 8, fontSize: "12.5px", color: "var(--ink-muted)", border: 0, background: "transparent", cursor: "pointer" }}>
              <CadIcon name={openOrigin ? "chevron-down" : "chevron-right"} />
              <CadIcon name="origin" />
              <span>{t("cad.shell.tree.origin")}</span>
            </button>
            {openOrigin ? (
              <>
                {(["XY", "XZ", "YZ"] as const).map((p) => {
                  const on = props.originPlanes[p];
                  return (
                    <div key={p} className={rowBase} style={{ minHeight: 28, padding: "0 10px 0 62px", gap: 8, fontSize: "12.5px", color: on ? "var(--ink-muted)" : "var(--ink-dim)" }}>
                      <CadIcon name={planeIcon[p]} style={on ? { color: "var(--electric-bright)" } : undefined} />
                      <span className="flex-1 truncate">{planeLabel[p]}</span>
                      <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-dim)" }}>{p}</span>
                      <button
                        type="button"
                        aria-pressed={on}
                        aria-label={`${planeLabel[p]} · ${on ? t("cad.shell.tree.visible") : t("cad.shell.tree.hidden")}`}
                        title={on ? t("cad.shell.tree.visible") : t("cad.shell.tree.hidden")}
                        onClick={() => props.onTogglePlane(p)}
                        className={focusRing}
                        style={{ border: 0, background: "transparent", color: on ? "var(--ink-muted)" : "var(--ink-dim)", cursor: "pointer", padding: 2, display: "inline-flex" }}
                      >
                        <CadIcon name={on ? "eye" : "eye-off"} />
                      </button>
                    </div>
                  );
                })}
                <div className={rowBase} style={{ minHeight: 28, padding: "0 10px 0 62px", gap: 8, fontSize: "12.5px", color: "var(--ink-muted)" }}>
                  <CadIcon name="point" />
                  <span>{t("cad.shell.tree.originPoint")}</span>
                </div>
              </>
            ) : null}
            <button type="button" onClick={props.onShowParams} className={`${rowBase} ${focusRing}`} style={{ minHeight: 28, padding: "0 10px 0 26px", gap: 8, fontSize: "12.5px", color: "var(--ink-muted)", border: 0, background: "transparent", cursor: "pointer" }}>
              <span aria-hidden="true" style={{ width: 14 }} />
              <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-dim)", width: 14 }}>fx</span>
              <span className="flex-1">{t("cad.shell.tree.params")}</span>
              <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-dim)" }}>{props.paramsCount}</span>
            </button>
            <button type="button" aria-expanded={openBodies} onClick={() => setOpenBodies((o) => !o)} className={`${rowBase} ${focusRing}`} style={{ minHeight: 28, padding: "0 10px 0 26px", gap: 8, fontSize: "12.5px", color: "var(--ink-muted)", border: 0, background: "transparent", cursor: "pointer" }}>
              <CadIcon name={openBodies ? "chevron-down" : "chevron-right"} />
              <CadIcon name="bodies" />
              <span className="flex-1">{t("cad.shell.tree.bodies")}</span>
              <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-dim)" }}>{rows.length === 0 ? t("cad.shell.tree.noneYet") : props.bodies.length}</span>
            </button>
            {openBodies ? (
              <div className="flex flex-col">
                {props.bodies.map((b) => (
                  <div key={b} className={rowBase} style={{ minHeight: 28, padding: "0 10px 0 62px", gap: 6, fontSize: "12.5px", color: "var(--ink-muted)" }}>
                    <span className="min-w-0 flex-1 truncate" style={{ fontFamily: MONO }}>{b}</span>
                    {b === props.resultBody ? (
                      <span style={{ fontSize: "10.5px", color: "var(--success)", border: "1px solid var(--border-strong)", borderRadius: "var(--radius-xs)", padding: "0 5px" }}>{t("cad.shell.tree.resultBody")}</span>
                    ) : !readOnly ? (
                      <button type="button" onClick={() => props.onSetResultBody(b)} title={t("cad.shell.tree.setResult")} aria-label={`${t("cad.shell.tree.setResult")} · ${b}`} className={focusRing} style={{ border: 0, background: "transparent", color: "var(--ink-dim)", cursor: "pointer", padding: 2, display: "inline-flex" }}>
                        <CadIcon name="finish" />
                      </button>
                    ) : null}
                    {!readOnly && props.bodies.length > 1 ? (
                      <button type="button" onClick={() => props.onRemoveBody(b)} title={t("cad.shell.tree.removeBody")} aria-label={`${t("cad.shell.tree.removeBody")} · ${b}`} className={focusRing} style={{ border: 0, background: "transparent", color: "var(--ink-dim)", cursor: "pointer", padding: 2, display: "inline-flex" }}>
                        <CadIcon name="delete" />
                      </button>
                    ) : null}
                  </div>
                ))}
                {!readOnly ? (
                  <div className="flex" style={{ gap: 6, padding: "4px 10px 4px 62px" }}>
                    <button type="button" onClick={props.onAddBody} className={`hover:text-[var(--ink-primary)] ${focusRing}`} style={{ border: "1px solid var(--border-strong)", borderRadius: "var(--radius-control)", background: "transparent", color: "var(--ink-muted)", fontSize: "11.5px", padding: "2px 8px", cursor: "pointer" }}>
                      {t("cad.shell.tree.addBody")}
                    </button>
                    <button type="button" onClick={props.onDraw} className={`hover:text-[var(--ink-primary)] ${focusRing}`} style={{ border: "1px solid var(--border-strong)", borderRadius: "var(--radius-control)", background: "transparent", color: "var(--ink-muted)", fontSize: "11.5px", padding: "2px 8px", cursor: "pointer" }}>
                      {t("cad.shell.tree.draw")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="flex items-center" style={{ padding: "8px 12px 4px", borderTop: "1px solid var(--border)", gap: 8 }}>
            <span className="flex-1" style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-dim)" }}>{t("cad.shell.tree.history")}</span>
          </div>
          {props.historyOverride ? (
            props.historyOverride
          ) : props.diffOverlay ? (
            <div className="flex flex-col" style={{ gap: 6, padding: "0 8px 8px" }}>
              <div role="status" style={{ fontSize: "11.5px", color: "var(--warning)", padding: "0 4px" }}>{t("cad.shell.tree.proposalReadOnly")}</div>
              {props.diffOverlay}
            </div>
          ) : rows.length === 0 ? (
            <div style={{ padding: "6px 12px", fontSize: "12px", color: "var(--ink-dim)" }}>{t("cad.shell.tree.emptyHistory")}</div>
          ) : (
            <div className="flex flex-col" style={{ paddingBottom: 12 }}>{history}</div>
          )}
        </div>
      )}
    </aside>
  );
}
