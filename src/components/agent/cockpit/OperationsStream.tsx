"use client";

import type { StreamEntry } from "../AgentPage";

// Stub de composición (Task 1) — el timeline en vivo llega en Task 3.
export function OperationsStream({ entries }: { entries: StreamEntry[] }) {
  if (entries.length === 0) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          textAlign: "center",
          gap: "8px",
          color: "var(--ink-muted)",
        }}
      >
        <div style={{ fontFamily: "var(--quasar-font-display)", fontSize: "16px", fontWeight: 600, color: "var(--ink-primary)" }}>
          Ningún agente activo
        </div>
        <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", maxWidth: 360, lineHeight: 1.5 }}>
          Describe tu objetivo y QUO armará un plan con el copiloto de diseño. Verás aquí cada tool call, el plan a confirmar y el veredicto del verificador.
        </div>
      </div>
    );
  }
  return null;
}

export default OperationsStream;
