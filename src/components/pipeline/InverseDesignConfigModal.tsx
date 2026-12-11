"use client";

// @pipeline-ui-gate

import { useState, useEffect, useId, type ReactNode } from "react";
import { X, Target, Lock, Unlock, ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";

interface ConstraintTerm {
  col: string;
  coeff: number;
}

interface LinearConstraint {
  id: string;
  label: string;
  lhs: ConstraintTerm[];
  op: "lt" | "gt";
  rhs: ConstraintTerm[];
  rhs_const: number;
  penalty: number;
  enabled: boolean;
}

interface RawConstraint {
  label?: string;
  lhs?: Record<string, number>;
  op?: "lt" | "gt";
  rhs?: Record<string, number>;
  rhs_const?: number;
  penalty?: number;
}

interface InverseDesignConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (params: Record<string, unknown>) => void;
  initialParams: Record<string, unknown>;
  availableColumns: string[];
}

// Tonos de estado a partir de los tokens del sistema: un acento por sección, sin colores propios.
const tint = (token: string, percent: number) => `color-mix(in oklch, var(--${token}) ${percent}%, transparent)`;
const NEUTRAL_FILL = "rgba(255,255,255,0.03)";
const NEUTRAL_LINE = "rgba(255,255,255,0.06)";

const SECTION_TITLE = "text-[var(--ink-muted)] text-[12px] font-semibold uppercase tracking-wider";
const FIELD_LABEL = "text-[12px] text-[var(--ink-dim)] uppercase tracking-widest block mb-1";
const NUMBER_FIELD = "rounded px-2 py-1 text-[12px] font-mono outline-none bg-black/30 text-[var(--ink-primary)] border";
const PILL = "text-[12px] px-2 py-0.5 rounded-full font-semibold";

/** Etiqueta enlazada por id: los controles no heredan el espaciado ni las mayúsculas de la etiqueta. */
function Field({ label, className = "", children }: { label: ReactNode; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={FIELD_LABEL}>{label}</label>
      {children(id)}
    </div>
  );
}

