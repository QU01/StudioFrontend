// Spanish dictionary. Typed as `Dictionary` (the widened shape of `en`), so an
// omitted or misspelled key fails `tsc --noEmit` rather than silently falling
// back to English at runtime.

import type { Dictionary } from "./en";

export const es: Dictionary = {
  common: {
    back: "Volver",
    cancel: "Cancelar",
    retry: "Reintentar",
    delete: "Eliminar",
    save: "Guardar",
    close: "Cerrar",
    loading: "Cargando…",
    open: "Abrir",
    search: "Buscar",
    create: "Crear",
    apply: "Aplicar",
    discard: "Descartar",
  },
  settings: {
    language: {
      label: "Idioma",
      english: "English",
      spanish: "Español",
      helper:
        "Se aplica a la sección de Modelos de Dominio. El resto de secciones se irán migrando.",
    },
  },
};
