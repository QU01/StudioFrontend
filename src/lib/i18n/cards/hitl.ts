// Fragmento del diccionario: tarjetas del stream del Agente, grupo «hitl» (2026-09-29).
// `hitlEn` es la fuente (inglés, `as const`); `hitlEs` debe tener EXACTAMENTE la misma forma
// (lo exige `Widen`), así que una clave que falte o sobre es un error de `tsc`.
// Se monta en `en.ts` / `es.ts` como `cards.hitl` → claves `cards.hitl.<clave>`.

import type { Widen } from "../en";

export const hitlEn = {
  title: "Confirmation required",
  approve: "Approve",
  reject: "Reject",
  runCommand: "Run command",
  rejectCommand: "Reject command",
  recommendCandidate: "Recommend candidate",
  researchWarning:
    "Switching to research mode: overrides are audited and taint the provenance of runs. Continue?",
  inertBadge: "INERT until gate + verification",
  residualHint: "Agent proposal — INERT until it passes the quality gate and independent verification",
  commandSubtitle:
    "The agent wants to run a command in this chat's workspace. Review the full file and the diff before approving.",
  commandFileLabel: "File to run (full)",
  commandInlineLabel: "Inline code (-c)",
  commandLabel: "Command",
  directoryLabel: "Directory",
  mcpCallSubtitle:
    "External MCP tool: review the server name and the arguments before approving. Quasar does not control what that server does with them.",
  payloadUnavailable:
    "The content of this command could not be read. Approving without the file in view would be signing blind.",
  noFileInCommand:
    "This command carries no workspace file to review: it runs as is. Read the full command line before approving.",
  budgetLabel: "Budget",
  budgetUnit: "{n} evaluations",
  verdictApprovedBadge: "verdict approved",
  requiresApprovedVerdict:
    "Requires an approved verdict from the verifier before recommending the candidate.",
  verdict: {
    label: "Verdict — verification_agent",
    approved: "APPROVED",
    blocked: "BLOCKED",
    approvedLine: "Approved — verification_agent · run",
    blockedLine: "Blocked · run",
    blockedMotivo: "verification blocked",
  },
  rejection: {
    nextStep: "Next step",
  },
} as const;

export const hitlEs: Widen<typeof hitlEn> = {
  title: "Confirmación requerida",
  approve: "Aprobar",
  reject: "Rechazar",
  runCommand: "Ejecutar comando",
  rejectCommand: "Rechazar comando",
  recommendCandidate: "Recomendar candidato",
  researchWarning:
    "Cambiar a modo research: los overrides quedan auditados y tiñen la procedencia de las corridas. ¿Continuar?",
  inertBadge: "INERTE hasta gate + verificación",
  residualHint: "Propuesta del agente — INERTE hasta pasar quality gate y verificación independiente",
  commandSubtitle:
    "El agente quiere ejecutar un comando en el workspace de este chat. Revisa el archivo completo y el diff antes de aprobar.",
  commandFileLabel: "Archivo a ejecutar (completo)",
  commandInlineLabel: "Código inline (-c)",
  commandLabel: "Comando",
  directoryLabel: "Directorio",
  mcpCallSubtitle:
    "Herramienta externa MCP: revisa el nombre del servidor y los argumentos antes de aprobar. Quasar no controla lo que ese servidor hace con ellos.",
  payloadUnavailable:
    "No se pudo leer el contenido de este comando. Sin el archivo a la vista, aprobar sería firmar a ciegas.",
  noFileInCommand:
    "Este comando no lleva ningún archivo del workspace a revisar: se ejecuta tal cual. Lee la línea de comando completa antes de aprobar.",
  budgetLabel: "Presupuesto",
  budgetUnit: "{n} evaluaciones",
  verdictApprovedBadge: "veredicto aprobado",
  requiresApprovedVerdict:
    "Requiere un veredicto aprobado del verificador antes de recomendar el candidato.",
  verdict: {
    label: "Veredicto — verification_agent",
    approved: "APROBADO",
    blocked: "BLOQUEADO",
    approvedLine: "Aprobado — verification_agent · run",
    blockedLine: "Bloqueado · run",
    blockedMotivo: "verificación bloqueada",
  },
  rejection: {
    nextStep: "Siguiente paso",
  },
};
