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
  domainModels: {
    nav: {
      label: "Modelos de Dominio",
    },
    errors: {
      registryUnavailable: "No se pudo leer el registro de Modelos de Dominio",
      conflictImmutable: "Esa versión ya existe con contenido distinto",
      registryIntegrity: "El registro no coincide con lo que hay en disco",
      notFound: "Esa versión del Modelo de Dominio no existe",
      templateUnknown: "Esa plantilla no está disponible",
      publishFailed: "No se pudo publicar el Modelo de Dominio",
      deleteFailed: "No se pudo eliminar el Modelo de Dominio",
      instantiateFailed: "No se pudo instanciar la plantilla",
      providerFailed: "El proveedor de IA no respondió",
      networkFailed: "No se puede contactar con el backend",
    },
    validation: {
      title: "Spec inválido — corrígelo antes de continuar",
      too_short: "Necesita al menos una entrada.",
      missing: "Este campo es obligatorio.",
      string_too_short: "Este texto no puede estar vacío.",
      value_error: "El valor no cumple la regla de este campo.",
      literal_error: "Aquí solo se acepta uno de los valores permitidos.",
      int_parsing: "Se esperaba un número entero.",
      float_parsing: "Se esperaba un número.",
      extra_forbidden: "Esta clave no pertenece al spec.",
    },
    client: {
      technicalDetail: "Detalle del backend",
      retryHint: "Comprueba que el backend esté en marcha y vuelve a intentarlo.",
      bumpVersionHint:
        "Las versiones publicadas nunca se sobrescriben. Sube el número de versión (p. ej. {version} → una superior) y vuelve a guardar.",
    },
    list: {
      title: "Modelos de Dominio",
      intro:
        "Un Modelo de Dominio es un artefacto versionado e inmutable que codifica una pieza de física: sus variables de diseño, las magnitudes que devuelve, sus restricciones graduadas, su envelope de validez y el Python que la calcula dentro del sandbox. Publicar acuña un name@version permanente. Diseñadores, pipelines y el agente referencian esa cadena exacta, así que una corrida siempre se puede trazar hasta la física que usó.",
      searchPlaceholder: "Buscar por nombre o dominio",
      sortLabel: "Ordenar por",
      sortName: "Nombre",
      sortVersions: "Nº de versiones",
      sortDomain: "Dominio",
      newModel: "Nuevo Modelo de Dominio",
      noResults: "Ningún Modelo de Dominio coincide con «{query}».",
      clearSearch: "Limpiar búsqueda",
      countLabel: "{count} de {total} modelos",
      errorHint:
        "Comprueba que el backend local esté en marcha y reintenta. No se ha perdido nada — el registro vive en disco.",
      empty: {
        title: "Aún no tienes Modelos de Dominio",
        body: "Instala la plantilla de turbomáquinas desde Plantillas, o crea uno desde cero declarando tus variables de diseño, magnitudes de interés, restricciones y envelope de validez.",
        templates: "Ir a Plantillas",
        scratch: "Crear desde cero",
      },
      dialog: {
        title: "Nuevo Modelo de Dominio",
        description:
          "Elige un nombre y la primera versión. El nombre es el identificador que referencian los demás artefactos; la versión es inmutable una vez publicada.",
        nameLabel: "Nombre",
        namePlaceholder: "etapa-compresor",
        versionLabel: "Versión inicial",
        versionPlaceholder: "0.1.0",
        nameRequired: "Escribe un nombre para el Modelo de Dominio.",
        nameTaken: "Ya existe un Modelo de Dominio con ese nombre.",
        versionRequired: "Escribe una versión inicial, por ejemplo 0.1.0.",
        submit: "Abrir editor",
      },
    },
    card: {
      versionOne: "versión",
      versionOther: "versiones",
      domain: "dominio",
      hash: "hash",
      schema: "schema",
      open: "Abrir",
      actionsLabel: "Acciones del Modelo de Dominio",
      deleteTitle: "Eliminar Modelo de Dominio",
      deleteBodyOne:
        "Esto elimina «{name}» y su {count} versión del registro local. Los Diseñadores que lo referencian por name@version dejarán de resolverlo y sus corridas fallarán con un error explícito. Esta acción no se puede deshacer.",
      deleteBodyOther:
        "Esto elimina «{name}» y sus {count} versiones del registro local. Los Diseñadores que lo referencian por name@version dejarán de resolverlo y sus corridas fallarán con un error explícito. Esta acción no se puede deshacer.",
      deleteConfirm: "Eliminar Modelo de Dominio",
      deleting: "Eliminando…",
      deleted: "Modelo de Dominio eliminado: {name}",
    },
    detail: {
      back: "Volver a Modelos de Dominio",
      tabVersions: "Versiones",
      tabEditor: "Editor",
      colVersion: "versión",
      colHash: "hash",
      colDomain: "dominio",
      latestLabel: "última publicada",
      immutableNote:
        "Cada versión publicada es inmutable — nunca se edita una versión, se publica una nueva.",
    },
  },
};
