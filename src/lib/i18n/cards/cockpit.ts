// Fragmento del diccionario: tarjetas del stream del Agente, grupo «cockpit» (2026-09-29).
// `cockpitEn` es la fuente (inglés, `as const`); `cockpitEs` debe tener EXACTAMENTE la misma forma
// (lo exige `Widen`), así que una clave que falte o sobre es un error de `tsc`.
// Se monta en `en.ts` / `es.ts` como `cards.cockpit` → claves `cards.cockpit.<clave>`.

import type { Widen } from "../en";

export const cockpitEn = {
  // AgentCards. Estado, rol, «{n} tools permitidas», «tools no disponibles» y «desactivado por
  // configuración» salen de `shell.states.*`, `shell.agents.*` y `shell.agentView.*`.
  agentCards: {
    viewStreamAria: "View {name}'s stream",
    // Lo dice también la caja punteada del grafo (TopologyGraph): colapsada la topología,
    // la card del verificador es donde sobrevive el mensaje.
    independentService: "independent service",
  },
  // TasksPendingSection: el resto del copy vive en `agent.tasks.*` / `agent.pending.*`.
  tasksPending: {
    taskRow: "task {id}",
  },
  // WorkspaceFiles: explorador de ficheros del workspace del chat.
  workspaceFiles: {
    loading: "loading…",
    empty: "no files yet",
    countOne: "{n} file",
    countMany: "{n} files",
    refreshAria: "Refresh the file list",
    projectLabel: "Project «{name}» · shared by its chats",
    openIn: "Open in…",
    openInAria: "Open the workspace folder in another program",
    openFailed: "Could not open it: {error}",
    notInstalled: "not installed",
    openers: {
      explorer: "File explorer",
      vscode: "Visual Studio Code",
      devin: "Devin (terminal)",
      terminal: "Terminal",
    },
    refresh: "Refresh",
    downloadFailed: "Could not download «{path}»",
    emptyHint: "Attachments and whatever QUO writes to the workspace will appear here.",
    groups: {
      attachment: "Attachments",
      research: "Research",
      output: "Results",
      skill: "Skill scripts",
      other: "Other",
    },
    openTitle: "Open {path}",
    view: "View",
    viewAria: "View {path}",
    download: "Download",
    downloadAria: "Download {path}",
    exportPdf: "Export to PDF",
    exportPdfAria: "Export {path} to PDF",
    pdfFailed: "Could not export «{path}» to PDF",
  },
  // FileViewer: visor modal de ficheros de texto del workspace.
  fileViewer: {
    ariaLabel: "Viewer: {path}",
    download: "Download",
    exportPdf: "Export to PDF",
    pdfFailed: "Could not export to PDF",
    closeAria: "Close the viewer",
    closeTitle: "Close (Esc)",
    loading: "loading…",
  },
} as const;

export const cockpitEs: Widen<typeof cockpitEn> = {
  agentCards: {
    viewStreamAria: "Ver el stream de {name}",
    independentService: "servicio independiente",
  },
  tasksPending: {
    taskRow: "tarea {id}",
  },
  workspaceFiles: {
    loading: "cargando…",
    empty: "sin ficheros todavía",
    countOne: "{n} fichero",
    countMany: "{n} ficheros",
    refreshAria: "Actualizar la lista de ficheros",
    projectLabel: "Proyecto «{name}» · compartido por sus chats",
    openIn: "Abrir en…",
    openInAria: "Abrir la carpeta del workspace en otro programa",
    openFailed: "No se pudo abrir: {error}",
    notInstalled: "no instalado",
    openers: {
      explorer: "Explorador de archivos",
      vscode: "Visual Studio Code",
      devin: "Devin (terminal)",
      terminal: "Terminal",
    },
    refresh: "Actualizar",
    downloadFailed: "No se pudo descargar «{path}»",
    emptyHint: "Los adjuntos y lo que QUO escriba en el workspace aparecerán aquí.",
    groups: {
      attachment: "Adjuntos",
      research: "Investigación",
      output: "Resultados",
      skill: "Scripts de skills",
      other: "Otros",
    },
    openTitle: "Abrir {path}",
    view: "Ver",
    viewAria: "Ver {path}",
    download: "Descargar",
    downloadAria: "Descargar {path}",
    exportPdf: "Exportar a PDF",
    exportPdfAria: "Exportar {path} a PDF",
    pdfFailed: "No se pudo exportar «{path}» a PDF",
  },
  fileViewer: {
    ariaLabel: "Visor: {path}",
    download: "Descargar",
    exportPdf: "Exportar a PDF",
    pdfFailed: "No se pudo exportar a PDF",
    closeAria: "Cerrar el visor",
    closeTitle: "Cerrar (Esc)",
    loading: "cargando…",
  },
};
