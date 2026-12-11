"use client";

// CampaignResultCards — cards F2 del resultado terminal de una campaña de
// diseño: convergencia, escalera de fidelidad, origen de σ_cal, fuentes de
// datos y artefacto del surrogate. Se renderizan ARRIBA del DesignRunDetail
// reutilizado tal cual.
//
// Los campos F1/F2 del result AÚN no existen en el tipo DesignRunResult de
// lib/designers.ts (que NO se modifica): se tipan LOCALMENTE aquí y se leen
// con narrowing estricto (unknown → guards), sin `any`. Campo ausente o con
// shape inesperado → la card correspondiente simplemente no se pinta (o
// muestra su nota dim), nunca revienta.

import type { CSSProperties, ReactNode } from "react";
import type { DesignRunResult } from "@/lib/designers";
import { useT } from "@/lib/i18n";
import { SimulationLevelsCard, readSimulation } from "./SimulationLevelsCard";

// ── Tipos LOCALES de los extras F1/F2 del result ──────────────────────────────

export interface SurrogateArtifactInfo {
  path: string | null;
  reason?: string;
  backend?: string;
}

export interface DataSourceRow {
  tipo: string;
  path?: string;
  fingerprint: string;
  filas_utiles: number;
  filas_descartadas: number;
  filas_fuera_envelope: number;
  fidelity_label: string;
}

export interface FidelityScheduleReport {
  mode: string;
  init_level: string;
  verify_level: string;
  cheap_evals: number;
  front_cheap: number;
  verified: number;
  pairs: number;
  truncated: boolean;
  reason?: string;
}

export interface SigmaCalSource {
  source: "staircase_pairs" | "simulation_pairs" | "calibration_ref" | "none";
  n_pairs?: number;
  /** Nivel CFD/FEM de los pares (simulation_pairs, fase 30). */
  level?: string;
  /** Peldaño usado por QoI (staircase_pairs) — se pinta mono. */
  stages?: Record<string, unknown>;
  ref?: string;
  stage?: string | number;
  reason?: string;
}

export interface CampaignResultExtras {
  converged: boolean | null;
  convergenceReason: string | null;
  surrogateArtifact: SurrogateArtifactInfo | null;
  dataSources: DataSourceRow[];
  scheduleReport: FidelityScheduleReport | null;
  sigmaCalSource: SigmaCalSource | null;
}

// ── Narrowing (unknown → shapes locales), sin `any` ───────────────────────────

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
}

function asString(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Lee los extras F1/F2 del result con narrowing — la única costura con el tipo viejo. */
export function readCampaignExtras(result: DesignRunResult): CampaignResultExtras {
  const raw = result as unknown as Record<string, unknown>;

  const converged = typeof raw.converged === "boolean" ? raw.converged : null;
  const convergenceReason = asString(raw.convergence_reason);

  let surrogateArtifact: SurrogateArtifactInfo | null = null;
  const sa = asRecord(raw.surrogate_artifact);
  if (sa) {
    surrogateArtifact = {
      path: asString(sa.path),
      reason: asString(sa.reason) ?? undefined,
      backend: asString(sa.backend) ?? undefined,
    };
  }

  const dataSources: DataSourceRow[] = [];
  if (Array.isArray(raw.data_sources)) {
    for (const item of raw.data_sources) {
      const rec = asRecord(item);
      if (!rec) continue;
      dataSources.push({
        tipo: asString(rec.tipo) ?? "—",
        path: asString(rec.path) ?? undefined,
        fingerprint: asString(rec.fingerprint) ?? "",
        filas_utiles: asNumber(rec.filas_utiles) ?? 0,
        filas_descartadas: asNumber(rec.filas_descartadas) ?? 0,
        filas_fuera_envelope: asNumber(rec.filas_fuera_envelope) ?? 0,
        fidelity_label: asString(rec.fidelity_label) ?? "—",
      });
    }
  }

  let scheduleReport: FidelityScheduleReport | null = null;
  const fsr = asRecord(raw.fidelity_schedule_report);
  if (fsr) {
    scheduleReport = {
      mode: asString(fsr.mode) ?? "—",
      init_level: asString(fsr.init_level) ?? "—",
      verify_level: asString(fsr.verify_level) ?? "—",
      cheap_evals: asNumber(fsr.cheap_evals) ?? 0,
      front_cheap: asNumber(fsr.front_cheap) ?? 0,
      verified: asNumber(fsr.verified) ?? 0,
      pairs: asNumber(fsr.pairs) ?? 0,
      truncated: fsr.truncated === true,
      reason: asString(fsr.reason) ?? undefined,
    };
  }

  let sigmaCalSource: SigmaCalSource | null = null;
  const scs = asRecord(raw.sigma_cal_source);
  if (scs) {
    const src = asString(scs.source);
    if (src === "staircase_pairs" || src === "simulation_pairs" || src === "calibration_ref" || src === "none") {
      sigmaCalSource = {
        source: src,
        n_pairs: asNumber(scs.n_pairs) ?? undefined,
        level: asString(scs.level) ?? undefined,
        stages: asRecord(scs.stages) ?? undefined,
        ref: asString(scs.ref) ?? undefined,
        stage: asString(scs.stage) ?? asNumber(scs.stage) ?? undefined,
        reason: asString(scs.reason) ?? undefined,
      };
    }
  }

  return { converged, convergenceReason, surrogateArtifact, dataSources, scheduleReport, sigmaCalSource };
}

// ── Shell compartido de card + primitivas de texto ────────────────────────────

function Card({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <div
      className="rounded-lg p-4 flex flex-col gap-2"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "11px",
          textTransform: "uppercase",
          letterSpacing: "0.15em",
          color: "var(--ink-dim)",
        }}
      >
        {eyebrow}
      </span>
      {children}
    </div>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{children}</p>;
}

