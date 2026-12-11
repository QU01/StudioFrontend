"use client";

// Pestaña «Análisis» del inspector de resultados: cortes con nombre y líneas de corriente (plan CFD
// nativo, fase 13). El estado lo lleva `useCfdResultsView`; aquí sólo hay controles y estado a la vista:
// - Cortes: lista con nombre, visibilidad y estado (sin calcular, calculando, calculado, pendiente,
//   error); el activo se edita: orientación (eje, normal o tres puntos), posición (fracción, metros o
//   x/L) con entrada exacta además del deslizador, ámbito cuerpo o dominio, muestreo, ecuación del
//   plano, familia de cortes paralelos y barrido.
// - Líneas: semillas (automáticas, segmento o puntos) con previsualización, dirección, límites, paso e
//   integrador; líneas y semillas rechazadas por motivo.
// Lo calculado conserva su procedencia; si los parámetros cambiaron, se rotula «pendiente».

import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { PlaneSpec, SeedingSpec, SliceResult } from "@/lib/cfdNative";
import { MAX_SLICES } from "@/lib/cfdSlices";
import { useT, type Translate } from "@/lib/i18n";
import { Note, Pill, button, fmt, hint, mono, small } from "./cfdUi";
import type { CfdResultsView, SliceState } from "./useCfdResultsView";

/** Campo numérico que acepta lo escrito al salir o con Intro (entrada exacta, sin saltos al teclear). */
function Num({ value, onCommit, label, width = 76, disabled, placeholder, step }: { value: number | null | undefined; onCommit: (v: number | null) => void; label: string; width?: number; disabled?: boolean; placeholder?: string; step?: number }) {
  const shown = value === null || value === undefined ? "" : String(value);
  const [draft, setDraft] = useState<{ base: string; text: string }>({ base: shown, text: shown });
  if (draft.base !== shown) setDraft({ base: shown, text: shown });
  const commit = () => {
    const t = draft.text.trim().replace(",", ".");
    if (t === "") onCommit(null);
    else if (Number.isFinite(Number(t))) onCommit(Number(t));
    else setDraft({ base: shown, text: shown });
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      title={label}
      disabled={disabled}
      placeholder={placeholder}
      value={draft.text}
      data-step={step}
      onChange={(e) => setDraft({ base: shown, text: e.target.value })}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
      style={{ ...small, width }}
    />
  );
}

function Vec({ value, onCommit, label, disabled }: { value: number[]; onCommit: (v: number[]) => void; label: string; disabled?: boolean }) {
  return (
    <span className="flex items-center gap-1" aria-label={label}>
      {[0, 1, 2].map((k) => (
        <Num key={k} width={62} label={`${label} ${"xyz"[k]}`} disabled={disabled} value={value[k] ?? 0} onCommit={(v) => onCommit(value.map((c, j) => (j === k ? v ?? 0 : c)))} />
      ))}
    </span>
  );
}

type Orientation = "axis" | "normal" | "points";
type Placement = "position" | "coordinate" | "x_over_l";
const orientationOf = (p: PlaneSpec): Orientation => (p.points ? "points" : p.normal ? "normal" : "axis");
const placementOf = (p: PlaneSpec): Placement => (p.coordinate !== undefined ? "coordinate" : p.x_over_l !== undefined ? "x_over_l" : "position");

function statusOf(st: SliceState | undefined): "none" | "busy" | "done" | "pending" | "error" {
  if (!st) return "none";
  if (st.busy) return "busy";
  if (st.error && !st.result) return "error";
  if (!st.result) return "none";
  return st.pending ? "pending" : "done";
}
const STATUS_COLOR = { none: "var(--ink-dim)", busy: "var(--electric)", done: "#5CC8E8", pending: "#F59E0B", error: "#EF4444" } as const;
const time = (ms: number | null) => (ms ? new Date(ms).toLocaleTimeString() : "—");

function Provenance({ t, r, st, field }: { t: Translate; r: SliceResult; st: SliceState; field: string }) {
  return (
    <span style={hint} data-testid="cfd-slice-provenance">
      {t("cad.cfd.post.provenance", { time: time(st.at), field, sampling: t(`cad.cfd.post.sampling_${r.sampling?.mode ?? "interpolated"}`), cells: (r.cells_cut ?? 0).toLocaleString(), sha: r.dataset?.solution_sha256.slice(0, 8) ?? "—" })}
      {r.plane?.equation ? <><br />{t("cad.cfd.post.provenancePlane", { equation: r.plane.equation })}</> : null}
    </span>
  );
}

