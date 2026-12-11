"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Database, GitBranch, Brain, Cuboid } from "lucide-react";
import {
  fetchDashboardStats,
  fetchSystemInfo,
  type DashboardStats,
  type SystemInfo,
} from "@/lib/api";
import { fetchProviderStatus, type ProviderStatus } from "@/lib/agent-api";
import { onAgentEvent } from "@/lib/agent-events";
import { QuoMascot } from "./QuoMascot";
import { useT, useLocale, type Translate } from "@/lib/i18n";

// ── Inicio del Agente (rediseño 2026-09-29) ──────────────────────────────────────
// La vista de entrada de la app. La mascota de QUO en el centro y, en órbita, lo que
// antes era el Dashboard: dataset, modelos, pipeline, GPU, sistema, proveedor y la
// última actividad — en una línea cada uno. Sin dato no se inventa uno (RQ-G-3): lo
// que el backend no devuelve se dice ("sin dataset cargado").

const C = {
  ink: "#E8EDF3",
  soft: "#C9D2DC",
  muted: "#9AA6B4",
  dim: "#7A8797",
  track: "#1E2631",
};

/** Tamaño de la constelación a escala 1; se escala para caber en el hueco. */
const BOX_W = 940;
const BOX_H = 450;
/** Ancho real que ocupan los satélites (sobresalen de la caja por los lados). */
const REAL_W = 1120;

function pct(v: number | null | undefined): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;
}

function mejorModelo(stats: DashboardStats | null, t: Translate, loc: string): string | null {
  const modelos = stats?.models ?? [];
  if (modelos.length === 0) return null;
  const puntua = (m: DashboardStats["models"][number]) => m.f1 ?? m.accuracy ?? m.r2 ?? m.silhouette ?? -Infinity;
  const mejor = [...modelos].sort((a, b) => puntua(b) - puntua(a))[0];
  const f = (v: number) => v.toLocaleString(loc, { maximumFractionDigits: 2 });
  const metrica =
    mejor.f1 != null
      ? `F1 ${f(mejor.f1)}`
      : mejor.accuracy != null
        ? `acc ${f(mejor.accuracy)}`
        : mejor.r2 != null
          ? `R² ${f(mejor.r2)}`
          : null;
  return metrica
    ? t("shell.home.best", { algo: mejor.algorithm, metric: metrica })
    : t("shell.home.latest", { algo: mejor.algorithm });
}

function Label({ children }: { children: ReactNode }) {
  return (
    <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 10, letterSpacing: "0.14em", color: C.dim }}>
      {children}
    </span>
  );
}

function Bar({ value, width = 120, color = "var(--cyan)" }: { value: number; width?: number; color?: string }) {
  return (
    <span
      role="meter"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      style={{ width, height: 3, borderRadius: 2, background: C.track, display: "flex", flexShrink: 0 }}
    >
      <span style={{ width: `${value}%`, height: 3, borderRadius: 2, background: color, transition: "width 0.4s ease" }} />
    </span>
  );
}

/** Un satélite de la órbita. Con `onClick` es un botón; sin él, texto. */
function Satellite({
  side,
  x,
  y,
  onClick,
  title,
  children,
}: {
  side: "left" | "right" | "top";
  x: number;
  y: number;
  onClick?: () => void;
  title?: string;
  children: ReactNode;
}) {
  const pos: React.CSSProperties =
    side === "left"
      ? { right: BOX_W - x + 14, top: y - 24, alignItems: "flex-end", textAlign: "right" }
      : side === "right"
        ? { left: x + 14, top: y - 24, alignItems: "flex-start", textAlign: "left" }
        : { left: x - 180, top: 0, width: 360, alignItems: "center", textAlign: "center" };
  const style: React.CSSProperties = {
    position: "absolute",
    width: 200,
    display: "flex",
    flexDirection: "column",
    gap: 3,
    background: "transparent",
    border: "none",
    padding: 0,
    color: "inherit",
    font: "inherit",
    ...pos,
  };
  return onClick ? (
    <button type="button" onClick={onClick} title={title} className="quo-sat hitl-focusable" style={{ ...style, cursor: "pointer" }}>
      {children}
    </button>
  ) : (
    <div className="quo-sat" style={style}>
      {children}
    </div>
  );
}

function Node({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        position: "absolute",
        left: x - 4,
        top: y - 4,
        width: 8,
        height: 8,
        boxSizing: "border-box",
        borderRadius: "50%",
        background: "var(--surface-1)",
        border: `1.5px solid ${color}`,
      }}
    />
  );
}

interface AgentHomeProps {
  onNavigate?: (view: string) => void;
  /** Hay un turno en curso: la mascota se inquieta. */
  busy?: boolean;
}