function DimNote({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: "13px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{children}</p>;
}

// ── Cards ─────────────────────────────────────────────────────────────────────

function ConvergenceCard({
  converged,
  reason,
  truncatedByTime,
  truncatedByUser,
}: {
  converged: boolean | null;
  reason: string | null;
  truncatedByTime: boolean;
  truncatedByUser: boolean;
}) {
  const t = useT();
  return (
    <Card eyebrow={t("designWorkflows.run.cards.convergenceEyebrow")}>
      {converged === true ? (
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="inline-flex items-center rounded-full px-3 py-1"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--success)",
              background: "rgba(34,197,94,0.12)",
              border: "1px solid rgba(34,197,94,0.35)",
            }}
          >
            {t("designWorkflows.run.cards.converged")}
          </span>
          {reason ? (
            <span style={{ fontSize: "13px", color: "var(--ink-muted)" }}>{reason}</span>
          ) : null}
        </div>
      ) : reason ? (
        <Body>{t("designWorkflows.run.cards.noConvergence", { reason })}</Body>
      ) : (
        <DimNote>{t("designWorkflows.run.cards.notDeclared")}</DimNote>
      )}
      {truncatedByTime && (
        <Body>{t("designWorkflows.run.cards.truncatedByTime")}</Body>
      )}
      {truncatedByUser && <Body>{t("designWorkflows.run.cards.truncatedByUser")}</Body>}
    </Card>
  );
}

function ScheduleReportCard({ report }: { report: FidelityScheduleReport }) {
  const t = useT();
  return (
    <Card eyebrow={t("designWorkflows.run.cards.ladderEyebrow")}>
      <Body>
        {t("designWorkflows.run.cards.ladderSummary", {
          init: report.init_level,
          verify: report.verify_level,
          cheap: report.cheap_evals,
          front: report.front_cheap,
          verified: report.verified,
        })}
      </Body>
      {report.truncated && (
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="inline-flex items-center rounded-full px-3 py-1"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--warning)",
              background: "rgba(245,158,11,0.12)",
              border: "1px solid rgba(245,158,11,0.35)",
            }}
          >
            {t("designWorkflows.run.cards.ladderTruncated")}
          </span>
          {report.reason ? (
            <span style={{ fontSize: "13px", color: "var(--ink-muted)" }}>{report.reason}</span>
          ) : null}
        </div>
      )}
    </Card>
  );
}

function SigmaCalCard({ source }: { source: SigmaCalSource }) {
  const t = useT();
  return (
    <Card eyebrow={t("designWorkflows.run.cards.sigmaEyebrow")}>
      {source.source === "staircase_pairs" || source.source === "simulation_pairs" ? (
        <>
          <Body>
            {source.source === "simulation_pairs"
              ? t("designWorkflows.sim.sigmaSimulation", { n: source.n_pairs ?? 0, level: source.level ?? "—" })
              : t("designWorkflows.run.cards.sigmaStaircase", { n: source.n_pairs ?? 0 })}
          </Body>
          {source.stages && Object.keys(source.stages).length > 0 ? (
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {Object.entries(source.stages).map(([qoi, stage]) => (
                <span
                  key={qoi}
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-primary)",
                  }}
                >
                  {qoi}: {String(stage)}
                </span>
              ))}
            </div>
          ) : null}
        </>
      ) : source.source === "calibration_ref" ? (
        <Body>
          {t("designWorkflows.run.cards.sigmaRefPrefix")}{" "}
          <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-primary)" }}>
            {source.ref ?? "—"}
          </span>
          {source.stage != null
            ? t("designWorkflows.run.cards.sigmaRefStage", { stage: String(source.stage) })
            : null}
          .
        </Body>
      ) : (
        <DimNote>
          {source.reason
            ? t("designWorkflows.run.cards.sigmaNoneReason", { reason: source.reason })
            : t("designWorkflows.run.cards.sigmaNone")}
        </DimNote>
      )}
    </Card>
  );
}

