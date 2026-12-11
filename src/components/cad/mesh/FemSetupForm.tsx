"use client";

// FemSetupForm — formulario CONTROLADO de una petición `fem-mesh/1.0` (mallado estructural).
//
// Vocabulario de un preprocesador FEM: cuerpos (malla conforme que comparte nodos en las
// interfaces, o por separado para definir contacto), grupos de cuerpos (regiones de material),
// grupos de caras donde irán apoyos y cargas (salen como NSET + superficie de elemento),
// elemento (tetraedro de 10 nodos por defecto), tamaños y formatos. El mallador NO aplica cargas
// ni materiales: sólo nombra dónde van. Reutiliza las piezas de `MeshSetupForm`.

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  FACE_GROUP_TYPES,
  FEM_OUTPUTS,
  type BodyGroup,
  type FaceGroupType,
  type FemMeshRequest,
  type FemOutput,
} from "@/lib/meshing";
import { Badge, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { Field, NumberInput, Section, SelectionRow, Toggle, smallInput } from "./MeshSetupForm";

export interface FemSetupFormProps {
  value: FemMeshRequest;
  onChange: (next: FemMeshRequest) => void;
  disabled?: boolean;
}

const hintStyle = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 } as const;

function AddButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1 rounded-md px-2"
      style={{ ...monoStyle, fontSize: "11px", background: "transparent", border: "1px solid var(--surface-3)" }}
    >
      <Plus size={12} aria-hidden="true" />
      {children}
    </button>
  );
}

function BodyGroupRow({
  group,
  onChange,
  onRemove,
  disabled,
  t,
}: {
  group: BodyGroup;
  onChange: (g: BodyGroup) => void;
  onRemove: () => void;
  disabled?: boolean;
  t: Translate;
}) {
  const kind = group.selector.bbox ? "bbox" : "bodies";
  const [listText, setListText] = useState((group.selector.bbox ?? group.selector.bodies ?? []).join(", "));
  const parse = (raw: string) =>
    raw
      .split(/[\s,;]+/)
      .map((x) => Number(x))
      .filter((x) => Number.isFinite(x));
  return (
    <div className="flex flex-col gap-2 rounded-lg p-2" style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
      <div className="grid gap-2" style={{ gridTemplateColumns: "1fr auto auto" }}>
        <input
          aria-label={t("cad.mesh.fem.bodyName")}
          value={group.name}
          disabled={disabled}
          onChange={(e) => onChange({ ...group, name: e.target.value.replace(/[^A-Za-z0-9_]/g, "_") })}
          style={smallInput}
        />
        <select
          aria-label={t("cad.mesh.setup.selBy")}
          value={kind}
          disabled={disabled}
          onChange={(e) => {
            setListText("");
            onChange({ ...group, selector: e.target.value === "bbox" ? { bbox: [0, 0, 0, 0, 0, 0] } : { bodies: [] } });
          }}
          style={smallInput}
        >
          <option value="bodies">{t("cad.mesh.fem.byBodies")}</option>
          <option value="bbox">{t("cad.mesh.setup.byBbox")}</option>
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
      <input
        value={listText}
        disabled={disabled}
        placeholder={kind === "bbox" ? "xmin, ymin, zmin, xmax, ymax, zmax (m)" : "1, 2"}
        onChange={(e) => {
          setListText(e.target.value);
          const nums = parse(e.target.value);
          onChange({ ...group, selector: kind === "bbox" ? { bbox: nums.slice(0, 6) } : { bodies: nums.map((n) => Math.round(n)) } });
        }}
        style={smallInput}
      />
    </div>
  );
}

