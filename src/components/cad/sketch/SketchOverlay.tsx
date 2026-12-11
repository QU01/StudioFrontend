"use client";

// SketchOverlay (CV-4; CV-0-CONTRATO-VISUAL §3.5 «Boceto en el visor») — el boceto abierto, dibujado
// ENCIMA del visor 3D sobre su plano: rejilla, ejes, entidades con su estado (libre, fijada, en
// conflicto: color + trazo + nombre accesible), perfil cerrado sombreado, cotas (pulsables para
// editarlas), glifos de restricción, vista previa de la herramienta, enganche y guías, y la caja de
// valor. Proyecta (u, v) → pantalla con la cámara del visor y lee el ratón del lienzo en fase de
// captura: el botón izquierdo es del boceto; rueda, central y derecho siguen navegando.
//
// No hay red: arrastrar o dibujar sólo llama a `useSketchEditor` (solver en el cliente).

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import type { PlaneFrame } from "@/lib/cadSketch";
import { addArc3, addCircle, addRect, addSlot, addSpline, offset as offsetEntities } from "@/lib/cadSketchEdit";
import { addArcCenter, addEllipse, addPolygonN, addRect3, addRectCenter, addTangentArc, ellipseMinorFrom, patternCircular, patternLinear } from "@/lib/cadSketchTools";
import {
  arcMid,
  circleOf,
  contourPolygon,
  EMPTY_SKETCH,
  entityPointRefs,
  entitySamples,
  lineOf,
  pointOf,
  splitRef,
  type P2,
  type SkEntity,
  type SketchModel,
} from "@/lib/cadSketchModel";
import type { EntityState } from "@/lib/cadSketchSolver";
import { useT, type Translate } from "@/lib/i18n";
import type { CadViewerApi } from "../CadViewer";
import { CadIcon } from "../shell/CadIcon";
import { floatBox, focusRing, primaryButton, secondaryButton } from "../shell/shellUi";
import { makeProjection } from "./sketchProjection";
import { SketchCurvesPanel } from "./SketchCurvesPanel";
import { fmt, lockedRectCorner, niceStep, type useSketchEditor } from "./useSketchEditor";

type Editor = ReturnType<typeof useSketchEditor>;

interface View {
  /** Cámara del visor en este fotograma (la da `internals()`; se guarda aquí para no leer refs al pintar). */
  cam: THREE.Camera | null;
  w: number;
  h: number;
  /** Desplazamiento del lienzo dentro del contenedor del overlay. */
  ox: number;
  oy: number;
  key: string;
}

const PICK_PX = 8;

/** Trazo por estado (CV-0-CONTRATO-VISUAL §2.4: color + continuo/discontinuo). */
function strokeOf(state: EntityState | undefined): { color: string; dash?: string } {
  if (state === "conflict") return { color: "var(--error)", dash: "5 4" };
  if (state === "fixed") return { color: "var(--ink-primary)" };
  return { color: "var(--electric-bright)" };
}

