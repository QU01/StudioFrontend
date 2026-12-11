// Fragmento del diccionario: tarjetas del stream del Agente, grupo «artifacts» (2026-09-29).
// `artifactsEn` es la fuente (inglés, `as const`); `artifactsEs` debe tener EXACTAMENTE la misma forma
// (lo exige `Widen`), así que una clave que falte o sobre es un error de `tsc`.
// Se monta en `en.ts` / `es.ts` como `cards.artifacts` → claves `cards.artifacts.<clave>`.

import type { Widen } from "../en";

export const artifactsEn = {
  dashboard: {
    latestRun: "latest run",
    runId: "run #{id}",
    data: "data: {binding}",
    widgetAdded: "Widget \"{title}\" added to the Dashboard Builder",
    widgetProposal: "{type} · inert proposal",
    codeLines: "code ({n} lines)",
    addToDashboard: "Add to Dashboard",
    addHint: "Opens the builder with the widget selected; save it there.",
    dashboardLoaded: "Dashboard \"{name}\" loaded in the builder (unsaved)",
    dashboardProposal: "{n} widgets · inert proposal",
    openInBuilder: "Open in Dashboard Builder",
    openHint: "Replaces the current canvas; nothing is saved until you press Save.",
  },
  pipeline: {
    defaultName: "Agent pipeline — {time}",
    fallbackName: "Agent pipeline",
    loginRequired: "Sign in to save to the pipeline library",
    saveFailed: "Could not save the pipeline",
    saveError: "Error saving the pipeline",
    updated: "Pipeline updated",
    saved: "Pipeline saved to the library",
    built: "Pipeline built",
    nodeOne: "node",
    nodeMany: "nodes",
    edgeOne: "connection",
    edgeMany: "connections",
    nameAria: "Pipeline name",
    savedButton: "Saved",
    save: "Save",
    openInCanvas: "Open in canvas",
    openFailed: "Could not open the pipeline on the canvas",
    codeChars: "code: {n} chars",
  },
  spec: {
    registryDuplicate: "Already in the registry, identical:",
    registrySaved: "Saved to the registry as",
    registryFailed: "Could not save to the registry.",
    candidateSpec: "Candidate spec",
    inertRequiresConfirmation: "inert · requires confirmation",
    noStructuredSpec:
      "The model did not return a structured spec. Rephrase the description or edit the spec manually.",
    pendingBeforeRun: "Pending resolution before running",
    viewFullSpec: "view full spec (JSON)",
  },
  structured: {
    moreItems: "… and {n} more (in the full JSON)",
  },
} as const;

export const artifactsEs: Widen<typeof artifactsEn> = {
  dashboard: {
    latestRun: "última corrida",
    runId: "run #{id}",
    data: "datos: {binding}",
    widgetAdded: "Widget \"{title}\" añadido al Dashboard Builder",
    widgetProposal: "{type} · propuesta inerte",
    codeLines: "código ({n} líneas)",
    addToDashboard: "Añadir al Dashboard",
    addHint: "Se abre el builder con el widget seleccionado; guárdalo allí.",
    dashboardLoaded: "Dashboard \"{name}\" cargado en el builder (sin guardar)",
    dashboardProposal: "{n} widgets · propuesta inerte",
    openInBuilder: "Abrir en Dashboard Builder",
    openHint: "Sustituye el lienzo actual; nada se guarda hasta que pulses Save.",
  },
  pipeline: {
    defaultName: "Pipeline del agente — {time}",
    fallbackName: "Pipeline del agente",
    loginRequired: "Inicia sesión para guardar en la biblioteca de pipelines",
    saveFailed: "No se pudo guardar el pipeline",
    saveError: "Error al guardar el pipeline",
    updated: "Pipeline actualizado",
    saved: "Pipeline guardado en la biblioteca",
    built: "Pipeline construido",
    nodeOne: "nodo",
    nodeMany: "nodos",
    edgeOne: "conexión",
    edgeMany: "conexiones",
    nameAria: "Nombre del pipeline",
    savedButton: "Guardado",
    save: "Guardar",
    openInCanvas: "Abrir en el canvas",
    openFailed: "No se pudo abrir el pipeline en el lienzo",
    codeChars: "code: {n} car.",
  },
  spec: {
    registryDuplicate: "Ya estaba en el registro, idéntico:",
    registrySaved: "Guardado en el registro como",
    registryFailed: "No se pudo guardar en el registro.",
    candidateSpec: "Spec candidata",
    inertRequiresConfirmation: "inerte · requiere confirmación",
    noStructuredSpec:
      "El modelo no devolvió una spec estructurada. Reformula la descripción o edita la spec manualmente.",
    pendingBeforeRun: "Pendiente de resolver antes de ejecutar",
    viewFullSpec: "ver spec completa (JSON)",
  },
  structured: {
    moreItems: "… y {n} más (en el JSON completo)",
  },
};
