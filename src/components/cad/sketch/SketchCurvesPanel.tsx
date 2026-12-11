"use client";

// SketchCurvesPanel — panel «Curvas» del boceto (comando `sk.curves`): inserta un perfil NACA de la
// biblioteca (o cualquier designación de 4 dígitos y de 5 dígitos estándar) o una curva leída de un
// fichero del usuario, con cuerda, punto de inserción, giro y espejo, y una vista previa
// discontinua en el visor. Con una curva seleccionada, la recoloca conservando sus ids.
//
// La lógica es pura (`lib/cadCurves`); el fichero se lee en el navegador como texto con topes de
// tamaño antes de leerlo, y sólo se usan sus números (nunca se ejecuta ni se manda como código).

import { useMemo, useRef, useState, type CSSProperties } from "react";
import {
  checkPlacement,
  curveLabel,
  curvePreview,
  fmtCurve,
  MAX_FILE_BYTES,
  NACA_DEFAULT_POINTS,
  NACA_LIBRARY,
  NACA_POINT_CHOICES,
  nacaShape,
  parseCurveFile,
  parseNaca,
  type CurveShape,
  type Placement,
} from "@/lib/cadCurves";
import { entitySamples, type CurveMeta, type P2 } from "@/lib/cadSketchModel";
import { useT } from "@/lib/i18n";
import { CadIcon } from "../shell/CadIcon";
import { floatBox, focusRing, MONO, primaryButton, secondaryButton } from "../shell/shellUi";
import type { useSketchEditor } from "./useSketchEditor";

type Editor = ReturnType<typeof useSketchEditor>;

interface FileCurve {
  shape: CurveShape;
  name: string;
  info: string | null;
}

const num = (s: string): number => Number(s.trim().replace(",", "."));

const fieldStyle: CSSProperties = {
  width: "100%",
  height: 26,
  padding: "0 6px",
  borderRadius: "var(--radius-control)",
  border: "1px solid var(--border-strong)",
  background: "var(--surface-1)",
  color: "var(--ink-primary)",
  fontFamily: MONO,
  fontSize: 12,
};

const labelStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 3, fontSize: 11.5, color: "var(--ink-muted)" };

function segStyle(on: boolean): CSSProperties {
  return {
    height: 26,
    padding: "0 10px",
    borderRadius: "var(--radius-control)",
    border: `1px solid ${on ? "var(--electric)" : "var(--border-strong)"}`,
    background: on ? "var(--electric-dim)" : "transparent",
    color: on ? "var(--ink-primary)" : "var(--ink-muted)",
    fontSize: 12,
    fontWeight: on ? 600 : 400,
    cursor: "pointer",
  };
}

/** Miniatura del perfil (polilínea en una caja de 56 × 18). */
function Thumb({ code }: { code: string }) {
  const d = useMemo(() => {
    const s = parseNaca(code);
    if ("error" in s) return "";
    const a = nacaShape(s, 24, false);
    return [...a.upper, ...a.lower.slice(1)].map(([x, y]) => `${(2 + x * 52).toFixed(1)},${(9 - y * 52).toFixed(1)}`).join(" ");
  }, [code]);
  return (
    <svg width={56} height={18} aria-hidden="true">
      <polygon points={d} fill="none" stroke="currentColor" strokeWidth={1.1} />
    </svg>
  );
}

