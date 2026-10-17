"use client";
import { useState } from "react";
import type { useFemPostprocess } from "./useFemPostprocess";
import { mm, mpa } from "@/lib/fem";
import { Notice, monoStyle } from "@/components/phy/ui";
import { Section, smallInput } from "./MeshSetupForm";
import { useT } from "@/lib/i18n";

export function FemInspectionPanel({ inspection, onResults }: { inspection: ReturnType<typeof useFemPostprocess>; onResults: () => void }) {
  const t = useT();
  const [point, setPoint] = useState("");
  const [invalid, setInvalid] = useState(false);
  const action = { ...smallInput, cursor: "pointer" };
  const probe = () => {
    const values = point.trim().split(/[,;\s]+/).map(Number);
    const bad = values.length !== 3 || values.some((n) => !Number.isFinite(n));
    setInvalid(bad);
    if (!bad) void inspection.inspect(values.map((n) => n / 1000));
  };
  return <Section title={t("cad.solve.inspection")}>
    <div className="flex flex-col gap-2" style={{ ...monoStyle, fontSize: 11 }}>
      <select aria-label={t("cad.solve.averaging")} style={smallInput} value={inspection.averaging}
        onChange={(e) => { inspection.setAveraging(e.target.value as "region" | "element"); onResults(); }}>
        <option value="region">{t("cad.solve.averagedRegion")}</option>
        <option value="element">{t("cad.solve.unaveraged")}</option>
      </select>
      <select aria-label={t("cad.solve.resultSection")} style={smallInput} value={inspection.axis}
        onChange={(e) => { inspection.setAxis(e.target.value as "none" | "x" | "y" | "z"); onResults(); }}>
        <option value="none">{t("cad.solve.surface")}</option>{["x", "y", "z"].map((axis) => <option key={axis} value={axis}>{axis.toUpperCase()}</option>)}
      </select>
      {inspection.axis !== "none" ? <>
        <label>{t("cad.solve.cutPosition")}<input type="number" style={smallInput} value={inspection.value * 1000}
          onChange={(e) => inspection.setValue(Number(e.target.value) / 1000)} /></label>
        <span>{t("cad.solve.cutApproximation")}</span>
      </> : null}
      <span>{t("cad.solve.surfaceScope")}</span>
      <input style={smallInput} aria-label={t("cad.solve.pointProbe")} placeholder="X Y Z (mm)" value={point} onChange={(e) => setPoint(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" style={action} onClick={probe}>{t("cad.solve.inspectPoint")}</button>
        <button type="button" style={action} aria-pressed={inspection.picking} onClick={() => { inspection.setPicking(!inspection.picking); onResults(); }}>{t("cad.solve.pickProbe")}</button>
      </div>
      {inspection.loading ? <span>{t("cad.solve.loadingFields")}</span> : null}
      {inspection.error ? <Notice tone="err">{t(inspection.error)}</Notice> : null}
      {inspection.probeError ? <Notice tone="err">{inspection.probeError}</Notice> : null}
      {invalid ? <Notice tone="warn">{t("cad.solve.invalidProbe")}</Notice> : null}
      {inspection.probe ? <>
        <span>{inspection.probe.point_m.map((n) => mm(n)).join(" · ")}</span>
        {inspection.probe.outside ? <Notice tone="warn">{t("cad.solve.outsideProbe")}</Notice> : null}
        {inspection.probe.hits.map((h) => <div key={`${h.body}:${h.element}`}>
          <strong>{h.body} · {h.element}</strong><br />
          {mpa(h.von_mises_Pa)} · {mm(Math.hypot(...h.displacement_m))} · SF {h.safety_factor?.toPrecision(4) ?? t("cad.solve.notEvaluable")}
        </div>)}
      </> : null}
    </div>
  </Section>;
}
