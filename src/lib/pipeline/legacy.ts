import { DJANGO_API_BASE, getAccessToken } from "@/lib/auth";
import type { PipelineApi } from "./api";
import { createAuthedFetch } from "./channels";
import type { OpenDocument, ProjectRef } from "./contracts";
import type { IndexSyncOptions } from "./indexSync";

/**
 * A Django pipeline created before the local-first redesign (D-216): it carries its graph in
 * `nodes`/`edges` and has no `local_id` yet. The server keeps it untouched; opening it imports a
 * local copy and only then links the row through the metadata index.
 */
export interface LegacyPipelineRow {
  id: number;
  name: string;
  nodes: unknown[];
  edges: unknown[];
  /** Django project pk, or null. */
  project: number | null;
  updated_at?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";

/** Pipelines that still need importing: graph present and no local id. Offline or signed out: none. */
export async function listLegacyPipelines(opts: IndexSyncOptions = {}): Promise<LegacyPipelineRow[]> {
  if (typeof localStorage === "undefined" || !getAccessToken()) return [];
  const base = (opts.djangoBase ?? DJANGO_API_BASE).replace(/\/+$/, "");
  try {
    const response = await createAuthedFetch(opts.fetchImpl)(`${base}/pipelines/`);
    if (!response.ok) return [];
    const body: unknown = await response.json();
    const list = Array.isArray(body) ? body : isRecord(body) && Array.isArray(body.results) ? body.results : [];
    return list.flatMap((raw): LegacyPipelineRow[] => {
      if (!isRecord(raw) || typeof raw.id !== "number" || !Array.isArray(raw.nodes) || raw.nodes.length === 0) return [];
      if (typeof raw.local_id === "string" && raw.local_id !== "") return [];
      return [{
        id: raw.id, name: typeof raw.name === "string" ? raw.name : `Pipeline ${raw.id}`,
        nodes: raw.nodes, edges: Array.isArray(raw.edges) ? raw.edges : [],
        project: typeof raw.project === "number" ? raw.project : null,
        ...(typeof raw.updated_at === "string" ? { updated_at: raw.updated_at } : {}),
      }];
    });
  } catch { return []; }
}

/**
 * Imports one legacy row through `POST /documents/import-legacy` (the backend is idempotent per
 * `remote_id`), then writes `local_id` and the version back to its Django row. Nothing is deleted
 * on the server, and a failed write-back never prevents opening the document: the outbox and the
 * `legacy_remote_id` lookup in the index sync close the loop later.
 */
export async function importLegacy(
  api: Pick<PipelineApi, "importLegacy" | "listProjects" | "listVersions">,
  row: LegacyPipelineRow,
  opts: IndexSyncOptions = {},
): Promise<OpenDocument> {
  let project: ProjectRef | null = null;
  if (row.project !== null) {
    const projects = await api.listProjects().catch((): ProjectRef[] => []);
    project = projects.find(p => p.remote_id === row.project) ?? { remote_id: row.project, name: `Proyecto ${row.project}` };
  }
  const document = await api.importLegacy({ remote_id: row.id, name: row.name, nodes: row.nodes, edges: row.edges, ...(project ? { project } : {}) });
  try {
    const sha256 = (await api.listVersions(document.doc_id, 0, 1).catch(() => null))?.items[0]?.sha256;
    const base = (opts.djangoBase ?? DJANGO_API_BASE).replace(/\/+$/, "");
    const response = await createAuthedFetch(opts.fetchImpl)(`${base}/pipelines/${row.id}/`, {
      method: "PATCH",
      body: JSON.stringify({ local_id: document.doc_id, current_version: document.head_version, ...(sha256 ? { sha256 } : {}), last_origin: "usuario" }),
    });
    if (!response.ok) console.warn(`Pipeline index: Django answered ${response.status} while linking legacy pipeline ${row.id}`);
  } catch (error) {
    console.warn("Pipeline index: could not link the legacy pipeline yet; it opens locally anyway", error);
  }
  return document;
}
