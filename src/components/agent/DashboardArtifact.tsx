"use client";

// Artefacto de dashboard propuesto por QUO (260913-dqw, DW-5).
//
// `propose_dashboard_widget` / `propose_dashboard` devuelven un dict con `artifact`
// (`_serialize_tool_output` lo manda como JSON). Aquí se pinta como tarjeta con vista
// previa VIVA del widget y el botón que lo aplica: igual que PipelineArtifact, el agente
// propone y el ingeniero decide; nada se vuelca al builder solo.

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Code2, LayoutDashboard, Plus, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";

import { CustomJsWidget } from "@/components/dashboard-builder/customjs/CustomJsWidget";
import { customJsConfigOf, type ParamSpec } from "@/components/dashboard-builder/types";
import { useT, type Translate } from "@/lib/i18n";
import { resolveBinding } from "@/lib/dashboardSources";
import {
  agentDashboardAddWidget,
  agentDashboardLoad,
  agentSwitchView,
  type AgentDashboardDef,
  type AgentDashboardWidget,
} from "@/lib/agent-events";

export type DashboardArtifactData =
  | { kind: "widget"; widget: AgentDashboardWidget }
  | { kind: "dashboard"; dashboard: AgentDashboardDef };

const ARTIFACT_TOOLS = new Set(["propose_dashboard_widget", "propose_dashboard"]);

function isWidget(v: unknown): v is AgentDashboardWidget {
  const w = v as AgentDashboardWidget | null;
  return !!w && typeof w === "object" && typeof w.type === "string" && !!w.config && typeof w.config === "object";
}

/** Extrae el artefacto del output de la tool, o null si no lo es (errores incluidos). */
export function parseDashboardArtifact(
  tool: string | undefined,
  output: string | null | undefined,
): DashboardArtifactData | null {
  if (!tool || !ARTIFACT_TOOLS.has(tool) || !output) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(output.trim());
  } catch {
    return null;
  }
  const obj = parsed as { artifact?: string; widget?: unknown; dashboard?: unknown } | null;
  if (!obj || typeof obj !== "object") return null;
  if (obj.artifact === "dashboard_widget" && isWidget(obj.widget)) {
    return { kind: "widget", widget: obj.widget };
  }
  if (obj.artifact === "dashboard") {
    const d = obj.dashboard as AgentDashboardDef | undefined;
    if (d && typeof d.name === "string" && Array.isArray(d.widgets) && d.widgets.every(isWidget)) {
      return { kind: "dashboard", dashboard: { ...d, layout: Array.isArray(d.layout) ? d.layout : [] } };
    }
  }
  return null;
}

// ── Helpers de presentación ──────────────────────────────────────────────────
function bindingLabel(b: AgentDashboardWidget["binding"], t: Translate): string | null {
  if (!b?.node_id) return null;
  const run =
    b.run_id == null
      ? t("cards.artifacts.dashboard.latestRun")
      : t("cards.artifacts.dashboard.runId", { id: b.run_id });
  return `${run} · ${b.node_id}${b.field_path ? "." + b.field_path : ""}`;
}

function ParamChips({ params }: { params: ParamSpec[] }) {
  if (params.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {params.map((p) => (
        <span
          key={p.name}
          className="px-1.5 py-0.5 rounded text-[10px] font-mono"
          style={{
            color: "var(--ink-muted)",
            background: "color-mix(in srgb, var(--ink-muted) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--ink-muted) 22%, transparent)",
          }}
          title={p.description}
        >
          {p.label || p.name} · {p.type}
        </span>
      ))}
    </div>
  );
}

function PrimaryButton({ onClick, icon, children }: { onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium transition-all hover:brightness-110 active:scale-95"
      style={{
        color: "var(--ink-primary)",
        background: "color-mix(in srgb, var(--electric) 22%, transparent)",
        border: "1px solid color-mix(in srgb, var(--electric) 45%, transparent)",
      }}
    >
      {icon}
      {children}
    </button>
  );
}

