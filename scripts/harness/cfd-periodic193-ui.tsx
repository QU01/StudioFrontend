// Production periodicity controls. Manufactured data, no physical validation claim.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { CfdPeriodicPanel, CfdPeriodicResults } from "@/components/cad/cfd/CfdPeriodicPanel";
import { CfdZoneTable } from "@/components/cad/cfd/CfdPhysicsInspector";
import { form as initial, zones as rotorZones, report } from "./fixtures/cfd19";
import type { CfdCaseForm, MeshZone, NativeReport } from "@/lib/cfdNative";
import type { RotationalPeriodicSpec } from "@/lib/cfdPeriodic";

const zones: MeshZone[] = [...rotorZones, { name: "pitch_a", kind: "patch" }, { name: "pitch_b", kind: "patch" }];
const pair: RotationalPeriodicSpec = { id: "pitch", zones: ["pitch_a", "pitch_b"], axis: [1, 0, 0], origin: [0, 0, 0], angle_deg: 90 };
const results: NativeReport = { ...report, system: { ...report.system!, periodic: [{ ...pair, pairs: 24, sectors: 4, complete: true, loads_scope: "modelled passage", max_node_gap_rel: 1e-14, max_centroid_gap_rel: 1e-15 }],
  periodic_balances: [{ id: "pitch", mass_flow: [1, -1], energy_flow: [100, -100], max_rotated_flux_defect_rel: 1e-16 }] } };
function Fixture() {
  const [form, setForm] = useState<CfdCaseForm>({ ...initial, periodic: [pair] });
  const [selected, onSelect] = useState<string | null>("pitch_a");
  return <main style={{ color: "var(--ink-primary)", padding: 16, maxWidth: 1300, margin: "auto" }}>
    <h1 style={{ margin: "0 0 8px", fontSize: 20 }}>CFD · Periodicidad rotacional 19.3</h1>
    <p style={{ color: "var(--ink-dim)", fontSize: 12, marginBottom: 16 }}>Fixture visual · datos sintéticos · componentes reales de configuración y resultados</p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 16, alignItems: "start" }}>
      <CfdPeriodicPanel form={form} setForm={setForm} zones={zones} />
      <section className="flex flex-col gap-4"><CfdPeriodicResults report={results} /><CfdZoneTable form={form} zones={zones} engine="quasar" selected={selected} onSelect={onSelect} /></section>
    </div>
  </main>;
}
createRoot(document.getElementById("root")!).render(<LocaleProvider defaultLocale="es"><Fixture /></LocaleProvider>);
