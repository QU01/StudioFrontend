"use client";

// SketchPanel (CV-4; CV-0-CONTRATO-VISUAL §3.8 «Panel de boceto») — panel derecho con un boceto
// abierto: estado (grados de libertad con barra y texto), plano, restricciones (visibles y
// borrables, con su estado), cotas (con el parámetro promovido y el aviso de que una campaña no lo
// varía), lo que impide terminar, la leyenda de colores (con el trazo, no sólo el color) y el pie
// Cancelar boceto / Finalizar boceto.

import type { ReactNode } from "react";
import { dimensionAnchor, measureDimension, splitRef, type SkConstraint, type SkDimension } from "@/lib/cadSketchModel";
import type { PlaneFrame } from "@/lib/cadSketch";
import { curveLabel } from "@/lib/cadCurves";
import type { Owner } from "@/lib/cadSketchSolver";
import { useT, type Translate } from "@/lib/i18n";
import { CadIcon } from "../shell/CadIcon";
import { MONO, focusRing, iconButton, primaryButton, secondaryButton } from "../shell/shellUi";
import { fmt, type useSketchEditor } from "./useSketchEditor";

type Editor = ReturnType<typeof useSketchEditor>;

const SECTION: React.CSSProperties = { fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--ink-dim)", fontWeight: 600 };
const MAX_SEGMENTS = 20;

function refText(t: Translate, ref: string): string {
  if (ref === "origin" || ref === "axis_x" || ref === "axis_y") return t(`cad.skEditor.ref.${ref}`);
  const { id, sub } = splitRef(ref);
  return sub ? `${id} ${t(`cad.skEditor.ref.${sub}`)}` : id;
}

function inConflict(conflicts: Owner[], type: "constraint" | "dimension", index: number): boolean {
  return conflicts.some((c) => c.type === type && c.index === index);
}

