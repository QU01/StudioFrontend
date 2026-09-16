"use client";

// CadGeometryNodeConfig (09-13, 09-UI-SPEC §S5; D-156, D-160, D-55, CAD-14) — panel inline del
// inspector para el nodo «CAD Geometry» (kind `cadGeometry`), patrón `PhysicsNodeConfig` /
// `PhycoreDesignNodeConfig`:
//   · picker del registry CAD nombre → versión que escribe `params.ref = "name@version"` (sólo
//     refs del listado, jamás un ref arbitrario; el backend re-valida con `parse_ref`);
//     sin ref ⇒ «Elige un generador publicado» en --warning (mismo texto que el error del nodo).
//   · `BindingsTable` (S3.3 reusada) que escribe `params.bindings`: orígenes `theta.{nombre}` del
//     nodo previo (nombres conocidos por `upstreamThetaNames` o tecleados; los VALORES llegan por
//     el puerto θ al ejecutar — aquí se muestran como «—»), `constante` o `expresión`.
//   · formatos: STEP/STL fijos y bloqueados (D-160) + DXF/SVG sólo si el generador los declara;
//     deshabilitados con `Badge warn` «no disponible en este worker» si `cadquery.capabilities`
//     no los trae. Escribe `params.outputs`.
//   · `Notice info` OBLIGATORIA: geometría de pipeline, sin badge de campaña, fuera del bundle.
//   · CadQuery ausente (`GET /geometry-backends` → `available: false`) ⇒ `Notice err` con la
//     causa y el remedio LITERALES; el nodo sigue configurable (D-100): al ejecutar, el backend
//     devuelve el error del nodo sin bloquear el resto del pipeline.
//
// D-162 (excepción declarada dentro de `pipeline/`): el copy va por el traductor bajo `cad.node.*`.
// Cero hex (RQ-G-5): tokens `var(--…)` y alias Tailwind del @theme. Texto del backend escapado.

import { useEffect, useMemo, useState } from "react";
import type { GeometryBackend } from "@/lib/geometry";
import { listGeometryBackends } from "@/lib/geometry";
import type { CadBinding, CadGeneratorDetail, CadGeneratorSummary } from "@/lib/cadGenerators";
import { getCadGenerator, listCadGenerators, parseCadGeneratorRef } from "@/lib/cadGenerators";
import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { BindingsTable } from "@/components/geometry/BindingsTable";

interface Props {
  params: Record<string, unknown>;
  onChange: (p: Record<string, unknown>) => void;
  /** Nombres de θ del nodo previo cuando el canvas los conoce (opcional). */
  upstreamThetaNames?: string[];
}

const CADQUERY = "cadquery";
/** STEP + STL siempre (D-160); el backend los fija aunque el canvas no los mande. */
const FIXED_OUTPUTS = ["step", "stl"] as const;
const OPTIONAL_OUTPUTS = ["dxf", "svg"] as const;

// Alias Tailwind del @theme (bg-surface-2, border-magenta): cero hex.
const controlClass =
  "w-full bg-surface-2 border border-white/10 rounded-md px-2.5 py-1.5 text-[13px] text-white/80 focus:outline-none focus:border-magenta transition-colors";

function readBindings(raw: unknown): CadBinding[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (b): b is CadBinding => b != null && typeof b === "object" && typeof (b as CadBinding).param === "string",
  );
}

function readOutputs(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw.filter((o): o is string => typeof o === "string") : [];
  return [...FIXED_OUTPUTS, ...list.filter((o) => !(FIXED_OUTPUTS as readonly string[]).includes(o))];
}

function parseNames(text: string): string[] {
  return [...new Set(text.split(",").map((s) => s.trim()).filter(Boolean))];
}

