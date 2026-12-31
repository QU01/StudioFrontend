"use client";

import { memo } from "react";
import { VisualizationArtifact } from "@/components/agent/VisualizationArtifact";
import { useT } from "@/lib/i18n";
import type { Output } from "@/lib/notebooks";
import { AnsiText } from "./AnsiText";
import { HtmlOutput } from "./HtmlOutput";
import { NotebookMarkdown } from "./NotebookMarkdown";

const PLOTLY = "application/vnd.plotly.v1+json";
const RASTER = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const text = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? v.join("") : "");

function base64Utf8(value: string): string {
  let bin = "";
  for (const b of new TextEncoder().encode(value)) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Una salida. De los formatos que trae, el más rico que se puede pintar sin ejecutar nada en esta página. */
export const OutputView = memo(function OutputView({ output, live, n }: { output: Output; live: boolean; n: number }) {
  const t = useT();
  if (output.output_type === "stream") return <AnsiText text={output.text} tone={output.name === "stderr" ? "stderr" : undefined} />;
  if (output.output_type === "error") {
    return (
      <div role="alert" className="rounded-md" style={{ background: "var(--diff-del-bg)" }}>
        <AnsiText text={output.traceback.length ? output.traceback.join("\n") : `${output.ename}: ${output.evalue}`} />
      </div>
    );
  }
  const data = output.data;
  const plot = data[PLOTLY];
  if (plot && typeof plot === "object" && Array.isArray((plot as { data?: unknown }).data)) return <VisualizationArtifact spec={plot} />;
  const raster = RASTER.find((m) => typeof data[m] === "string");
  if (raster) {
    return (
      // El fondo claro es de la figura: Matplotlib dibuja en negro sobre blanco o transparente.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`data:${raster};base64,${text(data[raster]).replace(/\s/g, "")}`} alt={t("notebooks.cell.image", { n })} className="max-w-full rounded-md bg-white" />
    );
  }
  if (data["image/svg+xml"]) {
    return (
      // SVG como imagen: dentro de <img> sus scripts no corren.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`data:image/svg+xml;base64,${base64Utf8(text(data["image/svg+xml"]))}`} alt={t("notebooks.cell.image", { n })} className="max-w-full rounded-md bg-white" />
    );
  }
  if (data["text/html"]) return <HtmlOutput html={text(data["text/html"])} live={live} title={t("notebooks.cell.html", { n })} />;
  if (data["text/markdown"]) return <NotebookMarkdown>{text(data["text/markdown"])}</NotebookMarkdown>;
  if (data["text/latex"]) {
    const latex = text(data["text/latex"]).trim();
    return <NotebookMarkdown>{/^\$|^\\\(|^\\\[/.test(latex) ? latex.replace(/^\$(?!\$)([\s\S]*)\$$/, "$$$$\n$1\n$$$$") : `$$\n${latex}\n$$`}</NotebookMarkdown>;
  }
  if (data["text/plain"]) return <AnsiText text={text(data["text/plain"])} />;
  if (data["application/json"] !== undefined) return <AnsiText text={JSON.stringify(data["application/json"], null, 2)} />;
  return <p className="px-3 py-2 text-xs" style={{ color: "var(--ink-dim)" }}>{t("notebooks.cell.unsupported", { type: Object.keys(data).join(", ") || "?" })}</p>;
});
