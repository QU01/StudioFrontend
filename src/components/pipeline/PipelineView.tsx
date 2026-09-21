"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type Connection,
  type NodeTypes,
  type EdgeTypes,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { toast } from "sonner";
import { Workflow } from "lucide-react";
import { fetchProfile, executePipeline } from "@/lib/api";
import { DJANGO_API_BASE, fetchWithAuth, getAccessToken } from "@/lib/auth";
import { loadLatestPipeline } from "@/lib/persistence";
import { NODE_META, defaultParams, contractFor, downstreamClosure, type NodeKind, type DatasetInfo } from "./nodeTypes";
import { onAgentEvent, agentNNTrainComplete, type AgentAddPipelineNode, type AgentDataLoaded, type LoadPipelineEvent } from "@/lib/agent-events";
import { PipelineNode, type PipelineNodeData } from "./nodes/PipelineNode";
import { Toolbar } from "./Toolbar";
import { AutoMLPanel } from "./AutoMLPanel";
import { ConfigPanel } from "./ConfigPanel";
import { DeleteableEdge } from "./DeleteableEdge";
import { DataPreviewModal } from "./DataPreviewModal";
import { SaveModal } from "@/components/ui/SaveModal";
import { PublishModal } from "@/components/designers/PublishModal";
import { useDemoStore } from "@/store/demoStore";
import { DemoOverlay } from "@/components/demo/DemoOverlay";

const nodeTypes: NodeTypes = {
  pipeline: PipelineNode,
};

const edgeTypes: EdgeTypes = {
  deleteable: DeleteableEdge,
};

let _nodeCounter = 0;
function nextId() {
  return `node-${++_nodeCounter}`;
}

const defaultEdgeOptions = {
  type: "deleteable",
  style: { stroke: "var(--electric)", strokeWidth: 1.5 },
  animated: false,
};

