"use client";

// Diálogo «Importar ReqIF» de la autoría (fase 24, 24-17, SYS-62, D-490, D-491, D-492).
//
// - Tres etapas en un solo diálogo: fichero → propuesta → resultado (más la confirmación de las retiradas
//   antes de aplicar). La comparación es contra el borrador del SERVIDOR: con cambios sin guardar el
//   diálogo lo dice y ofrece «Guardar borrador» (el guardado de AuthoringView) antes de analizar.
// - La propuesta la decide `unreadableReqifProposal`: una respuesta que no se puede leer entera nunca se
//   pinta como propuesta parcial. `sugerencias_truncadas` sale ANTES de los grupos (D-24-06-3).
// - D-491: un conflicto ofrece exactamente dos opciones para el requisito ENTERO (conservar local o adoptar
//   externo), ninguna marcada; no hay control que mezcle campos de las dos versiones. D-490: una
//   sugerencia ofrece confirmar (con su candidato y cómo se emparejó), crear o omitir, ninguna marcada;
//   confirmar pide siempre la misma elección de dos vías por si los contenidos difieren (el cliente no
//   lo puede saber: la sugerencia no trae el requisito local, sólo `local_id` y `ratio`). D-492: una
//   retirada propuesta sale desmarcada y sólo se retira si se marca y se confirma en la etapa de
//   confirmación, que la lista por id.
// - Las decisiones viven en un registro por `clave`; una clave ausente es la decisión por defecto del
//   servidor. El cuerpo de `applyReqifImport`, lo pendiente y lo inválido salen de `reqifDecisionState`
//   (hashes y revisión de la propuesta, nunca autor: T-24-67, T-24-68). La interfaz nunca envía
//   `rechazar_sugerencia`: ofrece `omitir`.
// - Un 409 (propuesta desfasada o borrador cambiado) o un 404 de la copia ofrece «Analizar de nuevo» con
//   el mismo fichero; los rechazos por item del 422 se marcan en su requisito. Cerrar antes de aplicar
//   descarta la propuesta (no se escribió nada); tras aplicar, cerrar recarga el borrador del servidor.
// - Textos, nombres y atributos del fichero son datos no confiables: sólo nodos de texto de React, nunca
//   HTML, y la referencia de un objeto incrustado nunca se convierte en enlace (T-24-65).

import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useT, type Translate } from "@/lib/i18n";
import { applyReqifImport, previewReqifImport, type ReqifImportResult } from "@/lib/systems";
import { reqifDecisionState, ruleCopyKey, unreadableReqifProposal } from "@/lib/systemsModel";
import type {
  Finding,
  ReqifApplyResult,
  ReqifDecision,
  ReqifItem,
  ReqifItemClass,
  ReqifProposal,
  ReqifResolution,
  TipoRequisito11,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FOCUS_RING, SysButton, TONES } from "./ui";

const SANS = "var(--quasar-font-sans)";
const MONO = "var(--quasar-font-mono)";
/** Tope del texto de un requisito (`app.systems.spec.MAX_TEXT`). */
const REQ_TEXT_MAX = 2000;
/** Tipos de requisito (`TipoRequisito11`); uno nuevo es `funcional` salvo que se elija otro (A6). */
const REQ_TYPES: readonly TipoRequisito11[] = ["funcional", "rendimiento", "interfaz", "restriccion", "calidad"];
const DEFAULT_TYPE: TipoRequisito11 = "funcional";
/** Campos comparados (`reqif_import.CAMPOS_COMPARADOS`); los tres últimos sólo con un fichero de Studio. */
const COMPARED_FIELDS = ["texto", "metodo", "parent_id", "quantity", "kpp", "allocated_to"] as const;
/** Orden de los grupos de la propuesta: lo que exige decisión primero, lo informativo al final y plegado. */
const GROUP_ORDER: readonly ReqifItemClass[] = [
  "conflicto",
  "sugerencia",
  "retirada_propuesta",
  "nuevo",
  "solo_fuera",
  "solo_local",
  "sin_cambios",
];
const INFORMATIVE: ReadonlySet<ReqifItemClass> = new Set(["solo_local", "sin_cambios"]);
const TOO_LONG = "reqif_texto_demasiado_largo";
/** Rechazos al aplicar que sólo se arreglan analizando otra vez el fichero. */
const RESTART_RULES: ReadonlySet<string> = new Set(["reqif_propuesta_obsoleta", "borrador_conflicto", "reqif_copia_inexistente"]);

type Stage = "file" | "proposal" | "confirm" | "result";
type Problem = { message: string; details: string[]; restart: boolean };
type Decisions = Record<string, ReqifDecision>;

export interface ReqifImportDialogProps {
  open: boolean;
  /** Nombre de registro del sistema. */
  name: string;
  /** Versión base del borrador del servidor; `null` en un sistema sin versión publicada (`_new`). */
  baseVersion: string | null;
  /** El formulario tiene cambios que no están en el borrador del servidor (o aún no hay borrador). */
  hasUnsavedChanges: boolean;
  /** Guardado del borrador del servidor en curso. */
  savingDraft?: boolean;
  onSaveDraft: () => void;
  /** Tras aplicar, al cerrar: recarga el borrador del servidor. */
  onApplied: () => void;
  onClose: () => void;
  /** Texto de un requisito del formulario abierto (para enseñar el candidato de una sugerencia). */
  localRequirementText?: (id: string) => string | null;
}