export function SketchOverlay({ ed, frame, viewerApi }: { ed: Editor; frame: PlaneFrame; viewerApi: MutableRefObject<CadViewerApi | null> }) {
  const t = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ cam: null, w: 0, h: 0, ox: 0, oy: 0, key: "" });
  const edRef = useRef(ed);
  useEffect(() => {
    edRef.current = ed;
  });

  // Cámara: se vuelve a pintar sólo cuando cambia (bucle de fotogramas sin red ni estado si no cambia).
  useEffect(() => {
    let raf = 0;
    let last = "";
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const it = viewerApi.current?.internals();
      const host = hostRef.current;
      if (!it || !host) return;
      it.camera.updateMatrixWorld();
      const r = it.canvas.getBoundingClientRect();
      const hr = host.getBoundingClientRect();
      const m = it.camera.matrixWorld.elements;
      const pm = (it.camera as THREE.PerspectiveCamera).projectionMatrix.elements;
      const key = `${r.width}|${r.height}|${r.left - hr.left}|${r.top - hr.top}|${Array.from(m, (v) => v.toFixed(5)).join(",")}|${Array.from(pm, (v) => v.toFixed(5)).join(",")}`;
      if (key === last) return;
      last = key;
      setView({ cam: it.camera, w: r.width, h: r.height, ox: r.left - hr.left, oy: r.top - hr.top, key });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [viewerApi]);

  // Proyección (u, v) ⇄ pantalla con la cámara de ESTE fotograma.
  const proj = useMemo(() => makeProjection(view, frame), [view, frame]);
  const projRef = useRef(proj);
  useEffect(() => {
    projRef.current = proj;
  }, [proj]);

  // Ratón del lienzo, en captura: el izquierdo es del boceto (no orbita ni elige caras).
  useEffect(() => {
    const it = viewerApi.current?.internals();
    const canvas = it?.canvas;
    if (!canvas) return;
    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const p = projRef.current;
      const q = p.fromCanvas(sx, sy);
      const q2 = p.fromCanvas(sx + PICK_PX, sy);
      const tol = q && q2 ? Math.hypot(q2[0] - q[0], q2[1] - q[1]) : 1;
      return { q, tol, screen: [sx, sy] as [number, number] };
    };
    let gesture = false;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      gesture = true;
      e.stopImmediatePropagation();
      e.preventDefault(); // la caja de valor conserva el foco al pulsar en el visor
      const { q, tol, screen } = local(e);
      // Añadir a la selección: Mayús, o Ctrl/Cmd como en SolidWorks y Fusion.
      if (q) edRef.current.onDown(q, tol, e.shiftKey || e.ctrlKey || e.metaKey, screen);
    };
    const onMove = (e: PointerEvent) => {
      // Arrastrando con central/derecho navega el visor: no se toca.
      if (e.buttons & 6) return;
      e.stopImmediatePropagation();
      const { q, tol, screen } = local(e);
      if (q) edRef.current.onMove(q, tol, screen);
    };
    const onUp = (e: PointerEvent) => {
      if (e.button !== 0 || !gesture) return;
      gesture = false;
      e.stopImmediatePropagation();
      const b = edRef.current.box;
      if (b) {
        // Recuadro: sus cuatro esquinas de pantalla, llevadas al plano (tras orbitar no es un
        // rectángulo alineado con u, v).
        const p = projRef.current;
        const corners = [p.fromCanvas(b.s0[0], b.s0[1]), p.fromCanvas(b.s1[0], b.s0[1]), p.fromCanvas(b.s1[0], b.s1[1]), p.fromCanvas(b.s0[0], b.s1[1])];
        edRef.current.finishBox(corners.every((c): c is P2 => !!c) ? (corners as P2[]) : null);
        return;
      }
      edRef.current.onUp();
    };
    const swallow = (e: MouseEvent) => {
      if (e.button === 0) e.stopImmediatePropagation();
    };
    const opts = { capture: true } as const;
    canvas.addEventListener("pointerdown", onDown, opts);
    canvas.addEventListener("pointermove", onMove, opts);
    window.addEventListener("pointerup", onUp, opts);
    canvas.addEventListener("click", swallow, opts);
    canvas.addEventListener("dblclick", swallow, opts);
    const prevCursor = canvas.style.cursor;
    canvas.style.cursor = "crosshair";
    return () => {
      canvas.removeEventListener("pointerdown", onDown, opts);
      canvas.removeEventListener("pointermove", onMove, opts);
      window.removeEventListener("pointerup", onUp, opts);
      canvas.removeEventListener("click", swallow, opts);
      canvas.removeEventListener("dblclick", swallow, opts);
      canvas.style.cursor = prevCursor;
    };
  }, [viewerApi, view.w]);

  const s = ed.session;
  if (!s) return null;
  const model = s.model;
  const st = s.status.entityState;
  const pts = (list: P2[]) =>
    list
      .map((p) => proj.toScreen(p))
      .filter((p): p is [number, number] => p !== null)
      .map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`)
      .join(" ");

  // ── Rejilla y ejes (en mm del plano, a la escala de la vista) ──────────────────
  const corners = [proj.fromCanvas(0, 0), proj.fromCanvas(view.w, 0), proj.fromCanvas(0, view.h), proj.fromCanvas(view.w, view.h)].filter((p): p is P2 => !!p);
  const grid: Array<{ a: P2; b: P2; major: boolean }> = [];
  let u0 = -100, u1 = 100, v0 = -100, v1 = 100;
  if (corners.length === 4) {
    u0 = Math.min(...corners.map((c) => c[0]));
    u1 = Math.max(...corners.map((c) => c[0]));
    v0 = Math.min(...corners.map((c) => c[1]));
    v1 = Math.max(...corners.map((c) => c[1]));
    const p0 = proj.fromCanvas(view.w / 2, view.h / 2);
    const p1 = proj.fromCanvas(view.w / 2 + 22, view.h / 2);
    const step = p0 && p1 ? niceStep(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) : 10;
    const n = (u1 - u0) / step + (v1 - v0) / step;
    if (n < 400) {
      for (let k = Math.ceil(u0 / step); k * step <= u1; k++) grid.push({ a: [k * step, v0], b: [k * step, v1], major: k % 5 === 0 });
      for (let k = Math.ceil(v0 / step); k * step <= v1; k++) grid.push({ a: [u0, k * step], b: [u1, k * step], major: k % 5 === 0 });
    }
  }

  // ── Vista previa de la herramienta ─────────────────────────────────────────────
  const cur = ed.cursor?.snap.p ?? null;
  let preview: SketchModel = EMPTY_SKETCH;
  const tp = ed.tool.pts;
  if (cur && tp.length) {
    switch (ed.tool.name) {
      case "line":
        preview = { ...EMPTY_SKETCH, entities: [{ id: "pv", kind: "line", a: tp[0], b: cur }] };
        break;
      case "rect":
        preview = addRect(EMPTY_SKETCH, tp[0], lockedRectCorner("rect", tp[0], cur, ed.tool.typed)).model;
        break;
      case "rect_center":
        preview = addRectCenter(EMPTY_SKETCH, tp[0], lockedRectCorner("rect_center", tp[0], cur, ed.tool.typed)).model;
        break;
      case "rect_3pt":
        preview = tp.length === 1 ? { ...EMPTY_SKETCH, entities: [{ id: "pv", kind: "line", a: tp[0], b: cur }] } : addRect3(EMPTY_SKETCH, tp[0], tp[1], cur).model;
        break;
      case "arc_center":
        preview =
          tp.length === 1 || Math.abs(ed.arcSweep) < 1e-6
            ? { ...EMPTY_SKETCH, entities: [{ id: "pv", kind: "line", a: tp[0], b: tp.length === 1 ? cur : tp[1] }] }
            : addArcCenter(EMPTY_SKETCH, tp[0], tp[1], ed.arcSweep).model;
        break;
      case "arc_tangent":
        if (ed.tool.chainFrom) {
          const made = addTangentArc(model, ed.tool.chainFrom, cur);
          preview = { ...EMPTY_SKETCH, entities: made.model.entities.filter((e) => made.ids.includes(e.id)) };
        }
        break;
      case "ellipse":
        preview = tp.length === 1 ? { ...EMPTY_SKETCH, entities: [{ id: "pv", kind: "line", a: tp[0], b: cur }] } : addEllipse(EMPTY_SKETCH, tp[0], tp[1], Math.max(1e-6, ellipseMinorFrom(tp[0], tp[1], cur))).model;
        break;
      case "circle":
        preview = addCircle(EMPTY_SKETCH, tp[0], Math.hypot(cur[0] - tp[0][0], cur[1] - tp[0][1])).model;
        break;
      case "arc":
        preview = tp.length === 1 ? { ...EMPTY_SKETCH, entities: [{ id: "pv", kind: "line", a: tp[0], b: cur }] } : addArc3(EMPTY_SKETCH, tp[0], tp[1], cur).model;
        break;
      case "slot":
        preview = tp.length === 1 ? { ...EMPTY_SKETCH, entities: [{ id: "pv", kind: "line", a: tp[0], b: cur }] } : addSlot(EMPTY_SKETCH, tp[0], tp[1], Math.max(0.01, distSeg(cur, tp[0], tp[1]))).model;
        break;
      case "polygon":
        preview = addPolygonN(EMPTY_SKETCH, tp[0], cur, ed.poly.sides, { inscribed: ed.poly.inscribed }).model;
        break;
      case "spline":
        preview = addSpline(EMPTY_SKETCH, [...tp, cur]).model;
        break;
    }
  }
  // Patrones: las copias con la cantidad tecleada (o la de partida) y el paso del cursor o de los clics.
  if ((ed.tool.name === "pattern_linear" || ed.tool.name === "pattern_circular") && ed.selection.length && tp.length) {
    const typedN = Number(/\d+/.exec(ed.offsetAim.text ?? "")?.[0] ?? (ed.valueBox?.kind === "pattern" ? ed.valueBox.initial : NaN));
    const n = Number.isInteger(typedN) && typedN >= 2 && typedN <= 100 ? typedN : ed.tool.name === "pattern_circular" ? 6 : 3;
    const ids = [...new Set(ed.selection.map((r) => splitRef(r).id))];
    const made =
      ed.tool.name === "pattern_circular"
        ? patternCircular(model, ids, tp[0], n, { link: "none" })
        : tp.length === 2 || cur
          ? patternLinear(model, ids, tp[0], tp.length === 2 ? tp[1] : cur!, n, { link: "none" })
          : null;
    if (made) preview = { ...EMPTY_SKETCH, entities: made.model.entities.filter((e) => made.ids.includes(e.id)) };
  }
  // Equidistancia: lo que se va a crear, con la distancia tecleada y hacia el lado del cursor.
  if (ed.tool.name === "offset" && ed.valueBox?.kind === "offset" && ed.session) {
    const typed = /-?\d+(?:[.,]\d+)?\s*$/.exec(ed.offsetAim.text ?? ed.valueBox.initial)?.[0].replace(",", ".");
    const value = Math.abs(Number(typed));
    if (Number.isFinite(value) && value > 0) {
      const ids = [...new Set(ed.selection.map((r) => splitRef(r).id))];
      const made = offsetEntities(ed.session.model, ids, value, ed.offsetAim.toward ?? undefined);
      preview = { ...EMPTY_SKETCH, entities: made.model.entities.filter((e) => made.ids.includes(e.id)) };
    }
  }

  const selected = new Set(ed.selection);
  const isSel = (e: SkEntity) => selected.has(e.id);
  const hoverId = ed.hover.entity ? splitRef(ed.hover.entity).id : null;

  // ── Cotas ──────────────────────────────────────────────────────────────────────
  const dimViews = model.dimensions.map((d, i) => {
    let a: P2 | null = null;
    let b: P2 | null = null;
    let at: P2 | null = null;
    const [r0, r1] = d.refs;
    const ell = r0 ? model.entities.find((x) => x.id === r0 && x.kind === "ellipse") : undefined;
    if (ell && d.kind === "radius") {
      // Semieje menor: del centro al vértice del semieje menor.
      const u: P2 = [ell.a![0] - ell.c![0], ell.a![1] - ell.c![1]];
      const l = Math.hypot(u[0], u[1]) || 1;
      a = ell.c!;
      b = [ell.c![0] - (u[1] / l) * ell.r!, ell.c![1] + (u[0] / l) * ell.r!];
      at = b;
    } else if (d.kind === "radius" || d.kind === "diameter") {
      const c = r0 ? circleOf(model, r0) : null;
      if (c) {
        const e = r0 ? model.entities.find((x) => x.id === r0) : undefined;
        const edgeP: P2 = e?.kind === "arc" ? arcMid(e) : [c.c[0] + c.r * Math.SQRT1_2, c.c[1] + c.r * Math.SQRT1_2];
        a = d.kind === "diameter" ? [2 * c.c[0] - edgeP[0], 2 * c.c[1] - edgeP[1]] : c.c;
        b = edgeP;
        at = edgeP;
      }
    } else if (d.kind === "angle" || d.kind === "angle_to_axis") {
      const l = r0 ? lineOf(model, r0) : null;
      if (l) at = [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2];
    } else {
      const pa = r0 ? pointOf(model, r0) : null;
      const pb = r1 ? pointOf(model, r1) : null;
      const la = r0 ? lineOf(model, r0) : null;
      const lb = r1 ? lineOf(model, r1) : null;
      a = pa ?? (la ? la[0] : null);
      b = pb ?? (lb ? lb[0] : null);
      if (a && b && d.kind === "horizontal") b = [b[0], a[1]];
      if (a && b && d.kind === "vertical") b = [a[0], b[1]];
      if (a && b) at = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    }
    const conflict = s.status.conflicts.some((c) => c.type === "dimension" && c.index === i);
    const sa = a ? proj.toScreen(a) : null;
    const sb = b ? proj.toScreen(b) : null;
    const sat = at ? proj.toScreen(at) : null;
    let label: [number, number] | null = sat;
    let la: [number, number] | null = sa;
    let lb: [number, number] | null = sb;
    if (sa && sb && d.kind !== "radius" && d.kind !== "diameter") {
      const dx = sb[0] - sa[0];
      const dy = sb[1] - sa[1];
      const L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L;
      const ny = dx / L;
      la = [sa[0] + nx * 18, sa[1] + ny * 18];
      lb = [sb[0] + nx * 18, sb[1] + ny * 18];
      label = [(la[0] + lb[0]) / 2 + nx * 10, (la[1] + lb[1]) / 2 + ny * 10];
    }
    const unit = d.kind === "angle" || d.kind === "angle_to_axis" ? t("cad.skEditor.unit.deg") : "";
    const prefix = d.kind === "diameter" ? t("cad.skEditor.unit.dia") : d.kind === "radius" ? (ell ? t("cad.skEditor.unit.minor") : t("cad.skEditor.unit.rad")) : "";
    const text = `${d.param ? `${d.param} = ` : d.link ? `${d.link}: ` : ""}${prefix}${fmt(d.value)}${unit}`;
    return { i, sa, sb, la, lb, label, text, conflict, anchor: at };
  });

  // ── Glifos de restricción (las coincidencias se ven en los extremos unidos) ─────
  const glyphs = model.constraints
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.kind !== "coincident" && c.kind !== "pattern_linear" && c.kind !== "pattern_circular")
    .slice(0, 120)
    .map(({ c, i }, k) => {
      const ref = c.refs.find((r) => !["origin", "axis_x", "axis_y"].includes(r));
      if (!ref) return null;
      const e = model.entities.find((x) => x.id === splitRef(ref).id);
      const p = pointOf(model, ref) ?? (e ? midOf(e) : null);
      const sp = p ? proj.toScreen(p) : null;
      if (!sp) return null;
      const conflict = s.status.conflicts.some((o) => o.type === "constraint" && o.index === i);
      return { key: `${i}`, x: sp[0] + 8 + (k % 3) * 2, y: sp[1] + 8, kind: c.kind, conflict };
    })
    .filter((g): g is NonNullable<typeof g> => g !== null);

  const problems = (ed.contours?.problems ?? []).filter((p) => p.at);
  const promptKey = promptText(t, ed);
  const box = ed.valueBox;
  const draw = !box && ed.drawValue && cur ? { label: ed.drawValue.label, value: ed.drawValue.initial, at: cur } : null;
  const boxAt = box ? proj.toScreen(box.anchor) ?? [view.w / 2, view.h / 2] : draw ? proj.toScreen(draw.at) : null;

  return (
    <div ref={hostRef} className="pointer-events-none absolute inset-0" style={{ zIndex: 12 }}>
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, overflow: "visible" }} aria-hidden={false} role="img" aria-label={s.name}>
        <g aria-hidden="true">
          {grid.map((g, k) => {
            const a = proj.toScreen(g.a);
            const b = proj.toScreen(g.b);
            return a && b ? <line key={k} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={g.major ? "var(--cad-grid-major)" : "var(--cad-grid)"} strokeWidth={1} /> : null;
          })}
          {(() => {
            const ax = [proj.toScreen([u0, 0]), proj.toScreen([u1, 0])];
            const ay = [proj.toScreen([0, v0]), proj.toScreen([0, v1])];
            return (
              <>
                {ax[0] && ax[1] ? <line x1={ax[0][0]} y1={ax[0][1]} x2={ax[1][0]} y2={ax[1][1]} stroke="var(--axis-x-dim)" strokeWidth={1.25} /> : null}
                {ay[0] && ay[1] ? <line x1={ay[0][0]} y1={ay[0][1]} x2={ay[1][0]} y2={ay[1][1]} stroke="var(--axis-y-dim)" strokeWidth={1.25} /> : null}
              </>
            );
          })()}
        </g>
        {/* Perfil cerrado sombreado (los interiores son agujeros: par/impar). */}
        {ed.contours && ed.contours.contours.length ? (
          <path
            aria-hidden="true"
            fillRule="evenodd"
            fill="var(--electric)"
            fillOpacity={0.16}
            stroke="none"
            d={ed.contours.contours
              .map((c) => {
                const ring = contourPolygon(c).map((p) => proj.toScreen(p)).filter((p): p is [number, number] => !!p);
                return ring.length >= 3 ? `M${ring.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L")}Z` : "";
              })
              .join(" ")}
          />
        ) : null}
        {/* Entidades: subrayado de selección y paso del ratón, y el trazo con su estado. */}
        {model.entities.map((e) => {
          if (e.kind === "point") return null;
          const line = pts(entitySamples(e));
          const sk = strokeOf(st[e.id]);
          const dash = e.construction ? "8 3 2 3" : sk.dash;
          const label = t("cad.skEditor.entityAria", { kind: t(`cad.skEditor.kind.${e.kind}`), id: e.id, state: t(`cad.skEditor.state.${st[e.id] ?? "free"}`) });
          return (
            <g key={e.id}>
              {isSel(e) || hoverId === e.id ? (
                <polyline points={line} fill="none" stroke={isSel(e) ? "var(--electric)" : "var(--electric-bright)"} strokeOpacity={isSel(e) ? 0.55 : 0.3} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
              ) : null}
              <polyline points={line} fill="none" stroke={sk.color} strokeWidth={e.construction ? 1.25 : 2} strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round">
                <title>{label}</title>
              </polyline>
            </g>
          );
        })}
        {/* Puntos con nombre y el origen. */}
        {model.entities.flatMap((e) =>
          entityPointRefs(e).map((ref) => {
            const p = pointOf(model, ref);
            const sp = p ? proj.toScreen(p) : null;
            if (!sp) return null;
            const sel = selected.has(ref) || (e.kind === "point" && selected.has(e.id));
            const hov = ed.hover.point === ref;
            const sk = strokeOf(st[e.id]);
            return <circle key={ref} cx={sp[0]} cy={sp[1]} r={sel || hov ? 4.5 : 3} fill={sel ? "var(--electric)" : "var(--surface-0)"} stroke={sk.color} strokeWidth={1.5} />;
          }),
        )}
        {/* Puntos elegidos, otra vez y encima: en una esquina coinciden dos extremos y el del otro
            tramo (sin elegir) tapaba el relleno, así que el punto parecía no seleccionarse. */}
        {ed.selection.map((ref) => {
          const p = pointOf(model, ref); // null si lo elegido es una recta o un círculo, no un punto
          const sp = p ? proj.toScreen(p) : null;
          return sp ? <circle key={`sel:${ref}`} cx={sp[0]} cy={sp[1]} r={5.5} fill="var(--electric)" stroke="var(--ink-primary)" strokeWidth={1.5} /> : null;
        })}
        {(() => {
          const o = proj.toScreen([0, 0]);
          return o ? <circle cx={o[0]} cy={o[1]} r={4.5} fill="var(--ink-primary)" stroke="var(--cad-viewport)" strokeWidth={2} /> : null;
        })()}
        {/* Glifos de restricción. */}
        {glyphs.map((g) => (
          <g key={g.key} transform={`translate(${g.x.toFixed(1)},${g.y.toFixed(1)})`}>
            <rect width={16} height={16} rx={3} fill="var(--surface-2)" stroke={g.conflict ? "var(--error)" : "var(--cad-line)"} strokeDasharray={g.conflict ? "3 2" : undefined} />
            <g transform="translate(1,1)" style={{ color: g.conflict ? "var(--error)" : "var(--ink-muted)" }}>
              <CadIcon name={g.kind} size={14} />
            </g>
            <title>{t(`cad.skEditor.constraint.${g.kind}`) + (g.conflict ? ` · ${t("cad.skEditor.conflictTag")}` : "")}</title>
          </g>
        ))}
        {/* Cotas. */}
        {dimViews.map((d) => (
          <g key={`d${d.i}`} style={{ color: d.conflict ? "var(--error)" : "var(--ink-muted)" }}>
            {d.sa && d.la ? <line x1={d.sa[0]} y1={d.sa[1]} x2={d.la[0]} y2={d.la[1]} stroke="currentColor" strokeWidth={1} /> : null}
            {d.sb && d.lb ? <line x1={d.sb[0]} y1={d.sb[1]} x2={d.lb[0]} y2={d.lb[1]} stroke="currentColor" strokeWidth={1} /> : null}
            {d.la && d.lb ? <line x1={d.la[0]} y1={d.la[1]} x2={d.lb[0]} y2={d.lb[1]} stroke="currentColor" strokeWidth={1} strokeDasharray={d.conflict ? "4 3" : undefined} /> : null}
          </g>
        ))}
        {/* Vista previa de la herramienta. */}
        {preview.entities.map((e) => (
          <polyline key={`pv-${e.id}`} points={pts(entitySamples(e))} fill="none" stroke="var(--electric-bright)" strokeWidth={1.5} strokeDasharray="6 4" aria-hidden="true" />
        ))}
        {/* Enganche y guías. */}
        {ed.cursor?.guides.map((g, k) => {
          const a = proj.toScreen(g.from);
          const b = proj.toScreen(g.to);
          return a && b ? <line key={`g${k}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--electric-dim)" strokeWidth={1} strokeDasharray="3 3" aria-hidden="true" /> : null;
        })}
        {ed.cursor && ed.cursor.snap.kind !== "free" && (ed.tool.name !== "select" || ed.picking) ? (() => {
          const sp = proj.toScreen(ed.cursor.snap.p);
          if (!sp) return null;
          return (
            <g aria-hidden="true">
              <rect x={sp[0] - 5} y={sp[1] - 5} width={10} height={10} fill="none" stroke="var(--electric-bright)" strokeWidth={1.5} transform={ed.cursor.snap.kind === "midpoint" ? `rotate(45 ${sp[0]} ${sp[1]})` : undefined} />
              <text x={sp[0] + 10} y={sp[1] - 8} fontSize={11} fill="var(--ink-muted)" style={{ fontFamily: "var(--font-mono)" }}>
                {t(`cad.skEditor.snap.${ed.cursor.snap.kind}`)}
              </text>
            </g>
          );
        })() : null}
        {/* Recuadro de selección: continuo = ventana (de izquierda a derecha, lo contenido);
            discontinuo = cruce (de derecha a izquierda, lo que toca). */}
        {ed.box ? (() => {
          const x0 = Math.min(ed.box.s0[0], ed.box.s1[0]) + view.ox;
          const y0 = Math.min(ed.box.s0[1], ed.box.s1[1]) + view.oy;
          const crossing = ed.box.s1[0] < ed.box.s0[0];
          return (
            <rect
              aria-hidden="true"
              x={x0}
              y={y0}
              width={Math.abs(ed.box.s1[0] - ed.box.s0[0])}
              height={Math.abs(ed.box.s1[1] - ed.box.s0[1])}
              fill="var(--electric)"
              fillOpacity={crossing ? 0.06 : 0.1}
              stroke="var(--electric-bright)"
              strokeWidth={1}
              strokeDasharray={crossing ? "5 3" : undefined}
            />
          );
        })() : null}
        {/* Dónde está un problema del perfil (extremo suelto, cruce…). */}
        {problems.map((p, k) => {
          const sp = proj.toScreen(p.at!);
          return sp ? (
            <g key={`pr${k}`}>
              <circle cx={sp[0]} cy={sp[1]} r={8} fill="none" stroke="var(--warning)" strokeWidth={1.75} strokeDasharray="3 2" />
              <title>{t(`cad.skEditor.problems.${p.kind}`)}</title>
            </g>
          ) : null;
        })}
      </svg>
      {/* Textos de las cotas: botones (editar con clic; teclado con Tab). */}
      {dimViews.map((d) =>
        d.label ? (
          <button
            key={`dl${d.i}`}
            type="button"
            className={`pointer-events-auto absolute ${focusRing}`}
            title={t("cad.skEditor.edit", { what: t(`cad.skEditor.dim.${model.dimensions[d.i].kind}`) }) + (d.conflict ? ` · ${t("cad.skEditor.conflictTag")}` : "")}
            onClick={() => d.anchor && ed.editDimension(d.i, d.anchor)}
            style={{
              left: d.label[0],
              top: d.label[1],
              transform: "translate(-50%, -50%)",
              padding: "1px 5px",
              borderRadius: 4,
              border: d.conflict ? "1px dashed var(--error)" : "1px solid transparent",
              background: "color-mix(in srgb, var(--cad-viewport) 80%, transparent)",
              color: d.conflict ? "var(--error)" : ed.valueBox?.index === d.i ? "var(--electric-bright)" : "var(--ink-primary)",
              fontFamily: "var(--font-mono)",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {d.text}
          </button>
        ) : null,
      )}
      {/* Indicación de la herramienta. */}
      {promptKey ? (
        <div
          role="status"
          className="absolute"
          style={{ left: "50%", top: 12, transform: "translateX(-50%)", padding: "4px 10px", borderRadius: 6, background: "var(--surface-1)", border: "1px solid var(--border)", color: "var(--ink-muted)", fontSize: 12, whiteSpace: "nowrap" }}
        >
          {promptKey}
        </div>
      ) : null}
      {ed.curves ? <SketchCurvesPanel key={ed.curves.edit?.group ?? "new"} ed={ed} toScreen={pts} /> : null}
      {ed.confirmExit ? (
        // Fondo que recoge los clics: con la pregunta abierta no se dibuja ni se orbita.
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center" style={{ background: "color-mix(in srgb, var(--surface-0) 55%, transparent)", zIndex: 2 }}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="sk-exit-title"
            aria-describedby="sk-exit-body"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                ed.keepEditing();
              }
            }}
            style={{ ...floatBox, width: 340, maxWidth: "calc(100% - 32px)", padding: 16, display: "flex", flexDirection: "column", gap: 10 }}
          >
            <div id="sk-exit-title" style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }}>{t("cad.skEditor.exit.title")}</div>
            <div id="sk-exit-body" style={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--ink-muted)" }}>{t("cad.skEditor.exit.body")}</div>
            {ed.blockReason ? <div style={{ fontSize: 12, color: "var(--warning-ink)" }}>{t("cad.skEditor.cannotFinish", { reason: ed.blockReason })}</div> : null}
            <div className="flex flex-wrap justify-end" style={{ gap: 8, marginTop: 4 }}>
              <button type="button" onClick={ed.discard} className={focusRing} style={{ ...secondaryButton(), color: "var(--error)" }}>
                {t("cad.skEditor.exit.discard")}
              </button>
              {ed.blockReason ? null : (
                <button type="button" onClick={ed.finishFromConfirm} className={focusRing} style={secondaryButton()}>
                  {t("cad.skEditor.finish")}
                </button>
              )}
              <button type="button" autoFocus onClick={ed.keepEditing} className={focusRing} style={primaryButton()}>
                {t("cad.skEditor.exit.keep")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {ed.notice ? (
        <div
          role="alert"
          className="absolute"
          style={{ left: "50%", top: 44, transform: "translateX(-50%)", padding: "4px 10px", borderRadius: 6, background: "var(--warning-bg)", border: "1px solid var(--warning-border)", color: "var(--warning-ink)", fontSize: 12, maxWidth: "70%" }}
        >
          {ed.notice}
        </div>
      ) : null}
      {boxAt && (box || draw) ? (
        <ValueBoxView
          key={box ? `box-${box.kind}-${box.index ?? ""}` : `draw-${ed.tool.name}-${ed.tool.pts.length}`}
          at={[Math.max(4, Math.min(boxAt[0] + 14, view.ox + view.w - 190)), Math.max(4, Math.min(boxAt[1] + 14, view.oy + view.h - 70))]}
          label={box ? box.label : draw!.label}
          initial={box ? box.initial : ""}
          placeholder={box ? t("cad.skEditor.value.placeholder") : fmt(draw!.value)}
          onSubmit={(text) => {
            if (!box && !text.trim()) {
              ed.endTool();
              return null;
            }
            return ed.submitValue(text.trim() ? text : (box?.initial ?? ""), box ?? { kind: "draw" });
          }}
          onCancel={() => (box ? ed.closeValueBox() : ed.endTool())}
          onChange={box?.kind === "offset" || box?.kind === "pattern" ? ed.setOffsetText : undefined}
        />
      ) : null}
    </div>
  );
}

function ValueBoxView({ at, label, initial, placeholder, onSubmit, onCancel, onChange }: {
  at: [number, number];
  label: string;
  initial: string;
  placeholder: string;
  onSubmit: (text: string) => string | null;
  onCancel: () => void;
  /** Texto tal como se teclea (la equidistancia lo usa para su vista previa). */
  onChange?: (text: string) => void;
}) {
  const t = useT();
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <div
      className="pointer-events-auto absolute"
      style={{ left: at[0], top: at[1], minWidth: 138, padding: "4px 6px", borderRadius: 6, background: "var(--surface-2)", border: "1.5px solid var(--electric)", display: "flex", flexDirection: "column", gap: 3 }}
    >
      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink-muted)" }}>
        <span>{label}</span>
        <input
          ref={ref}
          value={text}
          placeholder={placeholder}
          aria-invalid={error !== null}
          aria-describedby={error ? "sk-value-error" : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            onChange?.(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              const err = onSubmit(text);
              setError(err);
              if (!err) setText("");
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
          style={{ width: 120, background: "var(--electric-dim)", color: "var(--ink-primary)", border: 0, borderRadius: 4, padding: "2px 6px", fontFamily: "var(--font-mono)", fontSize: 12, outline: "none" }}
        />
      </label>
      {error ? (
        <span id="sk-value-error" role="alert" style={{ fontSize: 11, color: "var(--error)" }}>
          {error}
        </span>
      ) : (
        <span style={{ fontSize: 10.5, color: "var(--ink-dim)" }}>{t("cad.skEditor.value.hint")}</span>
      )}
    </div>
  );
}

function midOf(e: SkEntity): P2 | null {
  if (e.kind === "line") return [(e.a![0] + e.b![0]) / 2, (e.a![1] + e.b![1]) / 2];
  if (e.kind === "arc") return arcMid(e);
  if (e.kind === "circle") return [e.c![0] + e.r!, e.c![1]];
  if (e.kind === "point") return e.p!;
  if (e.kind === "ellipse") return e.a!;
  const p = e.pts ?? [];
  return p[Math.floor(p.length / 2)] ?? null;
}

function distSeg(p: P2, a: P2, b: P2): number {
  const ab: P2 = [b[0] - a[0], b[1] - a[1]];
  const l2 = ab[0] ** 2 + ab[1] ** 2;
  const k = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - ab[0] * k, p[1] - a[1] - ab[1] * k);
}

/** Texto de la indicación de la herramienta en curso. */
function promptText(t: Translate, ed: Editor): string {
  if (ed.picking) return t("cad.skCurves.prompt");
  if (ed.box) return t(ed.box.s1[0] < ed.box.s0[0] ? "cad.skEditor.prompt.boxCrossing" : "cad.skEditor.prompt.boxWindow");
  const n = ed.tool.name;
  const k = ed.tool.pts.length;
  if (n.startsWith("c:")) {
    const kind = n.slice(2);
    const need = kind === "symmetric" ? 3 : ["horizontal", "vertical", "fix"].includes(kind) ? 1 : 2;
    return t("cad.skEditor.prompt.constrain", { n: need, name: t(`cad.sk.${kind}`) });
  }
  switch (n) {
    case "line":
      return t(k ? "cad.skEditor.prompt.line1" : "cad.skEditor.prompt.line0");
    case "rect":
    case "rect_center":
      return t(k ? (ed.tool.typed?.w ? "cad.skEditor.prompt.rectHeight" : "cad.skEditor.prompt.rect1") : n === "rect" ? "cad.skEditor.prompt.rect0" : "cad.skEditor.prompt.rectCenter0");
    case "rect_3pt":
      return t(`cad.skEditor.prompt.rect3_${Math.min(k, 2)}`);
    case "arc_center":
      return t(`cad.skEditor.prompt.arcCenter${Math.min(k, 2)}`);
    case "arc_tangent":
      return t(ed.tool.chainFrom ? "cad.skEditor.prompt.arcTangent1" : "cad.skEditor.prompt.arcTangent0");
    case "ellipse":
      return t(`cad.skEditor.prompt.ellipse${Math.min(k, 2)}`);
    case "pattern_linear":
      return t(ed.valueBox?.kind === "pattern" ? "cad.skEditor.prompt.patternCount" : `cad.skEditor.prompt.patternLinear${Math.min(k, 1)}`);
    case "pattern_circular":
      return t(ed.valueBox?.kind === "pattern" ? "cad.skEditor.prompt.patternCount" : "cad.skEditor.prompt.patternCircular0");
    case "extend":
    case "split":
    case "chamfer":
      return t(`cad.skEditor.prompt.${n}`);
    case "circle":
      return t(k ? "cad.skEditor.prompt.circle1" : "cad.skEditor.prompt.circle0");
    case "arc":
      return t(`cad.skEditor.prompt.arc${Math.min(k, 2)}`);
    case "slot":
      return t(`cad.skEditor.prompt.slot${Math.min(k, 2)}`);
    case "polygon":
      return t(k ? "cad.skEditor.prompt.polygon1" : "cad.skEditor.prompt.polygon0", {
        n: ed.poly.sides,
        mode: t(ed.poly.inscribed ? "cad.skEditor.polygon.inscribed" : "cad.skEditor.polygon.circumscribed"),
      });
    case "spline":
    case "dimension":
    case "trim":
    case "offset":
    case "mirror":
    case "fillet":
    case "project":
      return t(`cad.skEditor.prompt.${n}`);
    default:
      return t("cad.skEditor.prompt.select");
  }
}
