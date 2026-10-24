"use client";

// Pestaña "Globe" del explorador de World4: el globo 3D con la capa elegida, los flujos y los agentes, una
// línea de tiempo con reproducción, y a la derecha el pulso del mundo o la ficha del país-agente elegido.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Pause, Play, X } from "lucide-react";

import { useT } from "@/lib/i18n";
import {
  centralValue,
  isFrequency,
  type CountrySeries,
  type GeoFeature,
  type QuantileSeries,
  type World4RunData,
} from "@/lib/world4";
import { Badge, labelStyle, monoStyle, Notice } from "@/components/phy/ui";

import { BandSparkline, DecisionColumns } from "./charts";
import { Globe3D, type GlobeAgent, type GlobeArc } from "./Globe3D";
import {
  CHANNEL_COLORS,
  DIVERGING_LAYERS,
  FLOW_COLORS,
  LOG_LAYERS,
  fmt,
  growthGrid,
  legendStops,
  makeScale,
  pct,
} from "./scales";

/** "+1,2 pp hacia X" / "−1,2 pp desde X": el sentido del cambio de reparto del agente. */
function shiftText(t: ReturnType<typeof useT>, mv: { ch: string; d: number }): string {
  return t(mv.d > 0 ? "world4.pulse.shiftIn" : "world4.pulse.shiftOut", {
    pp: fmt(Math.abs(mv.d) * 100, 2), channel: t(`world4.channels.${mv.ch}`),
  });
}

export interface AskTarget {
  target: "quo" | "pr";
  iso3?: string;
  name?: string;
}

type FlowMode = "trade" | "drain" | "none";

const L1_LAYER_ORDER = [
  "gdp_pc", "growth", "population", "coreness", "asabiya", "debt_gdp", "democracy", "conflict_hazard", "conflict",
  "crisis", "coup", "drain", "net_rents", "resource_rents", "co2", "primary_energy", "food_supply",
];
const L0_LAYERS = ["gdp_pc", "population", "debt_gdp", "cereal_pc", "nonfossil_share"] as const;
const EVENT_THRESHOLDS = { conflict: 0.5, crisis: 0.25, coup: 0.1 } as const;
const MOVE_MIN = 0.002; // 0,2 puntos de la renta: por debajo no se cuenta como decisión

const selectStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)",
  background: "rgba(10,14,20,0.82)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: "6px", padding: "4px 8px",
};
const chipStyle = (on: boolean): React.CSSProperties => ({
  fontFamily: "var(--quasar-font-mono)", fontSize: "11px", padding: "3px 9px", borderRadius: "999px", cursor: "pointer",
  color: on ? "var(--ink-primary)" : "var(--ink-dim)", background: on ? "rgba(58,160,255,0.18)" : "rgba(10,14,20,0.7)",
  border: `1px solid ${on ? "rgba(58,160,255,0.55)" : "rgba(255,255,255,0.12)"}`,
});