/**
 * Registro de decisiones sin prototipo: una `clave` es un IDENTIFIER del fichero (no confiable) y
 * `__proto__` es un NCName válido; en un objeto literal no quedaría como clave propia.
 */
function withDecision(prev: Decisions, clave: string, decision: ReqifDecision | null): Decisions {
  const next = Object.assign(Object.create(null) as Decisions, prev);
  if (decision === null) delete next[clave];
  else next[clave] = decision;
  return next;
}

function emptyDecisions(): Decisions {
  return Object.create(null) as Decisions;
}

function decisionOf(decisions: Decisions, clave: string): ReqifDecision | undefined {
  return Object.prototype.hasOwnProperty.call(decisions, clave) ? decisions[clave] : undefined;
}

/** `clave` del item de un error del servidor (`clave` o `campo: "decisiones.<clave>"`). */
function findingKey(f: Finding): string | null {
  if (typeof f.clave === "string") return f.clave;
  return typeof f.campo === "string" && f.campo.startsWith("decisiones.") ? f.campo.slice("decisiones.".length) : null;
}

function ruleText(t: Translate, regla: string, mensaje: string): string {
  const key = ruleCopyKey(regla);
  return key ? t(key) : mensaje || regla;
}

function formatValue(t: Translate, v: unknown): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) return t("systems.reqifImport.empty");
  if (typeof v === "boolean") return v ? t("systems.reqifImport.yes") : t("systems.reqifImport.no");
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(", ");
  if (typeof v === "string" || typeof v === "number") return String(v);
  return JSON.stringify(v);
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

function externalText(item: ReqifItem): string {
  const e = item.externo;
  if (!e) return "";
  if (typeof e.texto === "string") return e.texto;
  const c = e.campos.texto;
  return typeof c === "string" ? c : "";
}

function localText(item: ReqifItem): string {
  const c = item.local?.campos.texto;
  return typeof c === "string" ? c : "";
}

const pct = (ratio: number | null | undefined) => (typeof ratio === "number" ? Math.round(ratio * 100) : 0);

// ── Estilos ──────────────────────────────────────────────────────────────────

const smallMuted: CSSProperties = { fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)", margin: 0 };
const textBlock: CSSProperties = {
  margin: 0,
  padding: "8px 10px",
  borderRadius: 8,
  background: "var(--surface-1)",
  border: "1px solid var(--sys-control-border)",
  fontSize: 13,
  lineHeight: 1.5,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  maxHeight: 160,
  overflowY: "auto",
};
const choiceRow: CSSProperties = { display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, lineHeight: 1.45, cursor: "pointer" };
const selectStyle: CSSProperties = {
  height: 32,
  borderRadius: 8,
  border: "1px solid var(--sys-control-border)",
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
  padding: "0 8px",
  fontSize: 13,
};

function Mono({ children }: { children: ReactNode }) {
  return <span style={{ fontFamily: MONO, fontSize: 12 }}>{children}</span>;
}

// ── Piezas de un item ────────────────────────────────────────────────────────

