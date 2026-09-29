"use client";

// PackageInstallCard (11-28 · UI-SPEC §S5.1; ADR 0010: D-197, D-198, D-201, D-211; ARN-13) — la
// tarjeta ÚNICA de instalación de paquetes de Python. Dos montajes, un solo componente:
//
//   · `hitl`     — QUO llama `install_python_package`; `HitlCard` despacha por nombre de tool
//                  (`PACKAGE_HITL_TOOLS`) y pone SUS botones (cascarón). Aquí sólo va el cuerpo.
//   · `settings` — Ajustes → Paquetes de Python (`PythonPackagesPanel`): mismos datos, mismo
//                  bloqueo y mismo copy de aprobación, con sus propios botones.
//
// Lo que el usuario aprueba es EXACTAMENTE lo que se instala (D-197): cada distribución resuelta
// (pedidas primero, dependencias alfabéticas) con versión, tamaño, licencia, importables, fechas,
// versiones retiradas y avisos, ANTES de descargar nada. Reglas vinculantes:
//   · con alguna distribución rechazada, la instalación ENTERA queda deshabilitada (C-4);
//   · sin paquete precompilado hay que marcar «Permitir compilar…», desmarcada de partida (C-5);
//   · la aprobación es NEUTRA y sin foco inicial (D-117/C-3); el riesgo residual va siempre justo
//     encima de los botones (D-201);
//   · D-211: no hay destino de CAD que elegir; la tarjeta dice que ese intérprete no se toca.
// Todo texto de PyPI, pip o QUO se pinta como texto React escapado (T-11-28-01); los enlaces
// externos sólo si son http(s) y siempre fuera de la ventana de la app.

import { useState } from "react";
import { Loader2, Package } from "lucide-react";
import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import {
  formatBytes,
  orderDistributions,
  parsePackagePlan,
  parseUninstallPlan,
  type PackageInstallPlan,
  type ResolvedDistribution,
} from "@/lib/pythonPackages";

/** Tools de QUO con cuerpo propio en `HitlCard` (clasificación por NOMBRE, nunca por el hint). */
export const PACKAGE_HITL_TOOLS = new Set(["install_python_package", "uninstall_python_package"]);

/** Ciclo de vida de la tarjeta (UI-SPEC §S5.1, tabla). `ready` es el estado por defecto. */
export type PackageCardState =
  | { kind: "resolving" }
  | { kind: "resolve_failed"; message: string; stderr?: string }
  | { kind: "offline" }
  | { kind: "ready" }
  | { kind: "installing"; restarting?: boolean }
  | { kind: "installed"; installed: string[] }
  | { kind: "install_failed"; message: string; stderr?: string };

/**
 * Motivo por el que la aprobación NO puede habilitarse, o `null` si puede. Se usa como `title`
 * del botón (en el chat y en Ajustes): el usuario ve por qué está deshabilitado.
 */
export function packageInstallBlocked(payload: unknown, allowBuild: boolean, t: Translate): string | null {
  const plan = parsePackagePlan(payload);
  if (!plan) return t("packages.unreadable");
  if (plan.rejected.length > 0) return t("packages.rejectedNotice");
  if (plan.needs_build.length > 0 && !allowBuild) return t("packages.allowBuildNote");
  return null;
}