export function PipelineView({ activeView }: { activeView?: string }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<PipelineNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [previewNodeId, setPreviewNodeId] = useState<string | null>(null);
  const [datasetInfo, setDatasetInfo] = useState<DatasetInfo | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [isAutoMLOpen, setIsAutoMLOpen] = useState(false);
  // When true, the modal is for "Save As" (forces creating a new pipeline even if one is loaded)
  const [saveAsMode, setSaveAsMode] = useState(false);
  // Metadata of the pipeline currently loaded/saved (null when the canvas has never been saved)
  const [currentPipelineId, setCurrentPipelineId] = useState<number | null>(null);
  const [currentPipelineName, setCurrentPipelineName] = useState<string>("");
  const viewportRef = useRef({ x: 0, y: 0, zoom: 1 });
  const rfInstanceRef = useRef<ReactFlowInstance | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const currentPipelineIdRef = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // D-56: snapshot del último grafo ejecutado con éxito. Al editar params/código o el
  // cableado, el cierre descendente de los nodos cambiados se marca `dirty`; Run parcial
  // reusa `skip_nodes` = ids del snapshot que NO están sucios. `null` ⇒ full run.
  const lastRunSnapshotRef = useRef<{
    signature: Map<string, string>;      // nodeId -> firma (kind+params+cableado entrante)
    edgeKey: string;                     // estructura de edges del run (detecta cambios estructurales)
  } | null>(null);

  const { isDemoMode, toggle: toggleDemo, setCurrent: demoSetCurrent } = useDemoStore();

  // Nº de nodos desactualizados (chip del toolbar, copy UI-SPEC).
  const dirtyCount = useMemo(() => nodes.filter((n) => n.data.dirty).length, [nodes]);

  // Re-fit only when this view becomes visible (not every time the node count changes —
  // that would snap the viewport back every time the user adds a node).
  useEffect(() => {
    if (activeView === "pipeline" && rfInstanceRef.current && nodes.length > 0) {
      setTimeout(() => rfInstanceRef.current?.fitView({ padding: 0.1 }), 50);
    }
    // Intentionally omit nodes.length from deps — only trigger on view switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView]);

  // Keep ref in sync with state so auto-save closure always sees the current id
  useEffect(() => {
    currentPipelineIdRef.current = currentPipelineId;
  }, [currentPipelineId]);

  // Load the most recently saved pipeline from Django on mount
  useEffect(() => {
    loadLatestPipeline().then((pipeline) => {
      if (!pipeline || pipeline.nodes.length === 0) return;
      setCurrentPipelineId(pipeline.id);
      setCurrentPipelineName(pipeline.name ?? "");
      const reconstructed = pipeline.nodes.map((n: any, i: number) => ({
        id: n.id,
        type: "pipeline" as const,
        position: n.position ?? { x: 200, y: 80 + i * 130 },
        data: {
          kind: n.kind,
          params: n.params ?? defaultParams(n.kind),
          datasetInfo: undefined,
          status: "idle" as const,
          result: undefined,
        },
      }));
      const reconstructedEdges = (pipeline.edges ?? []).map((e: any) => ({
        id: `e-${e.source}-${e.sourceHandle ?? ""}-${e.target}-${e.targetHandle ?? ""}`,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        ...defaultEdgeOptions,
      }));
      setNodes(reconstructed);
      setEdges(reconstructedEdges);
      setTimeout(() => rfInstanceRef.current?.fitView({ padding: 0.1 }), 100);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save pipeline to Django 2 seconds after the last change
  useEffect(() => {
    if (nodes.length === 0 || !getAccessToken()) return;
    clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(async () => {
      const id = currentPipelineIdRef.current;
      const name = currentPipelineName || "Autosave";
      const serializedNodes = nodes.map((n) => ({
        id: n.id,
        kind: n.data.kind as string,
        params: n.data.params,
        position: n.position,
      }));
      const serializedEdges = edges.map((e) => ({
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
      }));
      try {
        const url = id
          ? `${DJANGO_API_BASE}/pipelines/${id}/`
          : `${DJANGO_API_BASE}/pipelines/`;
        const method = id ? "PATCH" : "POST";
        const res = await fetchWithAuth(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, nodes: serializedNodes, edges: serializedEdges }),
        });
        if (res.ok && !id) {
          const body = await res.json().catch(() => ({}));
          if (body?.id) {
            currentPipelineIdRef.current = body.id;
            setCurrentPipelineId(body.id);
          }
        }
      } catch {
        // silent — auto-save is best-effort
      }
    }, 2000);
    return () => clearTimeout(autoSaveTimerRef.current);
  }, [nodes, edges, currentPipelineName]);

  // Fetch dataset info on mount and when changed
  useEffect(() => {
    const fetchDataset = () => {
      fetchProfile()
        .then((profile) => {
          setDatasetInfo({
            filename: profile.filename,
            rows: profile.rows,
            col_count: profile.col_count,
            columns: profile.columns.map((c) => c.name),
            numericColumns: profile.columns.filter((c) => c.histogram != null).map((c) => c.name),
          });
        })
        .catch(() => setDatasetInfo(null));
    };

    fetchDataset();

    const handleDataLoaded = () => fetchDataset();
    window.addEventListener("agent:dataLoaded", handleDataLoaded);
    return () => window.removeEventListener("agent:dataLoaded", handleDataLoaded);
  }, []);

  const columnNames = datasetInfo?.columns ?? [];
  const numericColumns = datasetInfo?.numericColumns ?? [];

  const selectedNode = useMemo(
    () => (selectedNodeId ? (nodes.find((n) => n.id === selectedNodeId) ?? null) : null),
    [nodes, selectedNodeId]
  );

  // Derive effective columns from the nearest upstream node that has result.columns.
  // This ensures that e.g. Drop Columns or One-Hot Encode reflects the actual
  // columns available at that step in the pipeline, not the original dataset columns.
  // For multi-output customPython nodes, respect the edge's sourceHandle to pick
  // the correct output's columns via result.outputs_meta[handle].
  const { effectiveColumnNames, effectiveNumericColumns } = useMemo(() => {
    if (!selectedNodeId) return { effectiveColumnNames: columnNames, effectiveNumericColumns: numericColumns };

    // Walk the graph one level up to find the parent node's columns
    const parentEdge = edges.find((e) => e.target === selectedNodeId);
    if (!parentEdge) return { effectiveColumnNames: columnNames, effectiveNumericColumns: numericColumns };

    const parentNode = nodes.find((n) => n.id === parentEdge.source);
    const parentResult = parentNode?.data?.result as Record<string, unknown> | undefined;
    const outputsMeta = parentResult?.outputs_meta as Record<string, { columns: string[]; preview: Record<string, unknown>[] }> | undefined;
    const srcHandle = parentEdge.sourceHandle as string | null | undefined;

    let parentCols: string[] | undefined;
    let preview: Record<string, unknown>[] | undefined;

    if (outputsMeta && srcHandle && outputsMeta[srcHandle]) {
      // Multi-output customPython: pick the columns for this specific output handle
      parentCols = outputsMeta[srcHandle].columns;
      preview = outputsMeta[srcHandle].preview;
    } else {
      parentCols = parentResult?.columns as string[] | undefined;
      preview = parentResult?.preview as Record<string, unknown>[] | undefined;
    }

    if (!parentCols || parentCols.length === 0) {
      return { effectiveColumnNames: columnNames, effectiveNumericColumns: numericColumns };
    }

    // Infer numeric columns from the preview rows (including booleans for ML)
    let numCols: string[] = [];
    if (preview && preview.length > 0) {
      numCols = parentCols.filter((col) => {
        const val = preview[0][col];
        return (
          typeof val === "number" ||
          typeof val === "boolean" ||
          (typeof val === "string" && val !== "" && !isNaN(Number(val)))
        );
      });
    }

    return { effectiveColumnNames: parentCols, effectiveNumericColumns: numCols };
  }, [selectedNodeId, edges, nodes, columnNames, numericColumns]);

  const addNode = useCallback(
    (kind: NodeKind) => {
      const id = nextId();
      const { x, y, zoom } = viewportRef.current;
      const position = {
        x: (-x + 300) / zoom + Math.random() * 60 - 30,
        y: (-y + 200) / zoom + Math.random() * 60 - 30,
      };
      const newNode: Node<PipelineNodeData> = {
        id,
        type: "pipeline",
        position,
        data: {
          kind,
          params: defaultParams(kind),
          datasetInfo: kind === "dataSource" ? datasetInfo : undefined,
          status: "idle",
          result: undefined,
        },
      };
      setNodes((nds) => [...nds, newNode]);
      setSelectedNodeId(id);
    },
    [datasetInfo, setNodes]
  );

  const clearCanvas = useCallback(() => {
    setNodes([]);
    setEdges([]);
    setSelectedNodeId(null);
    setCurrentPipelineId(null);
    setCurrentPipelineName("");
  }, [setNodes, setEdges]);

  // ── Firma de un nodo para dirty-tracking (D-56) ──────────────────────────
  // Combina kind + params + los edges entrantes (source+handles). Un cambio en
  // cualquiera invalida el nodo y — vía downstreamClosure — todo lo aguas abajo.
  const nodeSignature = useCallback(
    (nodeId: string, kind: string, params: unknown, currentEdges: Edge[]) => {
      const incoming = currentEdges
        .filter((e) => e.target === nodeId)
        .map((e) => `${e.source}:${e.sourceHandle ?? ""}->${e.targetHandle ?? ""}`)
        .sort()
        .join("|");
      return `${kind}::${JSON.stringify(params)}::${incoming}`;
    },
    []
  );

  // Recalcula `dirty` contra el snapshot del último run: cualquier nodo cuya firma
  // difiera del snapshot (o sea nuevo) es un nodo "cambiado"; su cierre descendente
  // queda sucio. Sin snapshot (nunca ejecutado) → nada sucio.
  const recomputeDirty = useCallback(
    (nextNodes: Node<PipelineNodeData>[], nextEdges: Edge[]): Node<PipelineNodeData>[] => {
      const snap = lastRunSnapshotRef.current;
      if (!snap) {
        return nextNodes.some((n) => n.data.dirty)
          ? nextNodes.map((n) => (n.data.dirty ? { ...n, data: { ...n.data, dirty: false } } : n))
          : nextNodes;
      }
      const changed: string[] = [];
      for (const n of nextNodes) {
        const sig = nodeSignature(n.id, n.data.kind as string, n.data.params, nextEdges);
        const prev = snap.signature.get(n.id);
        if (prev === undefined || prev !== sig) changed.push(n.id);
      }
      const dirtySet = downstreamClosure(
        nextEdges.map((e) => ({ source: e.source, target: e.target })),
        changed
      );
      return nextNodes.map((n) => {
        const isDirty = dirtySet.has(n.id);
        return n.data.dirty === isDirty ? n : { ...n, data: { ...n.data, dirty: isDirty } };
      });
    },
    [nodeSignature]
  );

  // ── Validación de conexiones por tipo (D-53) ─────────────────────────────
  // Rechaza conexiones con tipos incompatibles; tipos iguales o alguno "Any" pasan.
  const isValidConnection = useCallback(
    (connection: Connection | Edge) => {
      const sourceNode = nodes.find((n) => n.id === connection.source);
      const targetNode = nodes.find((n) => n.id === connection.target);
      if (!sourceNode || !targetNode) return true;

      const srcContract = contractFor(sourceNode.data.kind, sourceNode.data.params);
      const tgtContract = contractFor(targetNode.data.kind, targetNode.data.params);
      if (!srcContract || !tgtContract) return true;

      const outputs = srcContract.outputs;
      const inputs = tgtContract.inputs;
      // Resolver el puerto concreto (handle nombrado) o el primero declarado.
      const outPort = connection.sourceHandle
        ? outputs.find((p) => p.name === connection.sourceHandle)
        : outputs[0];
      const inPort = connection.targetHandle
        ? inputs.find((p) => p.name === connection.targetHandle)
        : inputs[0];
      if (!outPort || !inPort) return true; // sin contrato de puerto → no bloquear

      if (outPort.type === "Any" || inPort.type === "Any") return true;
      if (outPort.type === inPort.type) return true;

      toast.error(
        `Conexión incompatible: el puerto '${inPort.name}' espera ${inPort.type} y recibió ${outPort.type}.`
      );
      return false;
    },
    [nodes]
  );

  const onConnect = useCallback(
    (connection: Connection) =>
      // (c) Nuevos edges llevan SIEMPRE targetHandle/sourceHandle del puerto conectado;
      // los legados sin handle siguen siendo válidos por la regla de compat del backend.
      setEdges((eds) => {
        const next = addEdge({ ...connection, ...defaultEdgeOptions }, eds);
        // Recalcular dirty: cablear un nodo cambia su firma → él y aguas abajo sucios.
        setNodes((nds) => recomputeDirty(nds, next));
        return next;
      }),
    [setEdges, setNodes, recomputeDirty]
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  const updateNodeParams = useCallback(
    (nodeId: string, params: Record<string, unknown>) => {
      setNodes((nds) => {
        const updated = nds.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, params } } : n));
        // D-56: editar params/código marca sucio ese nodo y todo lo aguas abajo.
        return recomputeDirty(updated, edges);
      });
    },
    [setNodes, edges, recomputeDirty]
  );

  const stopPipeline = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  // ── Pipeline execution ──────────────────────────────────────────────────
  const runPipeline = useCallback(async () => {
    if (isRunning || nodes.length === 0) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsRunning(true);

    // D-56: Run parcial. skip_nodes = ids del snapshot que NO están sucios y ya
    // tienen resultado en éxito. Primer Run (sin snapshot) o grafo estructuralmente
    // distinto → sin skip_nodes (full run). El frontend calcula, el backend obedece.
    const snap = lastRunSnapshotRef.current;
    const edgeKey = edges
      .map((e) => `${e.source}:${e.sourceHandle ?? ""}->${e.target}:${e.targetHandle ?? ""}`)
      .sort()
      .join("|");
    const structurallySame = snap != null && snap.edgeKey === edgeKey;
    const skipNodeIds = structurallySame
      ? nodes
          .filter((n) => !n.data.dirty && n.data.status === "success" && snap!.signature.has(n.id))
          .map((n) => n.id)
      : [];

    // Reset status sólo de los nodos que se re-ejecutan (conserva los saltados).
    setNodes((nds) =>
      nds.map((n) =>
        skipNodeIds.includes(n.id)
          ? n
          : { ...n, data: { ...n.data, status: "idle" as const, result: undefined } }
      )
    );

    // Serialize graph
    const graph = {
      nodes: nodes.map((n) => ({
        id: n.id,
        kind: n.data.kind as string,
        params: n.data.params,
      })),
      edges: edges.map((e) => ({ source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
    };

    try {
      const response = await executePipeline(graph, controller.signal, skipNodeIds);

      // Animate nodes sequentially using execution_order
      const order = response.execution_order.length > 0
        ? response.execution_order
        : nodes.map((n) => n.id);

      for (const nodeId of order) {
        if (skipNodeIds.includes(nodeId)) continue; // no animar nodos saltados
        demoSetCurrent(nodeId);
        setNodes((nds) =>
          nds.map((n) => n.id === nodeId ? { ...n, data: { ...n.data, status: "running" as const } } : n)
        );
        await new Promise((r) => setTimeout(r, 300));

        const result = response.results[nodeId];
        if (result) {
          setNodes((nds) =>
            nds.map((n) => n.id === nodeId ? { ...n, data: { ...n.data, status: result.status as "success" | "error", result } } : n)
          );
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      setTimeout(() => demoSetCurrent(null), 600);

      if (response.success) {
        // D-56: run íntegro OK → refrescar snapshot y limpiar dirty en todos los nodos.
        const signature = new Map<string, string>();
        for (const n of nodes) {
          signature.set(n.id, nodeSignature(n.id, n.data.kind as string, n.data.params, edges));
        }
        lastRunSnapshotRef.current = { signature, edgeKey };
        setNodes((nds) => nds.map((n) => (n.data.dirty ? { ...n, data: { ...n.data, dirty: false } } : n)));
        toast.success(
          skipNodeIds.length > 0
            ? `Pipeline executed — skipped ${skipNodeIds.length} cached node(s)`
            : "Pipeline executed successfully"
        );
      } else {
        toast.error("Pipeline execution failed");
      }

      // Persist run to Django so it appears in admin + Dashboard Builder history
      fetchWithAuth(`${DJANGO_API_BASE}/runs/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipeline: currentPipelineId,
          status: response.success ? "success" : "error",
          results: response.results,
          started_at: new Date().toISOString(),
          finished_at: new Date().toISOString(),
        }),
      }).catch(() => { /* non-fatal — run still works without Django persistence */ });
    } catch (err) {
      demoSetCurrent(null);
      if (err instanceof Error && err.name === "AbortError") {
        setNodes((nds) =>
          nds.map((n) =>
            n.data.status === "running"
              ? { ...n, data: { ...n.data, status: "idle" as const, result: undefined } }
              : n
          )
        );
        toast.info("Pipeline detenido");
      } else {
        setNodes((nds) =>
          nds.map((n) => ({
            ...n,
            data: {
              ...n.data,
              status: "error" as const,
              result: { status: "error" as const, error: err instanceof Error ? err.message : "Execution failed" },
            },
          }))
        );
        toast.error(err instanceof Error ? err.message : "Pipeline execution failed");
      }
    } finally {
      abortControllerRef.current = null;
      setIsRunning(false);
    }
  }, [isRunning, nodes, edges, setNodes, currentPipelineId, demoSetCurrent, nodeSignature]);

  // ── Partial execution: run pipeline starting from a specific node ────────
  const runFromNode = useCallback(async (startNodeId: string) => {
    if (isRunning || nodes.length === 0) return;

    // Compute all ancestors of startNodeId using BFS backward through edges
    const ancestorSet = new Set<string>();
    const queue = [startNodeId];
    const parentMap = new Map<string, string[]>();
    for (const e of edges) {
      if (!parentMap.has(e.target)) parentMap.set(e.target, []);
      parentMap.get(e.target)!.push(e.source);
    }
    // Walk upward — ancestors are the nodes we want to SKIP (reuse cache)
    const visited = new Set<string>();
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const parent of parentMap.get(cur) ?? []) {
        if (!visited.has(parent)) {
          ancestorSet.add(parent);
          queue.push(parent);
        }
      }
    }
    // The skip list: all ancestors that already have a cached success result
    const skipNodeIds = [...ancestorSet].filter((id) => {
      const nd = nodes.find((n) => n.id === id);
      return nd?.data.status === "success";
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsRunning(true);

    // Reset only the nodes that will actually run (not the skipped ones)
    setNodes((nds) =>
      nds.map((n) =>
        skipNodeIds.includes(n.id)
          ? n  // keep cached status
          : { ...n, data: { ...n.data, status: "idle" as const, result: undefined } }
      )
    );

    const graph = {
      nodes: nodes.map((n) => ({
        id: n.id,
        kind: n.data.kind as string,
        params: n.data.params,
      })),
      edges: edges.map((e) => ({ source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
    };

    try {
      const response = await executePipeline(graph, controller.signal, skipNodeIds);

      const order = response.execution_order.length > 0
        ? response.execution_order
        : nodes.map((n) => n.id);

      for (const nodeId of order) {
        // Don't animate skipped nodes
        if (skipNodeIds.includes(nodeId)) continue;

        demoSetCurrent(nodeId);
        setNodes((nds) =>
          nds.map((n) => n.id === nodeId ? { ...n, data: { ...n.data, status: "running" as const } } : n)
        );
        await new Promise((r) => setTimeout(r, 300));

        const result = response.results[nodeId];
        if (result) {
          const matchedNode = nodes.find((n) => n.id === nodeId);
          if (matchedNode?.data.kind === "trainNeuralNetwork" && result.status === "success") {
            agentNNTrainComplete({
              epochs: 1, // Will be overridden by the refetch in NeuralNetView
              finalLoss: 0,
              finalAccuracy: 0
            });
          }
          setNodes((nds) =>
            nds.map((n) => n.id === nodeId ? { ...n, data: { ...n.data, status: result.status as "success" | "error", result } } : n)
          );
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      setTimeout(() => demoSetCurrent(null), 600);

      const ranCount = order.filter((id) => !skipNodeIds.includes(id)).length;
      if (response.success) {
        toast.success(`Executed ${ranCount} node(s) — skipped ${skipNodeIds.length} cached`);
      } else {
        toast.error("Pipeline execution failed");
      }
    } catch (err) {
      demoSetCurrent(null);
      if (err instanceof Error && err.name === "AbortError") {
        setNodes((nds) =>
          nds.map((n) =>
            n.data.status === "running"
              ? { ...n, data: { ...n.data, status: "idle" as const, result: undefined } }
              : n
          )
        );
        toast.info("Pipeline detenido");
      } else {
        toast.error(err instanceof Error ? err.message : "Partial execution failed");
      }
    } finally {
      abortControllerRef.current = null;
      setIsRunning(false);
    }
  }, [isRunning, nodes, edges, setNodes, demoSetCurrent]);

  // Low-level save: PUT if pipelineId is provided, POST otherwise.
  const savePipelineRequest = useCallback(
    async (pipelineId: number | null, name: string, description: string) => {
      const graph = {
        nodes: nodes.map((n) => ({
          id: n.id,
          kind: n.data.kind as string,
          params: n.data.params,
          position: n.position,          // ← persist canvas position
        })),
        edges: edges.map((e) => ({
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
      };

      const url = pipelineId !== null
        ? `${DJANGO_API_BASE}/pipelines/${pipelineId}/`
        : `${DJANGO_API_BASE}/pipelines/`;
      const method = pipelineId !== null ? "PUT" : "POST";

      try {
        const res = await fetchWithAuth(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, description, nodes: graph.nodes, edges: graph.edges }),
        });

        if (!res.ok) {
          toast.error("Failed to save pipeline");
          return;
        }

        // Capture the new id (on POST) or reuse existing (on PUT)
        let savedId: number | null = pipelineId;
        try {
          const body = await res.json();
          if (body && typeof body.id === "number") savedId = body.id;
        } catch {
          // PUT may return no body — not fatal
        }

        setCurrentPipelineId(savedId);
        setCurrentPipelineName(name);
        toast.success(pipelineId !== null ? "Pipeline updated" : "Pipeline saved");
      } catch {
        toast.error("Error saving pipeline");
      }
    },
    [nodes, edges]
  );

  // "Save" button: if there's a known pipelineId, silently update; otherwise open the modal.
  const handleQuickSave = useCallback(() => {
    if (currentPipelineId !== null && currentPipelineName) {
      savePipelineRequest(currentPipelineId, currentPipelineName, "");
    } else {
      setSaveAsMode(false);
      setIsSaveModalOpen(true);
    }
  }, [currentPipelineId, currentPipelineName, savePipelineRequest]);

  // "Save As" button: always open the modal to create a new pipeline (clone).
  const handleSaveAs = useCallback(() => {
    setSaveAsMode(true);
    setIsSaveModalOpen(true);
  }, []);

  // Modal callback: route to PUT (quick first save on an unnamed canvas) or POST (Save As).
  const handleModalSave = useCallback(
    async (name: string, description: string) => {
      const targetId = saveAsMode ? null : currentPipelineId;
      await savePipelineRequest(targetId, name, description);
    },
    [saveAsMode, currentPipelineId, savePipelineRequest]
  );

  // ── Agent event listeners (must be after runPipeline) ───────────────────
  useEffect(() => {
    const cleanupAdd = onAgentEvent<AgentAddPipelineNode>("pipeline:addNode", (detail) => {
      const kind = detail.kind as NodeKind;
      if (!NODE_META[kind]) return;

      setNodes((nds) => {
        const id = nextId();
        const lastNode = nds[nds.length - 1];
        const position = lastNode
          ? { x: lastNode.position.x, y: lastNode.position.y + 120 }
          : { x: 250, y: 100 };

        const newNode: Node<PipelineNodeData> = {
          id,
          type: "pipeline",
          position,
          data: {
            kind,
            params: { ...defaultParams(kind), ...detail.params },
            datasetInfo: kind === "dataSource" ? datasetInfo : undefined,
            status: "idle",
            result: undefined,
            agentAdded: true,
          },
        };

        if (detail.connectToLast && lastNode) {
          setEdges((eds) => [
            ...eds,
            { id: `e-${lastNode.id}-${id}`, source: lastNode.id, target: id, ...defaultEdgeOptions },
          ]);
        }

        return [...nds, newNode];
      });
    });

    const cleanupExec = onAgentEvent("pipeline:execute", () => {
      runPipeline();
    });

    const cleanupData = onAgentEvent<AgentDataLoaded>("dataLoaded", () => {
      fetchProfile()
        .then((profile) => {
          setDatasetInfo({
            filename: profile.filename,
            rows: profile.rows,
            col_count: profile.col_count,
            columns: profile.columns.map((c) => c.name),
            numericColumns: profile.columns.filter((c) => c.histogram != null).map((c) => c.name),
          });
        })
        .catch(() => {});
    });

    const cleanupLoad = onAgentEvent<LoadPipelineEvent>("pipeline:load", (detail) => {
      // Remember which pipeline this is so "Save" updates in place (PUT) instead of duplicating (POST).
      // id 0 = "aún sin guardar" (plantillas y artefactos del agente lo usan como marcador):
      // tratarlo como id real mandaba el guardado a PUT /pipelines/0/ → 404 "Failed to save".
      setCurrentPipelineId(typeof detail.id === "number" && detail.id > 0 ? detail.id : null);
      setCurrentPipelineName(detail.name ?? "");
      // Clear canvas and reconstruct from saved nodes/edges
      setEdges([]);
      const reconstructed: Node<PipelineNodeData>[] = (detail.nodes ?? []).map((n: any, i: number) => ({
        id: n.id,
        type: "pipeline",
        position: n.position ?? { x: 200, y: 80 + i * 130 }, // ← restore saved position
        data: {
          kind: n.kind as NodeKind,
          params: n.params ?? defaultParams(n.kind as NodeKind),
          datasetInfo: n.kind === "dataSource" ? datasetInfo : undefined,
          status: "idle" as const,
          result: undefined,
        },
      }));
      setNodes(reconstructed);
      const reconstructedEdges = (detail.edges ?? []).map((e: any) => ({
        id: `e-${e.source}-${e.sourceHandle ?? ""}-${e.target}-${e.targetHandle ?? ""}`,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        ...defaultEdgeOptions,
      }));
      setEdges(reconstructedEdges);
      setSelectedNodeId(null);
      setTimeout(() => rfInstanceRef.current?.fitView({ padding: 0.1 }), 100);
    });

    return () => {
      cleanupAdd();
      cleanupExec();
      cleanupData();
      cleanupLoad();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetInfo, runPipeline]);

  const deleteNode = useCallback(
    (nodeId: string) => {
      const nextEdges = edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
      setEdges(nextEdges);
      setNodes((nds) => {
        const remaining = nds.filter((n) => n.id !== nodeId);
        // D-56: borrar un nodo cambia el cableado de sus descendientes → recalcular dirty.
        return recomputeDirty(remaining, nextEdges);
      });
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
    },
    [setNodes, setEdges, selectedNodeId, edges, recomputeDirty]
  );

  // Merge selection + callbacks into node data
  const nodesWithSelection = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        selected: n.id === selectedNodeId,
        data: {
          ...n.data,
          onPreview: (nodeId: string) => setPreviewNodeId(nodeId),
          onDelete: (nodeId: string) => deleteNode(nodeId),
          onRunFrom: (nodeId: string) => runFromNode(nodeId),
        },
      })),
    [nodes, selectedNodeId, deleteNode, runFromNode]
  );

  return (
    <div className="flex flex-col h-full relative">
      {!isDemoMode && (
        <>
          <Toolbar
            onAddNode={addNode}
            onClear={clearCanvas}
            onExecute={runPipeline}
            onStop={stopPipeline}
            onSave={handleQuickSave}
            onSaveAs={handleSaveAs}
            onAutoML={() => setIsAutoMLOpen(true)}
            onPublishDesigner={() => setIsPublishModalOpen(true)}
            pipelineName={currentPipelineName}
            isRunning={isRunning}
            dirtyCount={dirtyCount}
          />
          <button
            onClick={toggleDemo}
            className="absolute top-2 right-2 z-50 flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
            style={{ background: "var(--surface-2)", color: "var(--electric)", border: "1px solid rgba(58,160,255,0.25)" }}
            title="Demo Mode (Ctrl+Shift+D)"
          >
            ◉ Demo
          </button>
        </>
      )}

      <div className="flex flex-1 min-h-0">
        {/* React Flow Canvas */}
        <div className="flex-1 min-w-0">
          <ReactFlow
            nodes={nodesWithSelection}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            defaultEdgeOptions={defaultEdgeOptions}
            deleteKeyCode={["Backspace", "Delete"]}
            connectionLineStyle={{ stroke: "var(--cyan-glow)", strokeWidth: 1.5, strokeDasharray: "5 5" }}
            onInit={(instance) => { rfInstanceRef.current = instance as unknown as ReactFlowInstance; }}
            style={{ background: "var(--surface-1)" }}
            onMove={(_, viewport) => {
              viewportRef.current = viewport;
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} color="#222A35" gap={20} size={1.5} />
            <Controls style={{ background: "transparent", border: "none", boxShadow: "none" }} />
            {nodes.length === 0 && (
              <div className="absolute inset-0 flex flex-col items-center justify-center z-10 pointer-events-none select-none">
                <Workflow size={48} className="mb-3" style={{ color: "var(--surface-3)" }} />
                <p className="text-sm font-medium" style={{ color: "var(--ink-dim)" }}>Drag nodes from the toolbar to start building</p>
                <p className="text-xs mt-1" style={{ color: "var(--ink-dim)", opacity: 0.6 }}>or ask QUO to build a pipeline for you</p>
              </div>
            )}
            <MiniMap
              style={{ background: "var(--surface-0)", border: "1px solid var(--surface-3)", borderRadius: 8 }}
              maskColor="rgba(0,0,0,0.6)"
              nodeColor={(n) => {
                const data = n.data as PipelineNodeData;
                return NODE_META[data.kind]?.color ?? "#444";
              }}
            />
          </ReactFlow>
        </div>

        {/* Config / Preview Panel — hidden in demo mode */}
        {!isDemoMode && (
          <div
            className="w-[300px] shrink-0 flex flex-col"
            style={{ background: "var(--surface-2)", borderLeft: "1px solid var(--surface-3)" }}
          >
            <div className="px-4 py-3 shrink-0" style={{ borderBottom: "1px solid var(--surface-3)" }}>
              <div
                className="text-[11px] font-bold uppercase tracking-widest"
                style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
              >Node Inspector</div>
            </div>
            <div className="flex-1 min-h-0">
              <ConfigPanel
                node={selectedNode}
                columnNames={effectiveColumnNames}
                numericColumns={effectiveNumericColumns}
                datasetInfo={datasetInfo}
                onParamsChange={updateNodeParams}
              />
            </div>
          </div>
        )}
      </div>

      {/* Data preview modal */}
      {previewNodeId && (() => {
        const n = nodes.find((nd) => nd.id === previewNodeId);
        if (!n || !n.data.result) return null;
        return (
          <DataPreviewModal
            nodeKind={n.data.kind}
            result={n.data.result}
            onClose={() => setPreviewNodeId(null)}
          />
        );
      })()}

      <SaveModal
        isOpen={isSaveModalOpen}
        onClose={() => setIsSaveModalOpen(false)}
        onSave={handleModalSave}
        title={saveAsMode ? "Save Pipeline As…" : "Save Pipeline"}
        descriptionLabel="Pipeline Description"
        initialName={saveAsMode ? `${currentPipelineName || "Pipeline"} (copy)` : currentPipelineName}
      />

      {/* "Guardar como Diseñador" (D-32): publica el pipeline vivo como Diseñador. */}
      <PublishModal
        isOpen={isPublishModalOpen}
        onClose={() => setIsPublishModalOpen(false)}
      />

      <DemoOverlay />

      <AutoMLPanel
        isOpen={isAutoMLOpen}
        onClose={() => setIsAutoMLOpen(false)}
        columnNames={datasetInfo?.columns ?? []}
      />
    </div>
  );
}