/** Local junto a externo, campo a campo, con los cambiados marcados. Sólo lectura (D-491). */
function FieldCompare({ t, item }: { t: Translate; item: ReqifItem }) {
  const local = item.local?.campos ?? {};
  const external = item.externo?.campos ?? {};
  const changed = new Set(item.campos_cambiados);
  const fields = COMPARED_FIELDS.filter((f) => f in local || f in external);
  const cell: CSSProperties = { padding: "6px 8px", verticalAlign: "top", borderTop: "1px solid var(--sys-divider)" };
  const valueCell = (v: unknown): ReactNode => (
    <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 140, overflowY: "auto" }}>{formatValue(t, v)}</div>
  );
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, lineHeight: 1.45, tableLayout: "fixed" }}>
      <thead>
        <tr style={{ textAlign: "left", color: "var(--ink-muted)", fontSize: 12 }}>
          <th style={{ ...cell, borderTop: "none", width: 150 }}>{t("systems.reqifImport.fieldHeader")}</th>
          <th style={{ ...cell, borderTop: "none" }}>{t("systems.reqifImport.localSide")}</th>
          <th style={{ ...cell, borderTop: "none" }}>{t("systems.reqifImport.externalSide")}</th>
        </tr>
      </thead>
      <tbody>
        {fields.map((f) => {
          const isChanged = changed.has(f);
          return (
            <tr key={f} style={{ background: isChanged ? TONES.warning.emphasis?.bg : undefined }}>
              <td style={cell}>
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span>{t(`systems.reqifImport.fields.${f}`)}</span>
                  {isChanged ? (
                    <span style={{ fontSize: 11, fontWeight: 600, color: TONES.warning.text }}>{t("systems.reqifImport.changedMark")}</span>
                  ) : null}
                </span>
              </td>
              <td style={cell}>{valueCell(local[f])}</td>
              <td style={cell}>{valueCell(external[f])}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Aviso de texto demasiado largo y la marca de truncar (sólo cuando la decisión adopta el texto). */
function TruncateTick({
  t,
  item,
  checked,
  disabled,
  onChange,
}: {
  t: Translate;
  item: ReqifItem;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  if (!item.bloqueos.includes(TOO_LONG)) return null;
  const len = externalText(item).length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <p style={{ ...smallMuted, color: TONES.warning.text }}>
        {t("systems.reqifImport.textTooLong", { len, max: REQ_TEXT_MAX, lost: Math.max(0, len - REQ_TEXT_MAX) })}
      </p>
      <label style={{ ...choiceRow, opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : "pointer" }}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className={FOCUS_RING}
        />
        <span>{t("systems.reqifImport.truncate", { max: REQ_TEXT_MAX })}</span>
      </label>
    </div>
  );
}

function TypeSelect({
  t,
  id,
  value,
  disabled,
  onChange,
}: {
  t: Translate;
  id: string;
  value: string;
  disabled: boolean;
  onChange: (v: TipoRequisito11) => void;
}) {
  return (
    <label htmlFor={id} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--ink-muted)" }}>
      {t("systems.reqifImport.type")}
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as TipoRequisito11)}
        className={FOCUS_RING}
        style={selectStyle}
      >
        {REQ_TYPES.map((tipo) => (
          <option key={tipo} value={tipo}>
            {t(`systems.form.fields.types.${tipo}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Radio({
  name,
  checked,
  disabled,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label style={{ ...choiceRow, opacity: disabled ? 0.5 : 1 }}>
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className={FOCUS_RING} />
      <span>{children}</span>
    </label>
  );
}

function crearDecision(tipo: TipoRequisito11 | undefined, truncar: boolean): ReqifDecision {
  const d: ReqifDecision = { decision: "crear" };
  if (tipo !== undefined && tipo !== DEFAULT_TYPE) d.tipo = tipo;
  if (truncar) d.truncar = true;
  return d;
}

function asType(v: string | undefined): TipoRequisito11 | undefined {
  return v !== undefined && (REQ_TYPES as readonly string[]).includes(v) ? (v as TipoRequisito11) : undefined;
}

type ItemProps = {
  t: Translate;
  uid: string;
  item: ReqifItem;
  decision: ReqifDecision | undefined;
  disabled: boolean;
  onDecide: (d: ReqifDecision | null) => void;
  localRequirementText?: (id: string) => string | null;
};

function NewBody({ t, uid, item, decision, disabled, onDecide }: ItemProps) {
  const current = decision ?? { decision: "crear" as const };
  const creating = current.decision !== "omitir";
  const tipo = asType(current.tipo) ?? DEFAULT_TYPE;
  const truncar = current.truncar === true;
  return (
    <>
      <p style={textBlock}>{externalText(item)}</p>
      <p style={smallMuted}>
        {t("systems.reqifImport.proposedId", { id: item.id_propuesto ?? "—" })}
      </p>
      <div className="flex flex-wrap items-center" style={{ gap: 16 }}>
        <label style={{ ...choiceRow, opacity: disabled ? 0.5 : 1 }}>
          <input
            type="checkbox"
            checked={creating}
            disabled={disabled}
            onChange={(e) => onDecide(e.target.checked ? crearDecision(tipo, truncar) : { decision: "omitir" })}
            className={FOCUS_RING}
          />
          <span>{t("systems.reqifImport.create")}</span>
        </label>
        <TypeSelect
          t={t}
          id={`${uid}-tipo`}
          value={tipo}
          disabled={disabled || !creating}
          onChange={(v) => onDecide(crearDecision(v, truncar))}
        />
      </div>
      <TruncateTick
        t={t}
        item={item}
        checked={truncar}
        disabled={disabled || !creating}
        onChange={(v) => onDecide(crearDecision(tipo, v))}
      />
    </>
  );
}

/** Cambiado sólo fuera (por defecto adoptar) o conflicto (sin elección): dos opciones para el requisito entero. */
function TwoWayBody({ t, uid, item, decision, disabled, onDecide }: ItemProps) {
  const chosen = decision?.decision ?? item.decision_por_defecto ?? undefined;
  const truncar = decision?.truncar === true;
  const estado = item.local?.estado ?? null;
  const choose = (name: ReqifResolution, keepTruncar: boolean) =>
    onDecide(name === "adoptar_externo" ? { decision: name, ...(keepTruncar ? { truncar: true } : {}) } : { decision: name });
  return (
    <>
      {estado ? (
        <p style={smallMuted}>{t("systems.reqifImport.localState", { estado: t(`systems.states.${estado}`) })}</p>
      ) : null}
      {estado === "retirado" ? <Notice tone="warn">{t("systems.reqifImport.localRetired")}</Notice> : null}
      <FieldCompare t={t} item={item} />
      <div role="radiogroup" aria-label={t("systems.reqifImport.wholeRequirement")} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <Radio name={`${uid}-dos`} checked={chosen === "conservar_local"} disabled={disabled} onChange={() => choose("conservar_local", false)}>
          {t("systems.reqifImport.keepLocal")}
        </Radio>
        <Radio name={`${uid}-dos`} checked={chosen === "adoptar_externo"} disabled={disabled} onChange={() => choose("adoptar_externo", truncar)}>
          {t("systems.reqifImport.adopt")}
        </Radio>
      </div>
      <p style={smallMuted}>{t("systems.reqifImport.wholeRequirement")}</p>
      <TruncateTick
        t={t}
        item={item}
        checked={truncar}
        disabled={disabled || chosen !== "adoptar_externo"}
        onChange={(v) => choose("adoptar_externo", v)}
      />
    </>
  );
}

function SuggestionBody({ t, uid, item, decision, disabled, onDecide, localRequirementText }: ItemProps) {
  const name = decision?.decision;
  const candidatos = item.coincidencia.candidatos;
  const byForeignId = item.coincidencia.via === "foreign_id";
  const truncar = decision?.truncar === true;
  const confirming = name === "confirmar_sugerencia";
  const creating = name === "crear";
  const adoptsText = creating || (confirming && decision?.resolucion === "adoptar_externo");
  const confirmWith = (candidato: string, resolucion: ReqifResolution | undefined, keepTruncar: boolean) => {
    const d: ReqifDecision = { decision: "confirmar_sugerencia", candidato };
    if (resolucion !== undefined) d.resolucion = resolucion;
    if (keepTruncar && resolucion === "adoptar_externo") d.truncar = true;
    onDecide(d);
  };
  return (
    <>
      <p style={textBlock}>{externalText(item)}</p>
      <div role="radiogroup" aria-label={t("systems.reqifImport.classes.sugerencia")} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {candidatos.map((c, i) => {
          const fid = byForeignId && i === 0;
          const text = localRequirementText ? localRequirementText(c.local_id) : null;
          return (
            <div key={c.local_id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <Radio
                name={`${uid}-sug`}
                checked={confirming && decision?.candidato === c.local_id}
                disabled={disabled}
                onChange={() => confirmWith(c.local_id, undefined, false)}
              >
                {t("systems.reqifImport.confirm", { id: c.local_id })}
              </Radio>
              <div style={{ marginLeft: 24, display: "flex", flexDirection: "column", gap: 4 }}>
                <p style={smallMuted}>
                  {fid
                    ? t("systems.reqifImport.matchForeignId", { ratio: pct(c.ratio) })
                    : t("systems.reqifImport.matchContent", { ratio: pct(c.ratio) })}{" "}
                  {fid ? null : c.jerarquia === true ? t("systems.reqifImport.hierarchyAgrees") : t("systems.reqifImport.hierarchyDiffers")}
                </p>
                {text !== null ? (
                  <>
                    <p style={smallMuted}>{t("systems.reqifImport.candidateText", { id: c.local_id })}</p>
                    <p style={textBlock}>{text}</p>
                  </>
                ) : (
                  <p style={smallMuted}>{t("systems.reqifImport.candidateNoText", { id: c.local_id })}</p>
                )}
              </div>
            </div>
          );
        })}
        <Radio name={`${uid}-sug`} checked={creating} disabled={disabled} onChange={() => onDecide(crearDecision(undefined, false))}>
          {t("systems.reqifImport.createNew")}
        </Radio>
        <Radio name={`${uid}-sug`} checked={name === "omitir"} disabled={disabled} onChange={() => onDecide({ decision: "omitir" })}>
          {t("systems.reqifImport.skip")}
        </Radio>
      </div>
      {confirming && decision?.candidato ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingLeft: 12, borderLeft: "2px solid var(--sys-line)" }}>
          <p style={{ ...smallMuted, color: "var(--ink-primary)" }}>{t("systems.reqifImport.resolution")}</p>
          <div role="radiogroup" aria-label={t("systems.reqifImport.resolution")} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <Radio
              name={`${uid}-res`}
              checked={decision.resolucion === "conservar_local"}
              disabled={disabled}
              onChange={() => confirmWith(decision.candidato as string, "conservar_local", false)}
            >
              {t("systems.reqifImport.keepLocal")}
            </Radio>
            <Radio
              name={`${uid}-res`}
              checked={decision.resolucion === "adoptar_externo"}
              disabled={disabled}
              onChange={() => confirmWith(decision.candidato as string, "adoptar_externo", truncar)}
            >
              {t("systems.reqifImport.adopt")}
            </Radio>
          </div>
          <p style={smallMuted}>{t("systems.reqifImport.wholeRequirement")}</p>
        </div>
      ) : null}
      {creating ? (
        <TypeSelect
          t={t}
          id={`${uid}-tipo`}
          value={asType(decision?.tipo) ?? DEFAULT_TYPE}
          disabled={disabled}
          onChange={(v) => onDecide(crearDecision(v, truncar))}
        />
      ) : null}
      <TruncateTick
        t={t}
        item={item}
        checked={truncar}
        disabled={disabled || !adoptsText}
        onChange={(v) =>
          creating
            ? onDecide(crearDecision(asType(decision?.tipo), v))
            : confirmWith(decision?.candidato as string, "adoptar_externo", v)
        }
      />
    </>
  );
}

function RetirementBody({ t, item, decision, disabled, onDecide }: ItemProps) {
  const id = item.local_id ?? item.local?.id ?? "—";
  const ticked = decision?.decision === "retirar";
  const impacto = item.impacto;
  const absent = item.coincidencia.via === "omision";
  return (
    <>
      <p style={{ ...smallMuted, color: "var(--ink-primary)" }}>
        {absent ? t("systems.reqifImport.retireAbsent") : t("systems.reqifImport.retireDeleted")}
      </p>
      {localText(item) ? <p style={textBlock}>{localText(item)}</p> : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <p style={{ ...smallMuted, fontWeight: 600 }}>{t("systems.reqifImport.impactHeading")}</p>
        {impacto ? (
          <>
            <p style={smallMuted}>
              {impacto.total === 0
                ? t("systems.reqifImport.impactNone")
                : t("systems.reqifImport.impactCounts", {
                    directo: impacto.resumen?.directo ?? 0,
                    indirecto: impacto.resumen?.indirecto ?? 0,
                    potencial: impacto.resumen?.potencial ?? 0,
                    total: impacto.total,
                  })}
            </p>
            {Array.isArray(impacto.impacto_incompleto) && impacto.impacto_incompleto.length > 0 ? (
              <p style={{ ...smallMuted, color: TONES.warning.text }}>{t("systems.reqifImport.impactIncomplete")}</p>
            ) : null}
          </>
        ) : item.impacto_omitido ? (
          <p style={{ ...smallMuted, color: TONES.warning.text }}>{t("systems.reqifImport.impactOmitted")}</p>
        ) : (
          <p style={{ ...smallMuted, color: TONES.warning.text }}>{t("systems.reqifImport.impactUnavailable")}</p>
        )}
      </div>
      <label style={{ ...choiceRow, opacity: disabled ? 0.5 : 1 }}>
        <input
          type="checkbox"
          checked={ticked}
          disabled={disabled}
          onChange={(e) => onDecide(e.target.checked ? { decision: "retirar" } : null)}
          className={FOCUS_RING}
        />
        <span>{t("systems.reqifImport.retire", { id })}</span>
      </label>
      {ticked ? <p style={smallMuted}>{t("systems.reqifImport.retireKept")}</p> : null}
    </>
  );
}

function InformativeRow({ t, item }: { t: Translate; item: ReqifItem }) {
  const text = localText(item) || externalText(item);
  return (
    <li style={{ display: "flex", flexDirection: "column", gap: 2, padding: "6px 0", borderTop: "1px solid var(--sys-divider)" }}>
      <span className="flex flex-wrap items-baseline" style={{ gap: 8 }}>
        <Mono>{item.local_id ?? item.id_propuesto ?? item.clave}</Mono>
        {item.campos_cambiados.length > 0 ? (
          <span style={smallMuted}>
            {item.campos_cambiados.map((f) => t(`systems.reqifImport.fields.${f}`)).join(", ")}
          </span>
        ) : null}
      </span>
      {text ? <span style={{ fontSize: 12, lineHeight: 1.45, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</span> : null}
    </li>
  );
}

// ── Diálogo ──────────────────────────────────────────────────────────────────

export function ReqifImportDialog({
  open,
  name,
  baseVersion,
  hasUnsavedChanges,
  savingDraft = false,
  onSaveDraft,
  onApplied,
  onClose,
  localRequirementText,
}: ReqifImportDialogProps) {
  const t = useT();
  const uid = useId();
  const [stage, setStage] = useState<Stage>("file");
  const [file, setFile] = useState<File | null>(null);
  const [proposal, setProposal] = useState<ReqifProposal | null>(null);
  const [decisions, setDecisions] = useState<Decisions>(emptyDecisions);
  const [itemErrors, setItemErrors] = useState<ReadonlyMap<string, string[]>>(() => new Map());
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReqifApplyResult | null>(null);

  const state = useMemo(() => (proposal ? reqifDecisionState(proposal, decisions) : null), [proposal, decisions]);
  // Confirmar una sugerencia pide siempre la elección de dos vías: el cliente no sabe si los contenidos
  // difieren (el servidor lo marcaría con `reqif_decision_pendiente`).
  const unresolved = useMemo(
    () =>
      proposal
        ? proposal.items
            .filter((it) => {
              const d = decisionOf(decisions, it.clave);
              return it.clase === "sugerencia" && d?.decision === "confirmar_sugerencia" && d.resolucion === undefined;
            })
            .map((it) => it.clave)
        : [],
    [proposal, decisions],
  );
  const pendingSet = useMemo(() => new Set([...(state?.pending ?? []), ...unresolved]), [state, unresolved]);
  const invalidSet = useMemo(() => new Set(state?.invalid ?? []), [state]);
  const canApply = state !== null && state.canApply && unresolved.length === 0 && !busy;

  const rejectionProblem = (res: Extract<ReqifImportResult<unknown>, { rejected: true }>): Problem => {
    const restart = RESTART_RULES.has(res.regla);
    let message: string;
    if (res.regla === "reqif_propuesta_obsoleta") message = t("systems.reqifImport.stale");
    else if (res.regla === "borrador_conflicto") message = t("systems.reqifImport.draftConflict");
    else if (res.regla === "reqif_copia_inexistente") message = t("systems.reqifImport.copyMissing");
    else message = ruleText(t, res.regla, res.mensaje);
    const details = res.errors
      .filter((f) => findingKey(f) === null)
      .map((f) => {
        const copy = ruleText(t, f.regla, f.mensaje);
        return f.mensaje && f.mensaje !== copy ? `${copy} — ${f.mensaje}` : copy;
      })
      .filter((d) => d !== message);
    return { message, details, restart };
  };

  const failure = (err: unknown): Problem => ({
    message: t("systems.reqifImport.failed", { msg: err instanceof Error ? err.message : String(err) }),
    details: [],
    restart: false,
  });

  const analyse = async (f: File) => {
    setBusy(true);
    setProblem(null);
    setProposal(null);
    setDecisions(emptyDecisions());
    setItemErrors(new Map());
    setStage("file");
    try {
      const res = await previewReqifImport(name, baseVersion, f);
      if ("rejected" in res) {
        const p = rejectionProblem(res);
        setProblem({ ...p, restart: false, message: `${t("systems.reqifImport.rejected")} ${p.message}` });
        return;
      }
      const why = unreadableReqifProposal(res.data);
      if (why !== null) {
        setProblem({ message: t("systems.reqifImport.unreadable", { field: why }), details: [], restart: false });
        return;
      }
      setProposal(res.data);
      setStage("proposal");
    } catch (err) {
      setProblem(failure(err));
    } finally {
      setBusy(false);
    }
  };

  const applyNow = async () => {
    if (!proposal || !state || !state.canApply || unresolved.length > 0) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await applyReqifImport(name, baseVersion, state.body);
      if ("rejected" in res) {
        const byItem = new Map<string, string[]>();
        for (const f of res.errors) {
          const key = findingKey(f);
          if (key === null) continue;
          const copy = ruleText(t, f.regla, f.mensaje);
          byItem.set(key, [...(byItem.get(key) ?? []), f.mensaje && f.mensaje !== copy ? `${copy} — ${f.mensaje}` : copy]);
        }
        setItemErrors(byItem);
        const p = rejectionProblem(res);
        setProblem(byItem.size > 0 && !p.restart ? { ...p, message: t("systems.reqifImport.decisionsRejected") } : p);
        setStage("proposal");
        return;
      }
      setResult(res.data);
      setStage("result");
    } catch (err) {
      setProblem(failure(err));
      setStage("proposal");
    } finally {
      setBusy(false);
    }
  };

  const decide = (clave: string, d: ReqifDecision | null) => {
    setDecisions((prev) => withDecision(prev, clave, d));
    setItemErrors((prev) => {
      if (!prev.has(clave)) return prev;
      const next = new Map(prev);
      next.delete(clave);
      return next;
    });
  };

  const requestClose = () => {
    if (busy) return;
    if (stage === "result") onApplied();
    else onClose();
  };

  // ── Etapa: fichero ──
  const fileStage = (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {hasUnsavedChanges ? (
        <Notice tone="warn">
          <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
            <span>{t("systems.reqifImport.unsaved")}</span>
            <SysButton variant="secondary" size="compact" loading={savingDraft} disabled={busy} onClick={onSaveDraft}>
              {t("systems.reqifImport.saveDraft")}
            </SysButton>
          </span>
        </Notice>
      ) : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label htmlFor={`${uid}-fichero`} style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-muted)" }}>
          {t("systems.reqifImport.fileLabel")}
        </label>
        <input
          id={`${uid}-fichero`}
          type="file"
          accept=".reqif,.reqifz"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setProblem(null);
          }}
          className={FOCUS_RING}
          style={{ fontSize: 14, color: "var(--ink-muted)" }}
        />
        {file ? <p style={smallMuted}>{t("systems.reqifImport.fileChosen", { name: file.name })}</p> : null}
      </div>
      <div className="flex justify-end">
        <SysButton variant="primary" loading={busy} disabled={!file} onClick={() => file && void analyse(file)}>
          {busy ? t("systems.reqifImport.analysing") : t("systems.reqifImport.analyse")}
        </SysButton>
      </div>
    </div>
  );

  // ── Etapa: propuesta ──
  const renderItem = (item: ReqifItem) => {
    const props: ItemProps = {
      t,
      uid: `${uid}-${item.clave}`,
      item,
      decision: decisionOf(decisions, item.clave),
      disabled: busy,
      onDecide: (d) => decide(item.clave, d),
      localRequirementText,
    };
    const pending = pendingSet.has(item.clave);
    const invalid = invalidSet.has(item.clave);
    const server = itemErrors.get(item.clave) ?? [];
    const flagged = pending || invalid || server.length > 0;
    const ident = item.externo?.identifier;
    return (
      <li
        key={item.clave}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: 12,
          borderRadius: 12,
          background: "var(--surface-2)",
          border: `1px solid ${flagged ? (TONES.warning.emphasis?.border ?? "var(--warning)") : "var(--surface-3)"}`,
        }}
      >
        <span className="flex flex-wrap items-baseline" style={{ gap: 12 }}>
          {item.local_id ? <Mono>{t("systems.reqifImport.localId", { id: item.local_id })}</Mono> : null}
          {typeof ident === "string" ? <span style={smallMuted}>{t("systems.reqifImport.identifier", { id: ident })}</span> : null}
        </span>
        {item.clase === "nuevo" ? <NewBody {...props} /> : null}
        {item.clase === "solo_fuera" || item.clase === "conflicto" ? <TwoWayBody {...props} /> : null}
        {item.clase === "sugerencia" ? <SuggestionBody {...props} /> : null}
        {item.clase === "retirada_propuesta" ? <RetirementBody {...props} /> : null}
        {pending ? (
          <p role="status" style={{ ...smallMuted, color: TONES.warning.text, fontWeight: 600 }}>
            {t("systems.reqifImport.itemPending")}
          </p>
        ) : null}
        {invalid ? (
          <p role="status" style={{ ...smallMuted, color: TONES.error.text, fontWeight: 600 }}>
            {t("systems.reqifImport.itemInvalid")}
          </p>
        ) : null}
        {server.map((m, i) => (
          <p key={i} style={{ ...smallMuted, color: TONES.error.text }}>
            {t("systems.reqifImport.itemServer", { msg: m })}
          </p>
        ))}
      </li>
    );
  };

  const problemNotice = problem ? (
    <div role="alert">
      <Notice tone="err">
        <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span>{problem.message}</span>
          {problem.details.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 16 }}>
              {problem.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          ) : null}
          {problem.restart && file ? (
            <span>
              <SysButton variant="secondary" size="compact" disabled={busy} onClick={() => void analyse(file)}>
                {t("systems.reqifImport.analyseAgain")}
              </SysButton>
            </span>
          ) : null}
        </span>
      </Notice>
    </div>
  ) : null;

  const proposalStage = proposal && state ? (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{t("systems.reqifImport.source.heading")}</h3>
        <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "2px 12px", margin: 0, fontSize: 13 }}>
          <dt style={{ color: "var(--ink-muted)" }}>{t("systems.reqifImport.source.title")}</dt>
          <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{str(proposal.fuente.titulo) ?? t("systems.reqifImport.source.untitled")}</dd>
          <dt style={{ color: "var(--ink-muted)" }}>{t("systems.reqifImport.source.tool")}</dt>
          <dd style={{ margin: 0, overflowWrap: "anywhere" }}>
            {[str(proposal.fuente.source_tool_id), str(proposal.fuente.tool_id)].filter(Boolean).join(" · ") || t("systems.common.none")}
          </dd>
          {str(proposal.fuente.repository_id) ? (
            <>
              <dt style={{ color: "var(--ink-muted)" }}>{t("systems.reqifImport.source.repository")}</dt>
              <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{str(proposal.fuente.repository_id)}</dd>
            </>
          ) : null}
        </dl>
        {proposal.fuente.es_de_studio === true ? <p style={smallMuted}>{t("systems.reqifImport.source.fromStudio")}</p> : null}
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{t("systems.reqifImport.countsHeading")}</h3>
        <ul className="flex flex-wrap" style={{ gap: "4px 16px", margin: 0, padding: 0, listStyle: "none", fontSize: 13 }}>
          {[...GROUP_ORDER, "no_adoptables" as const].map((k) => (
            <li key={k}>
              {t(`systems.reqifImport.classes.${k}`)}: <strong>{proposal.resumen[k] ?? 0}</strong>
            </li>
          ))}
        </ul>
      </section>

      {proposal.sugerencias_truncadas ? (
        <div role="alert">
          <Notice tone="warn">{t("systems.reqifImport.truncatedSuggestions")}</Notice>
        </div>
      ) : null}

      {proposal.contenido_perdido.length > 0 ? (
        <details>
          <summary className={FOCUS_RING} style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
            {t("systems.reqifImport.lostHeading", { n: proposal.contenido_perdido.length })}
          </summary>
          <p style={{ ...smallMuted, marginTop: 4 }}>{t("systems.reqifImport.lostHelp")}</p>
          <ul style={{ margin: "4px 0 0", paddingLeft: 16, fontSize: 12, lineHeight: 1.5 }}>
            {proposal.contenido_perdido.map((p, i) => {
              const ref = [str(p.data), str(p.type)].filter(Boolean).join(" · ");
              return (
                <li key={i} style={{ overflowWrap: "anywhere" }}>
                  {t("systems.reqifImport.lostRow", {
                    identifier: str(p.identifier) ?? "—",
                    atributo: str(p.atributo) ?? "—",
                    tipo: str(p.tipo) ?? "—",
                  })}
                  {ref ? <Mono>{` · ${ref}`}</Mono> : null}
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}

      {proposal.atributos_sin_correspondencia.length > 0 ? (
        <details>
          <summary className={FOCUS_RING} style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
            {t("systems.reqifImport.unmappedHeading", { n: proposal.atributos_sin_correspondencia.length })}
          </summary>
          <ul style={{ margin: "4px 0 0", paddingLeft: 16, fontSize: 12, lineHeight: 1.5 }}>
            {proposal.atributos_sin_correspondencia.map((a, i) => (
              <li key={i} style={{ overflowWrap: "anywhere" }}>
                {t("systems.reqifImport.unmappedRow", {
                  atributo: str(a.atributo) ?? "—",
                  tipo: str(a.tipo) ?? "—",
                  n: typeof a.objetos === "number" ? a.objetos : 0,
                })}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {GROUP_ORDER.map((clase) => {
        const items = proposal.items.filter((it) => it.clase === clase);
        if (items.length === 0) return null;
        const heading = `${t(`systems.reqifImport.classes.${clase}`)} (${items.length})`;
        if (INFORMATIVE.has(clase)) {
          return (
            <details key={clase}>
              <summary className={FOCUS_RING} style={{ cursor: "pointer", fontSize: 14, fontWeight: 600 }}>
                {heading}
              </summary>
              <p style={{ ...smallMuted, marginTop: 4 }}>{t(`systems.reqifImport.classHelp.${clase}`)}</p>
              <ul style={{ margin: "4px 0 0", padding: 0, listStyle: "none" }}>
                {items.map((it) => (
                  <InformativeRow key={it.clave} t={t} item={it} />
                ))}
              </ul>
            </details>
          );
        }
        return (
          <section key={clase} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{heading}</h3>
            <p style={smallMuted}>{t(`systems.reqifImport.classHelp.${clase}`)}</p>
            <ul style={{ display: "flex", flexDirection: "column", gap: 8, margin: 0, padding: 0, listStyle: "none" }}>
              {items.map(renderItem)}
            </ul>
          </section>
        );
      })}

      {problemNotice}

      <div
        className="flex flex-wrap items-center justify-between"
        style={{
          position: "sticky",
          bottom: -24,
          gap: 8,
          padding: "12px 0",
          background: "var(--surface-2)",
          borderTop: "1px solid var(--sys-divider)",
        }}
      >
        <span aria-live="polite" className="flex flex-wrap items-center" style={{ gap: 12, fontSize: 13 }}>
          {pendingSet.size > 0 ? (
            <span style={{ color: TONES.warning.text }}>{t("systems.reqifImport.pending", { n: pendingSet.size })}</span>
          ) : null}
          {invalidSet.size > 0 ? (
            <span style={{ color: TONES.error.text }}>{t("systems.reqifImport.invalid", { n: invalidSet.size })}</span>
          ) : null}
          {pendingSet.size === 0 && invalidSet.size === 0 ? (
            <span style={{ color: "var(--ink-muted)" }}>{t("systems.reqifImport.readyToApply")}</span>
          ) : null}
          {state.retirements.length > 0 ? (
            <span style={{ color: "var(--ink-muted)" }}>{t("systems.reqifImport.retirementsCount", { n: state.retirements.length })}</span>
          ) : null}
        </span>
        <SysButton
          variant="primary"
          loading={busy}
          disabled={!canApply}
          onClick={() => (state.retirements.length > 0 ? setStage("confirm") : void applyNow())}
        >
          {busy ? t("systems.reqifImport.applying") : t("systems.reqifImport.apply")}
        </SysButton>
      </div>
    </div>
  ) : null;

  // ── Etapa: confirmar retiradas (D-492) ──
  const confirmStage = state ? (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>{t("systems.reqifImport.confirmRetireBody")}</p>
      <ul style={{ margin: 0, paddingLeft: 16 }}>
        {state.retirements.map((id) => (
          <li key={id}>
            <Mono>{id}</Mono>
          </li>
        ))}
      </ul>
      {problemNotice}
      <div className="flex justify-end" style={{ gap: 8 }}>
        <SysButton variant="secondary" disabled={busy} onClick={() => setStage("proposal")}>
          {t("systems.reqifImport.back")}
        </SysButton>
        <SysButton variant="primary" loading={busy} disabled={!canApply} onClick={() => void applyNow()}>
          {busy ? t("systems.reqifImport.applying") : t("systems.reqifImport.confirmRetireAction")}
        </SysButton>
      </div>
    </div>
  ) : null;

  // ── Etapa: resultado ──
  const decisionCounts = new Map<string, number>();
  if (result) {
    for (const c of Object.values(result.cambios ?? {})) {
      const d = typeof c?.decision === "string" ? c.decision : null;
      if (d) decisionCounts.set(d, (decisionCounts.get(d) ?? 0) + 1);
    }
  }
  const resultStage = result ? (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("systems.reqifImport.resultTitle")}</p>
      <p style={{ fontSize: 14, margin: 0 }}>
        {result.sin_cambios
          ? t("systems.reqifImport.resultNoChanges", { rev: result.draft_rev })
          : t("systems.reqifImport.resultRevs", { from: result.draft_rev_antes, to: result.draft_rev })}
      </p>
      {result.entrada && typeof result.entrada.seq === "number" ? (
        <p style={smallMuted}>{t("systems.reqifImport.resultEntry", { seq: result.entrada.seq })}</p>
      ) : null}
      {decisionCounts.size > 0 ? (
        <section>
          <h3 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 4px" }}>{t("systems.reqifImport.resultDecisions")}</h3>
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 13 }}>
            {[...decisionCounts.entries()].map(([d, n]) => (
              <li key={d}>
                {t(`systems.reqifImport.decisionNames.${d}`)}: {n}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="flex justify-end">
        <SysButton variant="primary" onClick={onApplied}>
          {t("systems.reqifImport.closeReload")}
        </SysButton>
      </div>
    </div>
  ) : null;

  const stageTitle = t(`systems.reqifImport.stages.${stage}`);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // Con una petición en curso no se cierra ni con Esc ni pulsando fuera.
        if (!o) requestClose();
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="sm:max-w-[920px]"
        style={{
          background: "var(--surface-2)",
          color: "var(--ink-primary)",
          borderRadius: 20,
          boxShadow: "var(--quasar-shadow-elevated)",
          padding: 24,
          maxHeight: "90vh",
          overflowY: "auto",
          fontFamily: SANS,
        }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontFamily: SANS, fontSize: 20, fontWeight: 600, lineHeight: 1.2 }}>
            {t("systems.reqifImport.title")}
          </DialogTitle>
          <DialogDescription style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.reqifImport.description")} · {stageTitle}
          </DialogDescription>
        </DialogHeader>
        {stage === "file" ? (
          <>
            {fileStage}
            {problemNotice}
          </>
        ) : null}
        {stage === "proposal" ? proposalStage : null}
        {stage === "confirm" ? confirmStage : null}
        {stage === "result" ? resultStage : null}
      </DialogContent>
    </Dialog>
  );
}
