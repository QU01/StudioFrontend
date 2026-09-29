"use client";

// SkillHitlContent (ADR 0005, D-164/D-165) — el CUERPO de las cards HITL de administración:
//
//   · `skill_install` (install_skill) / `skill_create` (create_skill): nombre, descripción,
//     origen, lista de ficheros y el **SKILL.md ÍNTEGRO** (más los scripts íntegros si los
//     hay). Una skill es texto que el agente obedecerá en los turnos siguientes: es el
//     análogo exacto del fichero a ejecutar de `run_workspace_command` (D-115), así que se
//     muestra ENTERO, con números de línea, y nunca truncado ni colapsado.
//   · `mcp_install` (install_mcp_server): transporte, comando/args o URL, CLAVES de env y
//     headers (nunca sus valores — son secretos), la lista de tools descubiertas en el
//     handshake y la clase con la que entrarán (consecuente → aprobación por llamada, o
//     sólo lectura).
//   · `kind` desconocido ⇒ aviso: la dirección segura del fallo es la que produce MÁS lectura.
//
// Seguridad: todo se renderiza como texto React escapado (jamás markdown/HTML) y el botón
// de aprobación es NEUTRO (regla D-117/E10: un CTA brillante en un control de seguridad
// entrena el reflejo de aprobar). Copy por `t` bajo `cards.confirm.*`.

import { useT, type Translate } from "@/lib/i18n";

/** Tools de administración con diálogo propio (`_SELF_CONFIRMING_TOOLS`, ADR 0005). */
export const ADMIN_HITL_TOOLS = new Set(["install_skill", "create_skill", "install_mcp_server"]);

