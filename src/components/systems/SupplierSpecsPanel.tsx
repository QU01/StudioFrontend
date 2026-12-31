"use client";

// Segmento «Proveedores» de la pestaña «Ciclo de vida y acuerdos» (fase 26, SYS-72; D-544..D-547).
//
// - D-544: el alcance de una hoja sale con la fuente y el criterio de aceptación de cada fila, para que el ingeniero
//   lo revise y quite lo que no va al proveedor antes de emitir.
// - D-545: la declaración del proveedor y el dictamen interno van en columnas, colores y acciones distintas. Lo que
//   declara el proveedor no verifica nada: cuenta la columna «Verificación vigente».
// - D-546: cada revisión emitida es inmutable y se puede abrir como quedó, con sus respuestas. La nueva señala las
//   filas que cambiaron y las que hay que volver a verificar. Sólo la última admite declaraciones y dictámenes.
// - D-547: PDF de la especificación y CSV de la matriz, de la revisión que está en pantalla.
//
// Amenazas: T-26-49 (columnas separadas) aquí; T-26-46, T-26-47 y T-26-48 en las piezas de `LifecycleGatesPanel`.

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, CircleDot, CircleX, FileDown, Search, Send, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  downloadSupplierMatrixCsv,
  downloadSupplierSpecPdf,
  emitSupplierSpecRevision,
  getSupplierSpecRevision,
  getSupplierSpecs,
  previewSupplierLeafScope,
  recordSupplierDeclaration,
  recordSupplierInternalVerdict,
} from "@/lib/systems";
import { truncHash } from "@/lib/systemsModel";
import type {
  CatalogVersion,
  SupplierDeclarationState,
  SupplierMatrixRow,
  SupplierRevisionView,
  SupplierScopeItem,
  SupplierScopePreview,
  SupplierSpecSummary,
  SupplierVerdictState,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { FindingList } from "./ThreeWayResolution";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";
import {
  ActDialog,
  Collapsible,
  EvidenceFields,
  EvidenceLink,
  LC,
  MAX_SHORT,
  NO_EVIDENCE,
  PanelHeader,
  ReadPending,
  SelectField,
  Signed,
  TextField,
  evidencePayload,
  hasEvidence,
  idName,
  isValidId,
  nextId,
  shortDate,
  useRead,
  who,
  type EvidenceDraft,
} from "./LifecycleGatesPanel";

type Dismiss = { onClose: (stale: boolean) => void; onDone: () => void };

const DECLARATION_STATES: readonly SupplierDeclarationState[] = ["cumple", "parcial", "no_cumple", "no_aplica", "pendiente"];
const VERDICT_STATES: readonly SupplierVerdictState[] = ["verificado", "parcial", "rechazado", "no_aplica", "pendiente"];

/** La declaración nunca sale en verde: un «cumple» del proveedor no es una verificación. */
const DECLARATION_VISUAL: Record<SupplierDeclarationState, { tone: Tone; icon: LucideIcon }> = {
  pendiente: { tone: "neutral", icon: CircleDot },
  cumple: { tone: "info", icon: CircleDot },
  parcial: { tone: "info", icon: CircleDot },
  no_cumple: { tone: "warning", icon: CircleAlert },
  no_aplica: { tone: "neutral", icon: CircleDot },
};

const VERDICT_VISUAL: Record<SupplierVerdictState, { tone: Tone; icon: LucideIcon }> = {
  pendiente: { tone: "neutral", icon: CircleDot },
  verificado: { tone: "success", icon: CircleCheck },
  parcial: { tone: "warning", icon: CircleAlert },
  rechazado: { tone: "error", icon: CircleX },
  no_aplica: { tone: "success", icon: CircleCheck },
};

/** Hojas que se pueden comprar: un nodo con modelo o con componente externo (`all_leaf_node_ids`). */
function leavesOf(spec: SystemSpecJson) {
  const external = new Set((spec.external_components ?? []).map((e) => e.node_id));
  return spec.product_tree.filter((n) => n.component || external.has(n.id));
}

function DeclarationChip({ estado }: { estado: SupplierDeclarationState }) {
  const t = useT();
  return (
    <StatusChip
      {...(DECLARATION_VISUAL[estado] ?? DECLARATION_VISUAL.pendiente)}
      label={t(`systems.lifecycle.suppliers.declarationStates.${estado}`)}
    />
  );
}

function VerdictChip({ estado }: { estado: SupplierVerdictState }) {
  const t = useT();
  return (
    <StatusChip
      {...(VERDICT_VISUAL[estado] ?? VERDICT_VISUAL.pendiente)}
      label={t(`systems.lifecycle.suppliers.verdictStates.${estado}`)}
    />
  );
}

/** Qué pide la fila, de dónde sale y con qué se acepta (D-544). */
function ScopeItemText({ item }: { item: SupplierScopeItem }) {
  const t = useT();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, minWidth: 0 }}>
      <span style={LC.row}>
        <span style={{ ...LC.mono, fontSize: 13, fontWeight: 600 }}>{item.item_id}</span>
        <span style={LC.hint}>
          {t(item.item_tipo === "requisito" ? "systems.lifecycle.suppliers.requirement" : "systems.lifecycle.suppliers.interface")}
          {item.direccion ? ` · ${t(`systems.lifecycle.suppliers.directions.${item.direccion}`)}` : null}
          {item.nodo_externo ? <span style={LC.mono}>{` · ${item.nodo_externo}`}</span> : null}
        </span>
      </span>
      <span style={LC.text}>{item.texto}</span>
      <span style={LC.row}>
        <StatusChip tone="info" icon={CircleDot} label={t(`systems.lifecycle.suppliers.sources.${item.fuente.origen}`)} />
        <span style={LC.hint}>
          {t("systems.lifecycle.suppliers.source")}: {item.fuente_texto}
        </span>
      </span>
      <span style={LC.hint}>
        {t("systems.lifecycle.suppliers.acceptance")}: {item.criterio_aceptacion || "—"}
        {item.metodo ? ` · ${t("systems.lifecycle.suppliers.method")}: ${item.metodo}` : null}
      </span>
    </div>
  );
}

