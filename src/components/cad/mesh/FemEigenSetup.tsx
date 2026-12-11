"use client";

// FemEigenSetup — ajustes propios de los análisis de autovalores de `fem-solve/1.1`:
//   · Modal: «Pretensión» (ninguna / de un estático terminado de la MISMA malla / cargas propias que se
//     resuelven antes, con giro) y el ablandamiento por giro.
//   · Pandeo: «Carga de referencia» (estático terminado o cargas propias) y nº de factores de carga.
//   · Campbell: lista de rpm (escrita o generada desde–hasta–pasos), órdenes de excitación, nº de álabes,
//     rpm de operación, margen, ablandamiento por giro, refinado de cruces y eje de giro.
// Las cargas propias se editan en «Apoyos y cargas» y «Cargas de volumen» de `FemSolvePanel`; aquí sólo
// se elige de dónde sale el estado de carga. Sin efecto de Coriolis: se avisa en una ayuda.

import { useState, type CSSProperties } from "react";
import { DEFAULT_EIGEN_TOLERANCE, defaultCampbell, loadSourceOf, rpmRange, tempC, type FemCampbellSpec, type FemLoadSource, type FemLoadState,
  type FemRunStatus, type FemSolveRequest, type Vec3 } from "@/lib/fem";
import { monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { Field, NumberInput, Section, smallInput } from "./MeshSetupForm";

const hintStyle: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };

export interface FemEigenSetupProps {
  value: FemSolveRequest;
  onChange: (next: FemSolveRequest) => void;
  disabled?: boolean;
  /** Estáticos terminados SOBRE ESTA MALLA: la pretensión / carga de referencia puede tomar su estado. */
  staticRuns?: FemRunStatus[];
  onPickOrigin?: () => void;
}

/** Lista de números escrita a mano («0, 1000 2000»): se confirma en cada pulsación mientras sea válida. */
function NumberListInput({ value, onChange, integer, disabled, label, invalid }: {
  value: number[]; onChange: (next: number[]) => void; integer?: boolean; disabled?: boolean; label: string; invalid?: boolean;
}) {
  const shown = value.join(", ");
  const [text, setText] = useState(shown);
  const [last, setLast] = useState(shown);
  // Un cambio externo (generar rango, cargar un caso) reemplaza el texto; lo escrito aquí no.
  if (shown !== last) {
    setLast(shown);
    setText(shown);
  }
  const parsed = (raw: string) => raw.split(/[\s,;]+/).filter(Boolean).map(Number);
  const bad = invalid || parsed(text).some((n) => !Number.isFinite(n) || (integer && !Number.isInteger(n)));
  return (
    <input type="text" inputMode="decimal" value={text} disabled={disabled} aria-label={label} aria-invalid={bad} spellCheck={false}
      style={{ ...smallInput, ...(bad ? { borderColor: "#EF4444" } : {}) }}
      onChange={(e) => {
        setText(e.target.value);
        const nums = parsed(e.target.value);
        if (nums.every((n) => Number.isFinite(n) && (!integer || Number.isInteger(n)))) {
          const next = nums;
          setLast(next.join(", "));
          onChange(next);
        }
      }} />
  );
}

function Vec3Input({ labels, value, scale = 1, disabled, onChange }: {
  labels: [string, string, string]; value: Vec3; scale?: number; disabled?: boolean; onChange: (next: Vec3) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {[0, 1, 2].map((i) => (
        <Field key={i} label={labels[i]}>
          <NumberInput value={Number((value[i] * scale).toPrecision(12))} disabled={disabled}
            onChange={(v) => {
              const next = [...value] as Vec3;
              next[i] = (v ?? 0) / scale;
              onChange(next);
            }} />
        </Field>
      ))}
    </div>
  );
}

