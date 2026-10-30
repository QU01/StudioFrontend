"use client";

// Datasets de simulación (fase 29 del CFD) en la gestión de datos de siempre: se listan desde `/api/data`
// y se cargan como el dataset activo, sin un almacén paralelo.

import { useEffect, useState } from "react";
import { Loader2, Wind } from "lucide-react";
import { useT } from "@/lib/i18n";
import { listDataSimDatasets, loadSimDatasetInData, type SimDataset } from "@/lib/simDataset";

export function SimDatasetsSection({ onLoaded }: { onLoaded: () => void }) {
  const t = useT();
  const [rows, setRows] = useState<SimDataset[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void listDataSimDatasets().then((r) => setRows(r ?? [])); }, []);
  if (!rows.length) return null;
  const load = async (d: SimDataset) => {
    setBusy(d.dataset_id); setError("");
    try { await loadSimDatasetInData(d.dataset_id, d.version); onLoaded(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };
  return (
    <div className="w-full max-w-2xl" data-testid="data-sim-datasets">
      <div className="mb-3 flex items-center gap-2">
        <Wind size={14} style={{ color: "var(--electric)" }} />
        <span className="text-[11px] font-bold uppercase tracking-widest" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}>
          {t("cad.cfd.dataset.dataTitle")}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {rows.map((d) => (
          <button key={d.dataset_id} type="button" disabled={busy !== null} onClick={() => void load(d)}
            className="rounded-xl border p-3 text-left transition-all disabled:opacity-60" style={{ borderColor: "rgba(58,160,255,0.3)", background: "rgba(58,160,255,0.06)" }}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold" style={{ color: "var(--electric)" }}>{d.title}</span>
              {busy === d.dataset_id ? <Loader2 size={13} className="animate-spin" /> : <span className="text-[10px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}>{d.dataset_id} · v{d.version}</span>}
            </div>
            <p className="mt-1 text-[11px]" style={{ color: "var(--ink-muted)", fontFamily: "var(--quasar-font-mono)" }}>
              {t("cad.cfd.dataset.rows", { n: d.n_rows })} · {[...d.columns.inputs, ...d.columns.qois].map((c) => c.name).join(", ")}
              {d.stale ? ` · ${t("cad.cfd.dataset.stale", { reasons: d.stale_reasons.map((r) => r.code).join(", ") })}` : ""}
            </p>
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="mt-2 text-[11px]" style={{ color: "#EF4444" }}>{error}</p> : null}
    </div>
  );
}