export function SketchPanel({ ed, frame, planeLabel }: { ed: Editor; frame: PlaneFrame | null; planeLabel: string }) {
  const t = useT();
  const s = ed.session;
  if (!s) return null;
  const { status, model } = s;
  const conflicted = status.conflicts.length > 0;
  // Barra: variables libres totales y fijadas (rango). Con muchos GDL se agrupa en ≤ 20 segmentos.
  const total = status.total;
  const fixedN = total - status.dof;
  const segs = Math.min(total, MAX_SEGMENTS);
  const fixedSegs = total ? Math.round((fixedN / total) * segs) : 0;
  // Sin geometría no hay nada «fijado»: decirlo así confundía (0 GDL de 0) y no decía qué hacer.
  const empty = model.entities.length === 0;
  const title = empty ? t("cad.skEditor.dof.empty") : conflicted ? t("cad.skEditor.dof.conflict") : status.dof === 0 ? t("cad.skEditor.dof.zero") : status.dof === 1 ? t("cad.skEditor.dof.one") : t("cad.skEditor.dof.many", { n: status.dof });
  const conflictNames = [
    ...status.conflicts.filter((c) => c.type === "constraint").map((c) => t(`cad.skEditor.constraint.${model.constraints[(c as { index: number }).index]?.kind ?? "fix"}`)),
    ...status.conflicts.filter((c) => c.type === "dimension").map((c) => t(`cad.skEditor.dim.${model.dimensions[(c as { index: number }).index]?.kind ?? "distance"}`)),
  ];
  const explain = empty ? t("cad.skEditor.dof.explainEmpty") : conflicted ? t("cad.skEditor.dof.explainConflict", { list: conflictNames.join(", ") }) : status.dof === 0 ? t("cad.skEditor.dof.explainZero") : t("cad.skEditor.dof.explainFree");
  const problems = (ed.contours?.problems ?? []).filter((p) => p.kind !== "vacio" || !ed.unchanged);
  const stateIcon = conflicted ? "cancel" : status.dof === 0 && !empty ? "check" : "fix";

  return (
    <aside aria-label={s.name} className="flex min-h-0 flex-col" style={{ flex: "1 1 280px", maxWidth: 340, minWidth: 260, background: "var(--surface-1)", borderLeft: "1px solid var(--border)" }}>
      <div className="flex shrink-0 items-center" style={{ height: 36, padding: "0 8px 0 14px", gap: 8, borderBottom: "1px solid var(--border)" }}>
        <CadIcon name="sketch" style={{ color: "var(--electric-bright)" }} />
        <span className="min-w-0 flex-1 truncate" style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-primary)" }}>{s.name}</span>
        <button type="button" onClick={ed.cancel} aria-label={t("cad.skEditor.cancelAria")} title={t("cad.skEditor.cancel")} className={`hover:bg-[var(--surface-3)] ${focusRing}`} style={{ ...iconButton, width: 26, height: 26 }}>
          <CadIcon name="cancel" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Estado */}
        <section aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="flex items-center" style={{ gap: 8, fontSize: 15, fontWeight: 600, color: conflicted ? "var(--error)" : "var(--ink-primary)" }}>
            <CadIcon name={stateIcon} size={16} />
            <span>{title}</span>
          </div>
          {segs > 0 ? (
            <div role="img" aria-label={t("cad.skEditor.dof.bar", { fixed: fixedN, total })} className="flex" style={{ gap: 3 }}>
              {Array.from({ length: segs }, (_, i) => (
                <span key={i} style={{ flex: 1, height: 6, borderRadius: 3, background: i < fixedSegs ? "var(--electric)" : "var(--surface-0)", boxShadow: i < fixedSegs ? undefined : "inset 0 0 0 1px var(--cad-line)" }} />
              ))}
            </div>
          ) : null}
          <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)" }}>{explain}</p>
          {s.legacy ? <p style={{ margin: 0, fontSize: 12, color: "var(--ink-dim)" }}>{t("cad.skEditor.legacy")}</p> : null}
        </section>

        {/* Geometría elegida (o bajo el cursor): estado con icono y texto */}
        {(() => {
          const ids = [...new Set([...ed.selection, ...(ed.hover.entity ? [ed.hover.entity] : [])].map((r) => splitRef(r).id))]
            .filter((id) => model.entities.some((e) => e.id === id))
            .slice(0, 8);
          if (!ids.length) return null;
          return (
            <section style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={SECTION}>{t("cad.skEditor.sections2.entity")}</span>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                {ids.map((id) => {
                  const e = model.entities.find((x) => x.id === id)!;
                  const state = status.entityState[id] ?? "free";
                  const color = state === "conflict" ? "var(--error)" : state === "fixed" ? "var(--ink-primary)" : "var(--electric-bright)";
                  return (
                    <li key={id} className="flex items-center" style={{ gap: 8, fontSize: 12 }}>
                      <CadIcon name={state === "conflict" ? "cancel" : state === "fixed" ? "fix" : e.kind === "arc" ? "arc" : e.kind === "circle" ? "circle" : e.kind === "spline" ? "spline" : e.kind === "ellipse" ? "ellipse" : "line"} style={{ color }} />
                      <span style={{ color: "var(--ink-primary)" }}>{t("cad.skEditor.entityAria", { kind: t(`cad.skEditor.kind.${e.kind}`), id, state: t(`cad.skEditor.state.${state}`) })}</span>
                    </li>
                  );
                })}
              </ul>
              {(() => {
                // Curva insertada seleccionada: se recoloca desde el panel «Curvas».
                const sel = new Set(ed.selection.map((r) => splitRef(r).id));
                const tag = model.entities.find((e) => sel.has(e.id) && e.curve)?.curve;
                const meta = tag ? model.entities.find((e) => e.curve?.group === tag.group && e.curve.meta)?.curve?.meta : undefined;
                return meta ? (
                  <button type="button" onClick={ed.openCurves} className={`flex items-center ${focusRing}`} style={{ ...secondaryButton(), gap: 6, alignSelf: "flex-start", height: 26 }}>
                    <CadIcon name="curves" />
                    {t("cad.skCurves.editButton", { name: curveLabel(meta) })}
                  </button>
                ) : null;
              })()}
            </section>
          );
        })()}

        {/* Plano */}
        <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={SECTION}>{t("cad.skEditor.sections.plane")}</span>
          <div className="flex items-center" style={{ gap: 8, fontSize: 12, color: "var(--ink-primary)" }}>
            <CadIcon name="plane" />
            <span className="min-w-0 flex-1 truncate">{planeLabel}</span>
          </div>
          {frame ? (
            <span style={{ fontFamily: MONO, fontSize: 11, color: "var(--script)" }}>
              {t("cad.skEditor.plane.origin", { u: fmt(frame.origin[0]), v: fmt(frame.origin[1]), w: fmt(frame.origin[2]) })}
            </span>
          ) : (
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{t("cad.skEditor.waitingPlane")}</span>
          )}
        </section>

        {/* Lo que impide terminar */}
        {problems.length || ed.blockReason ? (
          <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={SECTION}>{t("cad.skEditor.sections.problems")}</span>
            {conflicted ? <ProblemRow text={t("cad.skEditor.problems.conflict")} /> : null}
            {problems.map((p, k) => (
              <ProblemRow key={k} text={t(`cad.skEditor.problems.${p.kind}`)} />
            ))}
          </section>
        ) : null}

        {/* Restricciones */}
        <section style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={SECTION}>{t("cad.skEditor.sections.constraints", { n: model.constraints.length })}</span>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {model.constraints.map((c, i) => (
              <ConstraintRow key={i} c={c} conflict={inConflict(status.conflicts, "constraint", i)} invalid={status.invalid.some((o) => o.type === "constraint" && o.index === i)} onRemove={() => ed.removeConstraint(i)} t={t} />
            ))}
          </ul>
        </section>

        {/* Cotas */}
        <section style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={SECTION}>{t("cad.skEditor.sections.dimensions", { n: model.dimensions.length })}</span>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {model.dimensions.map((d, i) => (
              <DimensionRow
                key={i}
                d={d}
                measured={measureDimension(model, d)}
                conflict={inConflict(status.conflicts, "dimension", i)}
                onEdit={() => ed.editDimension(i, dimensionAnchor(model, d))}
                onRemove={() => ed.removeDimension(i)}
                t={t}
              />
            ))}
          </ul>
        </section>

        {/* Leyenda: el trazo además del color */}
        <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={SECTION}>{t("cad.skEditor.sections.legend")}</span>
          <Legend color="var(--electric-bright)" text={t("cad.skEditor.legend.free")} />
          <Legend color="var(--ink-primary)" text={t("cad.skEditor.legend.fixed")} />
          <Legend color="var(--error)" dash="5 4" text={t("cad.skEditor.legend.conflict")} />
        </section>
      </div>
      <div className="flex shrink-0 flex-col" style={{ padding: "12px 14px", gap: 6, borderTop: "1px solid var(--border)" }}>
        {ed.blockReason ? (
          <span id="sk-finish-reason" style={{ fontSize: 11.5, color: "var(--warning-ink)" }}>
            {t("cad.skEditor.cannotFinish", { reason: ed.blockReason })}
          </span>
        ) : null}
        <div className="flex" style={{ gap: 8 }}>
          <button type="button" onClick={ed.cancel} className={focusRing} style={{ ...secondaryButton(), height: 34, flex: 1 }}>
            {t("cad.skEditor.cancel")}
          </button>
          <button
            type="button"
            onClick={ed.finish}
            disabled={ed.blockReason !== null}
            aria-describedby={ed.blockReason ? "sk-finish-reason" : undefined}
            className={focusRing}
            style={{ ...primaryButton(ed.blockReason !== null), height: 34, flex: 1 }}
          >
            {t("cad.skEditor.finish")}
          </button>
        </div>
      </div>
    </aside>
  );
}

