"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDown, Check, ExternalLink, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/pipeline/dialogs/ConfirmDialog";
import { NODE_META, type NodeKind } from "@/components/pipeline/nodeTypes";
import type { Graph } from "@/lib/pipeline/contracts";
import { usePipelineStore } from "@/stores/pipeline";
import { DJANGO_API_BASE, fetchWithAuth, getAccessToken } from "@/lib/auth";
import { parseToolResult, type ToolOutcomeKind } from "@/stores/agentStream";
import { agentSwitchView } from "@/lib/agent-events";
import { useLocale, useT, type Translate } from "@/lib/i18n";

// ── Modelo del artefacto ──────────────────────────────────────────────────────

export interface AgentPipelineNode {
  id: string;
  kind: string;
  params?: Record<string, unknown>;
  position?: { x: number; y: number };
}

export interface AgentPipelineEdge {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface AgentPipelineGraph {
  nodes: AgentPipelineNode[];
  edges: AgentPipelineEdge[];
}

/**
 * Extrae el grafo de los ARGS de `run_pipeline_graph`, o null si no hay uno legible.
 *
 * Se lee del input y no del output porque el output de la tool es el resumen en prosa
 * que consume el LLM ("Pipeline executed successfully! Node 'n1' …"); el grafo sólo
 * existe en `graph_json`, que ya viaja al frontend con el evento tool_end.
 */
export function parseAgentPipelineGraph(
  input: Record<string, unknown> | undefined,
): AgentPipelineGraph | null {
  const raw = input?.graph_json;
  if (!raw) return null;
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return normalizeAgentGraph(parsed);
}

function normalizeAgentGraph(parsed: unknown): AgentPipelineGraph | null {
  const graph = parsed as { nodes?: unknown; edges?: unknown } | null;
  if (!Array.isArray(graph?.nodes) || graph.nodes.length === 0) return null;
  const nodes = (graph.nodes as AgentPipelineNode[]).filter(
    (n) => n && typeof n.id === "string" && typeof n.kind === "string",
  );
  if (nodes.length === 0) return null;
  return {
    nodes,
    edges: Array.isArray(graph.edges) ? (graph.edges as AgentPipelineEdge[]) : [],
  };
}

/** De dónde sale el artefacto: un documento compartido (`docId`) o, en chats antiguos, sólo un grafo. */
export interface PipelineArtifactSource {
  docId?: string;
  name?: string;
  graph: AgentPipelineGraph | null;
}

/** Tools que devuelven un documento del grafo compartido y pintan artefacto. */
const DOCUMENT_TOOLS: ReadonlySet<string> = new Set(["pipeline_create", "pipeline_open"]);

/**
 * Artefacto de pipeline del RESULTADO de una tool con éxito de dominio (D-219): su `doc_id`, nunca
 * sus argumentos ni el estado de transporte «done». `run_pipeline_graph` (anterior al grafo
 * compartido) no devuelve documento: su grafo sólo existe en los argumentos y se pinta si la
 * tool terminó bien.
 */
export function parsePipelineArtifact(
  tool: string,
  input: Record<string, unknown> | undefined,
  output: string,
  outcome: ToolOutcomeKind,
): PipelineArtifactSource | null {
  if (outcome !== "success") return null;
  if (DOCUMENT_TOOLS.has(tool)) {
    const result = parseToolResult(output);
    if (!result || result.ok !== true || typeof result.doc_id !== "string" || !result.doc_id) return null;
    const data = result.data as { document?: { name?: unknown; graph?: unknown } } | undefined;
    const name = typeof data?.document?.name === "string" ? data.document.name : undefined;
    return { docId: result.doc_id, ...(name ? { name } : {}), graph: normalizeAgentGraph(data?.document?.graph) };
  }
  if (tool === "run_pipeline_graph") {
    const graph = parseAgentPipelineGraph(input);
    return graph ? { graph } : null;
  }
  return null;
}

/** Posiciona en cadena vertical los nodos que el agente manda sin coordenadas. */
function withPositions(nodes: AgentPipelineNode[]): AgentPipelineNode[] {
  return nodes.map((n, i) => ({
    id: n.id,
    kind: n.kind,
    params: n.params ?? {},
    position: n.position ?? { x: 250, y: 100 + i * 130 },
  }));
}

/** Resumen de una línea de los params — lo que distingue dos nodos del mismo tipo. */
function paramSummary(params: Record<string, unknown> | undefined, t: Translate): string {
  if (!params) return "";
  const partes: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "") continue;
    if (k === "code") {
      // El código de customPython puede ser un fichero entero: sólo su tamaño.
      partes.push(t("cards.artifacts.pipeline.codeChars", { n: String(v).length }));
      continue;
    }
    const texto = Array.isArray(v)
      ? v.join(", ")
      : typeof v === "object"
      ? JSON.stringify(v)
      : String(v);
    partes.push(`${k}: ${texto.length > 40 ? texto.slice(0, 40) + "…" : texto}`);
    if (partes.length === 3) break;
  }
  return partes.join(" · ");
}

