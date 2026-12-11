"use client";

// Instantáneas por iteración de pseudotiempo (plan CFD nativo, 17.3).
//
// `useCfdSnapshots` lista las instantáneas conservadas de la corrida (`GET .../snapshots`: las parciales
// que guardó el solver y la final) y carga la superficie de la elegida, comprobando tamaño y hash.
// `CfdSnapshotStrip` las recorre a mano o en reproducción, una tras otra. El eje es siempre la
// iteración del pseudotiempo, porque el solver es estacionario: el rótulo lo dice y nunca muestra
// segundos. Cambiar de corrida o de instantánea descarta una carga en curso.

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Pause, Play } from "lucide-react";
import { getNativeSnapshots, loadSnapshotSurface, type SnapshotEntry, type SnapshotList, type SurfaceData } from "@/lib/cfdNative";
import { useLocale } from "@/lib/i18n";
import { mono } from "./cfdUi";

/** Pausa entre instantáneas al reproducir (ms), además de lo que tarde la carga. */
export const PLAY_INTERVAL_MS = 900;

export interface CfdSnapshotsState {
  list: SnapshotList | null;
  index: number | null;
  surface: SurfaceData | null;
  entry: SnapshotEntry | null;
  busy: boolean;
  error: string | null;
  playing: boolean;
  select: (i: number) => void;
  play: () => void;
  pause: () => void;
  refresh: () => void;
}

export function useCfdSnapshots(runId: string | null, enabled: boolean): CfdSnapshotsState {
  const [list, setList] = useState<SnapshotList | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; surface: SurfaceData } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [playingState, setPlaying] = useState(false);
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!enabled || !runId) return;
    let alive = true;
    void getNativeSnapshots(runId).then((l) => {
      if (alive) setList(l && l.run_id === runId ? l : null);
    });
    return () => {
      alive = false;
    };
  }, [runId, enabled, nonce]);

  const entry = list && index !== null ? list.snapshots[index] ?? null : null;
  const key = entry ? `${runId}:${entry.dataset}:${entry.generation}` : "";
  const error = failed?.key === key ? failed.message : null;
  const busy = !!entry && loaded?.key !== key && !error;
  const playing = playingState && !error;

  useEffect(() => {
    if (!runId || !entry || loaded?.key === key) return;
    const mine = ++seq.current;
    const ctrl = new AbortController();
    loadSnapshotSurface(runId, entry, ctrl.signal)
      .then((s) => {
        if (mine === seq.current && s) setLoaded({ key, surface: s });
      })
      .catch((e: unknown) => {
        if (mine !== seq.current || ctrl.signal.aborted) return;
        setFailed({ key, message: e instanceof Error ? e.message : String(e) });
      });
    return () => ctrl.abort();
  }, [runId, key, entry, loaded?.key]);

  // Reproducción: avanza cuando la instantánea vigente ya está cargada; se para en la última.
  useEffect(() => {
    if (!playing || !list || busy) return;
    const next = (index ?? -1) + 1;
    const timer = setTimeout(() => {
      if (next >= list.snapshots.length) setPlaying(false);
      else setIndex(next);
    }, next >= list.snapshots.length ? 0 : PLAY_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [playing, list, busy, index]);

  const select = useCallback((i: number) => {
    setPlaying(false);
    setIndex(i);
  }, []);
  const play = useCallback(() => {
    if (!list?.snapshots.length) return;
    if (index === null || index >= list.snapshots.length - 1) setIndex(0);
    setPlaying(true);
  }, [list, index]);
  const pause = useCallback(() => setPlaying(false), []);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  return { list, index, surface: loaded?.key === key ? loaded.surface : null, entry, busy, error, playing, select, play, pause, refresh };
}

export function CfdSnapshotStrip({ state }: { state: CfdSnapshotsState }) {
  const { locale } = useLocale();
  const tr = (es: string, en: string) => (locale === "es" ? es : en);
  const { list, index } = state;
  if (!list || !list.snapshots.length) return null;
  const n = list.snapshots.length;
  const label = (s: SnapshotEntry) => `${tr("it.", "it.")} ${s.iteration ?? "?"}${s.dataset === "final" ? ` · ${tr("final", "final")}` : ""}`;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="cfd-snapshots">
      <span style={mono(11, "var(--ink-dim)")} title={list.axis.note}>
        {tr("Instantáneas (iteración de pseudotiempo, no tiempo físico)", "Snapshots (pseudo-time iteration, not physical time)")}
      </span>
      <button type="button" aria-label={tr("Anterior", "Previous")} disabled={index === null || index <= 0} onClick={() => state.select((index ?? 1) - 1)} className="disabled:opacity-40" style={mono(11, "var(--electric)")}>
        <ChevronLeft size={13} aria-hidden="true" />
      </button>
      <select aria-label={tr("Instantánea", "Snapshot")} value={index ?? ""} onChange={(e) => state.select(Number(e.target.value))} style={{ ...mono(11), background: "transparent" }}>
        <option value="" disabled>
          {tr("elegir…", "choose…")}
        </option>
        {list.snapshots.map((s, i) => (
          <option key={`${s.dataset}:${s.generation}`} value={i}>
            {label(s)}
          </option>
        ))}
      </select>
      <button type="button" aria-label={tr("Siguiente", "Next")} disabled={index !== null && index >= n - 1} onClick={() => state.select(index === null ? 0 : index + 1)} className="disabled:opacity-40" style={mono(11, "var(--electric)")}>
        <ChevronRight size={13} aria-hidden="true" />
      </button>
      {state.playing ? (
        <button type="button" onClick={state.pause} className="flex items-center gap-1" style={mono(11, "var(--electric)")}>
          <Pause size={12} aria-hidden="true" /> {tr("Pausa", "Pause")}
        </button>
      ) : (
        <button type="button" disabled={n < 2} onClick={state.play} className="flex items-center gap-1 disabled:opacity-40" style={mono(11, "var(--electric)")} data-testid="cfd-snapshots-play">
          <Play size={12} aria-hidden="true" /> {tr("Reproducir", "Play")}
        </button>
      )}
      {state.busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
      <span style={mono(10.5, "var(--ink-dim)")}>
        {tr(`se conservan ${list.snapshot_keep} parciales`, `${list.snapshot_keep} partials kept`)}
      </span>
      {state.error ? <span style={mono(11, "#EF4444")}>{state.error}</span> : null}
    </div>
  );
}
