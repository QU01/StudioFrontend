"use client";

// FemSolvePanel — formulario CONTROLADO de un caso `fem-solve/1.1` sobre una malla FEM ya hecha.
//
// Vocabulario de un preprocesador estructural y térmico: material por grupo de cuerpos, apoyos y
// cargas independientes sobre grupos o caras individuales, cargas de volumen (gravedad, rotación)
// y tipo de análisis (estático lineal, modal o térmico estacionario). El térmico trae sus propias
// condiciones por cara (temperatura, flujo, convección, adiabática) y fuentes de calor por cuerpo;
// el estático puede leer un campo de temperatura (uniforme o de una corrida térmica de la misma
// malla). Los apoyos admiten sistemas de coordenadas locales (cartesiano o cilíndrico), desplazamientos
// en ejes locales y un apoyo cilíndrico (radial/tangencial/axial, con eje de la cara, explícito o de un
// sistema); el estático puede activar la estabilización automática (piezas libres o que giran). El modal
// admite pretensión, y además hay Campbell y pandeo lineal (`FemEigenSetup`): sus cargas propias se editan
// aquí, en los mismos apartados que las del estático. La petición viaja en SI; la UI muestra mm, MPa, GPa,
// N, kW y °C y convierte al escribir.

import { useState, type CSSProperties } from "react";
import { Check, Plus, Target, Trash2, X } from "lucide-react";
import { CYLINDER_DIRECTIONS, DISPLACEMENT_KEYS, SYSTEM_ID_RE, cylinderAxisMode, displacementFamily, leastAlignedAxis, nextSystemId, sig, tempC,
  thermalFaces, usesInlineLoads, withAnalysisType, type CoordinateSystemType, type CylinderAxisMode, type CylinderDirection, type FemAnalysisType,
  type FemCoordinateSystem, type FemHeatSource, type FemLoad, type FemRunStatus, type FemSolveRequest, type FemSupport, type FemThermalBC,
  type LibraryMaterial, type MaterialProps, type ThermalBCType, type Vec3 } from "@/lib/fem";
