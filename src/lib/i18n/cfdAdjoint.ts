// Fragmento del diccionario: adjunto discreto de una corrida terminada (fase 39 del CFD).
// Se mezcla en `cfdEn` / `cfdEs` (`cfd.ts`) → claves `cad.cfd.adjoint.*`. `cfdAdjointEs` debe tener
// EXACTAMENTE la forma de `cfdAdjointEn` (lo exige `Widen`).

import type { Widen } from "./en";

export const cfdAdjointEn = {
  button: "Sensitivities (adjoint)",
  title: "Adjoint sensitivities",
  hint: "Discrete adjoint of the converged state: exact gradients of the coefficient with respect to the flight condition and the design deformations, and the dJ/dn map on the walls.",
  objectives: "Objectives",
  parameters: "Parameters",
  hiddenRows: "The amplitudes with the largest gradient are shown; {count} more are not listed.",
  launch: "Compute",
  queued: "Queued…",
  running: "Running: {stage}",
  failed: "The adjoint failed: {message}",
  colParam: "Parameter",
  colValue: "Value",
  colGradient: "dJ/dp",
  colUnit: "Unit",
  linear: "Linear system: {preconditioner}, {iterations} its, residual {residual} · {seconds} s",
  frozenLimiter: "Frozen limiter (ψ of the converged state)",
  frozenTurbulence: "Frozen turbulence (SA μ_t fixed)",
  showMap: "Show dJ/dn",
  hideMap: "Hide map",
  mapBanner: "dJ/dn of {objective}: normal displacement of the wall, interior fixed, per unit area",
  primal: "Primal residual at W*: {value}",
};

export const cfdAdjointEs: Widen<typeof cfdAdjointEn> = {
  button: "Sensibilidades (adjunto)",
  title: "Sensibilidades por adjunto",
  hint: "Adjunto discreto del estado convergido: gradientes exactos del coeficiente respecto de la condición de vuelo y de las deformaciones de diseño, y el mapa dJ/dn en las paredes.",
  objectives: "Objetivos",
  parameters: "Parámetros",
  hiddenRows: "Se muestran las amplitudes con más gradiente; hay {count} más sin listar.",
  launch: "Calcular",
  queued: "En cola…",
  running: "Calculando: {stage}",
  failed: "El adjunto falló: {message}",
  colParam: "Parámetro",
  colValue: "Valor",
  colGradient: "dJ/dp",
  colUnit: "Unidad",
  linear: "Sistema lineal: {preconditioner}, {iterations} it, residuo {residual} · {seconds} s",
  frozenLimiter: "Limitador congelado (ψ del estado convergido)",
  frozenTurbulence: "Turbulencia congelada (μ_t de SA fija)",
  showMap: "Ver dJ/dn",
  hideMap: "Ocultar mapa",
  mapBanner: "dJ/dn de {objective}: desplazamiento normal de la pared con el interior fijo, por unidad de área",
  primal: "Residuo primal en W*: {value}",
};
