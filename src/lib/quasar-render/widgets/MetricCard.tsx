import type { PublishedWidget } from "../types";

function displayOf(data: unknown): string {
  if (data == null || data === "") return "—";
  if (typeof data === "object") {
    try {
      return JSON.stringify(data);
    } catch {
      return String(data);
    }
  }
  const n = Number(data);
  if (typeof data !== "boolean" && Number.isFinite(n) && String(data).trim() !== "") {
    return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
  }
  return String(data);
}

export function MetricCard({ widget }: { widget: PublishedWidget }) {
  const config = widget.config ?? {};
  const suffix = config.suffix != null ? String(config.suffix) : "";
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
      <div className="break-all text-3xl font-bold tabular-nums text-quasar-accent">
        {displayOf(widget.data_snapshot?.value)}
        {suffix && <span className="ml-1 text-lg text-white/40">{suffix}</span>}
      </div>
      {!!config.title && <div className="mt-1 text-[11px] text-white/40">{String(config.title)}</div>}
    </div>
  );
}
