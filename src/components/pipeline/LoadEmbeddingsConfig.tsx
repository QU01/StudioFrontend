"use client";

// @pipeline-ui-gate

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { labelStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import type { PipelineApi } from "@/lib/pipeline/api";
import { PipelineHttpError, type PipelineErrorCode } from "@/lib/pipeline/http";
import { chrome } from "@/lib/ui/chrome";
import { isPipelineLocked, usePipelineStore, type PipelineState } from "@/stores/pipeline";

type Params = Record<string, unknown>;
type Metadata = Awaited<ReturnType<PipelineApi["uploadEmbeddings"]>> & { filename: string };
export interface EmbeddingUploadState {
  busy: boolean;
  metadata?: Metadata;
  cancelled?: boolean;
  error?: { code: PipelineErrorCode; status?: number; detail?: string };
}
interface Binding {
  docId: string | null;
  nodeId: string;
  running: boolean;
  onChange: (params: Params) => void | Promise<unknown>;
}

/** Shared by the mounted control and the callback harness; all edits use the sheet callback. */
export function createEmbeddingUploadController({ getState, binding: initial }: {
  getState: () => PipelineState;
  binding: Binding;
}) {
  let binding = initial;
  let generation = 0;
  let mounted = true;
  let pending: { generation: number; docId: string | null; nodeId: string; source: string; selection: string | undefined; applying: boolean } | undefined;
  let state: EmbeddingUploadState = { busy: false };
  const listeners = new Set<() => void>();
  const publish = (next: EmbeddingUploadState) => { state = next; listeners.forEach(listener => listener()); };
  const current = () => {
    const store = getState();
    if (!mounted || binding.running || isPipelineLocked(store) || store.doc?.doc_id !== binding.docId
      || (store.selection.length > 0 && store.selection[0] !== binding.nodeId)) return;
    return store.graph.nodes.find(node => node.id === binding.nodeId && node.kind === "loadEmbeddings");
  };
  const sourceOf = (params: Params) => JSON.stringify([params.embedding_id ?? null, params.path || params.embedding_path || null]);
  const valid = (request: NonNullable<typeof pending>) => {
    const node = current();
    return pending === request && generation === request.generation && binding.docId === request.docId
      && binding.nodeId === request.nodeId && getState().selection[0] === request.selection
      && node && (request.applying || sourceOf(node.params) === request.source);
  };
  const invalidate = (cancelled = false) => {
    generation++;
    pending = undefined;
    publish({ busy: false, metadata: state.metadata, ...(cancelled ? { cancelled: true } : {}) });
  };
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setBinding(next: Binding) {
      const changed = binding.docId !== next.docId || binding.nodeId !== next.nodeId;
      binding = next;
      if (changed) { invalidate(); publish({ busy: false }); }
      else if (pending && !valid(pending)) invalidate();
    },
    connect(subscribe: (listener: () => void) => () => void) {
      mounted = true;
      const unsubscribe = subscribe(() => { if (pending && !valid(pending)) invalidate(); });
      return () => { mounted = false; unsubscribe(); invalidate(); };
    },
    cancel() { invalidate(true); },
    async choose(file?: File) {
      const node = current();
      if (!file || !node) return;
      const request = { generation: ++generation, docId: binding.docId, nodeId: binding.nodeId, source: sourceOf(node.params), selection: getState().selection[0], applying: false };
      pending = request;
      publish({ busy: true, metadata: state.metadata });
      try {
        const result = await getState().api.uploadEmbeddings(file);
        if (!valid(request)) return;
        const node = current();
        if (!node) return;
        const params = { ...node.params, embedding_id: result.embedding_id, dim: result.dim };
        delete (params as Params).path;
        delete (params as Params).embedding_path;
        request.applying = true;
        const outcome = await binding.onChange(params);
        if (!valid(request)) return;
        if (outcome && typeof outcome === "object" && "applied" in outcome && !outcome.applied) {
          publish({ busy: false, metadata: state.metadata, error: { code: "http_error" } });
        } else if (current()?.params.embedding_id === result.embedding_id) {
          publish({ busy: false, metadata: { ...result, filename: file.name } });
        }
      } catch (error) {
        if (!valid(request)) return;
        publish({ busy: false, metadata: state.metadata, error: error instanceof PipelineHttpError
          ? { code: error.code, status: error.status, ...((error.status === 413 || error.status === 422) && typeof error.detail === "string" ? { detail: error.detail } : {}) }
          : { code: "http_error" } });
      } finally {
        if (pending === request) { pending = undefined; if (state.busy) publish({ ...state, busy: false }); }
      }
    },
    editPath(path: string) {
      const node = current();
      if (!node) return;
      invalidate();
      const params: Params = { ...node.params, path };
      delete params.embedding_id;
      delete params.embedding_path;
      publish({ busy: false });
      return binding.onChange(params);
    },
    editDim(dim: number) {
      const node = current();
      if (node) return binding.onChange({ ...node.params, dim });
    },
  };
}

const controlClass = "h-10 w-full rounded-xl border px-2.5 text-[14px] text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] disabled:opacity-50";
const controlStyle = { background: chrome.composer, borderColor: "rgba(255,255,255,0.10)" };
const fieldLabel = { ...labelStyle, fontSize: "12px", fontWeight: 600, textTransform: "none" as const, letterSpacing: 0, fontFamily: "inherit", color: "var(--ink-muted)" };

