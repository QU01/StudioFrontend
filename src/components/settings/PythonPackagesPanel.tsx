"use client";

// Ajustes → Paquetes de Python (11-28 · UI-SPEC §S5.2; ADR 0010: D-197, D-198, D-201, D-211;
// ARN-13). Molde de `McpServersPanel` (carga por promesa, alta con borde discontinuo) SIN sus
// 10 px ni sus hex: escala 12/14/16 + `labelStyle`, colores sólo por token.
//
//   · Lista lo instalado (skeleton de 3 filas al cargar, vacío con el siguiente paso, error con
//     Reintentar) y desinstala con confirmación EN LÍNEA («Desinstalar» / «Conservar paquete»,
//     foco inicial en conservar: el destructivo nunca es el reflejo).
//   · Alta: requisitos en formato pip → `Resolver dependencias` → la MISMA `PackageInstallCard`
//     que ve QUO en el chat (variante `settings`), con el mismo bloqueo y la misma aprobación.
//   · Cambio de intérprete: aviso + `Reinstalar ({n})` con los `nombre==versión` del ABI anterior.
//   · Índice de paquetes: sólo `https://` sin credenciales (C-18), validado aquí y en el servidor.
// D-211: ninguna superficie ofrece instalar para CAD.

import { useCallback, useEffect, useRef, useState } from "react";
import { Package, Trash2 } from "lucide-react";
import { Notice, labelStyle } from "@/components/phy/ui";
import { PackageInstallCard, type PackageCardState } from "@/components/packages/PackageInstallCard";
import { useLocale, useT } from "@/lib/i18n";
import {
  installResolution,
  isValidIndexUrl,
  listPythonPackages,
  parseRequirementsText,
  putPackageSettings,
  resolvePackages,
  uninstallPackage,
  type InstalledPackage,
  type PackageInstallPlan,
  type PythonPackagesView,
} from "@/lib/pythonPackages";

type Flow =
  | { step: "form" }
  | { step: "status"; state: PackageCardState }
  | { step: "card"; plan: PackageInstallPlan; state: PackageCardState };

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
const FIELD: React.CSSProperties = {
  ...MONO,
  width: "100%",
  padding: "8px 12px",
  borderRadius: "var(--radius-md)",
  background: "var(--surface-3)",
  border: "1px solid rgba(255,255,255,0.10)",
  color: "var(--ink-primary)",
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

function disabledLook(disabled: boolean): React.CSSProperties {
  return { cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.4 : 1 };
}

function SkeletonRows() {
  return (
    <div aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          style={{
            height: 44,
            borderRadius: "var(--radius-md)",
            backgroundImage: "linear-gradient(90deg, var(--surface-3), var(--surface-2), var(--surface-3))",
            backgroundSize: "200% 100%",
            animation: "shimmer-slide 1.6s linear infinite",
          }}
        />
      ))}
    </div>
  );
}