// ── Estilos (escala del contrato: 12/14/16 + 11 de `labelStyle`; pesos 400/600) ──────────────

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
const NOTE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  lineHeight: 1.5,
  color: "var(--ink-dim)",
};
const PRE: React.CSSProperties = {
  ...MONO,
  margin: 0,
  maxHeight: "45vh",
  overflowY: "auto",
  padding: "8px 12px",
  borderRadius: "var(--radius-sm)",
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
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
const GHOST_BUTTON: React.CSSProperties = {
  ...NEUTRAL_BUTTON,
  background: "transparent",
  border: "1px solid transparent",
  color: "var(--ink-muted)",
};

/** `2024-11-07T…` ⇒ `2024-11-07`; ausente ⇒ «desconocida». */
function dateOnly(value: string | null, t: Translate): string {
  if (!value) return t("packages.dateUnknown");
  return value.split("T")[0];
}

function isHttpUrl(value: string | null): value is string {
  return !!value && /^https?:\/\//i.test(value.trim());
}

function originLine(plan: PackageInstallPlan, t: Translate, locale: string): string | null {
  const at = plan.origin?.turn_at;
  if (!at) return null;
  const d = new Date(at);
  const time = Number.isFinite(d.getTime())
    ? new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(d)
    : at;
  const turn = plan.origin?.turn;
  return typeof turn === "number" ? t("packages.originTurn", { n: turn, time }) : t("packages.originAt", { time });
}

function rejectReason(kind: string, module: string, t: Translate): string {
  if (kind === "blocked") return t("packages.rejectBlocked", { module });
  if (kind === "stdlib") return t("packages.rejectStdlib", { module });
  if (kind === "build") return t("packages.rejectBuild", { module });
  return t("packages.rejectOther", { kind: kind || "?", module });
}

// ── Fila de una distribución ─────────────────────────────────────────────────────────────────

const LICENSE_MARK = "\u0000license\u0000";

function DistributionRow({ d, t, locale }: { d: ResolvedDistribution; t: Translate; locale: string }) {
  const size = formatBytes(d.size, locale) ?? t("packages.sizeUnknown");
  const modulesList = d.importables.length > 0 ? d.importables.join(", ") : t("packages.noImports");
  const modules = d.importables_estimated ? t("packages.importsEstimated", { modules: modulesList }) : modulesList;
  // La licencia ausente se pinta en `--warning` dentro de la misma línea del copy.
  const [before, after] = t("packages.rowMeta", { size, license: LICENSE_MARK, modules }).split(LICENSE_MARK);
  const statusBadge =
    d.status === "installed" ? (
      <Badge tone="ok">{t("packages.badgeInstalled")}</Badge>
    ) : d.status === "replaces" ? (
      <Badge tone="warn">{t("packages.badgeReplaces", { v: d.installed_version ?? "?" })}</Badge>
    ) : (
      <Badge tone="dim">{t("packages.badgeNew")}</Badge>
    );
  const rowWarnings = d.warnings.filter((w) => w.kind !== "http_client");

  return (
    <li
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        padding: "8px 12px",
        borderRadius: "var(--radius-sm)",
        background: "var(--surface-3)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ ...MONO, fontWeight: 600, color: "var(--ink-primary)" }}>{d.name}</span>
        <span style={{ ...MONO, color: "var(--ink-muted)" }}>{d.version}</span>
        <Badge tone="dim">{d.role === "requested" ? t("packages.badgeRequested") : t("packages.badgeDependency")}</Badge>
        {statusBadge}
      </div>
      <div style={{ ...MONO, color: "var(--ink-dim)", wordBreak: "break-word" }}>
        {before}
        {d.license ? d.license : <span style={{ color: "var(--warning)" }}>{t("packages.licenseUnknown")}</span>}
        {after}
      </div>
      <div style={{ ...MONO, color: "var(--ink-dim)", display: "flex", flexDirection: "column", gap: 4 }}>
        <span>
          {t("packages.pypiDates", { first: dateOnly(d.first_release, t), last: dateOnly(d.last_release, t) })}
        </span>
        {d.project_url ? (
          isHttpUrl(d.project_url) ? (
            // Fuera de la ventana de la app: en Electron lo abre el navegador del sistema
            // (`setWindowOpenHandler`); nunca navega dentro de Studio.
            <a
              href={d.project_url}
              target="_blank"
              rel="noopener noreferrer"
              className="hitl-focusable"
              style={{ color: "var(--ink-muted)", textDecoration: "underline", wordBreak: "break-all" }}
            >
              {d.project_url}
            </a>
          ) : (
            <span style={{ wordBreak: "break-all" }}>{d.project_url}</span>
          )
        ) : null}
        {d.yanked.length > 0 ? <span>{t("packages.yanked", { list: d.yanked.join(", ") })}</span> : null}
      </div>
      {rowWarnings.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {rowWarnings.map((w, i) => (
            <Badge key={`${w.kind}-${i}`} tone="warn">
              {w.kind === "typosquat"
                ? t("packages.warnTypo", { known: w.detail ?? "?" })
                : w.kind === "young"
                  ? t("packages.warnYoung", { date: w.detail ?? "?" })
                  : w.kind === "no_wheel"
                    ? t("packages.warnNoWheel")
                    : `${w.kind}${w.detail ? `: ${w.detail}` : ""}`}
            </Badge>
          ))}
        </div>
      ) : null}
    </li>
  );
}

