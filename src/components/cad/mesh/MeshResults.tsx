"use client";

// MeshResults — lectura del `report.json` de una corrida de mallado.
//
//   · Veredicto (`pass`/`warn`/`fail`) con su motivo, recuento de celdas por tipo y volumen.
//   · Espectros de skewness y orthogonal quality por rangos con su etiqueta (excelente → inaceptable):
//     la misma lectura que la guía pública de calidad de mallas de volumen finito.
//   · Selecciones con su color (leyenda del visor, con su casilla de visibilidad) y nº de caras.
//   · Inflación aplicada (primera altura, espesor total, compresión) y avisos del worker LITERALES.
//   · Descargas por formato (Fluent .msh, OpenFOAM zip, SU2…), autenticadas.
//   · FEM (`report.kind === "fem"`): SICN, jacobiano escalado y gamma por elemento con su
//     espectro, volumen mallado frente al del CAD por grupo de cuerpos y nodos por grupo de caras.

import { useState, type CSSProperties } from "react";
import { Download, Eye, EyeOff } from "lucide-react";
import { curvedNotes, downloadMesh, type FemQuality, type MeshQuality, type MeshReport, type SpectrumBin } from "@/lib/meshing";
import { Badge, Notice, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";

export interface MeshResultsProps {
  runId: string;
  report: MeshReport;
  colors: Record<string, string>;
  hidden: Record<string, boolean>;
  onToggle: (name: string) => void;
}

const card: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  padding: "12px 14px",
  borderRadius: 10,
  background: "var(--surface-1)",
  border: "1px solid rgba(255,255,255,0.06)",
};

const SPECTRUM_COLORS: Record<string, string> = {
  invertido: "#B91C1C",
  excelente: "#22C55E",
  "muy buena": "#4ADE80",
  buena: "#3AA0FF",
  aceptable: "#A3B1C2",
  mala: "#F59E0B",
  inaceptable: "#EF4444",
};

function fmt(n: number | null | undefined, digits = 3): string {
  return n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toFixed(digits);
}

function fmtLen(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return "—";
  if (m < 1e-3) return `${(m * 1e6).toPrecision(3)} µm`;
  if (m < 1) return `${(m * 1e3).toPrecision(3)} mm`;
  return `${m.toPrecision(3)} m`;
}

function fmtBytes(b: number): string {
  if (b > 1e6) return `${(b / 1e6).toFixed(1)} MB`;
  if (b > 1e3) return `${(b / 1e3).toFixed(0)} kB`;
  return `${b} B`;
}

