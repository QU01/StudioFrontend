// Modelo puro de la vista Sistemas (fase 17). La Tarea 2 de 17-02 añade las funciones.

/** Resumen de un veredicto que el catálogo cachea por versión y campaña. */
export type VerdictSummary = {
  firstNotGreen: string | null;
  hasCampaign: boolean;
  aprobable: boolean;
};
