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
// Clic en el primer vértice cierra; Intro sin curva pendiente cierra con una recta; Mayús ortogonal; rueda =
// zoom en el cursor; botón derecho arrastrando = desplazar; Retroceso = deshacer. La geometría y su traducción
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
  type DrawOperation,
  type DrawPlane,
  type Pt,
  type Seg,
} from "@/lib/cadDraw";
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

type Tool = "line" | "arc" | "tangent_arc" | "spline" | "circle" | "rect";
const TOOLS: Array<{ tool: Tool; key: string }> = [
  { tool: "line", key: "l" },
  { tool: "arc", key: "a" },
  { tool: "tangent_arc", key: "t" },
  { tool: "spline", key: "s" },
  { tool: "circle", key: "c" },
  { tool: "rect", key: "r" },
];

const W = 640;
const CLOSE_PX = 10;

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

export function SketchDrawDialog({ open, initial, onClose, onCreate, onApply }: SketchDrawDialogProps) {
  const t = useT();
  const editing = Boolean(initial);
  // El editor monta el diálogo al abrirlo: el estado inicial sale de `initial` (vacío o el boceto).
  const [contour, setContour] = useState<Contour | null>(() => initial?.contour ?? null);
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
      setContour({ start: c.start, segs: [...c.segs, seg] });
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
    if (pending.length) return setPending(pending.slice(0, -1));
    if (!contour) return;
    if (contour.segs.length === 0) return setContour(null);
    setContour({ start: contour.start, segs: contour.segs.slice(0, -1) });
  }, [pending, contour]);

  const pickTool = useCallback(
    (next: Tool) => {
      // Cambiar de herramienta remata la spline pendiente; el resto de puntos pendientes se descarta.
      if (tool === "spline" && pending.length) finishSpline();
      else setPending([]);
      setTool(next);
      setWarn(null);
    },
    [tool, pending, finishSpline],
  );

  useEffect(() => {
    if (!open) return;
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA");
      if (e.key === "Shift") setShift(true);
      if (e.key === "Escape") onClose();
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
  }, [open, onClose, closeShape, undo, tool, pending, finishSpline, pickTool]);

  if (!open) return null;

  const snapped = (e: MouseEvent<SVGSVGElement>): Pt | null => {
    const w = toWorld(e);
    if (!w) return null;
    // Cerca del primer vértice (en píxeles) ⇒ ese vértice exacto, aunque la rejilla lo desplace.
    const s = contour?.start;
    if (s && contour && (contour.segs.length >= 1 || pending.length) && Math.hypot(w[0] - s[0], w[1] - s[1]) * pxPerMm() <= CLOSE_PX) return s;
    return place(w);
  };
  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0 || e.detail > 1) return;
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
    setCursor(snapped(e));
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
  } else if (cursor && contour && !closed) {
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
        <p style={{ ...mono, color: "var(--ink-muted)", margin: 0 }}>{t(`cad.sketch.toolHint.${tool}`)}</p>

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
        </div>

        <div className="flex flex-wrap gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2" style={{ minWidth: "320px" }}>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${W}`}
              className="w-full"
              style={{ aspectRatio: "1 / 1", background: "var(--surface-0)", borderRadius: "10px", cursor: closed && tool !== "circle" && tool !== "rect" ? "default" : "crosshair", touchAction: "none" }}
              onClick={onClick}
              onDoubleClick={() => {
                if (tool === "spline" && pending.length) finishSpline();
              }}
              onMouseMove={onMove}
              onMouseLeave={() => setCursor(null)}
              onWheel={onWheel}
              onContextMenu={(e) => e.preventDefault()}
              onMouseDown={(e) => {
                if (e.button === 1 || e.button === 2) pan.current = { x: e.clientX, y: e.clientY, u0: view.u0, v0: view.v0 };
              }}
              onMouseUp={() => {
                pan.current = null;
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
              {cursor && !(closed && tool !== "circle" && tool !== "rect") ? <circle cx={sx(cursor[0])} cy={sy(cursor[1])} r={3} fill="var(--ink-primary)" /> : null}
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
                disabled={!typed.u.trim() || !typed.v.trim() || !Number.isFinite(Number(typed.u)) || !Number.isFinite(Number(typed.v))}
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
              <button type="button" className={buttonClass} style={ghost} onClick={() => { setContour(null); setPending([]); setWarn(null); }} disabled={!contour && !pending.length}>{t("cad.sketch.clear")}</button>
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
