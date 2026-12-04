"use client";

// Firma por grupo de las hojas sin modelo (fase 22, Plan 22-14; D-451..D-454, SYS-53).
//
//   · Un grupo es `(node_id, documento)` (D-451): los valores de un mismo nodo que citan el mismo
//     `attachment_id`. Los grupos y su clase (`estado`) los calcula el servidor en
//     `POST /{name}/external-signatures/preview`; el panel nunca los fabrica.
//   · El panel no guarda copia de los grupos: `ReviewView` es dueña del informe (lo necesita para la
//     puerta de publicación) y se lo devuelve como `preview`. Un único efecto por `previewKey` pide la
//     vista previa y la entrega con `onGroupsChange({key, groups, error})`. «Cargando» se deriva
//     (`preview.key !== previewKey`), nunca se escribe en el cuerpo del efecto.
//   · Una confirmación vale para un grupo sólo mientras coincide con sus huellas frescas
//     (`grupo_sha256` y `evidencia_sha256`); si ya no coincide, se ignora (no se borra en un efecto).
//   · `valor_cambiado` resalta las filas cambiadas antes → después y enseña el grupo ENTERO (D-452);
//     `documento_cambiado` enseña el documento anterior y el nuevo con «Los valores coinciden» (D-454).
//   · Firmante: el usuario de la sesión (`useAuth()`), sólo como texto. No hay campo de autor: el
//     servidor lo saca del JWT (T-22-30, D-301).
//   · Copias verificables de hasta 5 MB (`human_records.MAX_EVIDENCE_BYTES`, T-22-31) o enlace a un
//     artefacto CAD guardado (D-453). Todo texto del servidor se pinta como nodo de texto.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CircleAlert, CircleCheck, Download, FileWarning, History, Link2, PenLine, Upload } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth/AuthContext";
import { Notice } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import {
  downloadExternalBlob,
  linkExternalCadBlob,
  previewExternalSignatures,
  uploadExternalBlob,
  type HumanWriteResult,
} from "@/lib/systems";
import type {
  ExternalBlobInfo,
  ExternalGroupMagnitude,
  ExternalSignatureConfirm,
  ExternalSignatureGroupPreview,
  ExternalSignatureStatus,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

/** Tope de una copia verificable: `human_records.MAX_EVIDENCE_BYTES` (5 000 000 bytes, T-22-31). */
export const MAX_FILE_BYTES = 5_000_000;
/** Tope de la nota de una confirmación (`external_signatures.MAX_NOTA`). */
const NOTE_MAX = 2000;
const SHA256_RE = /^[0-9a-f]{64}$/;
const MONO = "var(--quasar-font-mono)";

/** Informe de una vista previa, con la clave de la petición a la que responde. */
export type SignaturePreviewReport = {
  key: string;
  /** `null` si la vista previa falló. */
  groups: ExternalSignatureGroupPreview[] | null;
  error: string | null;
};

export interface ExternalSignaturePanelProps {
  systemName: string;
  baseVersion: string | null;
  /** Versión que se va a publicar (semver) o `null` mientras no lo sea: acota la herencia a sus antecesoras. */
  targetVersion: string | null;
  spec: SystemSpecJson;
  previewKey: string;
  preview: SignaturePreviewReport | null;
  onGroupsChange: (report: SignaturePreviewReport) => void;
  onRetry: () => void;
  confirmations: Record<string, ExternalSignatureConfirm>;
  onConfirmChange: (next: Record<string, ExternalSignatureConfirm>) => void;
}

const STATUS_VISUAL: Record<ExternalSignatureStatus, { tone: Tone; icon: typeof CircleCheck }> = {
  heredada: { tone: "success", icon: History },
  pendiente: { tone: "warning", icon: PenLine },
  valor_cambiado: { tone: "warning", icon: CircleAlert },
  documento_cambiado: { tone: "info", icon: FileWarning },
};

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const cellStyle: CSSProperties = {
  padding: "6px 8px",
  fontSize: 13,
  lineHeight: 1.4,
  borderTop: "1px solid var(--sys-divider)",
  textAlign: "left",
  verticalAlign: "top",
  overflowWrap: "anywhere",
};
const thStyle: CSSProperties = { ...cellStyle, ...labelStyle, borderTop: "none" };
const inputStyle: CSSProperties = {
  height: 36,
  padding: "0 10px",
  borderRadius: 10,
  border: "1px solid var(--sys-control-border)",
  background: "var(--surface-0)",
  color: "var(--ink-primary)",
  fontFamily: MONO,
  fontSize: 13,
  minWidth: 0,
};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function short(hash: string | null | undefined): string {
  return hash ? hash.slice(0, 12) : "—";
}

function valueText(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** «Página 3 · Tabla 2 · Figura 4 · cita» con las claves presentes del localizador. */
function locatorText(t: Translate, m: ExternalGroupMagnitude): string {
  const parts: string[] = [];
  if (m.pagina !== undefined) parts.push(t("systems.external.locator.pagina", { n: m.pagina }));
  if (m.tabla !== undefined) parts.push(t("systems.external.locator.tabla", { n: m.tabla }));
  if (m.figura !== undefined) parts.push(t("systems.external.locator.figura", { n: String(m.figura) }));
  if (m.cita) parts.push(m.cita);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

/** Motivo legible de un rechazo de `uploadExternalBlob` / `linkExternalCadBlob`. */
function writeFailure(res: HumanWriteResult<ExternalBlobInfo>): string | null {
  if ("ok" in res) return null;
  if ("conflict" in res) return res.conflict.mensaje || res.conflict.regla;
  return res.validationErrors.map((f) => f.mensaje || f.regla).join("; ");
}

/** La confirmación guardada sigue valiendo para el grupo: mismas huellas frescas (T-22-32). */
export function confirmationMatches(
  group: ExternalSignatureGroupPreview,
  c: ExternalSignatureConfirm | undefined,
): boolean {
  return c !== undefined && c.grupo_sha256 === group.grupo_sha256 && c.evidencia_sha256 === group.evidencia_sha256;
}

// ── Copia verificable: subir un fichero o enlazar un artefacto CAD (D-453) ──────

/**
 * Controles para guardar la copia verificable de un documento: subir un fichero (tope de 5 MB antes de
 * enviar) o copiar un artefacto de una invocación CAD terminada. `onStored` recibe el SHA-256 de 64
 * hexadecimales que guardó el servidor, que es el `attachment_id` que citan los valores.
 */
export function ExternalDocumentControls({
  systemName,
  onStored,
  disabled = false,
}: {
  systemName: string;
  onStored: (info: ExternalBlobInfo) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [cadOpen, setCadOpen] = useState(false);
  const [invocation, setInvocation] = useState("");
  const [artifact, setArtifact] = useState("");
  const [linking, setLinking] = useState(false);
  const off = disabled || systemName.trim() === "";
  const artifactSha = artifact.trim().toLowerCase();
  const canLink = !off && !linking && invocation.trim() !== "" && SHA256_RE.test(artifactSha);

  async function onFile(file: File | null) {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      toast.error(t("systems.evidence.tooLarge"));
      return;
    }
    setUploading(true);
    try {
      const res = await uploadExternalBlob(systemName, file);
      const failure = writeFailure(res);
      if ("ok" in res) onStored(res.entry);
      else toast.error(`${t("systems.external.uploadFailed")}: ${failure ?? ""}`);
    } catch (e) {
      toast.error(`${t("systems.external.uploadFailed")}: ${errorText(e)}`);
    } finally {
      setUploading(false);
    }
  }

  async function link() {
    if (!canLink) return;
    setLinking(true);
    try {
      const res = await linkExternalCadBlob(systemName, invocation.trim(), artifactSha);
      const failure = writeFailure(res);
      if ("ok" in res) {
        onStored(res.entry);
        setCadOpen(false);
        setInvocation("");
        setArtifact("");
      } else {
        toast.error(`${t("systems.external.linkCadFailed")}: ${failure ?? ""}`);
      }
    } catch (e) {
      toast.error(`${t("systems.external.linkCadFailed")}: ${errorText(e)}`);
    } finally {
      setLinking(false);
    }
  }

  return (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
          aria-label={t("systems.external.upload")}
        />
        <SysButton
          variant="secondary"
          size="compact"
          icon={Upload}
          loading={uploading}
          disabled={off}
          onClick={() => fileRef.current?.click()}
        >
          {uploading ? t("systems.external.uploading") : t("systems.external.upload")}
        </SysButton>
        <SysButton
          variant="ghost"
          size="compact"
          icon={Link2}
          disabled={off}
          aria-expanded={cadOpen}
          onClick={() => setCadOpen((o) => !o)}
        >
          {t("systems.external.linkCad")}
        </SysButton>
      </div>
      {cadOpen ? (
        <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
          <input
            value={invocation}
            onChange={(e) => setInvocation(e.target.value)}
            placeholder="invocation_id"
            aria-label={`${t("systems.external.linkCad")} · invocation_id`}
            maxLength={80}
            spellCheck={false}
            autoComplete="off"
            className={FOCUS_RING}
            style={{ ...inputStyle, width: 200 }}
          />
          <input
            value={artifact}
            onChange={(e) => setArtifact(e.target.value)}
            placeholder="artifact_sha256"
            aria-label={`${t("systems.external.linkCad")} · artifact_sha256`}
            maxLength={64}
            spellCheck={false}
            autoComplete="off"
            className={FOCUS_RING}
            style={{ ...inputStyle, flex: "1 1 320px" }}
          />
          <SysButton variant="secondary" size="compact" loading={linking} disabled={!canLink} onClick={() => void link()}>
            {t("systems.external.linkCad")}
          </SysButton>
        </div>
      ) : null}
    </div>
  );
}

// ── Panel ─────────────────────────────────────────────────────────────────────

export function ExternalSignaturePanel({
  systemName,
  baseVersion,
  targetVersion,
  spec,
  previewKey,
  preview,
  onGroupsChange,
  onRetry,
  confirmations,
  onConfirmChange,
}: ExternalSignaturePanelProps) {
  const t = useT();
  const { user } = useAuth();
  const [notes, setNotes] = useState<Record<string, string>>({});

  // Vista previa de los grupos por clave de petición (T-22-32). Nada síncrono en el cuerpo del efecto:
  // «cargando» se deriva de que el informe no responda a la clave actual.
  useEffect(() => {
    let cancelled = false;
    previewExternalSignatures(systemName, spec, baseVersion, targetVersion).then(
      (groups) => {
        if (!cancelled) onGroupsChange({ key: previewKey, groups, error: null });
      },
      (e: unknown) => {
        if (!cancelled) onGroupsChange({ key: previewKey, groups: null, error: errorText(e) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [previewKey, systemName, spec, baseVersion, targetVersion, onGroupsChange]);

  const loading = preview?.key !== previewKey;
  const groups = !loading && preview ? preview.groups : null;
  const failed = !loading && groups === null;

  const confirm = (g: ExternalSignatureGroupPreview, on: boolean) => {
    const next = { ...confirmations };
    if (on) {
      const nota = (notes[g.group_id] ?? "").trim();
      // Foto de las huellas del servidor: lo único que se envía al publicar.
      next[g.group_id] = {
        group_id: g.group_id,
        node_id: g.node_id,
        grupo_sha256: g.grupo_sha256,
        evidencia_sha256: g.evidencia_sha256,
        nota: nota === "" ? null : nota,
      };
    } else {
      delete next[g.group_id];
    }
    onConfirmChange(next);
  };

  const setNote = (g: ExternalSignatureGroupPreview, text: string) => {
    setNotes((prev) => ({ ...prev, [g.group_id]: text }));
    const current = confirmations[g.group_id];
    if (confirmationMatches(g, current)) {
      const nota = text.trim();
      onConfirmChange({ ...confirmations, [g.group_id]: { ...current, nota: nota === "" ? null : nota } });
    }
  };

  const onStoredFor = (g: ExternalSignatureGroupPreview) => (info: ExternalBlobInfo) => {
    if (info.sha256 === g.doc_ref) {
      // La copia ya está: se vuelve a leer la vista previa para ver `blob_presente`.
      onRetry();
      return;
    }
    toast.error(`${t("systems.external.uploadFailed")}: sha256 ${short(info.sha256)} ≠ ${short(g.doc_ref)}`);
  };

  const renderMagnitudes = (g: ExternalSignatureGroupPreview) => {
    const changed = new Set((g.cambios_valores ?? []).map((c) => c.nombre));
    const params = Object.entries(g.parametros ?? {});
    if (g.magnitudes.length === 0 && params.length === 0) return null;
    const highlight: CSSProperties = { background: TONES.warning.emphasis?.bg, color: TONES.warning.emphasis?.text };
    return (
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>{t("systems.form.fields.nombre")}</th>
              <th style={thStyle}>{t("systems.form.fields.value")}</th>
              <th style={thStyle}>{t("systems.form.fields.unit")}</th>
              <th style={thStyle}>{t("systems.external.locator.title")}</th>
            </tr>
          </thead>
          <tbody>
            {g.magnitudes.map((m, i) => {
              const hl = changed.has(m.nombre);
              return (
                <tr key={`m${i}`} style={hl ? highlight : undefined}>
                  <td style={{ ...cellStyle, fontFamily: MONO }}>{m.nombre}</td>
                  <td style={{ ...cellStyle, fontFamily: MONO, fontWeight: hl ? 600 : undefined }}>{valueText(m.valor)}</td>
                  <td style={{ ...cellStyle, fontFamily: MONO }}>{m.unidad ?? "—"}</td>
                  <td style={cellStyle}>{locatorText(t, m)}</td>
                </tr>
              );
            })}
            {params.map(([k, v]) => {
              const hl = changed.has(k);
              return (
                <tr key={`p${k}`} style={hl ? highlight : undefined}>
                  <td style={{ ...cellStyle, fontFamily: MONO }}>{k}</td>
                  <td style={{ ...cellStyle, fontFamily: MONO, fontWeight: hl ? 600 : undefined }}>{valueText(v)}</td>
                  <td style={cellStyle}>—</td>
                  <td style={cellStyle}>{t("systems.external.parameters")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const renderChanges = (g: ExternalSignatureGroupPreview) => {
    const rows = g.cambios_valores ?? [];
    if (g.estado !== "valor_cambiado" || rows.length === 0) return null;
    return (
      <div className="flex flex-col" style={{ gap: 6 }}>
        <span style={labelStyle}>{t("systems.external.changedValues")}</span>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>{t("systems.form.fields.nombre")}</th>
              <th style={thStyle}>{t("systems.external.before")}</th>
              <th style={thStyle}>{t("systems.external.after")}</th>
              <th style={thStyle}>{t("systems.form.fields.unit")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c, i) => (
              <tr key={`c${i}`}>
                <td style={{ ...cellStyle, fontFamily: MONO }}>{c.nombre}</td>
                <td style={{ ...cellStyle, fontFamily: MONO, color: "var(--ink-muted)", textDecoration: "line-through" }}>
                  {valueText(c.antes)}
                </td>
                <td style={{ ...cellStyle, fontFamily: MONO, color: TONES.warning.text, fontWeight: 600 }}>{valueText(c.despues)}</td>
                <td style={{ ...cellStyle, fontFamily: MONO }}>{c.unidad ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderDocumentChange = (g: ExternalSignatureGroupPreview) => {
    if (g.estado !== "documento_cambiado") return null;
    return (
      <div
        className="flex flex-col"
        style={{
          gap: 6,
          padding: 12,
          borderRadius: 12,
          border: `1px solid ${TONES.warning.emphasis?.border ?? "var(--sys-divider)"}`,
          background: TONES.warning.emphasis?.bg,
        }}
      >
        <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
          <span style={labelStyle}>{t("systems.external.previousDocument")}</span>
          <code style={{ fontFamily: MONO, fontSize: 12, textDecoration: "line-through", color: "var(--ink-muted)" }}>
            {short(g.documento_anterior)}
          </code>
          <span style={labelStyle}>{t("systems.external.newDocument")}</span>
          <code style={{ fontFamily: MONO, fontSize: 12, color: TONES.warning.emphasis?.text }}>{short(g.documento_nuevo ?? g.doc_ref)}</code>
        </div>
        {g.valores_coinciden ? (
          <span>
            <StatusChip tone="success" icon={CircleCheck} label={t("systems.external.valuesMatch")} />
          </span>
        ) : null}
      </div>
    );
  };

  const renderGroup = (g: ExternalSignatureGroupPreview) => {
    const visual = STATUS_VISUAL[g.estado] ?? STATUS_VISUAL.pendiente;
    const inherited = g.estado === "heredada";
    const confirmed = confirmationMatches(g, confirmations[g.group_id]);
    const missingBlob = g.blob_presente === false;
    const checkId = `sys-ext-confirm-${g.group_id}`;
    const noteId = `sys-ext-note-${g.group_id}`;
    return (
      <li key={g.group_id}>
        <SysCard
          padding={16}
          borderColor={!inherited && !confirmed ? TONES.warning.emphasis?.border : undefined}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div className="flex flex-wrap items-center justify-between" style={{ gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                <span style={{ fontFamily: MONO }}>{g.node_id}</span>
                {" · "}
                <span style={{ fontFamily: MONO, color: "var(--ink-muted)" }}>{g.ec_id}</span>
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-muted)", overflowWrap: "anywhere" }}>
                {t("systems.external.document")}: {g.etiqueta_documento || short(g.doc_ref)}{" "}
                <code style={{ fontFamily: MONO }}>({short(g.doc_ref)})</code>
              </div>
            </div>
            <div className="flex items-center" style={{ gap: 8 }}>
              {confirmed && !inherited ? (
                <StatusChip tone="success" icon={CircleCheck} label={t("systems.external.confirmed")} />
              ) : null}
              <StatusChip tone={visual.tone} icon={visual.icon} label={t(`systems.external.statuses.${g.estado}`)} />
            </div>
          </div>
          {inherited ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--ink-muted)" }}>
              {t("systems.external.inheritedFrom", {
                version: g.version_origen ?? "—",
                autor: g.autor ?? "—",
              })}
              {g.fecha ? ` · ${g.fecha}` : ""}
            </p>
          ) : null}
          {renderDocumentChange(g)}
          {renderChanges(g)}
          {renderMagnitudes(g)}
          {missingBlob ? (
            <div className="flex flex-col" style={{ gap: 8 }}>
              <Notice tone="warn">{t("systems.external.missingBlob")}</Notice>
              <ExternalDocumentControls systemName={systemName} onStored={onStoredFor(g)} />
            </div>
          ) : baseVersion !== null ? (
            <span>
              <SysButton
                variant="ghost"
                size="compact"
                icon={Download}
                onClick={() => {
                  void downloadExternalBlob(systemName, baseVersion, g.doc_ref).then((ok) => {
                    if (!ok) toast.error(t("systems.vcrm.downloadFailed"));
                  });
                }}
              >
                {t("systems.external.download")}
              </SysButton>
            </span>
          ) : null}
          {!inherited ? (
            <div className="flex flex-col" style={{ gap: 8 }}>
              <label htmlFor={noteId} style={labelStyle}>
                {t("systems.external.note")}
              </label>
              <textarea
                id={noteId}
                value={notes[g.group_id] ?? confirmations[g.group_id]?.nota ?? ""}
                maxLength={NOTE_MAX}
                rows={2}
                onChange={(e) => setNote(g, e.target.value)}
                className={FOCUS_RING}
                style={{ ...inputStyle, height: "auto", padding: "8px 10px", fontFamily: "var(--quasar-font-sans)", resize: "vertical" }}
              />
              <label
                htmlFor={checkId}
                className="inline-flex items-center"
                style={{ gap: 8, minHeight: 36, fontSize: 14, color: "var(--ink-primary)", cursor: "pointer" }}
              >
                <input
                  id={checkId}
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => confirm(g, e.target.checked)}
                  className={FOCUS_RING}
                  style={{ width: 16, height: 16, accentColor: "var(--electric)" }}
                />
                {t("systems.external.confirm")}
              </label>
            </div>
          ) : null}
        </SysCard>
      </li>
    );
  };

  let content;
  if (loading) {
    content = (
      <p aria-busy="true" style={{ margin: 0, fontSize: 14, color: "var(--ink-muted)" }}>
        {t("systems.external.previewLoading")}
      </p>
    );
  } else if (failed) {
    content = (
      <div role="alert" className="flex flex-wrap items-center" style={{ gap: 12 }}>
        <span title={preview?.error ?? undefined} style={{ fontSize: 14, color: TONES.error.text }}>
          {t("systems.external.previewFailed")}
        </span>
        <SysButton variant="secondary" size="compact" className={FOCUS_RING} onClick={onRetry}>
          {t("systems.external.previewRetry")}
        </SysButton>
      </div>
    );
  } else if (groups && groups.length > 0) {
    content = (
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        {groups.map(renderGroup)}
      </ul>
    );
  } else {
    content = <p style={{ margin: 0, fontSize: 14, color: "var(--ink-muted)" }}>{t("systems.common.none")}</p>;
  }

  return (
    <SysCard>
      <section aria-labelledby="sys-ext-sign-title" className="flex flex-col" style={{ gap: 12 }}>
        <div className="flex flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <h2 id="sys-ext-sign-title" style={{ fontSize: 16, fontWeight: 600, margin: 0, color: "var(--ink-primary)" }}>
            {t("systems.external.title")}
          </h2>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            {t("systems.sign.signer")}:{" "}
            <span style={{ color: "var(--ink-primary)", fontWeight: 600 }}>{user?.username || t("systems.common.none")}</span>
          </span>
        </div>
        {content}
      </section>
    </SysCard>
  );
}
