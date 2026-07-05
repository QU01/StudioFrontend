"use client";

// CandidateTable (02-UI-SPEC Screen 7, D-51/RQ-G-3) — tabla ordenable del frente
// de Pareto verificado. Columnas: θ resumido (mono), QoIs (mono, right-aligned,
// acento cyan), restricciones (dot success/error cumple/viola + valor graduado
// mono), σ CRUDA (label "σ cruda", tooltip EXACTO del contrato), SourceTag.
// Click de fila ↔ selección del scatter sincronizada.
//
// HONESTIDAD (RQ-G-3): σ SIEMPRE "σ cruda (sin calibrar)". Las palabras vetadas
// del contrato (ver 02-UI-SPEC Copywriting) NO aparecen en ninguna superficie —
// la costura de Fase 3 no se finge. Números SIEMPRE JetBrains Mono. Solo texto
// escapado (T-02-34). Colores solo vía variables CSS.

import { useMemo, useState } from "react";
import { ArrowUpDown } from "lucide-react";
import type { ParetoCandidate } from "@/lib/designers";
import { SourceTag } from "./SourceTag";

interface CandidateTableProps {
  candidates: ParetoCandidate[];
  qoiNames: string[];
  selectedIndex: number | null;
  onSelect: (index: number) => void;
}

// Tooltip EXACTO del contrato (σ cruda).
const SIGMA_TOOLTIP =
  "La calibración de incertidumbre llega en una fase posterior. Trata σ como indicativa, no como garantía.";

type SortKey = { kind: "qoi" | "sigma"; name?: string } | null;

function qoiValue(c: ParetoCandidate, name: string): number {
  const v = c[name];
  return typeof v === "number" ? v : NaN;
}

function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e4)) return v.toExponential(2);
  return v.toFixed(4);
}

function thetaSummary(theta: number[]): string {
  return `[${theta.map((x) => (Number.isFinite(x) ? x.toFixed(2) : "—")).join(", ")}]`;
}

export function CandidateTable({
  candidates,
  qoiNames,
  selectedIndex,
  onSelect,
}: CandidateTableProps) {
  const [sort, setSort] = useState<SortKey>(null);
  const [asc, setAsc] = useState(true);

  // Mantener el índice original (para sincronizar con el scatter) tras ordenar.
  const rows = useMemo(() => {
    const indexed = candidates.map((c, i) => ({ c, i }));
    if (!sort) return indexed;
    const dir = asc ? 1 : -1;
    return [...indexed].sort((a, b) => {
      const va = sort.kind === "sigma" ? a.c.sigma : qoiValue(a.c, sort.name!);
      const vb = sort.kind === "sigma" ? b.c.sigma : qoiValue(b.c, sort.name!);
      if (Number.isNaN(va)) return 1;
      if (Number.isNaN(vb)) return -1;
      return (va - vb) * dir;
    });
  }, [candidates, sort, asc]);

  const toggleSort = (key: SortKey) => {
    const same =
      sort && key && sort.kind === key.kind && sort.name === key.name;
    if (same) {
      setAsc((a) => !a);
    } else {
      setSort(key);
      setAsc(true);
    }
  };

  if (candidates.length === 0) {
    return (
      <div
        className="rounded-lg p-6 text-center"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <p style={{ fontSize: "14px", color: "var(--ink-muted)" }}>
          Sin candidatos en el frente de Pareto de esta corrida.
        </p>
      </div>
    );
  }

  return (
    <div
      className="rounded-lg overflow-auto"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            <th style={{ ...headStyle, textAlign: "left" }}>θ</th>
            {qoiNames.map((q) => (
              <th key={q} style={{ ...headStyle, textAlign: "right" }}>
                <button
                  type="button"
                  onClick={() => toggleSort({ kind: "qoi", name: q })}
                  className="inline-flex items-center gap-1 ml-auto"
                  style={{ color: "inherit", font: "inherit" }}
                >
                  {q}
                  <ArrowUpDown size={11} style={{ color: "var(--ink-dim)" }} />
                </button>
              </th>
            ))}
            <th style={{ ...headStyle, textAlign: "left" }}>Restricciones</th>
            <th style={{ ...headStyle, textAlign: "right" }} title={SIGMA_TOOLTIP}>
              <button
                type="button"
                onClick={() => toggleSort({ kind: "sigma" })}
                className="inline-flex items-center gap-1 ml-auto"
                style={{ color: "inherit", font: "inherit" }}
              >
                σ cruda (sin calibrar)
                <ArrowUpDown size={11} style={{ color: "var(--ink-dim)" }} />
              </button>
            </th>
            <th style={{ ...headStyle, textAlign: "left" }}>Fuente</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ c, i }) => {
            const selected = i === selectedIndex;
            return (
              <tr
                key={i}
                onClick={() => onSelect(i)}
                style={{
                  cursor: "pointer",
                  background: selected ? "rgba(58,160,255,0.1)" : "transparent",
                  boxShadow: selected ? "inset 2px 0 0 var(--electric)" : "none",
                }}
              >
                <td style={{ ...cellStyle, textAlign: "left", color: "var(--ink-muted)" }}>
                  {thetaSummary(c.theta)}
                </td>
                {qoiNames.map((q) => (
                  <td
                    key={q}
                    style={{ ...cellStyle, textAlign: "right", color: "var(--cyan)" }}
                  >
                    {fmtNum(qoiValue(c, q))}
                  </td>
                ))}
                <td style={{ ...cellStyle, textAlign: "left" }}>
                  <ConstraintCells g={c.g} feasible={c.feasible} />
                </td>
                <td style={{ ...cellStyle, textAlign: "right", color: "var(--ink-primary)" }}>
                  σ = {fmtNum(c.sigma)}
                </td>
                <td style={{ ...cellStyle, textAlign: "left" }}>
                  <SourceTag source={c.source} fidelity={c.fidelity} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Restricciones graduadas: dot success/error (cumple/viola) + valor graduado mono.
function ConstraintCells({ g, feasible }: { g: number[]; feasible: boolean }) {
  if (!g || g.length === 0) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Dot ok={feasible} />
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}>
          {feasible ? "factible" : "infactible"}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 flex-wrap">
      {g.map((gi, i) => {
        const ok = !(gi > 0);
        return (
          <span key={i} className="inline-flex items-center gap-1">
            <Dot ok={ok} />
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: ok ? "var(--ink-muted)" : "var(--error)",
              }}
            >
              {fmtNum(gi)}
            </span>
          </span>
        );
      })}
    </span>
  );
}

function Dot({ ok }: { ok: boolean }) {
  return (
    <span
      style={{
        width: 8,
        height: 8,
        borderRadius: "9999px",
        background: ok ? "var(--success)" : "var(--error)",
        display: "inline-block",
        flexShrink: 0,
      }}
    />
  );
}

const headStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  textTransform: "uppercase",
  letterSpacing: "0.12em",
  color: "var(--ink-dim)",
  padding: "8px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  whiteSpace: "nowrap",
};

const cellStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  padding: "8px 12px",
  borderTop: "1px solid rgba(255,255,255,0.04)",
  whiteSpace: "nowrap",
};
