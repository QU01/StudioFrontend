"use client";

// BindingsTable (09-12, 09-UI-SPEC §S3 paso 3 — reusada en S3/S4/S5; D-154, CAD-11).
// Tabla mono 13 de bindings `parámetro ← origen` por fila: `theta.{nombre}` (sugerido por
// nombre y unidad), `constante` o `expresión`. Honesta por fila: el `estado` sale de la
// resolución que devuelve el BACKEND (`resolveCadBindings`) — las expresiones NUNCA se
// evalúan en el navegador (T-09-14); un 422 `bindings[i].expr` llega como `exprErrors[param]`
// y se pinta con borde --error y el mensaje del backend como texto React escapado.
//
// Color (09-UI-SPEC §Color): resuelto --success · desviación --warning · sin origen --ink-dim ·
// expresión rechazada --error. Estado nunca sólo por color: cada fila lleva un Badge con texto.
// Cero copy inline: todas las cadenas van por el traductor `t` bajo `cad.bindings.*` (D-162).
// Cero hex hardcodeados (RQ-G-5). Paddings 12px en filas (excepción declarada del UI-SPEC).

import { useMemo, useState } from "react";
import type { CadBinding, CadBindingResolution, CadParamSpec } from "@/lib/cadGenerators";
import { Badge, inputStyle, labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

export interface BindingsTableProps {
  params: CadParamSpec[];
  /** θ nombrado del candidato (null mientras carga o si no hay candidato). */
  theta: Record<string, number> | null;
  thetaUnits: Record<string, string>;
  bindings: CadBinding[];
  onChange: (bindings: CadBinding[]) => void;
  /** Resolución del backend (null antes de la primera respuesta). */
  resolution: CadBindingResolution | null;
  /** Mensaje del backend por parámetro cuando la expresión fue rechazada (422). */
  exprErrors: Record<string, string>;
  /** `suggestion.suggested` del backend: param → true si el binding vino de la sugerencia. */
  suggested?: Record<string, boolean>;
  disabled?: boolean;
  compact?: boolean;
}

type RowState =
  | { kind: "error"; message: string }
  | { kind: "missing" }
  | { kind: "deviation"; text: string }
  | { kind: "suggested" }
  | { kind: "resolved" };

const CELL: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  color: "var(--ink-primary)",
  padding: "12px",
  verticalAlign: "middle",
};

const HEAD: React.CSSProperties = {
  ...labelStyle,
  padding: "12px",
  textAlign: "left",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
};

function fmtNumber(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(6)));
}

