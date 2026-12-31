"use client";

// Tarjeta de `notebook_run` (ADR 0023, §2): el código ÍNTEGRO que correrá, sin recortar ni resumir (D-115). La
// aprobación va atada en el backend al hash de exactamente este código.
import { DiffLines } from "@/components/notebooks/CellView";
import { StaticCode } from "@/components/notebooks/CodeEditor";
import { Notice, labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

export const NOTEBOOK_RUN_TOOL = "notebook_run";

interface RunCell {
  cell_id: string;
  position: number;
  source: string;
  before: string | null;
}

function parse(payload: Record<string, unknown> | undefined): { name: string; cells: RunCell[] } | null {
  const cells = payload?.cells;
  if (payload?.kind !== NOTEBOOK_RUN_TOOL || typeof payload.plan_sha256 !== "string" || !Array.isArray(cells) || cells.length === 0) return null;
  const valid = cells.every((c) => c && typeof c === "object" && typeof (c as RunCell).source === "string" && typeof (c as RunCell).position === "number");
  return valid ? { name: String(payload.name ?? ""), cells: cells as RunCell[] } : null;
}

/** Motivo por el que no se puede aprobar, o null. Sin código a la vista no hay nada que aprobar. */
export function notebookRunBlockedReason(payload: Record<string, unknown> | undefined, t: ReturnType<typeof useT>): string | null {
  return parse(payload) ? null : t("notebooks.card.unreadable");
}

export function NotebookHitlContent({ payload }: { payload?: Record<string, unknown> }) {
  const t = useT();
  const plan = parse(payload);
  if (!plan) return <Notice tone="err">{t("notebooks.card.unreadable")}</Notice>;
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[13px]" style={{ color: "var(--ink-muted)" }}>{t("notebooks.card.risk")}</p>
      <div className="flex max-h-[45vh] flex-col gap-2.5 overflow-y-auto">
        {plan.cells.map((c) => (
          <section key={c.cell_id}>
            <h4 style={labelStyle}>
              {t("notebooks.card.cell", { n: c.position })}
              {c.before !== null ? ` · ${t("notebooks.card.changed")}` : ""}
            </h4>
            {c.before !== null ? (
              <DiffLines before={c.before} after={c.source} />
            ) : (
              <div className="mt-1 rounded" style={{ background: "#1E1E1E" }}><StaticCode source={c.source} language="python" /></div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