export function AgentHome({ onNavigate, busy = false }: AgentHomeProps) {
  const t = useT();
  const { locale } = useLocale();
  const num = (v: number) => v.toLocaleString(locale);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [sys, setSys] = useState<SystemInfo | null>(null);
  const [proveedor, setProveedor] = useState<ProviderStatus | null | undefined>(undefined);
  const [escala, setEscala] = useState(1);
  const hueco = useRef<HTMLDivElement>(null);

  // Mismos endpoints y el mismo sondeo de 5 s que tenía el Dashboard.
  useEffect(() => {
    let vivo = true;
    const cargar = () => {
      fetchDashboardStats().then((s) => vivo && setStats(s)).catch(() => {});
      fetchSystemInfo().then((s) => vivo && setSys(s)).catch(() => {});
    };
    cargar();
    void fetchProviderStatus().then((p) => vivo && setProveedor(p ?? null));
    const unsubProvider = onAgentEvent("provider:changed", () => {
      void fetchProviderStatus().then((p) => vivo && setProveedor(p ?? null));
    });
    const id = setInterval(cargar, 5000);
    return () => {
      vivo = false;
      unsubProvider();
      clearInterval(id);
    };
  }, []);

  // La constelación se escala para caber en el hueco disponible (sidebar abierta o no).
  useEffect(() => {
    const el = hueco.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      setEscala(Math.max(0.3, Math.min(1, (width - 24) / REAL_W, (height - 8) / BOX_H)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const gpuPct = pct(sys?.gpu_utilization_pct);
  const vram =
    sys?.gpu_available && sys.gpu_memory_total_mb
      ? `VRAM ${((sys.gpu_memory_used_mb ?? 0) / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} / ${(sys.gpu_memory_total_mb / 1024).toLocaleString(locale, { maximumFractionDigits: 0 })} GB`
      : null;
  const modelos = stats?.models ?? [];
  const actividad = modelos.length
    ? { titulo: t("shell.home.modelTrained", { name: modelos[modelos.length - 1].algorithm }), sub: stats?.dataset?.filename ?? null }
    : stats?.dataset
      ? { titulo: t("shell.home.datasetLoaded", { name: stats.dataset.filename }), sub: null }
      : null;

  const ir = (vista: string) => (onNavigate ? () => onNavigate(vista) : undefined);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", height: "100%", minHeight: 0 }}>
      <div ref={hueco} style={{ flex: 1, minHeight: 0, width: "100%", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {/* `transform: scale` no encoge la caja de layout: el envoltorio ocupa el tamaño
            ESCALADO y la constelación se escala desde su esquina superior izquierda. */}
        <div style={{ width: BOX_W * escala, height: BOX_H * escala, flexShrink: 0, position: "relative" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: BOX_W, height: BOX_H, transform: `scale(${escala})`, transformOrigin: "0 0" }}>
          {/* Órbitas */}
          <div aria-hidden="true" style={{ position: "absolute", left: 110, top: 65, width: 720, height: 300, borderRadius: "50%", border: "1px solid rgba(58,160,255,0.13)" }} />
          <div aria-hidden="true" style={{ position: "absolute", left: 230, top: 115, width: 480, height: 200, borderRadius: "50%", border: "1px dashed rgba(122,135,151,0.14)" }} />

          <Node x={110} y={215} color="var(--electric)" />
          <Node x={175} y={129} color="var(--electric)" />
          <Node x={175} y={301} color="var(--electric)" />
          <Node x={830} y={215} color="var(--cyan)" />
          <Node x={765} y={129} color="var(--cyan)" />
          <Node x={765} y={301} color="var(--cyan)" />
          <Node x={470} y={65} color="#9AA6B4" />

          <div style={{ position: "absolute", left: 352, top: 97 }}>
            <QuoMascot size={236} restless={busy ? 0.95 : 0.55} />
          </div>

          {/* Actividad (arriba) */}
          <Satellite side="top" x={470} y={0}>
            <Label>{t("shell.home.recentActivity")}</Label>
            <span className="quo-sat-value" style={{ fontSize: 13, fontWeight: 500, color: C.ink }}>
              {actividad?.titulo ?? t("shell.home.noActivity")}
            </span>
            <span style={{ fontSize: 11.5, color: C.muted }}>{actividad?.sub ?? t("shell.home.noActivityHint")}</span>
          </Satellite>

          {/* Izquierda: dataset · modelos · pipeline */}
          <Satellite side="left" x={175} y={129} onClick={ir("data")} title={t("shell.home.openData")}>
            <Label>{t("shell.home.dataset")}</Label>
            <span className="quo-sat-value" style={{ fontSize: 13, fontWeight: 500, color: C.ink, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {stats?.dataset?.filename ?? "—"}
            </span>
            <span style={{ fontSize: 11.5, color: C.muted }}>
              {stats?.dataset
                ? t("shell.home.rowsCols", { rows: num(stats.dataset.rows), cols: num(stats.dataset.columns) })
                : t("shell.home.noDataset")}
            </span>
          </Satellite>

          <Satellite side="left" x={110} y={215} onClick={ir("pipeline")} title={t("shell.home.openPipeline")}>
            <Label>{t("shell.home.models")}</Label>
            <span className="quo-sat-value" style={{ fontSize: 13, fontWeight: 500, color: C.ink }}>
              {modelos.length === 1 ? t("shell.home.trainedOne") : t("shell.home.trainedMany", { n: modelos.length })}
            </span>
            <span style={{ fontSize: 11.5, color: C.muted }}>{mejorModelo(stats, t, locale) ?? t("shell.home.noneYet")}</span>
          </Satellite>

          <Satellite side="left" x={175} y={301} onClick={ir("pipeline")} title={t("shell.home.openPipeline")}>
            <Label>{t("shell.home.pipeline")}</Label>
            <span className="quo-sat-value" style={{ fontSize: 13, fontWeight: 500, color: C.ink }}>
              {t("shell.home.nodes", { n: stats?.pipeline_nodes ?? 0 })}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: C.muted }}>
              {stats?.pipeline_success != null && (
                <span
                  aria-hidden="true"
                  style={{ width: 6, height: 6, borderRadius: "50%", background: stats.pipeline_success ? "var(--success)" : "var(--error)" }}
                />
              )}
              {stats?.pipeline_success == null
                ? t("shell.home.notRun")
                : stats.pipeline_success
                  ? t("shell.home.lastOk")
                  : t("shell.home.lastFailed")}
            </span>
          </Satellite>

          {/* Derecha: GPU · sistema · proveedor */}
          <Satellite side="right" x={765} y={129}>
            <Label>{sys?.gpu_available ? t("shell.home.gpu") : t("shell.home.gpuUnavailable")}</Label>
            <span className="quo-sat-value" style={{ fontSize: 13, fontWeight: 500, color: C.ink, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {sys?.gpu_available ? t("shell.home.inUse", { n: gpuPct }) : t("shell.home.cpuOnly")}
            </span>
            {sys?.gpu_available && <Bar value={gpuPct} />}
            <span style={{ fontSize: 11.5, color: C.muted, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {vram ?? sys?.gpu_name ?? "—"}
            </span>
          </Satellite>

          <Satellite side="right" x={830} y={215}>
            <Label>{t("shell.home.system")}</Label>
            {[
              { k: "CPU", v: pct(sys?.cpu_percent) },
              { k: "RAM", v: pct(sys?.ram_percent) },
            ].map((r) => (
              <span key={r.k} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: C.soft }}>
                <span style={{ width: 30 }}>{r.k}</span>
                <Bar value={r.v} width={80} />
                <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 11, color: C.muted }}>{sys ? `${r.v} %` : "—"}</span>
              </span>
            ))}
          </Satellite>

          <Satellite side="right" x={765} y={301} onClick={ir("ai-setup")} title={t("shell.home.pickModel")}>
            <Label>{t("shell.home.provider")}</Label>
            <span className="quo-sat-value" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 500, color: C.ink }}>
              <span
                aria-hidden="true"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: proveedor === undefined ? C.dim : proveedor?.configured ? "var(--success)" : "var(--error)",
                }}
              />
              {proveedor === undefined
                ? t("shell.home.checking")
                : proveedor?.configured
                  ? t("shell.home.configured")
                  : t("shell.home.notConfigured")}
            </span>
            <span style={{ fontSize: 11.5, color: C.muted, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {proveedor?.provider && proveedor?.model_id ? `${proveedor.provider} · ${proveedor.model_id}` : t("shell.home.pickModel")}
            </span>
          </Satellite>

          {/* Saludo */}
          <div style={{ position: "absolute", left: 170, top: 360, width: 600, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
            <h2 style={{ margin: 0, fontFamily: "var(--quasar-font-sans)", fontSize: 24, fontWeight: 600, letterSpacing: "-0.01em", color: C.ink }}>
              {t("shell.home.greeting")}
            </h2>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: C.muted, maxWidth: 520 }}>
              {t("shell.home.subtitle")}
            </p>
          </div>
        </div>
        </div>
      </div>

      {/* Acciones rápidas (las del antiguo Dashboard) */}
      {onNavigate && (
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, paddingBottom: 12, flexShrink: 0 }}>
          {[
            { icon: <Database size={14} />, label: t("shell.home.importDataset"), view: "data" },
            { icon: <GitBranch size={14} />, label: t("shell.home.newPipeline"), view: "pipeline" },
            { icon: <Brain size={14} />, label: t("shell.home.trainModel"), view: "neural" },
            { icon: <Cuboid size={14} />, label: t("shell.home.openCad"), view: "cad" },
          ].map((a) => (
            <button
              key={a.view}
              type="button"
              onClick={() => onNavigate(a.view)}
              className="quo-chip-btn hitl-focusable"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 7,
                height: 32,
                padding: "0 12px",
                borderRadius: 16,
                background: "transparent",
                border: "1px solid #222A35",
                color: C.soft,
                fontFamily: "var(--quasar-font-sans)",
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              {a.icon}
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
