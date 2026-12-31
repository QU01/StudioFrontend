"use client";

// HitlCard (D-93) — confirmación HITL por CLASE DE CONSECUENCIA. Card inline
// (nunca modal bloqueante, UI-SPEC §5): --surface-2, borde --warning, heading
// "Confirmación requerida", tool en mono electric, hint en Body 14. La variante
// se deriva del nombre de la tool + el hint del backend:
//
//   destructivo         → botón de aprobación en --error
//   costoso (D-03)      → botón neutro
//   set_session_mode    → advertencia verbatim del tinte research — sólo el
//                         usuario la aprueba (D-92)
//   hf_eval             → presupuesto visible en mono con unidad "{n} evaluaciones"
//   propose_residual_spec → spec/código en bloque mono + badge "INERTE hasta gate
//                         + verificación" (--warning, D-91)
//   recommend_candidate → EXIGE veredicto aprobado visible (run_id + badge success)
//                         antes de habilitar "Recomendar candidato" (T-04-09-01/D-79)
//   run_workspace_command → EL ÚNICO CONTROL del camino de comandos (D-115/D-117,
//                         ADR 0002): comando resuelto, cwd, ARCHIVO ÍNTEGRO con
//                         scroll y diff desde la última aprobación. Botón NEUTRO.
//   cad_* (09-16, D-150/D-152) → el cuerpo lo pinta `CadHitlContent` por `payload.kind`
//                         (árbol como pasos, script ÍNTEGRO + diff, coste); aquí sólo
//                         se despacha por `tool` y se elige etiqueta/tono del botón:
//                         NEUTRO para árbol y script, electric para las costosas.
//
// Seguridad: todo se renderiza como texto React escapado (T-04-09-02/03).
//
// ── Por qué la variante `command` no se parece a las demás ───────────────────
// D-117 (ADR 0002) aceptó, con la cadena dibujada, que un adjunto envenenado
// puede hacer que el agente escriba un script sin fricción y pida ejecutarlo.
// D-95/RQ-0.1-4 quedan DEROGADOS de facto para este camino: no hay sandbox
// detrás, ni análisis estático, ni heurística de contenido. Este diálogo es la
// ÚNICA defensa que queda — su legibilidad ES la seguridad, no es cosmética.
// Requisitos VINCULANTES (no preferencias estéticas):
//   · contenido ÍNTEGRO con scroll — truncar es ocultar el payload;
//   · jamás markdown/HTML — un script no puede estilizarse para parecer inocuo;
//   · botón NEUTRO, sin foco inicial, sin atajo y sin memoria de decisiones —
//     cualquier afordancia que entrene el reflejo de aprobar desarma el control
//     con el payload intacto.
//
// Los gates del plan 12 son greps a cero sobre este fichero (foco inicial, memoria
// de decisiones, markdown/HTML, recortes). Esas cadenas NO se escriben aquí ni
// siquiera en un comentario que las prohíbe: un gate que ya cuenta 1 por prosa deja
// de distinguir el 2 del día en que alguien añada la afordancia de verdad.
// El backend (05.1-09) garantiza que el fichero íntegro LLEGA aquí (probado con
// igualdad exacta sobre 87.780 caracteres). Que el humano lo VEA es cosa de este
// fichero: a partir de D-117, el render ES el control.

import { useCallback, useState } from "react";
import { CheckCircle, XCircle, ShieldAlert, Clock, CircleDashed } from "lucide-react";
import type { AgentVerdict } from "@/lib/agent-api";
import { useT, type Translate } from "@/lib/i18n";
import { parsePackagePlan } from "@/lib/pythonPackages";
import {
  PACKAGE_HITL_TOOLS,
  PackageInstallCard,
  PackageUninstallContent,
  packageInstallBlocked,
} from "@/components/packages/PackageInstallCard";
import { CommandDiff } from "./CommandDiff";
import { CAD_HITL_TOOLS, CadHitlContent, cadHitlApproveLabel, cadHitlApproveTone } from "./CadHitlContent";
import { ADMIN_HITL_TOOLS, SkillHitlContent, adminHitlApproveLabel } from "./SkillHitlContent";
import { EXPLORATION_HITL_TOOL, ExplorationHitlContent, explorationBlockedReason } from "./ExplorationHitlContent";
import { MDO_SCENARIO_TOOL, MdoScenarioHitlContent, mdoScenarioApproveLabel, mdoScenarioBlockedReason } from "./MdoScenarioHitlContent";
import { NOTEBOOK_RUN_TOOL, NotebookHitlContent, notebookRunBlockedReason } from "./NotebookHitlContent";
import { EDIT_HITL_TOOLS, EditHitlContent, editHitlApproveLabel, editHitlBlockedReason } from "./EditHitlContent";
import {
  CAMPAIGN_HITL_TOOL,
  CampaignRunContent,
  MULTIPOINT_CAMPAIGN_HITL_TOOL,
  MultipointCampaignRunContent,
  multipointHitlBlockedReason,
  SYSTEM_HITL_TOOLS,
  SystemHitlContent,
  systemHitlApproveLabel,
  systemHitlBlockedReason,
  systemHitlDraftTarget,
} from "./SystemHitlContent";
import { openInSystems } from "@/stores/systemsNavigation";
import {
  PIPELINE_SAVE_TOOL,
  PipelineSaveHitlContent,
  pipelineSaveApproveLabel,
  pipelineSaveBlockedReason,
} from "./PipelineSaveHitlContent";