export function PythonPackagesPanel() {
  const t = useT();
  const { locale } = useLocale();
  const [view, setView] = useState<PythonPackagesView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requirements, setRequirements] = useState("");
  const [flow, setFlow] = useState<Flow>({ step: "form" });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [uninstalling, setUninstalling] = useState(false);
  const [uninstallError, setUninstallError] = useState<string | null>(null);
  const [lastDependents, setLastDependents] = useState<{ name: string; list: string[] } | null>(null);
  const [indexUrl, setIndexUrl] = useState<string | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [indexSaved, setIndexSaved] = useState(false);
  const [indexBusy, setIndexBusy] = useState(false);
  const keepRef = useRef<HTMLButtonElement | null>(null);

  const applyView = useCallback((res: PythonPackagesView | { error: string }) => {
    if ("error" in res) {
      setLoadError(res.error);
      return;
    }
    setLoadError(null);
    setView(res);
    setIndexUrl((current) => current ?? res.index_url);
  }, []);

  const reload = useCallback(() => {
    void listPythonPackages().then(applyView);
  }, [applyView]);

  // Carga inicial por promesa (nunca setState síncrono en el efecto — React 19).
  useEffect(() => {
    let cancelado = false;
    void listPythonPackages().then((res) => {
      if (!cancelado) applyView(res);
    });
    return () => {
      cancelado = true;
    };
  }, [applyView]);

  // Confirmación de desinstalar: el foco va a «Conservar paquete», nunca al destructivo.
  useEffect(() => {
    if (confirming) keepRef.current?.focus();
  }, [confirming]);

  const resolve = async (reqs: string[]) => {
    if (reqs.length === 0) return;
    setFlow({ step: "status", state: { kind: "resolving" } });
    const res = await resolvePackages(reqs);
    if (res.ok) {
      setFlow({ step: "card", plan: res.plan, state: { kind: "ready" } });
    } else if (res.kind === "offline") {
      setFlow({ step: "status", state: { kind: "offline" } });
    } else {
      setFlow({ step: "status", state: { kind: "resolve_failed", message: res.message, stderr: res.stderr } });
    }
  };

  const install = async (plan: PackageInstallPlan, allowBuild: boolean) => {
    setFlow({ step: "card", plan, state: { kind: "installing" } });
    const res = await installResolution(plan.resolution_id, allowBuild);
    if ("error" in res) {
      setFlow({ step: "card", plan, state: { kind: "install_failed", message: res.error, stderr: res.stderr } });
      return;
    }
    setFlow({ step: "card", plan, state: { kind: "installed", installed: res.installed } });
    reload();
  };

  const uninstall = async (pkg: InstalledPackage) => {
    setUninstalling(true);
    setUninstallError(null);
    const res = await uninstallPackage(pkg.name);
    setUninstalling(false);
    if ("error" in res) {
      setUninstallError(t("packages.uninstallFailed", { name: pkg.name, message: res.error }));
      return;
    }
    setConfirming(null);
    setLastDependents(res.dependents.length > 0 ? { name: res.name, list: res.dependents } : null);
    reload();
  };

  const saveIndex = async () => {
    const value = (indexUrl ?? "").trim();
    setIndexSaved(false);
    if (!isValidIndexUrl(value)) {
      setIndexError(t("packages.indexInvalid"));
      return;
    }
    setIndexBusy(true);
    const res = await putPackageSettings(value);
    setIndexBusy(false);
    if ("error" in res) {
      setIndexError(res.error);
      return;
    }
    setIndexError(null);
    setIndexUrl(res.index_url);
    setIndexSaved(true);
    reload();
  };

  const formatDate = (iso: string | null): string => {
    if (!iso) return t("packages.dateUnknown");
    const d = new Date(iso);
    return Number.isFinite(d.getTime())
      ? new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(d)
      : iso;
  };

  const reqs = parseRequirementsText(requirements);
  const busyFlow = flow.step !== "form" && !(flow.step === "status" && flow.state.kind !== "resolving");
  const indexDirty = view !== null && indexUrl !== null && indexUrl.trim() !== view.index_url;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* 1 · Cabecera */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Package size={14} style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
        <span style={labelStyle}>{t("packages.section")}</span>
      </div>

      {/* 2 · Intro */}
      <p style={{ ...BODY, margin: 0, color: "var(--ink-muted)" }}>{t("packages.intro")}</p>

      {/* 3 · Cambio de intérprete */}
      {view?.abi_change && view.abi_change.to_reinstall.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Notice tone="warn">
            <span style={{ fontWeight: 600 }}>{t("packages.abiTitle")}</span>
            {"\n"}
            {t("packages.abiBody", {
              old: view.abi_change.old,
              new: view.abi_change.new,
              n: view.abi_change.to_reinstall.length,
            })}
          </Notice>
          <div>
            <button
              type="button"
              className="hitl-focusable"
              disabled={busyFlow}
              onClick={() => void resolve(view.abi_change?.to_reinstall ?? [])}
              style={{ ...NEUTRAL_BUTTON, ...disabledLook(busyFlow) }}
            >
              {t("packages.reinstall", { n: view.abi_change.to_reinstall.length })}
            </button>
          </div>
        </div>
      ) : null}

      {/* 4 · Instalados */}
      {loadError ? (
        <div role="alert" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Notice tone="err">{t("packages.loadError", { message: loadError })}</Notice>
          <div>
            <button type="button" className="hitl-focusable" onClick={reload} style={NEUTRAL_BUTTON}>
              {t("packages.retry")}
            </button>
          </div>
        </div>
      ) : view === null ? (
        <SkeletonRows />
      ) : view.packages.length === 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "16px",
              fontWeight: 600,
              lineHeight: 1.15,
              color: "var(--ink-primary)",
            }}
          >
            {t("packages.emptyTitle")}
          </span>
          <span style={{ ...BODY, color: "var(--ink-muted)" }}>{t("packages.emptyBody")}</span>
        </div>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
          {view.packages.map((pkg) => {
            const who =
              pkg.installed_by === "quo"
                ? t("packages.byQuo", { chat: pkg.session_id ?? "?" })
                : t("packages.byUser");
            const modules = pkg.importables.length > 0 ? pkg.importables.join(", ") : t("packages.noImports");
            const open = confirming === pkg.name;
            return (
              <li
                key={pkg.name}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  padding: "8px 12px",
                  borderRadius: "var(--radius-md)",
                  background: "var(--surface-3)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={{ ...MONO, color: "var(--ink-primary)" }}>
                      <span style={{ fontWeight: 600 }}>{pkg.name}</span> {pkg.version}
                    </span>
                    <span style={{ ...MONO, color: "var(--ink-dim)", wordBreak: "break-word" }}>
                      {t("packages.installedMeta", { modules, who, date: formatDate(pkg.installed_at) })}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={t("packages.uninstallAria", { name: pkg.name })}
                    aria-expanded={open}
                    className="hitl-focusable inline-flex items-center justify-center text-[var(--ink-dim)] hover:text-[var(--error)]"
                    disabled={uninstalling}
                    onClick={() => {
                      setUninstallError(null);
                      setLastDependents(null);
                      setConfirming(open ? null : pkg.name);
                    }}
                    style={{
                      width: 32,
                      height: 32,
                      flexShrink: 0,
                      borderRadius: "var(--radius-md)",
                      background: "transparent",
                      border: "none",
                      ...disabledLook(uninstalling),
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                {/* 5 · Desinstalar: confirmación EN LÍNEA, foco inicial en conservar */}
                {open ? (
                  <div
                    role="group"
                    aria-label={t("packages.uninstallTitle", { name: pkg.name, version: pkg.version })}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                      padding: 12,
                      borderRadius: "var(--radius-md)",
                      background: "var(--surface-2)",
                      border: "1px solid color-mix(in oklch, var(--error) 40%, transparent)",
                    }}
                  >
                    <span style={{ ...BODY, color: "var(--ink-primary)" }}>
                      {t("packages.uninstallTitle", { name: pkg.name, version: pkg.version })}
                    </span>
                    <span style={{ ...BODY, color: "var(--ink-muted)" }}>{t("packages.uninstallBody")}</span>
                    {uninstallError ? <Notice tone="err">{uninstallError}</Notice> : null}
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="hitl-focusable"
                        disabled={uninstalling}
                        onClick={() => void uninstall(pkg)}
                        style={{
                          ...NEUTRAL_BUTTON,
                          flex: 1,
                          border: "none",
                          background: "var(--error)",
                          color: "var(--ink-primary)",
                          ...disabledLook(uninstalling),
                        }}
                      >
                        {t("packages.uninstallCta")}
                      </button>
                      <button
                        ref={keepRef}
                        type="button"
                        className="hitl-focusable"
                        disabled={uninstalling}
                        onClick={() => setConfirming(null)}
                        style={{ ...GHOST_BUTTON, ...disabledLook(uninstalling) }}
                      >
                        {t("packages.keepPackage")}
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {lastDependents ? (
        <Notice tone="warn">{t("packages.uninstallDependents", { list: lastDependents.list.join(", ") })}</Notice>
      ) : null}

      {/* 6 · Añadir: requisitos → resolución → la MISMA tarjeta que en el chat */}
      {flow.step === "card" ? (
        <PackageInstallCard
          variant="settings"
          payload={flow.plan}
          state={flow.state}
          onInstall={(allowBuild) => void install(flow.plan, allowBuild)}
          onCancel={() => setFlow({ step: "form" })}
          onDone={() => {
            setRequirements("");
            setFlow({ step: "form" });
          }}
        />
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            padding: 12,
            borderRadius: "var(--radius-md)",
            border: "1px dashed rgba(255,255,255,0.10)",
          }}
        >
          <label htmlFor="python-packages-requirements" style={labelStyle}>
            {t("packages.requirementsLabel")}
          </label>
          <textarea
            id="python-packages-requirements"
            rows={2}
            value={requirements}
            onChange={(e) => setRequirements(e.target.value)}
            placeholder={t("packages.requirementsPlaceholder")}
            className="hitl-focusable"
            style={{ ...FIELD, resize: "vertical" }}
          />
          <div>
            <button
              type="button"
              className="hitl-focusable"
              disabled={reqs.length === 0 || busyFlow}
              onClick={() => void resolve(reqs)}
              style={{ ...NEUTRAL_BUTTON, ...disabledLook(reqs.length === 0 || busyFlow) }}
            >
              {t("packages.resolve")}
            </button>
          </div>
          {flow.step === "status" ? <PackageInstallCard variant="settings" state={flow.state} /> : null}
        </div>
      )}

      {/* 7 · Índice de paquetes (D-197, C-18) */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="python-packages-index" style={labelStyle}>
          {t("packages.indexLabel")}
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id="python-packages-index"
            type="url"
            value={indexUrl ?? ""}
            disabled={view === null}
            onChange={(e) => {
              setIndexUrl(e.target.value);
              setIndexError(null);
              setIndexSaved(false);
            }}
            aria-invalid={indexError !== null}
            className="hitl-focusable"
            style={{ ...FIELD, flex: 1, minWidth: 0 }}
          />
          <button
            type="button"
            className="hitl-focusable"
            disabled={!indexDirty || indexBusy}
            onClick={() => void saveIndex()}
            style={{ ...NEUTRAL_BUTTON, flexShrink: 0, ...disabledLook(!indexDirty || indexBusy) }}
          >
            {t("packages.indexSave")}
          </button>
        </div>
        <span style={NOTE}>{t("packages.indexHelp")}</span>
        {indexError ? (
          <span role="alert" style={{ ...NOTE, color: "var(--error)" }}>
            {indexError}
          </span>
        ) : indexSaved ? (
          <span style={{ ...NOTE, color: "var(--success)" }}>{t("packages.indexSaved")}</span>
        ) : null}
      </div>
    </div>
  );
}
