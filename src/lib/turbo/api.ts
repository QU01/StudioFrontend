import { API_BASE } from "@/lib/api";
import { fetchWithAuth, getAccessToken } from "@/lib/auth";
// HTTP client for the engine. The one place where the base URL and failure handling live.
//
// QSTUDIO supplies the API base and JWT through its shared authenticated client.
// JSON requests, field binaries and downloads use the same transport.
//
// RULE: if the backend doesn't respond, it gets SAID. Sample data never gets filled in to
// make the screen look alive — in a calibration app, a made-up value is the worst possible
// bug.

export const DEFAULT_API_BASE = API_BASE;

declare global {
  interface Window {
    __turbostudio__?: {
      apiBase?: string;
      token?: string;
      version?: string;
      /** true only inside Electron: the web build has no directory picker. */
      desktop?: boolean;
      platform?: string;
      pickDirectory?: () => Promise<string | null>;
      showItem?: (target: string) => Promise<void>;
      tscase?: {
        read: (filePath: string) => Promise<Record<string, unknown>>;
        save: (
          name: string,
          document: Record<string, unknown>,
        ) => Promise<{ ok: boolean; canceled?: boolean; path?: string }>;
        onOpen: (cb: (filePath: string) => void) => void;
      };
    };
  }
}

/** The bridge Electron's preload injects, or `null` in the browser. */
export function desktop() {
  return typeof window !== "undefined" && window.__turbostudio__?.desktop
    ? window.__turbostudio__
    : null;
}

export function apiBase(): string { return API_BASE; }

