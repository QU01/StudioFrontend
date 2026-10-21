import { Atom, Brain, ChartColumn, CodeXml, Database, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { STAGES, type Stage } from "@/lib/pipeline/contracts";

/**
 * UI-SPEC §Color (R-6): categorical stage colours, outside the 60/30/10 split. They paint dots, icon tiles
 * and small labels only, never a card border, a large background or paragraph text, and selection never
 * depends on them. No magenta. The stage itself comes from the catalogue; nothing here deduces it.
 */
export const STAGE_ORDER: readonly Stage[] = STAGES;

export const STAGE_COLORS: Record<Stage, string> = {
  data: "#4DA3FF",
  prepare: "#2DD4BF",
  model: "#A78BFA",
  physics: "#F5C518",
  results: "#FB923C",
  advanced: "var(--ink-muted)",
};

export const STAGE_ICONS: Record<Stage, LucideIcon> = {
  data: Database,
  prepare: SlidersHorizontal,
  model: Brain,
  physics: Atom,
  results: ChartColumn,
  advanced: CodeXml,
};