export function adminHitlApproveLabel(tool: string, t: Translate): string {
  if (tool === "install_skill") return t("cards.confirm.skillInstallCta");
  if (tool === "create_skill") return t("cards.confirm.skillCreateCta");
  if (tool === "install_mcp_server") return t("cards.confirm.mcpInstallCta");
  return t("cards.confirm.approve");
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asStringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function Label({ text }: { text: string }) {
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

function Notice({ text }: { text: string }) {
  return (
    <div
      role="alert"
      style={{
        padding: "10px 12px",
        borderRadius: "var(--radius-sm)",
        background: "color-mix(in oklch, var(--error) 12%, transparent)",
        border: "1px solid color-mix(in oklch, var(--error) 40%, transparent)",
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "13px",
        color: "var(--ink-primary)",
        lineHeight: 1.5,
      }}
    >
      {text}
    </div>
  );
}

/** Bloque mono ÍNTEGRO con números de línea (mismo contrato que el fichero de un comando). */
function CodeBlock({ title, path, content }: { title: string; path?: string; content: string }) {
  const lines = content.split("\n");
  const gutter = `${String(lines.length).length}ch`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <Label text={title} />
        {path ? (
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>{`— ${path}`}</span>
        ) : null}
      </div>
      <div style={{ maxHeight: "45vh", overflowY: "auto", padding: "10px 12px", borderRadius: "var(--radius-sm)", background: "var(--surface-3)" }}>
        {lines.map((line, i) => (
          <div key={i} style={{ display: "flex", gap: 12, fontFamily: "var(--quasar-font-mono)", fontSize: "12px", lineHeight: 1.5 }}>
            <span style={{ minWidth: gutter, flexShrink: 0, textAlign: "right", color: "var(--ink-dim)", userSelect: "none" }}>{i + 1}</span>
            <span style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--ink-primary)", minWidth: 0 }}>{line || " "}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
      <Label text={k} />
      <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-primary)", wordBreak: "break-all" }}>{v}</span>
    </div>
  );
}

function SkillBody({ p }: { p: Record<string, unknown> }) {
  const t = useT();
  const name = typeof p.name === "string" ? p.name : "?";
  const description = typeof p.description === "string" ? p.description : "";
  const source = typeof p.source === "string" ? p.source : "";
  const files = asStringList(p.files);
  const skillMd = typeof p.skill_md === "string" ? p.skill_md : "";
  const scripts = Array.isArray(p.scripts)
    ? p.scripts
        .map(asRecord)
        .filter((s): s is Record<string, unknown> => s !== null)
        .map((s) => ({ path: String(s.path ?? ""), content: String(s.content ?? "") }))
    : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{t("cards.confirm.skillSubtitle")}</div>
      <Row k={t("cards.confirm.rowSkill")} v={name} />
      {description ? <Row k={t("cards.confirm.rowDescription")} v={description} /> : null}
      {source ? <Row k={t("cards.confirm.rowSource")} v={source} /> : null}
      {files.length > 0 ? <Row k={t("cards.confirm.rowFiles", { n: files.length })} v={files.join("  ·  ")} /> : null}
      {skillMd ? <CodeBlock title={t("cards.confirm.skillMdTitle")} content={skillMd} /> : <Notice text={t("cards.confirm.payloadUnavailable")} />}
      {scripts.map((s) => (
        <CodeBlock key={s.path} title={t("cards.confirm.scriptTitle")} path={s.path} content={s.content} />
      ))}
      {scripts.length > 0 ? (
        <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
          {t("cards.confirm.scriptsNotRun")}
        </div>
      ) : null}
    </div>
  );
}

function McpBody({ p }: { p: Record<string, unknown> }) {
  const t = useT();
  const name = typeof p.name === "string" ? p.name : "?";
  const transport = typeof p.transport === "string" ? p.transport : "?";
  const command = typeof p.command === "string" ? p.command : "";
  const args = asStringList(p.args);
  const url = typeof p.url === "string" ? p.url : "";
  const envKeys = asStringList(p.env_keys);
  const headerKeys = asStringList(p.header_keys);
  const readOnly = p.read_only === true;
  const tools = Array.isArray(p.tools)
    ? p.tools
        .map(asRecord)
        .filter((t): t is Record<string, unknown> => t !== null)
        .map((t) => ({ name: String(t.name ?? ""), description: String(t.description ?? "") }))
    : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{t("cards.confirm.mcpSubtitle")}</div>
      <Row k={t("cards.confirm.rowServer")} v={`${name} (${transport})`} />
      {command ? <Row k={t("cards.confirm.rowCommand")} v={[command, ...args].join(" ")} /> : null}
      {url ? <Row k={t("cards.confirm.rowUrl")} v={url} /> : null}
      {envKeys.length > 0 ? <Row k={t("cards.confirm.rowEnv")} v={envKeys.join(", ") + "  " + t("cards.confirm.valuesHidden")} /> : null}
      {headerKeys.length > 0 ? <Row k={t("cards.confirm.rowHeaders")} v={headerKeys.join(", ") + "  " + t("cards.confirm.valuesHidden")} /> : null}
      <Row
        k={t("cards.confirm.rowClass")}
        v={readOnly ? t("cards.confirm.classReadOnly") : t("cards.confirm.classConsequential")}
      />
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <Label text={t("cards.confirm.toolsDiscovered", { n: tools.length })} />
        {tools.length === 0 ? (
          <Notice text={t("cards.confirm.noTools")} />
        ) : (
          <ul style={{ margin: 0, padding: "8px 12px", listStyle: "none", background: "var(--surface-3)", borderRadius: "var(--radius-sm)", maxHeight: "35vh", overflowY: "auto" }}>
            {tools.map((t) => (
              <li key={t.name} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "3px 0" }}>
                <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--electric)", flexShrink: 0 }}>{`mcp_${name}_${t.name}`}</span>
                <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", color: "var(--ink-muted)" }}>{t.description}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function SkillHitlContent({ payload }: { tool: string; payload?: Record<string, unknown> }) {
  const t = useT();
  const p = asRecord(payload);
  if (!p) return <Notice text={t("cards.confirm.payloadUnavailable")} />;
  const kind = typeof p.kind === "string" ? p.kind : "";
  if (kind === "skill_install" || kind === "skill_create") return <SkillBody p={p} />;
  if (kind === "mcp_install") return <McpBody p={p} />;
  return <Notice text={t("cards.confirm.payloadUnavailable")} />;
}
