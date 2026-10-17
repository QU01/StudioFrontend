"use client";

// FemSolvePanel — formulario CONTROLADO de un caso `fem-solve/1.0` sobre una malla FEM ya hecha.
//
// Vocabulario de un preprocesador estructural: material por grupo de cuerpos, apoyos y cargas
// independientes sobre grupos o caras individuales, cargas de
// volumen (gravedad, rotación) y tipo de análisis (estático lineal o modal). La petición viaja en
// SI; la UI muestra mm, MPa, GPa y N y convierte al escribir.

import type { CSSProperties } from "react";
import { Check, Plus, Target, Trash2, X } from "lucide-react";
import type { FemLoad, FemSolveRequest, FemSupport, LibraryMaterial, MaterialProps } from "@/lib/fem";
import { Badge, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { groupsOf, selectionNameFor, targetPatch, type NamedSelection } from "@/lib/femSelections";
import { Field, NumberInput, Section, Toggle, smallInput } from "./MeshSetupForm";

export interface FemSolvePanelProps {
  value: FemSolveRequest;
  onChange: (next: FemSolveRequest) => void;
  bodyGroups: string[];
  faceGroups: { name: string; type: string; face_id?: number }[];
  library: LibraryMaterial[];
  disabled?: boolean;
  onSelectGroup?: (group: string) => void;
  onPickCondition?: (kind: "supports" | "loads", index: number) => void;
  /** Condición cuyas caras se están eligiendo ahora en el visor (selección múltiple). */
  picking?: { kind: "supports" | "loads"; index: number } | null;
  onStopPick?: () => void;
  /** Selecciones con nombre de la malla (se definen en la etapa Mallado). */
  selections?: NamedSelection[];
  /** Nombres propios de los cuerpos (secciones), definidos en Mallado. */
  sectionAliases?: Record<string, string>;
  onPickOrigin?: () => void;
  onEditFaces?: () => void;
  hasIndividualFaces?: boolean;
}

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
const CUSTOM = "__custom__";

const hintStyle: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
const rowStyle: CSSProperties = { background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" };

/** Valor en SI ↔ unidades de la UI (null pasa tal cual). */
const scaled = (v: number | null | undefined, k: number) => (v === null || v === undefined ? null : v * k);

export function FemSolvePanel({ value, onChange, bodyGroups, faceGroups, library, disabled,
  onSelectGroup, onPickCondition, picking, onStopPick, selections = [], sectionAliases = {}, onPickOrigin, onEditFaces, hasIndividualFaces }: FemSolvePanelProps) {
  const t = useT();
  const isModal = value.analysis.type === "modal";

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
  const axisOf = (dir: number[] = [0, 0, 1]) =>
    Object.entries(AXES).find(([, a]) => a.every((v, i) => v === dir[i]))?.[0] ?? CUSTOM;
  const buttonStyle: CSSProperties = { ...smallInput, width: "auto", flexShrink: 0, background: "transparent", cursor: "pointer" };
  const iconStyle: CSSProperties = { ...buttonStyle, width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center" };
  const faceName = (name: string) => {
    const g = faceGroups.find((x) => x.name === name);
    return g?.face_id === undefined ? name : t("cad.solve.faceLabel", { id: g.face_id });
  };
  const setTargets = (kind: "supports" | "loads", index: number, groups: string[]) => {
    if (kind === "supports") patchSupport(index, targetPatch(groups));
    else patchLoad(index, targetPatch(groups));
    onSelectGroup?.(groups.join("+"));
  };
  /** Nueva condición SIN cara: se le pide al usuario que la elija en el visor. */
  const addCondition = (kind: "supports" | "loads") => {
    if (kind === "supports") onChange({ ...value, supports: [...value.supports, { ...targetPatch([]), type: "fixed" }] });
    else onChange({ ...value, loads: [...value.loads, { ...targetPatch([]), type: "force", vector: [0, 0, -1000] }] });
    onPickCondition?.(kind, kind === "supports" ? value.supports.length : value.loads.length);
  };
  const targetField = (kind: "supports" | "loads", index: number, groups: string[]) => {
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
            onClick={() => onChange({ ...value, [kind]: value[kind].filter((_, i) => i !== index) })}><Trash2 size={14} /></button>
        </div>
        {active ? <span style={hintStyle}>{t("cad.solve.pickMultiHint")}</span> : null}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <Section title={t("cad.solve.analysis")}>
        <div className="flex gap-1.5">
          {(["static", "modal"] as const).map((a) => (
            <Toggle key={a} on={value.analysis.type === a} disabled={disabled}
              onClick={() => onChange({ ...value, solver: a === "modal" ? "auto" : value.solver, analysis: { ...value.analysis, type: a } })}>
              {t(`cad.solve.type_${a}`)}
            </Toggle>
          ))}
        </div>
        <span style={hintStyle}>{t(isModal ? "cad.solve.modalHint" : "cad.solve.staticHint")}</span>
        {isModal ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("cad.solve.modes")}>
              <NumberInput value={value.analysis.modes} disabled={disabled}
                onChange={(v) => onChange({ ...value, analysis: { ...value.analysis, modes: Math.max(1, Math.min(50, Math.round(v ?? 6))) } })} />
            </Field>
            <Field label={t("cad.solve.minFreq")}>
              <NumberInput value={value.analysis.min_frequency_hz} disabled={disabled}
                onChange={(v) => onChange({ ...value, analysis: { ...value.analysis, min_frequency_hz: Math.max(0, v ?? 0) } })} />
            </Field>
          </div>
        ) : null}
      </Section>

      <Section title={t("cad.solve.materials")}>
        {bodyGroups.map((body) => {
          const a = assignmentFor(body);
          const custom = a && typeof a.material !== "string" ? a.material : null;
          const selected = custom ? CUSTOM : (a?.material as string | undefined) ?? "";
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
                        density: base?.density ?? 7850, yield_strength: base?.yield_strength ?? null });
                    } else setMaterial(body, id);
                  }}>
                  {library.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  <option value={CUSTOM}>{t("cad.solve.custom")}</option>
                </select>
              </div>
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
                </div>
              ) : null}
            </div>
          );
        })}
      </Section>

      <Section title={t("cad.solve.conditions")}>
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
            disabled={disabled || isModal || !faceGroups.length}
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
                const next: FemSupport = type === "displacement"
                  ? { ...keep, type, ux: 0, uy: null, uz: null } : { ...keep, type };
                onChange({ ...value, supports: value.supports.map((x, i) => i === index ? next : x) });
              }}>
                {(["fixed", "symmetry", "displacement"] as const).map((c) => <option key={c} value={c}>{t(`cad.solve.cond_${c}`)}</option>)}
              </select>
            </Field>
            {targetField("supports", index, groupsOf(s))}
            {s.type === "displacement" ? <div className="grid grid-cols-3 gap-2">
              {(["ux", "uy", "uz"] as const).map((k) => (
                <Field key={k} label={`${k} (mm)`} hint={t("cad.solve.freeHint")}>
                  <NumberInput value={scaled(s[k], 1e3)} disabled={disabled} placeholder={t("cad.solve.free")}
                    onChange={(v) => patchSupport(index, { [k]: v === null ? null : v / 1e3 })} />
                </Field>
              ))}
            </div> : null}
          </div>
        ))}
        {value.loads.map((l, index) => (
          <div key={`load-${index}`} className="flex flex-col gap-2 rounded-lg p-2" style={{ ...rowStyle, opacity: isModal ? 0.55 : 1 }}>
            <Field label={`${t("cad.solve.load")} ${index + 1}`}>
              <select value={l.type} disabled={disabled || isModal} style={smallInput} onChange={(e) => {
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
                <NumberInput value={scaled(l.value, 1e-6)} disabled={disabled || isModal}
                  onChange={(v) => patchLoad(index, { value: (v ?? 0) * 1e6 })} />
              </Field>
            ) : l.type === "normal_force" ? (
              <Field label={t("cad.solve.normalForceN")} hint={t("cad.solve.normalForceHint")}>
                <NumberInput value={l.value ?? 0} disabled={disabled || isModal}
                  onChange={(v) => patchLoad(index, { value: v ?? 0 })} />
              </Field>
            ) : <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => (
                <Field key={i} label={`F${"xyz"[i]} (N)`}>
                  <NumberInput value={l.vector?.[i] ?? 0} disabled={disabled || isModal}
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
      </Section>

      {!isModal ? (
        <Section title={t("cad.solve.bodyLoads")}>
          <div className="flex flex-wrap items-center gap-2">
            <Toggle on={value.gravity !== null} disabled={disabled}
              onClick={() => onChange({ ...value, gravity: value.gravity ? null : [0, 0, -9.80665] })}>
              {t("cad.solve.gravity")}
            </Toggle>
            {value.gravity ? <span style={hintStyle}>{t("cad.solve.gravityHint")}</span> : null}
          </div>
          <div className="grid gap-2" style={{ gridTemplateColumns: "1fr auto" }}>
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
          </div>
          {value.rotation ? <>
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

      {!isModal && <Section title={t("cad.solve.solver")}>
        <select value={value.solver} disabled={disabled} style={smallInput} aria-label={t("cad.solve.solver")}
          onChange={(e) => onChange({ ...value, solver: e.target.value as FemSolveRequest["solver"] })}>
          {(["auto", "direct", "iterative"] as const).map((s) => <option key={s} value={s}>{t(`cad.solve.solver_${s}`)}</option>)}
        </select>
        <span style={hintStyle}>{t("cad.solve.solverHint")}</span>
        <Field label={t("cad.solve.preconditioner")}>
          <select value={value.preconditioner ?? "auto"} disabled={disabled} style={smallInput} aria-label={t("cad.solve.preconditioner")}
            onChange={(e) => onChange({ ...value, preconditioner: e.target.value as FemSolveRequest["preconditioner"] })}>
            {["auto", "jacobi", "amg"].map((p) => <option key={p} value={p}>{p.toUpperCase()}</option>)}
          </select>
        </Field>
        <label style={hintStyle}><input type="checkbox" checked={value.reuse_matrices !== false} disabled={disabled}
          onChange={(e) => onChange({ ...value, reuse_matrices: e.target.checked })} /> {t("cad.solve.reuseMatrices")}</label>
      </Section>}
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