// ── Emitir una revisión (D-544, D-546) ───────────────────────────────────────

function EmitDialog({
  name,
  version,
  preview,
  selected,
  specs,
  onClose,
  onDone,
}: {
  name: string;
  version: string;
  preview: SupplierScopePreview;
  /** Claves elegidas; `null` si va todo el alcance. */
  selected: readonly string[] | null;
  specs: readonly SupplierSpecSummary[];
  onClose: Dismiss["onClose"];
  onDone: (specId: string) => void;
}) {
  const t = useT();
  // Una especificación es de una hoja y de un proveedor: sólo se ofrecen las de esta hoja.
  const ofNode = specs.filter((s) => s.node_id === preview.node_id);
  const [existing, setExisting] = useState(ofNode[0]?.spec_id ?? "");
  const [newId, setNewId] = useState(() => nextId("SPEC", specs.map((s) => s.spec_id)));
  const [supplier, setSupplier] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [nota, setNota] = useState("");
  const current = ofNode.find((s) => s.spec_id === existing) ?? null;
  const specId = current?.spec_id ?? newId.trim();
  const proveedor = current?.proveedor ?? supplier.trim();
  const revision = (current?.revision ?? 0) + 1;
  const count = selected?.length ?? preview.items.length;
  return (
    <ActDialog
      title={t("systems.lifecycle.suppliers.emitTitle")}
      description={t("systems.lifecycle.suppliers.emitHint")}
      submitLabel={t("systems.lifecycle.suppliers.emit")}
      doneMessage={t("systems.lifecycle.suppliers.emitted", { n: revision, id: specId })}
      final
      check={() => [
        ...(isValidId(specId) ? [] : [t("systems.lifecycle.needId")]),
        ...(proveedor ? [] : [t("systems.lifecycle.suppliers.needSupplier")]),
      ]}
      run={() =>
        emitSupplierSpecRevision(name, specId, {
          node_id: preview.node_id,
          version,
          proveedor,
          selected_item_keys: selected,
          descripcion: descripcion.trim(),
          nota: nota.trim(),
        })
      }
      onClose={onClose}
      onDone={() => onDone(specId)}
    >
      <p style={LC.text}>
        {idName(preview.node_id, preview.nodo)} · {preview.baseline_ref} ·{" "}
        {t("systems.lifecycle.suppliers.includedCount", { n: count, total: preview.items.length })}
      </p>
      <SelectField
        label={`${t("systems.lifecycle.suppliers.specId")} *`}
        value={existing}
        onChange={setExisting}
        options={[
          ...ofNode.map((s) => ({
            value: s.spec_id,
            label: `${s.spec_id} · ${s.proveedor} · ${t("systems.lifecycle.suppliers.revisionN", { n: s.revision + 1 })}`,
          })),
          { value: "", label: t("systems.lifecycle.suppliers.newSpec") },
        ]}
      />
      {current ? null : (
        <div style={LC.grid}>
          <TextField label={`${t("systems.lifecycle.identifier")} *`} value={newId} onChange={setNewId} maxLength={64} mono />
          <TextField
            label={`${t("systems.lifecycle.suppliers.supplier")} *`}
            value={supplier}
            onChange={setSupplier}
            maxLength={MAX_SHORT}
          />
        </div>
      )}
      <TextField label={t("systems.lifecycle.description")} value={descripcion} onChange={setDescripcion} rows={3} maxLength={5000} />
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
    </ActDialog>
  );
}