// ── «Abrir en canvas» sobre el grafo compartido (D-220) ───────────────────────

type PipelineStoreHandle = Pick<typeof usePipelineStore, "getState">;

/** El lienzo tiene trabajo que abrir otro documento destruiría (misma regla que la portada de Pipelines). */
function replacesUnsavedWork(state: ReturnType<PipelineStoreHandle["getState"]>, docId: string | undefined): boolean {
  const { doc, save, graph } = state;
  if (!doc || (docId !== undefined && doc.doc_id === docId)) return false;
  return Boolean(
    doc.dirty ||
      save.state === "dirty" ||
      save.state === "error" ||
      save.state === "conflict" ||
      save.state === "saving" ||
      (save.state === "new" && graph.nodes.length > 0),
  );
}

/** Grafo del artefacto antiguo (sin documento) con la forma del grafo compartido. */
function toSharedGraph(graph: AgentPipelineGraph): Graph {
  return {
    nodes: withPositions(graph.nodes).map((n) => ({
      id: n.id,
      kind: n.kind,
      params: n.params ?? {},
      position: n.position ?? { x: 0, y: 0 },
    })),
    edges: graph.edges.map((e, i) => ({
      id: `e${i + 1}`,
      source: e.source,
      sourceHandle: e.sourceHandle ?? "",
      target: e.target,
      targetHandle: e.targetHandle ?? "",
    })),
  };
}

export interface ArtifactOpenerState {
  /** El diálogo «¿Reemplazar el pipeline del lienzo?» (S12) está abierto. */
  confirming: boolean;
  busy: boolean;
  failed: boolean;
}

/**
 * Abre el artefacto en el lienzo. Con `docId` abre ESE documento del grafo compartido; un artefacto
 * antiguo con sólo un grafo crea un documento nuevo con él. Si el lienzo tiene cambios sin guardar
 * pide confirmar antes y no toca nada hasta que el usuario decide; un guardado fallido o en conflicto
 * deja el diálogo abierto y el borrador intacto.
 */
export function createArtifactOpener(
  source: { docId?: string; graph: AgentPipelineGraph | null; getName(): string },
  store: PipelineStoreHandle = usePipelineStore,
) {
  let state: ArtifactOpenerState = { confirming: false, busy: false, failed: false };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ArtifactOpenerState>) => {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  };

  async function openNow(): Promise<void> {
    const shared = store.getState();
    if (source.docId) {
      shared.requestOpen("canvas", source.docId);
    } else if (source.graph) {
      const created = await shared.createDocument({ name: source.getName(), graph: toSharedGraph(source.graph) });
      store.getState().requestOpen("canvas", created.doc_id);
    } else {
      throw new Error("empty artifact");
    }
    agentSwitchView("pipeline");
  }

  async function run(save: boolean): Promise<void> {
    if (state.busy) return;
    set({ busy: true, failed: false });
    try {
      if (save) {
        await store.getState().saveVersion();
        if (store.getState().save.state !== "saved") {
          set({ failed: true });
          return;
        }
      }
      await openNow();
      set({ confirming: false });
    } catch {
      set({ failed: true });
    } finally {
      set({ busy: false });
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => state,
    async open(): Promise<void> {
      if (state.busy) return;
      if (replacesUnsavedWork(store.getState(), source.docId)) {
        set({ confirming: true, failed: false });
        return;
      }
      await run(false);
    },
    /** «Guardar versión y continuar» (`true`) o «Continuar sin guardar» (`false`). */
    confirm: (save: boolean) => run(save),
    cancel: () => set({ confirming: false, failed: false }),
  };
}