export function GlobeView({ data, onAsk }: { data: World4RunData; onAsk: (t: AskTarget) => void }) {
  const t = useT();
  const { world, geo } = data;
  const l1 = world.l1;
  const features: GeoFeature[] = geo.features;
  const years = l1 ? l1.years : world.l0.years;

  const [layer, setLayer] = useState<string>("gdp_pc");
  const [yearIdx, setYearIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [flowMode, setFlowMode] = useState<FlowMode>(l1 ? "drain" : "none");
  const [flowTop, setFlowTop] = useState(80);
  const [showAgents, setShowAgents] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<{ f: number | null; x: number; y: number }>({ f: null, x: 0, y: 0 });
  const [glError, setGlError] = useState<string | null>(null);

  // reproducción
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setYearIdx((k) => {
        if (k + 1 >= years.length) {
          setPlaying(false);
          return k;
        }
        return k + 1;
      });
    }, l1 ? 900 : 140);
    return () => window.clearInterval(id);
  }, [playing, years.length, l1]);

  // país del L1 (o región del L0) de cada feature, por isonum
  const featureCountry = useMemo(() => {
    const idx = new Map<number, number>();
    (l1?.countries ?? []).forEach((c, i) => idx.set(c.isonum, i));
    return features.map((f) => (idx.has(f.id) ? (idx.get(f.id) as number) : null));
  }, [features, l1]);
  const featureRegion = useMemo(() => {
    const reg = new Map<number, string>();
    for (const c of world.l0.countries ?? []) if (c.region) reg.set(c.isonum, c.region);
    return features.map((f) => reg.get(f.id) ?? null);
  }, [features, world.l0.countries]);
  const nameOf = useCallback(
    (iso3: string) => {
      const c = l1?.countries.find((x) => x.iso3 === iso3) ?? world.l0.countries?.find((x) => x.iso3 === iso3);
      const f = c ? features.find((g) => g.id === c.isonum) : undefined;
      return f?.properties.name ?? iso3;
    },
    [features, l1, world.l0.countries],
  );

  const growth = useMemo(() => (l1 ? growthGrid(l1) : []), [l1]);

  // capas disponibles
  const layers = useMemo(() => {
    if (l1) return L1_LAYER_ORDER.filter((k) => k === "growth" || l1.series[k]);
    return [...L0_LAYERS];
  }, [l1]);
  const activeLayer = layers.includes(layer) ? layer : layers[0];
  const layerName = (k: string) => t(l1 ? `world4.layers.${k}` : `world4.layers.l0_${k}`);
  const layerUnit = (k: string): string => {
    if (!l1) return (world.l0.regions[Object.keys(world.l0.regions)[0]]?.[k as (typeof L0_LAYERS)[number]]?.unit) ?? "";
    if (k === "growth") return t("world4.globe.growthUnit");
    return l1.series[k]?.unit ?? "";
  };

  // valor por país (índice L1) o región, año k
  const valueAt = useCallback(
    (f: number, k: number): number | null => {
      if (l1) {
        const i = featureCountry[f];
        if (i === null) return null;
        if (activeLayer === "growth") return growth[i]?.[k] ?? null;
        const s = l1.series[activeLayer];
        return s ? centralValue(s, i, k) : null;
      }
      const r = featureRegion[f];
      const band = r ? world.l0.regions[r]?.[activeLayer as (typeof L0_LAYERS)[number]] : null;
      const v = band?.p50?.[k];
      return typeof v === "number" ? v : null;
    },
    [l1, featureCountry, featureRegion, activeLayer, growth, world.l0.regions],
  );

  const scale = useMemo(() => {
    const vals: number[] = [];
    for (let f = 0; f < features.length; f++)
      for (let k = 0; k < years.length; k++) {
        const v = valueAt(f, k);
        if (v !== null) vals.push(v);
      }
    return makeScale(vals, { log: LOG_LAYERS.has(activeLayer), diverging: DIVERGING_LAYERS.has(activeLayer) });
  }, [features.length, years.length, valueAt, activeLayer]);

  const fills = useMemo(() => features.map((_, f) => scale.color(valueAt(f, yearIdx))), [features, scale, valueAt, yearIdx]);

  // agentes
  const channelNames = useMemo(() => l1?.channels.names ?? [], [l1]);
  const moveOf = useCallback(
    (i: number, k: number): { ch: string; d: number } | null => {
      if (!l1 || k === 0) return null;
      const now = l1.channels.share[i]?.[k];
      const before = l1.channels.share[i]?.[k - 1];
      if (!now || !before) return null;
      let best: { ch: string; d: number } | null = null;
      channelNames.forEach((c, j) => {
        const a = before[j], b = now[j];
        if (typeof a !== "number" || typeof b !== "number") return;
        const d = b - a;
        if (Math.abs(d) >= MOVE_MIN && (!best || Math.abs(d) > Math.abs(best.d))) best = { ch: c, d };
      });
      return best;
    },
    [l1, channelNames],
  );
  const eventsOf = useCallback(
    (i: number, k: number) => {
      if (!l1) return [] as { kind: keyof typeof EVENT_THRESHOLDS; p: number }[];
      const out: { kind: keyof typeof EVENT_THRESHOLDS; p: number }[] = [];
      for (const kind of Object.keys(EVENT_THRESHOLDS) as (keyof typeof EVENT_THRESHOLDS)[]) {
        const s = l1.series[kind];
        const v = s ? centralValue(s, i, k) : null;
        if (v !== null && v >= EVENT_THRESHOLDS[kind]) out.push({ kind, p: v });
      }
      return out;
    },
    [l1],
  );

  const agents = useMemo<GlobeAgent[]>(() => {
    if (!l1 || !showAgents) return [];
    const gdp = l1.countries.map((_, i) => {
      const y = centralValue(l1.series.gdp_pc, i, yearIdx);
      const p = centralValue(l1.series.population, i, yearIdx);
      return y && p ? y * p : 0;
    });
    const top = Math.max(...gdp, 1);
    const out: GlobeAgent[] = [];
    features.forEach((f, fi) => {
      const i = featureCountry[fi];
      if (i === null) return;
      const mv = moveOf(i, yearIdx);
      const ev = eventsOf(i, yearIdx);
      out.push({
        lon: f.properties.centroid[0], lat: f.properties.centroid[1], size: gdp[i] / top,
        color: mv ? CHANNEL_COLORS[mv.ch] ?? "#94a3b8" : "#94a3b8", pulse: ev.length ? 1 + fi * 0.01 : 0, feature: fi,
      });
    });
    return out;
  }, [l1, showAgents, features, featureCountry, yearIdx, moveOf, eventsOf]);

  // flujos
  const centroidOfCountry = useMemo(() => {
    const m = new Map<number, [number, number]>();
    features.forEach((f, fi) => {
      const i = featureCountry[fi];
      if (i !== null) m.set(i, f.properties.centroid);
    });
    return m;
  }, [features, featureCountry]);
  const arcs = useMemo<GlobeArc[]>(() => {
    if (!l1 || flowMode === "none") return [];
    const rows = (l1.flows[flowMode]?.[yearIdx] ?? []).slice(0, flowTop);
    const top = Math.max(...rows.map((r) => r[2]), 1e-9);
    const out: GlobeArc[] = [];
    for (const [a, b, v] of rows) {
      const ca = centroidOfCountry.get(a), cb = centroidOfCountry.get(b);
      if (!ca || !cb) continue;
      out.push({ a: ca, b: cb, w: Math.sqrt(v / top), color: FLOW_COLORS[flowMode] });
    }
    return out;
  }, [l1, flowMode, flowTop, yearIdx, centroidOfCountry]);

  const onPick = useCallback((f: number | null) => {
    setSelected(f);
    if (f !== null) setAutoRotate(false);
  }, []);
  const onHover = useCallback((f: number | null, x: number, y: number) => setHover({ f, x, y }), []);
  const onGlError = useCallback((m: string) => setGlError(m), []);

  const year = years[yearIdx];
  const hoverName = hover.f !== null ? features[hover.f]?.properties.name : null;
  const hoverVal = hover.f !== null ? valueAt(hover.f, yearIdx) : null;
  const selCountry = selected !== null ? featureCountry[selected] : null;

  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: "minmax(0,1fr) 340px" }}>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="relative overflow-hidden rounded-lg" style={{ background: "radial-gradient(ellipse at center, #0f1d2e 0%, #070b11 72%)", border: "1px solid rgba(255,255,255,0.06)" }}>
          {glError ? (
            <div className="p-6"><Notice tone="warn">{t("world4.globe.webglMissing")}</Notice></div>
          ) : (
            <Globe3D features={features} fills={fills} selected={selected} arcs={arcs} agents={agents}
              autoRotate={autoRotate} onPick={onPick} onHover={onHover} onError={onGlError} />
          )}
          {/* controles superpuestos */}
          <div className="absolute left-3 top-3 flex flex-col gap-2" style={{ maxWidth: 300 }}>
            <label className="flex items-center gap-2">
              <span style={{ ...labelStyle, fontSize: "10px" }}>{t("world4.globe.layer")}</span>
              <select value={activeLayer} onChange={(e) => setLayer(e.target.value)} style={selectStyle} aria-label={t("world4.globe.layer")}>
                {layers.map((k) => <option key={k} value={k}>{layerName(k)}</option>)}
              </select>
            </label>
            {l1 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span style={{ ...labelStyle, fontSize: "10px" }}>{t("world4.globe.flows")}</span>
                {(["drain", "trade", "none"] as FlowMode[]).map((m) => (
                  <button key={m} type="button" style={chipStyle(flowMode === m)} onClick={() => setFlowMode(m)}
                    aria-pressed={flowMode === m}>
                    {m === "trade" ? t("world4.globe.flowsTrade") : m === "drain" ? t("world4.globe.flowsDrain") : t("world4.globe.flowsNone")}
                  </button>
                ))}
                {flowMode !== "none" ? (
                  <select value={flowTop} onChange={(e) => setFlowTop(Number(e.target.value))} style={{ ...selectStyle, padding: "2px 6px" }} aria-label="top">
                    {[40, 80, 160].map((n) => <option key={n} value={n}>top {n}</option>)}
                  </select>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {l1 ? <button type="button" style={chipStyle(showAgents)} onClick={() => setShowAgents((v) => !v)} aria-pressed={showAgents}>{t("world4.globe.agents")}</button> : null}
              <button type="button" style={chipStyle(autoRotate)} onClick={() => setAutoRotate((v) => !v)} aria-pressed={autoRotate}>{t("world4.globe.rotate")}</button>
            </div>
          </div>
          {/* leyenda */}
          <div className="absolute bottom-3 left-3 flex flex-col gap-1 rounded-md px-3 py-2" style={{ background: "rgba(10,14,20,0.78)", maxWidth: 320 }}>
            <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-primary)" }}>{layerName(activeLayer)}</span>
            <div className="flex h-2 overflow-hidden rounded-sm">
              {legendStops(scale.diverging).map((c) => <span key={c} style={{ flex: 1, background: c }} />)}
            </div>
            <span style={{ ...monoStyle, fontSize: "10px" }}>{t("world4.globe.legendRange", { lo: fmt(scale.lo), hi: fmt(scale.hi), unit: layerUnit(activeLayer) })}</span>
            <span style={{ ...monoStyle, fontSize: "10px", color: "var(--ink-dim)" }}>{l1 ? t("world4.globe.legendNote") : t("world4.globe.regionNote")}</span>
          </div>
          {/* tooltip */}
          {hover.f !== null && hoverName ? (
            <div className="pointer-events-none absolute rounded-md px-2.5 py-1.5" style={{ left: hover.x + 14, top: hover.y + 10, background: "rgba(10,14,20,0.92)", border: "1px solid rgba(255,255,255,0.12)" }}>
              <div style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>{hoverName}</div>
              <div style={{ ...monoStyle, fontSize: "11px" }}>{hoverVal === null ? t("world4.globe.hoverNoData") : `${fmt(hoverVal)} · ${year}`}</div>
            </div>
          ) : null}
        </div>
        {/* línea de tiempo */}
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => { if (yearIdx >= years.length - 1) setYearIdx(0); setPlaying((p) => !p); }}
            aria-label={playing ? t("world4.globe.pause") : t("world4.globe.play")}
            className="flex h-8 w-8 items-center justify-center rounded-full" style={{ background: "var(--electric)", color: "#0A0E14" }}>
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <input type="range" min={0} max={years.length - 1} value={yearIdx} onChange={(e) => { setPlaying(false); setYearIdx(Number(e.target.value)); }}
            aria-label={t("world4.globe.year")} style={{ flex: 1, accentColor: "var(--electric)" }} />
          <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "22px", color: "var(--ink-primary)", minWidth: 56, textAlign: "right" }}>{year}</span>
        </div>
        {l1 ? (
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
            {flowMode !== "none" ? t("world4.globe.flowsNote", { n: Math.min(flowTop, (l1.flows[flowMode]?.[yearIdx] ?? []).length), kind: (flowMode === "trade" ? t("world4.globe.flowsTrade") : t("world4.globe.flowsDrain")).toLowerCase() }) + " " : ""}
            {showAgents ? t("world4.globe.agentsNote") : ""}
          </span>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        {selected !== null ? (
          selCountry !== null && l1 ? (
            <AgentCard data={data} country={selCountry} name={features[selected].properties.name} yearIdx={yearIdx}
              layer={activeLayer} layerName={layerName(activeLayer)} growth={growth} onClose={() => setSelected(null)}
              onAsk={onAsk} moveOf={moveOf} nameOf={nameOf} />
          ) : (
            <div className="flex flex-col gap-2 rounded-lg p-4" style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="flex items-center justify-between">
                <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "16px", color: "var(--ink-primary)" }}>{features[selected].properties.name}</span>
                <button type="button" onClick={() => setSelected(null)} aria-label={t("world4.agent.close")} style={{ color: "var(--ink-dim)" }}><X size={14} /></button>
              </div>
              <span style={{ ...monoStyle, fontSize: "12px" }}>
                {l1 ? t("world4.agent.notSimulated", { name: features[selected].properties.name }) : t("world4.globe.regionNote")}
                {featureRegion[selected] ? ` · ${t("world4.agent.region", { region: featureRegion[selected] as string })}` : ""}
              </span>
            </div>
          )
        ) : (
          <WorldPulse data={data} yearIdx={yearIdx} moveOf={moveOf} eventsOf={eventsOf} nameOf={nameOf}
            onPickIso={(iso3) => {
              const c = l1?.countries.find((x) => x.iso3 === iso3);
              const fi = c ? features.findIndex((f) => f.id === c.isonum) : -1;
              if (fi >= 0) onPick(fi);
            }} />
        )}
      </div>
    </div>
  );
}