type HitlVariant =
  | "destructive"
  | "costly"
  | "research"
  | "budget"
  | "residual"
  | "recommend"
  | "command"
  | "mcp_call"; // ADR 0005: herramienta de un servidor MCP externo (card genérica de ADK)

interface HitlCardProps {
  confirmId: string;
  tool: string;
  hint: string;
  /**
   * `expired` (11-22 · D-187, C-12): venció sin respuesta — NO es un rechazo y no se pinta como
   * tal. `legacy`: confirmación de una sesión anterior ausente del registro — ya no se puede
   * responder, así que se pinta colapsada y sin botones.
   */
  status: "pending" | "approved" | "rejected" | "expired" | "legacy";
  /** Modo de la confirmación (11-22): `pending` no bloquea el turno y cambia el copy de «Aprobado». */
  mode?: "foreground" | "pending";
  /**
   * WS caído (11-22 · C-15): los botones se deshabilitan y la tarjeta sigue abierta. No toca
   * colores, foco ni el contenido de la tarjeta.
   */
  disabled?: boolean;
  /** Veredictos por run_id — gating de recommend_candidate (D-79). */
  verdicts: Record<string, AgentVerdict>;
  /**
   * Payload crudo del `tool_confirmation`. Para `run_workspace_command` (05.1-09)
   * trae `{command, cwd, files:[{path, content}], diff_since_last_approval,
   * first_execution}` — el material sobre el que el humano decide (D-115).
   */
  payload?: Record<string, unknown>;
  /**
   * `payload` sólo lo devuelve `install_python_package` (11-28): el plan aprobado con
   * `allow_build` según la casilla (C-5). El resto de tools responde sólo con la decisión.
   */
  onRespond: (approved: boolean, payload?: Record<string, unknown>) => void;
  compact?: boolean;
}

// El copy del Copywriting Contract (UI-SPEC) vive ahora en el diccionario (`cards.hitl.*`).

/**
 * Sentinela que el backend pone en `files[0].path` cuando el "fichero" es código
 * inline (`python -c`, `node -e`) — `_INLINE_PATH` en platform_tools.py.
 * Se compara por IGUALDAD y no por `includes("inline")`: un fichero real llamado
 * `inline_helper.py` se etiquetaría como código inline y el diálogo escondería su
 * nombre verdadero. Un control no puede enseñar una cosa y ejecutar otra.
 */
const INLINE_PATH = "-c inline";

// Estados degradados del payload. NO son controles (la prosa nunca lo es): son la
// forma honesta de decir que el material sobre el que decidir no está a la vista.
// La dirección del fallo es la que produce MÁS lectura, nunca menos.
// (Copy en `cards.hitl.payloadUnavailable` / `cards.hitl.noFileInCommand`.)

function classify(tool: string, hint: string): HitlVariant {
  const t = tool.toLowerCase();
  const h = hint.toLowerCase();
  // PRIMERA rama, y es deliberado: el hint de esta tool ES la línea de comando, así
  // que un `python borrar_temporales.py` caería en `destructive` y un `python x.py`
  // en `costly` — ambos con botón de aprobación llamativo y sin el fichero a la
  // vista. La clase se decide por el NOMBRE de la tool (dato del backend), nunca
  // por palabras dentro de un texto que el agente controla.
  if (t.includes("run_workspace_command")) return "command";
  // Celdas de un notebook (ADR 0023): por el NOMBRE. El hint cita el nombre del notebook, que elige cualquiera.
  if (t === NOTEBOOK_RUN_TOOL) return "costly";
  // ADR 0005: toda tool ``mcp_<servidor>_*`` es externa; su clase la decide el backend por
  // el nombre (prefijo de ADK), nunca por el hint.
  if (t.startsWith("mcp_")) return "mcp_call";
  // Paquetes de Python (11-28 · UI-SPEC §S5.1): desinstalar borra ⇒ `destructive`; instalar es
  // una propuesta con aprobación NEUTRA. Por el NOMBRE de la tool, nunca por el hint.
  if (t === "uninstall_python_package") return "destructive";
  if (t === "install_python_package") return "costly";
  // Edición con diff (11-32 · UI-SPEC §S2/§S3): propuesta con aprobación NEUTRA, por el NOMBRE. Un
  // borrador llamado «elimina_soporte» no convierte «Guardar script» en un botón destructivo.
  if (EDIT_HITL_TOOLS.has(t)) return "costly";
  // Propuestas de Systems Engineering (16-04 · D-322/D-323): aprobación NEUTRA, por el NOMBRE. Un
  // sistema o un riesgo con «elimina» en el nombre no vuelve destructivo «Publicar» ni «Registrar».
  if (SYSTEM_HITL_TOOLS.has(t)) return "costly";
  // Lanzar una campaña de sistema (WR-05): costosa, por el NOMBRE. El hint cita el nombre del sistema;
  // uno llamado «…elimina…» no puede volver destructivo el botón.
  if (t === CAMPAIGN_HITL_TOOL) return "costly";
  // Exploración de un sistema (MD-4): costosa, por el NOMBRE y por lo mismo.
  if (t === EXPLORATION_HITL_TOOL) return "costly";
  // Campaña multipunto (fase 23, SYS-59): costosa, por el NOMBRE, como la de un solo punto.
  if (t === MULTIPOINT_CAMPAIGN_HITL_TOOL) return "costly";
  // `pipeline_save_version` (11.5-47 · D-221): propuesta con aprobación NEUTRA, por el NOMBRE.
  // El hint cita el nombre del documento, que no puede volver el botón «destructivo».
  if (t === PIPELINE_SAVE_TOOL) return "costly";
  if (t.includes("session_mode") || t.includes("research")) return "research";
  if (t.includes("residual")) return "residual";
  if (t.includes("recommend")) return "recommend";
  if (t.includes("hf_eval") || t.includes("hf") || (t.includes("eval") && h.includes("evalua"))) return "budget";
  if (
    h.includes("destruct") ||
    h.includes("borra") ||
    h.includes("elimina") ||
    h.includes("delete") ||
    h.includes("sobrescrib")
  ) {
    return "destructive";
  }
  return "costly";
}

