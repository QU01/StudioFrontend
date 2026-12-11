"use client";
// Mapa de la sala: contornos reales de Natural Earth 110 m (world-atlas, empaquetado; sin red en
// ejecución) con d3-geo, encuadrado en los actores con margen. La ubicación es sólo para el mapa y
// nunca llega a un modelo.
import { useEffect, useMemo, useState } from "react";
import { geoGraticule10, geoNaturalEarth1, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import { ActionLayer, type BoardActor, type BoardArc } from "./ActionLayer";

const W = 800, H = 460;

interface Atlas {
  land: GeoJSON.FeatureCollection;
  borders: GeoJSON.MultiLineString;
}
let atlas: Atlas | null = null;
let loading: Promise<Atlas> | null = null;

function loadAtlas(): Promise<Atlas> {
  loading ??= import("world-atlas/countries-110m.json").then((mod) => {
    const topo = ((mod as { default?: unknown }).default ?? mod) as unknown as Topology<{ countries: GeometryCollection }>;
    atlas = {
      land: feature(topo, topo.objects.countries) as unknown as GeoJSON.FeatureCollection,
      borders: mesh(topo, topo.objects.countries, (a, b) => a !== b),
    };
    return atlas;
  });
  return loading;
}

export interface Located {
  alias: string;
  lat: number;
  lon: number;
}

/** Corners of the actors' bounding box with a margin (≥ 8°, 25 % of the span). */
function frame(points: Located[]): GeoJSON.MultiPoint {
  const lons = points.map((p) => p.lon), lats = points.map((p) => p.lat);
  let [x0, x1, y0, y1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const px = Math.max(8, (x1 - x0) * 0.25), py = Math.max(6, (y1 - y0) * 0.25);
  x0 = Math.max(-180, x0 - px); x1 = Math.min(180, x1 + px);
  y0 = Math.max(-80, y0 - py); y1 = Math.min(84, y1 + py);
  return { type: "MultiPoint", coordinates: [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]] };
}

export function WorldBoard({
  located, actors, arcs, label,
}: {
  located: Located[];
  /** Actors without coordinates; positions are filled in from `located`. */
  actors: Omit<BoardActor, "x" | "y">[];
  arcs: BoardArc[];
  label: string;
}) {
  const [geo, setGeo] = useState<Atlas | null>(atlas);
  useEffect(() => {
    if (geo) return;
    let alive = true;
    void loadAtlas().then((a) => alive && setGeo(a));
    return () => { alive = false; };
  }, [geo]);

  const view = useMemo(() => {
    const projection = geoNaturalEarth1().fitExtent([[28, 24], [W - 28, H - 24]], frame(located));
    const path = geoPath(projection);
    const pos: Record<string, [number, number]> = {};
    for (const p of located) {
      const xy = projection([p.lon, p.lat]);
      if (xy) pos[p.alias] = xy;
    }
    return {
      pos,
      graticule: path(geoGraticule10()) ?? "",
      land: geo ? path(geo.land) ?? "" : "",
      borders: geo ? path(geo.borders) ?? "" : "",
    };
  }, [located, geo]);

  const placed: BoardActor[] = actors
    .filter((a) => view.pos[a.alias])
    .map((a) => ({ ...a, x: view.pos[a.alias][0], y: view.pos[a.alias][1] }));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label} className="block h-full w-full">
      <rect width={W} height={H} fill="#070B10" />
      <path d={view.graticule} fill="none" stroke="#13202C" strokeWidth={0.6} />
      <path d={view.land} fill="#0F1A26" stroke="#2F5568" strokeWidth={0.6} strokeLinejoin="round" data-layer="land" />
      <path d={view.borders} fill="none" stroke="#244355" strokeWidth={0.5} />
      <ActionLayer actors={placed} arcs={arcs} />
    </svg>
  );
}
