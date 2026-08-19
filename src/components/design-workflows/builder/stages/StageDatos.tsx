"use client";

// Etapa 2 · Datos — fuentes que NUTREN el aprendizaje del surrogate.
// Importante (F4 §4.3): no existe una "fuente forward" — el forward model del
// Modelo de Dominio SIEMPRE corre y es quien genera el frente. El banner de
// esta etapa lo deja claro. Fuentes: dataset (path + mapeo columna→θ/QoI
// opcional + fidelity_label) o pool (card simple, sin configuración).
// Política fuera_de_envelope: etiquetar vs excluir.

import { Database, Info, Layers, X } from "lucide-react";
import type { DataSourceSpec, DataSpec } from "@/lib/designWorkflows";
import type { DomainModelSpec } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import {
  Eyebrow,
  SegmentedToggle,
  cardStyle,
  inputStyle,
  outlineButtonStyle,
  selectStyle,
} from "../bits/controls";
import { Section } from "../bits/Section";

interface StageDatosProps {
  data: DataSpec;
  onChange: (d: DataSpec) => void;
  modelSpec: DomainModelSpec | null;
}

/** Actualiza una clave del mapeo; cadena vacía ⇒ se elimina (nombres idénticos). */
function patchMapping(
  mapping: Record<string, string> | undefined,
  key: string,
  value: string,
): Record<string, string> | undefined {
  const next = { ...(mapping ?? {}) };
  if (value.trim() === "") {
    delete next[key];
  } else {
    next[key] = value;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export function StageDatos({ data, onChange, modelSpec }: StageDatosProps) {
  const t = useT();
  const fidelityOptions = [
    "measured",
    ...(modelSpec?.fidelity_ladder.map((l) => l.nombre) ?? []),
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  function patchSource(index: number, patch: Partial<DataSourceSpec>) {
    onChange({
      ...data,
      fuentes: data.fuentes.map((f, i) => (i === index ? { ...f, ...patch } : f)),
    });
  }

  function removeSource(index: number) {
    onChange({ ...data, fuentes: data.fuentes.filter((_, i) => i !== index) });
  }

  function addSource(tipo: "dataset" | "pool") {
    const nueva: DataSourceSpec =
      tipo === "dataset"
        ? { tipo: "dataset", path: "", mapeo: {}, fidelity_label: "measured" }
        : { tipo: "pool", mapeo: {}, fidelity_label: "measured" };
    onChange({ ...data, fuentes: [...data.fuentes, nueva] });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Banner: las fuentes nutren el aprendizaje; el forward siempre corre. */}
      <div
        className="flex items-start gap-3 rounded-lg p-4"
        style={{
          background: "rgba(58,160,255,0.1)",
          border: "1px solid rgba(58,160,255,0.35)",
        }}
      >
        <Info size={16} className="flex-shrink-0 mt-0.5" style={{ color: "var(--electric)" }} />
        <p
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "var(--text-sm)",
            color: "var(--ink-primary)",
            lineHeight: 1.5,
          }}
        >
          {t("designWorkflows.builder.datos.banner")}
        </p>
      </div>

      {/* Fuentes */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <Eyebrow>{t("designWorkflows.builder.datos.sourcesEyebrow")}</Eyebrow>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => addSource("dataset")}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-all"
              style={{ ...outlineButtonStyle, fontSize: "var(--text-sm)" }}
            >
              <Database size={14} />
              {t("designWorkflows.builder.datos.addDataset")}
            </button>
            <button
              type="button"
              onClick={() => addSource("pool")}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-all"
              style={{ ...outlineButtonStyle, fontSize: "var(--text-sm)" }}
            >
              <Layers size={14} />
              {t("designWorkflows.builder.datos.addPool")}
            </button>
          </div>
        </div>

        {data.fuentes.length === 0 ? (
          <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)", lineHeight: 1.5 }}>
            {t("designWorkflows.builder.datos.emptySources")}
          </p>
        ) : (
          data.fuentes.map((fuente, i) => (
            <div
              key={i}
              className="rounded-lg p-4 flex flex-col gap-3"
              style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
            >
              <div className="flex items-center justify-between gap-3">
                <span
                  className="inline-flex items-center gap-2"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "var(--text-xs)",
                    color: "var(--ink-primary)",
                  }}
                >
                  {fuente.tipo === "dataset" ? <Database size={14} /> : <Layers size={14} />}
                  {fuente.tipo === "dataset"
                    ? t("designWorkflows.builder.datos.datasetN", { n: i + 1 })
                    : t("designWorkflows.builder.datos.poolN", { n: i + 1 })}
                </span>
                <button
                  type="button"
                  onClick={() => removeSource(i)}
                  aria-label={t("designWorkflows.builder.datos.removeSourceAria")}
                  className="rounded-md p-1"
                  style={{ color: "var(--ink-dim)" }}
                >
                  <X size={14} />
                </button>
              </div>

              {fuente.tipo === "pool" ? (
                <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)", lineHeight: 1.5 }}>
                  {t("designWorkflows.builder.datos.poolNote")}
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Eyebrow>{t("designWorkflows.builder.datos.pathEyebrow")}</Eyebrow>
                    <input
                      type="text"
                      value={fuente.path ?? ""}
                      placeholder={t("designWorkflows.builder.datos.pathPlaceholder")}
                      onChange={(ev) => patchSource(i, { path: ev.target.value })}
                      className="w-full rounded-lg px-3 py-2 outline-none"
                      style={inputStyle}
                    />
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    <Eyebrow>fidelity_label</Eyebrow>
                    <select
                      value={fuente.fidelity_label}
                      onChange={(ev) => patchSource(i, { fidelity_label: ev.target.value })}
                      className="rounded-md px-2 py-1.5 outline-none"
                      style={{
                        ...selectStyle,
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "var(--text-xs)",
                      }}
                    >
                      {fidelityOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Section title={t("designWorkflows.builder.datos.mappingTitle")}>
                    <div className="flex flex-col gap-3">
                      <p
                        style={{
                          fontSize: "var(--text-sm)",
                          color: "var(--ink-muted)",
                          lineHeight: 1.5,
                        }}
                      >
                        {t("designWorkflows.builder.datos.mappingHelp")}
                      </p>
                      {modelSpec == null ? (
                        <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-dim)" }}>
                          {t("designWorkflows.builder.datos.mappingNeedsModel")}
                        </p>
                      ) : (
                        <>
                          <Eyebrow>θ</Eyebrow>
                          {modelSpec.theta_vars.map((v) => (
                            <div key={v.nombre} className="flex items-center gap-3 flex-wrap">
                              <span
                                className="min-w-[112px]"
                                style={{
                                  fontFamily: "var(--quasar-font-mono)",
                                  fontSize: "var(--text-xs)",
                                  color: "var(--ink-primary)",
                                }}
                              >
                                {v.nombre}
                              </span>
                              <input
                                type="text"
                                value={fuente.mapeo.theta?.[v.nombre] ?? ""}
                                placeholder={v.nombre}
                                onChange={(ev) =>
                                  patchSource(i, {
                                    mapeo: {
                                      ...fuente.mapeo,
                                      theta: patchMapping(
                                        fuente.mapeo.theta,
                                        v.nombre,
                                        ev.target.value,
                                      ),
                                    },
                                  })
                                }
                                className="w-48 rounded-md px-2 py-1.5 outline-none"
                                style={inputStyle}
                              />
                            </div>
                          ))}
                          <Eyebrow>QoIs</Eyebrow>
                          {modelSpec.qois.map((q) => (
                            <div key={q.nombre} className="flex items-center gap-3 flex-wrap">
                              <span
                                className="min-w-[112px]"
                                style={{
                                  fontFamily: "var(--quasar-font-mono)",
                                  fontSize: "var(--text-xs)",
                                  color: "var(--ink-primary)",
                                }}
                              >
                                {q.nombre}
                              </span>
                              <input
                                type="text"
                                value={fuente.mapeo.qois?.[q.nombre] ?? ""}
                                placeholder={q.nombre}
                                onChange={(ev) =>
                                  patchSource(i, {
                                    mapeo: {
                                      ...fuente.mapeo,
                                      qois: patchMapping(
                                        fuente.mapeo.qois,
                                        q.nombre,
                                        ev.target.value,
                                      ),
                                    },
                                  })
                                }
                                className="w-48 rounded-md px-2 py-1.5 outline-none"
                                style={inputStyle}
                              />
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </Section>
                </>
              )}
            </div>
          ))
        )}
      </div>

      {/* Política fuera de envelope */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.datos.envelopeEyebrow")}</Eyebrow>
        <div className="flex items-center gap-3 flex-wrap">
          <SegmentedToggle
            value={data.politica.fuera_de_envelope}
            options={[
              { value: "etiquetar", label: "etiquetar" },
              { value: "excluir", label: "excluir" },
            ]}
            onChange={(v) =>
              onChange({ ...data, politica: { ...data.politica, fuera_de_envelope: v } })
            }
          />
          <span
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "var(--text-sm)",
              color: "var(--ink-muted)",
              lineHeight: 1.5,
            }}
          >
            {data.politica.fuera_de_envelope === "etiquetar"
              ? t("designWorkflows.builder.datos.etiquetarHelp")
              : t("designWorkflows.builder.datos.excluirHelp")}
          </span>
        </div>
      </div>
    </div>
  );
}