function ProblemRow({ text }: { text: string }) {
  return (
    <div className="flex items-start" style={{ gap: 6, fontSize: 12, color: "var(--warning-ink)" }}>
      <CadIcon name="warning" style={{ color: "var(--warning)", flexShrink: 0, marginTop: 1 }} />
      <span>{text}</span>
    </div>
  );
}

function RowShell({ icon, conflict, children, onRemove, removeLabel }: { icon: string; conflict: boolean; children: ReactNode; onRemove: () => void; removeLabel: string }) {
  return (
    <li className="flex items-center" style={{ minHeight: 28, gap: 8, fontSize: 12 }}>
      <span
        aria-hidden="true"
        className="inline-flex items-center justify-center"
        style={{ width: 18, height: 18, borderRadius: 3, border: conflict ? "1px dashed var(--error)" : "1px solid var(--cad-line)", color: conflict ? "var(--error)" : "var(--ink-muted)", flexShrink: 0 }}
      >
        <CadIcon name={icon} size={14} />
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      <button type="button" onClick={onRemove} aria-label={removeLabel} title={removeLabel} className={`hover:bg-[var(--surface-3)] ${focusRing}`} style={{ ...iconButton, width: 22, height: 22 }}>
        <CadIcon name="delete" />
      </button>
    </li>
  );
}

