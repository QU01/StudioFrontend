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
    editor: {
      unsaved: "Cambios sin guardar",
      versionEyebrow: "versión",
      schemaTitle: "Esquema del backend que genera este editor (D-39)",
      immutableNote: "Cada versión publicada es inmutable.",
      publishing: "Publicando…",
      publish: "Guardar Modelo de Dominio",
      published: "Modelo de Dominio publicado: {ref}",
      sections: {
        core: {
          title: "Modelo",
          eyebrow: "core",
          help: "Un Modelo de Dominio es una pieza de física empaquetada para que el resto de la plataforma pueda usarla. Guardar publica un name@version inmutable: Diseñadores, pipelines y el agente referencian esa cadena exacta y ya nunca puede cambiar. Para corregir algo se publica una versión superior.",
          domainLabel: "dominio",
          domainPlaceholder: "p. ej. turbomaquinas",
          domainHelp:
            "La familia a la que pertenece este modelo (turbomaquinas, combustion, …). Agrupa el registro y es una clave de datos persistida, así que mantenla corta y estable.",
          descriptionLabel: "descripción",
          descriptionHelp:
            "Una o dos frases sobre qué calcula este modelo y dónde es fiable. Es lo que lee un compañero antes de elegirlo.",
        },
        theta: {
          title: "Variables de diseño (θ)",
          eyebrow: "bounds = envelope",
          help: "Las perillas que el motor de diseño puede mover. Cada una necesita unidad y min/max, y esos bounds SON el envelope de validez — el motor nunca propone una θ fuera de ellos.",
          namePlaceholder: "nombre",
          unitPlaceholder: "unidad",
          unitHelp:
            "Declara una unidad real (m, kg/s, K, -). Las unidades entran a la fuerza en el contexto del agente, así que una unidad errónea o vacía produce razonamiento erróneo aguas abajo.",
          boundsHelp:
            "Min y max definen la porción del envelope de validez de esta variable. El motor de diseño nunca propone un valor fuera del rango, y los puntos muy alejados se rechazan como extrapolación en lugar de evaluarse en silencio.",
          removeLabel: "Eliminar variable de diseño",
          add: "Añadir variable de diseño",
        },
        qois: {
          title: "Cantidades de interés (QoIs)",
          help: "Lo que el forward model devuelve para cada θ. Cada QoI declarada aquí debe aparecer en cada record que produzca el hook forward — el backend lo comprueba y falla en voz alta si falta alguna.",
          namePlaceholder: "nombre",
          unitPlaceholder: "unidad",
          transformHelp:
            "Elige log cuando la magnitud es estrictamente positiva y abarca órdenes de magnitud, para que el surrogate modele su logaritmo en vez del valor crudo. Si no, deja none.",
          removeLabel: "Eliminar QoI",
          add: "Añadir QoI",
        },
        constraints: {
          title: "Restricciones graduadas",
          eyebrow: "g ≤ 0 ⇔ factible",
          help: "Aquí las restricciones nunca son booleanas. El hook forward devuelve un margen g por cada una, y g ≤ 0 significa factible. Graduar es lo que permite ordenar candidatos por cuánto violan, en vez de descartarlos con un 'infactible' plano.",
          namePlaceholder: "nombre",
          unitPlaceholder: "unidad",
          descriptionPlaceholder:
            "dirección y umbral, p. ej. 'margen de bombeo al menos 10% → g = 0,10 − margen'",
          removeLabel: "Eliminar restricción",
          add: "Añadir restricción",
        },
        envelope: {
          title: "Envelope de validez",
          eyebrow: "derivado de θ",
          help: "Solo lectura. El min/max de cada variable de diseño es el envelope — edítalos en la sección de variables de arriba. Todo lo que quede fuera es extrapolación, y la plataforma lo etiqueta como tal en lugar de fingir que el modelo sigue valiendo.",
        },
        ladder: {
          title: "Escalera de fidelidad",
          eyebrow: "barato → caro",
          help: "Niveles ordenados de barato a caro. El backend exige al menos un nivel con costo barato, porque es el nivel al que una corrida siempre puede replegarse. Cuando una corrida no alcanza el nivel pedido se reporta como degradación etiquetada, en vez de devolver números más baratos en silencio.",
          namePlaceholder: "nombre del nivel",
          descriptionPlaceholder: "qué evalúa realmente este nivel",
          costHelp:
            "barato = el nivel rápido y siempre disponible (analítico, correlación). caro = el costoso (CFD, FEA). Se exige al menos un nivel barato.",
          removeLabel: "Eliminar nivel de fidelidad",
          add: "Añadir nivel",
        },
        ml: {
          title: "Configuración ML — defaults del Modelo de Dominio",
          eyebrow: "D-50",
          help: "Los defaults del autor para el surrogate que la plataforma entrena sobre este modelo. Cada corrida puede overridearlos y el override queda registrado con la corrida — son puntos de partida, no un candado.",
        },
      },
    },
    hooks: {
      tabForward: "Forward model",
      tabResiduals: "Residuales",
      sandboxNotice:
        "Este código corre siempre en el sandbox de Quasar (tier physics-extras).",
      forwardEyebrow: "forward_src · θ → QoIs",
      featuresEyebrow: "features_src · opcional",
      contractTitle: "El contrato que impone el sandbox",
      contractInputs:
        "Tu código recibe thetas (un array de NumPy con una fila por evaluación y una columna por variable de diseño declarada), fidelity, seed y ctx (que lleva model_ref).",
      contractForward:
        "El hook forward debe asignar outputs a un dict con records: una lista con exactamente una entrada por fila de thetas. Cada entrada debe contener cada QoI declarada, una clave g cuyo valor es una lista de un float por restricción declarada, y un source str no vacío. Una violación del shape aflora como error accionable — nunca como éxito silencioso.",
      contractFeatures:
        "El hook features (opcional) debe asignar outputs a un dict con features: un array 2-D con una fila por fila de thetas. Si lo dejas vacío, la plataforma normaliza θ al intervalo unidad usando los bounds declarados.",
      contractExecution:
        "Hechos de ejecución: un subproceso por batch, un tope de 120 segundos de reloj, un tope de memoria y una allow-list de módulos. El editor es solo texto y nunca ejecuta nada.",
      residualsHelp:
        "Términos del residual (PINN). Cada término usa un template conocido o un fn_src propio, con peso y tipo soft/hard.",
      templatePlaceholder: "— template —",
      weightLabel: "peso",
      removeTermLabel: "Eliminar término de residual",
      addTerm: "Añadir término",
    },
  },
};