// ── el pulso del mundo (sin país elegido) ─────────────────────────────────────

function WorldPulse({ data, yearIdx, moveOf, eventsOf, nameOf, onPickIso }: {
  data: World4RunData;
  yearIdx: number;
  moveOf: (i: number, k: number) => { ch: string; d: number } | null;
  eventsOf: (i: number, k: number) => { kind: "conflict" | "crisis" | "coup"; p: number }[];
  nameOf: (iso3: string) => string;
  onPickIso: (iso3: string) => void;
}) {
  const t = useT();
  const { world } = data;
  const l1 = world.l1;
  const year = (l1 ? l1.years : world.l0.years)[yearIdx];
  const movers = useMemo(() => {
    if (!l1) return [];
    return l1.countries
      .map((c, i) => ({ c, mv: moveOf(i, yearIdx) }))
      .filter((x) => x.mv)
      .sort((a, b) => Math.abs((b.mv as { d: number }).d) - Math.abs((a.mv as { d: number }).d))
      .slice(0, 8);
  }, [l1, moveOf, yearIdx]);
  const events = useMemo(() => {
    if (!l1) return [];
    return l1.countries.flatMap((c, i) => eventsOf(i, yearIdx).map((e) => ({ c, ...e })))
      .sort((a, b) => b.p - a.p).slice(0, 10);
  }, [l1, eventsOf, yearIdx]);
  const card = { background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" };
  const w0 = world.l0.world;
  const last = world.l0.years.length - 1;
  return (
    <>
      <div className="flex flex-col gap-2 rounded-lg p-4" style={card}>
        <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "16px", color: "var(--ink-primary)" }}>{t("world4.pulse.title", { year })}</span>
        {l1 ? (
          <div className="grid grid-cols-1 gap-1">
            {Object.entries(l1.world).map(([k, b]) => (
              <div key={k} className="flex items-baseline justify-between gap-2">
                <span style={{ ...monoStyle, fontSize: "11px" }}>{t(`world4.layers.world_${k}`)}</span>
                <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>
                  {fmt(b.p50[yearIdx])} <span style={{ color: "var(--ink-dim)" }}>[{fmt(b.p10[yearIdx])}–{fmt(b.p90[yearIdx])}]</span>
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("world4.pulse.pickHint")}</span>
      </div>
      {l1 ? (
        <div className="flex flex-col gap-2 rounded-lg p-4" style={card}>
          <span style={labelStyle}>{t("world4.pulse.movers")}</span>
          <span style={{ ...monoStyle, fontSize: "10px", color: "var(--ink-dim)" }}>{t("world4.pulse.moversNote")}</span>
          {movers.map(({ c, mv }) => (
            <button key={c.iso3} type="button" onClick={() => onPickIso(c.iso3)} className="flex items-center justify-between gap-2 text-left">
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>{nameOf(c.iso3)}</span>
              <span className="flex items-center gap-1.5" style={{ ...monoStyle, fontSize: "11px" }}>
                <span style={{ width: 8, height: 8, borderRadius: 999, background: CHANNEL_COLORS[(mv as { ch: string }).ch] }} />
                {shiftText(t, mv as { ch: string; d: number })}
              </span>
            </button>
          ))}
          <span style={{ ...labelStyle, marginTop: 6 }}>{t("world4.pulse.events")}</span>
          {events.length ? events.map((e) => (
            <button key={`${e.c.iso3}-${e.kind}`} type="button" onClick={() => onPickIso(e.c.iso3)} className="flex items-center justify-between gap-2 text-left">
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>{nameOf(e.c.iso3)}</span>
              <span style={{ ...monoStyle, fontSize: "11px", color: e.kind === "conflict" ? "var(--error)" : "var(--warning)" }}>
                {t(`world4.pulse.event${e.kind[0].toUpperCase()}${e.kind.slice(1)}`, { p: pct(e.p) })}
              </span>
            </button>
          )) : <span style={{ ...monoStyle, fontSize: "11px" }}>{t("world4.pulse.eventsNone")}</span>}
        </div>
      ) : null}
      <div className="flex flex-col gap-2 rounded-lg p-4" style={card}>
        <span style={labelStyle}>{t("world4.pulse.l0Title")}</span>
        <BandSparkline years={world.l0.years} p50={w0.gmst.p50} p10={w0.gmst.p10} p90={w0.gmst.p90} baseline={w0.gmst.baseline_p50}
          mark={year} color="var(--warning)" />
        <span style={{ ...monoStyle, fontSize: "11px" }}>
          {t("world4.pulse.gmst2100")}: {t("world4.pulse.withPolicy")} {fmt(w0.gmst.p50[last])} [{fmt(w0.gmst.p10[last])}–{fmt(w0.gmst.p90[last])}] · {t("world4.pulse.noPolicy")} {fmt(w0.gmst.baseline_p50?.[last])} {w0.gmst.unit}
        </span>
      </div>
    </>
  );
}

// ── la ficha del país-agente ─────────────────────────────────────────────────

const STATE_KEYS = ["gdp_pc", "population", "coreness", "asabiya", "debt_gdp", "democracy", "conflict_hazard",
  "conflict", "crisis", "coup", "drain", "net_rents"];

function AgentCard({ data, country, name, yearIdx, layer, layerName, growth, onClose, onAsk, moveOf, nameOf }: {
  data: World4RunData;
  country: number;
  name: string;
  yearIdx: number;
  layer: string;
  layerName: string;
  growth: (number | null)[][];
  onClose: () => void;
  onAsk: (t: AskTarget) => void;
  moveOf: (i: number, k: number) => { ch: string; d: number } | null;
  nameOf: (iso3: string) => string;
}) {
  const t = useT();
  const l1 = data.world.l1!;
  const c = l1.countries[country];
  const year = l1.years[yearIdx];
  const mv = moveOf(country, yearIdx);
  const card = { background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" };
  const s: CountrySeries | undefined = layer === "growth" ? undefined : l1.series[layer];
  const partners = (kind: "trade" | "drain", dir: "out" | "in") => {
    const own = l1.flows.partners?.[`${kind}_${dir}`]?.[country]?.[yearIdx];
    if (own) return own.map(([j, v]) => ({ iso3: l1.countries[j].iso3, v }));
    return (l1.flows[kind]?.[yearIdx] ?? [])
      .filter(([a, b]) => (dir === "out" ? a === country : b === country))
      .slice(0, 3)
      .map(([a, b, v]) => ({ iso3: l1.countries[dir === "out" ? b : a].iso3, v }));
  };
  return (
    <div className="flex flex-col gap-3 rounded-lg p-4" style={card}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col">
          <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "18px", color: "var(--ink-primary)" }}>{name}</span>
          <span className="flex items-center gap-2" style={{ ...monoStyle, fontSize: "11px" }}>
            {c.iso3}{c.region ? <Badge tone="dim">{t("world4.agent.region", { region: c.region })}</Badge> : null}
          </span>
        </div>
        <button type="button" onClick={onClose} aria-label={t("world4.agent.close")} style={{ color: "var(--ink-dim)" }}><X size={16} /></button>
      </div>

      <span style={labelStyle}>{t("world4.agent.state", { year })}</span>
      <div className="grid gap-x-3 gap-y-1" style={{ gridTemplateColumns: "1fr auto" }}>
        {STATE_KEYS.filter((k) => l1.series[k]).map((k) => {
          const sr = l1.series[k];
          const v = centralValue(sr, country, yearIdx);
          const q = isFrequency(sr) ? null : (sr as QuantileSeries);
          return (
            <div key={k} className="contents">
              <span style={{ ...monoStyle, fontSize: "11px" }} title={sr.unit}>{t(`world4.layers.${k}`)}</span>
              <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-primary)", textAlign: "right" }}>
                {isFrequency(sr) ? pct(v) : fmt(v)}
                {q ? <span style={{ color: "var(--ink-dim)" }}> [{fmt(q.p10[country]?.[yearIdx])}–{fmt(q.p90[country]?.[yearIdx])}]</span> : null}
              </span>
            </div>
          );
        })}
      </div>

      <span style={labelStyle}>{t("world4.agent.trajectory", { layer: layerName })}</span>
      {s ? (
        <BandSparkline years={l1.years} p50={isFrequency(s) ? s.mean[country] : s.p50[country]}
          p10={isFrequency(s) ? undefined : s.p10[country]} p90={isFrequency(s) ? undefined : s.p90[country]} mark={year} />
      ) : (
        <BandSparkline years={l1.years} p50={growth[country] ?? []} mark={year} />
      )}

      <span style={labelStyle}>{t("world4.agent.decisions")}</span>
      <DecisionColumns years={l1.years} shares={l1.channels.share[country] ?? []} names={l1.channels.names} mark={year} />
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {l1.channels.names.map((ch) => (
          <span key={ch} className="flex items-center gap-1" style={{ ...monoStyle, fontSize: "10px" }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: CHANNEL_COLORS[ch] }} />
            {t(`world4.channels.${ch}`)} {pct(l1.channels.share[country]?.[yearIdx]?.[l1.channels.names.indexOf(ch)] ?? null)}
          </span>
        ))}
      </div>
      <span style={{ ...monoStyle, fontSize: "11px", color: mv ? "var(--ink-primary)" : "var(--ink-dim)" }}>
        {mv
          ? t("world4.agent.biggest", { year, shift: shiftText(t, mv) })
          : t("world4.agent.noMove", { year })}
      </span>
      <span style={{ ...monoStyle, fontSize: "10px", color: "var(--ink-dim)" }}>{t("world4.agent.decisionsNote")}</span>

      <span style={labelStyle}>{t("world4.agent.partners", { year })}</span>
      <div className="grid grid-cols-2 gap-2">
        {([["trade", "out", "exportsTo"], ["trade", "in", "importsFrom"], ["drain", "out", "drainsTo"], ["drain", "in", "drainsFrom"]] as const).map(([kind, dir, key]) => {
          const rows = partners(kind, dir);
          return (
            <div key={key} className="flex flex-col">
              <span style={{ ...monoStyle, fontSize: "10px", color: FLOW_COLORS[kind] }}>{t(`world4.agent.${key}`)}</span>
              {rows.length ? rows.map((r) => (
                <span key={r.iso3} style={{ ...monoStyle, fontSize: "11px" }}>{nameOf(r.iso3)} · {fmt(r.v)}</span>
              )) : <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("world4.agent.none")}</span>}
            </div>
          );
        })}
      </div>
      <span style={{ ...monoStyle, fontSize: "10px", color: "var(--ink-dim)" }}>{l1.flows.unit}</span>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onAsk({ target: "quo", iso3: c.iso3, name })}
          className="rounded-md px-3 py-1.5" style={{ background: "var(--electric)", color: "#0A0E14", fontFamily: "var(--quasar-font-mono)", fontSize: "12px" }}>
          {t("world4.agent.askQuo", { name })}
        </button>
        <button type="button" onClick={() => onAsk({ target: "pr", iso3: c.iso3, name })}
          className="rounded-md px-3 py-1.5" style={{ background: "transparent", color: "var(--ink-primary)", border: "1px solid rgba(255,255,255,0.18)", fontFamily: "var(--quasar-font-mono)", fontSize: "12px" }}>
          {t("world4.agent.askPr")}
        </button>
      </div>
    </div>
  );
}