function ConstraintRow({ c, conflict, invalid, onRemove, t }: { c: SkConstraint; conflict: boolean; invalid: boolean; onRemove: () => void; t: Translate }) {
  const name = t(`cad.skEditor.constraint.${c.kind}`);
  return (
    <RowShell icon={c.kind} conflict={conflict} onRemove={onRemove} removeLabel={t("cad.skEditor.remove", { what: name })}>
      <span style={{ color: conflict ? "var(--error)" : "var(--ink-primary)" }}>{name}</span>{" "}
      <span style={{ color: "var(--ink-dim)" }}>{c.refs.map((r) => refText(t, r)).join(" · ")}</span>
      {conflict ? <span style={{ color: "var(--error)" }}> · {t("cad.skEditor.conflictTag")}</span> : null}
      {invalid ? <span style={{ color: "var(--warning-ink)" }}> · {t("cad.skEditor.invalidTag")}</span> : null}
    </RowShell>
  );
}

function DimensionRow({ d, measured, conflict, onEdit, onRemove, t }: { d: SkDimension; measured: number | null; conflict: boolean; onEdit: () => void; onRemove: () => void; t: Translate }) {
  const name = t(`cad.skEditor.dim.${d.kind}`);
  const unit = d.kind === "angle" || d.kind === "angle_to_axis" ? t("cad.skEditor.unit.deg") : ` ${t("cad.skEditor.unit.mm")}`;
  return (
    <RowShell icon="dimension" conflict={conflict} onRemove={onRemove} removeLabel={t("cad.skEditor.remove", { what: name })}>
      <button type="button" onClick={onEdit} title={t("cad.skEditor.edit", { what: name })} className={`text-left ${focusRing}`} style={{ background: "transparent", border: 0, padding: 0, cursor: "pointer", color: conflict ? "var(--error)" : "var(--ink-primary)", fontSize: 12 }}>
        {name}{" "}
        <span style={{ fontFamily: MONO }}>
          {fmt(d.value)}
          {unit}
        </span>
        {conflict && measured !== null ? <span style={{ color: "var(--error)" }}> · {t("cad.skEditor.conflictTag")}</span> : null}
      </button>
      {d.param ? (
        <span className="flex items-center" title={t("cad.skEditor.param.notCampaign")} style={{ gap: 4, marginTop: 2, fontSize: 11, color: "var(--script)" }}>
          <CadIcon name="new-param" size={14} />
          <span>{t("cad.skEditor.param.badge", { name: d.param })}</span>
          <span style={{ color: "var(--ink-dim)" }}>· {t("cad.skEditor.param.notCampaign")}</span>
        </span>
      ) : d.link ? (
        <span className="flex items-center" title={t("cad.skEditor.param.linkedNote", { name: d.link })} style={{ gap: 4, marginTop: 2, fontSize: 11, color: "var(--script)" }}>
          <CadIcon name="new-param" size={14} />
          <span>{t("cad.skEditor.param.linked", { name: d.link })}</span>
        </span>
      ) : null}
    </RowShell>
  );
}

function Legend({ color, dash, text }: { color: string; dash?: string; text: string }) {
  return (
    <div className="flex items-center" style={{ gap: 8, fontSize: 12, color: "var(--ink-muted)" }}>
      <svg width={28} height={8} aria-hidden="true">
        <line x1={1} y1={4} x2={27} y2={4} stroke={color} strokeWidth={2} strokeDasharray={dash} />
      </svg>
      <span>{text}</span>
    </div>
  );
}
