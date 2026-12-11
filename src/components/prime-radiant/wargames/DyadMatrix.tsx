"use client";
// Matriz de díadas: cuántas acciones de cada tipo (cuadrante CAMEO/PLOVER) dirigió cada actor a otro.
import { QUADS, useWg } from "./shared";

export function DyadMatrix({ dyads, names }: { dyads: Record<string, Record<string, number>> | undefined; names: Record<string, string> }) {
  const tr = useWg();
  const rows = Object.entries(dyads ?? {});
  if (!rows.length) return null;
  const who = (key: string) => {
    const [from, to] = key.split(">");
    return (names[from] ?? from) + " → " + (to === "*" ? tr("dyads.none") : names[to] ?? to);
  };
  return (
    <section aria-label={tr("dyads.title")} className="min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{tr("dyads.title")}</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-[12.5px]">
          <thead className="text-[11px] text-[var(--ink-muted)]">
            <tr>
              <th className="py-1.5 pr-3 font-medium">{tr("dyads.pair")}</th>
              {QUADS.map((q) => <th key={q} className="py-1.5 pr-3 text-right font-medium">{tr("quad." + q)}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] font-mono">
            {rows.map(([key, counts]) => (
              <tr key={key}>
                <td className="py-1.5 pr-3 font-sans">{who(key)}</td>
                {QUADS.map((q) => <td key={q} className="py-1.5 pr-3 text-right">{counts[q] ?? 0}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