// ── Estados sin plan (resolviendo / fallo de resolución / sin red) ─────────────────────────────

function StatusBlock({ state, t }: { state: PackageCardState; t: Translate }) {
  if (state.kind === "resolving") {
    return (
      <div role="status" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Loader2 size={14} className="animate-spin" style={{ color: "var(--electric)", flexShrink: 0 }} />
        <span style={{ ...BODY, color: "var(--ink-muted)" }}>{t("packages.resolving")}</span>
      </div>
    );
  }
  if (state.kind === "resolve_failed") {
    return (
      <div role="alert" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Notice tone="err">{t("packages.resolveFailed", { message: state.message })}</Notice>
        {state.stderr ? <pre style={PRE}>{state.stderr}</pre> : null}
      </div>
    );
  }
  if (state.kind === "offline") {
    return (
      <div role="alert">
        <Notice tone="err">{t("packages.offline")}</Notice>
      </div>
    );
  }
  return null;
}

// ── Tarjeta ──────────────────────────────────────────────────────────────────────────────────

export interface PackageInstallCardProps {
  variant: "hitl" | "settings";
  /** Plan crudo (`package_install` del WS o respuesta de `/resolve`). */
  payload?: unknown;
  state?: PackageCardState;
  /** Controlado (la usa `HitlCard` para devolver `allow_build` al aprobar). */
  allowBuild?: boolean;
  /** No controlado: estado inicial de la casilla (desmarcada salvo que se fuerce). */
  defaultAllowBuild?: boolean;
  onAllowBuildChange?: (value: boolean) => void;
  /** Sólo `settings`: el usuario aprueba (con el valor de la casilla). */
  onInstall?: (allowBuild: boolean) => void;
  /** Sólo `settings`: descartar la resolución. */
  onCancel?: () => void;
  /** Sólo `settings`, tras instalar: volver al formulario. */
  onDone?: () => void;
  /** Deshabilita los controles propios (p. ej. sin conexión). */
  disabled?: boolean;
}

