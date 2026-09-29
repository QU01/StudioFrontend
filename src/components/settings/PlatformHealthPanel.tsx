"use client";

// Ajustes → Diagnóstico de la plataforma (11-34 · UI-SPEC §S9.1/§S9.2; ADR 0008: D-189, D-211;
// ARN-42). Decisión C-6: el diagnóstico hace falta precisamente cuando algo falla —incluido QUO o
// el MCP de Studio—, así que vive aquí, sobre el REST del backend, y no depende del agente.
//
//   · Sólo se ejecuta al pulsar `Ejecutar diagnóstico`, nunca al montar (D-189): la evaluación de
//     extremo a extremo arranca el sandbox.
//   · Nueve grupos en el orden del UI-SPEC, cada fila `{componente} · {valor}` + estado etiquetado
//     y el motivo del backend íntegro (texto React escapado, T-11-34-01).
//   · Intérpretes: sólo lectura (D-211) — ningún botón, y menos uno de instalar para CAD.
//   · Error de la propia llamada: `Notice err` + Reintentar. `Copiar informe` copia el JSON íntegro.
// Molde de `PythonPackagesPanel`: escala 12/14/16 + `labelStyle`, pesos 400/600, colores por token.

import { useEffect, useState } from "react";
import { Check, Copy, HeartPulse, Loader2 } from "lucide-react";
import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import {
  INITIAL_HEALTH_STATE,
  runPlatformHealth,
  type HealthGroup,
  type HealthPanelState,
  type HealthStatus,
  type PlatformHealthReport,
} from "@/lib/platformHealth";

/** Ancla de la sección *Paquetes de Python* en `SettingsPanel` (enlace de la lista a reinstalar). */
export const PYTHON_PACKAGES_ANCHOR = "settings-python-packages";

const BODY: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  lineHeight: 1.5,
};
const MONO: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  lineHeight: 1.5,
};
const NEUTRAL_BUTTON: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  padding: "8px 12px",
  borderRadius: "var(--radius-md)",
  border: "1px solid rgba(255,255,255,0.10)",
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  fontWeight: 600,
};
const LINK_BUTTON: React.CSSProperties = {
  alignSelf: "flex-start",
  padding: 0,
  border: "none",
  background: "transparent",
  color: "var(--electric)",
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  fontWeight: 400,
  textDecoration: "underline",
  cursor: "pointer",
};

function disabledLook(disabled: boolean): React.CSSProperties {
  return { cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.4 : 1 };
}

const GROUP_LABEL_KEY: Record<string, string> = {
  versions: "health.groupVersions",
  runtime: "health.groupRuntime",
  interpreters: "health.groupInterpreters",
  modules: "health.groupModules",
  packages: "health.groupPackages",
  engines: "health.groupEngines",
  services: "health.groupServices",
  open_work: "health.groupOpenWork",
  e2e: "health.groupE2e",
};

const STATUS_VIEW: Record<HealthStatus, { tone: "ok" | "warn" | "err" | "dim"; key: string }> = {
  ok: { tone: "ok", key: "health.statusOk" },
  warn: { tone: "warn", key: "health.statusWarn" },
  err: { tone: "err", key: "health.statusErr" },
  missing: { tone: "dim", key: "health.statusMissing" },
};

/** «hace un momento» · «hace 42 s» · «hace 5 min» · «hace 3 h» (formateador relativo simple). */
export function formatHealthAgo(ms: number, t: Translate): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 10) return t("health.agoNow");
  if (s < 60) return t("health.agoSeconds", { n: s });
  if (s < 3600) return t("health.agoMinutes", { n: Math.floor(s / 60) });
  return t("health.agoHours", { n: Math.floor(s / 3600) });
}

/** Milisegundos con unidad: enteros desde 10 ms, una décima por debajo. */
function formatMs(ms: number): string {
  return String(ms >= 10 ? Math.round(ms) : Math.round(ms * 10) / 10);
}