import { Badge, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { groupsOf, selectionNameFor, targetPatch, type NamedSelection } from "@/lib/femSelections";
import { FemEigenSetup } from "./FemEigenSetup";
import { Field, NumberInput, Section, Toggle, smallInput } from "./MeshSetupForm";

/** Familia de condiciones que se eligen sobre caras del visor. */
export type FemPickKind = "supports" | "loads" | "thermal_bcs";

export interface FemSolvePanelProps {
  value: FemSolveRequest;
  onChange: (next: FemSolveRequest) => void;
  bodyGroups: string[];
  faceGroups: { name: string; type: string; face_id?: number }[];
  library: LibraryMaterial[];
  disabled?: boolean;
  onSelectGroup?: (group: string) => void;
  onPickCondition?: (kind: FemPickKind, index: number) => void;
  /** Condición cuyas caras se están eligiendo ahora en el visor (selección múltiple). */
  picking?: { kind: FemPickKind; index: number } | null;
  onStopPick?: () => void;
  /** Selecciones con nombre de la malla (se definen en la etapa Mallado). */
  selections?: NamedSelection[];
  /** Nombres propios de los cuerpos (secciones), definidos en Mallado. */
  sectionAliases?: Record<string, string>;
  onPickOrigin?: () => void;
  onEditFaces?: () => void;
  hasIndividualFaces?: boolean;
  /** Corridas térmicas terminadas SOBRE ESTA MALLA: el estático puede tomar su campo de temperatura. */
  thermalRuns?: FemRunStatus[];
  /** Corridas estáticas terminadas SOBRE ESTA MALLA: la pretensión del modal o la carga de referencia del pandeo puede tomar su estado. */
  staticRuns?: FemRunStatus[];
}

const ANALYSIS_TYPES: FemAnalysisType[] = ["static", "modal", "campbell", "buckling", "thermal"];

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
const CUSTOM = "__custom__";
const THERMAL_TYPES: ThermalBCType[] = ["temperature", "heat_flux", "convection", "adiabatic"];

const hintStyle: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
const rowStyle: CSSProperties = { background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" };

/** Valor en SI ↔ unidades de la UI (null pasa tal cual). */
const scaled = (v: number | null | undefined, k: number) => (v === null || v === undefined ? null : v * k);

/** Tres números (vector) en las unidades de la UI; `scale` convierte del SI de la petición (1000 = m → mm). */
function VecInput({ labels, value, scale = 1, disabled, onChange }: {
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

/**
 * Nombre de un sistema de coordenadas: se escribe libremente y sólo se confirma (al salir o con
 * Intro) si cumple el patrón del contrato y no está repetido; si no, vuelve al nombre anterior.
 */
function SystemIdInput({ value, isFree, disabled, label, onCommit }: {
  value: string; isFree: (id: string) => boolean; disabled?: boolean; label: string; onCommit: (id: string) => void;
}) {
  const [text, setText] = useState(value);
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value);
  }
  const valid = SYSTEM_ID_RE.test(text) && (text === value || isFree(text));
  const commit = () => {
    if (text !== value && SYSTEM_ID_RE.test(text) && isFree(text)) onCommit(text);
    else setText(value);
  };
  return (
    <input type="text" value={text} disabled={disabled} aria-label={label} aria-invalid={!valid} maxLength={32} spellCheck={false}
      style={{ ...smallInput, ...(valid ? {} : { borderColor: "#EF4444" }) }}
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
  );
}

/** Todas las componentes de desplazamiento a «sin impuesto» salvo la primera de la familia, a 0. */
function displacementPatch(system: string | null, family: keyof typeof DISPLACEMENT_KEYS): Partial<FemSupport> {
  const patch: Record<string, unknown> = { system: system || undefined };
  for (const keys of Object.values(DISPLACEMENT_KEYS)) for (const k of keys) patch[k] = undefined;
  patch[DISPLACEMENT_KEYS[family][0]] = 0;
  return patch as Partial<FemSupport>;
}

export function FemSolvePanel({ value, onChange, bodyGroups, faceGroups, library, disabled,
  onSelectGroup, onPickCondition, picking, onStopPick, selections = [], sectionAliases = {}, onPickOrigin, onEditFaces, hasIndividualFaces,
  thermalRuns = [], staticRuns = [] }: FemSolvePanelProps) {
  const t = useT();
  const isModal = value.analysis.type === "modal";
  const isThermal = value.analysis.type === "thermal";
  const isStatic = value.analysis.type === "static";
  const isCampbell = value.analysis.type === "campbell";
  const isBuckling = value.analysis.type === "buckling";
  // Un estático, un Campbell, un modal con pretensión propia o un pandeo con carga de referencia propia
  // resuelven su estático: ahí se editan cargas, gravedad, giro y temperatura. Si no, se conservan sin enviarse.
  const ownLoads = usesInlineLoads(value);
  const thermalBcs = value.thermal_bcs ?? [];
  const heatSources = value.heat_sources ?? [];
  const thermalLoad = value.thermal_load ?? null;
  const systems = value.coordinate_systems ?? [];
  const cylindricalSystems = systems.filter((c) => c.type === "cylindrical");

  const setSystems = (next: FemCoordinateSystem[], supports: FemSupport[] = value.supports) =>
    onChange({ ...value, coordinate_systems: next, supports });
  const patchSystem = (index: number, p: Partial<FemCoordinateSystem>) =>
    setSystems(systems.map((c, i) => (i === index ? { ...c, ...p } : c)));
  const addSystem = (type: CoordinateSystemType) =>
    setSystems([...systems, { id: nextSystemId(systems, type), type, origin: [0, 0, 0], axis: [0, 0, 1], x_axis: null }]);
  /** Los apoyos siguen al sistema cuando cambia de nombre (la referencia es por identidad, no por texto). */
  const renameSystem = (index: number, id: string) => {
    const old = systems[index].id;
    setSystems(systems.map((c, i) => (i === index ? { ...c, id } : c)),
      value.supports.map((s) => (s.system === old ? { ...s, system: id } : s)));
  };
  /** Al quitar un sistema, sus apoyos vuelven a lo global (desplazamiento) o al eje de la cara (cilíndrico). */
  const removeSystem = (index: number) => {
    const gone = systems[index].id;
    setSystems(systems.filter((_, i) => i !== index), value.supports.map((s) => {
      if (s.system !== gone) return s;
      return s.type === "displacement" ? { ...s, ...displacementPatch(null, "global") } : { ...s, system: undefined };
    }));
  };
  /** Al cambiar el tipo de un sistema, los desplazamientos que lo usan cambian de familia de componentes. */
  const retypeSystem = (index: number, type: CoordinateSystemType) => {
    const id = systems[index].id;
    setSystems(systems.map((c, i) => (i === index ? { ...c, type, x_axis: type === "cylindrical" ? null : c.x_axis } : c)),
      value.supports.map((s) => (s.system === id && s.type === "displacement" ? { ...s, ...displacementPatch(id, type) } : s)));
  };

  const assignmentFor = (body: string) => value.materials.find((m) => m.bodies.includes(body))
    ?? value.materials.find((m) => m.bodies.includes("*"));
  const setMaterial = (body: string, material: string | MaterialProps) => {
    const rest = value.materials
      .map((m) => ({ ...m, bodies: m.bodies.filter((b) => b !== body && b !== "*") }))
      .filter((m) => m.bodies.length);
    // Los cuerpos que heredaban de `*` reciben su material explícito al deshacer el comodín.
    const star = value.materials.find((m) => m.bodies.includes("*"));
    const inherited = star
      ? bodyGroups.filter((b) => b !== body && !value.materials.some((m) => m.bodies.includes(b))).map((b) => ({ bodies: [b], material: star.material }))
      : [];
    onChange({ ...value, materials: [...rest, ...inherited, { bodies: [body], material }] });
  };

  const patchSupport = (index: number, p: Partial<FemSupport>) =>
    onChange({ ...value, supports: value.supports.map((s, i) => (i === index ? { ...s, ...p } : s)) });
  const patchLoad = (index: number, p: Partial<FemLoad>) =>
    onChange({ ...value, loads: value.loads.map((l, i) => (i === index ? { ...l, ...p } : l)) });
  const patchThermal = (index: number, p: Partial<FemThermalBC>) =>
    onChange({ ...value, thermal_bcs: thermalBcs.map((b, i) => (i === index ? { ...b, ...p } : b)) });
  const patchSource = (index: number, p: Partial<FemHeatSource>) =>
    onChange({ ...value, heat_sources: heatSources.map((h, i) => (i === index ? { ...h, ...p } : h)) });
  const axisOf = (dir: number[] = [0, 0, 1]) =>
    Object.entries(AXES).find(([, a]) => a.every((v, i) => v === dir[i]))?.[0] ?? CUSTOM;
  const buttonStyle: CSSProperties = { ...smallInput, width: "auto", flexShrink: 0, background: "transparent", cursor: "pointer" };
  const iconStyle: CSSProperties = { ...buttonStyle, width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center" };
  const faceName = (name: string) => {
    const g = faceGroups.find((x) => x.name === name);
    return g?.face_id === undefined ? name : t("cad.solve.faceLabel", { id: g.face_id });
  };
  const setTargets = (kind: FemPickKind, index: number, groups: string[]) => {
    if (kind === "supports") patchSupport(index, targetPatch(groups));
    else if (kind === "loads") patchLoad(index, targetPatch(groups));
    else patchThermal(index, targetPatch(groups));
    onSelectGroup?.(groups.join("+"));
  };
  const removeCondition = (kind: FemPickKind, index: number) => {
    if (kind === "supports") onChange({ ...value, supports: value.supports.filter((_, i) => i !== index) });
    else if (kind === "loads") onChange({ ...value, loads: value.loads.filter((_, i) => i !== index) });
    else onChange({ ...value, thermal_bcs: thermalBcs.filter((_, i) => i !== index) });
  };
  /** Nueva condición SIN cara: se le pide al usuario que la elija en el visor. */
  const addCondition = (kind: FemPickKind) => {
    if (kind === "supports") onChange({ ...value, supports: [...value.supports, { ...targetPatch([]), type: "fixed" }] });
    else if (kind === "loads") onChange({ ...value, loads: [...value.loads, { ...targetPatch([]), type: "force", vector: [0, 0, -1000] }] });
    else onChange({ ...value, thermal_bcs: [...thermalBcs, { ...targetPatch([]), type: "temperature", temperature: 20 }] });
    onPickCondition?.(kind, kind === "supports" ? value.supports.length : kind === "loads" ? value.loads.length : thermalBcs.length);
  };
  const targetField = (kind: FemPickKind, index: number, groups: string[]) => {
    const active = picking?.kind === kind && picking.index === index;
    const named = selectionNameFor(groups, selections);
    const addable = faceGroups.filter((g) => !groups.includes(g.name));
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Field label={t("cad.solve.targetFace")}>
          <div className="flex flex-wrap items-center gap-1" aria-label={t("cad.solve.targetFace")}>
            {groups.length === 0 ? <span style={{ ...hintStyle, color: "#F59E0B" }}>{t("cad.solve.noFacesYet")}</span> : null}
            {named ? <Badge tone="dim">{named}</Badge> : groups.map((g) => (
              <span key={g} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5"
                style={{ ...monoStyle, fontSize: "11px", background: "var(--surface-2)", border: "1px solid var(--surface-3)" }}>
                {faceName(g)}
                <button type="button" disabled={disabled} aria-label={t("cad.solve.removeFace", { name: faceName(g) })}
                  title={t("cad.solve.removeFace", { name: faceName(g) })}
                  style={{ background: "transparent", border: 0, cursor: "pointer", color: "var(--ink-dim)", padding: 0, display: "inline-flex" }}
                  onClick={() => setTargets(kind, index, groups.filter((x) => x !== g))}><X size={11} /></button>
              </span>
            ))}
            {named ? <span style={hintStyle}>{t("cad.solve.facesCount", { n: groups.length })}</span> : null}
          </div>
        </Field>
        <div className="flex min-w-0 items-center gap-2">
          {onPickCondition ? (
            <button type="button" style={{ ...buttonStyle, borderColor: active ? "var(--electric)" : undefined }}
              className="inline-flex items-center gap-1" disabled={disabled} aria-pressed={active}
              title={t("cad.solve.pickFace")}
              onClick={() => (active ? onStopPick?.() : onPickCondition(kind, index))}>
              {active ? <Check size={13} /> : <Target size={13} />}{t(active ? "cad.solve.pickDone" : "cad.solve.pickFace")}
            </button>
          ) : null}
          <select aria-label={t("cad.solve.addFaces")} value="" disabled={disabled || (!addable.length && !selections.length)}
            style={{ ...smallInput, minWidth: 0, flex: 1 }}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              if (v.startsWith("sel:")) {
                const sel = selections.find((x) => x.id === v.slice(4));
                if (sel) setTargets(kind, index, [...new Set([...groups, ...sel.faces])]);
              } else setTargets(kind, index, [...groups, v]);
            }}>
            <option value="">{t("cad.solve.addFaces")}</option>
            {selections.length ? <optgroup label={t("cad.solve.namedSelections")}>
              {selections.map((x) => <option key={x.id} value={`sel:${x.id}`}>{`${x.name} (${x.faces.length})`}</option>)}
            </optgroup> : null}
            <optgroup label={t("cad.solve.faces")}>
              {addable.map((g) => <option key={g.name} value={g.name}>{faceName(g.name)}</option>)}
            </optgroup>
          </select>
          <button type="button" style={iconStyle} disabled={disabled}
            title={t("cad.solve.removeCondition")} aria-label={t("cad.solve.removeCondition")}
            onClick={() => removeCondition(kind, index)}><Trash2 size={14} /></button>
        </div>
        {active ? <span style={hintStyle}>{t("cad.solve.pickMultiHint")}</span> : null}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <Section title={t("cad.solve.analysis")}>
        <div className="flex flex-wrap gap-1.5">
          {ANALYSIS_TYPES.map((a) => (
            <Toggle key={a} on={value.analysis.type === a} disabled={disabled}
              onClick={() => onChange(withAnalysisType(value, a))}>
              {t(`cad.solve.type_${a}`)}
            </Toggle>
          ))}
        </div>
        <span style={hintStyle}>{t(isModal ? "cad.solve.modalHint" : isThermal ? "cad.solve.thermalHint" : isCampbell ? "cad.solve.campbellHint"
          : isBuckling ? "cad.solve.bucklingHint" : "cad.solve.staticHint")}</span>
        {isModal || isCampbell || isBuckling ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label={t(isBuckling ? "cad.solve.bucklingFactors" : "cad.solve.modes")}>
              <NumberInput value={value.analysis.modes} disabled={disabled}
                onChange={(v) => onChange({ ...value, analysis: { ...value.analysis, modes: Math.max(1, Math.min(50, Math.round(v ?? 6))) } })} />
            </Field>
            {isModal ? (
              <Field label={t("cad.solve.minFreq")}>
                <NumberInput value={value.analysis.min_frequency_hz} disabled={disabled}
                  onChange={(v) => onChange({ ...value, analysis: { ...value.analysis, min_frequency_hz: Math.max(0, v ?? 0) } })} />
              </Field>
            ) : null}
          </div>
        ) : null}
      </Section>

      <FemEigenSetup value={value} onChange={onChange} disabled={disabled} staticRuns={staticRuns} onPickOrigin={onPickOrigin} />

      <Section title={t("cad.solve.materials")}>
        {bodyGroups.map((body) => {
          const a = assignmentFor(body);
          const custom = a && typeof a.material !== "string" ? a.material : null;
          const selected = custom ? CUSTOM : (a?.material as string | undefined) ?? "";
          const libMat = custom ? undefined : library.find((m) => m.id === selected);
          const thermalProps = [
            libMat?.k ? t("cad.solve.kValue", { v: sig(libMat.k) }) : null,
            libMat?.alpha ? t("cad.solve.alphaValue", { v: sig(libMat.alpha * 1e6) }) : null,
          ].filter(Boolean).join(" · ");
          return (
            <div key={body} className="flex flex-col gap-2 rounded-lg p-2" style={rowStyle}>
              <div className="grid items-center gap-2" style={{ gridTemplateColumns: "auto 1fr" }}>
                <Badge tone="dim">{sectionAliases[body] ?? body}</Badge>
                <select aria-label={t("cad.solve.materialFor", { body })} value={selected} disabled={disabled} style={smallInput}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (id === CUSTOM) {
                      const base = library.find((m) => m.id === selected);
                      setMaterial(body, { name: t("cad.solve.customName"), E: base?.E ?? 200e9, nu: base?.nu ?? 0.3,
                        density: base?.density ?? 7850, yield_strength: base?.yield_strength ?? null,
                        k: base?.k ?? null, alpha: base?.alpha ?? null });
                    } else setMaterial(body, id);
                  }}>
                  {(["custom", "metal", "polymer_3d", "polymer"] as const).map((cat) => {
                    const items = library.filter((m) => (m.category ?? "metal") === cat);
                    return items.length ? (
                      <optgroup key={cat} label={t(`cad.solve.matCat_${cat}`)}>
                        {items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </optgroup>
                    ) : null;
                  })}
                  <option value={CUSTOM}>{t("cad.solve.custom")}</option>
                </select>
              </div>
              {!isModal && thermalProps ? <span style={hintStyle}>{thermalProps}</span> : null}
              {custom ? (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="E (GPa)">
                    <NumberInput value={scaled(custom.E, 1e-9)} disabled={disabled}
                      onChange={(v) => v && v > 0 && setMaterial(body, { ...custom, E: v * 1e9 })} />
                  </Field>
                  <Field label="ν">
                    <NumberInput value={custom.nu} disabled={disabled}
                      onChange={(v) => v !== null && v > -1 && v < 0.5 && setMaterial(body, { ...custom, nu: v })} />
                  </Field>
                  <Field label="ρ (kg/m³)">
                    <NumberInput value={custom.density} disabled={disabled}
                      onChange={(v) => v && v > 0 && setMaterial(body, { ...custom, density: v })} />
                  </Field>
                  <Field label={t("cad.solve.yieldMpa")}>
                    <NumberInput value={scaled(custom.yield_strength, 1e-6)} disabled={disabled}
                      onChange={(v) => setMaterial(body, { ...custom, yield_strength: v && v > 0 ? v * 1e6 : null })} />
                  </Field>
                  {isThermal ? (
                    <Field label={t("cad.solve.conductivity")}>
                      <NumberInput value={custom.k ?? null} disabled={disabled}
                        onChange={(v) => setMaterial(body, { ...custom, k: v && v > 0 ? v : null })} />
                    </Field>
                  ) : null}
                  {ownLoads && thermalLoad ? (
                    <Field label={t("cad.solve.expansion")}>
                      <NumberInput value={scaled(custom.alpha, 1e6)} disabled={disabled}
                        onChange={(v) => setMaterial(body, { ...custom, alpha: v === null ? null : v * 1e-6 })} />
                    </Field>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </Section>

      {!isThermal ? <Section title={t("cad.solve.conditions")}>
        <span style={hintStyle}>{t("cad.solve.conditionsHint")}</span>
        {!hasIndividualFaces ? <span style={hintStyle}>{t("cad.solve.legacyFacesHint")}</span> : null}
        {faceGroups.length === 0 ? <span style={hintStyle}>{t("cad.solve.noFaceGroups")}</span> : null}
        {onEditFaces ? <button type="button" style={buttonStyle} disabled={disabled} onClick={onEditFaces}>
          {t("cad.solve.editFaceGroups")}
        </button> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" style={buttonStyle} className="inline-flex items-center gap-1"
            disabled={disabled || !faceGroups.length}
            onClick={() => addCondition("supports")}>
            <Plus size={12} />{t("cad.solve.addSupport")}
          </button>
          <button type="button" style={buttonStyle} className="inline-flex items-center gap-1"
            disabled={disabled || !ownLoads || !faceGroups.length}
            onClick={() => addCondition("loads")}>
            <Plus size={12} />{t("cad.solve.addLoad")}
          </button>
        </div>
        {value.supports.map((s, index) => (
          <div key={`support-${index}`} className="flex flex-col gap-2 rounded-lg p-2" style={rowStyle}>
            <Field label={`${t("cad.solve.support")} ${index + 1}`}>
              <select value={s.type} disabled={disabled} style={smallInput} onChange={(e) => {
                const type = e.target.value as FemSupport["type"];
                const keep = targetPatch(groupsOf(s));
                const next: FemSupport = type === "displacement" ? { ...keep, type, ux: 0, uy: null, uz: null }
                  : type === "cylindrical" ? { ...keep, type, radial: "fixed", tangential: "fixed", axial: "fixed" }
                  : { ...keep, type };
                onChange({ ...value, supports: value.supports.map((x, i) => i === index ? next : x) });
              }}>
                {(["fixed", "symmetry", "displacement", "cylindrical"] as const).map((c) => <option key={c} value={c}>{t(`cad.solve.cond_${c}`)}</option>)}
              </select>
            </Field>
            {targetField("supports", index, groupsOf(s))}
            {s.type === "displacement" ? (() => {
              const family = displacementFamily(s, systems);
              const missing = !!s.system && !systems.some((c) => c.id === s.system);
              return (
                <>
                  <Field label={t("cad.solve.supportSystem")} hint={t("cad.solve.supportSystemHint")}>
                    <select aria-label={t("cad.solve.supportSystem")} value={s.system ?? ""} disabled={disabled} style={smallInput}
                      onChange={(e) => {
                        const id = e.target.value;
                        const cs = systems.find((c) => c.id === id);
                        patchSupport(index, displacementPatch(id || null, cs ? cs.type : "global"));
                      }}>
                      <option value="">{t("cad.solve.systemGlobal")}</option>
                      {missing ? <option value={s.system ?? ""}>{`${s.system} · ${t("cad.solve.systemMissing")}`}</option> : null}
                      {systems.map((c) => <option key={c.id} value={c.id}>{t("cad.solve.systemOption", { id: c.id, type: t(`cad.solve.systemType_${c.type}`) })}</option>)}
                    </select>
                  </Field>
                  <div className="grid grid-cols-3 gap-2">
                    {DISPLACEMENT_KEYS[family].map((k) => (
                      <Field key={k} label={`${k} (mm)`} hint={t(family === "global" ? "cad.solve.freeHint" : `cad.solve.comp_${k}`)}>
                        <NumberInput value={scaled(s[k], 1e3)} disabled={disabled} placeholder={t("cad.solve.free")}
                          onChange={(v) => patchSupport(index, { [k]: v === null ? null : v / 1e3 })} />
                      </Field>
                    ))}
                  </div>
                  {family !== "global" ? <span style={hintStyle}>{t("cad.solve.dispLocalHint")}</span> : null}
                </>
              );
            })() : null}
            {s.type === "cylindrical" ? (() => {
              const mode = cylinderAxisMode(s);
              const missing = !!s.system && !cylindricalSystems.some((c) => c.id === s.system);
              const allFree = CYLINDER_DIRECTIONS.every((d) => s[d] === "free");
              const setMode = (m: CylinderAxisMode) => {
                if (m === "auto") patchSupport(index, { system: undefined, axis_origin: undefined, axis_direction: undefined });
                else if (m === "explicit") patchSupport(index, { system: undefined, axis_origin: s.axis_origin ?? [0, 0, 0], axis_direction: s.axis_direction ?? [0, 0, 1] });
                else if (cylindricalSystems.length) patchSupport(index, { system: cylindricalSystems[0].id, axis_origin: undefined, axis_direction: undefined });
              };
              return (
                <>
                  <span style={hintStyle}>{t("cad.solve.cylHint")}</span>
                  <div className="grid grid-cols-3 gap-2">
                    {CYLINDER_DIRECTIONS.map((d) => (
                      <Field key={d} label={t(`cad.solve.cyl_${d}`)}>
                        <select aria-label={t(`cad.solve.cyl_${d}`)} value={s[d] ?? "fixed"} disabled={disabled} style={smallInput}
                          onChange={(e) => patchSupport(index, { [d]: e.target.value as CylinderDirection })}>
                          <option value="fixed">{t("cad.solve.cylFixed")}</option>
                          <option value="free">{t("cad.solve.cylFree")}</option>
                        </select>
                      </Field>
                    ))}
                  </div>
                  {allFree ? <span style={{ ...hintStyle, color: "#F59E0B" }}>{t("cad.solve.cylAllFree")}</span> : null}
                  <Field label={t("cad.solve.cylAxisMode")}>
                    <select aria-label={t("cad.solve.cylAxisMode")} value={mode} disabled={disabled} style={smallInput}
                      onChange={(e) => setMode(e.target.value as CylinderAxisMode)}>
                      <option value="auto">{t("cad.solve.cylAxisAuto")}</option>
                      <option value="explicit">{t("cad.solve.cylAxisExplicit")}</option>
                      <option value="system" disabled={!cylindricalSystems.length && mode !== "system"}>{t("cad.solve.cylAxisSystem")}</option>
                    </select>
                  </Field>
                  {mode === "auto" ? <span style={hintStyle}>{t("cad.solve.cylAxisAutoHint")}</span> : null}
                  {mode === "explicit" ? (
                    <>
                      <span style={hintStyle}>{t("cad.solve.cylAxisOrigin")}</span>
                      <VecInput labels={["X (mm)", "Y (mm)", "Z (mm)"]} scale={1000} disabled={disabled} value={s.axis_origin ?? [0, 0, 0]}
                        onChange={(axis_origin) => patchSupport(index, { axis_origin })} />
                      <span style={hintStyle}>{t("cad.solve.cylAxisDirection")}</span>
                      <VecInput labels={["dx", "dy", "dz"]} disabled={disabled} value={s.axis_direction ?? [0, 0, 1]}
                        onChange={(axis_direction) => patchSupport(index, { axis_direction })} />
                    </>
                  ) : null}
                  {mode === "system" ? (
                    <Field label={t("cad.solve.cylSystemPick")}>
                      <select aria-label={t("cad.solve.cylSystemPick")} value={s.system ?? ""} disabled={disabled} style={smallInput}
                        onChange={(e) => patchSupport(index, { system: e.target.value })}>
                        {missing ? <option value={s.system ?? ""}>{`${s.system} · ${t("cad.solve.systemMissing")}`}</option> : null}
                        {cylindricalSystems.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}
                      </select>
                    </Field>
                  ) : null}
                  {!cylindricalSystems.length && mode !== "system" ? <span style={hintStyle}>{t("cad.solve.cylNoSystem")}</span> : null}
                </>
              );
            })() : null}
          </div>
        ))}
        {value.loads.map((l, index) => (
          <div key={`load-${index}`} className="flex flex-col gap-2 rounded-lg p-2" style={{ ...rowStyle, opacity: ownLoads ? 1 : 0.55 }}>
            <Field label={`${t("cad.solve.load")} ${index + 1}`}>
              <select value={l.type} disabled={disabled || !ownLoads} style={smallInput} onChange={(e) => {
                const keep = targetPatch(groupsOf(l));
                const kindSel = e.target.value as FemLoad["type"];
                const next: FemLoad = kindSel === "pressure" ? { ...keep, type: "pressure", value: 1e6 }
                  : kindSel === "normal_force" ? { ...keep, type: "normal_force", value: 1000 }
                  : { ...keep, type: "force", vector: [0, 0, -1000] };
                onChange({ ...value, loads: value.loads.map((x, i) => i === index ? next : x) });
              }}>
                {(["pressure", "normal_force", "force"] as const).map((c) => <option key={c} value={c}>{t(`cad.solve.cond_${c}`)}</option>)}
              </select>
            </Field>
            {targetField("loads", index, groupsOf(l))}
            {l.type === "pressure" ? (
              <Field label={t("cad.solve.pressureMpa")} hint={t("cad.solve.pressureHint")}>
                <NumberInput value={scaled(l.value, 1e-6)} disabled={disabled || !ownLoads}
                  onChange={(v) => patchLoad(index, { value: (v ?? 0) * 1e6 })} />
              </Field>
            ) : l.type === "normal_force" ? (
              <Field label={t("cad.solve.normalForceN")} hint={t("cad.solve.normalForceHint")}>
                <NumberInput value={l.value ?? 0} disabled={disabled || !ownLoads}
                  onChange={(v) => patchLoad(index, { value: v ?? 0 })} />
              </Field>
            ) : <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => (
                <Field key={i} label={`F${"xyz"[i]} (N)`}>
                  <NumberInput value={l.vector?.[i] ?? 0} disabled={disabled || !ownLoads}
                    onChange={(v) => {
                      const vector = [...(l.vector ?? [0, 0, 0])] as [number, number, number];
                      vector[i] = v ?? 0;
                      patchLoad(index, { vector });
                    }} />
                </Field>
              ))}
            </div>}
          </div>
        ))}
      </Section> : null}

      {!isThermal ? (
        <Section title={t("cad.solve.systems")}>
          <span style={hintStyle}>{t("cad.solve.systemsHint")}</span>
          <div className="flex flex-wrap gap-2">
            {(["cartesian", "cylindrical"] as const).map((type) => (
              <button key={type} type="button" style={buttonStyle} className="inline-flex items-center gap-1" disabled={disabled}
                onClick={() => addSystem(type)}>
                <Plus size={12} />{t(`cad.solve.addSystem_${type}`)}
              </button>
            ))}
          </div>
          {systems.map((c, index) => {
            const cyl = c.type === "cylindrical";
            const users = value.supports.filter((s) => s.system === c.id).length;
            return (
              <div key={`system-${index}`} className="flex flex-col gap-2 rounded-lg p-2" style={rowStyle} data-testid="fem-system">
                <div className="grid items-end gap-2" style={{ gridTemplateColumns: "1fr 1fr auto" }}>
                  <Field label={t("cad.solve.systemId")} hint={t("cad.solve.systemIdHint")}>
                    <SystemIdInput value={c.id} disabled={disabled} label={t("cad.solve.systemId")}
                      isFree={(id) => !systems.some((x, i) => i !== index && x.id === id)}
                      onCommit={(id) => renameSystem(index, id)} />
                  </Field>
                  <Field label={t("cad.solve.systemTypeLabel")}>
                    <select aria-label={t("cad.solve.systemTypeLabel")} value={c.type} disabled={disabled} style={smallInput}
                      onChange={(e) => retypeSystem(index, e.target.value as CoordinateSystemType)}>
                      {(["cartesian", "cylindrical"] as const).map((type) => <option key={type} value={type}>{t(`cad.solve.systemType_${type}`)}</option>)}
                    </select>
                  </Field>
                  <button type="button" style={iconStyle} disabled={disabled}
                    title={t("cad.solve.removeSystem")} aria-label={t("cad.solve.removeSystem")}
                    onClick={() => removeSystem(index)}><Trash2 size={14} /></button>
                </div>
                {users ? <span style={hintStyle}>{t("cad.solve.systemUsers", { n: users })}</span> : null}
                <span style={hintStyle}>{t("cad.solve.systemOrigin")}</span>
                <VecInput labels={["X (mm)", "Y (mm)", "Z (mm)"]} scale={1000} disabled={disabled} value={c.origin}
                  onChange={(origin) => patchSystem(index, { origin })} />
                <span style={hintStyle}>{t(cyl ? "cad.solve.systemAxisCyl" : "cad.solve.systemAxisCart")}</span>
                <VecInput labels={["dx", "dy", "dz"]} disabled={disabled} value={c.axis} onChange={(axis) => patchSystem(index, { axis })} />
                {!cyl ? (
                  <>
                    <label style={hintStyle}>
                      <input type="checkbox" checked={!!c.x_axis} disabled={disabled}
                        onChange={(e) => patchSystem(index, { x_axis: e.target.checked ? leastAlignedAxis(c.axis) : null })} /> {t("cad.solve.systemXAxisSet")}
                    </label>
                    {c.x_axis ? (
                      <VecInput labels={["x1", "y1", "z1"]} disabled={disabled} value={c.x_axis} onChange={(x_axis) => patchSystem(index, { x_axis })} />
                    ) : <span style={hintStyle}>{t("cad.solve.systemXAxisAuto")}</span>}
                  </>
                ) : null}
              </div>
            );
          })}
        </Section>
      ) : null}

      {ownLoads ? (
        <Section title={t("cad.solve.stabilization")}>
          <label style={hintStyle} className="flex items-start gap-2">
            <input type="checkbox" data-testid="fem-stabilization" checked={value.stabilization === "auto"} disabled={disabled}
              onChange={(e) => onChange({ ...value, stabilization: e.target.checked ? "auto" : "none" })} />
            <span>{t("cad.solve.stabilizationAuto")}</span>
          </label>
          <span style={hintStyle}>{t("cad.solve.stabilizationHint")}</span>
          {!isStatic ? <span style={hintStyle}>{t("cad.solve.stabilizationEigenHint")}</span> : null}
          {value.stabilization !== "auto" && (value.rotation || isCampbell) && value.supports.length === 0 ? (
            <div className="flex flex-col gap-1.5" data-testid="fem-stabilization-suggest">
              <span style={{ ...hintStyle, color: "#F59E0B" }}>{t("cad.solve.stabilizationSuggest")}</span>
              <button type="button" style={{ ...buttonStyle, alignSelf: "flex-start" }} disabled={disabled}
                onClick={() => onChange({ ...value, stabilization: "auto" })}>{t("cad.solve.stabilizationEnable")}</button>
            </div>
          ) : null}
        </Section>
      ) : null}

      {isThermal ? (
        <Section title={t("cad.solve.thermalConditions")}>
          <span style={hintStyle}>{t("cad.solve.thermalConditionsHint")}</span>
          {!hasIndividualFaces ? <span style={hintStyle}>{t("cad.solve.legacyFacesHint")}</span> : null}
          {faceGroups.length === 0 ? <span style={hintStyle}>{t("cad.solve.noFaceGroups")}</span> : null}
          {onEditFaces ? <button type="button" style={buttonStyle} disabled={disabled} onClick={onEditFaces}>
            {t("cad.solve.editFaceGroups")}
          </button> : null}
          <button type="button" style={{ ...buttonStyle, alignSelf: "flex-start" }} className="inline-flex items-center gap-1"
            disabled={disabled || !faceGroups.length}
            onClick={() => addCondition("thermal_bcs")}>
            <Plus size={12} />{t("cad.solve.addThermalCondition")}
          </button>
          {thermalBcs.map((b, index) => (
            <div key={`thermal-${index}`} className="flex flex-col gap-2 rounded-lg p-2" style={rowStyle}>
              <Field label={`${t("cad.solve.thermalCondition")} ${index + 1}`}>
                <select value={b.type} disabled={disabled} style={smallInput} onChange={(e) => {
                  const type = e.target.value as ThermalBCType;
                  const keep = targetPatch(thermalFaces(b));
                  const next: FemThermalBC = type === "temperature" ? { ...keep, type, temperature: 20 }
                    : type === "heat_flux" ? { ...keep, type, flux: 10_000 }
                    : type === "convection" ? { ...keep, type, h: 1000, t_inf: 20 } : { ...keep, type };
                  onChange({ ...value, thermal_bcs: thermalBcs.map((x, i) => i === index ? next : x) });
                }}>
                  {THERMAL_TYPES.map((c) => <option key={c} value={c}>{t(`cad.solve.tcond_${c}`)}</option>)}
                </select>
              </Field>
              {targetField("thermal_bcs", index, thermalFaces(b))}
              {b.type === "temperature" ? (
                <Field label={t("cad.solve.temperatureC")}>
                  <NumberInput value={b.temperature ?? null} disabled={disabled}
                    onChange={(v) => patchThermal(index, { temperature: v })} />
                </Field>
              ) : b.type === "heat_flux" ? (
                <Field label={t("cad.solve.fluxKw")} hint={t("cad.solve.fluxHint")}>
                  <NumberInput value={scaled(b.flux, 1e-3)} disabled={disabled}
                    onChange={(v) => patchThermal(index, { flux: v === null ? null : v * 1e3 })} />
                </Field>
              ) : b.type === "convection" ? (
                <div className="grid grid-cols-2 gap-2">
                  <Field label={t("cad.solve.convectionH")}>
                    <NumberInput value={b.h ?? null} disabled={disabled}
                      onChange={(v) => patchThermal(index, { h: v })} />
                  </Field>
                  <Field label={t("cad.solve.fluidTempC")}>
                    <NumberInput value={b.t_inf ?? null} disabled={disabled}
                      onChange={(v) => patchThermal(index, { t_inf: v })} />
                  </Field>
                </div>
              ) : <span style={hintStyle}>{t("cad.solve.adiabaticHint")}</span>}
            </div>
          ))}
          <span style={hintStyle}>{t("cad.solve.thermalUnitsHint")}</span>
        </Section>
      ) : null}

      {isThermal ? (
        <Section title={t("cad.solve.heatSources")}>
          <span style={hintStyle}>{t("cad.solve.heatSourcesHint")}</span>
          <button type="button" style={{ ...buttonStyle, alignSelf: "flex-start" }} className="inline-flex items-center gap-1"
            disabled={disabled || heatSources.some((h) => h.bodies.includes("*"))}
            onClick={() => {
              const used = heatSources.flatMap((h) => h.bodies);
              const free = bodyGroups.find((b) => !used.includes(b)) ?? "*";
              onChange({ ...value, heat_sources: [...heatSources, { bodies: [free], power_density: 1000 }] });
            }}>
            <Plus size={12} />{t("cad.solve.addHeatSource")}
          </button>
          {heatSources.map((h, index) => (
            <div key={`source-${index}`} className="flex flex-col gap-2 rounded-lg p-2" style={rowStyle}>
              <div className="grid items-end gap-2" style={{ gridTemplateColumns: "1fr 1fr auto" }}>
                <Field label={t("cad.solve.sourceBody")}>
                  <select value={h.bodies[0] ?? "*"} disabled={disabled} style={smallInput}
                    onChange={(e) => patchSource(index, { bodies: [e.target.value] })}>
                    <option value="*">{t("cad.solve.allBodies")}</option>
                    {bodyGroups.map((b) => <option key={b} value={b}>{sectionAliases[b] ?? b}</option>)}
                  </select>
                </Field>
                <Field label={t("cad.solve.powerKw")} hint={t("cad.solve.powerHint")}>
                  <NumberInput value={scaled(h.power_density, 1e-3)} disabled={disabled}
                    onChange={(v) => patchSource(index, { power_density: v === null ? null : v * 1e3 })} />
                </Field>
                <button type="button" style={iconStyle} disabled={disabled}
                  title={t("cad.solve.removeCondition")} aria-label={t("cad.solve.removeCondition")}
                  onClick={() => onChange({ ...value, heat_sources: heatSources.filter((_, i) => i !== index) })}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </Section>
      ) : null}

      {ownLoads ? (
        <Section title={t("cad.solve.thermalLoad")}>
          <div className="flex flex-wrap items-center gap-2">
            <Toggle on={thermalLoad !== null} disabled={disabled}
              onClick={() => onChange({ ...value, thermal_load: thermalLoad ? null : { temperature: 100, run_id: null, reference_temperature: 20 } })}>
              {t("cad.solve.thermalLoadUse")}
            </Toggle>
            {!thermalLoad ? <span style={hintStyle}>{t("cad.solve.thermalLoadHint")}</span> : null}
          </div>
          {thermalLoad ? (() => {
            const byRun = thermalLoad.run_id !== null && thermalLoad.run_id !== undefined;
            const listed = thermalRuns.some((r) => r.run_id === thermalLoad.run_id);
            return (
              <>
                <Field label={t("cad.solve.thermalLoadSource")}>
                  <select value={byRun ? "run" : "uniform"} disabled={disabled} style={smallInput} aria-label={t("cad.solve.thermalLoadSource")}
                    onChange={(e) => onChange({ ...value, thermal_load: { ...thermalLoad, ...(e.target.value === "run"
                      ? { run_id: thermalRuns[0]?.run_id ?? "", temperature: null }
                      : { run_id: null, temperature: thermalLoad.temperature ?? 100 }) } })}>
                    <option value="uniform">{t("cad.solve.thermalUniform")}</option>
                    <option value="run">{t("cad.solve.thermalFromRun")}</option>
                  </select>
                </Field>
                {byRun ? (
                  <>
                    <Field label={t("cad.solve.thermalRun")}>
                      <select value={thermalLoad.run_id ?? ""} disabled={disabled} style={smallInput} aria-label={t("cad.solve.thermalRun")}
                        onChange={(e) => onChange({ ...value, thermal_load: { ...thermalLoad, run_id: e.target.value } })}>
                        {!thermalLoad.run_id ? <option value="">{t("cad.solve.thermalRunPick")}</option> : null}
                        {!listed && thermalLoad.run_id ? <option value={thermalLoad.run_id}>{`${thermalLoad.run_id} · ${t("cad.solve.thermalRunMissing")}`}</option> : null}
                        {thermalRuns.map((r) => (
                          <option key={r.run_id} value={r.run_id}>
                            {`${r.title || r.run_id} · ${r.run_id}${r.summary?.max_temperature != null ? ` · ${t("cad.solve.tMaxShort")} ${tempC(r.summary.max_temperature)}` : ""}`}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <span style={hintStyle}>{t(thermalRuns.length ? "cad.solve.thermalRunHint" : "cad.solve.thermalRunNone")}</span>
                  </>
                ) : (
                  <Field label={t("cad.solve.temperatureC")}>
                    <NumberInput value={thermalLoad.temperature ?? null} disabled={disabled}
                      onChange={(v) => onChange({ ...value, thermal_load: { ...thermalLoad, temperature: v } })} />
                  </Field>
                )}
                <Field label={t("cad.solve.referenceTempC")} hint={t("cad.solve.referenceTempHint")}>
                  <NumberInput value={thermalLoad.reference_temperature} disabled={disabled}
                    onChange={(v) => onChange({ ...value, thermal_load: { ...thermalLoad, reference_temperature: v ?? 20 } })} />
                </Field>
                <span style={hintStyle}>{t("cad.solve.thermalLoadNote")}</span>
              </>
            );
          })() : null}
        </Section>
      ) : null}

      {ownLoads ? (
        <Section title={t("cad.solve.bodyLoads")}>
          <div className="flex flex-wrap items-center gap-2">
            <Toggle on={value.gravity !== null} disabled={disabled}
              onClick={() => onChange({ ...value, gravity: value.gravity ? null : [0, 0, -9.80665] })}>
              {t("cad.solve.gravity")}
            </Toggle>
            {value.gravity ? <span style={hintStyle}>{t("cad.solve.gravityHint")}</span> : null}
          </div>
          {isCampbell ? <span style={hintStyle}>{t("cad.solve.campbellNoRotation")}</span> : <div className="grid gap-2" style={{ gridTemplateColumns: "1fr auto" }}>
            <Field label={t("cad.solve.rpm")} hint={t("cad.solve.rpmHint")}>
              <NumberInput value={value.rotation?.rpm ?? null} disabled={disabled} placeholder="—"
                onChange={(v) => onChange({ ...value, rotation: v && v > 0
                  ? { rpm: v, axis_origin: value.rotation?.axis_origin ?? [0, 0, 0], axis_direction: value.rotation?.axis_direction ?? [0, 0, 1] }
                  : null })} />
            </Field>
            <Field label={t("cad.solve.axis")}>
              <select aria-label={t("cad.solve.axis")} value={axisOf(value.rotation?.axis_direction)} disabled={disabled || !value.rotation} style={smallInput}
                onChange={(e) => value.rotation && onChange({ ...value, rotation: { ...value.rotation,
                  axis_direction: e.target.value === CUSTOM ? [1, 1, 1]
                    : [...AXES[e.target.value as keyof typeof AXES]] as [number, number, number] } })}>
                {Object.keys(AXES).map((a) => <option key={a} value={a}>{a.toUpperCase()}</option>)}
                <option value={CUSTOM}>{t("cad.solve.custom")}</option>
              </select>
            </Field>
          </div>}
          {!isCampbell && value.rotation ? <>
            <span style={hintStyle}>{t("cad.solve.axisOrigin")}</span>
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => <Field key={i} label={`${"XYZ"[i]} (mm)`}>
                <NumberInput value={value.rotation!.axis_origin[i] * 1000} disabled={disabled}
                  onChange={(v) => {
                    const axis_origin = [...value.rotation!.axis_origin] as [number, number, number];
                    axis_origin[i] = (v ?? 0) / 1000;
                    onChange({ ...value, rotation: { ...value.rotation!, axis_origin } });
                  }} />
              </Field>)}
            </div>
            {onPickOrigin ? <button type="button" disabled={disabled} style={buttonStyle} onClick={onPickOrigin}>
              {t("cad.solve.pickOrigin")}
            </button> : null}
            <span style={hintStyle}>{t("cad.solve.axisDirection")}</span>
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => <Field key={i} label={`d${"xyz"[i]}`}>
                <NumberInput value={value.rotation!.axis_direction[i]} disabled={disabled}
                  onChange={(v) => {
                    const axis_direction = [...value.rotation!.axis_direction] as [number, number, number];
                    axis_direction[i] = v ?? 0;
                    onChange({ ...value, rotation: { ...value.rotation!, axis_direction } });
                  }} />
              </Field>)}
            </div>
            <span style={hintStyle}>{t("cad.solve.axisHint")}</span>
          </> : null}
        </Section>
      ) : null}

      <Section title={t("cad.solve.solver")}>
        <select value={value.solver} disabled={disabled} style={smallInput} aria-label={t("cad.solve.solver")}
          onChange={(e) => onChange({ ...value, solver: e.target.value as FemSolveRequest["solver"] })}>
          {(["auto", "direct", "iterative"] as const).map((s) => <option key={s} value={s}>{t(`cad.solve.solver_${s}`)}</option>)}
        </select>
        <span style={hintStyle}>{t(isModal || isCampbell || isBuckling ? "cad.solve.eigenSolverChoiceHint" : "cad.solve.solverHint")}</span>
        <Field label={t("cad.solve.preconditioner")}>
          <select value={value.preconditioner ?? "auto"} disabled={disabled} style={smallInput} aria-label={t("cad.solve.preconditioner")}
            onChange={(e) => onChange({ ...value, preconditioner: e.target.value as FemSolveRequest["preconditioner"] })}>
            {["auto", "jacobi", "amg"].map((p) => <option key={p} value={p}>{p.toUpperCase()}</option>)}
          </select>
        </Field>
        {!isThermal ? <label style={hintStyle}><input type="checkbox" checked={value.reuse_matrices !== false} disabled={disabled}
          onChange={(e) => onChange({ ...value, reuse_matrices: e.target.checked })} /> {t("cad.solve.reuseMatrices")}</label> : null}
      </Section>
      <Section title={t("cad.solve.resources")}>
        <Field label={t("cad.solve.timeBudget")}><NumberInput value={value.timeout_s ?? 1800} disabled={disabled}
          onChange={(v) => onChange({ ...value, timeout_s: v ?? 1800 })} /></Field>
        <Field label={t("cad.solve.memoryBudget")}><NumberInput value={value.memory_mb ?? null} disabled={disabled}
          placeholder={t("cad.solve.memoryAuto")}
          onChange={(v) => {
            // Vacío ⇒ sin `memory_mb`: el backend adapta el límite a la RAM disponible.
            const { memory_mb: _omit, ...rest } = value;
            void _omit;
            onChange(v === null ? rest : { ...rest, memory_mb: Math.round(v) });
          }} /></Field>
        <span style={hintStyle}>{t("cad.solve.memoryHint")}</span>
      </Section>
    </div>
  );
}

export default FemSolvePanel;
