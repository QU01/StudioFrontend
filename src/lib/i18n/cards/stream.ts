// Fragmento del diccionario: tarjetas del stream del Agente, grupo «stream» (2026-09-29).
// `streamEn` es la fuente (inglés, `as const`); `streamEs` debe tener EXACTAMENTE la misma forma
// (lo exige `Widen`), así que una clave que falte o sobre es un error de `tsc`.
// Se monta en `en.ts` / `es.ts` como `cards.stream` → claves `cards.stream.<clave>`.

import type { Widen } from "../en";

export const streamEn = {
  connectionLost: "connection lost",
  argsLabel: "Args",
  resultLabel: "Result",
  chartRenderedBelow: "(chart rendered below)",
  generatedWith: "Generated with {model}",
  runTitle: "Run {id}",
  runDone: "Run completed · run",
  runFailed: "Run failed · run",
  runStopped: "Run stopped",
  runLabel: "Run",
  evaluations: "evaluations",
  simPoint: "{level} · point {done}/{total} of the batch (CAD → mesh → solver)",
  simTotals: "{data} with data · {nodata} without data · {hours} h of solver",
  simTotalsCap: "{data} with data · {nodata} without data · {hours} of {cap} h of solver",
  toolErrorPrefix: "The tool",
  toolErrorSuffix: "failed: {message}. The agent will propose how to continue.",
  agentError: "The agent hit an error: {message}",
  filterViewing: "Viewing: {agent}",
  filterClear: "Clear filter",
  emptyTitle: "No active agent",
  emptyBody:
    "Describe your goal and QUO will draft a plan with the design copilot. Here you will see every tool call, the plan to confirm and the verifier's verdict.",
  attachmentCited: "Attachment {id} — cited by the agent",
  thinking: "thinking",
} as const;

export const streamEs: Widen<typeof streamEn> = {
  connectionLost: "conexión perdida",
  argsLabel: "Args",
  resultLabel: "Resultado",
  chartRenderedBelow: "(gráfico renderizado abajo)",
  generatedWith: "Generado con {model}",
  runTitle: "Corrida {id}",
  runDone: "Corrida completada · run",
  runFailed: "Corrida falló · run",
  runStopped: "Corrida detenida",
  runLabel: "Corrida",
  evaluations: "evaluaciones",
  simPoint: "{level} · punto {done}/{total} del lote (CAD → malla → solver)",
  simTotals: "{data} con dato · {nodata} sin dato · {hours} h de solver",
  simTotalsCap: "{data} con dato · {nodata} sin dato · {hours} de {cap} h de solver",
  toolErrorPrefix: "La tool",
  toolErrorSuffix: "falló: {message}. El agente propondrá cómo continuar.",
  agentError: "El agente encontró un error: {message}",
  filterViewing: "Viendo: {agent}",
  filterClear: "Quitar filtro",
  emptyTitle: "Ningún agente activo",
  emptyBody:
    "Describe tu objetivo y QUO armará un plan con el copiloto de diseño. Verás aquí cada tool call, el plan a confirmar y el veredicto del verificador.",
  attachmentCited: "Adjunto {id} — citado por el agente",
  thinking: "pensando",
};
