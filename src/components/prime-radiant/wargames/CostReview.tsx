"use client";
// Revisión de costo (409 `requires_confirmation`): muestra lo que devuelve el backend y exige
// marcar la casilla antes de relanzar con `accept_cost: true`.
import { useState } from "react";
import { useT } from "@/lib/i18n";
import type { WargameCostReview } from "@/lib/primeRadiant";
import { ghost, primary, useWg, warnChip } from "./shared";

export function CostReview({
  review,
  busy,
  onCancel,
  onConfirm,
}: {
  review: WargameCostReview;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useT();
  const tr = useWg();
  const [accepted, setAccepted] = useState(false);
  const rows: [string, string][] = [
    [tr("cost.calls"), tr("cost.callsValue", { n: review.calls })],
    ...(review.kind === "design" ? [] : ([[tr("cost.runs"), String(review.runs)], [tr("cost.turns"), String(review.turns)]] as [string, string][])),
    [tr("cost.budget"), "USD " + Number(review.budget_usd).toFixed(2)],
    [tr("cost.providers"), review.providers.join(", ") || "—"],
  ];
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wr-cost-title"
      onKeyDown={(e) => e.key === "Escape" && !busy && onCancel()}
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[rgba(5,8,12,0.85)] p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--surface-3)] bg-[var(--surface-2)] p-5 shadow-[0_24px_64px_rgba(0,0,0,0.5)] sm:p-6">
        <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{tr("cost.kicker")}</div>
        <h2 id="wr-cost-title" className="mt-1 text-xl font-semibold">{tr("cost.title." + review.kind)}</h2>
        <dl className="mt-4 divide-y divide-[var(--border)] text-[13.5px]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-wrap justify-between gap-2 py-2">
              <dt className="text-[var(--ink-muted)]">{k}</dt>
              <dd className="break-all font-mono">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[12.5px] text-[var(--ink-muted)]">{tr("cost.capNote")}</p>
        {review.subscription_usage && (
          <p className={"mt-3 rounded-lg border px-3 py-2 text-[12.5px] " + warnChip}>{tr("cost.subscription")}</p>
        )}
        <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-[13.5px]">
          <input
            type="checkbox"
            autoFocus
            className="h-5 w-5 accent-[var(--accent)]"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
          />
          {tr("cost.accept." + review.kind)}
        </label>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className={ghost} disabled={busy} onClick={onCancel}>{t("common.cancel")}</button>
          <button type="button" className={primary} disabled={busy || !accepted} onClick={onConfirm}>
            {tr("cost.confirm." + review.kind)}
          </button>
        </div>
      </div>
    </div>
  );
}