/** Origen del estado de carga (ninguna / estático terminado / cargas propias) y su estático de la misma malla. */
function LoadStateEditor({ value, onChange, disabled, staticRuns = [], kind }: FemEigenSetupProps & { kind: "prestress" | "reference_load" }) {
  const t = useT();
  const ls: FemLoadState | null | undefined = value.analysis[kind];
  const source = loadSourceOf(ls);
  const sources: FemLoadSource[] = kind === "prestress" ? ["none", "run", "inline"] : ["run", "inline"];
  const set = (next: FemLoadState | null) => onChange({ ...value, analysis: { ...value.analysis, [kind]: next } });
  const choose = (s: FemLoadSource) => {
    if (s === "none") set(null);
    else if (s === "run") set({ run_id: staticRuns[0]?.run_id ?? "", spin_softening: ls?.spin_softening ?? true });
    else set({ spin_softening: ls?.spin_softening ?? true });
  };
  const listed = staticRuns.some((r) => r.run_id === ls?.run_id);
  const inlineSpin = source === "inline" && !!value.rotation;
  return (
    <>
      <Field label={t(kind === "prestress" ? "cad.solve.prestressSource" : "cad.solve.referenceSource")}>
        <select aria-label={t(kind === "prestress" ? "cad.solve.prestressSource" : "cad.solve.referenceSource")} value={source} disabled={disabled}
          style={smallInput} onChange={(e) => choose(e.target.value as FemLoadSource)}>
          {sources.map((s) => <option key={s} value={s}>{t(`cad.solve.loadSource_${s}`)}</option>)}
        </select>
      </Field>
      {source === "none" ? <span style={hintStyle}>{t("cad.solve.prestressNoneHint")}</span> : null}
      {source === "run" ? (
        <>
          <Field label={t("cad.solve.staticRun")}>
            <select aria-label={t("cad.solve.staticRun")} value={ls?.run_id ?? ""} disabled={disabled} style={smallInput}
              onChange={(e) => set({ ...ls, run_id: e.target.value })}>
              {!ls?.run_id ? <option value="">{t("cad.solve.staticRunPick")}</option> : null}
              {!listed && ls?.run_id ? <option value={ls.run_id}>{`${ls.run_id} · ${t("cad.solve.staticRunMissing")}`}</option> : null}
              {staticRuns.map((r) => (
                <option key={r.run_id} value={r.run_id}>
                  {`${r.title || r.run_id} · ${r.run_id}${r.summary?.max_von_mises != null ? ` · ${t("cad.solve.vmShort")} ${(r.summary.max_von_mises / 1e6).toPrecision(3)} MPa` : ""}${r.summary?.max_temperature != null ? ` · ${tempC(r.summary.max_temperature)}` : ""}`}
                </option>
              ))}
            </select>
          </Field>
          <span style={hintStyle}>{t(staticRuns.length ? "cad.solve.staticRunHint" : "cad.solve.staticRunNone")}</span>
        </>
      ) : null}
      {source === "inline" ? <span style={hintStyle}>{t(kind === "prestress" ? "cad.solve.prestressInlineHint" : "cad.solve.referenceInlineHint")}</span> : null}
      {source !== "none" ? (
        <>
          <label style={hintStyle} className="flex items-start gap-2">
            <input type="checkbox" data-testid="fem-spin-softening" checked={ls?.spin_softening !== false} disabled={disabled}
              onChange={(e) => set({ ...ls, spin_softening: e.target.checked })} />
            <span>{t("cad.solve.spinSoftening")}</span>
          </label>
          <span style={hintStyle}>{t("cad.solve.spinSofteningHint")}</span>
          {source === "inline" && !inlineSpin ? <span style={hintStyle}>{t("cad.solve.prestressNoRotation")}</span> : null}
        </>
      ) : null}
    </>
  );
}