export function CadGeometryNodeConfig({ params, onChange, upstreamThetaNames }: Props) {
  const t = useT();
  const ref = String(params.ref ?? "");
  const parsed = useMemo(() => parseCadGeneratorRef(ref), [ref]);
  const selName = parsed?.name ?? ref;
  const selVersion = parsed?.version ?? "";
  const bindings = useMemo(() => readBindings(params.bindings), [params.bindings]);
  const outputs = useMemo(() => readOutputs(params.outputs), [params.outputs]);

  // ── Registry + backend (una carga al montar) ──
  const [generators, setGenerators] = useState<CadGeneratorSummary[] | null>(null);
  const [backends, setBackends] = useState<GeometryBackend[] | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([listCadGenerators(), listGeometryBackends()]).then(([gs, bs]) => {
      if (!alive) return;
      setGenerators(gs);
      setBackends(bs);
    });
    return () => {
      alive = false;
    };
  }, []);

  // ── Spec del generador elegido (params + salidas declaradas), por ref ──
  const [detail, setDetail] = useState<{ ref: string; value: CadGeneratorDetail | null } | null>(null);
  useEffect(() => {
    if (!parsed) return;
    let alive = true;
    getCadGenerator(parsed.name, parsed.version).then((d) => {
      if (alive) setDetail({ ref, value: d });
    });
    return () => {
      alive = false;
    };
  }, [parsed, ref]);
  const spec = detail?.ref === ref ? (detail.value?.spec ?? null) : null;
  const specParams = useMemo(() => spec?.params ?? [], [spec]);
  const declaredOutputs = spec?.outputs ?? [];

  const cadBackend = useMemo(
    () => (backends ?? []).find((b) => b.name === CADQUERY) ?? null,
    [backends],
  );
  const backendLoaded = backends !== null;
  const backendAvailable = cadBackend != null && cadBackend.available !== false;
  const probed = new Set(cadBackend?.capabilities ?? []);
  const unavailableReason =
    cadBackend == null ? t("cad.backend.notRegistered") : (cadBackend.unavailable_reason ?? t("cad.backend.unavailable"));

  // ── Picker nombre → versión (sólo refs del listado) ──
  const groups = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const g of generators ?? []) {
      if (!map.has(g.name)) map.set(g.name, []);
      map.get(g.name)!.push(g.version);
    }
    return [...map.entries()].map(([name, versions]) => ({ name, versions }));
  }, [generators]);
  const versions = groups.find((g) => g.name === selName)?.versions ?? [];

  const handleNameChange = (name: string) => {
    if (!name) {
      onChange({ ...params, ref: "", bindings: [] });
      return;
    }
    const latest = groups.find((g) => g.name === name)?.versions.at(-1) ?? "";
    onChange({ ...params, ref: latest ? `${name}@${latest}` : "", bindings: [] });
  };
  const handleVersionChange = (version: string) => {
    onChange({ ...params, ref: version ? `${selName}@${version}` : "", bindings: [] });
  };

  // ── Nombres de θ: del grafo si se conocen; si no, tecleados (recuperados de los bindings) ──
  const [thetaText, setThetaText] = useState(() =>
    bindings
      .filter((b) => b.source === "theta" && b.theta_name)
      .map((b) => b.theta_name as string)
      .join(", "),
  );
  const thetaKey = (upstreamThetaNames ?? parseNames(thetaText)).join("|");
  // Los valores de θ sólo existen al ejecutar (puerto θ): aquí se muestran como «—».
  const theta = useMemo(
    () =>
      Object.fromEntries((thetaKey ? thetaKey.split("|") : []).map((n) => [n, Number.NaN])) as Record<
        string,
        number
      >,
    [thetaKey],
  );

  // ── Formatos: fijos + declarados por el generador (deshabilitados si el worker no los sondeó) ──
  const toggleOutput = (kind: string, on: boolean) => {
    const next = outputs.filter((o) => o !== kind);
    onChange({ ...params, outputs: on ? [...next, kind] : next });
  };

  return (
    <div className="space-y-4">
      {/* Estado del ref: preview name@version mono, o aviso warning sin generador. */}
      <div
        className="rounded-lg px-3 py-2.5"
        style={
          ref
            ? { background: "rgba(226,62,192,0.08)", border: "1px solid rgba(226,62,192,0.25)" }
            : { background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.30)" }
        }
      >
        {ref ? (
          <span className="text-[13px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--magenta)" }}>
            {ref}
          </span>
        ) : (
          <span className="text-[12px]" style={{ color: "var(--warning)" }}>
            {t("cad.node.noRef")}
          </span>
        )}
      </div>

      {/* Notice info OBLIGATORIA (D-156 / enmienda de D-98). */}
      <Notice tone="info">{t("cad.node.pipelineNotice")}</Notice>

      {/* T · CadQuery ausente: causa + remedio literales; el nodo sigue configurable. */}
      {backendLoaded && !backendAvailable ? (
        <Notice tone="err">
          <div style={{ fontWeight: 600 }}>{t("cad.degraded.heading")}</div>
          <div style={{ marginTop: "4px" }}>{t("cad.node.backendUnavailable", { reason: unavailableReason })}</div>
          {cadBackend?.remedy ? (
            <div className="flex flex-col gap-1" style={{ marginTop: "8px" }}>
              <span style={{ ...labelStyle, color: "var(--error)" }}>{t("cad.degraded.remedyLead")}</span>
              <code
                className="block rounded-md px-3 py-2"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  background: "var(--surface-0)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-all",
                }}
              >
                {cadBackend.remedy}
              </code>
            </div>
          ) : null}
        </Notice>
      ) : null}

      {/* Picker del registry CAD. */}
      {generators === null ? (
        <div className="text-[12px] text-white/40 py-2">{t("cad.node.loadingRegistry")}</div>
      ) : groups.length === 0 ? (
        <p className="text-[12px] py-2" style={{ color: "var(--warning)" }}>
          {t("cad.node.noPublished")}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-white/40 uppercase tracking-wider font-bold">{t("cad.node.generator")}</label>
            <select className={controlClass} value={selName} onChange={(e) => handleNameChange(e.target.value)}>
              <option value="">{t("cad.node.selectGenerator")}</option>
              {groups.map((g) => (
                <option key={g.name} value={g.name}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-white/40 uppercase tracking-wider font-bold">{t("cad.node.version")}</label>
            <select
              className={controlClass}
              value={selVersion}
              onChange={(e) => handleVersionChange(e.target.value)}
              disabled={!selName}
            >
              <option value="">{t("cad.node.selectVersion")}</option>
              {versions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </>
      )}

      {/* θ del nodo previo: nombres del grafo o tecleados (los valores llegan por el puerto). */}
      {ref ? (
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-white/40 uppercase tracking-wider font-bold">{t("cad.node.thetaNames")}</label>
          {upstreamThetaNames ? (
            <span className="text-[12px] text-white/60" style={{ fontFamily: "var(--quasar-font-mono)" }}>
              {upstreamThetaNames.join(", ") || "—"}
              {" · "}
              {t("cad.node.thetaFromGraph")}
            </span>
          ) : (
            <input
              type="text"
              className={controlClass}
              value={thetaText}
              spellCheck={false}
              aria-label={t("cad.node.thetaNames")}
              onChange={(e) => setThetaText(e.target.value)}
            />
          )}
          <p className="text-[11px] text-white/35">{t("cad.node.thetaNamesHelp")}</p>
        </div>
      ) : null}

      {/* Bindings (S3.3 reusada) → params.bindings. */}
      {ref && spec ? (
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-white/40 uppercase tracking-wider font-bold">{t("cad.node.bindings")}</label>
          <BindingsTable
            params={specParams}
            theta={theta}
            thetaUnits={{}}
            bindings={bindings}
            onChange={(next) => onChange({ ...params, bindings: next })}
            resolution={null}
            exprErrors={{}}
            compact
          />
        </div>
      ) : null}

      {/* Formatos de salida: STEP/STL fijos + declarados por el generador. */}
      {ref ? (
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-white/40 uppercase tracking-wider font-bold">{t("cad.node.outputs")}</label>
          <div className="flex items-center gap-2 flex-wrap">
            {FIXED_OUTPUTS.map((kind) => (
              <label
                key={kind}
                className="inline-flex items-center gap-1.5 text-[12px] text-white/70"
                style={{ fontFamily: "var(--quasar-font-mono)" }}
              >
                <input type="checkbox" checked disabled readOnly aria-label={kind} />
                {kind.toUpperCase()}
              </label>
            ))}
            {OPTIONAL_OUTPUTS.filter((kind) => declaredOutputs.includes(kind)).map((kind) => {
              const available = probed.has(kind);
              return (
                <label
                  key={kind}
                  className="inline-flex items-center gap-1.5 text-[12px] text-white/70"
                  style={{ fontFamily: "var(--quasar-font-mono)", opacity: available ? 1 : 0.6 }}
                >
                  <input
                    type="checkbox"
                    checked={available && outputs.includes(kind)}
                    disabled={!available}
                    aria-label={kind}
                    onChange={(e) => toggleOutput(kind, e.target.checked)}
                  />
                  {kind.toUpperCase()}
                  {!available && backendLoaded ? (
                    <Badge tone="warn">{t("cad.node.notAvailableInWorker")}</Badge>
                  ) : null}
                </label>
              );
            })}
          </div>
          <p className="text-[11px] text-white/35">{t("cad.node.fixedOutputs")}</p>
        </div>
      ) : null}
    </div>
  );
}

export default CadGeometryNodeConfig;
