// Contrato del reporte compartido por los modelos Phy.
//
// Espejo de `backend/app/services/phy_models/phy_report.py`: el MISMO modelo que
// genera el HTML descargable, para que in-page y descarga nunca diverjan. Las
// secciones son tipadas por `kind` — el componente recorre la lista, no posiciones
// fijas, así que un modelo nuevo (Phy-RP, Phy-AC, …) reusa el renderizador entero
// aportando sólo qué secciones construye su backend.
//
// Extraído de `lib/phycc.ts` (retirado en 08-16) al añadir el reporte de Phy-RP, igual que
// `phy-trace/1.0` con el árbol del optimizador.

export interface PhyReportRow {
  label: string;
  value: string;
}

/**
 * Especificación Plotly emitida por `<modelo>_figures` (data + layout, JSON puro).
 * Los colores vienen como `var(--token)`: Plotly no resuelve CSS vars, así que el
 * componente los sustituye leyéndolos del DOM antes de montar la figura.
 */
export interface PhyPlotSpec {
  data: Array<Record<string, unknown>>;
  layout: Record<string, unknown>;
}

export type PhyReportSection = {
  id: string;
  index: number;
  title: string;
  subtitle?: string;
  note?: string;
} & (
  | { kind: "table"; rows: PhyReportRow[] }
  | { kind: "tables"; tables: Array<{ caption: string; note?: string; rows: PhyReportRow[] }> }
  | { kind: "plot"; figure: PhyPlotSpec; rows?: PhyReportRow[] }
  | { kind: "plots"; plots: Array<{ id: string; title: string; caption: string; figure: PhyPlotSpec }> }
  | {
      kind: "structural";
      feasible: boolean;
      verdict: string;
      rows: PhyReportRow[];
      constraints: Array<{ label: string; value: number; satisfied: boolean }>;
      constraints_caption: string;
      warnings: string[];
      figure: PhyPlotSpec | null;
    }
  | { kind: "code"; language: string; code: string }
  | { kind: "files"; files: Array<{ kind: string; path: string }> }
  | { kind: "grid"; columns: string[]; rows: string[][] }
);

export interface PhyReportModel {
  report_version: string;
  language: string;
  run_id: string | null;
  title: string;
  product: string;
  generated_at: string;
  verdict: { feasible: boolean; label: string };
  honesty: { label: string; note: string };
  fidelity: { level: string | null; degraded: boolean };
  sections: PhyReportSection[];
}
