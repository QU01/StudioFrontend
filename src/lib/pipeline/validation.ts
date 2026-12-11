import type { CatalogResponse, Graph, GraphNode, NodeSpec, ParamSpec, ValidationIssue } from "./contracts";
import { cyclicGroups, portsFit } from "./compat";
import { pickL10n, specOf } from "./catalogText";
import { translate, type Locale } from "../i18n/index";

function both(build: (locale: Locale) => string): Pick<ValidationIssue, "message_es" | "message_en"> {
  return { message_es: build("es"), message_en: build("en") };
}

function emptyParam(param: ParamSpec, value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  return Array.isArray(value) && value.length === 0 && (param.type === "columns" || param.type === "string_list");
}

function nodeName(node: GraphNode, spec: NodeSpec | undefined, locale: Locale): string {
  return node.label?.trim() || (spec ? pickL10n(spec.label, locale) : node.id);
}

const portName = (type: string, locale: Locale) => translate(locale, `pipeline.portTypes.${type}`);

/**
 * Client-side validation against the catalogue (SC-4): empty required parameters, required inputs with no
 * connection, incompatible port types, cycles and unknown kinds. Messages are written in both languages
 * from the `pipeline.problems.*` copy so they read the same as the server's 422 items.
 */
export function validateGraph(graph: Graph, catalog: CatalogResponse): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  for (const node of graph.nodes) {
    const spec = specOf(catalog, node.kind);
    if (!spec) {
      issues.push({ node_id: node.id, code: "UNKNOWN_KIND", message_es: "Tipo de nodo desconocido.", message_en: "Unknown node kind." });
      continue;
    }
    for (const param of spec.params) {
      if (!param.required || !emptyParam(param, Object.hasOwn(node.params, param.name) ? node.params[param.name] : undefined)) continue;
      issues.push({ node_id: node.id, param: param.name, code: "REQUIRED_PARAM",
        ...both(locale => translate(locale, "pipeline.problems.requiredParam", { field: pickL10n(param.label, locale) || param.name })) });
    }
    for (const port of spec.inputs) {
      if (!port.required || graph.edges.some(e => e.target === node.id && e.targetHandle === port.name)) continue;
      issues.push({ node_id: node.id, port: port.name, code: "REQUIRED_INPUT",
        ...both(locale => translate(locale, "pipeline.problems.requiredInput", { port: portName(port.type, locale) })) });
    }
  }
  for (const e of graph.edges) {
    const source = nodes.get(e.source);
    const target = nodes.get(e.target);
    const sourceSpec = source ? specOf(catalog, source.kind) : undefined;
    const targetSpec = target ? specOf(catalog, target.kind) : undefined;
    const out = sourceSpec?.outputs.find(p => p.name === e.sourceHandle);
    const input = targetSpec?.inputs.find(p => p.name === e.targetHandle);
    if (!source || !target || !sourceSpec || !targetSpec || !out || !input || portsFit(out.type, input.type)) continue;
    issues.push({ node_id: target.id, port: input.name, code: "PORT_TYPE",
      ...both(locale => translate(locale, "pipeline.connect.incompatibleBody", {
        target: nodeName(target, targetSpec, locale), source: nodeName(source, sourceSpec, locale),
        expected: portName(input.type, locale), actual: portName(out.type, locale), hint: translate(locale, `pipeline.portTypeHints.${out.type}`),
      })) });
  }
  for (const group of cyclicGroups(graph)) {
    issues.push({ node_id: group[0], code: "CYCLE", nodes: group,
      ...both(locale => translate(locale, "pipeline.problems.cycle", {
        nodes: group.map(id => { const n = nodes.get(id); return n ? nodeName(n, specOf(catalog, n.kind), locale) : id; }).join(", "),
      })) });
  }
  return issues;
}

function issueKey(issue: ValidationIssue): string {
  if (issue.code === "CYCLE") return `CYCLE|${[...(issue.nodes ?? (issue.node_id ? [issue.node_id] : []))].sort().join(",")}`;
  return [issue.node_id ?? "", issue.code, issue.port ?? issue.param ?? ""].join("|");
}

/** Client issues first, then the server issues the client did not already report (key: node + code + port/param). */
export function mergeIssues(client: ValidationIssue[], server: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  const merged: ValidationIssue[] = [];
  for (const issue of [...client, ...server]) {
    const key = issueKey(issue);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(issue);
  }
  return merged;
}

