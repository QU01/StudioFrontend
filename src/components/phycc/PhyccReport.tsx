"use client";

// PhyccReport (todo 05-09) — el reporte de diseño de Phy-CC DENTRO de la vista,
// en inglés y con el diseño de Studio.
//
// El renderizador ya no vive aquí: es genérico y está en
// `components/phy/PhyReport.tsx`. Se extrajo al añadir el reporte de Phy-RP,
// porque el contrato de secciones (`kind`) es idéntico para todos los modelos Phy
// — igual que `phy-trace/1.0` hizo con el árbol del optimizador. Lo único
// específico de Phy-CC que queda es de dónde se carga su modelo.
//
// El envoltorio conserva la API original (`<PhyccReport runId=… />`) para no tocar
// PhyccView.

import { useCallback } from "react";
import { getPhyccReport } from "@/lib/phycc";
import PhyReport from "../phy/PhyReport";

export function PhyccReport({ runId }: { runId: string }) {
  const loadModel = useCallback(() => getPhyccReport(runId), [runId]);
  return <PhyReport loadModel={loadModel} />;
}

export default PhyccReport;
