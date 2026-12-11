"use client";

// RefSlots (CV-3; CV-0-CONTRATO-VISUAL §3.6 y §6.3) — campos de selección del panel de operación.
//
// Un campo por *slot* del comando (`x-cad.slots`): se pulsa y se elige en el visor (borde
// `--electric` mientras espera clics). Cada entidad elegida es una fila con su tipo legible, su
// estado (✓ conservada · triángulo por revisar · enlace roto perdida: icono + texto, nunca sólo
// color) y «Quitar». Una referencia perdida ofrece «Volver a elegir» (el siguiente clic la
// sustituye; la operación no se borra) y una aproximada «Aceptar así» / «Volver a elegir». El
// selector textual o los números de la huella quedan en «Detalle avanzado»: ninguna operación
// exige escribir un selector.

import { useT } from "@/lib/i18n";
import type { CadStep } from "@/lib/cadGenerators";
import { deltaParts, describeRef, refsAt, rowFor, type CadRefRow, type SlotLike } from "@/lib/cadRefs";
import { CadIcon } from "./CadIcon";
import { MONO, focusRing, iconButton, secondaryButton, tOrNull } from "./shellUi";

export interface RefSlot extends SlotLike {
  label_key?: string;
}

export interface RefSlotsProps {
  step: CadStep;
  slots: readonly RefSlot[];
  rows: readonly CadRefRow[];
  /** Slot activo (esperando clics) y, con «Volver a elegir», la posición que se sustituye. */
  active: { field: string; replaceIndex: number | null } | null;
  loading: boolean;
  readOnly: boolean;
  onActivate: (slot: RefSlot, replaceIndex: number | null) => void;
  onRemove: (field: string, index: number) => void;
  onAcceptApprox: (field: string, index: number, row: CadRefRow) => void;
  /** Sólido objetivo (paso detrás de un script de varios sólidos). */
  solid?: { set: boolean; onActivate: () => void; onClear: () => void; active: boolean } | null;
}

const statusIcon = { coincide: "check", aproximada: "warning", perdida: "link-broken" } as const;
const statusColor = { coincide: "var(--success)", aproximada: "var(--warning)", perdida: "var(--error)" } as const;