/** Extrae el número de presupuesto del hint para "{n} evaluaciones". */
function extractBudget(hint: string, t: Translate): string | null {
  const m = hint.match(/(\d[\d.,]*)/);
  return m ? t("cards.hitl.budgetUnit", { n: m[1] }) : null;
}

/** Busca un run_id citado en el hint; si no, cualquier veredicto aprobado. */
function findApprovedVerdict(
  hint: string,
  verdicts: Record<string, AgentVerdict>,
): AgentVerdict | null {
  for (const runId of Object.keys(verdicts)) {
    if (hint.includes(runId) && verdicts[runId].approved) return verdicts[runId];
  }
  const anyApproved = Object.values(verdicts).find((v) => v.approved);
  return anyApproved ?? null;
}

function SuccessBadge({ text }: { text: string }) {
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--success)",
        background: "rgba(34,197,94,0.12)",
        border: "1px solid rgba(34,197,94,0.35)",
        padding: "3px 12px",
      }}
    >
      {text}
    </span>
  );
}

function WarningBadge({ text }: { text: string }) {
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--warning)",
        background: "rgba(245,158,11,0.12)",
        border: "1px solid rgba(245,158,11,0.35)",
        padding: "3px 12px",
      }}
    >
      {text}
    </span>
  );
}

interface CommandFile {
  path: string;
  content: string;
}

interface CommandPayload {
  /** argv resuelto: `command[0]` es la ruta ABSOLUTA del binario que se ejecuta. */
  command: string[];
  cwd: string;
  /** Hoy el backend manda 0 o 1 fichero; se renderizan TODOS por si mañana manda 2. */
  files: CommandFile[];
  diff: string;
  firstExecution: boolean;
}

/**
 * Lectura DEFENSIVA del payload (llega como `Record<string, unknown>` del WS).
 *
 * Devuelve `null` si no hay ni siquiera una línea de comando que enseñar: en ese
 * caso la card lo dice en voz alta en vez de pintar un bloque vacío. Un hueco en
 * blanco donde debería estar el material se lee como "no hay nada que revisar" y
 * produce exactamente la aprobación refleja que D-117 deja como único riesgo.
 */
function parseCommandPayload(payload: Record<string, unknown> | undefined): CommandPayload | null {
  if (!payload) return null;

  const rawCommand = payload.command;
  const command = Array.isArray(rawCommand)
    ? rawCommand.filter((arg): arg is string => typeof arg === "string")
    : [];
  if (command.length === 0) return null;

  const rawFiles = Array.isArray(payload.files) ? payload.files : [];
  const files: CommandFile[] = [];
  for (const entry of rawFiles) {
    if (entry && typeof entry === "object") {
      const record = entry as Record<string, unknown>;
      if (typeof record.path === "string" && typeof record.content === "string") {
        files.push({ path: record.path, content: record.content });
      }
    }
  }

  return {
    command,
    cwd: typeof payload.cwd === "string" ? payload.cwd : "",
    files,
    diff: typeof payload.diff_since_last_approval === "string" ? payload.diff_since_last_approval : "",
    // Sólo un `false` EXPLÍCITO significa "ya aprobaste esto antes". Sin la clave
    // (backend viejo, payload roto) se asume primera ejecución → el humano lee todo.
    // La dirección segura del fallo es la que produce más lectura, nunca "sin cambios".
    firstExecution: payload.first_execution !== false,
  };
}

