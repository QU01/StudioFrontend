// Fragmento del diccionario: tarjetas del stream del Agente, grupo «composer» (2026-09-29).
// `composerEn` es la fuente (inglés, `as const`); `composerEs` debe tener EXACTAMENTE la misma forma
// (lo exige `Widen`), así que una clave que falte o sobre es un error de `tsc`.
// Se monta en `en.ts` / `es.ts` como `cards.composer` → claves `cards.composer.<clave>`.

import type { Widen } from "../en";

export const composerEn = {
  attachments: {
    attach: "Attach file",
    noVision: "The active model does not support images — pick a vision-capable model to attach",
    pdfAsText: "The active model cannot see PDFs: QUO will read it as extracted text",
    visionUnknown: "Vision capability unknown for this model",
    retry: "Retry",
    tooLarge: "«{name}» exceeds the {max} MB per-file limit",
    limitReached: "Limit of {max} attachments per chat reached",
    uploadFailed: "Could not upload «{name}». Retry",
    attachTooltipUnknown: "{attach} — {unknown}",
    retryUpload: "Retry uploading {name}",
    remove: "Remove {name}",
  },
  provider: {
    catalogDown: "Catalog unavailable — type the model id manually",
    connected: "Connected",
    noConnection: "No connection to the provider",
    keyNotRestorable: "To apply another model you need to re-enter the key — do it in Settings",
    notConfigured: "not configured",
    activeModelAria: "Active model: {id}. {status}. Change model",
    applyFailed: "Could not apply the model. Retry",
    settingsAria: "AI provider settings",
    settingsTitle: "Provider / model / key",
    searchPlaceholder: "Search model…",
    searchAria: "Search model in the catalog",
    manualPlaceholder: "model id",
    manualAria: "Type the model id manually",
    noMatch: "No model matches «{query}»",
    vision: "vision",
    effortLabel: "Reasoning effort",
    effortDefault: "Default",
    effortHint: "Applies to QUO and to sub-agents unless QUO picks another level when delegating",
    effortAria: "Reasoning effort: {level}",
    effortFailed: "Could not change the reasoning effort. Retry",
    effortLevels: { low: "Low", medium: "Medium", high: "High", xhigh: "Very high", max: "Max" },
  },
} as const;

export const composerEs: Widen<typeof composerEn> = {
  attachments: {
    attach: "Adjuntar archivo",
    noVision: "El modelo activo no soporta imágenes — elige un modelo con visión para adjuntar",
    pdfAsText: "El modelo activo no ve PDF: QUO lo leerá como texto extraído",
    visionUnknown: "Capacidad de visión desconocida para este modelo",
    retry: "Reintentar",
    tooLarge: "«{name}» supera el límite de {max} MB por archivo",
    limitReached: "Límite de {max} adjuntos por chat alcanzado",
    uploadFailed: "No se pudo subir «{name}». Reintentar",
    attachTooltipUnknown: "{attach} — {unknown}",
    retryUpload: "Reintentar la subida de {name}",
    remove: "Quitar {name}",
  },
  provider: {
    catalogDown: "Catálogo no disponible — escribe el id del modelo manualmente",
    connected: "Conectado",
    noConnection: "Sin conexión con el proveedor",
    keyNotRestorable: "Para aplicar otro modelo hay que reintroducir la clave — hazlo en Ajustes",
    notConfigured: "sin configurar",
    activeModelAria: "Modelo activo: {id}. {status}. Cambiar de modelo",
    applyFailed: "No se pudo aplicar el modelo. Reintentar",
    settingsAria: "Ajustes del proveedor de IA",
    settingsTitle: "Proveedor / modelo / clave",
    searchPlaceholder: "Buscar modelo…",
    searchAria: "Buscar modelo en el catálogo",
    manualPlaceholder: "id del modelo",
    manualAria: "Escribir el id del modelo manualmente",
    noMatch: "Ningún modelo coincide con «{query}»",
    vision: "visión",
    effortLabel: "Esfuerzo de razonamiento",
    effortDefault: "Por defecto",
    effortHint: "Vale para QUO y para los subagentes, salvo que QUO elija otro nivel al delegar",
    effortAria: "Esfuerzo de razonamiento: {level}",
    effortFailed: "No se pudo cambiar el esfuerzo de razonamiento. Reintentar",
    effortLevels: { low: "Bajo", medium: "Medio", high: "Alto", xhigh: "Muy alto", max: "Máximo" },
  },
};