export class ApiError extends Error {
  constructor(message: string, readonly status?: number, readonly detail?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

/** The current QSTUDIO access token. Requests use fetchWithAuth, including refresh. */
export function sessionToken(): string | undefined { return getAccessToken() ?? undefined; }

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${apiBase()}/api/turbo${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
  } catch (e) {
    // The common case in development: the backend isn't up. Distinguished from a server
    // error because the fix is different.
    throw new ApiError(
      "Could not reach the QSTUDIO backend.",
    );
  }
  if (!res.ok) {
    let detail: unknown = null;
    try {
      detail = await res.json();
    } catch {
      /* response with no JSON body */
    }
    throw new ApiError(`the engine responded ${res.status}`, res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  health: () => request<{ status: string; version: string }>("/health"),
  binaries: () => request<BinariesReport>("/binaries"),
  deckSchema: (flavor: "MIX" | "AXI") =>
    request<DeckSlot[]>(`/deck/schema?flavor=${flavor}`),
  parseDeck: (text: string) =>
    request<{ model: Record<string, unknown> }>("/deck/parse", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  renderDeck: (model: Record<string, unknown>) =>
    request<{ text: string }>("/deck/render", {
      method: "POST",
      body: JSON.stringify({ model }),
    }),
  deckStarter: (flavor: "MIX" | "AXI") =>
    request<{ flavor: string; deck_text: string; source: string; note: string }>(
      `/deck/starter?flavor=${flavor}`,
    ),
  validateDeck: (text: string) =>
    request<DeckIssue[]>("/deck/validate", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  startRun: (caseId: string, body: Record<string, unknown>) =>
    request<{ run_id: string; status: string; queue_position: number | null }>(
      `/cases/${caseId}/runs`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  listCases: () => request<CaseSummary[]>("/cases"),
  getCase: (id: string) => request<CaseDetail>(`/cases/${id}`),
  createCase: (body: { name: string; flavor: string; deck_text: string }) =>
    request<CaseDetail>("/cases", { method: "POST", body: JSON.stringify(body) }),
  updateCase: (id: string, body: Record<string, unknown>) =>
    request<CaseDetail>(`/cases/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  importRun: (workdir: string, name: string, flavor: string) =>
    request<{ case: CaseSummary; run_id: string; quality: Quality }>("/runs/import", {
      method: "POST",
      body: JSON.stringify({ workdir, name, flavor }),
    }),
  getRun: (runId: string) => request<RunView>(`/runs/${runId}`),
  stopRun: (runId: string, mode: "graceful" | "kill") =>
    request<{ ok: boolean; status: string }>(`/runs/${runId}/stop`, {
      method: "POST",
      body: JSON.stringify({ mode }),
    }),

  // ------------------------------------------------------------- datasets
  exportRun: (runId: string, body: { targets: string[]; formats: string[] }) =>
    request<ExportReport>(`/runs/${runId}/export`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  runExports: (runId: string) =>
    request<{ dir: string; files: { name: string; bytes: number }[] }>(
      `/runs/${runId}/export`,
    ),
  sweepPreview: (spec: SweepSpec, deckText: string) =>
    request<{ n_points: number; points: SweepPoint[]; truncated: boolean }>(
      "/sweeps/preview",
      { method: "POST", body: JSON.stringify({ spec, deck_text: deckText }) },
    ),
  createSweep: (name: string, caseId: string, spec: SweepSpec) =>
    request<SweepRecord>("/sweeps", {
      method: "POST",
      body: JSON.stringify({ name, case_id: caseId, spec }),
    }),
  listSweeps: () => request<SweepSummary[]>("/sweeps"),
  getSweep: (id: string) => request<SweepRecord>(`/sweeps/${id}`),
  startSweep: (id: string, resume = true) =>
    request<{ sweep_id: string; state: string }>(`/sweeps/${id}/start`, {
      method: "POST",
      body: JSON.stringify({ resume }),
    }),
  stopSweep: (id: string) =>
    request<{ stopping: boolean; note: string }>(`/sweeps/${id}/stop`, {
      method: "POST",
      body: "{}",
    }),
  sweepDataset: (id: string) => request<DatasetManifest>(`/sweeps/${id}/dataset`),

  // --------------------------------------------------------------- desktop
  listExamples: () =>
    request<{ dir: string | null; examples: ExampleRun[] }>("/examples"),
  importExample: (name: string) =>
    request<{ case: CaseSummary; run_id: string; quality: Quality }>(
      `/examples/${encodeURIComponent(name)}/import`,
      { method: "POST" },
    ),
  deleteCase: (id: string) =>
    request<void>(`/cases/${id}`, { method: "DELETE" }),
  caseFile: (id: string) => request<TsCaseDocument>(`/cases/${id}/file`),
  importCaseFile: (document: Record<string, unknown>) =>
    request<CaseDetail>("/cases/import-file", {
      method: "POST",
      body: JSON.stringify({ document }),
    }),
  activeRuns: () =>
    request<{ count: number; any_running: boolean; runs: RunView[] }>(
      "/runs/active",
    ),
  deleteSweep: (id: string) =>
    request<void>(`/sweeps/${id}`, { method: "DELETE" }),

  fieldMeta: <T>(runId: string) =>
    request<T>(`/runs/${runId}/field/meta`),
};

export function fileUrl(path: string): string {
  return `${apiBase()}/api/turbo${path}`;
}

/** Bytes, not JSON — the TSM1 field. Same token as everything else: a bare `fetch`
 *  here is how the 3D field ends up answering 401 in the packaged app while working
 *  perfectly in `npm run dev`, where there is no token to forget. */
export async function fetchBinary(url: string): Promise<ArrayBuffer> {
  let res: Response;
  try {
    res = await fetchWithAuth(url, { headers: {} });
  } catch {
    throw new ApiError("could not reach the engine");
  }
  if (!res.ok) throw new ApiError(`the engine responded ${res.status}`, res.status);
  return res.arrayBuffer();
}

/** A download that carries the token. An `<a href>` CANNOT: the browser sends no
 *  custom header, so a direct link to `/runs/.../export/...` is a 401 with no
 *  explanation. The bytes are fetched and handed over as a blob instead. */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const buf = await fetchBinary(fileUrl(path));
  const href = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Sin esto el blob se queda en memoria toda la sesion, y un `.npz` son megas.
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

// ---------------------------------------------------------------- types
export interface BinariesReport {
  bin_dir: string | null;
  ready: boolean;
  mix_blocked: boolean;
  versions: Record<string, string>;
  param_limits: Record<string, number>;
  missing: string[];
  warnings: { code: string; detail: string }[];
  binaries: Record<
    string,
    { path: string; bytes: number; sha256: string; self_contained: boolean | null } | null
  >;
}

export interface DeckSlot {
  key: string;
  kind: string;
  names: string[];
  /** MEANGEN's literal label. The authority — kept visible under the title. */
  label: string;
  /** Human name for the field. Falls back to `label`. */
  title: string;
  group: string;
  help: string;
  choices: string[];
  /** What each choice means: a dropdown reading "T" and "C" says nothing. */
  choice_help: Record<string, string>;
  unit: string;
  /** One entry per box on the line, each with its own label and unit. */
  fields: { name: string; label: string | null; unit: string }[];
  decimals: number;
  count_key: string | null;
}

export interface DeckIssue {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  key: string | null;
  help?: string;
  line?: number | null;
}

export interface Quality {
  trust: "good" | "suspect" | "invalid";
  flags: string[];
  flag_help: Record<string, string>;
  converged: boolean | null;
  convergence_limit: number | null;
  final_eavg: number | null;
  final_rat_flow: number | null;
  flow_imbalance: number | null;
  steps_run: number | null;
  steps_max: number | null;
  mesh_valid: boolean;
  stopped_by_user: boolean;
  status: string;
}

export interface RunView {
  run_id: string;
  case_id: string | null;
  status: string;
  step: string | null;
  phase_step: number | null;
  of: number | null;
  elapsed_s: number;
  eta_seconds: number | null;
  n_history: number;
  warnings: { code: string; detail: string }[];
  error: string | null;
  quality?: Quality;
  y?: Record<string, number>;
  units?: Record<string, string>;
  /** Mesh size, as MULTALL printed it. Present once the run has finished. */
  grid?: { IM?: number; JM?: number; KM?: number; JM_total?: number } | null;
  /** Mesh flags the solver declares and keeps running through anyway. */
  mesh?: Record<string, unknown> | null;
}

export interface CaseSummary {
  id: string;
  name: string;
  flavor: "MIX" | "AXI";
  modified: number;
  n_runs?: number;
  last_run: { run_id: string; status: string; quality?: Quality } | null;
}

export interface CaseDetail extends CaseSummary {
  deck_text: string;
  notes: string;
  runs?: { run_id: string; status: string; has_field: boolean; quality?: Quality }[];
  validation?: DeckIssue[];
}

// -------------------------------------------------------- dataset types
export interface ExportReport {
  dir: string;
  stem: string;
  targets: string[];
  formats: string[];
  files: Record<string, string>;
  bytes: Record<string, number>;
  total_bytes: number;
  trust: Quality["trust"] | null;
  flags: string[] | null;
  n_history: number;
  n_snapshots: number;
}

export interface SweepVariable {
  key: string;
  values?: (number | string)[];
  lo?: number;
  hi?: number;
}

export interface SweepSpec {
  method: "grid" | "list" | "lhs";
  variables?: SweepVariable[];
  points?: Record<string, number | string>[];
  n?: number | null;
  seed?: number;
  n_steps?: number | null;
  targets?: string[];
  formats?: string[];
  include_invalid?: boolean;
  flavor?: string;
}

export interface SweepPoint {
  point_id: string;
  index: number;
  theta: Record<string, number | string>;
}

export interface TrustCount {
  good: number;
  suspect: number;
  invalid: number;
}

export interface SweepSummary {
  id: string;
  name: string;
  method: string;
  created: number;
  n_points: number;
  n_done: number;
  states: Record<string, number>;
  summary_by_trust: TrustCount;
}

export interface SweepRecord extends SweepSummary {
  dir: string;
  spec: SweepSpec & { name: string };
  points: SweepPoint[];
  running?: boolean;
  stop_requested?: boolean;
  progress?: { last?: { point_id?: string; state?: string; trust?: string } | null } | null;
  last_result?: { n_in_dataset?: number; rejected?: number } | null;
}

export interface DatasetManifest {
  sweep_id: string;
  name: string;
  n_points: number;
  n_done: number;
  n_in_dataset: number;
  include_invalid: boolean;
  summary_by_trust: TrustCount;
  rejected: { point_id: string; reason: string; flags: string }[];
  columns: string[];
  theta_keys: string[];
  y_keys: string[];
  units: Record<string, string | null>;
}

// ------------------------------------------------------- desktop types
export interface ExampleRun {
  name: string;
  workdir: string;
  bytes: number;
  has_field: boolean;
  title?: string;
  flavor?: string;
  why_this_one?: string;
  trust_expected?: string;
  trust_why?: string;
  eta_tt?: number;
  history_rows?: number;
  attribution?: string;
}

export interface TsCaseDocument {
  schema: string;
  name: string;
  flavor: string;
  notes: string;
  deck_text: string;
  exported_at: number;
  app_version: string;
}
