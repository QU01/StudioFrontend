"use client";

// PhyReport (todo 05-09) — el reporte de diseño de Phy-CC DENTRO de la vista,
// en inglés y con el diseño de Studio.
//
// Antes: el entregable era un HTML español con CSS propio del CLI que sólo se
// podía descargar. Ahora el backend emite UN modelo (`report.json`) del que salen
// tanto este render como el HTML descargable — misma fuente, cero divergencia.
//
// Los gráficos son specs Plotly que arma el backend (`<modelo>_figures`) con las mismas
// funciones de datos que usa el CLI. Sus colores viajan como `var(--token)` y aquí se
// resuelven contra el DOM (Plotly no entiende CSS vars — patrón `WidgetRenderer`), de
// modo que la figura del HTML descargable y ésta son la misma spec con la paleta viva.

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type {
  PhyPlotSpec,
  PhyReportModel,
  PhyReportRow,
  PhyReportSection,
} from "@/lib/phyReport";
import { Badge, SectionTitle, labelStyle, monoStyle } from "./ui";

// react-plotly.js requiere import dinámico ssr:false (patrón TrainingMonitor/ParetoPanel).
const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

const HAIRLINE = "1px solid rgba(255,255,255,0.06)";


export interface PhyReportProps {
  /** Carga el modelo del reporte. Inyectado para que cada modelo Phy traiga el suyo. */
  loadModel: () => Promise<PhyReportModel | null>;
}

export function PhyReport({ loadModel }: PhyReportProps) {
  // El resultado se guarda junto con el `loadModel` que lo produjo: `loaded` se
  // DERIVA comparándolos (un loader nuevo ⇒ no cargado) en vez de resetear
  // estado dentro del efecto (react-hooks/set-state-in-effect). Mismo
  // comportamiento: al cambiar el loader la sección desaparece hasta recargar.
  const [result, setResult] = useState<{
    loader: PhyReportProps["loadModel"];
    model: PhyReportModel | null;
  } | null>(null);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const report = await loadModel();
      if (cancelled) return;
      setResult({ loader: loadModel, model: report });
    })();
    return () => {
      cancelled = true;
    };
  }, [loadModel]);

  const loaded = result !== null && result.loader === loadModel;
  const model = loaded ? result.model : null;

  if (!loaded) return null;

  // Degradación honesta: corridas anteriores al reporte in-page sólo tienen el HTML.
  if (!model) {
    return (
      <Panel>
        <div className="flex items-center gap-3 flex-wrap">
          <SectionTitle>Design report</SectionTitle>
          <Badge tone="dim">no in-page report</Badge>
        </div>
        <p style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          Esta corrida es anterior al reporte in-page: sólo dejó el HTML descargable. Vuelve
          a lanzarla para obtener el reporte renderizado aquí.
        </p>
      </Panel>
    );
  }

  return (
    <Panel>
      <div className="flex items-center gap-3 flex-wrap">
        <SectionTitle>{model.title}</SectionTitle>
        <Badge tone={model.verdict.feasible ? "ok" : "err"}>{model.verdict.label}</Badge>
        {model.fidelity.level ? <Badge tone="dim">fidelity {model.fidelity.level}</Badge> : null}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="ml-auto rounded-lg px-3 py-1.5 text-[13px] transition-colors"
          style={{
            background: "transparent",
            color: "var(--electric)",
            border: "1px solid var(--surface-3)",
            cursor: "pointer",
          }}
        >
          {open ? "Collapse" : "Expand"}
        </button>
      </div>

      <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
        {model.product} · {model.generated_at.replace("T", " ").replace("+00:00", " UTC")}
      </span>

      {/* Honestidad RQ-G-3: candidato preliminar, degradación L1→L0 declarada. */}
      <div
        className="rounded-lg px-4 py-3 flex flex-col gap-2"
        style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.30)" }}
      >
        <Badge tone="warn">{model.honesty.label}</Badge>
        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.6 }}>
          {model.honesty.note}
        </span>
      </div>

      {open
        ? model.sections.map((section) => (
            <ReportSection key={section.id} section={section} />
          ))
        : null}
    </Panel>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex flex-col gap-4 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: HAIRLINE }}
    >
      {children}
    </div>
  );
}

// ── Secciones (una rama por `kind` del modelo) ─────────────────────────────────

function ReportSection({ section }: { section: PhyReportSection }) {
  return (
    <section className="flex flex-col gap-3 pt-2">
      <div
        className="flex items-baseline gap-2 flex-wrap pb-2"
        style={{ borderBottom: HAIRLINE }}
      >
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", color: "var(--electric)" }}>
          {section.index}
        </span>
        <h3
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "15px",
            fontWeight: 600,
            color: "var(--ink-primary)",
          }}
        >
          {section.title}
        </h3>
        {section.subtitle ? (
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
            {section.subtitle}
          </span>
        ) : null}
      </div>

      <SectionBody section={section} />

      {section.note ? (
        <p
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "12px",
            color: "var(--ink-dim)",
            lineHeight: 1.6,
          }}
        >
          {section.note}
        </p>
      ) : null}
    </section>
  );
}