export function InverseDesignConfigModal({
  isOpen,
  onClose,
  onConfirm,
  initialParams,
  availableColumns,
}: InverseDesignConfigModalProps) {
  const t = useT();
  const titleId = useId();
  const [targetSpecs, setTargetSpecs] = useState<Record<string, number>>({});
  const [targetWeights, setTargetWeights] = useState<Record<string, number>>({});

  const [locksOpen, setLocksOpen] = useState(false);
  const [lockedFeatures, setLockedFeatures] = useState<Record<string, number>>({});

  const [boundsOpen, setBoundsOpen] = useState(false);
  const [featureBounds, setFeatureBounds] = useState<Record<string, { min?: number; max?: number }>>({});

  const [constraintsOpen, setConstraintsOpen] = useState(false);
  const [constraints, setConstraints] = useState<LinearConstraint[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newConstraint, setNewConstraint] = useState<Omit<LinearConstraint, "id">>({
    label: "", lhs: [{ col: "", coeff: 1 }], op: "lt",
    rhs: [{ col: "", coeff: 1 }], rhs_const: 0, penalty: 10, enabled: true,
  });

  // Hyperparameters
  const [nSteps, setNSteps] = useState(200);
  const [lr, setLr] = useState(0.05);
  const [optimizer, setOptimizer] = useState<"adam" | "lbfgs">("adam");
  const [nStarts, setNStarts] = useState(3);
  const [earlyStop, setEarlyStop] = useState(true);
  const [patience, setPatience] = useState(20);
  const [constraintMethod, setConstraintMethod] = useState<"augmented_lagrangian" | "penalty">("augmented_lagrangian");

  useEffect(() => {
    if (isOpen) {
      setTargetSpecs((initialParams.desired_outputs as Record<string, number>) || {});
      setTargetWeights((initialParams.output_weights as Record<string, number>) || {});
      setLockedFeatures((initialParams.feature_lock as Record<string, number>) || {});

      const bounds = (initialParams.bounds as Record<string, [number, number]>) || {};
      const parsedBounds: Record<string, { min?: number; max?: number }> = {};
      Object.entries(bounds).forEach(([col, [min, max]]) => {
        parsedBounds[col] = {
          min: min <= -1e8 ? undefined : min,
          max: max >= 1e8 ? undefined : max,
        };
      });
      setFeatureBounds(parsedBounds);

      // Reconstruct constraints
      const rawC = (initialParams.constraints as RawConstraint[]) || [];
      const parsedC: LinearConstraint[] = rawC.map(c => ({
        id: Math.random().toString(36).slice(2),
        label: c.label || "",
        lhs: Object.entries(c.lhs || {}).map(([col, coeff]) => ({ col, coeff: coeff as number })),
        op: c.op || "lt",
        rhs: Object.entries(c.rhs || {}).map(([col, coeff]) => ({ col, coeff: coeff as number })),
        rhs_const: c.rhs_const || 0,
        penalty: c.penalty || 10,
        enabled: true,
      }));
      setConstraints(parsedC);

      setNSteps(Number(initialParams.n_steps ?? 200));
      setLr(Number(initialParams.lr ?? 0.05));
      setOptimizer((initialParams.optimizer as "adam" | "lbfgs") ?? "adam");
      setNStarts(Number(initialParams.n_starts ?? 3));
      setEarlyStop(Boolean(initialParams.early_stopping ?? true));
      setPatience(Number(initialParams.patience ?? 20));
      setConstraintMethod((initialParams.constraint_method as "augmented_lagrangian" | "penalty") ?? "augmented_lagrangian");
    }
  }, [isOpen, initialParams]);

  const handleSave = () => {
    const activeConstraints = constraints
      .filter((c) => c.enabled)
      .map((c) => ({
        lhs: Object.fromEntries(c.lhs.filter((term) => term.col).map((term) => [term.col, term.coeff])),
        op: c.op,
        rhs: Object.fromEntries(c.rhs.filter((term) => term.col).map((term) => [term.col, term.coeff])),
        rhs_const: c.rhs_const,
        penalty: c.penalty,
        label: c.label,
      }));

    const activeBounds: Record<string, [number, number]> = {};
    Object.entries(featureBounds).forEach(([col, { min, max }]) => {
      if (min !== undefined && max !== undefined) activeBounds[col] = [min, max];
      else if (min !== undefined) activeBounds[col] = [min, 1e9];
      else if (max !== undefined) activeBounds[col] = [-1e9, max];
    });

    onConfirm({
      desired_outputs: targetSpecs,
      output_weights: Object.keys(targetWeights).length > 0 ? targetWeights : undefined,
      feature_lock: Object.keys(lockedFeatures).length > 0 ? lockedFeatures : undefined,
      bounds: Object.keys(activeBounds).length > 0 ? activeBounds : undefined,
      constraints: activeConstraints.length > 0 ? activeConstraints : undefined,
      n_steps: nSteps,
      lr,
      optimizer,
      n_starts: nStarts,
      early_stopping: earlyStop,
      patience,
      constraint_method: constraintMethod,
    });
    onClose();
  };

  if (!isOpen) return null;

  const m = (key: string, vars?: Record<string, string | number>) => t(`pipeline.modals.inverseDesign.${key}`, vars);
  const fieldBase = "w-full bg-[var(--surface-0)] border border-white/10 rounded-md px-3 py-2 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)]";
  const selectClass = fieldBase;
  const inputClass = fieldBase;
  const iconButton = "text-[var(--ink-dim)] hover:text-[var(--error)]";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6" style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-2xl bg-[var(--surface-2)] rounded-xl shadow-2xl flex flex-col overflow-hidden border border-white/10 animate-in fade-in zoom-in-95 duration-200"
        style={{ maxHeight: "calc(100vh - 2rem)" }}
      >
        <div className="flex items-center justify-between p-4 border-b border-white/5 bg-[var(--surface-2)]">
          <div className="flex items-center gap-2">
            <Target size={16} className="text-[var(--cyan)]" aria-hidden="true" />
            <h2 id={titleId} className="text-[14px] font-semibold text-[var(--cyan)] tracking-widest uppercase">{m("title")}</h2>
          </div>
          <button onClick={onClose} aria-label={m("close")} className="p-1 hover:bg-white/10 rounded-lg text-[var(--ink-muted)] transition-colors">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 custom-scrollbar bg-[var(--surface-1)] space-y-6">

          {/* Target outputs */}
          <div>
            <p className={`${SECTION_TITLE} mb-3`}>{m("outputTargets")}</p>
            {availableColumns.length === 0 ? (
              <p className="text-[var(--ink-dim)] text-[12px] italic">{m("noNumericColumns")}</p>
            ) : (
              <div className="space-y-2">
                {availableColumns.map((col) => {
                  const isEnabled = targetSpecs[col] !== undefined;
                  const val = targetSpecs[col] ?? 0;
                  const weight = targetWeights[col] ?? 1.0;
                  return (
                    <div key={col} className="rounded-xl p-3 transition-colors" style={{ background: isEnabled ? tint("cyan", 6) : NEUTRAL_FILL, border: `1px solid ${isEnabled ? tint("cyan", 18) : NEUTRAL_LINE}` }}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[12px] font-semibold truncate" style={{ color: isEnabled ? "var(--ink-primary)" : "var(--ink-dim)", maxWidth: 200 }} title={col}>{col}</span>
                        <button
                          aria-pressed={isEnabled}
                          title={col}
                          onClick={() => {
                            if (isEnabled) {
                              const ns = { ...targetSpecs }; delete ns[col]; setTargetSpecs(ns);
                              const nw = { ...targetWeights }; delete nw[col]; setTargetWeights(nw);
                            } else {
                              setTargetSpecs(p => ({ ...p, [col]: 0 }));
                            }
                          }}
                          className={PILL}
                          style={{ background: isEnabled ? tint("cyan", 18) : NEUTRAL_LINE, color: isEnabled ? "var(--cyan)" : "var(--ink-dim)" }}
                        >
                          {isEnabled ? m("on") : m("off")}
                        </button>
                      </div>
                      {isEnabled && (
                        <div className="flex gap-4 items-end mt-2">
                          <Field className="flex-1" label={m("targetValue")}>
                            {(id) => (
                              <input
                                id={id} type="number" step="any" value={val}
                                onChange={(e) => setTargetSpecs(p => ({ ...p, [col]: parseFloat(e.target.value) || 0 }))}
                                className={inputClass} style={{ borderColor: tint("cyan", 20) }}
                              />
                            )}
                          </Field>
                          <Field className="flex-1" label={<>{m("weight")} <span className="opacity-70 lowercase">{`(${weight.toFixed(1)}x)`}</span></>}>
                            {(id) => (
                              <input
                                id={id} type="range" min={0.1} max={5} step={0.1} value={weight}
                                onChange={(e) => setTargetWeights(p => ({ ...p, [col]: parseFloat(e.target.value) || 1 }))}
                                className="w-full h-8 cursor-pointer" style={{ accentColor: "var(--electric)" }}
                              />
                            )}
                          </Field>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Locked features */}
          <div>
            <button onClick={() => setLocksOpen(v => !v)} aria-expanded={locksOpen} className="flex items-center gap-2 w-full mb-2 text-[var(--ink-dim)] hover:text-[var(--ink-muted)] transition-colors">
              {locksOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span className={SECTION_TITLE}>{m("lockedFeatures")}</span>
              {Object.keys(lockedFeatures).length > 0 && (
                <span className={`ml-auto ${PILL}`} style={{ background: tint("warning", 15), color: "var(--warning)" }}>{Object.keys(lockedFeatures).length}</span>
              )}
            </button>
            {locksOpen && (
              <div className="flex flex-col gap-1">
                {availableColumns.map((col) => {
                  const locked = lockedFeatures[col] !== undefined;
                  const lockVal = lockedFeatures[col] ?? 0;
                  return (
                    <div key={col} className="flex items-center gap-2 rounded-lg px-2 py-1" style={{ background: locked ? tint("warning", 6) : "transparent", border: `1px solid ${locked ? tint("warning", 20) : "transparent"}` }}>
                      <button
                        aria-label={m(locked ? "unlockFeature" : "lockFeature", { column: col })}
                        onClick={() => {
                          if (locked) { const next = { ...lockedFeatures }; delete next[col]; setLockedFeatures(next); }
                          else { setLockedFeatures(p => ({ ...p, [col]: 0 })); }
                        }}
                        className="shrink-0 transition-colors" style={{ color: locked ? "var(--warning)" : "var(--ink-dim)" }}
                      >
                        {locked ? <Lock size={12} /> : <Unlock size={12} />}
                      </button>
                      <span className="flex-1 text-[12px] truncate" style={{ color: locked ? "var(--ink-primary)" : "var(--ink-dim)" }} title={col}>{col}</span>
                      {locked && (
                        <input
                          type="number" step="any" value={lockVal}
                          aria-label={m("lockedValue", { column: col })}
                          onChange={(e) => setLockedFeatures(p => ({ ...p, [col]: parseFloat(e.target.value) || 0 }))}
                          className={`w-24 ${NUMBER_FIELD}`} style={{ borderColor: tint("warning", 20) }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bounds */}
          <div>
            <button onClick={() => setBoundsOpen(v => !v)} aria-expanded={boundsOpen} className="flex items-center gap-2 w-full mb-2 text-[var(--ink-dim)] hover:text-[var(--ink-muted)] transition-colors">
              {boundsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span className={SECTION_TITLE}>{m("featureBounds")}</span>
              {Object.keys(featureBounds).length > 0 && (
                <span className={`ml-auto ${PILL}`} style={{ background: tint("electric", 15), color: "var(--electric)" }}>{Object.keys(featureBounds).length}</span>
              )}
            </button>
            {boundsOpen && (
              <div className="flex flex-col gap-2">
                <p className="text-[var(--ink-dim)] text-[12px] px-0.5 mb-1">{m("boundsHint")}</p>
                {availableColumns.map((col) => {
                  const b = featureBounds[col] ?? {};
                  const hasAny = b.min !== undefined || b.max !== undefined;
                  const setBound = (side: "min" | "max", raw: string) => {
                    const v = raw === "" ? undefined : parseFloat(raw);
                    setFeatureBounds(p => { const next = { ...p, [col]: { ...p[col], [side]: v } }; if (next[col].min === undefined && next[col].max === undefined) delete next[col]; return next; });
                  };
                  return (
                    <div key={col} className="flex items-center gap-2 rounded-lg px-2 py-1" style={{ background: hasAny ? tint("electric", 6) : "rgba(255,255,255,0.02)", border: `1px solid ${hasAny ? tint("electric", 20) : "rgba(255,255,255,0.05)"}` }}>
                      <span className="text-[12px] truncate flex-1" style={{ color: hasAny ? "var(--ink-primary)" : "var(--ink-dim)" }}>{col}</span>
                      <input
                        type="number" placeholder={m("min")} aria-label={m("minOf", { column: col })} value={b.min ?? ""}
                        onChange={(e) => setBound("min", e.target.value)}
                        className={`w-20 ${NUMBER_FIELD} text-right`} style={{ borderColor: tint("electric", 20) }}
                        step="any"
                      />
                      <span className="text-[var(--ink-dim)] text-[12px]" aria-hidden="true">–</span>
                      <input
                        type="number" placeholder={m("max")} aria-label={m("maxOf", { column: col })} value={b.max ?? ""}
                        onChange={(e) => setBound("max", e.target.value)}
                        className={`w-20 ${NUMBER_FIELD} text-right`} style={{ borderColor: tint("electric", 20) }}
                        step="any"
                      />
                      {hasAny && (
                        <button aria-label={m("removeBounds", { column: col })} onClick={() => setFeatureBounds(p => { const next = { ...p }; delete next[col]; return next; })} className={`${iconButton} ml-1`}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Physical Constraints */}
          <div>
            <button onClick={() => setConstraintsOpen(v => !v)} aria-expanded={constraintsOpen} className="flex items-center gap-2 w-full mb-2 text-[var(--ink-dim)] hover:text-[var(--ink-muted)] transition-colors">
              {constraintsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span className={SECTION_TITLE}>{m("physicalConstraints")}</span>
              {constraints.filter(c => c.enabled).length > 0 && (
                <span className={`ml-auto ${PILL}`} style={{ background: tint("error", 12), color: "var(--error)" }}>{constraints.filter(c => c.enabled).length}</span>
              )}
            </button>
            {constraintsOpen && (
              <div className="flex flex-col gap-2">
                {constraints.map((c) => (
                  <div key={c.id} className="rounded-xl p-3" style={{ background: c.enabled ? tint("error", 5) : "rgba(255,255,255,0.02)", border: `1px solid ${c.enabled ? tint("error", 18) : NEUTRAL_LINE}` }}>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className="text-[12px] font-semibold leading-snug flex-1" style={{ color: c.enabled ? "var(--error)" : "var(--ink-dim)" }}>
                        {c.label || (
                          <span className="italic text-[var(--ink-dim)]">
                            {c.lhs.filter((term) => term.col).map((term) => `${term.coeff !== 1 ? term.coeff + "×" : ""}${term.col}`).join(" + ")}
                            {" "}{c.op === "lt" ? "<" : ">"}{" "}
                            {c.rhs.filter((term) => term.col).map((term) => `${term.coeff !== 1 ? term.coeff + "×" : ""}${term.col}`).join(" + ")}
                            {c.rhs_const !== 0 ? ` + ${c.rhs_const}` : ""}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button aria-pressed={c.enabled} onClick={() => setConstraints(p => p.map(x => x.id === c.id ? { ...x, enabled: !x.enabled } : x))} className={`${PILL} rounded`} style={{ background: c.enabled ? tint("error", 15) : NEUTRAL_LINE, color: c.enabled ? "var(--error)" : "var(--ink-dim)" }}>
                          {c.enabled ? m("on") : m("off")}
                        </button>
                        <button aria-label={m("removeConstraint")} onClick={() => setConstraints(p => p.filter(x => x.id !== c.id))} className={iconButton}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    {c.enabled && (
                      <div className="flex items-center gap-2 mt-2">
                        <span className="text-[var(--ink-dim)] text-[12px] shrink-0">{m("penalty")}</span>
                        <input type="range" aria-label={m("penalty")} min={1} max={200} step={1} value={c.penalty} onChange={(e) => setConstraints(p => p.map(x => x.id === c.id ? { ...x, penalty: Number(e.target.value) } : x))} className="flex-1 h-1 rounded cursor-pointer" style={{ accentColor: "var(--error)" }} />
                        <span className="text-[var(--ink-muted)] text-[12px] w-8 text-right font-mono">{c.penalty}</span>
                      </div>
                    )}
                  </div>
                ))}

                {showAddForm ? (
                  <div className="rounded-xl p-3 flex flex-col gap-2 bg-white/5 border border-white/10 mt-1">
                    <input type="text" placeholder={m("shortDescription")} aria-label={m("shortDescription")} value={newConstraint.label} onChange={e => setNewConstraint({ ...newConstraint, label: e.target.value })} className={inputClass + " mb-1"} />
                    {(["lhs", "rhs"] as const).map((side) => (
                      <div key={side} className="flex flex-col gap-2">
                        {side === "rhs" && (
                          <div className="flex justify-center my-1">
                            <select value={newConstraint.op} aria-label={m("operator")} onChange={(e) => setNewConstraint({ ...newConstraint, op: e.target.value as "lt" | "gt" })} className="bg-black/40 text-[var(--ink-muted)] border-none outline-none text-[12px] font-semibold rounded px-2 py-1">
                              <option value="lt">{m("lessThan")}</option>
                              <option value="gt">{m("greaterThan")}</option>
                            </select>
                          </div>
                        )}
                        <div className="text-[12px] text-[var(--ink-muted)]">{m(side === "lhs" ? "leftSide" : "rightSide")}</div>
                        {newConstraint[side].map((term, idx) => (
                          <div key={idx} className="flex items-center gap-1">
                            <input type="number" step="any" value={term.coeff} aria-label={m("coefficient")} onChange={(e) => { const neo = [...newConstraint[side]]; neo[idx].coeff = parseFloat(e.target.value) || 0; setNewConstraint({ ...newConstraint, [side]: neo }); }} className={inputClass + " w-16 px-1 py-1"} />
                            <span className="text-[var(--ink-muted)] text-[12px]" aria-hidden="true">×</span>
                            <select value={term.col} aria-label={m("feature")} onChange={(e) => { const neo = [...newConstraint[side]]; neo[idx].col = e.target.value; setNewConstraint({ ...newConstraint, [side]: neo }); }} className={selectClass + " flex-1 py-1 px-1"}>
                              <option value="">{m("feature")}</option>
                              {availableColumns.map(col => <option key={col} value={col}>{col}</option>)}
                            </select>
                            <button aria-label={m("removeTerm")} onClick={() => { const neo = newConstraint[side].filter((_, i) => i !== idx); setNewConstraint({ ...newConstraint, [side]: neo }); }} className={`p-1 ${iconButton}`}><Trash2 size={12} /></button>
                          </div>
                        ))}
                        <button onClick={() => setNewConstraint({ ...newConstraint, [side]: [...newConstraint[side], { col: "", coeff: 1 }] })} className="text-[12px] text-[var(--cyan)] self-start py-1 font-semibold">{m("addTerm")}</button>
                      </div>
                    ))}

                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[var(--ink-muted)] text-[12px]">{m("constant")}</span>
                      <input type="number" step="any" aria-label={m("constant")} value={newConstraint.rhs_const} onChange={e => setNewConstraint({ ...newConstraint, rhs_const: parseFloat(e.target.value) || 0 })} className={inputClass + " w-20 px-1 py-1 text-right"} />
                    </div>

                    <div className="flex items-center justify-end gap-2 mt-3 pt-2 border-t border-white/5">
                      <button onClick={() => setShowAddForm(false)} className="text-[12px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] px-2 py-1">{m("cancel")}</button>
                      <button onClick={() => { setConstraints([...constraints, { ...newConstraint, id: Math.random().toString() }]); setShowAddForm(false); setNewConstraint({ label: "", lhs: [{ col: "", coeff: 1 }], op: "lt", rhs: [{ col: "", coeff: 1 }], rhs_const: 0, penalty: 10, enabled: true }); }} disabled={newConstraint.lhs.every(term => !term.col) && newConstraint.rhs.every(term => !term.col)} className="text-[12px] font-semibold text-[var(--error)] px-3 py-1 rounded disabled:opacity-50" style={{ background: tint("error", 20) }}>{m("saveConstraint")}</button>
                    </div>
                  </div>
                ) : (
                  <button onClick={() => setShowAddForm(true)} className="flex items-center justify-center gap-1 py-2 mt-1 rounded-lg border border-dashed border-white/10 text-[var(--ink-dim)] hover:text-[var(--ink-muted)] hover:bg-white/5 transition-colors text-[12px] font-semibold w-full">
                    {m("addConstraint")}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="h-px bg-white/5 w-full my-2"></div>

          {/* Hyperparameters */}
          <div>
            <p className={`${SECTION_TITLE} mb-3`}>{m("hyperparameters")}</p>
            <div className="grid grid-cols-2 gap-4">
              <Field label={m("optimizer")}>
                {(id) => (
                  <select id={id} value={optimizer} onChange={(e) => setOptimizer(e.target.value as "adam" | "lbfgs")} className={selectClass}>
                    <option value="adam">{m("adam")}</option>
                    <option value="lbfgs">{m("lbfgs")}</option>
                  </select>
                )}
              </Field>
              <Field label={m("constraintMethod")}>
                {(id) => (
                  <select id={id} value={constraintMethod} onChange={(e) => setConstraintMethod(e.target.value as "augmented_lagrangian" | "penalty")} className={selectClass}>
                    <option value="augmented_lagrangian">{m("augmentedLagrangian")}</option>
                    <option value="penalty">{m("quadraticPenalty")}</option>
                  </select>
                )}
              </Field>
              <Field label={m("maxSteps")}>
                {(id) => <input id={id} type="number" value={nSteps} onChange={e => setNSteps(parseInt(e.target.value))} className={inputClass} />}
              </Field>
              <Field label={m("learningRate")}>
                {(id) => <input id={id} type="number" step="any" value={lr} onChange={e => setLr(parseFloat(e.target.value))} className={inputClass} />}
              </Field>
              <Field className="col-span-2" label={<span className="flex items-center justify-between"><span>{m("multiStart", { count: nStarts })}</span><span className="normal-case opacity-70">{m("multiStartHint")}</span></span>}>
                {(id) => <input id={id} type="range" min={1} max={10} step={1} value={nStarts} onChange={e => setNStarts(parseInt(e.target.value))} className="w-full h-1" style={{ accentColor: "var(--cyan)" }} />}
              </Field>
            </div>
          </div>
        </div>

        <div className="shrink-0 p-4 border-t border-white/5 bg-[var(--surface-2)] flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 rounded-md text-[12px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-white/5 transition-colors">
            {m("cancel")}
          </button>
          <button onClick={handleSave} className="px-5 py-2 rounded-md text-[12px] font-semibold text-[var(--surface-0)] bg-[var(--cyan)] hover:opacity-90 transition-opacity">
            {m("save")}
          </button>
        </div>
      </div>
    </div>
  );
}
