// Serve with the exported real drop artifacts and bundle as bundle.js for visual QA.
import { createRoot } from "react-dom/client";
import { useCfdResultsView } from "../../src/components/cad/cfd/useCfdResultsView";
import { CfdResultsViewer } from "../../src/components/cad/cfd/CfdResultsViewer";
import { CfdVofResults } from "../../src/components/cad/cfd/CfdVofResults";
import { decodeSurface } from "../../src/lib/cfdNative";
import { LocaleProvider } from "../../src/lib/i18n";

const sourceFetch = window.fetch.bind(window);
const [catalog, index, buffer, report, saved, slice] = await Promise.all([
  sourceFetch("catalog.json").then(r => r.json()), sourceFetch("surface.json").then(r => r.json()),
  sourceFetch("surface.bin").then(r => r.arrayBuffer()), sourceFetch("report.json").then(r => r.json()),
  sourceFetch("view.json").then(r => r.json()), sourceFetch("slice.json").then(r => r.json()),
]);
const surface = decodeSurface(index, buffer);
localStorage.setItem("quasar_access_token", "fixture-not-a-real-token");
window.fetch = async (input, init) => {
  if (String(input).includes("/post-jobs") && init?.method === "POST") {
    return new Response(JSON.stringify({ job_id: "j-vof-preview", status: "done", result: slice }));
  }
  return new Response("[]");
};

function Preview() {
  const view = useCfdResultsView(catalog.run_id, surface, catalog);
  const bars = view.bars.map(b => ({ key: b.key, title: "Fracción de agua α", unit: b.unit, resolved: b.resolved }));
  return <main style={{ display: "flex", height: "100vh", background: "#101820", color: "#dee8ef", fontFamily: "system-ui" }}>
    <section style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
      <header style={{ padding: "12px 20px", borderBottom: "1px solid #334155" }}>
        <strong>CFD 24 · Gota estática · agua–aire</strong>
        <p>R = 2 mm · σ = 0,07 N/m · t = 0,002 s · corte central · α = 0 aire / α = 1 agua</p>
        <button onClick={() => view.applyView(saved)}>Reabrir vista guardada</button>
        <output style={{ marginLeft: 20 }}>{view.volumeChoice.id} · {view.sliceLayers.length} corte</output>
      </header>
      <CfdResultsViewer active surface={surface} surfaceValues={view.surfaceValues}
        surfaceScale={view.layerScale.surface?.resolved ?? null} zoneShown={view.zoneShown} selectedZone={null}
        slices={view.sliceLayers} sliceScale={view.layerScale.slice?.resolved ?? null}
        planePreview={view.planePreview} lines={null} lineValues={null} linesScale={null}
        layers={view.layers} legendItems={bars} legend={view.legend}
        readout={{ surface: "p", surfaceUnit: "Pa", volume: "α", volumeUnit: "1" }}
        cameraCommand={view.cameraCommand} onCamera={view.onCamera} />
    </section>
    <aside style={{ width: 340, padding: 20, borderLeft: "1px solid #334155", overflow: "auto" }}>
      <CfdVofResults report={report} />
    </aside>
  </main>;
}
createRoot(document.getElementById("root")!).render(<LocaleProvider defaultLocale="es"><Preview /></LocaleProvider>);
