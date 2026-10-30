// Fixture visual de la pantalla 16 (fase 29) con los componentes reales y `fetch` simulado. Valores sintéticos,
// nunca datos de validación. Se empaqueta con `cfd-rotation19-ui.mts` (ENTRY_POINT=…/sim-dataset29-ui.tsx).
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { SimDatasetPanel } from "@/components/cad/cfd/SimDatasetPanel";
import { SimDatasetsSection } from "@/components/data/SimDatasetsSection";

const columns = { inputs: [{ name: "mach", unit: "1" }], qois: [
  { name: "cd", unit: "1", method: "report.forces.cd (integral de cargas del solver)", kind: "cfd_coefficient" },
  { name: "mach_max", unit: "1", method: "report.json · field_ranges.mach.max", kind: "report" }] };
const dataset = { dataset_id: "sd-0123456789ab", version: 2, versions: [1, 2], title: "Polar de Mach", created_at: "2026-10-30T12:00:00Z",
  sha256: "9f2c4e1d7a0b3c5e8f6a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6", n_rows: 5, stale: true,
  stale_reasons: [{ code: "solver_cambiado", message: "cfd-native: quasar-cfd/0.13 → quasar-cfd/0.14" }], columns,
  data_source: { tipo: "dataset", path: "sim_datasets/sd-0123456789ab/v2/dataset.csv" } };
const batch = { batch_id: "bt-0123456789ab", title: "barrido de Mach", kind: "batch", status: "done", progress: { finished: 6, total: 6 } };
const rows = [0.3, 0.4, 0.5, 0.6].map((m, i) => ({ mach: m, cd: i === 3 ? null : 0.02 + m * m / 20, mach_max: i === 3 ? null : 1.2 * m,
  row_state: ["ok", "ok", "unconverged", "failed"][i], created_from_run: `cn-00000000000${i + 1}` }));
const preview = { columns, n_rows: 4, sha256: dataset.sha256, rows,
  policy: { failed: "label", unconverged: "label", mesh_fail: "label", out_of_range: "label", extraction_failed: "label", input_missing: "label",
    counts: { selected: 6, included: 4, excluded: { failed: 0, unconverged: 0, mesh_fail: 2, out_of_range: 0, extraction_failed: 0, input_missing: 0 },
      labeled: { failed: 1, unconverged: 1, mesh_fail: 0, out_of_range: 0, extraction_failed: 0, input_missing: 0 } } } };
const catalog = { extractors: [
  { label: "Cd", extractor: { name: "cd", kind: "cfd_coefficient", quantity: "cd" } },
  { label: "Mach máximo", extractor: { name: "mach_max", kind: "report", engine: "cfd-native", path: "field_ranges.mach.max", unit: "1" } },
  { label: "Sonda de presión", extractor: { name: "p_probe", kind: "cfd_probe", field: "pressure", point: [0, 0, 0] } },
  { label: "σ_vM máxima", extractor: { name: "von_mises_max", kind: "fem_max", quantity: "von_mises" } }] };

localStorage.setItem("quasar_access_token", "fixture");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const w = window as unknown as { __calls: string[] };
  (w.__calls ??= []).push(`${init?.method ?? "GET"} ${url}`);
  if (url.endsWith("/api/sim-datasets/catalog")) return json(catalog);
  if (url.endsWith("/api/sim-datasets/preview")) {
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (body.extractors?.some((e: { name: string }) => e.name === "sigma")) {
      return json({ detail: { errors: [{ campo: "extractors", regla: "nombre_reservado", mensaje: "'sigma' es una columna del flywheel o del dataset" }] } }, 422);
    }
    return json(preview);
  }
  if (url.endsWith("/regenerate")) return json({ ...dataset, version: 3, versions: [1, 2, 3], stale: false, stale_reasons: [], changed: false }, 201);
  if (url.endsWith("/api/sim-datasets") && init?.method === "POST") return json({ ...dataset, dataset_id: "sd-00000000000f", version: 1, stale: false }, 201);
  if (url.endsWith("/api/sim-datasets") || url.endsWith("/api/data/sim-datasets")) return json([dataset]);
  if (url.includes("/api/sim-batches?")) return json([batch]);
  return json({ detail: "no simulado" }, 404);
};

createRoot(document.getElementById("root")!).render(
  <LocaleProvider defaultLocale="es">
    <main style={{ padding: 16, color: "var(--ink-primary)", maxWidth: 1200, margin: "auto" }}>
      <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Datasets desde corridas (fase 29)</h1>
      <p style={{ color: "var(--ink-dim)", fontSize: 12, margin: "0 0 16px" }}>Fixture visual · datos sintéticos · componentes reales de la aplicación</p>
      <section><h2>CFD · pantalla 16</h2><SimDatasetPanel engine="cfd-native" /></section>
      <section><h2>Datos</h2><SimDatasetsSection onLoaded={() => undefined} /></section>
    </main>
  </LocaleProvider>,
);