// ── Widget propuesto: preview viva + Añadir ──────────────────────────────────
function WidgetProposal({ widget }: { widget: AgentDashboardWidget }) {
  const t = useT();
  const cfg = useMemo(() => customJsConfigOf(widget.config), [widget.config]);
  const [data, setData] = useState<unknown>(undefined);
  const [showCode, setShowCode] = useState(false);
  const isCustom = widget.type === "CustomJS";

  useEffect(() => {
    let cancelled = false;
    resolveBinding(widget.binding).then((v) => {
      if (!cancelled) setData(v);
    });
    return () => {
      cancelled = true;
    };
  }, [widget.binding]);

  const add = () => {
    agentDashboardAddWidget(widget);
    agentSwitchView("dashboard-builder");
    toast.success(t("cards.artifacts.dashboard.widgetAdded", { title: cfg.title ?? widget.type }));
  };

  const binding = bindingLabel(widget.binding, t);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Code2 size={13} style={{ color: "var(--electric)" }} />
        <span className="text-[12px] font-semibold" style={{ color: "var(--ink-primary)" }}>
          {cfg.title || widget.type}
        </span>
        <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "var(--ink-dim)" }}>
          {t("cards.artifacts.dashboard.widgetProposal", { type: widget.type })}
        </span>
      </div>
      {cfg.description && (
        <p className="text-[12px] leading-snug" style={{ color: "var(--ink-muted)" }}>{cfg.description}</p>
      )}
      {binding && (
        <div className="text-[11px] font-mono" style={{ color: "var(--ink-dim)" }}>
          {t("cards.artifacts.dashboard.data", { binding })}
        </div>
      )}
      <ParamChips params={cfg.params} />

      {isCustom && cfg.code && (
        <div
          className="rounded-md overflow-hidden"
          style={{ height: 260, border: "1px solid rgba(255,255,255,0.08)", background: "var(--surface-0)" }}
        >
          <CustomJsWidget config={cfg} data={data} />
        </div>
      )}

      {isCustom && (
        <button
          onClick={() => setShowCode((v) => !v)}
          className="flex items-center gap-1 text-[11px] self-start"
          style={{ color: "var(--ink-dim)" }}
        >
          {showCode ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          {t("cards.artifacts.dashboard.codeLines", { n: cfg.code.split("\n").length })}
        </button>
      )}
      {showCode && (
        <pre
          className="m-0 p-2 rounded text-[10px] font-mono whitespace-pre overflow-auto max-h-[240px]"
          style={{ background: "var(--surface-3)", color: "var(--ink-muted)" }}
        >
          {cfg.code}
        </pre>
      )}

      <div className="flex items-center gap-2">
        <PrimaryButton onClick={add} icon={<Plus size={13} />}>{t("cards.artifacts.dashboard.addToDashboard")}</PrimaryButton>
        <span className="text-[10px]" style={{ color: "var(--ink-dim)" }}>
          {t("cards.artifacts.dashboard.addHint")}
        </span>
      </div>
    </div>
  );
}

// ── Dashboard propuesto: lista + Abrir ───────────────────────────────────────
function DashboardProposal({ dashboard }: { dashboard: AgentDashboardDef }) {
  const t = useT();
  const open = () => {
    agentDashboardLoad(dashboard);
    agentSwitchView("dashboard-builder");
    toast.success(t("cards.artifacts.dashboard.dashboardLoaded", { name: dashboard.name }));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <LayoutDashboard size={13} style={{ color: "var(--electric)" }} />
        <span className="text-[12px] font-semibold" style={{ color: "var(--ink-primary)" }}>{dashboard.name}</span>
        <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "var(--ink-dim)" }}>
          {t("cards.artifacts.dashboard.dashboardProposal", { n: dashboard.widgets.length })}
        </span>
      </div>
      <ul className="flex flex-col gap-1">
        {dashboard.widgets.map((w, i) => {
          const title = typeof w.config.title === "string" ? w.config.title : w.type;
          const binding = bindingLabel(w.binding, t);
          const nParams = Array.isArray(w.config.params) ? (w.config.params as unknown[]).length : 0;
          return (
            <li
              key={w.id ?? i}
              className="flex items-center gap-2 px-2 py-1 rounded text-[11px]"
              style={{ background: "var(--surface-3)", color: "var(--ink-muted)" }}
            >
              <span className="font-mono" style={{ color: "var(--ink-dim)" }}>{w.type}</span>
              <span className="truncate" style={{ color: "var(--ink-primary)" }}>{title}</span>
              {binding && <span className="font-mono truncate" style={{ color: "var(--ink-dim)" }}>{binding}</span>}
              {nParams > 0 && (
                <span className="ml-auto flex items-center gap-1 font-mono" style={{ color: "var(--ink-dim)" }}>
                  <SlidersHorizontal size={10} /> {nParams}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-2">
        <PrimaryButton onClick={open} icon={<LayoutDashboard size={13} />}>{t("cards.artifacts.dashboard.openInBuilder")}</PrimaryButton>
        <span className="text-[10px]" style={{ color: "var(--ink-dim)" }}>
          {t("cards.artifacts.dashboard.openHint")}
        </span>
      </div>
    </div>
  );
}

export function DashboardArtifact({ data }: { data: DashboardArtifactData }) {
  return (
    <div
      className="mt-2 rounded-lg p-3"
      style={{
        background: "color-mix(in srgb, var(--electric) 5%, var(--surface-2))",
        border: "1px solid color-mix(in srgb, var(--electric) 20%, transparent)",
      }}
    >
      {data.kind === "widget" ? <WidgetProposal widget={data.widget} /> : <DashboardProposal dashboard={data.dashboard} />}
    </div>
  );
}