function DataSourcesCard({ rows }: { rows: DataSourceRow[] }) {
  const t = useT();
  const th: CSSProperties = {
    fontFamily: "var(--quasar-font-mono)",
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.1em",
    color: "var(--ink-dim)",
    textAlign: "left",
    padding: "6px 12px 6px 0",
    borderBottom: "1px solid rgba(255,255,255,0.06)",
    whiteSpace: "nowrap",
  };
  const td: CSSProperties = {
    fontSize: "13px",
    color: "var(--ink-muted)",
    padding: "6px 12px 6px 0",
    borderBottom: "1px solid rgba(255,255,255,0.04)",
    whiteSpace: "nowrap",
  };
  return (
    <Card eyebrow={t("designWorkflows.run.cards.dataSourcesEyebrow")}>
      <div className="overflow-x-auto">
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th style={th}>{t("designWorkflows.run.cards.colType")}</th>
              <th style={th}>{t("designWorkflows.run.cards.colUsefulRows")}</th>
              <th style={th}>{t("designWorkflows.run.cards.colOutsideEnvelope")}</th>
              <th style={th}>{t("designWorkflows.run.cards.colDropped")}</th>
              <th style={th}>{t("designWorkflows.run.cards.colFingerprint")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.fingerprint}-${i}`}>
                <td style={td} title={r.path}>
                  {r.tipo} · {r.fidelity_label}
                </td>
                <td style={td}>{r.filas_utiles}</td>
                <td style={td}>{r.filas_fuera_envelope}</td>
                <td style={td}>{r.filas_descartadas}</td>
                <td
                  style={{ ...td, fontFamily: "var(--quasar-font-mono)", fontSize: "12px" }}
                  title={r.fingerprint}
                >
                  {r.fingerprint ? r.fingerprint.slice(0, 12) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function SurrogateArtifactCard({ artifact }: { artifact: SurrogateArtifactInfo }) {
  const t = useT();
  return (
    <Card eyebrow={t("designWorkflows.run.cards.surrogateEyebrow")}>
      {artifact.path ? (
        <>
          <Body>
            {artifact.backend
              ? t("designWorkflows.run.cards.surrogatePersistedBackend", {
                  backend: artifact.backend,
                })
              : t("designWorkflows.run.cards.surrogatePersisted")}
          </Body>
          <span
            title={artifact.path}
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-primary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {artifact.path}
          </span>
        </>
      ) : (
        <DimNote>
          {artifact.reason
            ? t("designWorkflows.run.cards.surrogateNotPersistedReason", {
                reason: artifact.reason,
              })
            : t("designWorkflows.run.cards.surrogateNotPersisted")}
        </DimNote>
      )}
    </Card>
  );
}

// ── Composición ───────────────────────────────────────────────────────────────

interface CampaignResultCardsProps {
  result: DesignRunResult;
}

export function CampaignResultCards({ result }: CampaignResultCardsProps) {
  const extras = readCampaignExtras(result);
  const simulation = readSimulation(result);
  const showConvergence =
    extras.converged != null ||
    extras.convergenceReason != null ||
    result.truncated_by_time ||
    result.truncated_by_user;

  return (
    <div className="flex flex-col gap-3">
      {showConvergence && (
        <ConvergenceCard
          converged={extras.converged}
          reason={extras.convergenceReason}
          truncatedByTime={result.truncated_by_time === true}
          truncatedByUser={result.truncated_by_user === true}
        />
      )}
      {extras.scheduleReport && <ScheduleReportCard report={extras.scheduleReport} />}
      {simulation && <SimulationLevelsCard report={simulation} />}
      {extras.sigmaCalSource && <SigmaCalCard source={extras.sigmaCalSource} />}
      {extras.dataSources.length > 0 && <DataSourcesCard rows={extras.dataSources} />}
      {extras.surrogateArtifact && (
        <SurrogateArtifactCard artifact={extras.surrogateArtifact} />
      )}
    </div>
  );
}
