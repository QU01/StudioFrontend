"use client";

// SketchDrawDialog — dibujo libre en el editor CAD (casos 2D y axisimétricos del CFD).
//
// Lienzo SVG en coordenadas (u, v) del plano, en mm (v hacia arriba). Herramientas:
//   · Línea (L): clic = vértice.
//   · Arco por 3 puntos (A): un clic para un punto del arco y otro para su final.
//   · Arco tangente (T): clic = final; sale tangente al tramo anterior.
//   · Spline (S): cada clic añade un punto de paso; Intro, doble clic o «Terminar curva» la cierra en el
//     último punto (o en el primer vértice si se pincha ahí).
//   · Círculo (C): centro y un punto del borde. Rectángulo (R): dos esquinas. Sustituyen el dibujo.
//   · Cota (D): clic en una recta (longitud, o su proyección horizontal/vertical) o en un arco (radio), en dos
//     puntos, o —en modo ángulo— en dos rectas. Las cotas son motrices: al cambiar su valor el dibujo se mueve
//     para cumplirlas todas (`lib/cadDimensions.ts`) y viajan con el paso (`dimensions`).
// Clic en el primer vértice cierra; Intro sin curva pendiente cierra con una recta; Mayús ortogonal; rueda =
// zoom en el cursor; botón derecho arrastrando = desplazar; Retroceso = deshacer. Arrastrar cualquier punto lo
// mueve (y vuelve a cumplir las cotas con él fijo). Esc cancela lo que esté en curso (punto pendiente, selección
// de cota) o detiene la línea; un clic en uno de sus dos extremos la reanuda desde él (desde el primero,
// invirtiendo la cadena con `reverseContour`). Esc sólo cierra el diálogo sin dibujo. La geometría y su traducción
// al árbol viven en `lib/cadDraw.ts`; aquí sólo hay interacción. En modo edición sólo cambia el contorno.

import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactElement, type WheelEvent } from "react";
import { Notice, SectionTitle, inputStyle, labelStyle } from "@/components/phy/ui";
import {
  circleContour,
  contourClosed,
  contourEnd,
  contourErrors,
  endTangent,
  niceGrid,
  orthoFrom,
  rectContour,
  sampleContour,
  samePoint,
  segmentCrosses,
  segmentSamples,
  snap,
  viewBox,
  type Contour,
  type Dim,
  type DrawOperation,
  type DrawPlane,
  type Pt,
  type Seg,
} from "@/lib/cadDraw";
import { ORIGIN, contourPoints, dimSatisfied, measureDim, pointAt, pruneDims, reverseContour, segEnds, solveDims, withPoints } from "@/lib/cadDimensions";
import { useT } from "@/lib/i18n";

export interface SketchDrawResult {
  plane: DrawPlane;
  contour: Contour;
  operation: DrawOperation;
  makeResult: boolean;
}

export interface SketchDrawDialogProps {
  open: boolean;
  /** Edición de un boceto existente (`polyline` o `profile`): su contorno y su plano (sin operación). */
  initial?: { contour: Contour; plane: DrawPlane | null } | null;
  onClose: () => void;
  onCreate: (result: SketchDrawResult) => void;
  onApply: (contour: Contour) => void;
}

type Tool = "line" | "arc" | "tangent_arc" | "spline" | "circle" | "rect" | "dim";
const TOOLS: Array<{ tool: Tool; key: string }> = [
  { tool: "line", key: "l" },
  { tool: "arc", key: "a" },
  { tool: "tangent_arc", key: "t" },
  { tool: "spline", key: "s" },
  { tool: "circle", key: "c" },
  { tool: "rect", key: "r" },
  { tool: "dim", key: "d" },
];

/** Qué crea la herramienta Cota al pinchar dos puntos o una recta (un arco siempre da su radio). */
type DimMode = "distance" | "horizontal" | "vertical" | "angle";
const DIM_MODES: DimMode[] = ["distance", "horizontal", "vertical", "angle"];
/** Entidad bajo el cursor con la herramienta Cota: un punto (numeración de `contourPoints`, `ORIGIN` = origen) o un tramo. */
type DimHit = { type: "point" | "seg"; i: number };

const W = 640;
const CLOSE_PX = 10;
const HIT_POINT_PX = 8;
const HIT_SEG_PX = 6;
const DIM_OFFSET_PX = 20;

const buttonClass =
  "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
const ghost: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};
const active: CSSProperties = { ...ghost, color: "var(--ink-primary)", background: "rgba(58,160,255,0.12)", border: "1px solid var(--electric)" };
const cta: CSSProperties = { ...ghost, fontWeight: 600, background: "var(--electric)", color: "var(--surface-0)", border: "1px solid var(--electric)" };
const mono: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)" };
const small: CSSProperties = { ...inputStyle, padding: "4px 8px", width: "88px" };

const fmt = (x: number) => (Math.abs(x) < 1e-9 ? "0" : Number(x.toPrecision(6)).toString());

/** Polilínea muestreada de cada tramo (con su punto inicial), para pinchar tramos y anotar cotas. */
function segPaths(c: Contour): Pt[][] {
  const out: Pt[][] = [];
  let from = c.start;
  let tangent: Pt | null = null;
  for (const s of c.segs) {
    const r = segmentSamples(from, tangent, s);
    out.push(r ? [from, ...r.pts] : [from, s.to]);
    from = s.to;
    tangent = r?.tangentOut ?? null;
  }
  return out;
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l2 = dx * dx + dy * dy;
  const k = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy);
}

const sameDim = (a: Pick<Dim, "kind" | "refs">, b: Pick<Dim, "kind" | "refs">) =>
  a.kind === b.kind && [...a.refs].sort((x, y) => x - y).join(",") === [...b.refs].sort((x, y) => x - y).join(",");

/** Valor de una cota: se confirma con Intro o al salir; si el dibujo no puede cumplirlo vuelve al anterior. */
function DimValueInput({ value, focus, onCommit, label }: { value: number; focus: number; onCommit: (v: number) => boolean; label: string }) {
  const [text, setText] = useState(fmt(value));
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (focus > 0) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [focus]);
  const commit = () => {
    const v = Number(text);
    if (!text.trim() || !Number.isFinite(v)) return setText(fmt(value));
    if (Math.abs(v - value) < 1e-12) return;
    if (!onCommit(v)) setText(fmt(value));
  };
  return (
    <input
      ref={ref}
      value={text}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
      style={{ ...small, width: "80px" }}
      inputMode="decimal"
    />
  );
}

