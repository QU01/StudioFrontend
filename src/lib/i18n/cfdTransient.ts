// Fragmento del diccionario: tiempo físico del caso CFD (fase 23).
// Se mezcla en `cfdEn` / `cfdEs` (`cfd.ts`) → claves `cad.cfd.transient.*`. `cfdTransientEs` debe tener
// EXACTAMENTE la forma de `cfdTransientEn` (lo exige `Widen`).

import type { Widen } from "./en";

export const cfdTransientEn = {
  title: "Physical time",
  completed: "{scheme}: {steps} steps to t = {t} s (Δt {dt} s, {policy}). Every step reached {orders} orders in its inner loop.",
  unconverged: "{scheme}: {steps} steps to t = {t} s. {n} steps did NOT reach {orders} orders in their inner loop: raise the inner iterations or lower Δt.",
  stopped: "The transient stopped at t = {t} s ({status}).",
  inner: "Inner pseudo-time loop: {mean} iterations per step on average (CFL {cfl0} → {cfl1}).",
  revolutions: "{rev} revolutions · {deg}° per step",
  signals: "Statistics per monitored signal (whole run)",
  signal: "Signal",
  mean: "Mean",
  rms: "RMS",
  amplitude: "Amplitude",
  frequency: "Dominant f [Hz]",
  noSpectrum: "—",
  policy_dt: "given",
  policy_cfl: "convective CFL",
  policy_steps_per_revolution: "steps per revolution",
  policy_resumed: "resumed",
  sliding: "Sliding mesh: the rotor turned {angle}° and its interface was re-intersected every step. GCL volume drift {drift}.",
  deforming: "Deforming mesh driven by {zones}. GCL volume drift {drift} (relative to the geometric volume).",
} as const;

export const cfdTransientEs: Widen<typeof cfdTransientEn> = {
  title: "Tiempo físico",
  completed: "{scheme}: {steps} pasos hasta t = {t} s (Δt {dt} s, {policy}). Todos los pasos alcanzaron {orders} órdenes en su bucle interno.",
  unconverged: "{scheme}: {steps} pasos hasta t = {t} s. {n} pasos NO alcanzaron {orders} órdenes en su bucle interno: sube las iteraciones internas o baja Δt.",
  stopped: "El transitorio se detuvo en t = {t} s ({status}).",
  inner: "Bucle interno en pseudotiempo: {mean} iteraciones por paso de media (CFL {cfl0} → {cfl1}).",
  revolutions: "{rev} vueltas · {deg}° por paso",
  signals: "Estadística por señal monitorizada (toda la corrida)",
  signal: "Señal",
  mean: "Media",
  rms: "RMS",
  amplitude: "Amplitud",
  frequency: "f dominante [Hz]",
  noSpectrum: "—",
  policy_dt: "dado",
  policy_cfl: "CFL convectivo",
  policy_steps_per_revolution: "pasos por vuelta",
  policy_resumed: "reanudado",
  sliding: "Malla deslizante: el rotor giró {angle}° y su interfaz se reintersecó en cada paso. Deriva del volumen GCL {drift}.",
  deforming: "Malla deformable movida por {zones}. Deriva del volumen GCL {drift} (frente al volumen geométrico).",
};
