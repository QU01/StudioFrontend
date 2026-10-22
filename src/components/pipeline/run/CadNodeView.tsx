"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Notice } from "@/components/phy/ui";
import { downloadPipelineNodeArtifact, pipelineNodeArtifactUrl } from "@/lib/api";
import { cadArtifactFilename, type CadArtifact } from "@/lib/cadGenerators";
import { useLocale, useT } from "@/lib/i18n";

// WebGL only exists in the browser; the server (and the SSR harness) render the frame without it.
const CadViewer = dynamic(() => import("@/components/cad/CadViewer").then(m => m.CadViewer), { ssr: false });

/** What a cadGeometry node leaves in its run (`result.cad`, the JSON copy of its `artifacts` extra). */
export interface CadNodeContent {
  invocation_id?: string;
  artifacts?: CadArtifact[];
  generator_ref?: string | null;
  params?: Record<string, unknown>;
}

const formatOf = (artifact: CadArtifact) => (artifact.kind ?? artifact.path.split(".").pop() ?? "").toLowerCase();

function sizeText(bytes: number | null | undefined, locale: string): string {
  if (typeof bytes !== "number") return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toLocaleString(locale, { maximumFractionDigits: 1 })} MB` : `${(bytes / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} KB`;
}

/**
 * «Ver 3D» of a cadGeometry node: the generated part in the CAD viewer (its STL) and every file of the run to
 * download, the STEP first. Files come from the persisted run (owner-checked endpoint), never from the browser.
 */
export function CadNodeView({ data, runId, nodeId }: { data: CadNodeContent; runId: string; nodeId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [busy, setBusy] = useState<string | null>(null);
  const artifacts = [...(data.artifacts ?? [])].sort((a, b) => Number(formatOf(b) === "step") - Number(formatOf(a) === "step"));
  const stl = artifacts.find(a => formatOf(a) === "stl");
  const params = Object.entries(data.params ?? {});

  const download = async (artifact: CadArtifact) => {
    const file = cadArtifactFilename(artifact.path);
    setBusy(file);
    try {
      await downloadPipelineNodeArtifact(runId, nodeId, file);
    } catch (error) {
      toast.error(t("cad.node.downloadFailed", { file, error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-cad-node-view className="flex min-h-0 flex-1 flex-wrap">
      <section aria-label={t("cad.node.viewerAria")} className="relative min-h-[360px] min-w-0 flex-[999_1_480px]" style={{ background: "var(--surface-0)" }}>
        {stl ? (
          <CadViewer url={pipelineNodeArtifactUrl(runId, nodeId, cadArtifactFilename(stl.path))} active height="100%" />
        ) : (
          <div className="p-4"><Notice tone="info">{t("cad.node.noMesh")}</Notice></div>
        )}
      </section>

      <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-5 overflow-y-auto p-5" style={{ borderLeft: "1px solid var(--border)" }}>
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-widest text-[var(--ink-muted)]">{t("cad.node.files")}</h3>
          {artifacts.length === 0 && <span className="text-xs text-[var(--ink-muted)]">{t("cad.node.artifactsEmpty")}</span>}
          {artifacts.map(artifact => {
            const file = cadArtifactFilename(artifact.path);
            const format = formatOf(artifact).toUpperCase();
            const primary = format === "STEP" || format === "STP";
            return (
              <div key={artifact.path} className="flex items-center gap-3 rounded-lg px-3 py-2" style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}>
                <span className="w-12 font-mono text-xs font-semibold text-[var(--ink-primary)]">{format}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-[var(--ink-muted)]" title={file}>{sizeText(artifact.size_bytes, locale) || file}</span>
                <button type="button" disabled={busy !== null} onClick={() => { void download(artifact); }}
                  className="inline-flex h-8 items-center gap-2 rounded-md px-3 text-xs font-semibold disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
                  style={primary
                    ? { background: "var(--electric)", color: "var(--surface-0)" }
                    : { background: "var(--surface-3)", color: "var(--electric-bright)", border: "1px solid var(--border)" }}>
                  <Download size={14} aria-hidden="true" />
                  {t("cad.node.download", { format })}
                </button>
              </div>
            );
          })}
          {(data.generator_ref || data.invocation_id) && (
            <span className="font-mono text-xs text-[var(--ink-muted)]">{[data.generator_ref, data.invocation_id?.slice(0, 8)].filter(Boolean).join(" · ")}</span>
          )}
        </div>

        {params.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-[var(--ink-muted)]">{t("cad.node.inputParams")}</h3>
            <dl className="grid gap-x-3 gap-y-1 text-sm" style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
              {params.map(([name, value]) => (
                <div key={name} style={{ display: "contents" }}>
                  <dt className="truncate text-[var(--ink-muted)]" title={name}>{name}</dt>
                  <dd className="font-mono text-[var(--ink-primary)]">{typeof value === "number" ? value.toLocaleString(locale) : String(value)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </aside>
    </div>
  );
}
