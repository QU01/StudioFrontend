"use client";

// DegradationBanner (02-UI-SPEC Screen 7, D-59) — la degradación NUNCA es
// silenciosa. Banner warning PRIMERO en el detalle, persistente y NO dismissible
// mientras se ve el resultado. Copy EXACTO del contrato:
//   "Corrió a fidelidad {X} porque {Y}."
// Sigue el lenguaje del DeterminismBadge (warning tint). Solo texto escapado
// (T-02-34). Colores solo vía variables CSS.

import { AlertTriangle } from "lucide-react";
import type { DesignDegradation } from "@/lib/designers";

interface DegradationBannerProps {
  degradation: DesignDegradation;
}

export function DegradationBanner({ degradation }: DegradationBannerProps) {
  const fidelity =
    (degradation.fidelity as string | undefined) ??
    (degradation.level as string | undefined) ??
    "un nivel más barato";
  const reason =
    (degradation.reason as string | undefined) ??
    (degradation.motivo as string | undefined) ??
    "el nivel de alta fidelidad no estuvo disponible";

  return (
    <div
      className="flex items-start gap-3 rounded-lg p-4"
      style={{
        background: "rgba(245,158,11,0.12)",
        border: "1px solid rgba(245,158,11,0.35)",
      }}
    >
      <AlertTriangle size={18} style={{ color: "var(--warning)", flexShrink: 0, marginTop: 1 }} />
      <p style={{ fontSize: "14px", color: "var(--ink-primary)", lineHeight: 1.5 }}>
        Corrió a fidelidad {fidelity} porque {reason}.
      </p>
    </div>
  );
}