function CampbellEditor({ value, onChange, disabled, onPickOrigin }: FemEigenSetupProps) {
  const t = useT();
  const c: FemCampbellSpec = value.analysis.campbell ?? defaultCampbell();
  const patch = (p: Partial<FemCampbellSpec>) => onChange({ ...value, analysis: { ...value.analysis, campbell: { ...c, ...p } } });
  const [range, setRange] = useState({ from: c.rpm[0] ?? 0, to: c.rpm[c.rpm.length - 1] ?? 6000, steps: c.rpm.length });
  const maxRpm = c.rpm[c.rpm.length - 1];
  return (
    <>
      <span style={hintStyle}>{t("cad.solve.campbellHelp")}</span>
      <Field label={t("cad.solve.campbellRpm")} hint={t("cad.solve.campbellRpmHint")}>
        <NumberListInput value={c.rpm} disabled={disabled} label={t("cad.solve.campbellRpm")} onChange={(rpm) => patch({ rpm })} />
      </Field>
      <span style={hintStyle}>{t("cad.solve.campbellRpmHint")}</span>
      <div className="grid items-end gap-2" style={{ gridTemplateColumns: "1fr 1fr 1fr auto" }}>
        <Field label={t("cad.solve.rangeFrom")}>
          <NumberInput value={range.from} disabled={disabled} onChange={(v) => setRange((r) => ({ ...r, from: v ?? 0 }))} />
        </Field>
        <Field label={t("cad.solve.rangeTo")}>
          <NumberInput value={range.to} disabled={disabled} onChange={(v) => setRange((r) => ({ ...r, to: v ?? 0 }))} />
        </Field>
        <Field label={t("cad.solve.rangeSteps")}>
          <NumberInput value={range.steps} disabled={disabled} onChange={(v) => setRange((r) => ({ ...r, steps: Math.max(2, Math.min(64, Math.round(v ?? 2))) }))} />
        </Field>
        <button type="button" disabled={disabled || !(range.to > range.from)} data-testid="fem-campbell-range"
          style={{ ...smallInput, width: "auto", background: "transparent", cursor: "pointer" }}
          onClick={() => patch({ rpm: rpmRange(range.from, range.to, range.steps) })}>
          {t("cad.solve.rangeGenerate")}
        </button>
      </div>
      <Field label={t("cad.solve.campbellOrders")} hint={t("cad.solve.campbellOrdersHint")}>
        <NumberListInput value={c.orders} integer disabled={disabled} label={t("cad.solve.campbellOrders")} onChange={(orders) => patch({ orders })} />
      </Field>
      <span style={hintStyle}>{t("cad.solve.campbellOrdersHint")}</span>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t("cad.solve.bladeCount")} hint={t("cad.solve.bladeCountHint")}>
          <NumberInput value={c.blade_count ?? null} disabled={disabled} placeholder="—"
            onChange={(v) => patch({ blade_count: v === null || v === 0 ? null : Math.round(v) })} />
        </Field>
        <Field label={t("cad.solve.operatingRpm")} hint={t("cad.solve.operatingRpmHint")}>
          <NumberInput value={c.operating_rpm ?? null} disabled={disabled} placeholder={maxRpm ? String(maxRpm) : "—"}
            onChange={(v) => patch({ operating_rpm: v === null ? null : v })} />
        </Field>
        <Field label={t("cad.solve.marginPct")} hint={t("cad.solve.marginPctHint")}>
          <NumberInput value={c.margin_pct} disabled={disabled} onChange={(v) => patch({ margin_pct: v ?? 10 })} />
        </Field>
      </div>
      <span style={hintStyle}>{t("cad.solve.operatingRpmHint")}</span>
      <span style={hintStyle}>{t("cad.solve.marginPctHint")}</span>
      <label style={hintStyle} className="flex items-start gap-2">
        <input type="checkbox" data-testid="fem-campbell-spin" checked={c.spin_softening} disabled={disabled}
          onChange={(e) => patch({ spin_softening: e.target.checked })} />
        <span>{t("cad.solve.spinSoftening")}</span>
      </label>
      <label style={hintStyle} className="flex items-start gap-2">
        <input type="checkbox" data-testid="fem-campbell-refine" checked={c.refine_crossings} disabled={disabled}
          onChange={(e) => patch({ refine_crossings: e.target.checked })} />
        <span>{t("cad.solve.refineCrossings")}</span>
      </label>
      <span style={hintStyle}>{t("cad.solve.refineCrossingsHint")}</span>
      <span style={hintStyle}>{t("cad.solve.campbellAxisOrigin")}</span>
      <Vec3Input labels={["X (mm)", "Y (mm)", "Z (mm)"]} scale={1000} disabled={disabled} value={c.axis_origin}
        onChange={(axis_origin) => patch({ axis_origin })} />
      {onPickOrigin ? (
        <button type="button" disabled={disabled} style={{ ...smallInput, width: "auto", alignSelf: "flex-start", background: "transparent", cursor: "pointer" }}
          onClick={onPickOrigin}>{t("cad.solve.pickOrigin")}</button>
      ) : null}
      <span style={hintStyle}>{t("cad.solve.campbellAxisDirection")}</span>
      <Vec3Input labels={["dx", "dy", "dz"]} disabled={disabled} value={c.axis_direction} onChange={(axis_direction) => patch({ axis_direction })} />
      <span style={hintStyle}>{t("cad.solve.noCoriolisNote")}</span>
    </>
  );
}

/** Secciones propias del tipo de análisis (modal pretensado, Campbell, pandeo); nada en estático ni térmico. */
export function FemEigenSetup(props: FemEigenSetupProps) {
  const t = useT();
  const { value, onChange, disabled } = props;
  const type = value.analysis.type;
  if (type !== "modal" && type !== "campbell" && type !== "buckling") return null;
  return (
    <>
      {type === "modal" ? (
        <Section title={t("cad.solve.prestress")}>
          <LoadStateEditor {...props} kind="prestress" />
        </Section>
      ) : null}
      {type === "buckling" ? (
        <Section title={t("cad.solve.referenceLoad")}>
          <LoadStateEditor {...props} kind="reference_load" />
        </Section>
      ) : null}
      {type === "campbell" ? (
        <Section title={t("cad.solve.campbell")}>
          <CampbellEditor {...props} />
        </Section>
      ) : null}
      <Section title={t("cad.solve.eigenSection")}>
        <Field label={t("cad.solve.eigenTolerance")} hint={t("cad.solve.eigenToleranceHint")}>
          <NumberInput value={value.analysis.eigen_tolerance ?? null} disabled={disabled} placeholder={String(DEFAULT_EIGEN_TOLERANCE)}
            onChange={(v) => onChange({ ...value, analysis: { ...value.analysis, eigen_tolerance: v } })} />
        </Field>
        <span style={hintStyle}>{t("cad.solve.eigenToleranceHint")}</span>
        <span style={hintStyle}>{t("cad.solve.eigenSolverHint")}</span>
      </Section>
    </>
  );
}

export default FemEigenSetup;
