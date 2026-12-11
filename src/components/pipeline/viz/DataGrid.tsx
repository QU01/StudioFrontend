"use client";

import { createContext, useContext, useMemo, useState } from "react";
import { Segmented, Section, vizFieldClass } from "./VizOptionsPanel";
import { useLocale, useT } from "@/lib/i18n";

type ColumnType = "num" | "bool" | "text" | "empty";

interface ColumnInfo {
  name: string;
  type: ColumnType;
  min?: number;
  max?: number;
  distinct?: number;
}

const NULL_CELL = "null";

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Tipo de cada columna a partir de los valores de la página (la mayoría no nula manda). */
export function inferColumns(columns: string[], rows: unknown[][]): ColumnInfo[] {
  return columns.map((name, j) => {
    let nums = 0, bools = 0, others = 0, min = Infinity, max = -Infinity;
    const distinct = new Set<string>();
    for (const row of rows) {
      const v = row[j];
      if (v == null || (typeof v === "number" && Number.isNaN(v))) continue;
      if (typeof v === "boolean") bools++;
      else if (isNum(v)) { nums++; if (v < min) min = v; if (v > max) max = v; }
      else others++;
      if (distinct.size < 50) distinct.add(String(v));
    }
    const total = nums + bools + others;
    if (!total) return { name, type: "empty" };
    if (bools === total) return { name, type: "bool", distinct: distinct.size };
    if (nums >= total * 0.9) return { name, type: "num", min, max };
    return { name, type: "text", distinct: distinct.size };
  });
}

/** Con `true`, cada `DataGrid` del subárbol muestra su panel de opciones (búsqueda, columnas, decimales, densidad). */
export const DataGridOptionsContext = createContext(false);

export function formatNumber(v: number, locale: string, decimals: number | null = null): string {
  if (decimals != null) return v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e9)) return v.toExponential(3);
  return v.toLocaleString(locale, { maximumFractionDigits: Number.isInteger(v) ? 0 : 4 });
}

type Sort = { col: number; dir: 1 | -1 } | null;

