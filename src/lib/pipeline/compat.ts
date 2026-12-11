import type { CatalogResponse, Graph, GraphEdge, L10n, NodeSpec, PortSpec, PortType, Stage } from "./contracts";
import { STAGES } from "./contracts";
import { pickL10n, specOf } from "./catalogText";
import { translate, type Locale } from "../i18n/index";

/** Connection rule shared by the canvas, the picker and the validator: equal types, or `Any` on either side. */
export function portsFit(output: PortType, input: PortType): boolean {
  return output === input || output === "Any" || input === "Any";
}

export function portTypeOf(graph: Graph, catalog: CatalogResponse, nodeId: string, handle: string, dir: "output" | "input"): PortType | undefined {
  const node = graph.nodes.find(n => n.id === nodeId);
  const spec = node ? specOf(catalog, node.kind) : undefined;
  if (!spec) return undefined;
  return (dir === "output" ? spec.outputs : spec.inputs).find(p => p.name === handle)?.type;
}

function successors(graph: Graph): Map<string, string[]> {
  const next = new Map<string, string[]>();
  for (const e of graph.edges) next.set(e.source, [...(next.get(e.source) ?? []), e.target]);
  return next;
}

/** Ids reachable from `from` following edges (`from` itself is included only when a cycle returns to it). */
export function descendantsOf(graph: Graph, from: string): Set<string> {
  const next = successors(graph);
  const seen = new Set<string>();
  const stack = [...(next.get(from) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return seen;
}

/** Ids that feed `to` following edges backwards (`to` itself is included only when a cycle returns to it). */
export function ancestorsOf(graph: Graph, to: string): Set<string> {
  const previous = new Map<string, string[]>();
  for (const e of graph.edges) previous.set(e.target, [...(previous.get(e.target) ?? []), e.source]);
  const seen = new Set<string>();
  const stack = [...(previous.get(to) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(previous.get(id) ?? []));
  }
  return seen;
}

/** Adding `source -> target` closes a cycle when `source` is `target` or already downstream of it. */
export function wouldCreateCycle(graph: Graph, source: string, target: string): boolean {
  return source === target || descendantsOf(graph, target).has(source);
}

/** Strongly connected groups that form a cycle (size > 1 or a self loop), members in graph order. */
export function cyclicGroups(graph: Graph): string[][] {
  const next = successors(graph);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  let counter = 0;
  const visit = (id: string) => {
    index.set(id, counter);
    low.set(id, counter);
    counter++;
    stack.push(id);
    onStack.add(id);
    for (const to of next.get(id) ?? []) {
      if (!index.has(to)) {
        visit(to);
        low.set(id, Math.min(low.get(id) as number, low.get(to) as number));
      } else if (onStack.has(to)) low.set(id, Math.min(low.get(id) as number, index.get(to) as number));
    }
    if (low.get(id) === index.get(id)) {
      const group: string[] = [];
      let member: string;
      do {
        member = stack.pop() as string;
        onStack.delete(member);
        group.push(member);
      } while (member !== id);
      if (group.length > 1 || (next.get(id) ?? []).includes(id)) groups.push(group);
    }
  };
  const ids = new Set(graph.nodes.map(n => n.id));
  for (const n of graph.nodes) if (!index.has(n.id)) visit(n.id);
  const order = new Map(graph.nodes.map((n, i) => [n.id, i]));
  return groups.map(g => g.filter(id => ids.has(id)).sort((a, b) => (order.get(a) as number) - (order.get(b) as number)))
    .sort((a, b) => (order.get(a[0]) as number) - (order.get(b[0]) as number));
}

const stageRank = (stage: Stage) => STAGES.indexOf(stage);

/** The port of `spec` that takes (side `input`) or offers (side `output`) `type`: exact type first, then required, then declaration order. */
export function compatiblePort(spec: NodeSpec, type: PortType, side: "input" | "output" = "input"): PortSpec | undefined {
  const ports = (side === "input" ? spec.inputs : spec.outputs).filter(p => (side === "input" ? portsFit(type, p.type) : portsFit(p.type, type)));
  return ports.find(p => p.type === type && p.required) ?? ports.find(p => p.type === type) ?? ports.find(p => p.required) ?? ports[0];
}

export interface CompatTargets { fits: NodeSpec[]; also: NodeSpec[]; hidden: NodeSpec[] }

/**
 * Catalogue nodes that can take (or, with `side: "output"`, feed) a port of `type`.
 * `fits`: the source's suggestions first (catalogue order), then the nodes that accept the exact type by stage.
 * `also`: nodes that only accept it through an `Any` port, and the advanced stage (e.g. custom Python).
 * `hidden`: the rest, so the picker can say how many were left out.
 */
export function compatibleTargets(type: PortType, catalog: CatalogResponse,
  opts: { sourceKind?: string; viaOutput?: string; side?: "input" | "output" } = {}): CompatTargets {
  const side = opts.side ?? "input";
  const suggested = (specOf(catalog, opts.sourceKind ?? "")?.suggestedNext ?? [])
    .filter(s => opts.viaOutput === undefined || s.viaOutput === opts.viaOutput).map(s => s.kind);
  const fits: NodeSpec[] = [];
  const also: NodeSpec[] = [];
  const hidden: NodeSpec[] = [];
  for (const spec of catalog.nodes) {
    const port = compatiblePort(spec, type, side);
    if (!port) hidden.push(spec);
    else if (suggested.includes(spec.kind)) fits.push(spec);
    else if (spec.stage === "advanced" || (type !== "Any" && port.type !== type)) also.push(spec);
    else fits.push(spec);
  }
  const position = new Map(catalog.nodes.map((n, i) => [n.kind, i]));
  const byStage = (a: NodeSpec, b: NodeSpec) => stageRank(a.stage) - stageRank(b.stage) || (position.get(a.kind) as number) - (position.get(b.kind) as number);
  fits.sort((a, b) => {
    const ia = suggested.indexOf(a.kind);
    const ib = suggested.indexOf(b.kind);
    if (ia !== -1 || ib !== -1) return ia === -1 ? 1 : ib === -1 ? -1 : ia - ib;
    return byStage(a, b);
  });
  also.sort(byStage);
  return { fits, also, hidden };
}

export interface IncompatibleInput {
  targetSpec: NodeSpec;
  targetPort: PortSpec | string;
  sourceSpec: NodeSpec;
  sourcePort: PortSpec | string;
  targetNodeId?: string;
  sourceNodeId?: string;
}
export interface IncompatibleExplanation {
  expected: PortType;
  actual: PortType;
  alternative?: { kind?: string; nodeId?: string; port: string };
}

function resolvePort(ports: PortSpec[], port: PortSpec | string): PortSpec | undefined {
  return typeof port === "string" ? ports.find(p => p.name === port) : port;
}

/**
 * Why a drop is refused and what to do instead: the expected and delivered types plus the first place
 * that does accept the delivered type (a free port of the open graph first, otherwise a catalogue node).
 */
export function explainIncompatible(input: IncompatibleInput, catalog: CatalogResponse, graph?: Graph): IncompatibleExplanation {
  const target = resolvePort(input.targetSpec.inputs, input.targetPort);
  const source = resolvePort(input.sourceSpec.outputs, input.sourcePort);
  const expected = target?.type ?? "Any";
  const actual = source?.type ?? "Any";
  const result: IncompatibleExplanation = { expected, actual };
  for (const candidate of graph?.nodes ?? []) {
    if (candidate.id === input.sourceNodeId || candidate.id === input.targetNodeId) continue;
    const spec = specOf(catalog, candidate.kind);
    const port = spec ? compatiblePort(spec, actual, "input") : undefined;
    if (!port || !graph) continue;
    if (graph.edges.some(e => e.target === candidate.id && e.targetHandle === port.name)) continue;
    if (input.sourceNodeId !== undefined && wouldCreateCycle(graph, input.sourceNodeId, candidate.id)) continue;
    result.alternative = { nodeId: candidate.id, port: port.name };
    return result;
  }
  const { fits, also } = compatibleTargets(actual, catalog, { sourceKind: input.sourceSpec.kind, ...(source ? { viaOutput: source.name } : {}) });
  const first = fits[0] ?? also[0];
  const port = first ? compatiblePort(first, actual, "input") : undefined;
  if (first && port) result.alternative = { kind: first.kind, port: port.name };
  return result;
}

/** «X trabaja con el tipo A y Y entrega el tipo B (aclaración)» from the existing `pipeline.connect.*` copy. */
export function incompatibleMessage(explanation: IncompatibleExplanation, targetSpec: NodeSpec, sourceSpec: NodeSpec, locale: Locale): string {
  return translate(locale, "pipeline.connect.incompatibleBody", {
    target: pickL10n(targetSpec.label, locale),
    source: pickL10n(sourceSpec.label, locale),
    expected: translate(locale, `pipeline.portTypes.${explanation.expected}`),
    actual: translate(locale, `pipeline.portTypes.${explanation.actual}`),
    hint: translate(locale, `pipeline.portTypeHints.${explanation.actual}`),
  });
}

export interface SuggestedStep { spec: NodeSpec; viaOutput: string; why: L10n }

/**
 * `suggestedNext` of a node filtered to what makes sense now: the suggested kind exists in the catalogue,
 * accepts the type of the output it hangs from, and is not already present downstream of the node.
 */
export function suggestedAfter(spec: NodeSpec, catalog: CatalogResponse, graph: Graph, nodeId?: string): SuggestedStep[] {
  const starts = nodeId !== undefined ? [nodeId] : graph.nodes.filter(n => n.kind === spec.kind).map(n => n.id);
  const present = new Set<string>();
  for (const start of starts) for (const id of descendantsOf(graph, start)) {
    const kind = graph.nodes.find(n => n.id === id)?.kind;
    if (kind) present.add(kind);
  }
  const steps: SuggestedStep[] = [];
  for (const s of spec.suggestedNext) {
    const next = specOf(catalog, s.kind);
    const out = spec.outputs.find(p => p.name === s.viaOutput);
    if (!next || !out || present.has(next.kind) || !compatiblePort(next, out.type, "input")) continue;
    steps.push({ spec: next, viaOutput: s.viaOutput, why: s.why });
  }
  return steps;
}

export interface AutoWire { source: string; sourceHandle: string; targetHandle: string; primary: boolean }

/**
 * Connections made on its own when a node is added from `anchor` (the node and output the user dragged
 * from): the dragged output goes to the best input, and every other free REQUIRED input takes the nearest
 * compatible output of the anchor or its ancestors. Nothing is invented when no producer exists, and an
 * input is never wired twice.
 */
export function autoWirePlan(newSpec: NodeSpec, catalog: CatalogResponse, graph: Graph, anchor: { nodeId: string; port?: string } | null): AutoWire[] {
  if (!anchor || !graph.nodes.some(n => n.id === anchor.nodeId)) return [];
  const wires: AutoWire[] = [];
  const wired = new Set<string>();
  const anchorSpec = specOf(catalog, graph.nodes.find(n => n.id === anchor.nodeId)?.kind ?? "");
  const dragged = anchorSpec?.outputs.find(p => p.name === anchor.port);
  if (dragged) {
    const target = compatiblePort(newSpec, dragged.type, "input");
    if (target) {
      wires.push({ source: anchor.nodeId, sourceHandle: dragged.name, targetHandle: target.name, primary: true });
      wired.add(target.name);
    }
  }
  // Nearest first: the anchor, then its ancestors breadth first.
  const incoming = new Map<string, string[]>();
  for (const e of graph.edges as GraphEdge[]) incoming.set(e.target, [...(incoming.get(e.target) ?? []), e.source]);
  const order: string[] = [];
  const queue = [anchor.nodeId];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (order.includes(id)) continue;
    order.push(id);
    queue.push(...(incoming.get(id) ?? []));
  }
  for (const input of newSpec.inputs) {
    if (!input.required || wired.has(input.name)) continue;
    let found: AutoWire | undefined;
    for (const id of order) {
      const spec = specOf(catalog, graph.nodes.find(n => n.id === id)?.kind ?? "");
      const out = spec?.outputs.find(p => p.type === input.type) ?? spec?.outputs.find(p => portsFit(p.type, input.type));
      if (out) { found = { source: id, sourceHandle: out.name, targetHandle: input.name, primary: false }; break; }
    }
    if (found) { wires.push(found); wired.add(input.name); }
  }
  return wires;
}
