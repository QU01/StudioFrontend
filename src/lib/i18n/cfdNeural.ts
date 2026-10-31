// Fragmento del diccionario: modelos de arranque neural del CFD (fase 38).
// Se mezcla en `cfdEn` / `cfdEs` (`cfd.ts`) → claves `cad.cfd.neural.*`. `cfdNeuralEs` debe tener
// EXACTAMENTE la forma de `cfdNeuralEn` (lo exige `Widen`).

import type { Widen } from "./en";

export const cfdNeuralEn = {
  title: "Neural start models",
  hint: "A model only proposes the initial state; the solver converges and certifies. It is used by default only after the gate and a person's approval.",
  refresh: "Refresh",
  none: "No models yet. Train one from a volume dataset (QUO or the API).",
  state_inerte: "inert",
  state_verificada: "verified",
  state_retirada: "retired",
  provenance: "Trained on {runs} runs ({val} for validation), {epochs} epochs, seed {seed}",
  dataset: "Dataset {id}",
  envelope: "Envelope",
  metrics: "MSE train {train} · validation {val}",
  weights: "Weights sha256 {sha}…",
  gatePassed: "Gate passed",
  gateFailed: "Gate failed",
  noGate: "Gate not run yet",
  approvedBy: "Approved by {by} on {at}",
  runGate: "Run gate",
  byPlaceholder: "Your name",
  approve: "Approve (verify)",
  approveNeedsGate: "Approval needs a passed gate",
  retire: "Retire",
};

export const cfdNeuralEs: Widen<typeof cfdNeuralEn> = {
  title: "Modelos de arranque neural",
  hint: "Un modelo sólo propone el estado inicial; el solver converge y certifica. Sólo se usa por defecto tras el gate y la aprobación de una persona.",
  refresh: "Actualizar",
  none: "Todavía no hay modelos. Entrena uno a partir de un dataset de volumen (QUO o la API).",
  state_inerte: "inerte",
  state_verificada: "verificada",
  state_retirada: "retirada",
  provenance: "Entrenado con {runs} corridas ({val} de validación), {epochs} épocas, semilla {seed}",
  dataset: "Dataset {id}",
  envelope: "Envelope",
  metrics: "MSE entrenamiento {train} · validación {val}",
  weights: "Pesos sha256 {sha}…",
  gatePassed: "Gate superado",
  gateFailed: "Gate no superado",
  noGate: "Gate sin ejecutar",
  approvedBy: "Aprobado por {by} el {at}",
  runGate: "Ejecutar gate",
  byPlaceholder: "Tu nombre",
  approve: "Aprobar (verificar)",
  approveNeedsGate: "Aprobar exige un gate superado",
  retire: "Retirar",
};
