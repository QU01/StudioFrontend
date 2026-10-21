"use client";

import { useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { isPipelineLocked, usePipelineStore } from "@/stores/pipeline";

export function QuoTurnBanner() {
  const t = useT();
  const turn = usePipelineStore(s => s.quoTurn);
  const notice = usePipelineStore(s => s.notice);
  const undoQuoTurn = usePipelineStore(s => s.undoQuoTurn);
  const dismissQuoTurn = usePipelineStore(s => s.dismissQuoTurn);
  const clearNotice = usePipelineStore(s => s.clearNotice);
  const locked = usePipelineStore(isPipelineLocked);
  const [undoing, setUndoing] = useState(false);
  const inFlight = useRef(false);
  const partial = notice?.key === "pipeline.quo.undoPartial" ? notice : null;
  const visible = turn?.summaryVisible && !turn.editing;
  if (!visible && !partial) return null;
  const undo = async () => {
    if (!turn || locked || inFlight.current) return;
    inFlight.current = true;
    setUndoing(true);
    try { await undoQuoTurn(turn.turnId); }
    finally { inFlight.current = false; setUndoing(false); }
  };
  const dismiss = () => {
    if (turn) dismissQuoTurn();
    if (partial) clearNotice();
  };
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-[12px]" style={{ background: chrome.composer, border: "1px solid color-mix(in srgb, var(--cyan) 35%, transparent)", borderRadius: 12, padding: "8px 12px", color: "var(--ink-primary)" }}>
      <span className="flex-1">{partial ? t(partial.key, partial.vars) : turn?.changes === 1 ? t("pipeline.quo.turnSummaryOne") : t("pipeline.quo.turnSummaryOther", { count: turn?.changes ?? 0 })}</span>
      {visible && <button type="button" data-action="undo-turn" className="hitl-focusable inline-flex min-h-8 items-center gap-2 rounded-lg border px-2 disabled:cursor-not-allowed disabled:opacity-50" style={{ background: "var(--surface-3)", borderColor: chrome.composerLine }} disabled={locked || undoing} title={locked ? t("pipeline.header.lockedWhileRunning") : undefined} aria-busy={undoing} onClick={undo}>
        <Undo2 size={16} aria-hidden="true" />{t("pipeline.quo.undoTurn")}
      </button>}
      <button type="button" data-action="dismiss-turn" className="hitl-focusable min-h-8 rounded-lg px-2" style={{ color: "var(--ink-muted)" }} onClick={dismiss}>{t("pipeline.quo.dismiss")}</button>
    </div>
  );
}
