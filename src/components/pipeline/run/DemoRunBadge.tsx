"use client";

import { FlaskConical } from "lucide-react";
import { StatusPill } from "@/components/shell/StatusPill";
import { useT } from "@/lib/i18n";

/** D-227(b): a run that used Demo nodes says so, with a dashed pill. It never blocks anything (D-228). `nodes` are node names. */
export function DemoRunBadge({ nodes }: { nodes: string[] }) {
  const t = useT();
  const hint = t("pipeline.demoRun.hint", { nodes: nodes.join(", ") });
  return (
    <span title={hint} aria-label={hint} role="note" className="inline-flex">
      <StatusPill tone="neutral" dashed>
        <FlaskConical size={14} aria-hidden="true" />
        {t("pipeline.demoRun.badge")}
      </StatusPill>
    </span>
  );
}
