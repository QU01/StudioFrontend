"use client";

// SketchDrawDialog — dibujo libre con líneas en el editor CAD (casos 2D y axisimétricos del CFD).
//
// Lienzo SVG en coordenadas (u, v) del plano, en mm (v hacia arriba): clic = vértice, clic en el
// primero o Intro = cerrar, Mayús o «Horizontal/vertical» = ortogonal, rueda = zoom en el cursor,
// botón derecho arrastrando = desplazar, Retroceso = quitar el último. La geometría y su traducción
// al árbol viven en `lib/cadDraw.ts`; aquí sólo hay interacción. En modo edición (polilínea ya
// existente) sólo se cambian los vértices; en modo nuevo se elige plano y operación.

import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactElement, type WheelEvent } from "react";
import { Notice, SectionTitle, inputStyle, labelStyle } from "@/components/phy/ui";
import {
  crossesOpenPath,
  drawErrors,
  niceGrid,
  orthoFrom,
  samePoint,
  snap,
  viewBox,
  type DrawOperation,
  type DrawPlane,
  type Pt,
} from "@/lib/cadDraw";
import { useT } from "@/lib/i18n";

export interface SketchDrawResult {
  plane: DrawPlane;
  points: Pt[];
  operation: DrawOperation;
  makeResult: boolean;
}

export interface SketchDrawDialogProps {
  open: boolean;
  /** Edición de una polilínea existente: sus vértices y su plano (sin operación). */
  initial?: { points: Pt[]; plane: DrawPlane | null } | null;
  onClose: () => void;
  onCreate: (result: SketchDrawResult) => void;
  onApply: (points: Pt[]) => void;
}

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
const cta: CSSProperties = { ...ghost, fontWeight: 600, background: "var(--electric)", color: "var(--surface-0)", border: "1px solid var(--electric)" };
const mono: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)" };
const small: CSSProperties = { ...inputStyle, padding: "4px 8px", width: "88px" };

const fmt = (x: number) => (Math.abs(x) < 1e-9 ? "0" : Number(x.toPrecision(6)).toString());

