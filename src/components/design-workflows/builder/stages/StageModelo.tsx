"use client";

// Etapa 1 · Modelo — picker del registro de Modelos de Dominio (ancla de la
// campaña) + resumen de solo lectura del spec elegido: θ con bounds y unidades,
// QoIs, restricciones graduadas y escalera de fidelidad con costos.
// CTA outline "Crear modelo nuevo" → onNavigate?.("domain-models").

import { Loader2, Plus } from "lucide-react";
import type { DomainModelGroup, DomainModelSpec } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import { Eyebrow, cardStyle, outlineButtonStyle, selectStyle } from "../bits/controls";
import { FidelityLadder } from "../bits/FidelityLadder";

interface StageModeloProps {
  models: DomainModelGroup[];
  loadingModels: boolean;
  modelRef: string;
  onModelRef: (ref: string) => void;
  modelSpec: DomainModelSpec | null;
  loadingSpec: boolean;
  onNavigate?: (view: string) => void;
}

export function StageModelo({
  models,
  loadingModels,
  modelRef,
  onModelRef,
  modelSpec,
  loadingSpec,
  onNavigate,
}: StageModeloProps) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4">
      {/* Picker del registro */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <Eyebrow>{t("designWorkflows.builder.modelo.anchorEyebrow")}</Eyebrow>
        {loadingModels ? (
          <div
            className="flex items-center gap-2"
            style={{ color: "var(--ink-muted)", fontSize: "var(--text-sm)" }}
          >
            <Loader2 size={16} className="animate-spin" />
            {t("designWorkflows.builder.modelo.loadingRegistry")}
          </div>
        ) : models.length === 0 ? (
          <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)", lineHeight: 1.5 }}>
            {t("designWorkflows.builder.modelo.emptyRegistry")}
          </p>
        ) : (
          <select
            value={modelRef}
            onChange={(ev) => onModelRef(ev.target.value)}
            className="w-full rounded-lg px-3 py-2 outline-none"
            style={{
              ...selectStyle,
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "var(--text-xs)",
            }}
          >
            <option value="">{t("designWorkflows.builder.modelo.selectPlaceholder")}</option>
            {models.flatMap((m) =>
              m.versions.map((v) => (
                <option key={`${m.name}@${v.version}`} value={`${m.name}@${v.version}`}>
                  {`${m.name}@${v.version}`}
                </option>
              )),
            )}
          </select>
        )}
        <button
          type="button"
          onClick={() => onNavigate?.("domain-models")}
          className="self-start inline-flex items-center gap-2 rounded-lg px-3 py-1.5 transition-all"
          style={{ ...outlineButtonStyle, fontSize: "var(--text-sm)" }}
        >
          <Plus size={14} />
          {t("designWorkflows.builder.modelo.createNew")}
        </button>
      </div>

      {loadingSpec && (
        <div
          className="flex items-center gap-2"
          style={{ color: "var(--ink-muted)", fontSize: "var(--text-sm)" }}
        >
          <Loader2 size={16} className="animate-spin" />
          {t("designWorkflows.builder.modelo.loadingSpec")}
        </div>
      )}

      {modelSpec && !loadingSpec && (
        <>
          {/* θ con bounds y unidades */}
          <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
            <Eyebrow>{t("designWorkflows.builder.modelo.thetaEyebrow")}</Eyebrow>
            <div className="flex flex-col gap-1.5">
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
                    {v.unidad && v.unidad !== "-" ? (
                      <span style={{ color: "var(--ink-dim)" }}> {v.unidad}</span>
                    ) : null}
                  </span>
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "var(--text-xs)",
                      color: "var(--ink-muted)",
                    }}
                  >
                    [{v.min}, {v.max}]
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* QoIs */}
          <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
            <Eyebrow>{t("designWorkflows.builder.modelo.qoisEyebrow")}</Eyebrow>
            <div className="flex flex-wrap gap-2">
              {modelSpec.qois.map((q) => (
                <span
                  key={q.nombre}
                  className="inline-flex items-center gap-2 rounded-md px-3 py-1.5"
                  style={{
                    background: "var(--surface-3)",
                    border: "1px solid rgba(255,255,255,0.06)",
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "var(--text-xs)",
                    color: "var(--ink-primary)",
                  }}
                >
                  {q.nombre}
                  {q.unidad ? <span style={{ color: "var(--ink-dim)" }}>{q.unidad}</span> : null}
                  {q.transform === "log" ? (
                    <span style={{ color: "var(--ink-dim)" }}>log</span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>

          {/* Restricciones graduadas */}
          <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
            <Eyebrow>{t("designWorkflows.builder.modelo.constraintsEyebrow")}</Eyebrow>
            {modelSpec.constraints.length === 0 ? (
              <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
                {t("designWorkflows.builder.modelo.noConstraints")}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {modelSpec.constraints.map((c) => (
                  <div key={c.nombre} className="flex items-baseline gap-3 flex-wrap">
                    <span
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "var(--text-xs)",
                        color: "var(--ink-primary)",
                      }}
                    >
                      {c.nombre}
                    </span>
                    {c.descripcion ? (
                      <span
                        style={{
                          fontFamily: "var(--quasar-font-sans)",
                          fontSize: "var(--text-sm)",
                          color: "var(--ink-muted)",
                        }}
                      >
                        {c.descripcion}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Escalera de fidelidad */}
          <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
            <Eyebrow>{t("designWorkflows.builder.modelo.ladderEyebrow")}</Eyebrow>
            <FidelityLadder ladder={modelSpec.fidelity_ladder} />
          </div>
        </>
      )}
    </div>
  );
}