export function BindingsTable({
  params,
  theta,
  thetaUnits,
  bindings,
  onChange,
  resolution,
  exprErrors,
  suggested,
  disabled = false,
  compact = false,
}: BindingsTableProps) {
  const t = useT();
  // Filas que el usuario editó a mano: dejan de mostrarse como `sugerido` (estado local).
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const thetaNames = useMemo(() => Object.keys(theta ?? {}), [theta]);
  const byParam = useMemo(() => {
    const map: Record<string, CadBinding> = {};
    for (const b of bindings) map[b.param] = b;
    return map;
  }, [bindings]);

  const deviationByParam = useMemo(() => {
    const map: Record<string, string> = {};
    for (const d of resolution?.deviations ?? []) {
      if (!d?.param) continue;
      const text = d.detalle ?? d.causa ?? "";
      map[d.param] = map[d.param] ? `${map[d.param]} · ${text}` : text;
    }
    return map;
  }, [resolution]);

  const unresolvedSet = useMemo(
    () => new Set((resolution?.unresolved ?? []).map((u) => u.param)),
    [resolution],
  );

  const rowState = (p: CadParamSpec): RowState => {
    const name = p.nombre;
    const err = exprErrors[name];
    if (err) return { kind: "error", message: err };
    const b = byParam[name];
    if (!b) return { kind: "missing" };
    if (resolution) {
      if (unresolvedSet.has(name)) return { kind: "missing" };
      if (deviationByParam[name]) return { kind: "deviation", text: deviationByParam[name] };
      if (name in resolution.values) {
        if (suggested?.[name] && !touched[name]) return { kind: "suggested" };
        return { kind: "resolved" };
      }
      return { kind: "missing" };
    }
    if (suggested?.[name] && !touched[name]) return { kind: "suggested" };
    if (b.source === "theta" && b.theta_name && theta && b.theta_name in theta) {
      return { kind: "resolved" };
    }
    if (b.source === "const" && typeof b.value === "number") return { kind: "resolved" };
    if (b.source === "expr" && b.expr) return { kind: "resolved" };
    return { kind: "missing" };
  };

  const update = (p: CadParamSpec, next: CadBinding | null) => {
    setTouched((prev) => ({ ...prev, [p.nombre]: true }));
    const rest = bindings.filter((b) => b.param !== p.nombre);
    onChange(next ? [...rest, next] : rest);
  };

  const onOriginChange = (p: CadParamSpec, origin: string) => {
    const current = byParam[p.nombre];
    if (origin === "") {
      update(p, null);
    } else if (origin === "const") {
      update(p, {
        param: p.nombre,
        source: "const",
        value: typeof current?.value === "number" ? current.value : p.default,
        unit: p.unidad,
      });
    } else if (origin === "expr") {
      update(p, { param: p.nombre, source: "expr", expr: current?.expr ?? "", unit: p.unidad });
    } else if (origin.startsWith("theta.")) {
      const thetaName = origin.slice("theta.".length);
      update(p, {
        param: p.nombre,
        source: "theta",
        theta_name: thetaName,
        unit: thetaUnits[thetaName] ?? null,
      });
    }
  };

  const originValue = (b: CadBinding | undefined): string => {
    if (!b) return "";
    if (b.source === "theta") return b.theta_name ? `theta.${b.theta_name}` : "";
    return b.source;
  };

  if (params.length === 0) {
    return (
      <span
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
          color: "var(--ink-muted)",
        }}
      >
        {t("cad.bindings.noParams")}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        className="overflow-x-auto rounded-lg"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={HEAD}>{t("cad.bindings.param")}</th>
              <th style={HEAD}>{t("cad.bindings.unit")}</th>
              <th style={HEAD}>{t("cad.bindings.origin")}</th>
              <th style={HEAD}>{t("cad.bindings.value")}</th>
              <th style={HEAD}>{t("cad.bindings.state")}</th>
            </tr>
          </thead>
          <tbody>
            {params.map((p) => {
              const b = byParam[p.nombre];
              const state = rowState(p);
              const isError = state.kind === "error";
              const fieldStyle: React.CSSProperties = {
                ...inputStyle,
                padding: compact ? "4px 8px" : "8px 10px",
                border: `1px solid ${isError ? "var(--error)" : "rgba(255,255,255,0.10)"}`,
                minWidth: "120px",
              };
              return (
                <tr key={p.nombre} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                  <td style={CELL} title={p.descripcion || undefined}>
                    {p.nombre}
                    {p.requerido === false ? null : (
                      <span style={{ color: "var(--ink-dim)" }}> *</span>
                    )}
                  </td>
                  <td style={{ ...CELL, color: "var(--ink-muted)" }}>{p.unidad}</td>
                  <td style={CELL}>
                    <select
                      aria-label={t("cad.bindings.originFor", { param: p.nombre })}
                      value={originValue(b)}
                      disabled={disabled}
                      onChange={(e) => onOriginChange(p, e.target.value)}
                      style={fieldStyle}
                    >
                      <option value="">—</option>
                      {thetaNames.map((name) => (
                        <option key={name} value={`theta.${name}`}>
                          {t("cad.bindings.theta", { name })}
                        </option>
                      ))}
                      <option value="const">{t("cad.bindings.const")}</option>
                      <option value="expr">{t("cad.bindings.expr")}</option>
                    </select>
                  </td>
                  <td style={CELL}>
                    {b?.source === "theta" ? (
                      <span style={{ color: "var(--ink-muted)" }}>
                        {fmtNumber(theta?.[b.theta_name ?? ""])}{" "}
                        {thetaUnits[b.theta_name ?? ""] ?? ""}
                      </span>
                    ) : b?.source === "const" ? (
                      <span className="inline-flex items-center gap-2">
                        <input
                          type="number"
                          aria-label={t("cad.bindings.valueFor", { param: p.nombre })}
                          value={typeof b.value === "number" ? b.value : ""}
                          disabled={disabled}
                          min={p.min ?? undefined}
                          max={p.max ?? undefined}
                          step="any"
                          onChange={(e) => {
                            const v = e.target.value === "" ? null : Number(e.target.value);
                            update(p, { ...b, value: Number.isFinite(v as number) ? v : null });
                          }}
                          style={fieldStyle}
                        />
                        <span style={{ color: "var(--ink-muted)" }}>{p.unidad}</span>
                      </span>
                    ) : b?.source === "expr" ? (
                      <input
                        type="text"
                        aria-label={t("cad.bindings.valueFor", { param: p.nombre })}
                        value={b.expr ?? ""}
                        disabled={disabled}
                        spellCheck={false}
                        onChange={(e) => update(p, { ...b, expr: e.target.value })}
                        style={{ ...fieldStyle, minWidth: "180px" }}
                      />
                    ) : (
                      <span style={{ color: "var(--ink-dim)" }}>
                        {fmtNumber(p.default)} {p.unidad}
                      </span>
                    )}
                  </td>
                  <td style={CELL}>
                    <div className="flex flex-col gap-1">
                      {state.kind === "error" ? (
                        <>
                          <Badge tone="err">{t("cad.bindings.exprError")}</Badge>
                          <span
                            style={{
                              fontFamily: "var(--quasar-font-mono)",
                              fontSize: "11px",
                              color: "var(--error)",
                              whiteSpace: "pre-wrap",
                            }}
                          >
                            {state.message}
                          </span>
                        </>
                      ) : state.kind === "deviation" ? (
                        <Badge tone="warn">{t("cad.bindings.deviation", { text: state.text })}</Badge>
                      ) : state.kind === "suggested" ? (
                        <Badge tone="ok">{t("cad.bindings.suggested")}</Badge>
                      ) : state.kind === "resolved" ? (
                        <Badge tone="ok">{t("cad.bindings.resolved")}</Badge>
                      ) : (
                        <Badge tone="dim">{t("cad.bindings.missing")}</Badge>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <span style={{ ...labelStyle, textTransform: "none", letterSpacing: "normal" }}>
        {t("cad.bindings.note")}
      </span>
    </div>
  );
}