function HealthGroupBlock({
  group,
  report,
  onGoToPackages,
}: {
  group: HealthGroup;
  report: PlatformHealthReport;
  onGoToPackages: () => void;
}) {
  const t = useT();
  const labelKey = GROUP_LABEL_KEY[group.id];
  const label = labelKey ? t(labelKey) : group.label;
  const e2e = group.id === "e2e" ? report.e2e : null;

  let body: React.ReactNode;
  if (e2e && e2e.ok === true) {
    body = (
      <div>
        <Badge tone="ok">{t("health.e2eOk", { ms: e2e.ms !== null ? formatMs(e2e.ms) : "—" })}</Badge>
      </div>
    );
  } else if (e2e && e2e.ok === false) {
    const message = e2e.error ?? group.items.find((it) => it.reason)?.reason ?? "—";
    body = <Notice tone="err">{t("health.e2eFail", { message })}</Notice>;
  } else {
    body = (
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
        {group.items.map((item, i) => {
          const status = STATUS_VIEW[item.status];
          return (
            <li key={`${item.component}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ ...MONO, flex: 1, minWidth: 0, color: "var(--ink-primary)", wordBreak: "break-word" }}>
                  {item.component} · {item.value}
                </span>
                <Badge tone={status.tone}>{t(status.key)}</Badge>
              </div>
              {item.reason ? (
                <span style={{ ...MONO, color: "var(--ink-dim)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                  {item.reason}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section data-health-group={group.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={labelStyle}>{label}</span>
      {body}
      {group.id === "packages" && report.packages_to_reinstall.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ ...MONO, color: "var(--warning)", wordBreak: "break-word" }}>
            {t("health.reinstall", { list: report.packages_to_reinstall.join(", ") })}
          </span>
          <button type="button" className="hitl-focusable" onClick={onGoToPackages} style={LINK_BUTTON}>
            {t("health.goToPackages")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

/** Vista pura del panel (el harness la pinta por estado; el panel le pone el comportamiento). */
export function PlatformHealthView({
  state,
  now,
  copied,
  onRun,
  onCopy,
  onGoToPackages,
}: {
  state: HealthPanelState;
  now: number;
  copied: boolean;
  onRun: () => void;
  onCopy: () => void;
  onGoToPackages: () => void;
}) {
  const t = useT();
  const running = state.phase === "running";
  const report = state.phase === "failed" ? null : state.report;

  return (
    <div aria-busy={running || undefined} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* 1 · Cabecera */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <HeartPulse size={14} style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
        <span style={labelStyle}>{t("health.section")}</span>
      </div>

      {/* 2 · Intro */}
      <p style={{ ...BODY, margin: 0, color: "var(--ink-muted)" }}>{t("health.intro")}</p>

      {/* 3 · Ejecutar (sólo bajo demanda, D-189) · última ejecución · copiar informe */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className="hitl-focusable"
          disabled={running}
          onClick={onRun}
          style={{ ...NEUTRAL_BUTTON, ...disabledLook(running) }}
        >
          {running ? <Loader2 size={14} className="animate-spin" style={{ color: "var(--electric)" }} /> : null}
          {running ? t("health.running") : t("health.run")}
        </button>
        {report && state.ranAt !== null ? (
          <>
            <span style={{ ...MONO, color: "var(--ink-dim)" }}>
              {t("health.lastRun", { ago: formatHealthAgo(now - state.ranAt, t) })}
            </span>
            <button
              type="button"
              aria-label={t("health.copy")}
              title={t("health.copy")}
              className="hitl-focusable inline-flex items-center justify-center text-[var(--ink-dim)] hover:text-[var(--ink-primary)]"
              onClick={onCopy}
              style={{
                width: 32,
                height: 32,
                flexShrink: 0,
                borderRadius: "var(--radius-md)",
                background: "transparent",
                border: "none",
                cursor: "pointer",
              }}
            >
              {copied ? <Check size={16} style={{ color: "var(--success)" }} /> : <Copy size={16} />}
            </button>
          </>
        ) : null}
      </div>

      {/* 5 · Error de la propia llamada */}
      {state.phase === "failed" ? (
        <div role="alert" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Notice tone="err">{t("health.failed", { message: state.error ?? "—" })}</Notice>
          <div>
            <button type="button" className="hitl-focusable" onClick={onRun} style={NEUTRAL_BUTTON}>
              {t("health.retry")}
            </button>
          </div>
        </div>
      ) : null}

      {/* 4 · Informe */}
      {report ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {report.groups.map((group) => (
            <HealthGroupBlock key={group.id} group={group} report={report} onGoToPackages={onGoToPackages} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PlatformHealthPanel() {
  const [state, setState] = useState<HealthPanelState>(INITIAL_HEALTH_STATE);
  const [now, setNow] = useState(0);
  const [copied, setCopied] = useState(false);

  // «última ejecución hace …» avanza sola mientras el panel está abierto (sólo tras ejecutar).
  useEffect(() => {
    if (state.ranAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [state.ranAt]);

  const run = () => {
    if (state.phase === "running") return;
    setCopied(false);
    void runPlatformHealth(state, (next) => {
      setState(next);
      setNow(Date.now());
    });
  };

  const copy = () => {
    const raw = state.report?.raw;
    if (raw === undefined) return;
    try {
      void navigator.clipboard
        ?.writeText(JSON.stringify(raw, null, 2))
        .then(() => setCopied(true))
        .catch(() => setCopied(false));
    } catch {
      /* portapapeles no disponible: el botón no hace nada, el informe sigue a la vista */
    }
  };

  const goToPackages = () => {
    document.getElementById(PYTHON_PACKAGES_ANCHOR)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <PlatformHealthView
      state={state}
      now={now}
      copied={copied}
      onRun={run}
      onCopy={copy}
      onGoToPackages={goToPackages}
    />
  );
}