export function SketchCurvesPanel({ ed, toScreen }: { ed: Editor; toScreen: (list: P2[]) => string }) {
  const t = useT();
  const edit = ed.curves?.edit ?? null;
  const meta0 = edit?.meta ?? null;
  const [tab, setTab] = useState<"library" | "file">(meta0?.source === "file" ? "file" : "library");
  const [code, setCode] = useState(meta0?.source === "naca" ? meta0.name : "2412");
  const [te, setTe] = useState<"blunt" | "closed">(meta0?.trailing_edge ?? "blunt");
  const [points, setPoints] = useState<number>(meta0?.points ?? NACA_DEFAULT_POINTS);
  const [file, setFile] = useState<FileCurve | null>(meta0?.source === "file" && edit ? { shape: edit.shape, name: meta0.name, info: null } : null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [chord, setChord] = useState(fmtCurve(meta0?.chord ?? 100));
  const [x, setX] = useState(fmtCurve(meta0?.origin[0] ?? 0));
  const [y, setY] = useState(fmtCurve(meta0?.origin[1] ?? 0));
  const [angle, setAngle] = useState(fmtCurve(meta0?.angle ?? 0));
  const [mirror, setMirror] = useState(meta0?.mirror ?? false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [seenPick, setSeenPick] = useState(ed.picked?.n ?? 0);
  const fileRef = useRef<HTMLInputElement>(null);

  // Punto de inserción elegido en el visor: se recoge una vez por clic (estado derivado en el render).
  if (ed.picked && ed.picked.n !== seenPick) {
    setSeenPick(ed.picked.n);
    setX(fmtCurve(ed.picked.p[0]));
    setY(fmtCurve(ed.picked.p[1]));
  }

  const naca = parseNaca(code);
  const nacaError = "error" in naca ? t(`cad.skCurves.error.naca.${naca.error}`) : null;
  const shape: CurveShape | null = tab === "library" ? ("error" in naca ? null : nacaShape(naca, points, te === "closed")) : (file?.shape ?? null);
  const placement: Placement = { chord: num(chord), origin: [num(x), num(y)], angle: num(angle), mirror };
  const placeError = checkPlacement(placement);
  const meta: Omit<CurveMeta, keyof Placement> | null =
    tab === "library" ? ("error" in naca ? null : { source: "naca", name: naca.code, trailing_edge: te, points }) : file ? { source: "file", name: file.name } : null;
  const preview = shape && !placeError ? curvePreview(shape, placement) : [];
  const isCurve = shape?.kind === "curve";
  const blocking = !shape || !meta ? t("cad.skCurves.error.noSource") : placeError ? t(`cad.skCurves.error.place.${placeError}`) : null;

  const onFile = (f: File | undefined) => {
    setFileError(null);
    if (!f) return;
    // Tope ANTES de leer: un fichero enorme no se carga en memoria.
    if (f.size > MAX_FILE_BYTES) {
      setFileError(t("cad.skCurves.error.file.tamano"));
      return;
    }
    const name = f.name.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, "_").slice(0, 80) || "curve.txt";
    f.text().then(
      (text) => {
        const r = parseCurveFile(text, f.size);
        if (!r.ok) {
          setFile(null);
          setFileError(t(`cad.skCurves.error.file.${r.error}`, { line: r.line ?? 0 }));
          return;
        }
        setFile({ shape: r.shape, name, info: t("cad.skCurves.file.read", { name: r.title ?? name, format: t(`cad.skCurves.file.formats.${r.format}`), kept: r.kept, read: r.read }) });
      },
      () => setFileError(t("cad.skCurves.error.file.leer")),
    );
  };

  const submit = () => {
    if (blocking || !shape || !meta) return;
    setApplyError(ed.applyCurve(shape, placement, meta, edit?.group ?? null));
  };

  return (
    <>
      {/* Vista previa (encima del boceto, sin capturar el ratón). */}
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, overflow: "visible", pointerEvents: "none" }} aria-hidden="true">
        {preview.map((e) => (
          <polyline key={e.id} points={toScreen(entitySamples(e))} fill="none" stroke="var(--electric-bright)" strokeWidth={1.75} strokeDasharray="6 4" />
        ))}
      </svg>
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="sk-curves-title"
        className="pointer-events-auto absolute"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            if (ed.picking) ed.setPicking(false);
            else ed.closeCurves();
          } else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && (e.target as HTMLInputElement).type !== "file") {
            e.preventDefault();
            e.stopPropagation();
            submit();
          }
        }}
        style={{ ...floatBox, left: 12, top: 12, width: 320, maxWidth: "calc(100% - 24px)", maxHeight: "calc(100% - 24px)", overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10, zIndex: 3 }}
      >
        <div className="flex items-center justify-between" style={{ gap: 8 }}>
          <div id="sk-curves-title" style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }}>
            {edit ? t("cad.skCurves.editTitle", { name: curveLabel(edit.meta) }) : t("cad.skCurves.title")}
          </div>
          <button type="button" onClick={ed.closeCurves} className={focusRing} aria-label={t("cad.skCurves.close")} style={{ ...secondaryButton(), height: 24, padding: "0 6px", display: "inline-flex", alignItems: "center" }}>
            <CadIcon name="cancel" size={14} />
          </button>
        </div>

        <div role="radiogroup" aria-label={t("cad.skCurves.tabs.label")} className="flex" style={{ gap: 6 }}>
          {(["library", "file"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={tab === k} onClick={() => setTab(k)} className={focusRing} style={segStyle(tab === k)}>
              {t(`cad.skCurves.tabs.${k}`)}
            </button>
          ))}
        </div>

        {tab === "library" ? (
          <>
            <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>{t("cad.skCurves.library")}</div>
            <div role="radiogroup" aria-label={t("cad.skCurves.library")} style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 4 }}>
              {NACA_LIBRARY.map((c) => {
                const on = !("error" in naca) && naca.code === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setCode(c)}
                    className={`flex items-center ${focusRing}`}
                    style={{ ...segStyle(on), justifyContent: "space-between", gap: 6, padding: "0 6px", fontFamily: MONO }}
                  >
                    <span>{c}</span>
                    <Thumb code={c} />
                  </button>
                );
              })}
            </div>
            <label style={labelStyle}>
              <span>{t("cad.skCurves.other")}</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.slice(0, 16))}
                aria-invalid={nacaError !== null}
                aria-describedby="sk-curves-naca-hint"
                style={{ ...fieldStyle, borderColor: nacaError ? "var(--error)" : "var(--border-strong)" }}
              />
            </label>
            <div id="sk-curves-naca-hint" role={nacaError ? "alert" : undefined} style={{ fontSize: 11, color: nacaError ? "var(--error)" : "var(--ink-dim)" }}>
              {nacaError ?? t("cad.skCurves.otherHint")}
            </div>
            <div role="radiogroup" aria-label={t("cad.skCurves.te.label")} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11.5, color: "var(--ink-muted)", minWidth: 96 }}>{t("cad.skCurves.te.label")}</span>
              {(["blunt", "closed"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={te === k} onClick={() => setTe(k)} className={focusRing} style={segStyle(te === k)}>
                  {t(`cad.skCurves.te.${k}`)}
                </button>
              ))}
            </div>
            <div role="radiogroup" aria-label={t("cad.skCurves.points.label")} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11.5, color: "var(--ink-muted)", minWidth: 96 }}>{t("cad.skCurves.points.label")}</span>
              {NACA_POINT_CHOICES.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={points === n} onClick={() => setPoints(n)} className={focusRing} style={{ ...segStyle(points === n), fontFamily: MONO }}>
                  {n}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 11, color: "var(--ink-dim)" }}>{t("cad.skCurves.points.hint")}</div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 11.5, lineHeight: 1.4, color: "var(--ink-muted)" }}>{t("cad.skCurves.file.accept")}</div>
            <input ref={fileRef} type="file" accept=".dat,.txt,.csv,text/plain,text/csv" onChange={(e) => onFile(e.target.files?.[0])} style={{ display: "none" }} />
            <button type="button" onClick={() => fileRef.current?.click()} className={focusRing} style={{ ...secondaryButton(), alignSelf: "flex-start" }}>
              {t("cad.skCurves.file.choose")}
            </button>
            <div role={fileError ? "alert" : "status"} style={{ fontSize: 11.5, color: fileError ? "var(--error)" : "var(--ink-muted)" }}>
              {fileError ?? (file ? (file.info ?? file.name) : t("cad.skCurves.file.none"))}
            </div>
            <div style={{ fontSize: 11, color: "var(--ink-dim)" }}>{t("cad.skCurves.file.notStored")}</div>
          </>
        )}

        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          <legend style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-primary)", marginBottom: 4 }}>{t("cad.skCurves.place.title")}</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
            <label style={labelStyle}>
              <span>{t(isCurve ? "cad.skCurves.place.size" : "cad.skCurves.place.chord")}</span>
              <input value={chord} inputMode="decimal" onChange={(e) => setChord(e.target.value)} aria-invalid={placeError === "cuerda"} style={fieldStyle} />
            </label>
            <label style={labelStyle}>
              <span>{t("cad.skCurves.place.angle")}</span>
              <input value={angle} inputMode="decimal" onChange={(e) => setAngle(e.target.value)} aria-invalid={placeError === "angulo"} style={fieldStyle} />
            </label>
            <label style={labelStyle}>
              <span>{t("cad.skCurves.place.x")}</span>
              <input value={x} inputMode="decimal" onChange={(e) => setX(e.target.value)} aria-invalid={placeError === "origen"} style={fieldStyle} />
            </label>
            <label style={labelStyle}>
              <span>{t("cad.skCurves.place.y")}</span>
              <input value={y} inputMode="decimal" onChange={(e) => setY(e.target.value)} aria-invalid={placeError === "origen"} style={fieldStyle} />
            </label>
          </div>
          <div style={{ fontSize: 11, color: "var(--ink-dim)" }}>{t("cad.skCurves.place.originHint")}</div>
          <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
            <button type="button" aria-pressed={ed.picking} onClick={() => ed.setPicking(!ed.picking)} className={focusRing} style={segStyle(ed.picking)}>
              {ed.picking ? t("cad.skCurves.place.picking") : t("cad.skCurves.place.pick")}
            </button>
            <label className="flex items-center" style={{ gap: 6, fontSize: 12, color: "var(--ink-primary)" }}>
              <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} className={focusRing} />
              {t("cad.skCurves.place.mirror")}
            </label>
          </div>
        </fieldset>

        <div style={{ fontSize: 11, lineHeight: 1.4, color: "var(--ink-dim)" }}>{t("cad.skCurves.preview")}</div>
        <div style={{ fontSize: 11, lineHeight: 1.4, color: "var(--ink-dim)" }}>{t("cad.skCurves.fixedNote")}</div>
        {blocking || applyError ? (
          <div role="alert" style={{ fontSize: 12, color: applyError ? "var(--error)" : "var(--warning-ink)" }}>
            {applyError ?? blocking}
          </div>
        ) : null}
        <div className="flex justify-end" style={{ gap: 8 }}>
          <button type="button" onClick={ed.closeCurves} className={focusRing} style={secondaryButton()}>
            {t("cad.skCurves.cancel")}
          </button>
          <button type="button" onClick={submit} disabled={blocking !== null} className={focusRing} style={primaryButton(blocking !== null)}>
            {edit ? t("cad.skCurves.apply") : t("cad.skCurves.insert")}
          </button>
        </div>
      </div>
    </>
  );
}