export function FemSetupForm({ value, onChange, disabled }: FemSetupFormProps) {
  const t = useT();
  const req = value;
  const set = (patch: Partial<FemMeshRequest>) => onChange({ ...req, ...patch });
  const setSizing = (patch: Partial<FemMeshRequest["sizing"]>) => set({ sizing: { ...req.sizing, ...patch } });
  const setElement = (patch: Partial<FemMeshRequest["element"]>) => set({ element: { ...req.element, ...patch } });

  const toggleOutput = (o: FemOutput) => {
    const has = req.outputs.includes(o);
    const next = has ? req.outputs.filter((x) => x !== o) : [...req.outputs, o];
    if (next.length) set({ outputs: next });
  };

  return (
    <div className="flex flex-col gap-3">
      <Section title={t("cad.mesh.fem.bodies")}>
        <div className="flex flex-wrap gap-2">
          <Toggle on={req.conformal} disabled={disabled} onClick={() => set({ conformal: true })}>
            {t("cad.mesh.fem.conformal")}
          </Toggle>
          <Toggle on={!req.conformal} disabled={disabled} onClick={() => set({ conformal: false })}>
            {t("cad.mesh.fem.separate")}
          </Toggle>
        </div>
        <span style={hintStyle}>{req.conformal ? t("cad.mesh.fem.conformalHint") : t("cad.mesh.fem.separateHint")}</span>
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
        <div className="flex items-center gap-2">
          <span style={hintStyle}>{t("cad.mesh.fem.bodyGroupsHint")}</span>
          <span className="flex-1" />
          <AddButton
            disabled={disabled}
            onClick={() => set({ body_groups: [...req.body_groups, { name: `material${req.body_groups.length + 1}`, selector: { bodies: [] } }] })}
          >
            {t("cad.mesh.setup.selAdd")}
          </AddButton>
        </div>
        {req.body_groups.map((g, i) => (
          <BodyGroupRow
            key={i}
            group={g}
            t={t}
            disabled={disabled}
            onChange={(n) => set({ body_groups: req.body_groups.map((x, j) => (j === i ? n : x)) })}
            onRemove={() => set({ body_groups: req.body_groups.filter((_, j) => j !== i) })}
          />
        ))}
      </Section>

      <Section
        title={t("cad.mesh.fem.faceGroups")}
        aside={
          <AddButton
            disabled={disabled}
            onClick={() =>
              set({
                face_groups: [
                  ...req.face_groups,
                  req.face_groups.length === 0
                    ? { name: "fixed", type: "fixed", selector: { plane: "xmin" } }
                    : { name: `cara${req.face_groups.length + 1}`, type: "load", selector: { plane: "xmax" } },
                ],
              })
            }
          >
            {t("cad.mesh.setup.selAdd")}
          </AddButton>
        }
      >
        <span style={hintStyle}>{t("cad.mesh.fem.faceGroupsHint")}</span>
        {req.face_groups.map((g, i) => (
          <SelectionRow
            key={i}
            ns={g}
            t={t}
            types={FACE_GROUP_TYPES}
            typeLabel={(p: FaceGroupType) => t(`cad.mesh.fem.groupType.${p}`)}
            disabled={disabled}
            onChange={(n) => set({ face_groups: req.face_groups.map((x, j) => (j === i ? n : x)) })}
            onRemove={() => set({ face_groups: req.face_groups.filter((_, j) => j !== i) })}
          />
        ))}
      </Section>

      <Section title={t("cad.mesh.fem.element")}>
        <div className="flex flex-wrap gap-2">
          <Toggle on={req.element.order === 2} disabled={disabled} onClick={() => setElement({ order: 2 })}>
            {t("cad.mesh.fem.tet10")}
          </Toggle>
          <Toggle on={req.element.order === 1} disabled={disabled} onClick={() => setElement({ order: 1 })}>
            {t("cad.mesh.fem.tet4")}
          </Toggle>
        </div>
        <span style={hintStyle}>{req.element.order === 2 ? t("cad.mesh.fem.tet10Hint") : t("cad.mesh.fem.tet4Hint")}</span>
        {req.element.order === 2 ? (
          <div className="flex flex-wrap gap-2">
            <Toggle on={req.element.curved} disabled={disabled} onClick={() => setElement({ curved: !req.element.curved })}>
              {t("cad.mesh.fem.curved")}
            </Toggle>
          </div>
        ) : null}
        {req.element.order === 2 && req.element.curved ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Toggle
                on={req.element.refine_curved !== false}
                disabled={disabled}
                onClick={() => setElement({ refine_curved: req.element.refine_curved === false })}
              >
                {t("cad.mesh.fem.refineCurved")}
              </Toggle>
            </div>
            <span style={hintStyle}>{t("cad.mesh.fem.refineCurvedHint")}</span>
          </>
        ) : null}
      </Section>

      <Section title={t("cad.mesh.setup.sizing")}>
        <div className="grid grid-cols-3 gap-2">
          <Field label={t("cad.mesh.fem.surfaceSize")} hint={t("cad.mesh.fem.surfaceSizeHint")}>
            <NumberInput value={req.sizing.body_size} disabled={disabled} placeholder="auto" onChange={(v) => setSizing({ body_size: v })} />
          </Field>
          <Field label={t("cad.mesh.setup.maxSize")} hint={t("cad.mesh.fem.maxSizeHint")}>
            <NumberInput value={req.sizing.max_size} disabled={disabled} placeholder="auto" onChange={(v) => setSizing({ max_size: v })} />
          </Field>
          <Field label={t("cad.mesh.setup.minSize")} hint={t("cad.mesh.setup.autoHint")}>
            <NumberInput value={req.sizing.min_size} disabled={disabled} placeholder="auto" onChange={(v) => setSizing({ min_size: v })} />
          </Field>
          <Field label={t("cad.mesh.setup.curvature")} hint={t("cad.mesh.fem.curvatureHint")}>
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
              onChange={(e) => set({ algorithm_3d: e.target.value as FemMeshRequest["algorithm_3d"] })}
              style={smallInput}
            >
              <option value="delaunay">Delaunay</option>
              <option value="hxt">HXT</option>
              <option value="frontal">Frontal</option>
            </select>
          </Field>
        </div>
        <span style={hintStyle}>{t("cad.mesh.fem.sizingNote")}</span>
      </Section>

      <Section title={t("cad.mesh.setup.outputs")}>
        <div className="flex flex-wrap gap-2">
          {FEM_OUTPUTS.map((o) => (
            <Toggle key={o} on={req.outputs.includes(o)} disabled={disabled} onClick={() => toggleOutput(o)}>
              {t(`cad.mesh.format.${o}`)}
            </Toggle>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span style={hintStyle}>{t("cad.mesh.fem.units")}</span>
          <Toggle on={req.output_units === "m"} disabled={disabled} onClick={() => set({ output_units: "m" })}>
            m
          </Toggle>
          <Toggle on={req.output_units === "mm"} disabled={disabled} onClick={() => set({ output_units: "mm" })}>
            mm
          </Toggle>
        </div>
        {req.outputs.includes("nastran") ? <Badge tone="dim">{t("cad.mesh.fem.nastranNote")}</Badge> : null}
      </Section>
    </div>
  );
}

export default FemSetupForm;