/** Label mono uppercase de metadato — patrón existente ("Presupuesto"). */
function MonoLabel({ text }: { text: string }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "11px",
        textTransform: "uppercase",
        letterSpacing: "0.12em",
        color: "var(--ink-dim)",
      }}
    >
      {text}
    </span>
  );
}

/** Aviso honesto (no es un control): el material no está completo a la vista. */
function PayloadNotice({ text, tone }: { text: string; tone: "warning" | "error" }) {
  return (
    <div
      style={{
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "12px",
        lineHeight: 1.5,
        color: tone === "error" ? "var(--error)" : "var(--warning)",
      }}
    >
      {text}
    </div>
  );
}

/**
 * El fichero que se va a ejecutar, ÍNTEGRO (D-115). Scroll interno de 45vh: el
 * contenido no se capa, no se resume y no se colapsa — sólo se hace navegable.
 *
 * **Wrap y no scroll horizontal, a propósito.** Con `white-space: pre` los números
 * de línea cuadran gratis, pero una línea rellena de espacios esconde su carga a la
 * derecha del viewport y el humano lee `x = 1` donde pone
 * `x = 1                    ; os.system("rm -rf /")`. Eso es truncado con otro
 * nombre (T-05.1-35), así que cada línea lógica es una fila flex: el número vive en
 * su gutter y el contenido envuelve. Nada queda fuera de la vista sin scrollear.
 */
function FileBlock({ file }: { file: CommandFile }) {
  const t = useT();
  const isInline = file.path === INLINE_PATH;
  const lines = file.content.split("\n");
  const gutter = `${String(lines.length).length}ch`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <MonoLabel text={isInline ? t("cards.hitl.commandInlineLabel") : t("cards.hitl.commandFileLabel")} />
        {/* El path NO se pasa por textTransform: uppercase: `helper.py` y `HELPER.PY`
            no son el mismo fichero, y este diálogo no puede desfigurar lo que enseña. */}
        {isInline ? null : (
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>
            {`— ${file.path}`}
          </span>
        )}
      </div>
      <div
        style={{
          maxHeight: "45vh",
          overflowY: "auto",
          padding: "10px 12px",
          borderRadius: "var(--radius-sm)",
          background: "var(--surface-3)",
        }}
      >
        {lines.map((line, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              gap: 12,
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              lineHeight: 1.5,
            }}
          >
            <span
              style={{
                minWidth: gutter,
                flexShrink: 0,
                textAlign: "right",
                color: "var(--ink-dim)",
                userSelect: "none",
              }}
            >
              {i + 1}
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                color: "var(--ink-primary)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {line}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Comando resuelto + directorio + fichero(s) íntegros (UI-SPEC §5, puntos 3-4). */
function CommandDetails({ data }: { data: CommandPayload }) {
  const t = useT();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <MonoLabel text={t("cards.hitl.commandLabel")} />
        {/* `command` (argv resuelto), NUNCA el hint: el binario va en ruta ABSOLUTA
            porque es la que se ejecuta. `python` puede no ser el intérprete del venv
            —`shutil.which` resuelve el primero del PATH— y el humano tiene derecho a
            ver CUÁL corre, no el nombre bonito que escribió el agente. */}
        <pre
          style={{
            margin: 0,
            padding: "10px 12px",
            borderRadius: "var(--radius-sm)",
            background: "var(--surface-3)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--ink-primary)",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {data.command.join(" ")}
        </pre>
      </div>

      {data.cwd ? (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <MonoLabel text={t("cards.hitl.directoryLabel")} />
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-dim)",
              wordBreak: "break-all",
            }}
          >
            {data.cwd}
          </span>
        </div>
      ) : null}

      {/* `files` viene vacío cuando ningún argumento resuelve a un fichero de la jaula
          (`python --version`, `python -m modulo`). No es un error: es un comando sin
          fichero que leer, y se DICE — un hueco mudo se lee como "no hay nada que
          revisar" justo donde el riesgo vive en la propia línea de comando. */}
      {data.files.length === 0 ? (
        <PayloadNotice text={t("cards.hitl.noFileInCommand")} tone="warning" />
      ) : (
        data.files.map((file) => <FileBlock key={file.path} file={file} />)
      )}

      {/* Qué cambió desde lo que el humano YA firmó (D-115). */}
      <CommandDiff diff={data.diff} firstExecution={data.firstExecution} />
    </div>
  );
}

/**
 * Fila colapsada de los estados que NO son una decisión del humano (11-22 · UI-SPEC §S7.2):
 * `expired` (`Clock`, `--ink-muted`, con la cola que aclara que no fue un rechazo) y `legacy`
 * (`CircleDashed`, `--ink-dim`). Distinta de `denied` en icono, color y texto (C-12): se lee
 * igual en escala de grises. Sin botones: no hay nada que responder.
 */
