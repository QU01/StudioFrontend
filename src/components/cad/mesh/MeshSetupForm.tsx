"use client";

// MeshSetupForm — formulario CONTROLADO de una petición `cfd-mesh/1.1`.
//
// Mismo vocabulario que un mallador CFD de propósito general: dominio (interno / externo con
// recinto), selecciones con nombre por ubicación, dimensionado global y en paredes, capas de
// inflación (primera altura explícita o derivada de un y+ objetivo, con la estimación en vivo
// de `POST /meshing/yplus`) y formatos de salida. Los números vacíos viajan como `null` (el
// backend aplica sus defaults medidos sobre la geometría). Copy por `t` bajo `cad.mesh.*`.
// Las piezas pequeñas (Section, Field, NumberInput, Toggle, SelectionRow) las reutiliza
// `FemSetupForm`. En el caso CFD el dominio lo edita `CfdDomainInspector` (paso «Dominio»): quien
// lo monta pasa `domainSlot` y aquí sólo quedan las unidades del STL.

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  MESH_OUTPUTS,
  PATCH_TYPES,
  PLANES,
  estimateYPlus,
  defaultTwoD,
  setPerSolid,
  type Axis3,
  type TwoDSpec,
  type CfdMeshRequest,
  type FlowDirection,
  type CfdOutput,
  type MeshSelector,
  type PatchType,
  type PlaneSelector,
  type YPlusEstimate,
} from "@/lib/meshing";
import { Badge, inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { defaultCaseForm } from "@/lib/cfdNative";
import { CfdPeriodicPanel } from "@/components/cad/cfd/CfdPeriodicPanel";

export interface MeshSetupFormProps {
  value: CfdMeshRequest;
  onChange: (next: CfdMeshRequest) => void;
  disabled?: boolean;
  /** Longitud característica conocida (m) para el y+ si el usuario no da una. */
  bodyLength?: number | null;
  /** Sustituye la sección «Dominio» (`null` la oculta); sin él se muestra la de siempre. */
  domainSlot?: ReactNode | null;
}

const FLOW_DIRS: FlowDirection[] = ["+x", "-x", "+y", "-y", "+z", "-z"];

const sectionStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 10,
  padding: "12px 14px",
  borderRadius: 10,
  background: "var(--surface-1)",
  border: "1px solid rgba(255,255,255,0.06)",
};

export const smallInput: CSSProperties = { ...inputStyle, padding: "6px 8px", fontSize: "12px" };

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section style={sectionStyle}>
      <div className="flex items-center gap-2">
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{title}</span>
        <span className="flex-1" />
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1" title={hint}>
      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{label}</span>
      {children}
    </label>
  );
}

/** Entrada numérica que admite vacío (⇒ null) sin pelearse con el cursor mientras se escribe. */
export function NumberInput({
  value,
  onChange,
  disabled,
  placeholder,
  step,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  disabled?: boolean;
  placeholder?: string;
  step?: number;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value === null ? "" : String(value));
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      step={step}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const trimmed = raw.trim().replace(",", ".");
        if (trimmed === "") {
          setLast(null);
          onChange(null);
          return;
        }
        const n = Number(trimmed);
        if (Number.isFinite(n)) {
          setLast(n);
          onChange(n);
        }
      }}
      style={smallInput}
    />
  );
}