function Spectrum({ title, bins, t }: { title: string; bins: SpectrumBin[]; t: Translate }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span style={{ ...labelStyle, fontSize: "10.5px" }}>{title}</span>
      <div className="flex h-2.5 overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
        {bins.map((b) =>
          b.fraction > 0 ? (
            <div
              key={b.label}
              title={`${b.range[0]}–${b.range[1]} · ${t(`cad.mesh.quality.${b.label.replace(" ", "_")}`)} · ${b.cells}`}
              style={{ width: `${Math.max(b.fraction * 100, 0.8)}%`, background: SPECTRUM_COLORS[b.label] ?? "var(--ink-dim)" }}
            />
          ) : null,
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
        {bins
          .filter((b) => b.cells > 0)
          .map((b) => (
            <span key={b.label} style={{ ...monoStyle, fontSize: "10.5px" }}>
              <span style={{ color: SPECTRUM_COLORS[b.label] }}>■</span> {t(`cad.mesh.quality.${b.label.replace(" ", "_")}`)}{" "}
              {(b.fraction * 100).toFixed(b.fraction < 0.01 ? 2 : 1)}%
            </span>
          ))}
      </div>
    </div>
  );
}

export function MeshResults({ runId, report, colors, hidden, onToggle }: MeshResultsProps) {
  const t = useT();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const fem = report.kind === "fem";
  const q = fem ? undefined : (report.quality as MeshQuality | undefined);
  const fq = fem ? (report.quality as FemQuality | undefined) : undefined;
  const verdict = report.quality?.verdict;
  const verdictTone = verdict === "pass" ? "ok" : verdict === "warn" ? "warn" : "err";
  const primary = fem ? "abaqus" : "fluent";
  const typeLabel = (type: string) => (fem ? t(`cad.mesh.fem.groupType.${type}`) : t(`cad.mesh.patch.${type}`));

  return (
    <div className="flex flex-col gap-3">
      {fq ? (
        <div style={card}>
          <div className="flex flex-wrap items-center gap-2">
            <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.results.quality")}</span>
            {report.element ? <Badge tone="dim">{`${report.element.abaqus} · ${report.element.nastran}`}</Badge> : null}
            <span className="flex-1" />
            <Badge tone={verdictTone}>{t(`cad.mesh.verdict.${fq.verdict}`)}</Badge>
          </div>
          <span style={{ ...monoStyle, fontSize: "11.5px" }}>{fq.verdict_reason}</span>
          <div className="grid grid-cols-4 gap-2">
            <Stat label={t("cad.mesh.fem.elements")} value={fq.elements.toLocaleString()} />
            <Stat label={t("cad.mesh.fem.nodes")} value={(report.elements?.nodes ?? 0).toLocaleString()} />
            <Stat label={t("cad.mesh.fem.sicnMin")} value={fmt(fq.sicn.min)} warn={(fq.sicn.min ?? 1) < 0.1} />
            <Stat label={t("cad.mesh.fem.sjMin")} value={fmt(fq.min_scaled_jacobian.min)} warn={(fq.min_scaled_jacobian.min ?? 1) < 0.2} />
          </div>
          <Spectrum title={t("cad.mesh.fem.sicn")} bins={fq.sicn.spectrum} t={t} />
          {curvedNotes(report.element).map((note) => (
            <span key={note.key} data-testid={`curved-${note.key}`} style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
              {t(`cad.mesh.fem.${note.key}`, note.vars)}
            </span>
          ))}
        </div>
      ) : null}

      {fem && report.body_groups?.length ? (
        <div style={card}>
          <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.fem.bodies")}</span>
          {report.body_groups.map((g) => (
            <div key={g.name} className="flex flex-wrap items-center gap-2 px-2">
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>{g.name}</span>
              <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
                {t("cad.mesh.fem.bodyIds", { ids: g.bodies.join(", ") })}
              </span>
              <span className="flex-1" />
              <span style={{ ...monoStyle, fontSize: "11px" }}>{t("cad.mesh.fem.elementsN", { n: g.elements.toLocaleString() })}</span>
              {g.volume_error !== null ? (
                <Badge tone={Math.abs(g.volume_error) > 0.01 ? "warn" : "dim"}>
                  {t("cad.mesh.fem.volumeError", { e: `${(g.volume_error * 100).toFixed(2)}%` })}
                </Badge>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {q ? (
        <div style={card}>
          <div className="flex flex-wrap items-center gap-2">
            <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.results.quality")}</span>
            <span className="flex-1" />
            <Badge tone={verdictTone}>{t(`cad.mesh.verdict.${q.verdict}`)}</Badge>
          </div>
          <span style={{ ...monoStyle, fontSize: "11.5px" }}>{q.verdict_reason}</span>
          <div className="grid grid-cols-3 gap-2">
            <Stat label={t("cad.mesh.results.cells")} value={q.cells.toLocaleString()} />
            <Stat label={t("cad.mesh.results.skewMax")} value={fmt(q.skewness.max)} warn={(q.skewness.max ?? 0) > 0.95} />
            <Stat label={t("cad.mesh.results.oqMin")} value={fmt(q.orthogonal_quality.min)} warn={(q.orthogonal_quality.min ?? 1) < 0.1} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(q.by_cell_type).map(([type, v]) => (
              <Badge key={type} tone="dim">
                {t(`cad.mesh.cell.${type}`)} {v.cells.toLocaleString()}
              </Badge>
            ))}
          </div>
          <Spectrum title={t("cad.mesh.results.skewness")} bins={q.skewness.spectrum} t={t} />
          <Spectrum title={t("cad.mesh.results.orthogonal")} bins={q.orthogonal_quality.spectrum} t={t} />
          {q.aspects ? <details><summary>{t("cad.cfd.diagnostics.aspects")} · {q.policy?.version}</summary>
            <dl style={{ ...monoStyle, fontSize: 11 }}>{Object.entries(q.aspects).map(([name, aspect]) => <div key={name}>
              <dt>{t(`cad.cfd.diagnostics.${name}`)}</dt><dd>{aspect.status} · {fmt(aspect.min)} / {fmt(aspect.max)}</dd>
            </div>)}</dl>
            <pre className="overflow-auto text-xs">{JSON.stringify(q.policy, null, 2)}</pre>
          </details> : null}
        </div>
      ) : null}

      {report.inflation ? (
        <div style={card}>
          <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.results.inflation")}</span>
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>
            {t("cad.mesh.results.inflationLine", {
              n: report.inflation.layers,
              h: fmtLen(report.inflation.first_layer_height),
              total: fmtLen(report.inflation.total_thickness),
              g: report.inflation.growth_rate,
            })}
          </span>
          {report.inflation.compressed_nodes ? (
            <span style={{ ...monoStyle, fontSize: "11px", color: "var(--warning)" }}>
              {t("cad.mesh.results.compressed", { n: report.inflation.compressed_nodes })}
            </span>
          ) : null}
        </div>
      ) : null}

      <div style={card}>
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.results.selections")}</span>
        {(report.selections ?? []).map((s) => (
          <button
            key={s.name}
            type="button"
            onClick={() => onToggle(s.name)}
            className="flex items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-[var(--surface-2)]"
            style={{ background: "transparent", border: "none", cursor: "pointer" }}
            title={hidden[s.name] ? t("cad.mesh.results.show") : t("cad.mesh.results.hide")}
          >
            <span style={{ width: 10, height: 10, borderRadius: 3, background: colors[s.name] ?? "var(--ink-dim)", flexShrink: 0 }} />
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>{s.name}</span>
            <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{typeLabel(s.type)}</span>
            <span className="flex-1" />
            <span style={{ ...monoStyle, fontSize: "11px" }}>
              {t("cad.mesh.results.faces", { n: s.mesh_faces.toLocaleString(), ids: s.faces.join(", ") })}
              {fem && s.nodes ? ` · ${t("cad.mesh.fem.nodesN", { n: s.nodes.toLocaleString() })}` : ""}
            </span>
            {hidden[s.name] ? <EyeOff size={13} color="var(--ink-dim)" /> : <Eye size={13} color="var(--ink-muted)" />}
          </button>
        ))}
      </div>

      {report.warnings && report.warnings.length > 0 ? (
        <Notice tone="warn">{report.warnings.join("\n")}</Notice>
      ) : null}

      <div style={card}>
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.results.downloads")}</span>
        <div className="flex flex-wrap gap-2">
          {[...(report.files ?? []), ...(["html", "csv", "bundle"] as const).map((format) => ({ format, bytes: 0 }))].map((f) => (
            <button
              key={f.format}
              type="button"
              disabled={downloading !== null}
              onClick={async () => {
                setDownloading(f.format);
                setFailed(null);
                const ok = await downloadMesh(runId, f.format);
                setDownloading(null);
                if (!ok) setFailed(f.format);
              }}
              className="inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors disabled:opacity-50"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                background: f.format === primary ? "var(--electric)" : "var(--surface-3)",
                color: f.format === primary ? "var(--surface-0)" : "var(--ink-primary)",
                border: "1px solid rgba(255,255,255,0.10)",
                fontWeight: f.format === primary ? 600 : 400,
                cursor: "pointer",
              }}
            >
              <Download size={13} aria-hidden="true" />
              {t(`cad.mesh.format.${f.format}`)}
              {f.bytes > 0 ? <span style={{ opacity: 0.7 }}>{fmtBytes(f.bytes)}</span> : null}
            </button>
          ))}
        </div>
        {failed ? <span style={{ ...monoStyle, fontSize: "11px", color: "var(--error)" }}>{t("cad.mesh.results.downloadFailed", { f: failed })}</span> : null}
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{fem ? t("cad.mesh.fem.howTo", { units: report.output_units ?? "m" }) : t("cad.mesh.results.fluentHowTo")}</span>
      </div>

      {report.timings_s ? (
        <span style={{ ...monoStyle, fontSize: "10.5px", color: "var(--ink-dim)" }}>
          {`Gmsh ${report.gmsh_version ?? ""} · `}
          {Object.entries(report.timings_s)
            .map(([k, v]) => `${k} ${v.toFixed(1)} s`)
            .join(" · ")}
        </span>
      ) : null}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md px-2 py-1.5" style={{ background: "var(--surface-0)" }}>
      <span style={{ ...monoStyle, fontSize: "10.5px", color: "var(--ink-dim)" }}>{label}</span>
      <span style={{ ...monoStyle, fontSize: "14px", color: warn ? "var(--warning)" : "var(--ink-primary)" }}>{value}</span>
    </div>
  );
}

export default MeshResults;