export function PackageInstallCard({
  variant,
  payload,
  state = { kind: "ready" },
  allowBuild,
  defaultAllowBuild = false,
  onAllowBuildChange,
  onInstall,
  onCancel,
  onDone,
  disabled = false,
}: PackageInstallCardProps) {
  const t = useT();
  const { locale } = useLocale();
  const [innerAllow, setInnerAllow] = useState(defaultAllowBuild);
  const allow = allowBuild ?? innerAllow;
  const isSettings = variant === "settings";

  const frame = (children: React.ReactNode) =>
    isSettings ? (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          padding: 16,
          borderRadius: "var(--radius-lg)",
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        {children}
      </div>
    ) : (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>{children}</div>
    );

  // Estados previos al plan: no hay lista que enseñar todavía.
  if (state.kind === "resolving" || state.kind === "resolve_failed" || state.kind === "offline") {
    return frame(<StatusBlock state={state} t={t} />);
  }

  const plan = parsePackagePlan(payload);
  if (!plan) {
    // Sin la lista a la vista, aprobar sería firmar a ciegas: se DICE y la aprobación se bloquea
    // (`packageInstallBlocked` devuelve este mismo texto).
    return frame(
      <div role="alert">
        <Notice tone="err">{t("packages.unreadable")}</Notice>
      </div>,
    );
  }

  const n = plan.distributions.length;

  if (state.kind === "installed") {
    return frame(
      <>
        <div>
          <Badge tone="ok">{t("packages.installed")}</Badge>
        </div>
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
          {state.installed.map((spec) => (
            <li key={spec} style={{ ...MONO, color: "var(--ink-primary)" }}>
              {spec}
            </li>
          ))}
        </ul>
        {isSettings && onDone ? (
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="hitl-focusable" onClick={onDone} style={{ ...NEUTRAL_BUTTON, flex: 1 }}>
              {t("packages.done")}
            </button>
          </div>
        ) : null}
      </>,
    );
  }

  const ordered = orderDistributions(plan.distributions);
  const blocked = packageInstallBlocked(plan, allow, t);
  const origin = originLine(plan, t, locale);
  const totalSize = formatBytes(plan.totals.size_bytes, locale) ?? t("packages.sizeUnknown");
  const installing = state.kind === "installing";
  const approveDisabled = !!blocked || disabled || installing;

  const setAllow = (value: boolean) => {
    setInnerAllow(value);
    onAllowBuildChange?.(value);
  };

  return frame(
    <>
      {/* 1 · Intro */}
      {isSettings ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Package size={16} style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "16px",
                fontWeight: 600,
                lineHeight: 1.15,
                color: "var(--ink-primary)",
              }}
            >
              {t("packages.reviewTitle")}
            </span>
          </div>
          <span style={{ ...BODY, color: "var(--ink-muted)" }}>{t("packages.fromUser")}</span>
        </div>
      ) : (
        <span style={{ ...BODY, color: "var(--ink-muted)" }}>{t("packages.fromQuo")}</span>
      )}

      {/* 2 · Motivo de QUO (sólo si la pide QUO), íntegro y escapado */}
      {!isSettings && plan.reason ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={labelStyle}>{t("packages.reason")}</span>
          <span style={{ ...BODY, color: "var(--ink-primary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {plan.reason}
          </span>
          {origin ? <span style={{ ...MONO, color: "var(--ink-dim)" }}>{origin}</span> : null}
        </div>
      ) : null}

      {/* 3 · Pedidos tal cual */}
      {plan.requested.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={labelStyle}>{t("packages.requested")}</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {plan.requested.map((req) => (
              <Badge key={req} tone="dim">
                {req}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      {/* 4 · Destino y red (D-211: se DICE, no hay control de destino) */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ ...MONO, color: "var(--ink-dim)" }}>{t("packages.target", { abi: plan.abi || "?" })}</span>
        <span style={{ ...MONO, color: "var(--ink-dim)", wordBreak: "break-all" }}>
          {t("packages.network", { hosts: plan.hosts.length > 0 ? plan.hosts.join(", ") : plan.index_url })}
        </span>
        <span style={NOTE}>{t("packages.scopeNote")}</span>
      </div>

      {/* 5 · Totales */}
      <span style={{ ...MONO, color: "var(--ink-primary)" }}>
        {t("packages.totals", { n: plan.totals.n, size: totalSize, k: plan.totals.new })}
      </span>

      {/* 6 · Distribuciones resueltas: lista íntegra con scroll interno, nunca recortada */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={labelStyle}>{t("packages.resolved", { n })}</span>
        <ul
          style={{
            margin: 0,
            padding: 0,
            listStyle: "none",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            maxHeight: "45vh",
            overflowY: "auto",
          }}
        >
          {ordered.map((d) => (
            <DistributionRow key={`${d.name}==${d.version}`} d={d} t={t} locale={locale} />
          ))}
        </ul>
      </div>

      {/* 7 · Rechazadas: bloquean la instalación ENTERA (C-4) */}
      {plan.rejected.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={labelStyle}>{t("packages.rejected", { n: plan.rejected.length })}</span>
          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
            {plan.rejected.map((r) => (
              <li
                key={`${r.name}==${r.version}`}
                style={{
                  ...MONO,
                  color: "var(--error)",
                  padding: "8px 12px",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--surface-3)",
                  wordBreak: "break-word",
                }}
              >
                <span style={{ fontWeight: 600 }}>{r.name}</span>
                {r.version ? ` ${r.version}` : ""}
                {" — "}
                {rejectReason(r.reason_kind, r.module, t)}
              </li>
            ))}
          </ul>
          <Notice tone="err">{t("packages.rejectedNotice")}</Notice>
        </div>
      ) : null}

      {/* 8 · Compilar desde fuente: opt-in DESMARCADO (C-5) */}
      {plan.needs_build.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={{ ...BODY, display: "flex", alignItems: "center", gap: 8, color: "var(--ink-primary)" }}>
            <input
              type="checkbox"
              className="hitl-focusable"
              checked={allow}
              disabled={disabled || installing}
              onChange={(e) => setAllow(e.target.checked)}
            />
            {t("packages.allowBuild", { n: plan.needs_build.length })}
          </label>
          <span style={{ ...NOTE, color: "var(--warning)" }}>{t("packages.allowBuildNote")}</span>
        </div>
      ) : null}

      {/* 9 · Clientes HTTP (D-201) */}
      {plan.http_clients.map((h) => (
        <Notice key={`${h.name}-${h.client}`} tone="warn">
          {t("packages.httpWarn", { name: h.name, client: h.client })}
        </Notice>
      ))}

      {/* Instalación fallida: el registro no cambió; el stderr de pip íntegro */}
      {state.kind === "install_failed" ? (
        <div role="alert" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Notice tone="err">{t("packages.installFailed", { message: state.message })}</Notice>
          {state.stderr ? <pre style={PRE}>{state.stderr}</pre> : null}
        </div>
      ) : null}

      {/* 10 · Riesgo residual (D-201): siempre, justo encima de los botones */}
      <span style={NOTE}>{t("packages.riskNote")}</span>

      {/* 11 · Botones (sólo en Ajustes; en el chat los pone el cascarón de HitlCard) */}
      {isSettings ? (
        installing ? (
          <div role="status" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div
              style={{
                height: 4,
                borderRadius: "var(--radius-sm)",
                overflow: "hidden",
                background: "var(--surface-3)",
              }}
            >
              <div
                style={{
                  height: 4,
                  width: "100%",
                  backgroundImage: "linear-gradient(90deg, transparent, var(--electric), transparent)",
                  backgroundSize: "200% 100%",
                  animation: "shimmer-slide 1.6s linear infinite",
                }}
              />
            </div>
            <span style={{ ...MONO, color: "var(--ink-muted)" }}>
              {state.restarting ? t("packages.restarting") : t("packages.installing", { n })}
            </span>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8 }}>
            {/* NEUTRO, sin foco inicial y sin atajo (D-117/C-3): es el mismo control que en el chat. */}
            <button
              type="button"
              className="hitl-focusable"
              disabled={approveDisabled}
              title={blocked ?? undefined}
              onClick={() => {
                if (!approveDisabled) onInstall?.(allow);
              }}
              style={{
                ...NEUTRAL_BUTTON,
                flex: 1,
                cursor: approveDisabled ? "not-allowed" : "pointer",
                opacity: approveDisabled ? 0.4 : 1,
              }}
            >
              {t("packages.install", { n })}
            </button>
            <button
              type="button"
              className="hitl-focusable"
              disabled={disabled}
              onClick={() => onCancel?.()}
              style={{ ...GHOST_BUTTON, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.4 : 1 }}
            >
              {t("packages.cancel")}
            </button>
          </div>
        )
      ) : null}
    </>,
  );
}

/**
 * Cuerpo de `uninstall_python_package` en `HitlCard` (variante `destructive`, botón «Desinstalar»):
 * qué se desinstala, qué deja de evaluarse y, si se conocen, qué modelos lo usan.
 */
export function PackageUninstallContent({ payload }: { payload?: unknown }) {
  const t = useT();
  const plan = parseUninstallPlan(payload);
  if (!plan) {
    return (
      <div role="alert">
        <Notice tone="err">{t("packages.unreadable")}</Notice>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ ...BODY, color: "var(--ink-primary)" }}>
        {t("packages.quoUninstall", { name: plan.name, version: plan.version })}
      </span>
      <span style={{ ...BODY, color: "var(--ink-muted)" }}>{t("packages.uninstallBody")}</span>
      {plan.dependents.length > 0 ? (
        <span style={{ ...MONO, color: "var(--warning)", wordBreak: "break-word" }}>
          {t("packages.uninstallDependents", { list: plan.dependents.join(", ") })}
        </span>
      ) : null}
      <span style={NOTE}>{t("packages.scopeNote")}</span>
    </div>
  );
}
