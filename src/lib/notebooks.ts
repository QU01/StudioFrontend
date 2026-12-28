// Notebooks (ADR 0023): cliente de /api/notebooks. Los tipos y los eventos están en `notebooksModel.ts`.
import { API_BASE } from "@/lib/api";
import { fetchWithAuth } from "@/lib/auth";
import type { Execution, Kernel, NotebookOp, NotebookRow, RawCell, RawSnapshot } from "./notebooksModel";

export * from "./notebooksModel";

export type EnvState = "ready" | "outdated" | "installing" | "missing" | "broken" | "no_python" | "unsupported_python";

export interface EnvStatus {
  state: EnvState;
  path: string;
  packages: number;
  python_url: string;
  python_version?: string | null;
  supported: [string, string];
  rejected: { command: string; version: string; reason: string }[];
  job: {
    status: "running" | "done" | "error";
    mode: "install" | "update" | "repair";
    step: "creating" | "downloading" | "unpacking" | "extras" | "testing" | null;
    progress: number;
    detail: string | null;
    error: string | null;
    log: string;
    failed_extras: { package: string; reason: string[] }[];
  } | null;
}

export class NotebookApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/notebooks${path}`, {
      method,
      ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new NotebookApiError("offline", 0, "offline");
  }
  if (!res.ok) {
    const detail = ((await res.json().catch(() => null)) as { detail?: unknown } | null)?.detail;
    const d = detail && typeof detail === "object" ? (detail as { code?: string; message?: string }) : null;
    throw new NotebookApiError(d?.message ?? (typeof detail === "string" ? detail : `HTTP ${res.status}`), res.status, d?.code ?? null);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const notebooksApi = {
  list: () => request<{ notebooks: NotebookRow[]; max_kernels: number }>(""),
  create: (name?: string) => request<{ id: string }>("", "POST", { name }),
  example: () => request<{ id: string }>("", "POST", { example: true }),
  import: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ id: string }>("/import", "POST", form);
  },
  /** También renueva el token si caducó: `fetchWithAuth` lo hace y el WebSocket no puede. */
  read: (id: string) => request<RawSnapshot>(`/${id}`),
  patch: (id: string, body: { name?: string; chat_session_id?: string | null }) =>
    request<{ name: string; chat_session_id: string | null }>(`/${id}`, "PATCH", body),
  remove: (id: string) => request<void>(`/${id}`, "DELETE"),
  duplicate: (id: string) => request<{ id: string }>(`/${id}/duplicate`, "POST"),
  ops: (id: string, ops: NotebookOp[], client: string) =>
    request<{ seq: number; conflicts: RawCell[]; shas: Record<string, string> }>(`/${id}/ops`, "POST", { ops, client }),
  run: (id: string, cellIds: string[]) => request<{ executions: Execution[] }>(`/${id}/run`, "POST", { cell_ids: cellIds }),
  kernel: (id: string, action: "start" | "stop" | "restart" | "interrupt") => request<Kernel>(`/${id}/kernel/${action}`, "POST"),
  auto: (id: string, enabled: boolean) => request<Kernel>(`/${id}/auto`, "POST", { enabled }),
  cursor: (id: string, op: "complete" | "inspect", code: string, pos: number) =>
    request<Record<string, unknown>>(`/${id}/cursor`, "POST", { op, code, pos }),
  env: (refresh = false) => request<EnvStatus>(`/env${refresh ? "?refresh=true" : ""}`),
  envExtras: () => request<{ extras: string[] }>("/env/extras"),
  envPrepare: (mode: "install" | "update" | "repair", reinstall: string[] = []) => request<unknown>("/env", "POST", { mode, reinstall }),
  async download(id: string): Promise<{ name: string; blob: Blob }> {
    const res = await fetchWithAuth(`${API_BASE}/api/notebooks/${id}/download`);
    if (!res.ok) throw new NotebookApiError(`HTTP ${res.status}`, res.status, null);
    const found = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("Content-Disposition") ?? "");
    return { name: found ? decodeURIComponent(found[1]) : "notebook.ipynb", blob: await res.blob() };
  },
};
