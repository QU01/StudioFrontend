"use client";
// Capa común del mapa y del grafo de relaciones: marcadores de actor, arcos por acción con objetivo
// (color = peldaño de tensión del actor) y pulsos por mensaje. Las animaciones viven en BOARD_CSS y se
// apagan con `prefers-reduced-motion`.

export interface BoardActor {
  alias: string;
  name: string;
  color: string;
  x: number;
  y: number;
  /** Ring colour: tension of the actor's own action this turn. */
  ring: string | null;
  pulse: boolean;
}
export interface BoardArc {
  from: string;
  to: string;
  color: string;
  kind: "action" | "message";
  failed?: boolean;
}

export const BOARD_CSS = `
.wr-arc{fill:none;stroke-linecap:round;stroke-dasharray:7 5;animation:wr-flow 1.4s linear infinite}
.wr-arc-msg{fill:none;stroke-linecap:round;stroke-dasharray:2 6;animation:wr-flow 2.2s linear infinite}
.wr-ping{animation:wr-ping 2.2s ease-out infinite;transform-box:fill-box;transform-origin:center}
.wr-caret{animation:wr-blink 1s steps(2) infinite}
@keyframes wr-flow{to{stroke-dashoffset:-24}}
@keyframes wr-ping{0%{transform:scale(.6);opacity:.9}100%{transform:scale(2.6);opacity:0}}
@keyframes wr-blink{50%{opacity:0}}
@media (prefers-reduced-motion: reduce){.wr-arc,.wr-arc-msg,.wr-ping,.wr-caret{animation:none}}
`;

function curve(a: BoardActor, b: BoardActor, bend: number) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const cx = mx - (dy / len) * len * bend, cy = my + (dx / len) * len * bend;
  return `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
}

export function ActionLayer({ actors, arcs, scale = 1 }: { actors: BoardActor[]; arcs: BoardArc[]; scale?: number }) {
  const byAlias = new Map(actors.map((a) => [a.alias, a]));
  const r = 6 * scale;
  return (
    <g>
      <defs>
        {[...new Set(arcs.filter((a) => a.kind === "action").map((a) => a.color))].map((c) => (
          <marker key={c} id={"wr-head-" + c.replace(/[^a-z0-9]/gi, "")} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={5} markerHeight={5} orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={c} />
          </marker>
        ))}
      </defs>
      {arcs.map((arc, i) => {
        const a = byAlias.get(arc.from), b = byAlias.get(arc.to);
        if (!a || !b || a === b) return null;
        const msg = arc.kind === "message";
        return (
          <path
            key={i}
            className={msg ? "wr-arc-msg" : "wr-arc"}
            d={curve(a, b, msg ? -0.12 : 0.2)}
            stroke={arc.color}
            strokeWidth={(msg ? 1.4 : 2.6) * scale}
            opacity={arc.failed ? 0.55 : 0.95}
            markerEnd={msg ? undefined : "url(#wr-head-" + arc.color.replace(/[^a-z0-9]/gi, "") + ")"}
            data-kind={arc.kind}
          />
        );
      })}
      {actors.map((a) => (
        <g key={a.alias} data-actor={a.alias}>
          {a.pulse && <circle className="wr-ping" cx={a.x} cy={a.y} r={r * 1.1} fill="none" stroke={a.color} strokeWidth={1.2 * scale} />}
          {a.ring && <circle cx={a.x} cy={a.y} r={r + 3.5 * scale} fill="none" stroke={a.ring} strokeWidth={2 * scale} />}
          <circle cx={a.x} cy={a.y} r={r} fill={a.color} stroke="#070B10" strokeWidth={1.6 * scale} />
          <text
            x={a.x + r + 5 * scale}
            y={a.y + 4 * scale}
            fill={a.color}
            fontSize={12.5 * scale}
            fontWeight={700}
            fontFamily="var(--quasar-font-mono, ui-monospace), monospace"
            paintOrder="stroke"
            stroke="#070B10"
            strokeWidth={3 * scale}
          >
            {a.name}
          </text>
        </g>
      ))}
    </g>
  );
}
