"use client";
// Grafo circular de relaciones: la alternativa al mapa cuando menos de dos actores tienen ubicación
// (o cuando el usuario lo elige). Mismos arcos y pulsos que el mapa.
import { ActionLayer, type BoardActor, type BoardArc } from "./ActionLayer";

const W = 800, H = 460;

export function RelationBoard({
  actors, arcs, label,
}: {
  actors: Omit<BoardActor, "x" | "y">[];
  arcs: BoardArc[];
  label: string;
}) {
  const n = Math.max(actors.length, 1);
  const rx = 250, ry = 160, cx = W / 2 - 40, cy = H / 2;
  const placed: BoardActor[] = actors.map((a, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return { ...a, x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label} className="block h-full w-full">
      <rect width={W} height={H} fill="#070B10" />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="#13202C" strokeWidth={1} strokeDasharray="3 6" />
      <ellipse cx={cx} cy={cy} rx={rx * 0.5} ry={ry * 0.5} fill="none" stroke="#13202C" strokeWidth={1} />
      <ActionLayer actors={placed} arcs={arcs} />
    </svg>
  );
}