function compare(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (isNum(a) && isNum(b)) return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

interface DataGridProps {
  columns: string[];
  rows: unknown[][];
  /** Índice de la primera fila (paginación del servidor). */
  startIndex?: number;
  /** Con varias páginas, ordenar sólo reordena la visible: se avisa en el título del botón. */
  paged?: boolean;
  compact?: boolean;
}

/** Tabla de datos con tipo y rango por columna, números alineados y orden por columna. */
export function DataGrid({ columns, rows, startIndex = 0, paged = false, compact = false }: DataGridProps) {
  const t = useT();
  const { locale } = useLocale();
  const withOptions = useContext(DataGridOptionsContext);
  const [sort, setSort] = useState<Sort>(null);
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);
  const [decimals, setDecimals] = useState<number | null>(null);
  const [dense, setDense] = useState(compact);
  const allInfo = useMemo(() => inferColumns(columns, rows), [columns, rows]);
  // Índices de las columnas visibles (el orden y los tipos salen de todas).
  const visible = useMemo(() => allInfo.map((c, j) => ({ c, j })).filter(({ c }) => !hidden.includes(c.name)), [allInfo, hidden]);
  const order = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let idx = rows.map((_, i) => i);
    if (needle) idx = idx.filter((i) => rows[i].some((v) => v != null && String(v).toLowerCase().includes(needle)));
    if (!sort) return idx;
    return idx.sort((a, b) => compare(rows[a][sort.col], rows[b][sort.col]) * sort.dir);
  }, [rows, sort, query]);

  if (rows.length === 0) {
    return <p className="p-4 text-[12px] text-[var(--ink-dim)]">{t("pipeline.modals.dataPreview.noRows")}</p>;
  }
  const G = "pipeline.modals.dataPreview.grid";
  const cycle = (col: number) => setSort((s) => (!s || s.col !== col ? { col, dir: 1 } : s.dir === 1 ? { col, dir: -1 } : null));
  const rowH = dense ? "h-8" : "h-10";
  const badge: Record<ColumnType, string> = { num: "NUM", bool: "BOOL", text: "TXT", empty: "—" };

  const table = (
    <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
      {order.length === 0 && <p className="p-4 text-[12px] text-[var(--ink-dim)]">{t(`${G}.noMatch`)}</p>}
      <table className="w-full border-separate border-spacing-0 text-[13px]" style={{ minWidth: "max-content" }}>
        <thead>
          <tr>
            <th scope="col" className="sticky top-0 z-10 w-14 border-b border-[var(--border-strong,#2E3948)] bg-[var(--surface-2)] px-3 text-right font-mono text-[11px] font-medium text-[var(--ink-dim)]">#</th>
            {visible.map(({ c, j }) => {
              const active = sort?.col === j;
              const num = c.type === "num";
              return (
                <th key={c.name} scope="col"
                  aria-sort={active ? (sort!.dir === 1 ? "ascending" : "descending") : "none"}
                  className="sticky top-0 z-10 border-b border-[var(--border-strong,#2E3948)] bg-[var(--surface-2)] p-0 font-normal">
                  <button type="button" onClick={() => cycle(j)}
                    title={paged ? t("pipeline.modals.dataPreview.grid.sortPageOnly") : t("pipeline.modals.dataPreview.grid.sortBy", { column: c.name })}
                    className={`flex w-full flex-col gap-1 px-3.5 py-2 ${num ? "items-end text-right" : "items-start text-left"} hover:bg-[var(--surface-3)]`}>
                    <span className={`flex items-center gap-1.5 whitespace-nowrap font-mono text-[12px] font-medium ${active ? "text-[var(--ink-primary)]" : "text-[#DCE3E8]"}`}>
                      {c.name}
                      <span aria-hidden="true" className="font-sans text-[11px]" style={{ color: active ? "var(--cyan)" : "#4A5868" }}>
                        {active ? (sort!.dir === 1 ? "↑" : "↓") : "↕"}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 whitespace-nowrap text-[10.5px] text-[var(--ink-dim)]">
                      <span className="rounded-[3px] bg-[var(--surface-3)] px-1.5 py-px font-semibold tracking-[0.04em] text-[var(--ink-muted)]">{badge[c.type]}</span>
                      {num && c.min != null && c.max != null
                        ? `${formatNumber(c.min, locale)} – ${formatNumber(c.max, locale)}`
                        : c.distinct != null ? t("pipeline.modals.dataPreview.grid.distinct", { count: c.distinct }) : ""}
                    </span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {order.map((ri) => {
            const row = rows[ri];
            return (
              <tr key={ri} className="group">
                <td className={`${rowH} border-b border-[#1F2733] px-3 text-right font-mono text-[11.5px] text-[var(--ink-dim)] group-hover:bg-[var(--surface-3)]`}>
                  {(startIndex + ri + 1).toLocaleString(locale)}
                </td>
                {visible.map(({ c, j }) => {
                  const v = row[j];
                  const isNull = v == null || (typeof v === "number" && Number.isNaN(v));
                  return (
                    <td key={c.name}
                      className={`${rowH} max-w-[260px] overflow-hidden text-ellipsis whitespace-nowrap border-b border-[#1F2733] px-3.5 group-hover:bg-[var(--surface-3)] ${c.type === "num" ? "text-right font-mono tabular-nums text-[#DCE3E8]" : "text-[var(--ink-muted)]"}`}>
                      {isNull ? (
                        <span className="text-[11.5px] italic text-[var(--ink-dim)]">{NULL_CELL}</span>
                      ) : typeof v === "boolean" ? (
                        <span className="inline-flex h-[22px] items-center gap-1.5 rounded-full px-2 text-[12px] font-medium"
                          style={{ color: v ? "#86EFAC" : "var(--ink-muted)", background: v ? "rgba(34,197,94,0.12)" : "var(--surface-3)" }}>
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: v ? "var(--success)" : "var(--ink-dim)" }} />
                          {v ? t("pipeline.modals.dataPreview.grid.yes") : t("pipeline.modals.dataPreview.grid.no")}
                        </span>
                      ) : isNum(v) ? (
                        <span title={String(v)}>{formatNumber(v, locale, decimals)}</span>
                      ) : (
                        <span title={String(v)}>{String(v)}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  if (!withOptions) return table;
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{table}</div>
      <aside aria-label={t(`${G}.optionsTitle`)} className="custom-scrollbar w-[280px] shrink-0 overflow-y-auto border-l border-[var(--border)]">
        <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
          <span className="text-[13px] font-semibold text-[var(--ink-primary)]">{t(`${G}.optionsTitle`)}</span>
          <button type="button" className="rounded px-1 py-1 text-[12px] text-[var(--cyan)] hover:underline"
            onClick={() => { setQuery(""); setHidden([]); setDecimals(null); setDense(compact); setSort(null); }}>
            {t(`${G}.reset`)}
          </button>
        </div>
        <Section title={t(`${G}.search`)}>
          <input type="search" aria-label={t(`${G}.search`)} className={vizFieldClass} value={query} placeholder={t(`${G}.searchPlaceholder`)} onChange={(e) => setQuery(e.target.value)} />
          <span className="text-[11.5px] text-[var(--ink-dim)]" aria-live="polite">
            {t(`${G}.matches`, { count: order.length, total: rows.length })}
          </span>
        </Section>
        <Section title={t(`${G}.visibleColumns`)}>
          <div className="flex flex-col">
            {allInfo.map((c) => (
              <label key={c.name} className="flex h-8 cursor-pointer items-center gap-2.5 font-mono text-[12.5px] text-[#DCE3E8]">
                <input type="checkbox" className="h-4 w-4" style={{ accentColor: "var(--electric)" }} checked={!hidden.includes(c.name)}
                  onChange={() => setHidden((h) => (h.includes(c.name) ? h.filter((x) => x !== c.name) : [...h, c.name]))} />
                <span className="truncate">{c.name}</span>
                <span className="ml-auto font-sans text-[11px] text-[var(--ink-dim)]">{badge[c.type]}</span>
              </label>
            ))}
          </div>
        </Section>
        <Section title={t(`${G}.format`)}>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-[var(--ink-muted)]">{t(`${G}.decimals`)}</span>
            <Segmented label={t(`${G}.decimals`)} value={decimals == null ? "auto" : String(decimals)}
              onChange={(v) => setDecimals(v === "auto" ? null : Number(v))}
              options={[{ value: "auto", label: t(`${G}.decimalsAuto`) }, ...[0, 1, 2, 3].map((n) => ({ value: String(n), label: String(n) }))]} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-[var(--ink-muted)]">{t(`${G}.density`)}</span>
            <Segmented label={t(`${G}.density`)} value={dense ? "dense" : "comfy"} onChange={(v) => setDense(v === "dense")}
              options={[{ value: "dense", label: t(`${G}.compact`) }, { value: "comfy", label: t(`${G}.comfortable`) }]} />
          </div>
        </Section>
      </aside>
    </div>
  );
}
