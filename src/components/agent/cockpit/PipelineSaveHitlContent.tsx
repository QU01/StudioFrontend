"use client";

// PipelineSaveHitlContent (11.5-47; 11.5-UI-SPEC S13; D-221, D-115) — el CUERPO de la tarjeta HITL de
// `pipeline_save_version`. `HitlCard` lo despacha por NOMBRE de tool, igual que `EditHitlContent`.
//
// QUO nunca guarda directamente: el backend calcula el diff COMPLETO (nodos, conexiones y parámetros)
// respecto a la versión base y lo manda en el payload `{doc_id, name, base_version, next_version,
// graph_sha256, diff_sections}`. Aquí no se calcula nada: `DiffView` es el único intérprete del diff,
// con todas las secciones y el contenido nuevo íntegro (D-115). Un payload ilegible no se pinta a
// medias: `pipelineSaveBlockedReason` es la fuente PURA del bloqueo, así que la tarjeta nace con
// «Guardar versión» deshabilitado en vez de apagarlo después de un efecto (D-117).
//
// Si el guardado se aprueba y otra versión ganó mientras tanto, la tool devuelve `outcome: "conflict"`:
// `PipelineSaveConflictNotice` lo dice sin haber guardado nada.

import { useEffect, useRef } from "react";

import { Notice } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { parseToolResult } from "@/stores/agentStream";
import { DiffView, type DiffSection } from "./DiffView";

/** Tool cuya aprobación pinta este componente. */
export const PIPELINE_SAVE_TOOL = "pipeline_save_version";

export interface PipelineSavePayload {
  docId: string;
  name: string;
  baseVersion: number;
  nextVersion: number;
  sections: DiffSection[];
}

const STATUSES = new Set(["changed", "unchanged", "added", "removed"]);
const SECTION_LABELS: Record<string, string> = {
  nodes: "pipeline.quo.diffNodes",
  edges: "pipeline.quo.diffEdges",
  params: "pipeline.quo.diffParams",
};

function readableSection(section: unknown): section is DiffSection {
  if (!section || typeof section !== "object") return false;
  const s = section as Record<string, unknown>;
  return (
    typeof s.id === "string" &&
    STATUSES.has(s.status as string) &&
    typeof s.diff === "string" &&
    (s.added == null || typeof s.added === "number") &&
    (s.removed == null || typeof s.removed === "number") &&
    (s.fullContent == null || typeof s.fullContent === "string")
  );
}

/** Lectura DEFENSIVA del payload (llega como `unknown` del WS): `null` = ilegible. */
export function readPipelineSavePayload(payload: Record<string, unknown> | undefined): PipelineSavePayload | null {
  if (!payload) return null;
  const { doc_id, name, base_version, next_version, diff_sections } = payload;
  if (typeof doc_id !== "string" || !doc_id || typeof name !== "string") return null;
  if (typeof base_version !== "number" || typeof next_version !== "number") return null;
  if (!Array.isArray(diff_sections) || diff_sections.length === 0 || !diff_sections.every(readableSection)) return null;
  return { docId: doc_id, name, baseVersion: base_version, nextVersion: next_version, sections: diff_sections };
}

/** Motivo por el que NO se puede aprobar (diff ilegible). `null` = se puede decidir. */
export function pipelineSaveBlockedReason(payload: Record<string, unknown> | undefined, t: Translate): string | null {
  return readPipelineSavePayload(payload) ? null : t("agent.diff.unreadable");
}

export function pipelineSaveApproveLabel(payload: Record<string, unknown> | undefined, t: Translate): string {
  const read = readPipelineSavePayload(payload);
  return t("pipeline.quo.saveApprove", { next: read?.nextVersion ?? "" });
}

/** Aviso del 409: otra versión se guardó mientras la aprobación esperaba. No se guardó nada. */
export function PipelineSaveConflictNotice({ output }: { output: string }) {
  const t = useT();
  const result = parseToolResult(output);
  if (!result || result.outcome !== "conflict") return null;
  const data = result.data as { current_version?: unknown } | undefined;
  const version = typeof data?.current_version === "number" ? data.current_version : result.revision;
  if (typeof version !== "number") return null;
  return <Notice tone="warn">{t("pipeline.quo.saveConflict", { version })}</Notice>;
}

export function PipelineSaveHitlContent({
  payload,
  result,
  onUnreadable,
}: {
  payload: Record<string, unknown> | undefined;
  /** Salida de la tool una vez decidida: si trae un conflicto, se avisa. */
  result?: string;
  onUnreadable?: () => void;
}) {
  const t = useT();
  const read = readPipelineSavePayload(payload);
  const notified = useRef(false);
  useEffect(() => {
    if (!read && !notified.current) {
      notified.current = true;
      onUnreadable?.();
    }
  }, [read, onUnreadable]);

  if (!read) return <Notice tone="err">{t("agent.diff.unreadable")}</Notice>;

  // El backend identifica las secciones por clave técnica; la tarjeta las rotula en el idioma activo.
  const sections = read.sections.map((section) =>
    SECTION_LABELS[section.id] ? { ...section, id: t(SECTION_LABELS[section.id]) } : section,
  );

  return (
    <div className="flex flex-col gap-2" data-pipeline-save={read.docId}>
      <p className="m-0 text-sm font-semibold text-[var(--ink-primary)]">
        {t("pipeline.quo.saveTitle", { next: read.nextVersion, name: read.name })}
      </p>
      <p className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.quo.saveBody", { base: read.baseVersion })}</p>
      <DiffView
        sections={sections}
        mode="versions"
        baseLabel={`v${read.baseVersion}`}
        nextLabel={`v${read.nextVersion}`}
        showFullContent
        onUnreadable={onUnreadable}
      />
      {result ? <PipelineSaveConflictNotice output={result} /> : null}
    </div>
  );
}