function UnansweredRow({ tool, state }: { tool: string; state: "expired" | "legacy" }) {
  const t = useT();
  const expired = state === "expired";
  const color = expired ? "var(--ink-muted)" : "var(--ink-dim)";
  return (
    <div
      style={{
        padding: "12px",
        borderRadius: "var(--radius-md)",
        background: "var(--surface-2)",
        border: "1px solid rgba(255,255,255,0.06)",
        display: "flex",
        flexDirection: "column",
        gap: 4,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {expired ? (
          <Clock size={14} style={{ color, flexShrink: 0 }} />
        ) : (
          <CircleDashed size={14} style={{ color, flexShrink: 0 }} />
        )}
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--electric)" }}>{tool}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color, textAlign: "right" }}>
          {expired ? t("agent.pending.expired") : t("agent.pending.legacy")}
        </span>
      </div>
      {expired ? (
        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", lineHeight: 1.5, color: "var(--ink-dim)" }}>
          {t("agent.pending.expiredDetail")}
        </span>
      ) : null}
    </div>
  );
}

/** «Aprobada — cola»: la palabra en `--success` (la hereda del contenedor), la cola en `--ink-dim`. */
function approvedPendingParts(text: string) {
  const i = text.indexOf(" — ");
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <span style={{ color: "var(--ink-dim)" }}>{text.slice(i)}</span>
    </>
  );
}

