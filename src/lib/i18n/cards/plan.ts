// Fragmento del diccionario: tarjetas del stream del Agente, grupo «plan» (2026-09-29).
// `planEn` es la fuente (inglés, `as const`); `planEs` debe tener EXACTAMENTE la misma forma
// (lo exige `Widen`), así que una clave que falte o sobre es un error de `tsc`.
// Se monta en `en.ts` / `es.ts` como `cards.plan` → claves `cards.plan.<clave>`.

import type { Widen } from "../en";

export const planEn = {
  // Estado resuelto (card colapsada en el historial)
  planLabel: "Plan",
  confirmed: "Confirmed",
  rejected: "Rejected",
  // Cabecera del estado pendiente
  title: "Plan to confirm",
  pending: "pending",
  questionsUnanswered: "{n}/{total} questions unanswered",
  questionsAnswered: "{total} questions answered",
  // Preguntas del agente
  questionsHeading: "The agent needs you to decide this",
  answerPlaceholder: "Your answer…",
  // Cuerpo
  noEditableFields: "The plan declares no editable fields. Review the proposal and confirm to run.",
  restOfPlan: "Rest of the plan",
  viewFullPlan: "view full plan (JSON)",
  // Acciones
  confirmAndRun: "Confirm and run",
  reject: "Reject",
  answerToConfirm:
    "Answer the {n} pending questions to be able to confirm. If you don't know, write that down: the agent will work with that uncertainty instead of inventing the data.",
} as const;

export const planEs: Widen<typeof planEn> = {
  planLabel: "Plan",
  confirmed: "Confirmado",
  rejected: "Rechazado",
  title: "Plan a confirmar",
  pending: "pendiente",
  questionsUnanswered: "{n}/{total} preguntas sin responder",
  questionsAnswered: "{total} preguntas respondidas",
  questionsHeading: "El agente necesita que decidas esto",
  answerPlaceholder: "Tu respuesta…",
  noEditableFields: "El plan no declara campos editables. Revisa la propuesta y confirma para ejecutar.",
  restOfPlan: "Resto del plan",
  viewFullPlan: "ver plan completo (JSON)",
  confirmAndRun: "Confirmar y ejecutar",
  reject: "Rechazar",
  answerToConfirm:
    "Responde las {n} preguntas pendientes para poder confirmar. Si no lo sabes, escríbelo: el agente trabajará con esa incertidumbre en vez de inventar el dato.",
};