export function CfdVolumeAnalysis({ view, fieldName, refLength }: { view: CfdResultsView; fieldName: string; refLength: number | null }) {
  const t = useT();
  const [family, setFamily] = useState({ count: 3, spacing: 0.1, failed: false });
  const [sweepSteps, setSweepSteps] = useState(10);
  const ready = view.volumeReady;
  const def = view.slices.find((s) => s.id === view.activeSlice) ?? view.slices[0];
  const st = def ? view.sliceStates[def.id] : undefined;
  const plane = def?.plane ?? {};
  const orient = orientationOf(plane);
  const place = placementOf(plane);
  const info = st?.plane ?? null;
  const setPlane = (p: PlaneSpec) => def && view.updateSlice(def.id, { plane: p });
  const keepScope = { scope: plane.scope ?? "domain" } as const;
  const placementPart = (): PlaneSpec =>
    place === "coordinate" ? { coordinate: plane.coordinate ?? info?.d ?? 0 } : place === "x_over_l" ? { x_over_l: plane.x_over_l ?? 0.5 } : { position: plane.position ?? 0.5 };
  const setOrientation = (o: Orientation) => {
    if (o === "points") {
      const n = info?.normal ?? [0, 0, 1];
      const o0 = info?.origin ?? [0, 0, 0];
      const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      const e1 = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
      const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
      setPlane({ points: [o0, o0.map((c, k) => c + e1[k]), o0.map((c, k) => c + e2[k])], ...keepScope });
    } else if (o === "normal") setPlane({ normal: info?.normal ?? [0, 0, 1], ...placementPart(), ...keepScope });
    else setPlane({ axis: "z", ...placementPart(), ...keepScope });
  };
  const orientPart = (): PlaneSpec => (plane.normal ? { normal: plane.normal } : { axis: plane.axis ?? "z" });
  const setPlacement = (p: Placement) => {
    if (p === "coordinate") setPlane({ ...orientPart(), coordinate: info?.d ?? 0, ...keepScope });
    else if (p === "x_over_l") setPlane({ ...orientPart(), x_over_l: 0.5, ...keepScope });
    else setPlane({ ...orientPart(), position: 0.5, ...keepScope });
  };
  const r = st?.result ?? null;
  const lines = view.lines;
  const ls = view.lineSettings;
  const setSeeding = (s: SeedingSpec) => view.setLineSettings({ seeding: s });
  const preview = view.seedPreview;
  const busyAny = view.busy !== null || !!view.sweep;

  return (
    <div className="flex flex-col gap-3" style={{ opacity: ready ? 1 : 0.55 }} data-testid="cfd-volume-analysis">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")} title={t("cad.cfd.post.autoApplyHint")}>
          <input type="checkbox" checked={view.autoApply} disabled={!ready} onChange={(e) => view.setAutoApply(e.target.checked)} />
          {t("cad.cfd.post.autoApply")}
        </label>
        {busyAny ? (
          <button type="button" onClick={view.cancelAll} style={{ ...button(false), padding: "4px 10px" }}>
            {t("cad.cfd.post.cancel")}
          </button>
        ) : null}
      </div>

      {/* ── cortes ── */}
      <span style={mono(12)}>{t("cad.cfd.post.slices")}</span>
      <div className="flex flex-col gap-1 pl-2" role="list">
        {view.slices.map((s, i) => {
          const sst = view.sliceStates[s.id];
          const k = statusOf(sst);
          return (
            <div key={s.id} role="listitem" className="flex flex-wrap items-center gap-2" data-testid={`cfd-slice-${s.id}`} data-status={k}>
              <input type="radio" name="cfd-active-slice" aria-label={t("cad.cfd.post.active")} checked={s.id === def?.id} onChange={() => view.setActiveSlice(s.id)} />
              <input value={s.name} placeholder={t("cad.cfd.post.sliceName", { n: i + 1 })} aria-label={t("cad.cfd.post.sliceName", { n: i + 1 })} maxLength={60} onChange={(e) => view.updateSlice(s.id, { name: e.target.value })} style={{ ...small, width: 110 }} />
              <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
                <input type="checkbox" checked={s.visible} onChange={(e) => view.updateSlice(s.id, { visible: e.target.checked })} />
                {t("cad.cfd.post.show")}
              </label>
              <span style={mono(10.5, STATUS_COLOR[k])}>
                {k === "busy" ? <Loader2 size={11} className="mr-1 inline animate-spin" aria-hidden="true" /> : null}
                {t(`cad.cfd.post.status_${k}`)}
              </span>
              <button type="button" onClick={() => view.duplicateSlice(s.id)} disabled={view.slices.length >= MAX_SLICES} style={mono(11, "var(--electric)")}>
                {t("cad.cfd.post.duplicate")}
              </button>
              <button type="button" onClick={() => view.removeSlice(s.id)} style={mono(11, "var(--ink-muted)")}>
                {t("cad.cfd.post.remove")}
              </button>
            </div>
          );
        })}
        <button type="button" onClick={view.addSlice} disabled={view.slices.length >= MAX_SLICES} className="self-start" style={mono(11.5, "var(--electric)")}>
          {t("cad.cfd.post.addSlice")}
        </button>
      </div>

      {def ? (
        <div className="flex flex-col gap-2 pl-2" style={{ borderLeft: "2px solid rgba(58,160,255,0.35)", paddingLeft: 10 }} data-testid="cfd-slice-editor">
          <div className="flex flex-wrap items-center gap-2">
            <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.orientation")}</span>
            {(["axis", "normal", "points"] as const).map((o) => (
              <Pill key={o} on={orient === o} disabled={!ready} onClick={() => setOrientation(o)}>{t(`cad.cfd.post.orient_${o}`)}</Pill>
            ))}
          </div>
          {orient === "axis" ? (
            <div className="flex flex-wrap items-center gap-2 pl-3">
              {(["x", "y", "z"] as const).map((a) => (
                <Pill key={a} on={(plane.axis ?? "z") === a} disabled={!ready} onClick={() => setPlane({ ...plane, axis: a })}>
                  {t("cad.cfd.results.normal", { axis: a })}
                </Pill>
              ))}
            </div>
          ) : orient === "normal" ? (
            <div className="flex flex-wrap items-center gap-2 pl-3">
              <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.normalLabel")}</span>
              <Vec label={t("cad.cfd.post.normalLabel")} disabled={!ready} value={plane.normal ?? [0, 0, 1]} onCommit={(v) => setPlane({ ...plane, normal: v })} />
            </div>
          ) : (
            <div className="flex flex-col gap-1 pl-3">
              {(plane.points ?? []).map((p, k) => (
                <div key={k} className="flex flex-wrap items-center gap-2">
                  <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.pointLabel", { n: k + 1 })}</span>
                  <Vec label={t("cad.cfd.post.pointLabel", { n: k + 1 })} disabled={!ready} value={p} onCommit={(v) => setPlane({ ...plane, points: (plane.points ?? []).map((q, j) => (j === k ? v : q)) })} />
                </div>
              ))}
            </div>
          )}
          {orient !== "points" ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.placement")}</span>
                {(["position", "coordinate", "x_over_l"] as const).map((p) => (
                  <Pill key={p} on={place === p} disabled={!ready || (p === "x_over_l" && !refLength)} title={p === "x_over_l" && !refLength ? t("cad.cfd.post.xOverLNoRef") : undefined} onClick={() => setPlacement(p)}>
                    {t(`cad.cfd.post.place_${p}`)}
                  </Pill>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-3">
                {place === "position" ? (
                  <>
                    <input type="range" min={0} max={1} step={0.001} value={plane.position ?? 0.5} disabled={!ready} aria-label={t("cad.cfd.results.position")} onChange={(e) => setPlane({ ...plane, position: Number(e.target.value) })} style={{ accentColor: "var(--electric)", flex: 1, minWidth: 100 }} />
                    <Num label={t("cad.cfd.results.position")} disabled={!ready} value={plane.position ?? 0.5} onCommit={(v) => setPlane({ ...plane, position: Math.min(1, Math.max(0, v ?? 0.5)) })} />
                  </>
                ) : place === "coordinate" ? (
                  <>
                    {info?.scope_range ? (
                      <input type="range" min={info.scope_range[0]} max={info.scope_range[1]} step={(info.scope_range[1] - info.scope_range[0]) / 1000 || 1e-3} value={plane.coordinate ?? info.d} disabled={!ready} aria-label={t("cad.cfd.post.place_coordinate")} onChange={(e) => setPlane({ ...plane, coordinate: Number(e.target.value) })} style={{ accentColor: "var(--electric)", flex: 1, minWidth: 100 }} />
                    ) : null}
                    <Num label={t("cad.cfd.post.place_coordinate")} disabled={!ready} value={plane.coordinate ?? 0} onCommit={(v) => setPlane({ ...plane, coordinate: v ?? 0 })} width={96} />
                    <span style={mono(11, "var(--ink-muted)")}>m</span>
                  </>
                ) : (
                  <>
                    <Num label={t("cad.cfd.post.place_x_over_l")} disabled={!ready || !refLength} value={plane.x_over_l ?? 0.5} onCommit={(v) => setPlane({ ...plane, x_over_l: v ?? 0 })} />
                    <span style={hint}>L = {fmt(refLength)} m</span>
                  </>
                )}
                <select aria-label={t("cad.cfd.post.scope")} title={t("cad.cfd.post.scopeHint")} value={plane.scope ?? "domain"} disabled={!ready} onChange={(e) => setPlane({ ...plane, scope: e.target.value as "body" | "domain" })} style={{ ...small, width: 110 }}>
                  <option value="body">{t("cad.cfd.post.scope_body")}</option>
                  <option value="domain">{t("cad.cfd.post.scope_domain")}</option>
                </select>
              </div>
            </>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.sampling")}</span>
            {(["cell", "interpolated"] as const).map((m) => (
              <Pill key={m} on={def.sampling === m} disabled={!ready} onClick={() => view.updateSlice(def.id, { sampling: m })}>{t(`cad.cfd.post.sampling_${m}`)}</Pill>
            ))}
          </div>
          <span style={hint}>{t(`cad.cfd.post.samplingHint_${def.sampling}`)}</span>
          <span style={mono(11.5)} data-testid="cfd-plane-equation">
            {t("cad.cfd.post.equation")}: {info?.equation ?? "—"}
          </span>
          {info?.scope_range ? <span style={hint}>{t("cad.cfd.post.scopeUsed", { scope: t(`cad.cfd.post.scope_${info.scope ?? "domain"}`), min: fmt(info.scope_range[0]), max: fmt(info.scope_range[1]) })}</span> : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!ready || !!view.sweep} onClick={() => void view.computeSlice()} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(true), padding: "4px 10px" }}>
              {st?.busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
              {t("cad.cfd.post.apply")}
            </button>
            {view.slices.length > 1 ? (
              <button type="button" disabled={!ready || !!view.sweep} onClick={() => void view.computeAllSlices()} className="disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }}>
                {t("cad.cfd.post.applyAll")}
              </button>
            ) : null}
          </div>
          {r && st ? <Provenance t={t} r={r} st={st} field={fieldName} /> : null}
          {st?.pending ? <Note tone="warn" testId="cfd-slice-pending">{t("cad.cfd.post.pending")}{st.fieldMatches ? "" : ` ${t("cad.cfd.post.pendingField")}`}</Note> : null}
          {r?.sampling?.beyond_cell_range ? <Note tone="info">{t("cad.cfd.post.beyond", { n: r.sampling.beyond_cell_range, max: fmt(r.sampling.beyond_cell_range_max ?? null) })}</Note> : null}
          {r?.nonfinite ? <span style={hint}>{t("cad.cfd.view.undefinedCount", { n: r.nonfinite })}</span> : null}
          {st?.error ? <Note tone="error">{st.error}</Note> : null}
          <span style={hint}>{t("cad.cfd.post.dragHint")}</span>

          <div className="flex flex-wrap items-center gap-2">
            <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.family")}</span>
            <Num label={t("cad.cfd.post.familyCount")} value={family.count} width={48} onCommit={(v) => setFamily((f) => ({ ...f, count: Math.max(1, Math.round(v ?? 1)) }))} />
            <span style={hint}>×</span>
            <Num label={t("cad.cfd.post.familySpacing")} value={family.spacing} width={72} onCommit={(v) => setFamily((f) => ({ ...f, spacing: v ?? f.spacing }))} />
            <span style={hint}>m</span>
            <button type="button" disabled={!ready} onClick={() => setFamily((f) => ({ ...f, failed: !view.addFamily(def.id, f.count, f.spacing) }))} style={mono(11, "var(--electric)")}>
              {t("cad.cfd.post.familyAdd")}
            </button>
          </div>
          {family.failed ? <Note tone="warn">{t("cad.cfd.post.familyFailed")}</Note> : null}
          <div className="flex flex-wrap items-center gap-2">
            <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.sweep")}</span>
            <Num label={t("cad.cfd.post.sweepSteps")} value={sweepSteps} width={48} onCommit={(v) => setSweepSteps(Math.max(2, Math.min(100, Math.round(v ?? 10))))} />
            {view.sweep ? (
              <>
                <span style={mono(11, "var(--electric)")}>{t("cad.cfd.post.sweepProgress", view.sweep)}</span>
                <button type="button" onClick={view.stopSweep} style={mono(11, "#F59E0B")}>{t("cad.cfd.post.sweepStop")}</button>
              </>
            ) : (
              <button type="button" disabled={!ready || orient === "points"} onClick={() => void view.startSweep(sweepSteps)} style={mono(11, "var(--electric)")}>
                {t("cad.cfd.post.sweepStart")}
              </button>
            )}
          </div>
        </div>
      ) : null}

      {/* ── líneas de corriente ── */}
      <span style={mono(12)}>{t("cad.cfd.post.lines")}</span>
      <div className="flex flex-col gap-2 pl-2" data-testid="cfd-lines-editor">
        <div className="flex flex-wrap items-center gap-2">
          <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.seeding")}</span>
          {(["auto", "line", "points"] as const).map((k) => (
            <Pill
              key={k}
              on={ls.seeding.kind === k}
              disabled={!ready}
              onClick={() =>
                setSeeding(
                  k === "auto" ? { kind: "auto", count: 25 } : k === "line" ? { kind: "line", start: info?.origin ?? [0, 0, 0], end: (info?.origin ?? [0, 0, 0]).map((c, j) => c + (j === 2 ? 1 : 0)), count: 10 } : { kind: "points", points: [info?.origin ?? [0, 0, 0]] },
                )
              }
            >
              {t(`cad.cfd.post.seed_${k}`)}
            </Pill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 pl-3">
          {ls.seeding.kind === "auto" ? (
            <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
              {t("cad.cfd.post.seedCount")}
              <Num label={t("cad.cfd.post.seedCount")} disabled={!ready} value={ls.seeding.count} width={60} onCommit={(v) => setSeeding({ kind: "auto", count: Math.max(1, Math.min(400, Math.round(v ?? 25))) })} />
            </label>
          ) : ls.seeding.kind === "line" ? (
            <div className="flex flex-col gap-1">
              {(["start", "end"] as const).map((k) => (
                <div key={k} className="flex flex-wrap items-center gap-2">
                  <span style={mono(11, "var(--ink-muted)")}>{t(k === "start" ? "cad.cfd.post.seedStart" : "cad.cfd.post.seedEnd")}</span>
                  <Vec label={t(k === "start" ? "cad.cfd.post.seedStart" : "cad.cfd.post.seedEnd")} disabled={!ready} value={ls.seeding.kind === "line" ? ls.seeding[k] : [0, 0, 0]} onCommit={(v) => ls.seeding.kind === "line" && setSeeding({ ...ls.seeding, [k]: v })} />
                </div>
              ))}
              <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
                {t("cad.cfd.post.seedCount")}
                <Num label={t("cad.cfd.post.seedCount")} disabled={!ready} value={ls.seeding.count} width={60} onCommit={(v) => ls.seeding.kind === "line" && setSeeding({ ...ls.seeding, count: Math.max(1, Math.min(400, Math.round(v ?? 10))) })} />
              </label>
            </div>
          ) : (
            <label className="flex w-full flex-col gap-1" style={mono(11, "var(--ink-muted)")}>
              {t("cad.cfd.post.seedPointsHint")}
              <textarea
                rows={3}
                disabled={!ready}
                defaultValue={ls.seeding.points.map((p) => p.join(" ")).join("\n")}
                onBlur={(e) => {
                  const pts = e.target.value.split("\n").map((l) => l.trim().split(/[\s,;]+/).map(Number)).filter((p) => p.length === 3 && p.every(Number.isFinite)).slice(0, 400);
                  if (pts.length) setSeeding({ kind: "points", points: pts });
                }}
                style={{ ...small, width: "100%", fontFamily: "var(--quasar-font-mono)" }}
              />
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.direction")}</span>
          {(["forward", "backward", "both"] as const).map((d) => (
            <Pill key={d} on={ls.direction === d} disabled={!ready} onClick={() => view.setLineSettings({ direction: d })}>{t(`cad.cfd.post.dir_${d}`)}</Pill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
            {t("cad.cfd.post.maxSteps")}
            <Num label={t("cad.cfd.post.maxSteps")} disabled={!ready} value={ls.max_steps} width={64} onCommit={(v) => view.setLineSettings({ max_steps: Math.max(1, Math.min(5000, Math.round(v ?? 2000))) })} />
          </label>
          <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
            {t("cad.cfd.post.maxLength")}
            <Num label={t("cad.cfd.post.maxLength")} disabled={!ready} value={ls.max_length} placeholder={t("cad.cfd.post.noLimit")} width={72} onCommit={(v) => view.setLineSettings({ max_length: v && v > 0 ? v : null })} />
          </label>
          <label className="flex items-center gap-1" style={mono(11, "var(--ink-muted)")}>
            {t("cad.cfd.post.stepFraction")}
            <Num label={t("cad.cfd.post.stepFraction")} disabled={!ready} value={ls.step_fraction} width={56} onCommit={(v) => view.setLineSettings({ step_fraction: Math.max(0.02, Math.min(1, v ?? 0.3)) })} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span style={mono(11, "var(--ink-muted)")}>{t("cad.cfd.post.integrator")}</span>
          {(["rk2", "rk4"] as const).map((k) => (
            <Pill key={k} on={ls.integrator === k} disabled={!ready} onClick={() => view.setLineSettings({ integrator: k })}>{k.toUpperCase()}</Pill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!ready} onClick={() => void view.previewSeeds()} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(false), padding: "4px 10px" }}>
            {view.busy === "seeds" ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
            {t("cad.cfd.post.previewSeeds")}
          </button>
          <button type="button" disabled={!ready} onClick={() => void view.computeLines()} className="flex items-center gap-1 disabled:opacity-50" style={{ ...button(true), padding: "4px 10px" }}>
            {view.busy === "streamlines" ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
            {t("cad.cfd.post.apply")}
          </button>
        </div>
        {preview?.seed_status ? (
          <span style={hint}>{t("cad.cfd.post.previewInfo", { inside: preview.seed_status.filter((s) => s.status !== "rejected").length, total: preview.seed_status.length })}</span>
        ) : null}
        {lines ? (
          <div className="flex flex-col gap-1" data-testid="cfd-lines-status">
            <span style={hint}>
              {t("cad.cfd.post.linesInfo", { lines: lines.lines.length, seeds: lines.seeds })}
              {" · "}
              {t("cad.cfd.post.linesProvenance", { time: time(view.linesAt), field: fieldName, integrator: (lines.params?.integrator ?? "rk2").toUpperCase(), sha: lines.dataset?.solution_sha256.slice(0, 8) ?? "—" })}
            </span>
            {lines.rejected && Object.keys(lines.rejected).length ? (
              <span style={mono(11, "#F59E0B")}>
                {t("cad.cfd.post.rejected")}: {Object.entries(lines.rejected).map(([k, n]) => `${t(`cad.cfd.post.reason_${k}`)} ×${n}`).join(" · ")}
              </span>
            ) : null}
            <span style={hint}>
              {t("cad.cfd.post.ends")}: {endsSummary(t, lines.lines)}
            </span>
            {view.linesPending ? <Note tone="warn">{t("cad.cfd.post.pending")}</Note> : null}
          </div>
        ) : null}
      </div>
      {!ready ? <span style={hint}>{t("cad.cfd.view.noVolumeOps")}</span> : null}
    </div>
  );
}

function endsSummary(t: Translate, lines: { end: string; end_forward?: string | null; end_backward?: string | null }[]): string {
  const count: Record<string, number> = {};
  for (const l of lines) for (const e of [l.end_forward ?? (l.end_backward ? null : l.end), l.end_backward]) if (e) count[e] = (count[e] ?? 0) + 1;
  return Object.entries(count).map(([k, n]) => `${t(`cad.cfd.post.end_${k}`)} ×${n}`).join(" · ") || "—";
}