export function HitlCard({
  tool,
  hint,
  status,
  mode,
  disabled = false,
  verdicts,
  payload,
  onRespond,
  compact = false,
}: HitlCardProps) {
  const t = useT();
  // Casilla «Permitir compilar…» de la tarjeta de paquetes: desmarcada de partida (C-5) y SIN
  // memoria entre tarjetas; viaja en el payload de la aprobación como `allow_build`.
  const [allowBuild, setAllowBuild] = useState(false);
  // Edición con diff (11-32): `DiffView` avisa si el payload resulta ilegible; se suma al motivo puro
  // de `editHitlBlockedReason` (la dirección segura del fallo es la que produce más lectura, D-115).
  const [editUnreadable, setEditUnreadable] = useState(false);
  const markEditUnreadable = useCallback(() => setEditUnreadable(true), []);
  const variant = classify(tool, hint);
  const isCommand = variant === "command";
  // Tools CAD de QUO (09-11): el material (árbol / script íntegro / coste) lo pinta CadHitlContent.
  const isCad = CAD_HITL_TOOLS.has(tool);
  const cadNeutral = isCad && cadHitlApproveTone(tool) === "neutral";
  // Administración (ADR 0005): instalar/crear skills y servidores MCP. El material (SKILL.md
  // íntegro / tools descubiertas) lo pinta SkillHitlContent; el CTA es NEUTRO (D-117).
  const isAdmin = ADMIN_HITL_TOOLS.has(tool);
  // Paquetes de Python (11-28): el plan íntegro lo pinta PackageInstallCard; la aprobación queda
  // deshabilitada mientras haya rechazadas o falte marcar la compilación (C-4, C-5).
  const isPackage = PACKAGE_HITL_TOOLS.has(tool);
  const isPackageInstall = tool === "install_python_package";
  // Edición con diff de modelos de dominio y scripts CAD (11-32): el material lo pinta EditHitlContent.
  const isEdit = EDIT_HITL_TOOLS.has(tool);
  // Propuestas de Systems Engineering (16-04): diff por sección, rastro y avisos los pinta SystemHitlContent.
  const isSystem = SYSTEM_HITL_TOOLS.has(tool);
  // Guardado de versión de QUO (11.5-47): el diff completo lo pinta PipelineSaveHitlContent.
  const isPipelineSave = tool === PIPELINE_SAVE_TOOL;
  // Campaña multipunto (23-09, T-23-22): coste, origen de lo heredado y deriva los pinta MultipointCampaignRunContent.
  const isMultipoint = tool === MULTIPOINT_CAMPAIGN_HITL_TOOL;
  // Escenario de análisis u optimización (MD-12): eco de lo interpretado y presupuesto los pinta MdoScenarioHitlContent.
  const isMdo = tool === MDO_SCENARIO_TOOL;
  // Celdas de un notebook (ADR 0023): el código íntegro lo pinta NotebookHitlContent.
  const isNotebook = tool === NOTEBOOK_RUN_TOOL;
  // Exploración de un sistema (MD-4): problema, plan y presupuesto los pinta ExplorationHitlContent.
  const isExploration = tool === EXPLORATION_HITL_TOOL;
  const commandData = isCommand ? parseCommandPayload(payload) : null;
  const editRef =
    (isEdit || isPipelineSave) && payload
      ? typeof payload.next_ref === "string"
        ? payload.next_ref
        : typeof payload.name === "string"
          ? payload.name
          : null
      : null;
  // Propuesta al borrador del servidor (22-16): el borrador que nombra, para «Abrir en el borrador».
  const draftTarget = systemHitlDraftTarget(tool, payload);
  const resolved = status !== "pending";

  // ── Sin respuesta posible (11-22): caducada o de una sesión anterior. ──
  if (status === "expired" || status === "legacy") {
    return <UnansweredRow tool={tool} state={status} />;
  }

  // ── Estado resuelto: colapsada con badge (patrón Aprobado/Rechazado). ──
  if (resolved) {
    const ok = status === "approved";
    return (
      <div
        style={{
          padding: "12px",
          borderRadius: "var(--radius-md)",
          background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.06)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        {ok ? (
          <CheckCircle size={14} style={{ color: "var(--success)" }} />
        ) : (
          <XCircle size={14} style={{ color: "var(--error)" }} />
        )}
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--electric)" }}>{tool}</span>
        {/* El comando sobrevive al colapso para auditoría visual (UI-SPEC §5.7): qué
            se aprobó exactamente, legible al releer el chat. Aquí sí puede recortarse
            en pantalla (el título lleva la línea entera): la decisión YA está tomada,
            así que esto es registro, no el control. */}
        {commandData ? (
          <span
            title={commandData.command.join(" ")}
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            }}
          >
            {commandData.command.join(" ")}
          </span>
        ) : null}
        {/* Edición con diff (11-32 · UI-SPEC §S2): la ref aprobada sobrevive al colapso, en mono,
            para auditoría visual (`name@next` del modelo o el nombre del borrador CAD). */}
        {editRef ? (
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)", wordBreak: "break-all" }}>
            {editRef}
          </span>
        ) : null}
        <span style={{ flex: 1 }} />
        {/* Propuesta al borrador YA aprobada (22-16, SYS-55): navegación neutra a la autoría sobre el
            borrador del servidor. Sólo en la fila resuelta: la decisión ya está tomada. */}
        {ok && draftTarget !== null ? (
          <button
            type="button"
            onClick={() => openInSystems({ kind: "draft", name: draftTarget.name, baseVersion: draftTarget.baseVersion })}
            style={{
              padding: "4px 10px",
              borderRadius: "var(--radius-md)",
              border: "1px solid rgba(255,255,255,0.10)",
              background: "var(--surface-3)",
              color: "var(--ink-primary)",
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t("systems.hitl.draft.openInDraft")}
          </button>
        ) : null}
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: ok ? "var(--success)" : "var(--error)" }}>
          {ok
            ? mode === "pending"
              ? approvedPendingParts(t("agent.pending.approvedPending"))
              : t("agent.pending.approved")
            : t("agent.pending.rejected")}
        </span>
      </div>
    );
  }

  // Gating de recommend_candidate (D-79): sin veredicto aprobado, botón deshabilitado.
  const approvedVerdict = variant === "recommend" ? findApprovedVerdict(hint, verdicts) : null;
  const recommendBlocked = variant === "recommend" && !approvedVerdict;

  const budget = variant === "budget" ? extractBudget(hint, t) : null;
  const packageBlocked = isPackageInstall ? packageInstallBlocked(payload, allowBuild, t) : null;
  // Edición con diff (11-32): hallazgos que bloquean, prueba o vista previa fallida, o diff ilegible.
  const editBlocked = isEdit
    ? editHitlBlockedReason(payload, t, tool) ?? (editUnreadable ? t("agent.diff.unreadable") : null)
    : null;
  // Propuestas de sistema y de riesgo (16-04, D-115): payload, kind o diff ilegibles, o `blocking`.
  const systemBlocked = isSystem
    ? systemHitlBlockedReason(payload, t, tool) ?? (editUnreadable ? t("agent.diff.unreadable") : null)
    : null;
  // Guardado de QUO (11.5-47): un diff ilegible deshabilita aprobar (D-115); no hay otro motivo.
  const saveBlocked = isPipelineSave
    ? pipelineSaveBlockedReason(payload, t) ?? (editUnreadable ? t("agent.diff.unreadable") : null)
    : null;
  // Campaña multipunto: la MISMA guarda que el cuerpo de la tarjeta (`unreadableMultipointHitl`, T-23-22).
  const multipointBlocked = isMultipoint ? multipointHitlBlockedReason(payload, t) : null;
  const mdoBlocked = isMdo ? mdoScenarioBlockedReason(payload, t) : null;
  const notebookBlocked = isNotebook ? notebookRunBlockedReason(payload, t) : null;
  const explorationBlocked = isExploration ? explorationBlockedReason(payload, t) : null;
  const approveLabel = isMdo
    ? mdoScenarioApproveLabel(payload, t)
    : isNotebook
    ? t("notebooks.card.approve")
    : isExploration
    ? t("exploration.hitl.approve")
    : isMultipoint
    ? t("systems.hitl.multipoint.approve")
    : isPipelineSave
    ? pipelineSaveApproveLabel(payload, t)
    : isEdit
    ? editHitlApproveLabel(tool, payload, t)
    : isSystem
    ? systemHitlApproveLabel(tool, payload, t)
    : isPackage
    ? isPackageInstall
      ? t("packages.install", { n: parsePackagePlan(payload)?.distributions.length ?? 0 })
      : t("packages.uninstallCta")
    : isAdmin
    ? adminHitlApproveLabel(tool, t)
    : isCad
    ? cadHitlApproveLabel(tool, t)
    : isCommand
      ? t("cards.hitl.runCommand")
      : variant === "recommend"
        ? t("cards.hitl.recommendCandidate")
        : t("cards.hitl.approve");
  const approveIsError = variant === "destructive" && !isCad;
  // Botón NEUTRO (regla D-117/E10) para el comando y para las propuestas CAD de árbol/script.
  const neutral = isCommand || isNotebook || cadNeutral || isAdmin || isPackageInstall || isEdit || isSystem || isPipelineSave || variant === "mcp_call";
  // Sin conexión (C-15) el clic no llegaría: el botón se deshabilita en vez de fallar en silencio.
  const approveDisabled =
    recommendBlocked || disabled || packageBlocked !== null || editBlocked !== null || systemBlocked !== null || saveBlocked !== null || multipointBlocked !== null || mdoBlocked !== null || notebookBlocked !== null || explorationBlocked !== null;
  // La aprobación de `install_python_package` devuelve el plan con `allow_build` según la casilla
  // (11-17: el backend compila sólo si llega `true`); el resto responde sólo con la decisión.
  // El guardado de QUO devuelve el MISMO payload aprobado (hash del grafo incluido): el backend escribe
  // exactamente lo que se vio y rechaza con conflicto si el borrador cambió.
  const approve = () =>
    isPackageInstall
      ? onRespond(true, Object.assign({}, payload, { allow_build: allowBuild }))
      : isPipelineSave
      ? onRespond(true, Object.assign({}, payload))
      : onRespond(true);

  return (
    <div
      style={{
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: "1px solid color-mix(in oklch, var(--warning) 45%, transparent)",
        padding: compact ? "12px 14px" : "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <ShieldAlert size={16} style={{ color: "var(--warning)", flexShrink: 0, marginTop: 1 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "16px",
              fontWeight: 600,
              lineHeight: 1.15,
              color: "var(--ink-primary)",
            }}
          >
            {t("cards.hitl.title")}
          </div>
          <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 8 }}>
            <div
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                lineHeight: 1.5,
                color: "var(--ink-muted)",
              }}
            >
              {/* La variante `command` NO enseña el hint: su hint es la línea de comando
                  y el punto 3 del UI-SPEC ya la pinta entera, resuelta y en mono. */}
              {isCommand ? (
                t("cards.hitl.commandSubtitle")
              ) : variant === "mcp_call" ? (
                <>
                  <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--cyan)" }}>{tool}</span>
                  {" — "}
                  {t("cards.hitl.mcpCallSubtitle")}
                </>
              ) : isCad || isAdmin || isPackage || isEdit || isSystem || isPipelineSave ? (
                // Las tools CAD no repiten el hint: CadHitlContent pinta la propuesta entera.
                <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--electric)" }}>{tool}</span>
              ) : (
                <>
                  <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--electric)" }}>{tool}</span>
                  {" — "}
                  {/* Cambio a research: advertencia verbatim del tinte (D-92). */}
                  {variant === "research" ? t("cards.hitl.researchWarning") : hint}
                </>
              )}
            </div>

            {/* Tools CAD (09-16): árbol como pasos, script ÍNTEGRO + diff, o coste (D-150/D-115). */}
            {isCad ? <CadHitlContent tool={tool} payload={payload} /> : null}
            {isAdmin ? <SkillHitlContent tool={tool} payload={payload} /> : null}
            {isMdo ? <MdoScenarioHitlContent payload={payload} /> : null}
            {isNotebook ? <NotebookHitlContent payload={payload} /> : null}
            {isExploration ? <ExplorationHitlContent payload={payload} /> : null}
            {/* Edición con diff (11-32, D-207/D-115): diff por sección, prueba, hallazgos y geometría. */}
            {isEdit ? <EditHitlContent tool={tool} payload={payload} onUnreadable={markEditUnreadable} /> : null}
            {/* Propuestas de Systems Engineering (16-04, D-319/D-322/D-323): diff por sección, rastro y avisos de autoridad. */}
            {isSystem ? <SystemHitlContent tool={tool} payload={payload} onUnreadable={markEditUnreadable} /> : null}
            {/* Lanzamiento de campaña (WR-05): hojas, topes, deriva aceptada resaltada y avisos del plan. */}
            {tool === CAMPAIGN_HITL_TOOL ? <CampaignRunContent payload={payload} /> : null}
            {/* Campaña multipunto (23-09, D-477..D-480): acción por modo, origen heredado, causa del reintento y coste total. */}
            {isMultipoint ? <MultipointCampaignRunContent payload={payload} /> : null}
            {/* Guardado de versión de QUO (11.5-47, D-221/D-115): diff completo de nodos, conexiones y parámetros. */}
            {isPipelineSave ? <PipelineSaveHitlContent payload={payload} onUnreadable={markEditUnreadable} /> : null}
            {/* Paquetes de Python (11-28, D-198): la lista COMPLETA antes de instalar nada. */}
            {isPackageInstall ? (
              <PackageInstallCard
                variant="hitl"
                payload={payload}
                allowBuild={allowBuild}
                onAllowBuildChange={setAllowBuild}
                disabled={disabled}
              />
            ) : null}
            {tool === "uninstall_python_package" ? <PackageUninstallContent payload={payload} /> : null}

            {/* Presupuesto HF visible en mono con unidad (D-93). */}
            {budget ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "11px",
                    textTransform: "uppercase",
                    letterSpacing: "0.12em",
                    color: "var(--ink-dim)",
                  }}
                >
                  {t("cards.hitl.budgetLabel")}
                </span>
                <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "14px", color: "var(--ink-primary)" }}>
                  {budget}
                </span>
              </div>
            ) : null}

            {/* EL CONTROL (D-115/D-117): comando resuelto, cwd y fichero íntegro. Si el
                payload no se puede leer, se dice — jamás un bloque vacío que parezca
                "no hay nada que revisar". */}
            {isCommand ? (
              commandData ? (
                <CommandDetails data={commandData} />
              ) : (
                <PayloadNotice text={t("cards.hitl.payloadUnavailable")} tone="error" />
              )
            ) : null}

            {/* ResidualSpec/código INERTE en bloque mono sobre --surface-3 (D-91). */}
            {variant === "residual" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <WarningBadge text={t("cards.hitl.inertBadge")} />
                <pre
                  style={{
                    margin: 0,
                    padding: "10px 12px",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--surface-3)",
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-muted)",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  {hint}
                </pre>
                <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
                  {t("cards.hitl.residualHint")}
                </span>
              </div>
            ) : null}

            {/* recommend_candidate: veredicto aprobado visible o razón del bloqueo (D-79). */}
            {variant === "recommend" ? (
              approvedVerdict ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <SuccessBadge text={t("cards.hitl.verdictApprovedBadge")} />
                  <span
                    title={approvedVerdict.run_id}
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "12px",
                      color: "var(--electric)",
                      borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
                    }}
                  >
                    run {approvedVerdict.run_id}
                  </span>
                </div>
              ) : (
                <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", color: "var(--warning)", lineHeight: 1.5 }}>
                  {t("cards.hitl.requiresApprovedVerdict")}
                </div>
              )
            ) : null}
          </div>
        </div>
      </div>

      {/* Botones SIEMPRE fuera de las zonas de scroll, al fondo de la card (UI-SPEC §5.6).
          Sin foco inicial, sin atajo de teclado, sin temporizador y sin memoria de
          decisiones: el reflejo de aprobar es lo único que hay que proteger (D-117). */}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          onClick={() => !approveDisabled && approve()}
          disabled={approveDisabled}
          title={packageBlocked ?? editBlocked ?? systemBlocked ?? saveBlocked ?? multipointBlocked ?? mdoBlocked ?? notebookBlocked ?? explorationBlocked ?? undefined}
          className="hitl-focusable"
          style={{
            flex: 1,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            padding: "9px 12px",
            borderRadius: "var(--radius-md)",
            // Regla de seguridad de color (UI-SPEC §Color, D-117): en el ÚNICO control
            // del camino de comandos el CTA es NEUTRO — sin electric y sin glow. Un botón
            // brillante en el sitio donde no hay segunda línea de defensa entrena la
            // aprobación automática. Es la excepción deliberada y vinculante al patrón
            // "Aprobar" del HitlCard estándar: no es un descuido de estilo, no lo "arregles".
            border: neutral ? "1px solid rgba(255,255,255,0.10)" : "none",
            cursor: approveDisabled ? "not-allowed" : "pointer",
            opacity: approveDisabled ? 0.4 : 1,
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            color: neutral ? "var(--ink-primary)" : approveIsError ? "#fff" : "var(--surface-0)",
            background: neutral ? "var(--surface-3)" : approveIsError ? "var(--error)" : "var(--electric)",
            boxShadow: neutral || approveIsError ? "none" : "var(--glow-electric)",
          }}
        >
          <CheckCircle size={15} /> {approveLabel}
        </button>
        <button
          onClick={() => !disabled && onRespond(false)}
          disabled={disabled}
          className="hitl-focusable"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            padding: "9px 14px",
            borderRadius: "var(--radius-md)",
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.4 : 1,
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            color: "var(--error)",
            background: "transparent",
            border: "1px solid color-mix(in oklch, var(--error) 40%, transparent)",
          }}
        >
          {/* El rechazo del comando lleva sustantivo: en el diálogo de seguridad
              crítico, un verbo suelto es ambiguo justo donde no puede serlo. */}
          <XCircle size={15} /> {isCommand ? t("cards.hitl.rejectCommand") : isPipelineSave ? t("pipeline.quo.saveReject") : isEdit ? t("agent.edit.reject") : t("cards.hitl.reject")}
        </button>
      </div>
    </div>
  );
}

export default HitlCard;
