// Visual fixture with production components. All values are manufactured, never validation data.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { CfdRotationPanel } from "@/components/cad/cfd/CfdRotationPanel";
import { CfdZoneTable } from "@/components/cad/cfd/CfdPhysicsInspector";
import { CfdRotorMonitor, CfdRotorResults } from "@/components/cad/cfd/CfdRotorResults";
import { form as initial, zones, cellZones, history, report } from "./fixtures/cfd19";

function Fixture() {
  const [form, setForm] = useState(initial);
  const [selected, onSelect] = useState<string | null>(null);
  return <main style={{ padding: 16, color: "var(--ink-primary)", maxWidth: 1600, margin: "auto" }}>
    <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>CFD · Rotor (MRF)</h1>
    <p style={{ color: "var(--ink-dim)", fontSize: 12, margin: "0 0 16px" }}>Fixture visual · datos sintéticos · configuración y componentes reales de la aplicación</p>
    <div className="fixture-grid">
      <section><h2>Contornos y física</h2><CfdRotationPanel form={form} setForm={setForm} zones={zones} cellZones={cellZones} bodyLength={.2} /></section>
      <section><h2>Ejecutar</h2><CfdRotorMonitor history={history} /><h2>Zonas</h2><CfdZoneTable form={form} zones={zones} engine="quasar" selected={selected} onSelect={onSelect} /></section>
      <section><h2>Resultados · Análisis</h2><CfdRotorResults report={report} /></section>
    </div>
  </main>;
}
createRoot(document.getElementById("root")!).render(<LocaleProvider defaultLocale="es"><Fixture /></LocaleProvider>);