// ── Componente ────────────────────────────────────────────────────────────────

/**
 * Pipeline que el agente construyó, pintado como cadena de nodos, con la decisión de
 * guardarlo en manos del ingeniero.
 *
 * El backend ya retuvo el grafo en el workspace de la sesión (sobrevive al reinicio);
 * lo que este artefacto ofrece es lo otro: meterlo en la BIBLIOTECA de pipelines —
 * la que lista el cajón de datos y recarga la vista de Pipelines — y abrirlo en el
 * canvas. Ninguna de las dos cosas ocurre sola.
 */
export function PipelineArtifact({ graph, docId, name }: PipelineArtifactSource) {
  const t = useT();
  const { locale } = useLocale();
  const horaInicial = new Date().toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const [nombre, setNombre] = useState(t("cards.artifacts.pipeline.defaultName", { time: horaInicial }));
  const [guardando, setGuardando] = useState(false);
  const [savedId, setSavedId] = useState<number | null>(null);

  const edges = graph?.edges ?? [];
  const nodos = withPositions(graph?.nodes ?? []);
  // Un documento del grafo compartido ya vive en el backend: no hay copia que guardar en la biblioteca.
  const compartido = docId !== undefined;
  const nombreRef = useRef(nombre);
  nombreRef.current = nombre;
  const opener = useMemo(
    () =>
      createArtifactOpener({
        docId,
        graph: graph ?? null,
        getName: () => nombreRef.current.trim() || t("cards.artifacts.pipeline.fallbackName"),
      }),
    [docId, graph, t],
  );
  const apertura = useSyncExternalStore(opener.subscribe, opener.getSnapshot, opener.getSnapshot);
  const abierto = usePipelineStore((s) => s.doc);

  async function guardar() {
    if (!getAccessToken()) {
      toast.error(t("cards.artifacts.pipeline.loginRequired"));
      return;
    }
    setGuardando(true);
    try {
      // PATCH si ya se guardó desde esta misma tarjeta (renombrar / re-guardar no debe
      // sembrar copias); POST la primera vez.
      const res = await fetchWithAuth(
        savedId ? `${DJANGO_API_BASE}/pipelines/${savedId}/` : `${DJANGO_API_BASE}/pipelines/`,
        {
          method: savedId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: nombre.trim() || t("cards.artifacts.pipeline.fallbackName"),
            description: "Construido por el agente",
            nodes: nodos,
            edges,
          }),
        },
      );
      if (!res.ok) {
        toast.error(t("cards.artifacts.pipeline.saveFailed"));
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (typeof body?.id === "number") setSavedId(body.id);
      toast.success(
        savedId ? t("cards.artifacts.pipeline.updated") : t("cards.artifacts.pipeline.saved"),
      );
    } catch {
      toast.error(t("cards.artifacts.pipeline.saveError"));
    } finally {
      setGuardando(false);
    }
  }

  function abrirEnCanvas() {
    void opener.open();
  }

  return (
    <div
      style={{
        marginTop: 12,
        borderRadius: "var(--radius-md)",
        background: "var(--surface-3)",
        border: "1px solid rgba(255,255,255,0.06)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "10px 12px",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            textTransform: "uppercase",
            letterSpacing: "0.12em",
            color: "var(--ink-dim)",
          }}
        >
          {t("cards.artifacts.pipeline.built")}
        </span>
        {compartido && name ? (
          <span style={{ fontSize: "12px", color: "var(--ink-primary)", fontWeight: 600 }}>{name}</span>
        ) : null}
        <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
          {nodos.length}{" "}
          {nodos.length === 1
            ? t("cards.artifacts.pipeline.nodeOne")
            : t("cards.artifacts.pipeline.nodeMany")}{" "}
          · {edges.length}{" "}
          {edges.length === 1
            ? t("cards.artifacts.pipeline.edgeOne")
            : t("cards.artifacts.pipeline.edgeMany")}
        </span>
      </div>

      {/* Cadena de nodos: el orden de `nodes` es el orden en que el agente los declaró,
          que es el que el canvas reproduce al abrirlo. */}
      <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: 4 }}>
        {nodos.map((n, i) => {
          const meta = NODE_META[n.kind as NodeKind];
          const resumen = paramSummary(n.params, t);
          return (
            <div key={n.id}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "8px 10px",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--surface-2)",
                  borderLeft: `3px solid ${meta?.color ?? "var(--ink-dim)"}`,
                }}
              >
                <span
                  style={{
                    fontSize: "12px",
                    color: "var(--ink-primary)",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                >
                  {/* Un kind que el canvas no conoce se muestra crudo: mentir con un
                      label bonito escondería que ese nodo no se podrá reconstruir. */}
                  {meta?.label ?? n.kind}
                </span>
                {resumen && (
                  <span
                    style={{
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "11px",
                      color: "var(--ink-dim)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {resumen}
                  </span>
                )}
              </div>
              {i < nodos.length - 1 && (
                <div style={{ display: "flex", justifyContent: "center", padding: "2px 0" }}>
                  <ArrowDown size={12} style={{ color: "var(--ink-dim)" }} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div
        style={{
          padding: "10px 12px",
          borderTop: "1px solid rgba(255,255,255,0.06)",
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        {!compartido ? (
          <>
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              aria-label={t("cards.artifacts.pipeline.nameAria")}
              style={{
                flex: 1,
                minWidth: 160,
                padding: "6px 10px",
                borderRadius: "var(--radius-sm)",
                background: "var(--surface-2)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "var(--ink-primary)",
                fontSize: "12px",
              }}
            />
            <button
              onClick={guardar}
              disabled={guardando}
              className="hitl-focusable"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: "var(--radius-sm)",
                background: savedId ? "var(--surface-2)" : "var(--electric)",
                color: savedId ? "var(--ink-muted)" : "#0b0e13",
                border: "1px solid rgba(255,255,255,0.08)",
                fontSize: "12px",
                fontWeight: 600,
                cursor: guardando ? "default" : "pointer",
              }}
            >
              {guardando ? (
                <Loader2 size={12} className="animate-spin" />
              ) : savedId ? (
                <Check size={12} />
              ) : (
                <Save size={12} />
              )}
              {savedId ? t("cards.artifacts.pipeline.savedButton") : t("cards.artifacts.pipeline.save")}
            </button>
          </>
        ) : null}
        <button
          onClick={abrirEnCanvas}
          className="hitl-focusable"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "6px 12px",
            borderRadius: "var(--radius-sm)",
            background: "var(--surface-2)",
            color: "var(--ink-primary)",
            border: "1px solid rgba(255,255,255,0.08)",
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          <ExternalLink size={12} />
          {t("cards.artifacts.pipeline.openInCanvas")}
        </button>
        {apertura.failed && !apertura.confirming ? (
          <span role="alert" style={{ fontSize: "12px", color: "var(--error)" }}>
            {t("cards.artifacts.pipeline.openFailed")}
          </span>
        ) : null}
        <ConfirmDialog
          open={apertura.confirming}
          kind="replace"
          vars={{ name: abierto?.name ?? "" }}
          onPrimary={() => void opener.confirm(true)}
          onSecondary={() => void opener.confirm(false)}
          onCancel={opener.cancel}
        />
      </div>
    </div>
  );
}