export function SketchDrawDialog({ open, initial, onClose, onCreate, onApply }: SketchDrawDialogProps) {
  const t = useT();
  const editing = Boolean(initial);
  // El editor monta el diálogo al abrirlo: el estado inicial sale de `initial` (vacío o la polilínea).
  const [points, setPoints] = useState<Pt[]>(() => initial?.points ?? []);
  const [closed, setClosed] = useState(() => (initial?.points.length ?? 0) >= 3);
  const [plane, setPlane] = useState<DrawPlane>(() => initial?.plane ?? "XZ");
  const [view, setView] = useState(() => viewBox(initial?.points ?? []));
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

  const operation: DrawOperation =
    kind === "extrude" ? { kind, thickness: Number(thickness) } : { kind, axis, angle: Number(angle) };
  const errors = closed ? drawErrors(points, editing ? { kind: "extrude", thickness: 1 } : operation) : [];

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

  const place = useCallback(
    (raw: Pt): Pt => orthoFrom(points.at(-1) ?? null, snap(raw, snapOn ? grid : null), orthoOn || shift),
    [points, snapOn, grid, orthoOn, shift],
  );

  const addPoint = useCallback(
    (p: Pt) => {
      setWarn(null);
      if (closed) return;
      const first = points[0];
      if (points.length >= 3 && first && samePoint(p, first, 1e-9)) {
        if (crossesOpenPath(points, first, true)) return setWarn(t("cad.sketch.errors.crossing"));
        setClosed(true);
        return;
      }
      const last = points.at(-1);
      if (last && samePoint(last, p)) return;
      if (crossesOpenPath(points, p)) return setWarn(t("cad.sketch.errors.crossing"));
      setPoints([...points, p]);
    },
    [closed, points, t],
  );

  const closeShape = useCallback(() => {
    if (closed || points.length < 3) return;
    if (crossesOpenPath(points, points[0], true)) return setWarn(t("cad.sketch.errors.crossing"));
    setClosed(true);
  }, [closed, points, t]);

  const undo = useCallback(() => {
    setWarn(null);
    if (closed) return setClosed(false);
    setPoints((p) => p.slice(0, -1));
  }, [closed]);

  useEffect(() => {
    if (!open) return;
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA");
      if (e.key === "Shift") setShift(true);
      if (e.key === "Escape") onClose();
      if (typing) return;
      if (e.key === "Enter") closeShape();
      if (e.key === "Backspace" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")) {
        e.preventDefault();
        undo();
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
  }, [open, onClose, closeShape, undo]);

  if (!open) return null;

  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const w = toWorld(e);
    if (!w) return;
    const first = points[0];
    // Cerca del primer vértice (en píxeles) ⇒ cerrar, aunque la rejilla lo desplace.
    if (first && points.length >= 3 && Math.hypot(w[0] - first[0], w[1] - first[1]) * pxPerMm() <= CLOSE_PX) {
      return addPoint(first);
    }
    addPoint(place(w));
  };
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    if (pan.current) {
      const k = view.size / ((svgRef.current?.getBoundingClientRect().width ?? W) || W);
      const { x, y, u0, v0 } = pan.current;
      setView({ ...view, u0: u0 - (e.clientX - x) * k, v0: v0 + (e.clientY - y) * k });
      return;
    }
    const w = toWorld(e);
    setCursor(w ? place(w) : null);
  };
  const onWheel = (e: WheelEvent<SVGSVGElement>) => {
    const w = toWorld(e);
    if (!w) return;
    const f = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    const size = view.size * f;
    setView({ u0: w[0] - (w[0] - view.u0) * f, v0: w[1] - (w[1] - view.v0) * f, size });
  };

  // ── Dibujo del lienzo ───────────────────────────────────────────────────────
  const sx = (u: number) => ((u - view.u0) / view.size) * W;
  const sy = (v: number) => (1 - (v - view.v0) / view.size) * W;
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
  const path = points.map(([u, v]) => `${sx(u)},${sy(v)}`).join(" ");
  const last = points.at(-1);
  const valid = closed && errors.length === 0;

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
        <p style={{ ...mono, color: "var(--ink-muted)", margin: 0 }}>{t("cad.sketch.hint")}</p>

        <div className="flex flex-wrap gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2" style={{ minWidth: "320px" }}>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${W}`}
              className="w-full"
              style={{ aspectRatio: "1 / 1", background: "var(--surface-0)", borderRadius: "10px", cursor: closed ? "default" : "crosshair", touchAction: "none" }}
              onClick={onClick}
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
              {closed && points.length >= 3 ? (
                <polygon points={path} fill={valid ? "rgba(0,200,255,0.16)" : "rgba(255,80,80,0.14)"} stroke="var(--electric)" strokeWidth={2} />
              ) : (
                <polyline points={path} fill="none" stroke="var(--electric)" strokeWidth={2} />
              )}
              {!closed && last && cursor ? (
                <line x1={sx(last[0])} y1={sy(last[1])} x2={sx(cursor[0])} y2={sy(cursor[1])} stroke="var(--electric)" strokeOpacity={0.5} strokeDasharray="5 4" />
              ) : null}
              {points.map(([u, v], i) => (
                <circle key={i} cx={sx(u)} cy={sy(v)} r={i === 0 && !closed && points.length >= 3 ? 6 : 3.5}
                  fill={i === 0 ? "var(--electric)" : "var(--surface-0)"} stroke="var(--electric)" strokeWidth={1.5} />
              ))}
              {!closed && cursor ? <circle cx={sx(cursor[0])} cy={sy(cursor[1])} r={3} fill="var(--ink-primary)" /> : null}
            </svg>
            <div className="flex flex-wrap items-center gap-3" style={mono}>
              <span>{cursor ? t("cad.sketch.cursor", { u: fmt(cursor[0]), v: fmt(cursor[1]) }) : " "}</span>
              <span style={{ color: "var(--ink-muted)" }}>
                {t("cad.sketch.vertices", { n: points.length })} · {t(closed ? "cad.sketch.closed" : "cad.sketch.open")}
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
              <button type="button" className={buttonClass} style={ghost} onClick={() => setView(viewBox(points))}>{t("cad.sketch.fit")}</button>
            </div>
            <label className="flex items-center gap-2" style={mono}>
              <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} />
              {t("cad.sketch.snap")}
            </label>
            <label className="flex items-center gap-2" style={mono}>
              <input type="checkbox" checked={orthoOn} onChange={(e) => setOrthoOn(e.target.checked)} />
              {t("cad.sketch.ortho")}
            </label>
            {/* Vértice por coordenadas, para cotas exactas. */}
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
                disabled={closed || !Number.isFinite(Number(typed.u)) || !Number.isFinite(Number(typed.v)) || !typed.u.trim() || !typed.v.trim()}
                onClick={() => {
                  addPoint([Number(typed.u), Number(typed.v)]);
                  setTyped({ u: "", v: "" });
                }}
              >
                {t("cad.sketch.addPoint")}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass} style={ghost} onClick={undo} disabled={points.length === 0}>{t("cad.sketch.undoPoint")}</button>
              <button type="button" className={buttonClass} style={ghost} onClick={closeShape} disabled={closed || points.length < 3}>{t("cad.sketch.close")}</button>
              <button type="button" className={buttonClass} style={ghost} onClick={() => { setPoints([]); setClosed(false); setWarn(null); }} disabled={points.length === 0}>{t("cad.sketch.clear")}</button>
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
            disabled={!valid}
            onClick={() => (editing ? onApply(points) : onCreate({ plane, points, operation, makeResult }))}
          >
            {t(editing ? "cad.sketch.apply" : "cad.sketch.create")}
          </button>
        </div>
      </div>
    </div>
  );
}