export function Toggle({ on, onClick, children, disabled }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-50"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: on ? "var(--ink-primary)" : "var(--ink-muted)",
        background: on ? "rgba(58,160,255,0.10)" : "var(--surface-2)",
        border: `1px solid ${on ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      {children}
    </button>
  );
}

export function fmtLen(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return "—";
  if (m < 1e-3) return `${(m * 1e6).toPrecision(3)} µm`;
  if (m < 1) return `${(m * 1e3).toPrecision(3)} mm`;
  return `${m.toPrecision(3)} m`;
}

interface SelectionLike {
  name: string;
  type: string;
  selector: MeshSelector;
}

function selectorKind(ns: SelectionLike): "plane" | "bbox" | "faces" {
  if (ns.selector.faces) return "faces";
  if (ns.selector.bbox) return "bbox";
  return "plane";
}

/** Fila de una selección por ubicación; `types` y `typeLabel` dan el vocabulario (patches CFD o grupos FEM). */
export function SelectionRow<S extends SelectionLike>({
  ns,
  onChange,
  onRemove,
  disabled,
  t,
  types,
  typeLabel,
}: {
  ns: S;
  onChange: (n: S) => void;
  onRemove: () => void;
  disabled?: boolean;
  t: Translate;
  types: readonly S["type"][];
  typeLabel: (type: S["type"]) => string;
}) {
  const kind = selectorKind(ns);
  const [listText, setListText] = useState(
    kind === "faces" ? (ns.selector.faces ?? []).join(", ") : kind === "bbox" ? (ns.selector.bbox ?? []).join(", ") : "",
  );
  const parseList = (raw: string) =>
    raw
      .split(/[\s,;]+/)
      .map((x) => Number(x.replace(",", ".")))
      .filter((x) => Number.isFinite(x));
  return (
    <div className="flex flex-col gap-2 rounded-lg p-2" style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
      <div className="grid gap-2" style={{ gridTemplateColumns: "1fr 1fr auto" }}>
        <input
          aria-label={t("cad.mesh.setup.selName")}
          value={ns.name}
          disabled={disabled}
          onChange={(e) => onChange({ ...ns, name: e.target.value.replace(/[^A-Za-z0-9_]/g, "_") })}
          style={smallInput}
        />
        <select
          aria-label={t("cad.mesh.setup.selType")}
          value={ns.type}
          disabled={disabled}
          onChange={(e) => onChange({ ...ns, type: e.target.value as S["type"] })}
          style={smallInput}
        >
          {types.map((p) => (
            <option key={p} value={p}>
              {typeLabel(p)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          aria-label={t("cad.mesh.setup.selRemove")}
          title={t("cad.mesh.setup.selRemove")}
          className="flex h-8 w-8 items-center justify-center rounded-md"
          style={{ background: "transparent", border: "1px solid var(--surface-3)", color: "var(--ink-dim)" }}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: "auto 1fr" }}>
        <select
          aria-label={t("cad.mesh.setup.selBy")}
          value={kind}
          disabled={disabled}
          onChange={(e) => {
            const k = e.target.value;
            setListText("");
            onChange({
              ...ns,
              selector: k === "plane" ? { plane: "xmin" } : k === "bbox" ? { bbox: [0, 0, 0, 0, 0, 0] } : { faces: [] },
            });
          }}
          style={smallInput}
        >
          <option value="plane">{t("cad.mesh.setup.byPlane")}</option>
          <option value="bbox">{t("cad.mesh.setup.byBbox")}</option>
          <option value="faces">{t("cad.mesh.setup.byFaces")}</option>
        </select>
        {kind === "plane" ? (
          <select
            aria-label={t("cad.mesh.setup.byPlane")}
            value={ns.selector.plane ?? "xmin"}
            disabled={disabled}
            onChange={(e) => onChange({ ...ns, selector: { plane: e.target.value as PlaneSelector } })}
            style={smallInput}
          >
            {PLANES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        ) : (
          <input
            value={listText}
            disabled={disabled}
            placeholder={kind === "bbox" ? "xmin, ymin, zmin, xmax, ymax, zmax (m)" : "1, 4, 7"}
            onChange={(e) => {
              setListText(e.target.value);
              const nums = parseList(e.target.value);
              onChange({
                ...ns,
                selector: kind === "bbox" ? { bbox: nums.slice(0, 6) } : { faces: nums.map((n) => Math.round(n)) },
              });
            }}
            style={smallInput}
          />
        )}
      </div>
    </div>
  );
}

export function MeshSetupForm({ value, onChange, disabled, bodyLength, domainSlot }: MeshSetupFormProps) {
  const t = useT();
  const req = value;
  const set = (patch: Partial<CfdMeshRequest>) => onChange({ ...req, ...patch });
  const setDomain = (patch: Partial<CfdMeshRequest["domain"]>) => set({ domain: { ...req.domain, ...patch },
    ...(patch.mode === "external" ? { periodic: [], volume_regions: "merge" } : {}) });
  const setSizing = (patch: Partial<CfdMeshRequest["sizing"]>) => set({ sizing: { ...req.sizing, ...patch } });
  const setInfl = (patch: Partial<CfdMeshRequest["inflation"]>) => set({ inflation: { ...req.inflation, ...patch } });
  const infl = req.inflation;
  const byYPlus = infl.yplus !== null;

  // Estimación de y+ en vivo (debounced). El estado sólo se escribe tras el await.
  const [estimate, setEstimate] = useState<YPlusEstimate | { error: string } | null>(null);
  const yp = infl.yplus;
  const refLen = yp?.reference_length ?? bodyLength ?? null;
  useEffect(() => {
    if (!infl.enabled || !yp || !refLen) return;
    let cancelled = false;
    const id = setTimeout(async () => {
      const out = await estimateYPlus({
        target: yp.target,
        velocity: yp.velocity,
        reference_length: refLen,
        density: yp.density,
        viscosity: yp.viscosity,
        layers: infl.layers,
        growth_rate: infl.growth_rate,
      });
      if (!cancelled) setEstimate(out);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [infl.enabled, yp, refLen, infl.layers, infl.growth_rate]);

  const reserved = req.domain.mode === "external" ? ["wall", "inlet", "outlet", "farfield"] : ["wall"];
  const selectionNames = Array.from(new Set([...reserved, ...req.named_selections.map((n) => n.name)]));

  const toggleOutput = (o: CfdOutput) => {
    const has = req.outputs.includes(o);
    const next = has ? req.outputs.filter((x) => x !== o) : [...req.outputs, o];
    if (next.length) set({ outputs: next });
  };

  return (
    <div className="flex flex-col gap-3">
      {domainSlot === undefined ? (
        <Section title={t("cad.mesh.setup.domain")}>
          <div className="flex flex-wrap gap-2">
            <Toggle on={req.domain.mode === "external"} disabled={disabled} onClick={() => setDomain({ mode: "external" })}>
              {t("cad.mesh.setup.external")}
            </Toggle>
            <Toggle on={req.domain.mode === "internal"} disabled={disabled} onClick={() => setDomain({ mode: "internal" })}>
              {t("cad.mesh.setup.internal")}
            </Toggle>
          </div>
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
            {req.domain.mode === "external" ? t("cad.mesh.setup.externalHint") : t("cad.mesh.setup.internalHint")}
          </span>
          {req.domain.mode === "internal" ? (
            <>
              <Toggle on={req.volume_regions === "per_solid"} disabled={disabled} onClick={() => onChange(setPerSolid(req, req.volume_regions !== "per_solid"))}>
                {t("cad.mesh.setup.perSolid")}
              </Toggle>
              {req.volume_regions === "per_solid" ? (
                <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{t("cad.mesh.setup.perSolidHint")}</span>
              ) : null}
            </>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("cad.mesh.setup.flowDir")}>
              <select
                value={typeof req.domain.flow_direction === "string" ? req.domain.flow_direction : ""}
                disabled={disabled}
                onChange={(e) => setDomain({ flow_direction: e.target.value as FlowDirection })}
                style={smallInput}
              >
                {FLOW_DIRS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>
            {req.geometry.path.toLowerCase().endsWith(".stl") ? (
              <Field label={t("cad.mesh.setup.stlUnits")}>
                <select
                  value={req.geometry.stl_units}
                  disabled={disabled}
                  onChange={(e) => set({ geometry: { ...req.geometry, stl_units: e.target.value as "mm" | "m" | "in" } })}
                  style={smallInput}
                >
                  <option value="mm">mm</option>
                  <option value="m">m</option>
                  <option value="in">in</option>
                </select>
              </Field>
            ) : null}
          </div>
          {req.domain.mode === "external" ? (
            <div className="grid grid-cols-3 gap-2">
              {(["upstream", "downstream", "lateral"] as const).map((k) => (
                <Field key={k} label={t(`cad.mesh.setup.${k}`)} hint={t("cad.mesh.setup.enclosureHint")}>
                  <NumberInput
                    value={req.domain.enclosure[k]}
                    disabled={disabled}
                    onChange={(v) => v !== null && v > 0 && setDomain({ enclosure: { ...req.domain.enclosure, [k]: v } })}
                  />
                </Field>
              ))}
            </div>
          ) : null}
        </Section>
      ) : (
        <>
          {domainSlot}
          {req.geometry.path.toLowerCase().endsWith(".stl") ? (
            <Section title={t("cad.mesh.setup.stlUnits")}>
              <Field label={t("cad.mesh.setup.stlUnits")}>
                <select
                  value={req.geometry.stl_units}
                  disabled={disabled}
                  onChange={(e) => set({ geometry: { ...req.geometry, stl_units: e.target.value as "mm" | "m" | "in" } })}
                  style={smallInput}
                >
                  <option value="mm">mm</option>
                  <option value="m">m</option>
                  <option value="in">in</option>
                </select>
              </Field>
            </Section>
          ) : null}
        </>
      )}

      <Section
        title={t("cad.mesh.setup.selections")}
        aside={
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              set({
                named_selections: [
                  ...req.named_selections,
                  { name: `zona${req.named_selections.length + 1}`, type: "patch", selector: { plane: "xmin" } },
                ],
              })
            }
            className="inline-flex h-7 items-center gap-1 rounded-md px-2"
            style={{ ...monoStyle, fontSize: "11px", background: "transparent", border: "1px solid var(--surface-3)" }}
          >
            <Plus size={12} aria-hidden="true" />
            {t("cad.mesh.setup.selAdd")}
          </button>
        }
      >
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
          {req.domain.mode === "external" ? t("cad.mesh.setup.selAutoExternal") : t("cad.mesh.setup.selAutoInternal")}
        </span>
        {req.named_selections.map((ns, i) => (
          <SelectionRow
            key={i}
            ns={ns}
            t={t}
            types={PATCH_TYPES}
            typeLabel={(p: PatchType) => t(`cad.mesh.patch.${p}`)}
            disabled={disabled}
            onChange={(n) => set({ named_selections: req.named_selections.map((x, j) => (j === i ? n : x)) })}
            onRemove={() => set({ named_selections: req.named_selections.filter((_, j) => j !== i) })}
          />
        ))}
      </Section>

      {req.domain.mode === "internal" && !req.geometry.path.toLowerCase().endsWith(".stl") ? <fieldset disabled={disabled} className="min-w-0">
        <CfdPeriodicPanel form={{ ...defaultCaseForm(), periodic: req.periodic ?? [] }} zones={req.named_selections.map(s => ({ name: s.name, kind: s.type }))}
          setForm={update => {
            const base = { ...defaultCaseForm(), periodic: req.periodic ?? [] };
            const next = typeof update === "function" ? update(base) : update;
            set({ periodic: next.periodic, inflation: { ...infl, enabled: next.periodic?.length ? false : infl.enabled } });
          }} />
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.cfd.periodic.meshing")}</span>
      </fieldset> : null}

      <TwoDSection req={req} disabled={disabled} onChange={(two_d) => set({ two_d })} />

      <Section title={t("cad.mesh.setup.sizing")}>
        <div className="grid grid-cols-3 gap-2">
          <Field label={t("cad.mesh.setup.bodySize")} hint={t("cad.mesh.setup.autoHint")}>
            <NumberInput value={req.sizing.body_size} disabled={disabled} placeholder="auto" onChange={(v) => setSizing({ body_size: v })} />
          </Field>
          <Field label={t("cad.mesh.setup.maxSize")} hint={t("cad.mesh.setup.autoHint")}>
            <NumberInput value={req.sizing.max_size} disabled={disabled} placeholder="auto" onChange={(v) => setSizing({ max_size: v })} />
          </Field>
          <Field label={t("cad.mesh.setup.minSize")} hint={t("cad.mesh.setup.autoHint")}>
            <NumberInput value={req.sizing.min_size} disabled={disabled} placeholder="auto" onChange={(v) => setSizing({ min_size: v })} />
          </Field>
          <Field label={t("cad.mesh.setup.curvature")}>
            <NumberInput
              value={req.sizing.curvature_normal_angle_deg}
              disabled={disabled}
              onChange={(v) => v !== null && v > 1 && v <= 90 && setSizing({ curvature_normal_angle_deg: v })}
            />
          </Field>
          <Field label={t("cad.mesh.setup.growth")}>
            <NumberInput
              value={req.sizing.growth_rate}
              disabled={disabled}
              onChange={(v) => v !== null && v >= 1 && v <= 3 && setSizing({ growth_rate: v })}
            />
          </Field>
          <Field label={t("cad.mesh.setup.algorithm")}>
            <select
              value={req.algorithm_3d}
              disabled={disabled}
              onChange={(e) => set({ algorithm_3d: e.target.value as CfdMeshRequest["algorithm_3d"] })}
              style={smallInput}
            >
              <option value="delaunay">Delaunay</option>
              <option value="hxt">HXT</option>
              <option value="frontal">Frontal</option>
            </select>
          </Field>
        </div>
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.mesh.setup.unitsNote")}</span>
      </Section>

      <Section
        title={t("cad.mesh.setup.inflation")}
        aside={
          <Toggle on={infl.enabled} disabled={disabled || req.volume_regions === "per_solid" || Boolean(req.periodic?.length)} onClick={() => setInfl({ enabled: !infl.enabled })}>
            {infl.enabled ? t("cad.mesh.setup.on") : t("cad.mesh.setup.off")}
          </Toggle>
        }
      >
        {req.periodic?.length ? <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.cfd.periodic.noInflation")}</span> : null}
        {req.volume_regions === "per_solid" ? (
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{t("cad.mesh.setup.perSolidNoInflation")}</span>
        ) : null}
        {infl.enabled ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Toggle
                on={byYPlus}
                disabled={disabled}
                onClick={() =>
                  setInfl({
                    yplus: infl.yplus ?? { target: 1, velocity: 10, density: 1.225, viscosity: 1.789e-5, reference_length: null, reference: "cell_centroid" },
                    first_layer_height: null,
                  })
                }
              >
                {t("cad.mesh.setup.byYPlus")}
              </Toggle>
              <Toggle
                on={!byYPlus}
                disabled={disabled}
                onClick={() => setInfl({ yplus: null, first_layer_height: infl.first_layer_height ?? 1e-4 })}
              >
                {t("cad.mesh.setup.byHeight")}
              </Toggle>
            </div>
            {byYPlus && yp ? (
              <div className="grid grid-cols-3 gap-2">
                <Field label="y+">
                  <NumberInput value={yp.target} disabled={disabled} onChange={(v) => v !== null && v > 0 && setInfl({ yplus: { ...yp, target: v } })} />
                </Field>
                <Field label={t("cad.mesh.setup.velocity")}>
                  <NumberInput value={yp.velocity} disabled={disabled} onChange={(v) => v !== null && v > 0 && setInfl({ yplus: { ...yp, velocity: v } })} />
                </Field>
                <Field label={t("cad.mesh.setup.refLength")} hint={t("cad.mesh.setup.refLengthHint")}>
                  <NumberInput
                    value={yp.reference_length}
                    placeholder={bodyLength ? fmtLen(bodyLength) : "auto"}
                    disabled={disabled}
                    onChange={(v) => setInfl({ yplus: { ...yp, reference_length: v !== null && v > 0 ? v : null } })}
                  />
                </Field>
                <Field label={t("cad.mesh.setup.density")}>
                  <NumberInput value={yp.density} disabled={disabled} onChange={(v) => v !== null && v > 0 && setInfl({ yplus: { ...yp, density: v } })} />
                </Field>
                <Field label={t("cad.mesh.setup.viscosity")}>
                  <NumberInput value={yp.viscosity} disabled={disabled} onChange={(v) => v !== null && v > 0 && setInfl({ yplus: { ...yp, viscosity: v } })} />
                </Field>
              </div>
            ) : (
              <Field label={t("cad.mesh.setup.firstHeight")}>
                <NumberInput
                  value={infl.first_layer_height}
                  disabled={disabled}
                  onChange={(v) => v !== null && v > 0 && setInfl({ first_layer_height: v })}
                />
              </Field>
            )}
            <div className="grid grid-cols-3 gap-2">
              <Field label={t("cad.mesh.setup.layers")}>
                <NumberInput
                  value={infl.layers}
                  disabled={disabled}
                  onChange={(v) => v !== null && v >= 1 && v <= 60 && setInfl({ layers: Math.round(v) })}
                />
              </Field>
              <Field label={t("cad.mesh.setup.growth")}>
                <NumberInput
                  value={infl.growth_rate}
                  disabled={disabled}
                  onChange={(v) => v !== null && v >= 1 && v <= 2.5 && setInfl({ growth_rate: v })}
                />
              </Field>
              <Field label={t("cad.mesh.setup.inflateOn")}>
                <select
                  value={infl.selections[0] ?? "wall"}
                  disabled={disabled}
                  onChange={(e) => setInfl({ selections: [e.target.value] })}
                  style={smallInput}
                >
                  {selectionNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {byYPlus ? (
              <div className="flex flex-col gap-1 rounded-md px-3 py-2" style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
                {!refLen ? (
                  <span style={{ ...monoStyle, fontSize: "11.5px" }}>{t("cad.mesh.setup.yplusNeedsLength")}</span>
                ) : estimate === null ? (
                  <span style={{ ...monoStyle, fontSize: "11.5px" }}>{t("cad.mesh.setup.yplusComputing")}</span>
                ) : "error" in estimate ? (
                  <span style={{ ...monoStyle, fontSize: "11.5px", color: "var(--error)" }}>{estimate.error}</span>
                ) : (
                  <>
                    <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>
                      {t("cad.mesh.setup.yplusResult", {
                        h: fmtLen(estimate.first_layer_height),
                        total: fmtLen(estimate.total_thickness),
                        re: estimate.reynolds.toExponential(2),
                      })}
                    </span>
                    <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
                      {t("cad.mesh.setup.yplusBl", {
                        delta: fmtLen(estimate.boundary_layer_thickness),
                        n: estimate.layers_to_cover_boundary_layer ?? "—",
                      })}
                    </span>
                    {estimate.warnings.map((w) => (
                      <span key={w} style={{ ...monoStyle, fontSize: "11px", color: "var(--warning)" }}>
                        {w}
                      </span>
                    ))}
                  </>
                )}
              </div>
            ) : null}
          </>
        ) : (
          <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.mesh.setup.inflationOffHint")}</span>
        )}
      </Section>

      <Section title={t("cad.mesh.setup.outputs")}>
        <div className="flex flex-wrap gap-2">
          {MESH_OUTPUTS.map((o) => (
            <Toggle key={o} on={req.outputs.includes(o)} disabled={disabled} onClick={() => toggleOutput(o)}>
              {t(`cad.mesh.format.${o}`)}
            </Toggle>
          ))}
        </div>
        {req.outputs.includes("fluent") ? <Badge tone="dim">{t("cad.mesh.setup.fluentNote")}</Badge> : null}
      </Section>
    </div>
  );
}

export default MeshSetupForm;

/** Caso 2D o axisimétrico: una sección del dominio con una sola celda de espesor (`two_d`). */
function TwoDSection({ req, disabled, onChange }: { req: CfdMeshRequest; disabled?: boolean; onChange: (v: TwoDSpec | null) => void }) {
  const t = useT();
  const td = req.two_d ?? null;
  const stl = (req.geometry.path ?? "").toLowerCase().endsWith(".stl");
  const blocked = req.volume_regions === "per_solid" || Boolean(req.periodic?.length);
  const off = disabled || stl || blocked;
  const axes: Axis3[] = ["x", "y", "z"];
  const hint: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
  return (
    <Section title={t("cad.sketch.mesh2d.title")}>
      <div className="flex flex-wrap gap-2">
        <Toggle on={!td} disabled={disabled} onClick={() => onChange(null)}>{t("cad.sketch.mesh2d.full")}</Toggle>
        <Toggle on={td?.kind === "planar"} disabled={off} onClick={() => onChange(defaultTwoD("planar"))}>{t("cad.sketch.mesh2d.planar")}</Toggle>
        <Toggle on={td?.kind === "axisymmetric"} disabled={off} onClick={() => onChange(defaultTwoD("axisymmetric"))}>{t("cad.sketch.mesh2d.axisymmetric")}</Toggle>
      </div>
      {stl ? <span style={hint}>{t("cad.sketch.mesh2d.stlBlocked")}</span> : blocked ? <span style={hint}>{t("cad.sketch.mesh2d.blocked")}</span> : null}
      {td ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Field label={t("cad.sketch.mesh2d.normal")}>
              <select value={td.normal} disabled={disabled} style={smallInput}
                onChange={(e) => {
                  const normal = e.target.value as Axis3;
                  // El eje de revolución tiene que quedar en el plano de la sección.
                  const axis = td.kind === "axisymmetric" && td.axis === normal ? axes.find((a) => a !== normal) : td.axis;
                  onChange({ ...td, normal, ...(td.kind === "axisymmetric" ? { axis } : {}) });
                }}>
                {axes.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </Field>
            {td.kind === "planar" ? (
              <>
                <Field label={t("cad.sketch.mesh2d.position")} hint={t("cad.mesh.setup.autoHint")}>
                  <NumberInput value={td.position ?? null} disabled={disabled} placeholder="auto" onChange={(v) => onChange({ ...td, position: v })} />
                </Field>
                <Field label={t("cad.sketch.mesh2d.thickness")} hint={t("cad.mesh.setup.autoHint")}>
                  <NumberInput value={td.thickness ?? null} disabled={disabled} placeholder="auto"
                    onChange={(v) => onChange({ ...td, thickness: v !== null && v > 0 ? v : null })} />
                </Field>
              </>
            ) : (
              <>
                <Field label={t("cad.sketch.mesh2d.axis")}>
                  <select value={td.axis ?? "x"} disabled={disabled} style={smallInput} onChange={(e) => onChange({ ...td, axis: e.target.value as Axis3 })}>
                    {axes.filter((a) => a !== td.normal).map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </Field>
                <Field label={t("cad.sketch.mesh2d.wedge")}>
                  <NumberInput value={td.wedge_deg ?? 5} disabled={disabled}
                    onChange={(v) => onChange({ ...td, wedge_deg: v !== null && v > 0 && v <= 30 ? v : 5 })} />
                </Field>
              </>
            )}
          </div>
          <span style={hint}>
            {td.kind === "planar"
              ? t("cad.sketch.mesh2d.planarHint", { normal: td.normal })
              : t("cad.sketch.mesh2d.axisymmetricHint", { axis: td.axis ?? "x" })}
          </span>
        </>
      ) : null}
    </Section>
  );
}