export function RefSlots({ step, slots, rows, active, loading, readOnly, onActivate, onRemove, onAcceptApprox, solid }: RefSlotsProps) {
  const t = useT();
  return (
    <div className="flex flex-col" style={{ gap: 14, padding: "14px 14px 0" }}>
      {slots.map((slot) => {
        const refs = refsAt(step, slot.field);
        const isActive = active?.field === slot.field;
        const lost = refs.some((_, i) => rowFor(rows, step.step_id, slot.field, i)?.status === "perdida");
        const label = tOrNull(t, slot.label_key) ?? slot.field;
        const border = lost ? "var(--error)" : isActive ? "var(--electric)" : "var(--border-strong)";
        return (
          <div key={slot.field} className="flex flex-col" style={{ gap: 6 }}>
            <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>{label}</span>
            <div
              role="group"
              aria-label={label}
              className="flex flex-col"
              style={{ padding: 8, gap: 6, border: `1.5px solid ${border}`, borderRadius: "var(--radius-control)", background: "var(--surface-0)" }}
            >
              {refs.length === 0 ? (
                <span style={{ fontSize: "12px", color: "var(--ink-dim)" }}>{t("cad.refs.empty")}</span>
              ) : null}
              {refs.map((ref, i) => {
                const row = rowFor(rows, step.step_id, slot.field, i);
                const desc = describeRef(ref);
                const what = tOrNull(t, desc.key) ?? t(`cad.refs.kind.${"fp" in ref ? ref.fp.kind : "face"}`);
                const status = row?.status ?? null;
                const parts = row ? deltaParts(row) : null;
                const diff = parts
                  ? [parts.moved ? t("cad.refs.moved", { mm: parts.moved }) : null, parts.radius ? t("cad.refs.radius", { pct: parts.radius }) : null, parts.size ? t("cad.refs.size", { pct: parts.size }) : null]
                      .filter(Boolean).join(", ") || t("cad.refs.unchanged")
                  : "";
                const replacing = isActive && active?.replaceIndex === i;
                return (
                  <div key={i} className="flex flex-col" style={{ gap: 4 }}>
                    <div className="flex items-center" style={{ gap: 6, fontSize: "12px", color: "var(--ink-primary)" }}>
                      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, flex: "none", background: status === "perdida" ? "var(--error)" : "var(--electric)" }} />
                      <span className="min-w-0 flex-1 truncate">
                        {status === "perdida" ? t("cad.refs.lostRow", { what }) : what}
                        {desc.detail ? <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-dim)", marginLeft: 6 }}>{desc.detail}</span> : null}
                      </span>
                      {status ? (
                        <span className="inline-flex shrink-0 items-center" style={{ gap: 3, color: statusColor[status], fontSize: "11px" }} title={status === "aproximada" ? diff : undefined}>
                          <span role="img" aria-label={t(status === "perdida" ? "cad.refs.state.perdidaLabel" : `cad.refs.state.${status}`)} className="inline-flex">
                            <CadIcon name={statusIcon[status]} />
                          </span>
                          {status === "perdida" ? t("cad.refs.state.perdida") : null}
                        </span>
                      ) : null}
                      {!readOnly ? (
                        <button type="button" onClick={() => onRemove(slot.field, i)} aria-label={t("cad.refs.remove", { what })} title={t("cad.refs.remove", { what })} className={`hover:bg-[var(--surface-3)] ${focusRing}`} style={{ ...iconButton, width: 20, height: 20 }}>
                          <CadIcon name="cancel" />
                        </button>
                      ) : null}
                    </div>
                    {status === "perdida" || status === "aproximada" ? (
                      <div className="flex flex-col" style={{ gap: 6, padding: "8px 10px", borderRadius: "var(--radius-control)", background: "var(--warning-bg)", border: "1px solid var(--warning-border)", fontSize: "12px", color: "var(--warning-ink)" }}>
                        <span>
                          {status === "perdida" ? t("cad.refs.lostBox", { what: what.toLowerCase() }) : t("cad.refs.approxBox", { diff })}
                          {row?.ambigua ? ` ${t("cad.refs.approxAmbiguous")}` : ""}
                        </span>
                        {!readOnly ? (
                          <div className="flex" style={{ gap: 6 }}>
                            {status === "aproximada" && row?.candidate ? (
                              <button type="button" onClick={() => onAcceptApprox(slot.field, i, row)} className={focusRing} style={{ ...secondaryButton(), height: 26, padding: "0 10px" }}>
                                {t("cad.refs.acceptAsIs")}
                              </button>
                            ) : null}
                            <button type="button" onClick={() => onActivate(slot, i)} aria-pressed={replacing} className={focusRing} style={{ ...secondaryButton(), height: 26, padding: "0 10px", ...(replacing ? { borderColor: "var(--electric)" } : {}) }}>
                              <CadIcon name="repick" style={{ marginRight: 4 }} />
                              {t("cad.refs.repick")}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    <details style={{ fontSize: "11px", color: "var(--ink-dim)" }}>
                      <summary style={{ cursor: "pointer" }}>{t("cad.refs.advanced")}</summary>
                      <code style={{ fontFamily: MONO, wordBreak: "break-all" }}>{desc.selector ?? JSON.stringify("fp" in ref ? { ...ref.fp, state: undefined } : ref)}</code>
                    </details>
                  </div>
                );
              })}
              {!readOnly ? (
                <button
                  type="button"
                  onClick={() => onActivate(slot, null)}
                  aria-pressed={isActive && active?.replaceIndex === null}
                  className={`self-start ${focusRing}`}
                  style={{ ...secondaryButton(), height: 26, padding: "0 10px", ...(isActive ? { borderColor: "var(--electric)", color: "var(--ink-primary)" } : {}) }}
                >
                  <CadIcon name="select-other" style={{ marginRight: 4 }} />
                  {isActive ? (loading ? t("cad.refs.loading") : t("cad.refs.picking")) : t("cad.refs.pick")}
                </button>
              ) : null}
            </div>
            {isActive && (slot.max ?? 1) > 1 ? <span style={{ fontSize: "11.5px", color: "var(--ink-dim)" }}>{t("cad.refs.addMore")}</span> : null}
          </div>
        );
      })}
      {solid ? (
        <div className="flex flex-col" style={{ gap: 6 }}>
          <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>{t("cad.slots.solid")}</span>
          <div className="flex items-center" style={{ gap: 6, padding: 8, border: `1.5px solid ${solid.active ? "var(--electric)" : "var(--border-strong)"}`, borderRadius: "var(--radius-control)", background: "var(--surface-0)", fontSize: "12px" }}>
            <span className="min-w-0 flex-1" style={{ color: solid.set ? "var(--ink-primary)" : "var(--ink-dim)" }}>
              {solid.set ? t("cad.refs.solidSet") : t("cad.refs.solidHelp")}
            </span>
            {!readOnly ? (
              <>
                <button type="button" onClick={solid.onActivate} aria-pressed={solid.active} className={focusRing} style={{ ...secondaryButton(), height: 26, padding: "0 10px" }}>
                  {solid.active ? t("cad.refs.picking") : t("cad.refs.pick")}
                </button>
                {solid.set ? (
                  <button type="button" onClick={solid.onClear} aria-label={t("cad.refs.remove", { what: t("cad.slots.solid") })} className={`hover:bg-[var(--surface-3)] ${focusRing}`} style={{ ...iconButton, width: 20, height: 20 }}>
                    <CadIcon name="cancel" />
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
