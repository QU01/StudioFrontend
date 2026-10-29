// Fragmento del diccionario: especies y escalares transportados del caso CFD (fase 22).
// Se mezcla en `cfdEn` / `cfdEs` (`cfd.ts`) → claves `cad.cfd.transport.*`. `cfdTransportEs` debe tener
// EXACTAMENTE la forma de `cfdTransportEn` (lo exige `Widen`).

import type { Widen } from "./en";

export const cfdTransportEn = {
  title: "Species and scalars",
  converged: "Transport converged ({order} order, {its} iterations). One-way coupling: solved on the converged flow, which does not feel the composition.",
  notConverged: "Transport did NOT reach its tolerance (last change {change}): values are not final.",
  balanceSign: "Global balance per variable: in − out + boundary diffusion + source. The residual equals the flow's own mass defect term; the relative imbalance shown excludes it.",
  species: "Species",
  scalar: "Scalar",
  range: "min – max",
  outlet: "Outlet (mixing cup)",
  wall: "Wall diffusion",
  source: "Source",
  imbalance: "Imbalance",
  sum: "ΣY − 1 (max over cells): {err}",
  mixture: "Mixture vs. flow gas (max deviation): ρ {rho} · c_p {cp}",
  mixtureTransport: " · μ {mu} · k {k}",
  enthalpy: "Diffused enthalpy Σh_k J_k: up to {ratio} of the conduction through a face (h from {tref} K).",
  zones: "Mass-weighted values per inlet and outlet",
  zone: "Zone",
  hemolysis: "{id}: outlet index (mean^β) {index}",
  source_none: "none",
  source_age: "age",
  source_decay: "decay",
  source_constant: "constant",
  source_linear: "linear",
  source_power_law_shear: "power law (τ)",
} as const;

export const cfdTransportEs: Widen<typeof cfdTransportEn> = {
  title: "Especies y escalares",
  converged: "Transporte convergido ({order}.º orden, {its} iteraciones). Acoplamiento de una vía: se resuelve sobre el flujo convergido, que no siente la composición.",
  notConverged: "El transporte NO alcanzó su tolerancia (último cambio {change}): los valores no son definitivos.",
  balanceSign: "Balance global por variable: entradas − salidas + difusión por contornos + fuente. El residuo coincide con el término del defecto de masa del propio flujo; el desequilibrio relativo que se muestra lo descuenta.",
  species: "Especie",
  scalar: "Escalar",
  range: "mín – máx",
  outlet: "Salida (media de mezcla)",
  wall: "Difusión por paredes",
  source: "Fuente",
  imbalance: "Desequilibrio",
  sum: "ΣY − 1 (máximo por celda): {err}",
  mixture: "Mezcla frente al gas del flujo (desviación máxima): ρ {rho} · c_p {cp}",
  mixtureTransport: " · μ {mu} · k {k}",
  enthalpy: "Entalpía difundida Σh_k J_k: hasta {ratio} de la conducción por una cara (h desde {tref} K).",
  zones: "Valores ponderados por masa en entradas y salidas",
  zone: "Zona",
  hemolysis: "{id}: índice en la salida (media^β) {index}",
  source_none: "ninguna",
  source_age: "edad",
  source_decay: "decaimiento",
  source_constant: "constante",
  source_linear: "lineal",
  source_power_law_shear: "ley de potencia (τ)",
};
