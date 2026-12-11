import type { PublishedWidget } from "../types";
import { useRenderT, type RenderDict } from "../lang";

const TEXT: RenderDict<{ noData: string; more: (n: number) => string }> = {
  es: { noData: "Sin datos", more: (n) => `… ${n} filas más` },
  en: { noData: "No data", more: (n) => `… ${n} more rows` },
};

export const MAX_TABLE_ROWS = 500;

function cellText(v: unknown): string {
  if (typeof v === "object") {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
}

function isRecord(r: unknown): r is Record<string, unknown> {
  return !!r && typeof r === "object";
}

/**
 * Tabla a partir de `data_snapshot.value`: lista de objetos, o `{rows, columns?}`.
 * Pinta como máximo 500 filas y anuncia las que sobran (incluidas las que el snapshot
 * ya recortó al publicar).
 */
export function DataTable({ widget }: { widget: PublishedWidget }) {
  const tx = useRenderT(TEXT);
  const value = widget.data_snapshot?.value;
  let rows: Array<Record<string, unknown>> = [];
  let columns: string[] | null = null;
  if (Array.isArray(value)) {
    rows = value.filter(isRecord);
  } else if (isRecord(value)) {
    if (Array.isArray(value.rows)) rows = value.rows.filter(isRecord);
    if (Array.isArray(value.columns)) columns = value.columns.map(String);
  }
  if (rows.length === 0) {
    return <div className="flex h-full items-center justify-center text-xs text-white/20">{tx.noData}</div>;
  }
  const cols = columns ?? Object.keys(rows[0]);
  const shown = rows.slice(0, MAX_TABLE_ROWS);
  const dropped = rows.length - shown.length + (widget.data_snapshot?.truncated?.rows_dropped ?? 0);

  return (
    <div className="h-full w-full overflow-auto">
      <table className="w-full border-collapse text-[11px]">
        <thead className="sticky top-0 bg-quasar-surface">
          <tr>
            {cols.map((c) => (
              <th
                key={c}
                className="whitespace-nowrap border-b border-white/10 px-2 py-1 text-left font-semibold text-white/50"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, i) => (
            <tr key={i} className="border-b border-white/5 hover:bg-white/5">
              {cols.map((c) => (
                <td key={c} className="max-w-[160px] truncate whitespace-nowrap px-2 py-1 text-white/60">
                  {row[c] == null ? <i className="text-white/20">null</i> : cellText(row[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {dropped > 0 && <div className="px-2 py-1 text-[10px] text-ink-dim">{tx.more(dropped)}</div>}
    </div>
  );
}