export interface LoadEmbeddingsConfigViewProps {
  nodeId: string;
  params: Params;
  running: boolean;
  state: EmbeddingUploadState;
  onFile: (file?: File) => Promise<void>;
  onPath: (path: string) => unknown;
  onDim: (dim: number) => unknown;
  onCancel: () => void;
  t: Translate;
  focusField?: string;
}

/** Pure production view: callbacks here are the callbacks the browser invokes. */
export function LoadEmbeddingsConfigView({ nodeId, params, running, state, onFile, onPath, onDim, onCancel, t, focusField }: LoadEmbeddingsConfigViewProps) {
  const fileId = `cfg-${nodeId}-embedding_id`;
  const pathId = `cfg-${nodeId}-path`;
  const dimId = `cfg-${nodeId}-dim`;
  const metadata = state.metadata?.embedding_id === params.embedding_id ? state.metadata : undefined;
  const errorKey = state.error?.code === "backend_down" ? "backendDown" : state.error?.code === "session_expired" ? "sessionExpired"
    : state.error?.status === 413 ? "tooLarge" : state.error?.code === "invalid" || state.error?.status === 422 ? "invalidFile" : "uploadFailed";
  return (
    <div className="flex flex-col gap-4" aria-busy={state.busy}>
      <div className="flex flex-col gap-1">
        <label htmlFor={fileId} style={fieldLabel}>{t("pipeline.config.loadEmbeddings.chooseFile")}</label>
        <input id={fileId} data-field="embedding_id" type="file" accept=".txt,.vec" disabled={running} className={controlClass} style={controlStyle}
          autoFocus={focusField === "embedding_id"} data-autofocus={focusField === "embedding_id" ? "true" : undefined}
          onChange={async event => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            input.value = "";
            await onFile(file);
          }} />
        <div role="status" aria-live="polite" className="text-[12px] text-[var(--ink-muted)]">
          {running ? t("pipeline.config.loadEmbeddings.running") : state.busy ? t("pipeline.config.loadEmbeddings.uploading") : state.cancelled ? t("pipeline.config.loadEmbeddings.cancelled") : params.embedding_id ? t("pipeline.config.loadEmbeddings.uploaded", { id: String(params.embedding_id) }) : null}
          {metadata && <p className="m-0 break-words">{metadata.filename} · {t("pipeline.config.loadEmbeddings.fileMetadata", metadata)}</p>}
        </div>
        {state.busy && <button type="button" disabled={running} onClick={onCancel} className={controlClass} style={controlStyle}>{t("pipeline.config.loadEmbeddings.cancelUpload")}</button>}
        {state.error && <p role="alert" className="m-0 break-words text-[12px] text-[var(--error)]">{t(`pipeline.config.loadEmbeddings.${errorKey}`)}{state.error.detail ? ` ${state.error.detail}` : null}</p>}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={pathId} style={fieldLabel}>{t("pipeline.config.loadEmbeddings.relativePath")}</label>
        <input id={pathId} data-field="path" type="text" className={controlClass} style={controlStyle} disabled={running} readOnly={running}
          autoFocus={focusField === "path"} data-autofocus={focusField === "path" ? "true" : undefined}
          placeholder={t("pipeline.config.loadEmbeddings.relativePathExample")} value={String(params.path || params.embedding_path || "")}
          onChange={event => { void onPath(event.currentTarget.value); }} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={dimId} style={fieldLabel}>{t("pipeline.config.loadEmbeddings.embeddingDimension")}</label>
        <input id={dimId} data-field="dim" type="number" min={1} className={controlClass} style={controlStyle} disabled={running} readOnly={running}
          autoFocus={focusField === "dim"} data-autofocus={focusField === "dim" ? "true" : undefined}
          value={Number(params.dim ?? 100)} onChange={event => { void onDim(Math.max(1, Number(event.currentTarget.value) || 100)); }} />
      </div>
      <p className="m-0 text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.loadEmbeddings.portHelp")}</p>
    </div>
  );
}

interface ConfigProps { nodeId: string; params: Params; running: boolean; onChange: Binding["onChange"]; focusField?: string }
function BoundLoadEmbeddingsConfig({ docId, ...props }: ConfigProps & { docId: string | null }) {
  const t = useT();
  const [controller] = useState(() => createEmbeddingUploadController({ getState: usePipelineStore.getState, binding: { ...props, docId } }));
  useLayoutEffect(() => controller.connect(usePipelineStore.subscribe), [controller]);
  useLayoutEffect(() => { controller.setBinding({ ...props, docId }); }, [controller, docId, props]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return <LoadEmbeddingsConfigView {...props} state={state} onFile={controller.choose} onPath={controller.editPath} onDim={controller.editDim} onCancel={controller.cancel} t={t} />;
}

export function LoadEmbeddingsConfig(props: ConfigProps) {
  const docId = usePipelineStore(state => state.doc?.doc_id ?? null);
  return <BoundLoadEmbeddingsConfig key={`${docId}:${props.nodeId}`} {...props} docId={docId} />;
}
