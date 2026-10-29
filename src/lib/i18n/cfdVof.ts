// Fragmento del diccionario: dos fases inmiscibles con VOF isotermo (fase 24).
// Se mezcla en `cfdEn` / `cfdEs` (`cfd.ts`) → claves `cad.cfd.vof.*`. `cfdVofEs` debe tener
// EXACTAMENTE la forma de `cfdVofEn` (lo exige `Widen`).

import type { Widen } from "./en";

export const cfdVofEn = {
  title: "Two phases (VOF)",
  model: "Isothermal homogeneous mixture of {p1} (α = 1) and {p2} at {T} K, diffuse-interface VOF with interface compression C_α {c}, BDF1.",
  phase: "Phase",
  massInitial: "Initial mass [kg]",
  massFinal: "Final mass [kg]",
  outflow: "∫ outflow dt [kg]",
  imbalance: "Imbalance",
  alpha: "α stayed in [{min}, {max}] over the whole run.",
  interface: "Interface: isosurface α = {level} (field volume_fraction) · {cells} band cells (0.01 < α < 0.99) · diffuse area ∫|∇α| dV = {area} m².",
  speed: "Maximum speed {max} m/s (final {final} m/s). In a case at rest this is the spurious velocity.",
  capillary: "Capillary time-step limit √(ρ̄Δx³/(2πσ)) = {dt} s.",
  scale: "Reference velocity {u} m/s.",
} as const;

export const cfdVofEs: Widen<typeof cfdVofEn> = {
  title: "Dos fases (VOF)",
  model: "Mezcla homogénea isoterma de {p1} (α = 1) y {p2} a {T} K, VOF de interfaz difusa con compresión C_α {c}, BDF1.",
  phase: "Fase",
  massInitial: "Masa inicial [kg]",
  massFinal: "Masa final [kg]",
  outflow: "∫ caudal saliente dt [kg]",
  imbalance: "Desequilibrio",
  alpha: "α se mantuvo en [{min}, {max}] durante toda la corrida.",
  interface: "Interfaz: isosuperficie α = {level} (campo volume_fraction) · {cells} celdas de la banda (0,01 < α < 0,99) · área difusa ∫|∇α| dV = {area} m².",
  speed: "Velocidad máxima {max} m/s (final {final} m/s). En un caso en reposo es la velocidad espuria.",
  capillary: "Límite capilar del paso √(ρ̄Δx³/(2πσ)) = {dt} s.",
  scale: "Velocidad de referencia {u} m/s.",
};
