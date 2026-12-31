export const cfdHitlEn = {
  materials: "Materials", ramp: "Rotor startup", preSteps: "Preliminary stages",
  confirm: "Run Quasar CFD", body: "Review the case before starting the native solver. It runs in a separate process; this approval applies to the displayed request and mesh.",
  mesh: "Mesh", cells: "cells", physics: "Physics", fluid: "Ideal gas", freestream: "Free stream",
  numerics: "Numerics", convergence: "Stopping criteria", reference: "Coefficient references", limits: "Resources",
  zones: "Boundary conditions", estimated: "estimated", budget: "memory budget", unknown: "not available",
  iterations: "iterations", orders: "orders of residual decrease", forceTolerance: "force stability tolerance",
  autoArea: "automatic projected frontal area", autoLength: "automatic body length", defaultLift: "default +Y (check the model axes)",
  warning: "Completing the run does not establish convergence or accuracy. Check residuals, mass balance, mesh quality and reference axes.",
};
export const cfdHitlEs: Record<keyof typeof cfdHitlEn, string> = {
  materials: "Materiales", ramp: "Arranque del rotor", preSteps: "Etapas previas",
  confirm: "Resolver en Quasar CFD", body: "Revisa el caso antes de iniciar el solver nativo. Se ejecuta en otro proceso; esta aprobación corresponde a la petición y la malla mostradas.",
  mesh: "Malla", cells: "celdas", physics: "Física", fluid: "Gas ideal", freestream: "Corriente libre",
  numerics: "Numérica", convergence: "Criterios de parada", reference: "Referencias de los coeficientes", limits: "Recursos",
  zones: "Condiciones de contorno", estimated: "estimada", budget: "presupuesto de memoria", unknown: "no disponible",
  iterations: "iteraciones", orders: "órdenes de caída de residuos", forceTolerance: "tolerancia de estabilidad de fuerzas",
  autoArea: "área frontal proyectada automática", autoLength: "longitud del cuerpo automática", defaultLift: "+Y por defecto (revisa los ejes del modelo)",
  warning: "Terminar la corrida no demuestra convergencia ni precisión. Revisa residuos, balance de masa, calidad de malla y ejes de referencia.",
};