export function SketchDrawDialog({ open, initial, onClose, onCreate, onApply }: SketchDrawDialogProps) {
  const t = useT();
  const editing = Boolean(initial);
  // El editor monta el diálogo al abrirlo: el estado inicial sale de `initial` (vacío o el boceto).
  const [contour, setContour] = useState<Contour | null>(() => (initial ? pruneDims(initial.contour) : null));
  const [pending, setPending] = useState<Pt[]>([]);
  const [tool, setTool] = useState<Tool>("line");
  const [plane, setPlane] = useState<DrawPlane>(() => initial?.plane ?? "XZ");
  const [view, setView] = useState(() => viewBox(initial ? sampleContour(initial.contour) ?? [] : []));
  const [gridText, setGridText] = useState("");
  const [snapOn, setSnapOn] = useState(true);
  const [orthoOn, setOrthoOn] = useState(false);
  const [shift, setShift] = useState(false);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [kind, setKind] = useState<"extrude" | "revolve">("extrude");
  const [thickness, setThickness] = useState("10");
  const [axis, setAxis] = useState<"u" | "v">("u");
  const [angle, setAngle] = useState("360");
  const [makeResult, setMakeResult] = useState(true);
  const [warn, setWarn] = useState<string | null>(null);
  const [typed, setTyped] = useState<{ u: string; v: string }>({ u: "", v: "" });
  const [dimMode, setDimMode] = useState<DimMode>("distance");
  const [dimPick, setDimPick] = useState<DimHit | null>(null);
  const [hover, setHover] = useState<DimHit | null>(null);
  // Cota cuyo valor se está editando; `seq` sube en cada petición para volver a enfocar su input.
  const [focusDim, setFocusDim] = useState<{ i: number; seq: number } | null>(null);
  // Cadena de tramos en pausa (Esc): sin goma elástica; clic en el último punto (o elegir herramienta) para seguir.
  const [paused, setPaused] = useState(false);
  // Cursor sobre un punto arrastrable / arrastre en curso (`before`: el contorno al empezar, para deshacerlo).
  const [grab, setGrab] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ i: number; before: Contour; last: Contour; moved: boolean; x: number; y: number } | null>(null);
  // Tras arrastrar, el `click` que manda el navegador al soltar no debe añadir un punto.
  const swallowClick = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pan = useRef<{ x: number; y: number; u0: number; v0: number } | null>(null);

  const autoGrid = niceGrid(view.size);
  const gridValue = Number(gridText);
  const grid = gridText.trim() && Number.isFinite(gridValue) && gridValue > 0 ? gridValue : autoGrid;
  const closed = contour !== null && contourClosed(contour);

  const operation: DrawOperation =
    kind === "extrude" ? { kind, thickness: Number(thickness) } : { kind, axis, angle: Number(angle) };
  const errors = closed && contour ? contourErrors(contour, editing ? { kind: "extrude", thickness: 1 } : operation) : [];

  /** Pantalla → (u, v) del lienzo. */
  const toWorld = useCallback(
    (e: { clientX: number; clientY: number }): Pt | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const r = svg.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width;
      const fy = (e.clientY - r.top) / r.height;
      return [view.u0 + fx * view.size, view.v0 + (1 - fy) * view.size];
    },
    [view],
  );
  const pxPerMm = () => (svgRef.current?.getBoundingClientRect().width ?? W) / view.size;

  // Ortogonal respecto al último punto colocado (vértice o punto pendiente).
  const anchor = pending.length ? pending[pending.length - 1] : contour ? contourEnd(contour) : null;
  const place = useCallback(
    (raw: Pt): Pt => orthoFrom(anchor, snap(raw, snapOn ? grid : null), orthoOn || shift),
    [anchor, snapOn, grid, orthoOn, shift],
  );

  /** Añade un tramo si no cruza lo dibujado. */
  const pushSeg = useCallback(
    (c: Contour, seg: Seg): boolean => {
      if (segmentCrosses(c, seg)) {
        setWarn(t(seg.kind === "line" ? "cad.sketch.errors.crossing" : "cad.sketch.errors.curveCrossing"));
        return false;
      }
      setContour({ ...c, segs: [...c.segs, seg] });
      return true;
    },
    [t],
  );

  /** Termina la spline pendiente en `to` (o en su último punto). */
  const finishSpline = useCallback(
    (to?: Pt) => {
      if (!contour || pending.length === 0) return;
      const pts = to ? [...pending, to] : pending;
      const end = pts[pts.length - 1];
      const via = pts.slice(0, -1);
      if (pushSeg(contour, via.length ? { kind: "spline", via, to: end } : { kind: "line", to: end })) setPending([]);
    },
    [contour, pending, pushSeg],
  );

  const addPoint = useCallback(
    (p: Pt) => {
      setWarn(null);
      if (tool === "dim") return;
      if (tool === "circle" || tool === "rect") {
        if (pending.length === 0) return setPending([p]);
        const shape = tool === "circle" ? circleContour(pending[0], p) : rectContour(pending[0], p);
        setPending([]);
        if (shape) setContour(shape);
        return;
      }
      if (closed) return;
      if (!contour) {
        setContour({ start: p, segs: [] });
        setPaused(false);
        return;
      }
      const closing = contour.segs.length >= 1 && samePoint(p, contour.start, 1e-9);
      if (samePoint(p, contourEnd(contour)) && !closing) return;
      if (tool === "line") pushSeg(contour, { kind: "line", to: p });
      else if (tool === "arc") {
        if (pending.length === 0 && !closing) return setPending([p]);
        if (pending.length === 0) return;
        if (pushSeg(contour, { kind: "arc", through: pending[0], to: p })) setPending([]);
      } else if (tool === "tangent_arc") {
        if (contour.segs.length === 0) return setWarn(t("cad.sketch.errors.noTangent"));
        pushSeg(contour, { kind: "tangent_arc", to: p });
      } else if (closing) {
        if (pending.length) finishSpline(p);
        else pushSeg(contour, { kind: "line", to: p });
      } else setPending([...pending, p]);
    },
    [tool, pending, closed, contour, pushSeg, finishSpline, t],
  );

  const closeShape = useCallback(() => {
    if (!contour || closed) return;
    if (tool === "spline" && pending.length) return finishSpline(contour.start);
    if (contour.segs.length < 2) return;
    setPending([]);
    pushSeg(contour, { kind: "line", to: contour.start });
  }, [contour, closed, tool, pending, finishSpline, pushSeg]);

  const undo = useCallback(() => {
    setWarn(null);
    if (dimPick) return setDimPick(null);
    if (pending.length) return setPending(pending.slice(0, -1));
    if (!contour) return;
    if (contour.segs.length === 0) return setContour(null);
    // Las cotas que tocaban el tramo quitado (o su punto final) se van con él.
    setContour(pruneDims({ ...contour, segs: contour.segs.slice(0, -1) }));
    setFocusDim(null);
  }, [dimPick, pending, contour]);

  const pickTool = useCallback(
    (next: Tool) => {
      // Cambiar de herramienta remata la spline pendiente; el resto de puntos pendientes se descarta.
      if (tool === "spline" && pending.length) finishSpline();
      else setPending([]);
      setTool(next);
      // Una línea detenida sigue detenida: se reanuda pinchando el extremo desde el que seguir.
      setDimPick(null);
      setHover(null);
      setWarn(null);
    },
    [tool, pending, finishSpline],
  );

  /** Esc: cancela lo que esté en curso; sólo cierra el diálogo si aún no hay dibujo. */
  const cancel = useCallback(() => {
    setWarn(null);
    if (dimPick) return setDimPick(null);
    if (pending.length) return setPending([]);
    if (contour && !closed && !paused && tool !== "dim") return setPaused(true);
    if (!contour) onClose();
  }, [dimPick, pending, contour, closed, paused, tool, onClose]);

  // ── Cotas ───────────────────────────────────────────────────────────────────
  const dims = contour?.dims ?? [];

  /** Resuelve el dibujo con `next` como cotas; false (y aviso) si no se puede. */
  const applyDims = useCallback(
    (c: Contour, next: Dim[]): boolean => {
      const r = solveDims(c, next);
      if ("error" in r) {
        setWarn(t(`cad.sketch.dims.errors.${r.error}`));
        return false;
      }
      setWarn(null);
      setContour(r.contour);
      return true;
    },
    [t],
  );

  const addDim = useCallback(
    (c: Contour, kind: Dim["kind"], refs: number[]) => {
      setDimPick(null);
      const existing = (c.dims ?? []).findIndex((d) => sameDim(d, { kind, refs }));
      if (existing >= 0) return setFocusDim((f) => ({ i: existing, seq: (f?.seq ?? 0) + 1 }));
      const m = measureDim(c, { kind, refs, value: 1 });
      if (m === null || (kind !== "horizontal" && kind !== "vertical" && !(m > 1e-9))) return setWarn(t("cad.sketch.dims.errors.unmeasurable"));
      // Arranca con la medida actual redondeada (1e-4 mm o grados): el dibujo apenas se mueve.
      const value = Math.round(m * 1e4) / 1e4;
      const next = [...(c.dims ?? []), { kind, refs, value }];
      if (applyDims(c, next)) setFocusDim((f) => ({ i: next.length - 1, seq: (f?.seq ?? 0) + 1 }));
    },
    [applyDims, t],
  );

  const setDimValue = useCallback(
    (i: number, value: number): boolean => {
      const d = contour?.dims?.[i];
      if (!contour?.dims || !d) return false;
      const ok = d.kind === "horizontal" || d.kind === "vertical" ? value >= 0 : value > 0 && (d.kind !== "angle" || value < 180);
      if (!ok) {
        setWarn(t("cad.sketch.dims.errors.value"));
        return false;
      }
      return applyDims(contour, contour.dims.map((x, k) => (k === i ? { ...x, value } : x)));
    },
    [contour, applyDims, t],
  );

  const removeDim = useCallback(
    (i: number) => {
      if (!contour) return;
      const rest = (contour.dims ?? []).filter((_, k) => k !== i);
      setContour(rest.length ? { ...contour, dims: rest } : { start: contour.start, segs: contour.segs });
      setFocusDim(null);
      setWarn(null);
    },
    [contour],
  );

  /** Punto o tramo del dibujo bajo `w` (tolerancia en píxeles), para la herramienta Cota. */
  const hitAt = (w: Pt): DimHit | null => {
    if (!contour) return null;
    const px = pxPerMm();
    let best: DimHit | null = null;
    let bestD = HIT_POINT_PX;
    const pts = contourPoints(contour);
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(w[0] - pts[i][0], w[1] - pts[i][1]) * px;
      if (d <= bestD) [best, bestD] = [{ type: "point", i }, d];
    }
    // El origen del plano, salvo que un punto del dibujo esté encima (entonces gana el punto).
    const d0 = Math.hypot(w[0], w[1]) * px;
    if (d0 < bestD) best = { type: "point", i: ORIGIN };
    if (best) return best;
    bestD = HIT_SEG_PX;
    const paths = segPaths(contour);
    for (let i = 0; i < paths.length; i++) {
      for (let k = 0; k + 1 < paths[i].length; k++) {
        const d = distToSegment(w, paths[i][k], paths[i][k + 1]) * px;
        if (d <= bestD) [best, bestD] = [{ type: "seg", i }, d];
      }
    }
    return best;
  };

  const dimClick = (w: Pt) => {
    if (!contour) return;
    setWarn(null);
    const hit = hitAt(w);
    if (!hit) return setDimPick(null);
    const isLine = hit.type === "seg" && contour.segs[hit.i].kind === "line";
    if (dimMode === "angle") {
      if (!isLine) return setWarn(t("cad.sketch.dims.needLines"));
      if (!dimPick || dimPick.type !== "seg") return setDimPick(hit);
      if (dimPick.i === hit.i) return setDimPick(null);
      return addDim(contour, "angle", [dimPick.i, hit.i]);
    }
    if (hit.type === "point") {
      if (!dimPick || dimPick.type !== "point") return setDimPick(hit);
      if (dimPick.i === hit.i) return setDimPick(null);
      return addDim(contour, dimMode, [dimPick.i, hit.i]);
    }
    const kind = contour.segs[hit.i].kind;
    if (kind === "arc" || kind === "tangent_arc") return addDim(contour, "radius", [hit.i]);
    if (kind === "spline") return setWarn(t("cad.sketch.dims.spline"));
    addDim(contour, dimMode, segEnds(contour)[hit.i]);
  };

  useEffect(() => {
    if (!open) return;
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA");
      if (e.key === "Shift") setShift(true);
      if (e.key === "Escape") {
        e.preventDefault();
        // En un campo, Esc sólo lo suelta; fuera, cancela la operación en curso.
        if (typing) (target as HTMLElement).blur();
        else cancel();
        return;
      }
      if (typing) return;
      if (e.key === "Enter") {
        if (tool === "spline" && pending.length >= 1) finishSpline();
        else closeShape();
      }
      if (e.key === "Backspace" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")) {
        e.preventDefault();
        undo();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const hit = TOOLS.find((x) => x.key === e.key.toLowerCase());
        if (hit) pickTool(hit.tool);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShift(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [open, cancel, closeShape, undo, tool, pending, finishSpline, pickTool]);

  if (!open) return null;

  const snapped = (e: MouseEvent<SVGSVGElement>): Pt | null => {
    const w = toWorld(e);
    if (!w) return null;
    // Cerca del primer vértice (en píxeles) ⇒ ese vértice exacto, aunque la rejilla lo desplace.
    const s = contour?.start;
    if (s && contour && (contour.segs.length >= 1 || pending.length) && Math.hypot(w[0] - s[0], w[1] - s[1]) * pxPerMm() <= CLOSE_PX) return s;
    return place(w);
  };
  /** Punto del dibujo (no el origen) bajo `w`, para arrastrarlo. */
  const pointUnder = (w: Pt): number | null => {
    if (!contour) return null;
    const px = pxPerMm();
    let best: number | null = null;
    let bestD = HIT_POINT_PX;
    const pts = contourPoints(contour);
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(w[0] - pts[i][0], w[1] - pts[i][1]) * px;
      if (d <= bestD) [best, bestD] = [i, d];
    }
    return best;
  };
  /** Suelta el punto arrastrado: deshace si deja un tramo imposible y vuelve a cumplir las cotas (con él fijo). */
  const finishDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    setDragging(false);
    swallowClick.current = true;
    const pts = contourPoints(d.last);
    if (!sampleContour(d.last) || segEnds(d.last).some(([a, b]) => samePoint(pts[a], pts[b]))) {
      setContour(d.before);
      return setWarn(t("cad.sketch.errors.tramoImposible"));
    }
    if (!d.last.dims?.length) return;
    const r = solveDims(d.last, d.last.dims, d.i);
    if ("error" in r) {
      setContour(d.before);
      return setWarn(t(`cad.sketch.dims.errors.${r.error}`));
    }
    setContour(r.contour);
  };
  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (e.button !== 0 || e.detail > 1) return;
    if (tool === "dim") {
      const w = toWorld(e);
      if (w) dimClick(w);
      return;
    }
    // Línea en pausa: un clic en uno de sus extremos la reanuda desde él (desde el primero, invirtiendo la
    // cadena); círculo y rectángulo sustituyen el dibujo, así que no esperan.
    if (paused && contour && !closed && tool !== "circle" && tool !== "rect") {
      const w = toWorld(e);
      const near = (p: Pt) => w !== null && Math.hypot(w[0] - p[0], w[1] - p[1]) * pxPerMm() <= CLOSE_PX;
      if (near(contourEnd(contour))) setPaused(false);
      else if (near(contour.start)) {
        const rev = reverseContour(contour);
        if (!rev) return setWarn(t("cad.sketch.errors.tramoImposible"));
        setContour(rev);
        setPaused(false);
      }
      return;
    }
    const p = snapped(e);
    if (p) addPoint(p);
  };
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    if (pan.current) {
      const k = view.size / ((svgRef.current?.getBoundingClientRect().width ?? W) || W);
      const { x, y, u0, v0 } = pan.current;
      setView({ ...view, u0: u0 - (e.clientX - x) * k, v0: v0 + (e.clientY - y) * k });
      return;
    }
    const d = drag.current;
    if (d) {
      // Umbral de 4 px: por debajo es un clic (cerrar en el primer vértice, reanudar, elegir punto de cota).
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      if (!d.moved) setDragging(true);
      d.moved = true;
      const w = toWorld(e);
      if (!w) return;
      const p = snap(w, snapOn ? grid : null);
      const pts = contourPoints(d.before);
      pts[d.i] = p;
      d.last = withPoints(d.before, pts);
      setContour(d.last);
      setCursor(p);
      return;
    }
    setCursor(snapped(e));
    const w = toWorld(e);
    setGrab(w !== null && pointUnder(w) !== null);
    if (tool === "dim") setHover(w ? hitAt(w) : null);
  };
  const onWheel = (e: WheelEvent<SVGSVGElement>) => {
    const w = toWorld(e);
    if (!w) return;
    const f = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    setView({ u0: w[0] - (w[0] - view.u0) * f, v0: w[1] - (w[1] - view.v0) * f, size: view.size * f });
  };

  // ── Dibujo del lienzo ───────────────────────────────────────────────────────
  const sx = (u: number) => ((u - view.u0) / view.size) * W;
  const sy = (v: number) => (1 - (v - view.v0) / view.size) * W;
  const poly = (pts: Pt[]) => pts.map(([u, v]) => `${sx(u)},${sy(v)}`).join(" ");
  const lines: ReactElement[] = [];
  const g0u = Math.ceil(view.u0 / grid) * grid;
  const g0v = Math.ceil(view.v0 / grid) * grid;
  for (let u = g0u, i = 0; u <= view.u0 + view.size && i < 400; u += grid, i++) {
    lines.push(<line key={`u${i}`} x1={sx(u)} x2={sx(u)} y1={0} y2={W} stroke="rgba(255,255,255,0.06)" />);
  }
  for (let v = g0v, i = 0; v <= view.v0 + view.size && i < 400; v += grid, i++) {
    lines.push(<line key={`v${i}`} y1={sy(v)} y2={sy(v)} x1={0} x2={W} stroke="rgba(255,255,255,0.06)" />);
  }
  const revolveAxis = !editing && kind === "revolve";
  const drawn = contour ? sampleContour(contour) ?? [contour.start] : [];
  const valid = closed && errors.length === 0;

  // Vista previa del tramo que se está dibujando (hasta el cursor).
  let preview: Pt[] = [];
  if (cursor && (tool === "circle" || tool === "rect") && pending.length) {
    const shape = tool === "circle" ? circleContour(pending[0], cursor) : rectContour(pending[0], cursor);
    preview = shape ? sampleContour(shape) ?? [] : [];
  } else if (cursor && contour && !closed && !paused && !dragging) {
    const from = contourEnd(contour);
    const seg: Seg | null =
      tool === "line" ? { kind: "line", to: cursor }
      : tool === "arc" ? (pending.length ? { kind: "arc", through: pending[0], to: cursor } : { kind: "line", to: cursor })
      : tool === "tangent_arc" ? (contour.segs.length ? { kind: "tangent_arc", to: cursor } : null)
      : tool === "spline" ? (pending.length ? { kind: "spline", via: pending, to: cursor } : { kind: "line", to: cursor })
      : null;
    const s = seg && !samePoint(from, cursor) ? segmentSamples(from, endTangent(contour), seg) : null;
    preview = s ? [from, ...s.pts] : [];
  }
  const markers: Array<{ p: Pt; kind: "start" | "vertex" | "control" }> = [];
  if (contour) {
    markers.push({ p: contour.start, kind: "start" });
    for (const s of contour.segs) {
      if (s.through) markers.push({ p: s.through, kind: "control" });
      for (const v of s.via ?? []) markers.push({ p: v, kind: "control" });
      markers.push({ p: s.to, kind: "vertex" });
    }
  }
  for (const p of pending) markers.push({ p, kind: "control" });
  const counts = contour ? contour.segs.length : 0;

  // Cotas sobre el lienzo (coordenadas de pantalla): línea de cota desplazada hacia fuera del dibujo y su
  // valor, que se pincha para editarlo. Con la herramienta Cota, además, lo pinchado y lo que hay bajo el cursor.
  const dimMarks: ReactElement[] = [];
  const dimHighlights: ReactElement[] = [];
  if (contour) {
    const pts = contourPoints(contour);
    const paths = segPaths(contour);
    const ends = segEnds(contour);
    const S = (p: Pt): Pt => [sx(p[0]), sy(p[1])];
    const unit = (a: Pt, b: Pt): Pt => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const cen = S([pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]);
    /** `n` o su opuesto: el que se aleja del centro del dibujo desde `p`. */
    const away = (p: Pt, n: Pt): Pt => ((p[0] - cen[0]) * n[0] + (p[1] - cen[1]) * n[1] < 0 ? [-n[0], -n[1]] : n);
    const off = (p: Pt, n: Pt, k: number): Pt => [p[0] + n[0] * k, p[1] + n[1] * k];
    // Cotas horizontales/verticales del mismo lado: cada una un escalón más afuera, para que no se pisen.
    const stack = new Map<string, number>();
    const level = (key: string) => {
      const k = stack.get(key) ?? 0;
      stack.set(key, k + 1);
      return DIM_OFFSET_PX + 18 * k;
    };
    dims.forEach((d, i) => {
      const color = focusDim?.i === i ? "var(--cyan)" : dimSatisfied(contour, d) ? "var(--ink-muted)" : "var(--warning)";
      const text = d.kind === "radius" ? `R ${fmt(d.value)}` : d.kind === "angle" ? `${fmt(d.value)}°` : fmt(d.value);
      const seg = (a: Pt, b: Pt, key: string, dash?: string) => (
        <line key={key} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={1} strokeDasharray={dash} />
      );
      const parts: ReactElement[] = [];
      let label: Pt;
      if (d.kind === "radius") {
        const path = paths[d.refs[0]].map(S);
        const k = Math.floor(path.length / 2);
        const m = path[k];
        const tan = unit(path[Math.max(0, k - 1)], path[Math.min(path.length - 1, k + 1)]);
        const n = away(m, [-tan[1], tan[0]]);
        const tip = off(m, n, DIM_OFFSET_PX);
        parts.push(seg(m, tip, "r"));
        label = off(tip, n, 10);
      } else if (d.kind === "angle") {
        const [a0, a1] = ends[d.refs[0]];
        const [b0, b1] = ends[d.refs[1]];
        const shared = [a0, a1].find((p) => p === b0 || p === b1);
        if (shared === undefined) {
          const ma = paths[d.refs[0]].map(S);
          const mb = paths[d.refs[1]].map(S);
          const ca: Pt = [(ma[0][0] + ma[ma.length - 1][0]) / 2, (ma[0][1] + ma[ma.length - 1][1]) / 2];
          const cb: Pt = [(mb[0][0] + mb[mb.length - 1][0]) / 2, (mb[0][1] + mb[mb.length - 1][1]) / 2];
          parts.push(seg(ca, cb, "a", "3 3"));
          label = [(ca[0] + cb[0]) / 2, (ca[1] + cb[1]) / 2 - 6];
        } else {
          const v = S(pts[shared]);
          const ua = unit(v, S(pts[a0 === shared ? a1 : a0]));
          const ub = unit(v, S(pts[b0 === shared ? b1 : b0]));
          const R = 26;
          const [p1, p2] = [off(v, ua, R), off(v, ub, R)];
          const sweep = ua[0] * ub[1] - ua[1] * ub[0] > 0 ? 1 : 0;
          parts.push(<path key="a" d={`M ${p1[0]} ${p1[1]} A ${R} ${R} 0 0 ${sweep} ${p2[0]} ${p2[1]}`} fill="none" stroke={color} strokeWidth={1} />);
          const bis = unit([0, 0], [ua[0] + ub[0], ua[1] + ub[1]]);
          label = off(v, Math.hypot(ua[0] + ub[0], ua[1] + ub[1]) > 1e-6 ? bis : [-ua[1], ua[0]], R + 14);
        }
      } else {
        const [a, b] = [S(pointAt(pts, d.refs[0])), S(pointAt(pts, d.refs[1]))];
        const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        let n: Pt;
        let a2: Pt;
        let b2: Pt;
        if (d.kind === "horizontal") {
          n = away(mid, [0, -1]);
          const k = level(`h${n[1]}`);
          const y = n[1] < 0 ? Math.min(a[1], b[1]) - k : Math.max(a[1], b[1]) + k;
          [a2, b2] = [[a[0], y], [b[0], y]];
        } else if (d.kind === "vertical") {
          n = away(mid, [1, 0]);
          const k = level(`v${n[0]}`);
          const x = n[0] > 0 ? Math.max(a[0], b[0]) + k : Math.min(a[0], b[0]) - k;
          [a2, b2] = [[x, a[1]], [x, b[1]]];
        } else {
          const t0 = unit(a, b);
          n = away(mid, [-t0[1], t0[0]]);
          [a2, b2] = [off(a, n, DIM_OFFSET_PX), off(b, n, DIM_OFFSET_PX)];
        }
        parts.push(seg(a, a2, "ea", "2 3"), seg(b, b2, "eb", "2 3"), seg(a2, b2, "d"));
        parts.push(<circle key="ta" cx={a2[0]} cy={a2[1]} r={2} fill={color} />, <circle key="tb" cx={b2[0]} cy={b2[1]} r={2} fill={color} />);
        label = off([(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2], n, 10);
      }
      dimMarks.push(
        <g key={`dim${i}`}>
          {parts}
          <text
            x={label[0]}
            y={label[1]}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={12}
            fontFamily="var(--quasar-font-mono)"
            fill={color}
            stroke="var(--surface-0)"
            strokeWidth={3}
            paintOrder="stroke"
            style={{ cursor: "pointer" }}
            onClick={(e) => {
              e.stopPropagation();
              setFocusDim((f) => ({ i, seq: (f?.seq ?? 0) + 1 }));
            }}
          >
            {text}
          </text>
        </g>,
      );
    });
    if (tool === "dim") {
      const mark = (h: DimHit, key: string, strong: boolean) =>
        h.type === "point" ? (
          <circle key={key} cx={sx(pointAt(pts, h.i)[0])} cy={sy(pointAt(pts, h.i)[1])} r={7} fill="none" stroke="var(--cyan)" strokeWidth={strong ? 2 : 1} />
        ) : (
          <polyline key={key} points={poly(paths[h.i])} fill="none" stroke="var(--cyan)" strokeWidth={strong ? 5 : 4} strokeOpacity={strong ? 0.6 : 0.3} />
        );
      if (hover && !(dimPick && hover.type === dimPick.type && hover.i === dimPick.i)) dimHighlights.push(mark(hover, "hover", false));
      if (dimPick) dimHighlights.push(mark(dimPick, "pick", true));
      // El origen, acotable como un punto más (fija la posición del dibujo en el plano).
      dimHighlights.push(
        <g key="origin" style={{ pointerEvents: "none" }}>
          <circle cx={sx(0)} cy={sy(0)} r={4} fill="var(--surface-0)" stroke="var(--ink-primary)" strokeWidth={1.5} />
          <circle cx={sx(0)} cy={sy(0)} r={1.5} fill="var(--ink-primary)" />
          <text x={sx(0) - 7} y={sy(0) + 14} textAnchor="end" fontSize={10} fontFamily="var(--quasar-font-mono)" fill="var(--ink-dim)">
            {t("cad.sketch.dims.origin")}
          </text>
        </g>,
      );
      // Numeración de los puntos (la de la lista de cotas).
      pts.forEach(([u, v], i) =>
        dimHighlights.push(
          <text key={`p${i}`} x={sx(u) + 7} y={sy(v) - 7} fontSize={10} fontFamily="var(--quasar-font-mono)" fill="var(--ink-dim)" style={{ pointerEvents: "none" }}>
            {t("cad.sketch.dims.point", { n: i + 1 })}
          </text>,
        ),
      );
    }
  }
  /** Qué acota cada cota, para la lista del panel. */
  const dimRefsText = (d: Dim) =>
    d.kind === "radius" || d.kind === "angle"
      ? d.refs.map((r) => t("cad.sketch.dims.segment", { n: r + 1 })).join(" · ")
      : d.refs.map((r) => (r === ORIGIN ? t("cad.sketch.dims.origin") : t("cad.sketch.dims.point", { n: r + 1 }))).join("–");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.55)" }} onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(editing ? "cad.sketch.editTitle" : "cad.sketch.title")}
        className="flex w-full max-w-5xl flex-col gap-3 rounded-xl p-5"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)", maxHeight: "94vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <SectionTitle>{t(editing ? "cad.sketch.editTitle" : "cad.sketch.title")}</SectionTitle>
        <p style={{ ...mono, color: "var(--ink-muted)", margin: 0 }}>
          {tool === "dim" && dimPick ? t(dimPick.type === "seg" ? "cad.sketch.dims.pickSecondLine" : "cad.sketch.dims.pickSecond")
            : paused && contour && !closed && tool !== "dim" && tool !== "circle" && tool !== "rect" ? t("cad.sketch.paused")
            : t(`cad.sketch.toolHint.${tool}`)}
        </p>

        {/* Herramientas de curva (atajos L, A, T, S, C, R). */}
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t("cad.sketch.tools")}>
          {TOOLS.map(({ tool: k, key }) => (
            <button key={k} type="button" className={buttonClass} style={tool === k ? active : ghost} aria-pressed={tool === k}
              onClick={() => pickTool(k)} title={`${t(`cad.sketch.tool.${k}`)} (${key.toUpperCase()})`}>
              {t(`cad.sketch.tool.${k}`)}
            </button>
          ))}
          {tool === "spline" && pending.length ? (
            <button type="button" className={buttonClass} style={ghost} onClick={() => finishSpline()}>{t("cad.sketch.finishCurve")}</button>
          ) : null}
          {tool === "dim" ? (
            <div className="flex flex-wrap items-center gap-1 pl-2" role="radiogroup" aria-label={t("cad.sketch.dims.modes")} style={{ borderLeft: "1px solid var(--surface-3)" }}>
              {DIM_MODES.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={dimMode === m} className={buttonClass} style={dimMode === m ? active : ghost}
                  onClick={() => { setDimMode(m); setDimPick(null); }}>
                  {t(`cad.sketch.dims.mode.${m}`)}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2" style={{ minWidth: "320px" }}>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${W}`}
              className="w-full"
              style={{
                aspectRatio: "1 / 1",
                background: "var(--surface-0)",
                borderRadius: "10px",
                cursor: dragging ? "grabbing"
                  : grab ? "grab"
                  : tool === "dim" ? (hover ? "pointer" : "default")
                  : (closed || paused) && tool !== "circle" && tool !== "rect" ? "default" : "crosshair",
                touchAction: "none",
              }}
              onClick={onClick}
              onDoubleClick={() => {
                if (tool === "spline" && pending.length) finishSpline();
              }}
              onMouseMove={onMove}
              onMouseLeave={() => {
                finishDrag();
                setCursor(null);
                setHover(null);
                setGrab(false);
              }}
              onWheel={onWheel}
              onContextMenu={(e) => e.preventDefault()}
              onMouseDown={(e) => {
                swallowClick.current = false;
                if (e.button === 1 || e.button === 2) pan.current = { x: e.clientX, y: e.clientY, u0: view.u0, v0: view.v0 };
                // Botón izquierdo sobre un punto: posible arrastre (se decide al moverse 4 px).
                const w = e.button === 0 && contour ? toWorld(e) : null;
                const i = w ? pointUnder(w) : null;
                if (contour && i !== null) drag.current = { i, before: contour, last: contour, moved: false, x: e.clientX, y: e.clientY };
              }}
              onMouseUp={() => {
                pan.current = null;
                finishDrag();
              }}
              role="img"
              aria-label={t("cad.sketch.title")}
            >
              {lines}
              {/* Ejes u (horizontal) y v (vertical); el de revolución, resaltado. */}
              <line x1={0} x2={W} y1={sy(0)} y2={sy(0)} stroke={revolveAxis && axis === "u" ? "var(--warning)" : "rgba(255,255,255,0.28)"} strokeDasharray={revolveAxis && axis === "u" ? "8 4" : undefined} />
              <line y1={0} y2={W} x1={sx(0)} x2={sx(0)} stroke={revolveAxis && axis === "v" ? "var(--warning)" : "rgba(255,255,255,0.28)"} strokeDasharray={revolveAxis && axis === "v" ? "8 4" : undefined} />
              {closed ? (
                <polygon points={poly(drawn)} fill={valid ? "rgba(0,200,255,0.16)" : "rgba(255,80,80,0.14)"} stroke="var(--electric)" strokeWidth={2} />
              ) : (
                <polyline points={poly(drawn)} fill="none" stroke="var(--electric)" strokeWidth={2} />
              )}
              {preview.length ? <polyline points={poly(preview)} fill="none" stroke="var(--electric)" strokeOpacity={0.55} strokeDasharray="5 4" /> : null}
              {/* Puntos de control de arcos y splines unidos a su tramo, para leer la construcción. */}
              {markers.map(({ p: [u, v], kind: mk }, i) =>
                mk === "control" ? (
                  <rect key={i} x={sx(u) - 3} y={sy(v) - 3} width={6} height={6} fill="none" stroke="var(--ink-muted)" strokeWidth={1.2} />
                ) : (
                  <circle key={i} cx={sx(u)} cy={sy(v)} r={mk === "start" && !closed && counts >= 1 ? 6 : 3.5}
                    fill={mk === "start" ? "var(--electric)" : "var(--surface-0)"} stroke="var(--electric)" strokeWidth={1.5} />
                ),
              )}
              {/* Línea detenida: anillos en los dos extremos desde los que se puede seguir. */}
              {paused && contour && !closed && tool !== "dim" && tool !== "circle" && tool !== "rect"
                ? (contour.segs.length ? [contour.start, contourEnd(contour)] : [contour.start]).map(([u, v], i) => (
                    <circle key={`resume${i}`} cx={sx(u)} cy={sy(v)} r={10} fill="none" stroke="var(--cyan)" strokeWidth={1.5} strokeDasharray="3 3" />
                  ))
                : null}
              {dimHighlights}
              {dimMarks}
              {cursor && tool !== "dim" && !(closed && tool !== "circle" && tool !== "rect") ? <circle cx={sx(cursor[0])} cy={sy(cursor[1])} r={3} fill="var(--ink-primary)" /> : null}
            </svg>
            <div className="flex flex-wrap items-center gap-3" style={mono}>
              <span>{cursor ? t("cad.sketch.cursor", { u: fmt(cursor[0]), v: fmt(cursor[1]) }) : " "}</span>
              <span style={{ color: "var(--ink-muted)" }}>
                {t("cad.sketch.segments", { n: counts })} · {t(closed ? "cad.sketch.closed" : "cad.sketch.open")}
              </span>
            </div>
          </div>

          <div className="flex w-72 flex-col gap-3">
            {!editing ? (
              <label className="flex flex-col gap-1">
                <span style={labelStyle}>{t("cad.sketch.plane")}</span>
                <select value={plane} onChange={(e) => setPlane(e.target.value as DrawPlane)} style={inputStyle}>
                  <option value="XZ">{t("cad.sketch.planeXZ")}</option>
                  <option value="XY">{t("cad.sketch.planeXY")}</option>
                  <option value="YZ">{t("cad.sketch.planeYZ")}</option>
                </select>
              </label>
            ) : null}
            <div className="flex items-end gap-2">
              <label className="flex flex-col gap-1">
                <span style={labelStyle}>{t("cad.sketch.grid")}</span>
                <input value={gridText} placeholder={fmt(autoGrid)} onChange={(e) => setGridText(e.target.value)} style={small} inputMode="decimal" />
              </label>
              <button type="button" className={buttonClass} style={ghost} onClick={() => setView(viewBox(drawn))}>{t("cad.sketch.fit")}</button>
            </div>
            <label className="flex items-center gap-2" style={mono}>
              <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} />
              {t("cad.sketch.snap")}
            </label>
            <label className="flex items-center gap-2" style={mono}>
              <input type="checkbox" checked={orthoOn} onChange={(e) => setOrthoOn(e.target.checked)} />
              {t("cad.sketch.ortho")}
            </label>
            {/* Punto por coordenadas (vértice, punto de arco o de spline según la herramienta). */}
            <div className="flex items-end gap-2">
              {(["u", "v"] as const).map((k) => (
                <label key={k} className="flex flex-col gap-1">
                  <span style={labelStyle}>{k} [mm]</span>
                  <input value={typed[k]} onChange={(e) => setTyped({ ...typed, [k]: e.target.value })} style={{ ...small, width: "72px" }} inputMode="decimal" />
                </label>
              ))}
              <button
                type="button"
                className={buttonClass}
                style={ghost}
                disabled={tool === "dim" || !typed.u.trim() || !typed.v.trim() || !Number.isFinite(Number(typed.u)) || !Number.isFinite(Number(typed.v))}
                onClick={() => {
                  addPoint([Number(typed.u), Number(typed.v)]);
                  setTyped({ u: "", v: "" });
                }}
              >
                {t("cad.sketch.addPoint")}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass} style={ghost} onClick={undo} disabled={!contour && !pending.length}>{t("cad.sketch.undoPoint")}</button>
              <button type="button" className={buttonClass} style={ghost} onClick={closeShape} disabled={!contour || closed || (contour.segs.length < 2 && !(tool === "spline" && pending.length))}>{t("cad.sketch.close")}</button>
              <button type="button" className={buttonClass} style={ghost} onClick={() => { setContour(null); setPending([]); setPaused(false); setDimPick(null); setWarn(null); }} disabled={!contour && !pending.length}>{t("cad.sketch.clear")}</button>
            </div>

            {!editing ? (
              <fieldset className="flex flex-col gap-2" style={{ border: "none", margin: 0, padding: 0 }}>
                <legend style={labelStyle}>{t("cad.sketch.operation")}</legend>
                <label className="flex items-center gap-2" style={mono}>
                  <input type="radio" checked={kind === "extrude"} onChange={() => setKind("extrude")} />
                  {t("cad.sketch.extrude")}
                </label>
                {kind === "extrude" ? (
                  <label className="flex items-center gap-2 pl-6" style={mono}>
                    {t("cad.sketch.thickness")}
                    <input value={thickness} onChange={(e) => setThickness(e.target.value)} style={small} inputMode="decimal" />
                  </label>
                ) : null}
                <label className="flex items-center gap-2" style={mono}>
                  <input type="radio" checked={kind === "revolve"} onChange={() => setKind("revolve")} />
                  {t("cad.sketch.revolve")}
                </label>
                {kind === "revolve" ? (
                  <div className="flex flex-col gap-2 pl-6">
                    <label className="flex items-center gap-2" style={mono}>
                      {t("cad.sketch.axis")}
                      <select value={axis} onChange={(e) => setAxis(e.target.value as "u" | "v")} style={{ ...small, width: "140px" }}>
                        <option value="u">{t("cad.sketch.axisU")}</option>
                        <option value="v">{t("cad.sketch.axisV")}</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2" style={mono}>
                      {t("cad.sketch.angle")}
                      <input value={angle} onChange={(e) => setAngle(e.target.value)} style={small} inputMode="decimal" />
                    </label>
                  </div>
                ) : null}
                <label className="flex items-center gap-2" style={mono}>
                  <input type="checkbox" checked={makeResult} onChange={(e) => setMakeResult(e.target.checked)} />
                  {t("cad.sketch.makeResult")}
                </label>
                <p style={{ ...mono, fontSize: "11px", color: "var(--ink-dim)", margin: 0 }}>{t("cad.sketch.cfdHint")}</p>
              </fieldset>
            ) : null}

            {/* Cotas: valor editable (Intro o salir del campo lo aplica), qué acota y si se cumple. */}
            <div className="flex flex-col gap-2">
              <span style={labelStyle}>{t("cad.sketch.dims.title")}</span>
              {dims.length === 0 ? (
                <p style={{ ...mono, fontSize: "11px", color: "var(--ink-dim)", margin: 0 }}>{t("cad.sketch.dims.empty")}</p>
              ) : (
                dims.map((d, i) => {
                  const ok = contour ? dimSatisfied(contour, d) : true;
                  const name = `${t(`cad.sketch.dims.kind.${d.kind}`)} ${dimRefsText(d)}`;
                  return (
                    <div key={`${i}-${d.kind}-${d.refs.join(",")}-${d.value}`} className="flex items-center gap-2" style={mono}>
                      <span className="min-w-0 flex-1 truncate" title={name} style={{ color: focusDim?.i === i ? "var(--cyan)" : ok ? "var(--ink-primary)" : "var(--warning)" }}>
                        {name}
                        {ok ? null : <span style={{ color: "var(--warning)" }}> · {t("cad.sketch.dims.unsatisfied")}</span>}
                      </span>
                      <DimValueInput value={d.value} label={name} focus={focusDim?.i === i ? focusDim.seq : 0} onCommit={(v) => setDimValue(i, v)} />
                      <span style={{ color: "var(--ink-muted)", width: "22px" }}>{d.kind === "angle" ? "°" : "mm"}</span>
                      <button type="button" className={buttonClass} style={{ ...ghost, padding: "0 8px" }} onClick={() => removeDim(i)} aria-label={t("cad.sketch.dims.remove")} title={t("cad.sketch.dims.remove")}>
                        ×
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {warn ? <Notice tone="warn">{warn}</Notice> : null}
            {errors.map((e) => (
              <Notice key={e} tone="err">{t(`cad.sketch.errors.${e}`)}</Notice>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button type="button" className={buttonClass} style={ghost} onClick={onClose}>{t("cad.sketch.cancel")}</button>
          <button
            type="button"
            className={`${buttonClass} px-4`}
            style={cta}
            disabled={!valid || !contour}
            onClick={() => {
              if (!contour) return;
              if (editing) onApply(contour);
              else onCreate({ plane, contour, operation, makeResult });
            }}
          >
            {t(editing ? "cad.sketch.apply" : "cad.sketch.create")}
          </button>
        </div>
      </div>
    </div>
  );
}