/** Alcance de una hoja con sus fuentes; se monta con `key` por hoja, así que cada una empieza con todo incluido. */
function ScopePreview({
  name,
  version,
  nodeId,
  specs,
  retired,
  onStale,
  onEmitted,
}: {
  name: string;
  version: string;
  nodeId: string;
  specs: readonly SupplierSpecSummary[];
  retired: boolean;
  onStale: () => void;
  onEmitted: (specId: string) => void;
}) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [excluded, setExcluded] = useState<readonly string[]>([]);
  const [emitting, setEmitting] = useState(false);
  const read = useCallback(() => previewSupplierLeafScope(name, version, nodeId), [name, version, nodeId]);
  const { state } = useRead(read, tick);
  if (state.status !== "ready") {
    return <ReadPending state={state} reference={`${name}@${version} · ${nodeId}`} onRetry={() => setTick((n) => n + 1)} />;
  }
  const preview = state.data;
  const included = preview.items.filter((i) => !excluded.includes(i.item_key));
  const toggle = (key: string) =>
    setExcluded((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));
  return (
    <section
      aria-label={t("systems.lifecycle.suppliers.previewTitle", { node: idName(preview.node_id, preview.nodo) })}
      style={LC.stack}
    >
      <h4 style={LC.h4}>{t("systems.lifecycle.suppliers.previewTitle", { node: idName(preview.node_id, preview.nodo) })}</h4>
      <p style={LC.hint}>{t("systems.lifecycle.suppliers.previewHint")}</p>
      <FindingList findings={preview.avisos} title={t("systems.lifecycle.notices")} tone="warning" />
      {preview.items.length === 0 ? (
        <p style={LC.text}>{t("systems.lifecycle.suppliers.previewEmpty")}</p>
      ) : (
        <>
          <ul style={LC.list}>
            {preview.items.map((i) => (
              <li key={i.item_key} style={{ ...LC.item, flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                <input
                  type="checkbox"
                  checked={!excluded.includes(i.item_key)}
                  aria-label={t("systems.lifecycle.suppliers.include", { id: i.item_id })}
                  onChange={() => toggle(i.item_key)}
                  className={FOCUS_RING}
                  style={{ marginTop: 4 }}
                />
                <ScopeItemText item={i} />
              </li>
            ))}
          </ul>
          {retired ? <Notice tone="warn">{t("systems.rules.baseline_retirada")}</Notice> : null}
          <div style={LC.row}>
            <SysButton
              variant="primary"
              size="compact"
              icon={Send}
              disabled={included.length === 0 || retired}
              onClick={() => setEmitting(true)}
            >
              {t("systems.lifecycle.suppliers.emit")}
            </SysButton>
            <span style={LC.hint}>
              {included.length === 0
                ? t("systems.lifecycle.suppliers.needRows")
                : t("systems.lifecycle.suppliers.includedCount", { n: included.length, total: preview.items.length })}
            </span>
          </div>
        </>
      )}
      {emitting ? (
        <EmitDialog
          name={name}
          version={version}
          preview={preview}
          selected={included.length === preview.items.length ? null : included.map((i) => i.item_key)}
          specs={specs}
          onClose={(stale) => {
            setEmitting(false);
            if (stale) onStale();
          }}
          onDone={(specId) => {
            setEmitting(false);
            onEmitted(specId);
          }}
        />
      ) : null}
    </section>
  );
}

// ── Declaración y dictamen (D-545) ───────────────────────────────────────────

type RowDialogProps = { name: string; view: SupplierRevisionView; row: SupplierMatrixRow } & Dismiss;

function DeclarationDialog({ name, view, row, onClose, onDone }: RowDialogProps) {
  const t = useT();
  const [estado, setEstado] = useState<SupplierDeclarationState | "">("");
  const [comentario, setComentario] = useState("");
  const [documento, setDocumento] = useState("");
  const [fecha, setFecha] = useState("");
  return (
    <ActDialog
      title={t("systems.lifecycle.suppliers.declareTitle", { id: row.item_id })}
      description={t("systems.lifecycle.suppliers.declareHint", { supplier: view.proveedor })}
      submitLabel={t("systems.lifecycle.suppliers.declareSubmit")}
      doneMessage={t("systems.lifecycle.suppliers.declared", { id: row.item_id })}
      check={() => (estado ? [] : [t("systems.lifecycle.needState")])}
      run={() =>
        recordSupplierDeclaration(name, view.spec_id, view.revision, {
          item_key: row.item_key,
          estado: estado || "pendiente",
          comentario: comentario.trim(),
          referencia_documento: documento.trim(),
          fecha,
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>{row.texto}</p>
      <div style={LC.grid}>
        <SelectField
          label={`${t("systems.lifecycle.state")} *`}
          value={estado}
          onChange={(v) => setEstado(v as SupplierDeclarationState | "")}
          options={[
            { value: "", label: t("systems.lifecycle.chooseState") },
            ...DECLARATION_STATES.map((s) => ({ value: s, label: t(`systems.lifecycle.suppliers.declarationStates.${s}`) })),
          ]}
        />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField label={t("systems.lifecycle.suppliers.comment")} value={comentario} onChange={setComentario} rows={3} />
      <TextField
        label={t("systems.lifecycle.suppliers.documentRef")}
        value={documento}
        onChange={setDocumento}
        maxLength={MAX_SHORT}
      />
    </ActDialog>
  );
}

function VerdictDialog({ name, view, row, onClose, onDone }: RowDialogProps) {
  const t = useT();
  const [estado, setEstado] = useState<SupplierVerdictState | "">("");
  const [nota, setNota] = useState("");
  const [fecha, setFecha] = useState("");
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  // Volver a «pendiente» es lo único que no se prueba con nada.
  const needsEvidence = estado !== "pendiente";
  return (
    <ActDialog
      title={t("systems.lifecycle.suppliers.judgeTitle", { id: row.item_id })}
      description={t("systems.lifecycle.suppliers.judgeHint")}
      submitLabel={t("systems.lifecycle.suppliers.judgeSubmit")}
      doneMessage={t("systems.lifecycle.suppliers.judged", { id: row.item_id })}
      check={() => [
        ...(estado ? [] : [t("systems.lifecycle.needState")]),
        ...(needsEvidence && !hasEvidence(evidence) ? [t("systems.lifecycle.evidence.need")] : []),
      ]}
      run={() =>
        recordSupplierInternalVerdict(name, view.spec_id, view.revision, {
          item_key: row.item_key,
          estado: estado || "pendiente",
          nota,
          fecha,
          ...evidencePayload(evidence),
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>{row.texto}</p>
      <p style={LC.hint}>
        {t("systems.lifecycle.suppliers.acceptance")}: {row.criterio_aceptacion || "—"}
      </p>
      <div style={LC.grid}>
        <SelectField
          label={`${t("systems.lifecycle.state")} *`}
          value={estado}
          onChange={(v) => setEstado(v as SupplierVerdictState | "")}
          options={[
            { value: "", label: t("systems.lifecycle.chooseState") },
            ...VERDICT_STATES.map((s) => ({ value: s, label: t(`systems.lifecycle.suppliers.verdictStates.${s}`) })),
          ]}
        />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
      <EvidenceFields value={evidence} onChange={setEvidence} required={needsEvidence} />
    </ActDialog>
  );
}

// ── Matriz de una revisión ───────────────────────────────────────────────────

const CELL: React.CSSProperties = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 };
/** Separa a la vista lo que dice el proveedor de lo que dictamina la casa (T-26-49). */
const SIDE = "2px solid var(--sys-line)";

type RowAct = { kind: "declare" | "judge"; row: SupplierMatrixRow };

function PreviousVerification({ name, row }: { name: string; row: SupplierMatrixRow }) {
  const t = useT();
  const prev = row.verificacion_previa;
  if (!prev) return null;
  return (
    <Collapsible title={t("systems.lifecycle.suppliers.previous", { n: prev.revision })}>
      <div style={CELL}>
        <span style={LC.label}>{t("systems.lifecycle.suppliers.declaration")}</span>
        <DeclarationChip estado={prev.declaracion_proveedor.estado} />
        {prev.declaracion_proveedor.comentario ? <span style={LC.hint}>{prev.declaracion_proveedor.comentario}</span> : null}
        <span style={LC.label}>{t("systems.lifecycle.suppliers.verdict")}</span>
        <VerdictChip estado={prev.dictamen_interno.estado} />
        {prev.dictamen_interno.nota ? <span style={LC.hint}>{prev.dictamen_interno.nota}</span> : null}
        {prev.dictamen_interno.evidencia ? (
          <EvidenceLink
            name={name}
            area="supplier-specs"
            evidence={prev.dictamen_interno.evidencia}
            altered={prev.dictamen_interno.evidencia_integra === false}
          />
        ) : null}
      </div>
    </Collapsible>
  );
}

function MatrixRow({
  name,
  row,
  editable,
  onAct,
}: {
  name: string;
  row: SupplierMatrixRow;
  editable: boolean;
  onAct: (act: RowAct) => void;
}) {
  const t = useT();
  const declared = row.declaracion_proveedor;
  const judged = row.dictamen_interno;
  const inForce = row.verificacion_vigente;
  return (
    <tr style={row.requiere_reverificacion ? { background: TONES.warning.emphasis?.bg } : undefined}>
      <td style={LC.td}>
        <div style={CELL}>
          <ScopeItemText item={row} />
          {row.cambio === "sin_cambio" ? null : (
            <StatusChip
              tone={row.cambio === "modificado" ? "warning" : "info"}
              icon={CircleAlert}
              label={t(`systems.lifecycle.suppliers.changes.${row.cambio}`)}
            />
          )}
          {row.campos_cambiados.length > 0 ? <span style={{ ...LC.hint, ...LC.mono }}>{row.campos_cambiados.join(", ")}</span> : null}
        </div>
      </td>
      <td style={{ ...LC.td, borderLeft: SIDE }}>
        <div style={CELL}>
          <DeclarationChip estado={declared.estado} />
          {declared.comentario ? <span style={LC.text}>{declared.comentario}</span> : null}
          {declared.referencia_documento ? (
            <span style={LC.hint}>
              {t("systems.lifecycle.suppliers.documentRef")}: {declared.referencia_documento}
            </span>
          ) : null}
          {declared.entrada_sha256 ? (
            <Signed labelKey="systems.lifecycle.recordedBy" autor={declared.autor} fecha={declared.fecha} />
          ) : null}
          {editable ? (
            <SysButton variant="ghost" size="compact" onClick={() => onAct({ kind: "declare", row })}>
              {t("systems.lifecycle.suppliers.declare")}
            </SysButton>
          ) : null}
        </div>
      </td>
      <td style={{ ...LC.td, borderLeft: SIDE }}>
        <div style={CELL}>
          <VerdictChip estado={judged.estado} />
          {judged.nota ? <span style={LC.text}>{judged.nota}</span> : null}
          {judged.evidencia ? (
            <EvidenceLink
              name={name}
              area="supplier-specs"
              evidence={judged.evidencia}
              altered={judged.evidencia_integra === false}
            />
          ) : null}
          {judged.entrada_sha256 ? (
            <Signed labelKey="systems.lifecycle.recordedBy" autor={judged.autor} fecha={judged.fecha} />
          ) : null}
          {editable ? (
            <SysButton variant="secondary" size="compact" onClick={() => onAct({ kind: "judge", row })}>
              {t("systems.lifecycle.suppliers.judge")}
            </SysButton>
          ) : null}
        </div>
      </td>
      <td style={{ ...LC.td, borderLeft: SIDE }}>
        <div style={CELL}>
          <VerdictChip estado={inForce.estado} />
          {row.requiere_reverificacion ? (
            <StatusChip tone="warning" icon={CircleAlert} label={t("systems.lifecycle.suppliers.reverify")} />
          ) : null}
          {inForce.heredada ? (
            <span style={LC.hint}>{t("systems.lifecycle.suppliers.inherited", { n: inForce.revision })}</span>
          ) : null}
          <PreviousVerification name={name} row={row} />
        </div>
      </td>
    </tr>
  );
}

function RevisionDiff({ view }: { view: SupplierRevisionView }) {
  const t = useT();
  if (view.prev_revision === null) return null;
  const d = view.diff_resumen;
  const reverify = view.resumen.requieren_reverificacion;
  return (
    <div style={LC.item}>
      <span style={LC.label}>{t("systems.lifecycle.suppliers.diffTitle")}</span>
      <span style={LC.text}>
        {[
          t("systems.lifecycle.suppliers.diffNew", { n: d.nuevos.length }),
          t("systems.lifecycle.suppliers.diffModified", { n: d.modificados.length }),
          t("systems.lifecycle.suppliers.diffRemoved", { n: d.retirados.length }),
          t("systems.lifecycle.suppliers.diffUnchanged", { n: d.sin_cambio.length }),
        ].join(" · ")}
      </span>
      {d.retirados.length > 0 ? <span style={{ ...LC.hint, ...LC.mono }}>{d.retirados.join(", ")}</span> : null}
      {reverify > 0 ? <Notice tone="warn">{t("systems.lifecycle.suppliers.reverifyBanner", { n: reverify })}</Notice> : null}
    </div>
  );
}

function RevisionHistory({ view }: { view: SupplierRevisionView }) {
  const t = useT();
  if (view.historial.length === 0) return null;
  const stateLabel = (tipo: string, estado: string) =>
    t(
      tipo === "declaracion_proveedor"
        ? `systems.lifecycle.suppliers.declarationStates.${estado}`
        : `systems.lifecycle.suppliers.verdictStates.${estado}`,
    );
  return (
    <Collapsible title={`${t("systems.lifecycle.suppliers.history")} (${view.historial.length})`}>
      <ul style={LC.list}>
        {[...view.historial]
          .sort((a, b) => b.seq - a.seq)
          .map((h) => (
            <li key={h.seq} style={LC.text}>
              <span style={LC.mono}>{h.item_key}</span>
              {` · ${t(
                h.tipo === "declaracion_proveedor"
                  ? "systems.lifecycle.suppliers.declaration"
                  : "systems.lifecycle.suppliers.verdict",
              )}: ${stateLabel(h.tipo, h.estado)} · ${who(t, h.autor)} · ${shortDate(h.fecha)}`}
            </li>
          ))}
      </ul>
    </Collapsible>
  );
}

/** Una revisión emitida con su matriz. Una superada se lee como quedó y no admite más actos (D-546). */
function RevisionSection({
  name,
  version,
  specId,
  revision,
  tick,
  onStale,
  onChanged,
}: {
  name: string;
  version: string;
  specId: string;
  revision: number;
  tick: number;
  onStale: () => void;
  onChanged: () => void;
}) {
  const t = useT();
  const [act, setAct] = useState<RowAct | null>(null);
  const [exporting, setExporting] = useState<"pdf" | "csv" | null>(null);
  const read = useCallback(() => getSupplierSpecRevision(name, specId, revision), [name, specId, revision]);
  const { state, refreshing } = useRead(read, tick);
  if (state.status !== "ready") {
    return (
      <SysCard>
        <ReadPending
          state={state}
          reference={`${specId} · ${t("systems.lifecycle.suppliers.revisionN", { n: revision })}`}
          onRetry={onStale}
        />
      </SysCard>
    );
  }
  const view = state.data;

  const exportAs = async (kind: "pdf" | "csv") => {
    setExporting(kind);
    const run = kind === "pdf" ? downloadSupplierSpecPdf : downloadSupplierMatrixCsv;
    const ok = await run(name, view.spec_id, view.revision);
    setExporting(null);
    if (!ok) toast.error(t("systems.lifecycle.suppliers.exportFailed"));
  };
  const dialog = act
    ? {
        name,
        view,
        row: act.row,
        onClose: (stale: boolean) => {
          setAct(null);
          if (stale) onStale();
        },
        onDone: () => {
          setAct(null);
          onChanged();
        },
      }
    : null;

  return (
    <SysCard>
      <section aria-label={t("systems.lifecycle.suppliers.matrix")} style={LC.stack}>
        <div style={LC.row}>
          <h4 style={LC.h4}>
            {view.spec_id} · {t("systems.lifecycle.suppliers.revisionN", { n: view.revision })}
          </h4>
          {view.vigente ? (
            <StatusChip tone="info" icon={CircleCheck} label={t("systems.lifecycle.suppliers.latest")} />
          ) : (
            <StatusChip
              tone="neutral"
              icon={CircleDot}
              label={t("systems.lifecycle.suppliers.superseded", { n: view.ultima_revision })}
            />
          )}
          <span style={{ ...LC.row, marginLeft: "auto" }}>
            <SysButton
              variant="secondary"
              size="compact"
              icon={FileDown}
              loading={exporting === "pdf"}
              disabled={exporting !== null}
              onClick={() => void exportAs("pdf")}
            >
              {t("systems.lifecycle.suppliers.exportPdf")}
            </SysButton>
            <SysButton
              variant="secondary"
              size="compact"
              icon={FileDown}
              loading={exporting === "csv"}
              disabled={exporting !== null}
              onClick={() => void exportAs("csv")}
            >
              {t("systems.lifecycle.suppliers.exportCsv")}
            </SysButton>
          </span>
        </div>
        <span style={LC.text}>
          {t("systems.lifecycle.suppliers.supplier")}: {view.proveedor} · {idName(view.node_id, view.nodo)}
        </span>
        <span title={view.baseline_sha256} style={LC.hint}>
          {t("systems.lifecycle.suppliers.againstBaseline", { ref: view.baseline_ref })} ·{" "}
          <span style={LC.mono}>{truncHash(view.baseline_sha256)}</span>
        </span>
        <Signed labelKey="systems.lifecycle.suppliers.issuedBy" autor={view.autor} fecha={view.fecha} />
        {view.descripcion ? <p style={LC.text}>{view.descripcion}</p> : null}
        {view.nota ? <p style={LC.hint}>{view.nota}</p> : null}
        {view.vigente && view.baseline_version !== version ? (
          <Notice tone="info">
            {t("systems.lifecycle.suppliers.otherBaseline", { ref: view.baseline_ref, current: `${name}@${version}` })}
          </Notice>
        ) : null}
        {view.excluidos.length > 0 ? (
          <p style={LC.hint}>{t("systems.lifecycle.suppliers.excluded", { ids: view.excluidos.join(", ") })}</p>
        ) : null}
        <FindingList findings={view.avisos} title={t("systems.lifecycle.notices")} tone="warning" />
        <RevisionDiff view={view} />
        <p style={LC.hint}>{t("systems.lifecycle.suppliers.judgeHint")}</p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 900, borderCollapse: "collapse", tableLayout: "fixed" }}>
            <caption className="sr-only">{t("systems.lifecycle.suppliers.matrix")}</caption>
            <thead>
              <tr>
                <th scope="col" style={{ ...LC.th, width: "32%" }}>
                  {t("systems.lifecycle.suppliers.row")}
                </th>
                <th scope="col" style={{ ...LC.th, borderLeft: SIDE }}>
                  {t("systems.lifecycle.suppliers.declaration")}
                </th>
                <th scope="col" style={{ ...LC.th, borderLeft: SIDE }}>
                  {t("systems.lifecycle.suppliers.verdict")}
                </th>
                <th scope="col" style={{ ...LC.th, borderLeft: SIDE }}>
                  {t("systems.lifecycle.suppliers.current")}
                </th>
              </tr>
            </thead>
            <tbody>
              {view.items.map((row) => (
                <MatrixRow key={row.item_key} name={name} row={row} editable={view.vigente && !refreshing} onAct={setAct} />
              ))}
            </tbody>
          </table>
        </div>
        <RevisionHistory view={view} />
      </section>
      {dialog && act?.kind === "declare" ? <DeclarationDialog {...dialog} /> : null}
      {dialog && act?.kind === "judge" ? <VerdictDialog {...dialog} /> : null}
    </SysCard>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface SupplierSpecsPanelProps {
  name: string;
  /** Versión en pantalla: de ella sale el alcance de una emisión. El contenedor lo monta con `key` por `name@version`. */
  version: string;
  spec: SystemSpecJson;
  /** Versiones del catálogo; `null` si no se pudo leer. */
  versions: readonly CatalogVersion[] | null;
  /** Tras emitir, declarar o dictaminar: el contenedor reevalúa el veredicto. */
  onLifecycleChanged?: () => void;
}

/** Especificaciones a proveedor de las hojas del sistema y su matriz de cumplimiento (SYS-72). */
export function SupplierSpecsPanel({ name, version, spec, versions, onLifecycleChanged }: SupplierSpecsPanelProps) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [leaf, setLeaf] = useState("");
  const [previewed, setPreviewed] = useState<{ nodeId: string; nonce: number } | null>(null);
  const [chosenSpec, setChosenSpec] = useState("");
  /** `null`: la última, también cuando se emite otra. */
  const [chosenRevision, setChosenRevision] = useState<number | null>(null);
  const read = useCallback(() => getSupplierSpecs(name), [name]);
  const { state, refreshing } = useRead(read, tick);
  const specs = state.status === "ready" ? state.data.especificaciones : [];
  const current = specs.find((s) => s.spec_id === chosenSpec) ?? specs[0] ?? null;
  const revision = current
    ? (current.revisiones.find((r) => r.revision === chosenRevision)?.revision ?? current.revision)
    : null;
  const leaves = leavesOf(spec);
  const retired = (versions ?? []).some((v) => v.version === version && v.retired);

  const reload = () => setTick((n) => n + 1);
  const changed = () => {
    reload();
    onLifecycleChanged?.();
  };
  const showSpec = (specId: string) => {
    setChosenSpec(specId);
    setChosenRevision(null);
  };

  return (
    <div style={{ ...LC.stack, gap: 16 }}>
      <SysCard>
        <div style={LC.stack}>
          <PanelHeader title={t("systems.lifecycle.suppliers.title")} busy={refreshing} onReload={reload} />
          <p style={LC.hint}>{t("systems.lifecycle.humanOnly")}</p>
          {state.status !== "ready" ? (
            <ReadPending state={state} reference={name} onRetry={reload} />
          ) : current === null ? (
            <p style={LC.text}>{t("systems.lifecycle.suppliers.empty")}</p>
          ) : (
            <>
              <div style={LC.grid}>
                <SelectField
                  label={t("systems.lifecycle.suppliers.specId")}
                  value={current.spec_id}
                  onChange={showSpec}
                  options={specs.map((s) => ({ value: s.spec_id, label: `${s.spec_id} · ${s.proveedor} · ${s.node_id}` }))}
                />
                <SelectField
                  label={t("systems.lifecycle.suppliers.revision")}
                  value={String(revision)}
                  onChange={(v) => setChosenRevision(Number(v))}
                  options={[...current.revisiones]
                    .sort((a, b) => b.revision - a.revision)
                    .map((r) => ({
                      value: String(r.revision),
                      label: `${t("systems.lifecycle.suppliers.revisionN", { n: r.revision })} · ${r.baseline_ref} · ${shortDate(r.fecha)}`,
                    }))}
                />
              </div>
              <span style={LC.hint}>
                {current.brechas.length > 0
                  ? t("systems.lifecycle.suppliers.gaps", { n: current.brechas.length })
                  : t("systems.lifecycle.suppliers.noGaps")}
              </span>
            </>
          )}
        </div>
      </SysCard>
      {current && revision !== null ? (
        <RevisionSection
          key={`${current.spec_id}\u0000${revision}`}
          name={name}
          version={version}
          specId={current.spec_id}
          revision={revision}
          tick={tick}
          onStale={reload}
          onChanged={changed}
        />
      ) : null}
      {state.status === "ready" ? (
        <SysCard>
          <div style={LC.stack}>
            <h4 style={LC.h4}>{t("systems.lifecycle.suppliers.prepare", { ref: `${name}@${version}` })}</h4>
            {leaves.length === 0 ? (
              <p style={LC.hint}>{t("systems.lifecycle.suppliers.noLeaves")}</p>
            ) : (
              <div style={{ ...LC.row, alignItems: "flex-end" }}>
                <div style={{ flex: "0 1 420px" }}>
                  <SelectField
                    label={t("systems.lifecycle.suppliers.leaf")}
                    value={leaf}
                    onChange={setLeaf}
                    options={[
                      { value: "", label: t("systems.lifecycle.suppliers.chooseLeaf") },
                      ...leaves.map((n) => ({ value: n.id, label: idName(n.id, n.nombre) })),
                    ]}
                  />
                </div>
                <SysButton
                  variant="secondary"
                  size="compact"
                  icon={Search}
                  disabled={!leaf}
                  onClick={() => setPreviewed((cur) => ({ nodeId: leaf, nonce: (cur?.nonce ?? 0) + 1 }))}
                >
                  {t("systems.lifecycle.suppliers.preview")}
                </SysButton>
              </div>
            )}
            {previewed ? (
              <ScopePreview
                key={previewed.nonce}
                name={name}
                version={version}
                nodeId={previewed.nodeId}
                specs={specs}
                retired={retired}
                onStale={reload}
                onEmitted={(specId) => {
                  setPreviewed(null);
                  setLeaf("");
                  showSpec(specId);
                  changed();
                }}
              />
            ) : null}
          </div>
        </SysCard>
      ) : null}
    </div>
  );
}
