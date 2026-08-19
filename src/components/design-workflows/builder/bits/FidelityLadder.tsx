"use client";

// FidelityLadder — pinta la escalera de fidelidad del Modelo de Dominio como
// lista vertical de peldaños con badge de costo (barato/caro) y marcas de rol:
// qué nivel ENTRENA el surrogate y cuál VERIFICA candidatos (plan staircase).

import type { FidelityLevel } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";

interface FidelityLadderProps {
  ladder: FidelityLevel[];
  /** Nombre del nivel que entrena (fixed level o init_level del staircase). */
  trainLevel?: string | null;
  /** Nombre del nivel que verifica (verify_level del staircase). */
  verifyLevel?: string | null;
}

function CostBadge({ costo }: { costo: "barato" | "caro" }) {
  const cheap = costo === "barato";
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: 11,
        textTransform: "uppercase",
        letterSpacing: "0.12em",
        background: cheap ? "rgba(34,197,94,0.1)" : "rgba(245,158,11,0.1)",
        border: cheap ? "1px solid rgba(34,197,94,0.35)" : "1px solid rgba(245,158,11,0.35)",
        color: cheap ? "var(--success)" : "var(--warning)",
      }}
    >
      {costo}
    </span>
  );
}

function RoleTag({ label }: { label: string }) {
  return (
    <span
      className="inline-flex items-center rounded-md px-2 py-0.5"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: 11,
        background: "rgba(58,160,255,0.1)",
        border: "1px solid var(--electric)",
        color: "var(--electric)",
      }}
    >
      {label}
    </span>
  );
}

export function FidelityLadder({ ladder, trainLevel, verifyLevel }: FidelityLadderProps) {
  const t = useT();
  if (ladder.length === 0) {
    return (
      <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
        {t("designWorkflows.builder.bits.ladderEmpty")}
      </p>
    );
  }
  return (
    <ol className="flex flex-col gap-1.5">
      {ladder.map((level, i) => {
        const trains = trainLevel != null && level.nombre === trainLevel;
        const verifies = verifyLevel != null && level.nombre === verifyLevel;
        return (
          <li
            key={level.nombre}
            className="flex items-center gap-3 rounded-md px-3 py-2 flex-wrap"
            style={{
              background: trains || verifies ? "var(--surface-3)" : "var(--surface-2)",
              border:
                trains || verifies
                  ? "1px solid rgba(58,160,255,0.35)"
                  : "1px solid rgba(255,255,255,0.06)",
            }}
          >
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-xs)",
                color: "var(--ink-dim)",
              }}
            >
              {i + 1}
            </span>
            <span
              className="min-w-0 flex-1 truncate"
              title={level.descripcion}
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-xs)",
                color: "var(--ink-primary)",
              }}
            >
              {level.nombre}
            </span>
            <CostBadge costo={level.costo} />
            {trains && <RoleTag label={t("designWorkflows.builder.bits.trains")} />}
            {verifies && <RoleTag label={t("designWorkflows.builder.bits.verifies")} />}
          </li>
        );
      })}
    </ol>
  );
}
