"use client";

// JacobianMatrix (02-UI-SPEC Screen 7, RQ-2.3-2) — matriz ∂QoI/∂θ. SOLO se
// renderiza cuando la estrategia fue por gradiente (result.jacobian presente).
// Heading + subtitle con copys EXACTOS del contrato. Matriz mono con heat-tint
// por magnitud en escala cyan. Números SIEMPRE JetBrains Mono. Solo texto
// escapado (T-02-34). Colores solo vía variables CSS.

interface JacobianMatrixProps {
  /** Matriz [n_qoi][n_theta] de ∂QoI/∂θ. */
  jacobian: number[][];
  qoiNames: string[];
  thetaNames: string[];
}

function fmt(v: number): string {
  if (!Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e4)) return v.toExponential(2);
  return v.toFixed(4);
}

export function JacobianMatrix({ jacobian, qoiNames, thetaNames }: JacobianMatrixProps) {
  // Máximo absoluto para normalizar la intensidad del heat-tint.
  let maxAbs = 0;
  for (const row of jacobian) {
    for (const v of row) {
      if (Number.isFinite(v)) maxAbs = Math.max(maxAbs, Math.abs(v));
    }
  }
  const tint = (v: number): string => {
    if (maxAbs === 0 || !Number.isFinite(v)) return "transparent";
    const a = Math.min(0.85, (Math.abs(v) / maxAbs) * 0.85);
    // Escala cyan (--cyan 92,200,232) con alpha por magnitud.
    return `rgba(92,200,232,${a.toFixed(3)})`;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "20px",
            fontWeight: 600,
            color: "var(--ink-primary)",
          }}
        >
          Sensibilidad (Jacobiano)
        </h3>
        <p style={{ fontSize: "14px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
          ∂QoI/∂θ en el candidato seleccionado (estrategia por gradiente).
        </p>
      </div>

      <div
        className="rounded-lg overflow-auto"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th
                style={{
                  ...headStyle,
                  textAlign: "left",
                  position: "sticky",
                  left: 0,
                  background: "var(--surface-2)",
                }}
              >
                ∂ / ∂θ
              </th>
              {thetaNames.map((t) => (
                <th key={t} style={{ ...headStyle, textAlign: "right" }}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {jacobian.map((row, i) => (
              <tr key={qoiNames[i] ?? i}>
                <td
                  style={{
                    ...cellStyle,
                    textAlign: "left",
                    color: "var(--ink-primary)",
                    position: "sticky",
                    left: 0,
                    background: "var(--surface-2)",
                  }}
                >
                  {qoiNames[i] ?? `qoi_${i}`}
                </td>
                {row.map((v, j) => (
                  <td
                    key={j}
                    style={{
                      ...cellStyle,
                      textAlign: "right",
                      background: tint(v),
                      color: "var(--ink-primary)",
                    }}
                  >
                    {fmt(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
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
  padding: "6px 12px",
  borderTop: "1px solid rgba(255,255,255,0.04)",
  whiteSpace: "nowrap",
};