function SectionBody({ section }: { section: PhyReportSection }) {
  switch (section.kind) {
    case "table":
      return <RowTable rows={section.rows} />;
    case "tables":
      return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {section.tables.map((t) => (
            <div key={t.caption} className="flex flex-col gap-2">
              <span style={labelStyle}>{t.caption}</span>
              {t.note ? (
                <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>{t.note}</span>
              ) : null}
              <RowTable rows={t.rows} />
            </div>
          ))}
        </div>
      );
    case "plot":
      return (
        <div className="flex flex-col gap-3">
          <ReportPlot figure={section.figure} />
          {section.rows ? <RowTable rows={section.rows} /> : null}
        </div>
      );
    case "plots":
      return (
        <div className="flex flex-col gap-6">
          {section.plots.map((p) => (
            <div key={p.id} className="flex flex-col gap-2">
              <span style={labelStyle}>{p.title}</span>
              <ReportPlot figure={p.figure} />
              {p.caption ? (
                <span
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "12px",
                    color: "var(--ink-dim)",
                    lineHeight: 1.6,
                  }}
                >
                  {p.caption}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      );
    case "structural":
      return (
        <div className="flex flex-col gap-4">
          <div>
            <Badge tone={section.feasible ? "ok" : "err"}>{section.verdict}</Badge>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <RowTable rows={section.rows} />
            <div className="flex flex-col gap-2">
              <span style={labelStyle}>{section.constraints_caption}</span>
              <RowTable
                rows={section.constraints.map((c) => ({
                  label: c.label,
                  value: `${c.value >= 0 ? "+" : ""}${c.value.toFixed(3)}`,
                }))}
                toneFor={(index) => (section.constraints[index].satisfied ? "ok" : "err")}
              />
            </div>
          </div>
          {section.warnings.length > 0 ? (
            <ul className="flex flex-col gap-1 pl-5" style={{ listStyle: "disc" }}>
              {section.warnings.map((w) => (
                <li key={w} style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                  {w}
                </li>
              ))}
            </ul>
          ) : null}
          {section.figure ? <ReportPlot figure={section.figure} /> : null}
        </div>
      );
    case "code":
      return (
        <pre
          className="max-h-72 overflow-auto rounded-lg px-4 py-3"
          style={{
            background: "var(--surface-0)",
            border: HAIRLINE,
            color: "var(--ink-muted)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            lineHeight: 1.6,
          }}
        >
          {section.code}
        </pre>
      );
    case "files":
      return (
        <ul className="flex flex-col gap-1">
          {section.files.map((f) => (
            <li key={f.path} className="flex items-center gap-2 flex-wrap">
              <code style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>{f.path}</code>
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>({f.kind})</span>
            </li>
          ))}
        </ul>
      );
    case "grid":
      return <ColumnTable columns={section.columns} rows={section.rows} />;
    default:
      return null;
  }
}

// ── Primitivas de datos ────────────────────────────────────────────────────────

function RowTable({
  rows,
  toneFor,
}: {
  rows: PhyReportRow[];
  toneFor?: (index: number) => "ok" | "err" | undefined;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((row, index) => {
        const tone = toneFor?.(index);
        return (
          <div
            key={row.label}
            className="flex items-center justify-between gap-4 rounded-lg px-3 py-2"
            style={{ background: "var(--surface-2)", border: HAIRLINE }}
          >
            <span style={{ ...labelStyle, textTransform: "none", letterSpacing: "0.02em" }}>
              {row.label}
            </span>
            <span
              style={{
                ...monoStyle,
                textAlign: "right",
                color:
                  tone === "ok" ? "var(--success)" : tone === "err" ? "var(--error)" : "var(--ink-primary)",
              }}
            >
              {row.value}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ColumnTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  if (rows.length === 0) {
    return (
      <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
        (no rounds recorded)
      </span>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg" style={{ border: HAIRLINE }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ background: "var(--surface-2)" }}>
            {columns.map((c) => (
              <th key={c} style={{ ...labelStyle, padding: "8px 12px", textAlign: "left" }}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} style={{ borderTop: HAIRLINE }}>
              {row.map((cell, j) => (
                <td key={j} style={{ ...monoStyle, fontSize: "12px", padding: "8px 12px" }}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Gráficos Plotly ───────────────────────────────────────────────────────────

// Fallbacks en rgb() (nunca hex: regla dura del UI-SPEC) para el paso SSR, donde no
// hay DOM del que leer. En el navegador siempre gana getComputedStyle.
const TOKEN_FALLBACK: Record<string, string> = {
  "--electric": "rgb(58,160,255)",
  "--cyan": "rgb(92,200,232)",
  "--ink-primary": "rgb(245,247,250)",
  "--ink-muted": "rgb(176,190,197)",
  "--ink-dim": "rgb(120,144,156)",
  "--success": "rgb(34,197,94)",
  "--warning": "rgb(245,158,11)",
  "--error": "rgb(239,68,68)",
};

function tokenColor(name: string): string {
  const fallback = TOKEN_FALLBACK[name] ?? "rgb(176,190,197)";
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** `var(--token)` → color real del tema, recursivo (Plotly no resuelve CSS vars). */
function resolveTokens<T>(value: T): T {
  if (typeof value === "string") {
    const match = /^var\((--[\w-]+)\)$/.exec(value);
    return (match ? tokenColor(match[1]) : value) as unknown as T;
  }
  if (Array.isArray(value)) return value.map(resolveTokens) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveTokens(v);
    return out as T;
  }
  return value;
}

function ReportPlot({ figure }: { figure: PhyPlotSpec }) {
  const resolved = useMemo(() => resolveTokens(figure), [figure]);
  return (
    <div className="rounded-lg" style={{ background: "var(--surface-0)", border: HAIRLINE }}>
      <Plot
        data={resolved.data as never}
        layout={{ ...(resolved.layout as object), autosize: true } as never}
        config={{ responsive: true, displaylogo: false } as never}
        style={{ width: "100%", height: "440px" }}
        useResizeHandler
      />
    </div>
  );
}

export default PhyReport;
