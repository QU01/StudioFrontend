"use client";

// Leyendas del visor de resultados CFD (plan CFD nativo, 12.2): una barra por campo y unidad.
//
// `CfdLegend` es la versión HTML (encima del visor) y `drawLegends` la misma en un lienzo 2D para la
// exportación PNG: las dos sacan el color de la LUT de la escala (`legendGradient` / `legendColorAt`),
// así que la imagen exportada, la leyenda y el visor coinciden. Cada barra muestra los extremos reales
// de lo visible, cuántos valores quedan fuera del rango y los colores de NaN y de fuera de rango.

import { fmtScale, legendColorAt, legendGradient, legendTicks, type ResolvedScale } from "@/lib/cfdScale";
import { mono } from "./cfdUi";

export interface LegendItem {
  key: string;
  title: string;
  unit: string;
  resolved: ResolvedScale;
}

export interface LegendTexts {
  nan: string;
  below: string;
  above: string;
  extremes: string;
  error: (e: string) => string;
}

const BAR_H = 140;

export function CfdLegend({ items, ticks, texts }: { items: LegendItem[]; ticks: number; texts: LegendTexts }) {
  if (!items.length) return null;
  return (
    <div className="absolute bottom-3 right-3 flex max-w-[calc(100%-24px)] flex-wrap-reverse justify-end gap-2" data-testid="cfd-legends">
      {items.map((it) => {
        const r = it.resolved;
        return (
          <div key={it.key} className="flex flex-col gap-1 rounded-lg p-2" style={{ background: "rgba(10,14,20,0.85)", border: "1px solid rgba(255,255,255,0.08)" }} data-testid="cfd-colorbar" data-key={it.key}>
            <span style={mono(11, "var(--ink-muted)")}>
              {it.title}
              {it.unit ? ` [${it.unit}]` : ""}
            </span>
            {r.range ? (
              <div className="flex items-stretch gap-2">
                <span aria-hidden="true" data-testid="cfd-colorbar-gradient" style={{ width: 12, height: BAR_H, borderRadius: 3, background: legendGradient(r) }} />
                <div className="relative" style={{ height: BAR_H, minWidth: 54 }}>
                  {legendTicks(r, ticks).map((tk) => (
                    <span key={tk.t} className="absolute left-0" style={{ ...mono(10.5), bottom: `calc(${100 * tk.t}% - 7px)` }}>
                      {fmtScale(tk.value)}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <span style={mono(10.5, "#F59E0B")}>{texts.error(r.error ?? "empty")}</span>
            )}
            <span style={mono(10, "var(--ink-dim)")}>
              {texts.extremes} {r.extremes ? `${fmtScale(r.extremes.min)} … ${fmtScale(r.extremes.max)}` : "—"}
            </span>
            <div className="flex flex-wrap gap-x-2" style={mono(10, "var(--ink-dim)")}>
              <Swatch color={r.spec.nan_color} label={`${texts.nan} ${r.nonfinite}`} />
              <Swatch color={r.spec.below_color} label={`${texts.below} ${r.below}`} />
              <Swatch color={r.spec.above_color} label={`${texts.above} ${r.above}`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: color, border: "1px solid rgba(255,255,255,0.2)" }} />
      {label}
    </span>
  );
}

/** Dónde cae la barra de la leyenda `i` en un lienzo de W × H píxeles (exportación PNG). */
export function legendBarBox(W: number, H: number, scale: number, i: number) {
  const pad = 10 * scale;
  const barW = 12 * scale;
  const barH = BAR_H * scale;
  const boxW = 150 * scale;
  const boxH = barH + 70 * scale;
  const x0 = W - (i + 1) * (boxW + pad);
  const y0 = H - boxH - pad;
  return { pad, barW, barH, boxW, boxH, x0, y0, barX: x0 + pad, barY: y0 + 2.2 * pad };
}

/** Dibuja las leyendas en la esquina inferior derecha de un lienzo 2D (exportación PNG). */
export function drawLegends(ctx: CanvasRenderingContext2D, items: LegendItem[], ticks: number, texts: LegendTexts, scale: number): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.font = `${11 * scale}px "JetBrains Mono", monospace`;
  ctx.textBaseline = "middle";
  items.forEach((it, i) => {
    const r = it.resolved;
    const { pad, barW, barH, boxW, boxH, x0, y0 } = legendBarBox(W, H, scale, i);
    ctx.fillStyle = "rgba(10,14,20,0.85)";
    ctx.fillRect(x0, y0, boxW, boxH);
    ctx.fillStyle = "#C9D1D9";
    ctx.fillText(`${it.title}${it.unit ? ` [${it.unit}]` : ""}`, x0 + pad, y0 + pad, boxW - 2 * pad);
    const by = y0 + 2.2 * pad;
    if (r.range) {
      for (let row = 0; row < barH; row++) {
        const t = 1 - (row + 0.5) / barH;
        const [cr, cg, cb] = legendColorAt(r, t);
        ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
        ctx.fillRect(x0 + pad, by + row, barW, 1);
      }
      ctx.fillStyle = "#E6EDF3";
      for (const tk of legendTicks(r, ticks)) ctx.fillText(fmtScale(tk.value), x0 + pad + barW + 6 * scale, by + barH * (1 - tk.t));
    } else {
      ctx.fillStyle = "#F59E0B";
      ctx.fillText(texts.error(r.error ?? "empty"), x0 + pad, by + barH / 2, boxW - 2 * pad);
    }
    const sy = by + barH + 12 * scale;
    ctx.fillStyle = "#8B949E";
    ctx.fillText(`${texts.extremes} ${r.extremes ? `${fmtScale(r.extremes.min)} … ${fmtScale(r.extremes.max)}` : "—"}`, x0 + pad, sy, boxW - 2 * pad);
    const sw: [string, string][] = [[r.spec.nan_color, `${texts.nan} ${r.nonfinite}`], [r.spec.below_color, `< ${r.below}`], [r.spec.above_color, `> ${r.above}`]];
    let sx = x0 + pad;
    for (const [c, label] of sw) {
      ctx.fillStyle = c;
      ctx.fillRect(sx, sy + 12 * scale, 8 * scale, 8 * scale);
      ctx.fillStyle = "#8B949E";
      ctx.fillText(label, sx + 11 * scale, sy + 16 * scale);
      sx += ctx.measureText(label).width + 22 * scale;
    }
  });
}
