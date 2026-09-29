// Fragmento del diccionario: tarjetas del stream del Agente, grupo «confirm» (2026-09-29).
// `confirmEn` es la fuente (inglés, `as const`); `confirmEs` debe tener EXACTAMENTE la misma forma
// (lo exige `Widen`), así que una clave que falte o sobre es un error de `tsc`.
// Se monta en `en.ts` / `es.ts` como `cards.confirm` → claves `cards.confirm.<clave>`.

import type { Widen } from "../en";

export const confirmEn = {
  // SkillHitlContent — etiquetas del botón de aprobación de las tools de administración.
  skillInstallCta: "Install skill",
  skillCreateCta: "Create skill",
  mcpInstallCta: "Install MCP server",
  approve: "Approve",
  // SkillHitlContent — cuerpo de las cards de skill / servidor MCP.
  skillSubtitle:
    "The agent wants to add a skill: instructions it will follow in the coming turns. Read the full SKILL.md before approving. Nothing runs on install.",
  mcpSubtitle:
    "The agent wants to connect an external MCP server. Its tools will be available to QUO in the coming turns; review the command and the tool list.",
  payloadUnavailable:
    "The details of this installation could not be read. Without the material in view, approving would be signing blind.",
  rowSkill: "Skill",
  rowDescription: "Description",
  rowSource: "Source",
  rowFiles: "Files ({n})",
  skillMdTitle: "SKILL.md (complete)",
  scriptTitle: "Included script (complete)",
  scriptsNotRun: "The scripts do NOT run on install: each run will ask for its own approval with the code in view.",
  rowServer: "Server",
  rowCommand: "Command",
  rowUrl: "URL",
  rowEnv: "Environment variables",
  rowHeaders: "Headers",
  valuesHidden: "(values hidden)",
  rowClass: "Class",
  classReadOnly: "read-only — no per-call approval",
  classConsequential: "consequential — each call will ask for approval",
  toolsDiscovered: "Discovered tools ({n})",
  noTools: "The server did not declare any tools in the handshake.",
} as const;

export const confirmEs: Widen<typeof confirmEn> = {
  skillInstallCta: "Instalar skill",
  skillCreateCta: "Crear skill",
  mcpInstallCta: "Instalar servidor MCP",
  approve: "Aprobar",
  skillSubtitle:
    "El agente quiere añadir una skill: instrucciones que seguirá en los próximos turnos. Lee el SKILL.md completo antes de aprobar. Nada se ejecuta al instalar.",
  mcpSubtitle:
    "El agente quiere conectar un servidor MCP externo. Sus herramientas quedarán disponibles para QUO en los próximos turnos; revisa el comando y la lista de herramientas.",
  payloadUnavailable:
    "No se pudo leer el detalle de esta instalación. Sin el material a la vista, aprobar sería firmar a ciegas.",
  rowSkill: "Skill",
  rowDescription: "Descripción",
  rowSource: "Origen",
  rowFiles: "Ficheros ({n})",
  skillMdTitle: "SKILL.md (completo)",
  scriptTitle: "Script incluido (completo)",
  scriptsNotRun: "Los scripts NO se ejecutan al instalar: cada ejecución pedirá su propia aprobación con el código a la vista.",
  rowServer: "Servidor",
  rowCommand: "Comando",
  rowUrl: "URL",
  rowEnv: "Variables de entorno",
  rowHeaders: "Cabeceras",
  valuesHidden: "(valores ocultos)",
  rowClass: "Clase",
  classReadOnly: "sólo lectura — sin aprobación por llamada",
  classConsequential: "consecuente — cada llamada pedirá aprobación",
  toolsDiscovered: "Herramientas descubiertas ({n})",
  noTools: "El servidor no declaró ninguna herramienta en el handshake.",
};
