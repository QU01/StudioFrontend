"use client";

// ── Identidad visual de las tool calls del chat ──────────────────────────────────────
//
// Cada tool se reconoce de un vistazo por su FAMILIA (CAD, CFD, FEM, diseño, pipeline,
// sistemas, red, ficheros…): un icono en una pastilla teñida con el color de la familia, un
// nombre legible («CAD Preview» en vez de `cad_preview`) y un resumen de una línea de su
// argumento principal. El id técnico sigue a la vista, en mono y atenuado, porque es lo que se
// audita y lo que aparece en los diarios.

import type { ComponentType, CSSProperties } from "react";
import {
  Box,
  Wind,
  Grid3x3,
  Cpu,
  Workflow,
  Radar,
  Globe,
  FileText,
  Network,
  Layers,
  Brain,
  GitBranch,
  Plug,
  ShieldCheck,
  Terminal,
  Image as ImageIcon,
  ListChecks,
  Wrench,
  Gauge,
  NotebookPen,
  Sparkles,
} from "lucide-react";

export interface ToolVisual {
  /** Familia (clave estable, también para tests). */
  family: string;
  Icon: ComponentType<{ size?: number; style?: CSSProperties; strokeWidth?: number }>;
  /** Color de marca de la familia (icono y tinte de la pastilla). */
  color: string;
}

interface FamilyRule {
  family: string;
  test: (tool: string) => boolean;
  Icon: ToolVisual["Icon"];
  color: string;
}

const pre = (...ps: string[]) => (tool: string) => ps.some((p) => tool.startsWith(p));
const has = (...ps: string[]) => (tool: string) => ps.some((p) => tool.includes(p));

// Orden = prioridad: la primera regla que casa gana.
const RULES: FamilyRule[] = [
  { family: "mcp", test: pre("mcp__", "mcp_"), Icon: Plug, color: "#5FD3F3" },
  { family: "delegation", test: pre("delegate_", "iterate_", "get_task", "cancel_task", "resume_task", "list_tasks"), Icon: GitBranch, color: "#C59BFF" },
  { family: "cad", test: pre("cad_", "generate_geometry"), Icon: Box, color: "#5CC8E8" },
  { family: "notebook", test: pre("notebook_"), Icon: NotebookPen, color: "#5EEAD4" },
  { family: "cfd", test: pre("cfd_", "mesh_"), Icon: Wind, color: "#7FA8F5" },
  { family: "fem", test: pre("fem_"), Icon: Grid3x3, color: "#4FD1A5" },
  { family: "turbo", test: pre("turbo_"), Icon: Gauge, color: "#F2B84B" },
  { family: "neural", test: pre("neural_"), Icon: Brain, color: "#C59BFF" },
  { family: "batch", test: pre("sim_"), Icon: Layers, color: "#A3D65C" },
  { family: "systems", test: pre("system_", "se_"), Icon: Network, color: "#E8C35A" },
  { family: "pipeline", test: pre("pipeline_"), Icon: Workflow, color: "#8F9BFF" },
  { family: "forecast", test: pre("pr_"), Icon: Radar, color: "#F08A5D" },
  { family: "verify", test: has("verification", "verdict", "provenance", "envelope"), Icon: ShieldCheck, color: "#C4CDD6" },
  { family: "web", test: has("web_", "scholarly", "fetch_url", "research"), Icon: Globe, color: "#5CB8B2" },
  { family: "visual", test: has("visualization", "dashboard", "view_pdf", "image"), Icon: ImageIcon, color: "#F2B84B" },
  { family: "command", test: has("command", "shell", "python"), Icon: Terminal, color: "#9AA6B4" },
  { family: "files", test: has("file", "workspace", "read_result", "note", "attachment", "document"), Icon: FileText, color: "#9AA6B4" },
  { family: "plan", test: has("plan", "spec", "confirm"), Icon: ListChecks, color: "#4FD1A5" },
  { family: "design", test: pre("design_", "phy_", "evaluate_", "compile_", "propose_", "calibrat"), Icon: Cpu, color: "#3AA0FF" },
  { family: "skill", test: has("skill"), Icon: Sparkles, color: "#C59BFF" },
];

const DEFAULT_VISUAL: ToolVisual = { family: "tool", Icon: Wrench, color: "#9AA6B4" };

export function toolVisual(tool: string): ToolVisual {
  const t = tool.toLowerCase();
  const r = RULES.find((rule) => rule.test(t));
  return r ? { family: r.family, Icon: r.Icon, color: r.color } : DEFAULT_VISUAL;
}

// Siglas que se escriben en mayúsculas en el nombre legible.
const ACRONYMS = new Set([
  "cad", "cfd", "fem", "step", "stl", "pdf", "mcp", "id", "url", "hitl", "icd", "vcrm", "se",
  "pr", "json", "csv", "dxf", "svg", "ai", "ml", "sa", "vof", "cht", "mrf", "rans", "les", "gpu",
]);

/** `cad_preview` → «CAD Preview»; `mcp__server__tool` → «Tool» (el servidor va en el resumen). */
export function humanizeToolName(tool: string): string {
  const base = tool.startsWith("mcp__") ? tool.split("__").slice(2).join("_") || tool : tool;
  return base
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

// Argumentos que mejor resumen la llamada, por orden de preferencia.
const SUMMARY_KEYS = [
  "query", "question", "brief", "task", "prompt", "objective", "goal", "title", "name", "path",
  "filename", "url", "draft_id", "generator_ref", "run_id", "invocation_id", "system_id", "doc_id",
  "command", "model", "backend",
];

/** Resumen de una línea del argumento principal (o "" si no hay nada legible). */
export function summarizeToolInput(tool: string, input: Record<string, unknown>): string {
  const parts: string[] = [];
  if (tool.startsWith("mcp__")) {
    const server = tool.split("__")[1];
    if (server) parts.push(server);
  }
  for (const k of SUMMARY_KEYS) {
    const v = input[k];
    if (typeof v === "string" && v.trim()) {
      parts.push(v.trim().replace(/\s+/g, " "));
      break;
    }
    if (typeof v === "number") {
      parts.push(`${k}=${v}`);
      break;
    }
  }
  if (parts.length === 0) {
    // Primer string corto de los argumentos, si lo hay.
    for (const v of Object.values(input)) {
      if (typeof v === "string" && v.trim() && v.length < 200 && !v.trim().startsWith("{")) {
        parts.push(v.trim().replace(/\s+/g, " "));
        break;
      }
    }
  }
  const s = parts.join(" · ");
  return s.length > 90 ? `${s.slice(0, 89)}…` : s;
}

/** ¿Los argumentos son planos (todo primitivo y corto)? Entonces se pintan como tabla clave/valor. */
export function isFlatInput(input: Record<string, unknown>): boolean {
  const vals = Object.values(input);
  return (
    vals.length > 0 &&
    vals.length <= 12 &&
    vals.every(
      (v) =>
        v === null ||
        typeof v === "number" ||
        typeof v === "boolean" ||
        (typeof v === "string" && v.length <= 240 && !v.includes("\n") && !/^\s*[[{]/.test(v)),
    )
  );
}
