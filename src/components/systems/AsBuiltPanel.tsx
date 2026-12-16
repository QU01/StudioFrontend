"use client";

// Segmento «As-built» de la pestaña «Ciclo de vida y acuerdos» (fase 26, SYS-70; D-540, D-541).
//
// - D-540: cada unidad física enseña siempre la baseline aprobada que la autorizó, y su tabla de previsto y real es
//   contra ella. Otra baseline se compara sólo a petición, en una tabla aparte que nunca sustituye a la primera.
// - D-541: previsto, real, evidencia y estado de cada desviación. La resuelve una persona con justificación y
//   evidencia; si cambia el diseño aprobado, cita una solicitud de cambio que siga abierta o registra una nueva. Si
//   esa solicitud se rechaza después, el servidor vuelve a dar la desviación por abierta y dice por qué (T-26-15).
// - Una medición que no cumple no abre sola una desviación y ningún gate la ve: la fila se señala y ofrece
//   registrarla con sus datos.
// - Hay una fila por requisito que acota la magnitud, así que `magnitud` sola no vale como clave.
//
// Amenazas: T-26-46 (texto del servidor sólo como nodos de texto), T-26-47 (tope de 5 MB) y T-26-48 (sin autor en
// ningún formulario) las cubren las piezas de `LifecycleGatesPanel`.

import { useCallback, useState } from "react";
import { CircleAlert, CircleCheck, CircleDot, CircleX, GitCompare, Plus, ShieldCheck, type LucideIcon } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import {
  compareAsBuiltUnit,
  getAsBuilt,
  listChanges,
  logAsBuiltDeviation,
  recordAsBuiltMeasurement,
  registerAsBuiltUnit,
  resolveAsBuiltDeviation,
} from "@/lib/systems";
import { formatNumber, ruleCopyKey, truncHash } from "@/lib/systemsModel";
import type {
  AsBuiltComparisonRow,
  AsBuiltDeviationState,
  AsBuiltDeviationView,
  AsBuiltReference,
  AsBuiltUnitEntry,
  AsBuiltUnitView,
  AsBuiltViewResponse,
  CatalogVersion,
  ChangeRequestState,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { FindingList } from "./ThreeWayResolution";
import { FOCUS_RING, StatusChip, SysButton, SysCard, type Tone } from "./ui";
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
  useBaselineSpec,
  useRead,
  type EvidenceDraft,
} from "./LifecycleGatesPanel";

/**
 * Unidad de la vista con los campos de su alta. `AsBuiltUnitView` los pierde: hereda de un `Omit` sobre un tipo con
 * firma de índice, que los deja en `unknown`.
 */
export type AsBuiltUnit = AsBuiltUnitView &
  Pick<
    AsBuiltUnitEntry,
    "unit_id" | "node_id" | "autorizacion" | "numero_serie" | "lote" | "fecha" | "nota" | "autor" | "seq" | "sha256"
  >;

/** Las unidades de la vista, en orden de alta. */
export function unitsOf(view: AsBuiltViewResponse): AsBuiltUnit[] {
  return view.unidades as AsBuiltUnit[];
}

const DEVIATION_VISUAL: Record<AsBuiltDeviationState, { tone: Tone; icon: LucideIcon }> = {
  abierta: { tone: "warning", icon: CircleAlert },
  aceptada: { tone: "info", icon: CircleCheck },
  corregida: { tone: "success", icon: CircleCheck },
};

/** Estados en los que una solicitud ya no puede amparar una resolución: el servidor tampoco los admite. */
const CLOSED_CHANGES: readonly ChangeRequestState[] = ["publicada", "rechazada"];

/** Por qué el servidor volvió a abrir una desviación que tenía resolución, o `null` si no la reabrió. */
function reopenedReason(deviation: AsBuiltDeviationView): string | null {
  const reopened = deviation.reapertura as { motivo?: unknown } | null | undefined;
  return typeof reopened?.motivo === "string" ? reopened.motivo : null;
}

/** Número con su unidad; los muy pequeños, en notación científica para que no salgan como 0. */
function quantity(value: number | null | undefined, unit: string | null | undefined, locale: "es" | "en"): string {
  if (value === null || value === undefined) return "—";
  const tiny = value !== 0 && Math.abs(value) < 1e-4;
  const text = tiny ? value.toExponential(4) : formatNumber(value, locale, 6);
  return unit ? `${text} ${unit}` : text;
}

/** El valor tal y como llegó, sin redondear ni separadores: es lo que se guarda en el registro. */
function rawQuantity(value: number | null, unit: string | null): string {
  if (value === null) return "";
  return unit ? `${value} ${unit}` : String(value);
}

/** Un número escrito con punto o con coma decimal; `null` si no es finito. */
function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

type Dismiss = { onClose: (stale: boolean) => void; onDone: () => void };

// ── Alta de una unidad (D-540) ───────────────────────────────────────────────

function RegisterUnitDialog({
  name,
  version,
  spec,
  approved,
  onClose,
  onDone,
}: {
  name: string;
  version: string;
  spec: SystemSpecJson;
  approved: readonly CatalogVersion[];
  onClose: Dismiss["onClose"];
  onDone: (unitId: string) => void;
}) {
  const t = useT();
  const [baseline, setBaseline] = useState(() =>
    approved.some((v) => v.version === version) ? version : (approved[0]?.version ?? ""),
  );
  const [nodeId, setNodeId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [serial, setSerial] = useState("");
  const [batch, setBatch] = useState("");
  const [fecha, setFecha] = useState("");
  const [nota, setNota] = useState("");
  // El componente tiene que existir en la baseline que autoriza, que puede no ser la que está en pantalla.
  const tree = useBaselineSpec(name, baseline, { version, spec });
  const nodes = tree.status === "ready" ? tree.data.product_tree : [];
  return (
    <ActDialog
      title={t("systems.lifecycle.asBuilt.registerTitle")}
      description={t("systems.lifecycle.asBuilt.registerHint")}
      submitLabel={t("systems.lifecycle.asBuilt.register")}
      doneMessage={t("systems.lifecycle.asBuilt.registered", { id: unitId.trim() })}
      check={() => [
        ...(isValidId(unitId) ? [] : [t("systems.lifecycle.needId")]),
        ...(nodes.some((n) => n.id === nodeId) ? [] : [t("systems.lifecycle.asBuilt.needNode")]),
      ]}
      run={() =>
        registerAsBuiltUnit(name, {
          unit_id: unitId.trim(),
          node_id: nodeId,
          baseline_version: baseline,
          numero_serie: serial,
          lote: batch,
          fecha,
          nota,
        })
      }
      onClose={onClose}
      onDone={() => onDone(unitId.trim())}
    >
      <div style={LC.grid}>
        <SelectField
          label={`${t("systems.lifecycle.asBuilt.baseline")} *`}
          value={baseline}
          onChange={(v) => {
            setBaseline(v);
            setNodeId("");
          }}
          options={approved.map((v) => ({ value: v.version, label: `${name}@${v.version}` }))}
        />
        <SelectField
          label={`${t("systems.lifecycle.component")} *`}
          value={nodeId}
          disabled={tree.status !== "ready"}
          onChange={setNodeId}
          options={[
            {
              value: "",
              label: t(tree.status === "loading" ? "systems.lifecycle.loading" : "systems.lifecycle.chooseComponent"),
            },
            ...nodes.map((n) => ({ value: n.id, label: idName(n.id, n.nombre) })),
          ]}
        />
      </div>
      {tree.status === "error" ? (
        <FindingList
          findings={[tree.finding]}
          title={t("systems.lifecycle.baselineFailed", { ref: `${name}@${baseline}` })}
        />
      ) : null}
      <div style={LC.grid}>
        <TextField label={`${t("systems.lifecycle.identifier")} *`} value={unitId} onChange={setUnitId} maxLength={64} mono />
        <TextField label={t("systems.lifecycle.asBuilt.serial")} value={serial} onChange={setSerial} maxLength={MAX_SHORT} mono />
        <TextField label={t("systems.lifecycle.asBuilt.batch")} value={batch} onChange={setBatch} maxLength={MAX_SHORT} mono />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
    </ActDialog>
  );
}

// ── Medición ─────────────────────────────────────────────────────────────────

function MeasurementDialog({
  name,
  unit,
  onClose,
  onDone,
}: { name: string; unit: AsBuiltUnit } & Dismiss) {
  const t = useT();
  const [nombre, setNombre] = useState("");
  const [valor, setValor] = useState("");
  const [unidad, setUnidad] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [fecha, setFecha] = useState("");
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  // Las magnitudes que la comparación ya espera, como sugerencia: el nombre tiene que coincidir para compararse.
  const known = [...new Set((unit.referencia_original?.filas ?? []).map((f) => f.magnitud))];
  return (
    <ActDialog
      title={t("systems.lifecycle.asBuilt.measureTitle", { unit: unit.unit_id })}
      submitLabel={t("systems.lifecycle.asBuilt.measure")}
      doneMessage={t("systems.lifecycle.asBuilt.measured", { name: nombre.trim() })}
      check={() => [
        ...(nombre.trim() ? [] : [t("systems.lifecycle.asBuilt.needQuantity")]),
        ...(parseNumber(valor) === null ? [t("systems.lifecycle.asBuilt.measureNeedValue")] : []),
        ...(unidad.trim() ? [] : [t("systems.lifecycle.asBuilt.needUnit")]),
        ...(hasEvidence(evidence) ? [] : [t("systems.lifecycle.evidence.need")]),
      ]}
      run={() =>
        recordAsBuiltMeasurement(name, unit.unit_id, {
          nombre: nombre.trim(),
          valor: parseNumber(valor) ?? Number.NaN,
          unidad: unidad.trim(),
          descripcion,
          fecha,
          ...evidencePayload(evidence),
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      {known.length > 0 ? (
        <SelectField
          label={t("systems.lifecycle.asBuilt.expectedQuantities")}
          value={known.includes(nombre) ? nombre : ""}
          onChange={setNombre}
          options={[
            { value: "", label: t("systems.lifecycle.asBuilt.otherQuantity") },
            ...known.map((k) => ({ value: k, label: k })),
          ]}
        />
      ) : null}
      <TextField
        label={`${t("systems.lifecycle.asBuilt.measureName")} *`}
        hint={t("systems.lifecycle.asBuilt.measureNameHint")}
        value={nombre}
        onChange={setNombre}
        maxLength={MAX_SHORT}
        mono
      />
      <div style={LC.grid}>
        <TextField label={`${t("systems.lifecycle.asBuilt.measureValue")} *`} value={valor} onChange={setValor} maxLength={40} mono />
        <TextField label={`${t("systems.lifecycle.asBuilt.measureUnit")} *`} value={unidad} onChange={setUnidad} maxLength={64} mono />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField label={t("systems.lifecycle.description")} value={descripcion} onChange={setDescripcion} rows={2} />
      <EvidenceFields value={evidence} onChange={setEvidence} />
    </ActDialog>
  );
}

// ── Desviaciones (D-541) ─────────────────────────────────────────────────────

type DeviationPrefill = { campo: string; esperado: string; real: string; refIds: string[] };

const NO_PREFILL: DeviationPrefill = { campo: "", esperado: "", real: "", refIds: [] };

function LogDeviationDialog({
  name,
  unitId,
  existingIds,
  prefill,
  onClose,
  onDone,
}: { name: string; unitId: string; existingIds: readonly string[]; prefill: DeviationPrefill } & Dismiss) {
  const t = useT();
  const [id, setId] = useState(() => nextId("DEV", existingIds));
  const [campo, setCampo] = useState(prefill.campo);
  const [esperado, setEsperado] = useState(prefill.esperado);
  const [real, setReal] = useState(prefill.real);
  const [justificacion, setJustificacion] = useState("");
  const [refs, setRefs] = useState(prefill.refIds.join(", "));
  const [fecha, setFecha] = useState("");
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  return (
    <ActDialog
      title={t("systems.lifecycle.asBuilt.logTitle", { unit: unitId })}
      submitLabel={t("systems.lifecycle.asBuilt.logDeviation")}
      doneMessage={t("systems.lifecycle.asBuilt.logged", { id: id.trim() })}
      check={() => [
        ...(isValidId(id) ? [] : [t("systems.lifecycle.needId")]),
        ...(campo.trim() && esperado.trim() && real.trim() ? [] : [t("systems.lifecycle.asBuilt.needDeviationData")]),
      ]}
      run={() =>
        logAsBuiltDeviation(name, unitId, {
          deviation_id: id.trim(),
          campo: campo.trim(),
          esperado: esperado.trim(),
          real: real.trim(),
          justificacion,
          ref_ids: refs
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          fecha,
          ...evidencePayload(evidence),
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <div style={LC.grid}>
        <TextField label={`${t("systems.lifecycle.identifier")} *`} value={id} onChange={setId} maxLength={64} mono />
        <TextField label={`${t("systems.lifecycle.asBuilt.field")} *`} value={campo} onChange={setCampo} maxLength={MAX_SHORT} mono />
      </div>
      <div style={LC.grid}>
        <TextField label={`${t("systems.lifecycle.asBuilt.expected")} *`} value={esperado} onChange={setEsperado} mono />
        <TextField label={`${t("systems.lifecycle.asBuilt.actual")} *`} value={real} onChange={setReal} mono />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField label={t("systems.lifecycle.asBuilt.justification")} value={justificacion} onChange={setJustificacion} rows={2} />
      <TextField
        label={t("systems.lifecycle.asBuilt.elements")}
        hint={t("systems.lifecycle.asBuilt.elementsHint")}
        value={refs}
        onChange={setRefs}
        mono
      />
      <EvidenceFields value={evidence} onChange={setEvidence} required={false} />
    </ActDialog>
  );
}

function ResolveDeviationDialog({
  name,
  deviation,
  onClose,
  onDone,
}: { name: string; deviation: AsBuiltDeviationView } & Dismiss) {
  const t = useT();
  const [estado, setEstado] = useState<"aceptada" | "corregida">("aceptada");
  const [justificacion, setJustificacion] = useState("");
  const [fecha, setFecha] = useState("");
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  const [changesDesign, setChangesDesign] = useState(false);
  const [existing, setExisting] = useState("");
  const [newId, setNewId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [retries, setRetries] = useState(0);
  // `listChanges` da `null` si la lectura falla: no es lo mismo que no tener solicitudes.
  const readChanges = useCallback(async () => {
    const data = await listChanges(name);
    if (!data || !Array.isArray(data.solicitudes)) throw new Error(t("systems.changes.list.loadFailed", { name }));
    return data.solicitudes;
  }, [name, t]);
  const { state: changes, refreshing } = useRead(readChanges, retries);
  const filed = changes.status === "ready" ? changes.data : [];
  const open = filed.filter((c) => !CLOSED_CHANGES.includes(c.estado));
  const crId = existing || newId.trim();
  // El servidor enlazaría la que ya existe sin usar el título: se elige de la lista, no se escribe.
  const taken = !existing && filed.some((c) => c.cr_id.toLowerCase() === crId.toLowerCase());
  const needsTitle = changesDesign && !existing;
  return (
    <ActDialog
      title={t("systems.lifecycle.asBuilt.resolveTitle", { id: deviation.deviation_id })}
      submitLabel={t("systems.lifecycle.asBuilt.resolveSubmit")}
      doneMessage={t("systems.lifecycle.asBuilt.resolved", { id: deviation.deviation_id })}
      final
      check={() => [
        ...(justificacion.trim() ? [] : [t("systems.lifecycle.asBuilt.resolveNeedJustification")]),
        ...(hasEvidence(evidence) ? [] : [t("systems.lifecycle.evidence.need")]),
        ...(changesDesign && changes.status !== "ready"
          ? [t(changes.status === "error" ? "systems.changes.list.loadFailed" : "systems.changes.list.loading", { name })]
          : []),
        ...(changesDesign && changes.status === "ready" && !isValidId(crId) ? [t("systems.lifecycle.asBuilt.crNeed")] : []),
        ...(changesDesign && taken ? [t("systems.rules.solicitud_duplicada")] : []),
        ...(needsTitle && changes.status === "ready" && !newTitle.trim() ? [t("systems.lifecycle.asBuilt.crNeedTitle")] : []),
      ]}
      run={() =>
        resolveAsBuiltDeviation(name, deviation.deviation_id, {
          estado,
          justificacion: justificacion.trim(),
          requiere_cambio_diseno: changesDesign,
          cr_id: changesDesign ? crId : null,
          cr_titulo: needsTitle ? newTitle.trim() : null,
          fecha,
          ...evidencePayload(evidence),
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>
        <span style={LC.mono}>{deviation.campo}</span> · {t("systems.lifecycle.asBuilt.expected")}: {deviation.esperado} ·{" "}
        {t("systems.lifecycle.asBuilt.actual")}: {deviation.real}
      </p>
      <div style={LC.grid}>
        <SelectField
          label={`${t("systems.lifecycle.asBuilt.resolution")} *`}
          value={estado}
          onChange={(v) => setEstado(v as "aceptada" | "corregida")}
          options={(["aceptada", "corregida"] as const).map((s) => ({
            value: s,
            label: t(`systems.lifecycle.asBuilt.deviationStates.${s}`),
          }))}
        />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField
        label={`${t("systems.lifecycle.asBuilt.justification")} *`}
        value={justificacion}
        onChange={setJustificacion}
        rows={3}
      />
      <label style={{ display: "inline-flex", alignItems: "flex-start", gap: 8, fontSize: 14, cursor: "pointer" }}>
        <input
          type="checkbox"
          checked={changesDesign}
          onChange={(e) => setChangesDesign(e.target.checked)}
          className={FOCUS_RING}
          style={{ marginTop: 3 }}
        />
        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span>{t("systems.lifecycle.asBuilt.changesDesign")}</span>
          <span style={LC.hint}>{t("systems.lifecycle.asBuilt.changesDesignHint")}</span>
        </span>
      </label>
      {changesDesign && changes.status !== "ready" ? (
        <div style={LC.item}>
          <ReadPending
            state={refreshing ? { status: "loading" } : changes}
            reference={name}
            onRetry={() => setRetries((n) => n + 1)}
          />
        </div>
      ) : null}
      {changesDesign && changes.status === "ready" ? (
        <div style={LC.item}>
          <SelectField
            label={`${t("systems.lifecycle.asBuilt.crId")} *`}
            value={existing}
            onChange={setExisting}
            options={[
              { value: "", label: t("systems.lifecycle.asBuilt.crNew") },
              ...open.map((c) => ({
                value: c.cr_id,
                label: `${idName(c.cr_id, c.titulo)} · ${t(`systems.changes.states.${c.estado}`)}`,
              })),
            ]}
          />
          {existing ? null : (
            <div style={LC.grid}>
              <TextField
                label={`${t("systems.lifecycle.identifier")} *`}
                hint={t("systems.changes.file.crIdHint")}
                value={newId}
                onChange={setNewId}
                maxLength={64}
                mono
              />
              <TextField label={`${t("systems.lifecycle.asBuilt.crTitle")} *`} value={newTitle} onChange={setNewTitle} />
            </div>
          )}
        </div>
      ) : null}
      <EvidenceFields value={evidence} onChange={setEvidence} />
    </ActDialog>
  );
}

// ── Previsto frente a real ───────────────────────────────────────────────────

function requirementText(row: AsBuiltComparisonRow, locale: "es" | "en"): string | null {
  const r = row.requisito;
  if (!r) return null;
  const tol = r.tol === null ? "" : ` ± ${quantity(r.tol, null, locale)}`;
  return `${r.id}: ${r.op} ${quantity(r.valor, r.unidad, locale)}${tol}`;
}

function ComparisonTable({
  name,
  unit,
  reference,
  onLog,
}: {
  name: string;
  unit: AsBuiltUnit;
  reference: AsBuiltReference;
  /** Sólo frente a la baseline que autorizó la unidad: una desviación es siempre contra ella. */
  onLog?: (prefill: DeviationPrefill) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const bySeq = new Map(unit.mediciones.map((m) => [m.seq, m]));

  const prefillOf = (row: AsBuiltComparisonRow): DeviationPrefill => ({
    // El nombre con el que se midió: así el servidor reconoce la desviación en su fila.
    campo: (row.medicion_seq === null ? null : bySeq.get(row.medicion_seq)?.magnitud.nombre) ?? row.magnitud,
    esperado: row.requisito
      ? `${row.requisito.op} ${rawQuantity(row.requisito.valor, row.requisito.unidad)}`
      : rawQuantity(row.esperado, row.unidad_esperada),
    real: rawQuantity(row.real, row.unidad_real),
    refIds: row.requisito ? [row.requisito.id] : [],
  });

  const result = (row: AsBuiltComparisonRow) => {
    if (row.cumple === null) {
      const key = ruleCopyKey(row.regla_comparacion);
      return (
        <>
          <StatusChip tone="neutral" icon={CircleDot} label={t("systems.lifecycle.asBuilt.notJudged")} />
          <span style={LC.hint}>{key ? t(key) : row.regla_comparacion}</span>
        </>
      );
    }
    const key = row.cumple ? null : ruleCopyKey(row.regla_comparacion);
    return (
      <>
        <StatusChip
          tone={row.cumple ? "success" : "error"}
          icon={row.cumple ? CircleCheck : CircleX}
          label={t(row.cumple ? "systems.lifecycle.asBuilt.meets" : "systems.lifecycle.asBuilt.notMeets")}
        />
        {row.dentro_de_tol ? <span style={LC.hint}>{t("systems.lifecycle.asBuilt.withinTol")}</span> : null}
        {row.margen === null ? null : (
          <span style={LC.hint}>
            {t("systems.lifecycle.asBuilt.margin")}: {quantity(row.margen, null, locale)}
          </span>
        )}
        {key ? <span style={LC.hint}>{t(key)}</span> : null}
      </>
    );
  };

  return (
    <div style={LC.stack}>
      <FindingList findings={reference.avisos} title={t("systems.lifecycle.notices")} tone="warning" />
      {reference.filas.length === 0 ? (
        <p style={LC.hint}>{t("systems.lifecycle.asBuilt.comparisonEmpty")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["magnitude", "expected", "actual", "converted"].map((k) => (
                  <th key={k} scope="col" style={LC.th}>
                    {t(`systems.lifecycle.asBuilt.${k}`)}
                  </th>
                ))}
                <th scope="col" style={LC.th}>
                  {t("systems.lifecycle.evidence.label")}
                </th>
                <th scope="col" style={LC.th}>
                  {t("systems.lifecycle.asBuilt.result")}
                </th>
              </tr>
            </thead>
            <tbody>
              {reference.filas.map((row, i) => {
                const measurement = row.medicion_seq === null ? null : bySeq.get(row.medicion_seq);
                const unlogged = row.cumple === false && row.desviacion === null;
                const requirement = requirementText(row, locale);
                return (
                  <tr key={`${row.magnitud}\u0000${row.requisito?.id ?? ""}\u0000${i}`}>
                    <td style={{ ...LC.td, ...LC.mono }}>{row.magnitud}</td>
                    <td style={LC.td}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span>{quantity(row.esperado, row.unidad_esperada, locale)}</span>
                        {row.esperado_por_modo ? (
                          <span style={LC.hint}>
                            {t("systems.lifecycle.asBuilt.expectedByMode")}:{" "}
                            {Object.entries(row.esperado_por_modo)
                              .map(([mode, v]) => `${mode} = ${typeof v === "number" ? quantity(v, null, locale) : String(v)}`)
                              .join(" · ")}
                          </span>
                        ) : null}
                        {row.origen_esperado ? (
                          <span style={LC.hint}>
                            {t("systems.lifecycle.asBuilt.expectedSource")}:{" "}
                            {t(`systems.lifecycle.asBuilt.sources.${row.origen_esperado}`)}
                          </span>
                        ) : null}
                        {requirement ? <span style={{ ...LC.hint, ...LC.mono }}>{requirement}</span> : null}
                      </div>
                    </td>
                    <td style={LC.td}>{quantity(row.real, row.unidad_real, locale)}</td>
                    <td style={LC.td}>
                      {quantity(row.real_convertido, row.real_convertido === null ? null : row.unidad_esperada, locale)}
                    </td>
                    <td style={LC.td}>
                      <EvidenceLink name={name} area="as-built" evidence={measurement?.evidencia} />
                    </td>
                    <td style={LC.td}>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                        {result(row)}
                        {row.desviacion ? (
                          <StatusChip
                            {...(DEVIATION_VISUAL[row.desviacion.estado] ?? DEVIATION_VISUAL.abierta)}
                            label={`${row.desviacion.deviation_id} · ${t(
                              `systems.lifecycle.asBuilt.deviationStates.${row.desviacion.estado}`,
                            )}`}
                          />
                        ) : null}
                        {unlogged && onLog ? (
                          <>
                            <span style={LC.hint}>{t("systems.lifecycle.asBuilt.unlogged")}</span>
                            <SysButton variant="secondary" size="compact" icon={Plus} onClick={() => onLog(prefillOf(row))}>
                              {t("systems.lifecycle.asBuilt.logDeviation")}
                            </SysButton>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DeviationsTable({
  name,
  unit,
  busy,
  onResolve,
}: {
  name: string;
  unit: AsBuiltUnit;
  busy: boolean;
  onResolve: (d: AsBuiltDeviationView) => void;
}) {
  const t = useT();
  if (unit.desviaciones.length === 0) return <p style={LC.hint}>{t("systems.lifecycle.asBuilt.deviationsEmpty")}</p>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.identifier")}
            </th>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.asBuilt.expected")}
            </th>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.asBuilt.actual")}
            </th>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.evidence.label")}
            </th>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.asBuilt.resolution")}
            </th>
          </tr>
        </thead>
        <tbody>
          {unit.desviaciones.map((d) => {
            const r = d.resolucion;
            const reopened = reopenedReason(d);
            return (
              <tr key={d.deviation_id}>
                <td style={LC.td}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ ...LC.mono, fontWeight: 600 }}>{d.deviation_id}</span>
                    <span style={LC.mono}>{d.campo}</span>
                    {d.justificacion ? <span style={LC.hint}>{d.justificacion}</span> : null}
                    {d.ref_ids.length > 0 ? <span style={{ ...LC.hint, ...LC.mono }}>{d.ref_ids.join(", ")}</span> : null}
                    <Signed labelKey="systems.lifecycle.recordedBy" autor={d.autor} fecha={d.fecha} />
                  </div>
                </td>
                <td style={LC.td}>{d.esperado}</td>
                <td style={LC.td}>{d.real}</td>
                <td style={LC.td}>
                  <EvidenceLink name={name} area="as-built" evidence={d.evidencia} />
                </td>
                <td style={LC.td}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                    <StatusChip
                      {...(DEVIATION_VISUAL[d.estado] ?? DEVIATION_VISUAL.abierta)}
                      label={t(`systems.lifecycle.asBuilt.deviationStates.${d.estado}`)}
                    />
                    {r ? (
                      <>
                        <span style={LC.text}>{r.justificacion}</span>
                        {r.cr_id ? (
                          <span style={{ ...LC.hint, ...LC.mono }}>{t("systems.lifecycle.asBuilt.crLinked", { id: r.cr_id })}</span>
                        ) : null}
                        <EvidenceLink name={name} area="as-built" evidence={r.evidencia} />
                        <Signed labelKey="systems.lifecycle.asBuilt.resolvedBy" autor={r.autor} fecha={r.fecha} />
                      </>
                    ) : (
                      <>
                        {reopened ? <span style={LC.text}>{reopened}</span> : null}
                        <SysButton variant="secondary" size="compact" disabled={busy} onClick={() => onResolve(d)}>
                          {t("systems.lifecycle.asBuilt.resolve")}
                        </SysButton>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** La comparación a petición, en su propia tabla. Si falla, la original sigue en pantalla (D-540). */
function OnDemandComparison({ name, unit, compareVersion, tick }: { name: string; unit: AsBuiltUnit; compareVersion: string; tick: number }) {
  const t = useT();
  const [retries, setRetries] = useState(0);
  const read = useCallback(() => compareAsBuiltUnit(name, unit.unit_id, compareVersion), [name, unit.unit_id, compareVersion]);
  const { state } = useRead(read, tick + retries);
  const requested = state.status === "ready" ? state.data.comparacion_solicitada : null;
  return (
    <section style={LC.stack} aria-label={t("systems.lifecycle.asBuilt.compareOnDemand", { ref: `${name}@${compareVersion}` })}>
      <div style={LC.row}>
        <h4 style={LC.h4}>{t("systems.lifecycle.asBuilt.compareOnDemand", { ref: `${name}@${compareVersion}` })}</h4>
        {requested ? (
          <span title={requested.baseline_sha256} style={{ ...LC.hint, ...LC.mono }}>
            {truncHash(requested.baseline_sha256)}
          </span>
        ) : null}
        {requested && !requested.aprobada ? (
          <StatusChip tone="warning" icon={CircleAlert} label={t("systems.lifecycle.asBuilt.notApproved")} />
        ) : null}
      </div>
      {state.status !== "ready" ? (
        <ReadPending state={state} reference={`${name}@${compareVersion}`} onRetry={() => setRetries((n) => n + 1)} />
      ) : requested ? (
        <ComparisonTable name={name} unit={unit} reference={requested} />
      ) : (
        <p style={LC.hint}>{t("systems.lifecycle.asBuilt.compareFailed")}</p>
      )}
    </section>
  );
}

// ── Unidad ───────────────────────────────────────────────────────────────────

interface UnitSectionProps {
  name: string;
  versions: readonly CatalogVersion[];
  /** Desviaciones de todo el sistema: sus ids no se repiten entre unidades. */
  existingIds: readonly string[];
  tick: number;
  onStale: () => void;
  onChanged: () => void;
}

/** Lee la unidad elegida con su comparación, que sólo viene si se pide la unidad. */
function UnitSection({ unitId, ...props }: UnitSectionProps & { unitId: string }) {
  const { name, tick, onStale } = props;
  const read = useCallback(() => getAsBuilt(name, { unitId }), [name, unitId]);
  const { state, refreshing } = useRead(read, tick);
  const unit = state.status === "ready" ? unitsOf(state.data)[0] : undefined;
  if (unit) return <UnitDetail unit={unit} busy={refreshing} {...props} />;
  return (
    <SysCard>
      <ReadPending state={state.status === "ready" ? { status: "loading" } : state} reference={unitId} onRetry={onStale} />
    </SysCard>
  );
}

type UnitAct =
  | { kind: "measure" }
  | { kind: "log"; prefill: DeviationPrefill }
  | { kind: "resolve"; deviation: AsBuiltDeviationView };

function UnitDetail({
  name,
  unit,
  versions,
  existingIds,
  tick,
  busy,
  onStale,
  onChanged,
}: UnitSectionProps & { unit: AsBuiltUnit; busy: boolean }) {
  const t = useT();
  const [act, setAct] = useState<UnitAct | null>(null);
  const [compareVersion, setCompareVersion] = useState("");
  const { autorizacion, referencia_original: original } = unit;
  const dismiss: Dismiss = {
    onClose: (stale) => {
      setAct(null);
      if (stale) onStale();
    },
    onDone: () => {
      setAct(null);
      onChanged();
    },
  };
  const others = versions.filter((v) => v.version !== autorizacion.baseline_version && !v.retired);
  const measurements = [...unit.mediciones].sort((a, b) => b.seq - a.seq);

  return (
    <>
      <SysCard>
        <section aria-label={unit.unit_id} style={LC.stack}>
          <div style={LC.row}>
            <span style={{ ...LC.mono, fontSize: 14, fontWeight: 600 }}>{unit.unit_id}</span>
            <span style={LC.hint}>
              {t("systems.lifecycle.component")}: <span style={LC.mono}>{unit.node_id}</span>
            </span>
            {unit.numero_serie ? (
              <span style={LC.hint}>
                {t("systems.lifecycle.asBuilt.serial")}: <span style={LC.mono}>{unit.numero_serie}</span>
              </span>
            ) : null}
            {unit.lote ? (
              <span style={LC.hint}>
                {t("systems.lifecycle.asBuilt.batch")}: <span style={LC.mono}>{unit.lote}</span>
              </span>
            ) : null}
            <Signed labelKey="systems.lifecycle.recordedBy" autor={unit.autor} fecha={unit.fecha} />
          </div>
          {unit.nota ? <p style={LC.hint}>{unit.nota}</p> : null}
          {/* D-540: la baseline que la autorizó está siempre a la vista, también con otra comparación abierta. */}
          <div style={LC.item}>
            <div style={LC.row}>
              <StatusChip
                tone="info"
                icon={ShieldCheck}
                label={`${t("systems.lifecycle.asBuilt.reference")}: ${autorizacion.baseline_ref}`}
              />
              <span title={autorizacion.baseline_sha256} style={{ ...LC.hint, ...LC.mono }}>
                {truncHash(autorizacion.baseline_sha256)}
              </span>
              {original && !original.aprobada ? (
                <StatusChip tone="warning" icon={CircleAlert} label={t("systems.lifecycle.asBuilt.notApprovedNow")} />
              ) : null}
            </div>
            <p style={LC.hint}>{t("systems.lifecycle.asBuilt.referenceHint")}</p>
          </div>
          <div style={LC.row}>
            <SysButton variant="secondary" size="compact" icon={Plus} disabled={busy} onClick={() => setAct({ kind: "measure" })}>
              {t("systems.lifecycle.asBuilt.measure")}
            </SysButton>
            <SysButton
              variant="secondary"
              size="compact"
              icon={Plus}
              disabled={busy}
              onClick={() => setAct({ kind: "log", prefill: NO_PREFILL })}
            >
              {t("systems.lifecycle.asBuilt.logDeviation")}
            </SysButton>
          </div>
        </section>
      </SysCard>
      <SysCard>
        <section style={LC.stack} aria-label={t("systems.lifecycle.asBuilt.compareOriginal", { ref: autorizacion.baseline_ref })}>
          <h4 style={LC.h4}>{t("systems.lifecycle.asBuilt.compareOriginal", { ref: autorizacion.baseline_ref })}</h4>
          {original ? (
            <ComparisonTable name={name} unit={unit} reference={original} onLog={(prefill) => setAct({ kind: "log", prefill })} />
          ) : (
            <p style={LC.hint}>{t("systems.lifecycle.asBuilt.compareFailed")}</p>
          )}
        </section>
      </SysCard>
      <SysCard>
        <div style={LC.stack}>
          <div style={{ maxWidth: 420 }}>
            <SelectField
              label={t("systems.lifecycle.asBuilt.compareWith")}
              value={compareVersion}
              onChange={setCompareVersion}
              options={[
                { value: "", label: t("systems.lifecycle.asBuilt.compareNone") },
                ...others.map((v) => ({
                  value: v.version,
                  label:
                    v.aprobacion.estado === "aprobado"
                      ? `${name}@${v.version}`
                      : `${name}@${v.version} · ${t("systems.lifecycle.asBuilt.notApproved")}`,
                })),
              ]}
            />
          </div>
          {compareVersion ? (
            <OnDemandComparison name={name} unit={unit} compareVersion={compareVersion} tick={tick} />
          ) : (
            <span style={LC.row}>
              <GitCompare size={14} aria-hidden />
              <span style={LC.hint}>{t("systems.lifecycle.asBuilt.compareHint")}</span>
            </span>
          )}
        </div>
      </SysCard>
      <SysCard>
        <section aria-label={t("systems.lifecycle.asBuilt.deviations")} style={LC.stack}>
          <h4 style={LC.h4}>{t("systems.lifecycle.asBuilt.deviations")}</h4>
          <DeviationsTable name={name} unit={unit} busy={busy} onResolve={(deviation) => setAct({ kind: "resolve", deviation })} />
        </section>
      </SysCard>
      {measurements.length > 0 ? (
        <SysCard>
          <Collapsible title={`${t("systems.lifecycle.asBuilt.measurements")} (${measurements.length})`}>
            <ul style={LC.list}>
              {measurements.map((m) => (
                <li key={m.seq} style={LC.item}>
                  <MeasurementText magnitud={m.magnitud} />
                  <EvidenceLink name={name} area="as-built" evidence={m.evidencia} />
                  <Signed labelKey="systems.lifecycle.recordedBy" autor={m.autor} fecha={m.fecha} />
                </li>
              ))}
            </ul>
          </Collapsible>
        </SysCard>
      ) : null}
      {act?.kind === "measure" ? <MeasurementDialog name={name} unit={unit} {...dismiss} /> : null}
      {act?.kind === "log" ? (
        <LogDeviationDialog name={name} unitId={unit.unit_id} existingIds={existingIds} prefill={act.prefill} {...dismiss} />
      ) : null}
      {act?.kind === "resolve" ? <ResolveDeviationDialog name={name} deviation={act.deviation} {...dismiss} /> : null}
    </>
  );
}

function MeasurementText({ magnitud }: { magnitud: { nombre: string; valor: number; unidad: string; descripcion: string } }) {
  const { locale } = useLocale();
  return (
    <>
      <span style={LC.text}>
        <span style={LC.mono}>{magnitud.nombre}</span> = {quantity(magnitud.valor, magnitud.unidad, locale)}
      </span>
      {magnitud.descripcion ? <span style={LC.hint}>{magnitud.descripcion}</span> : null}
    </>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface AsBuiltPanelProps {
  name: string;
  /** Versión en pantalla. El contenedor lo monta con `key` por `name@version`. */
  version: string;
  spec: SystemSpecJson;
  /** Versiones del catálogo; `null` si no se pudo leer. */
  versions: readonly CatalogVersion[] | null;
  /** Tras registrar algo: el contenedor reevalúa el veredicto. */
  onLifecycleChanged?: () => void;
}

/** Unidades físicas del sistema frente a la baseline que autorizó cada una (SYS-70). */
export function AsBuiltPanel({ name, version, spec, versions, onLifecycleChanged }: AsBuiltPanelProps) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [chosen, setChosen] = useState("");
  const [registering, setRegistering] = useState(false);
  const readList = useCallback(() => getAsBuilt(name), [name]);
  const list = useRead(readList, tick);
  const units = list.state.status === "ready" ? unitsOf(list.state.data) : [];
  const unitId = units.some((u) => u.unit_id === chosen) ? chosen : (units[0]?.unit_id ?? null);
  const approved = (versions ?? []).filter((v) => v.aprobacion.estado === "aprobado" && !v.retired);

  const reload = () => setTick((n) => n + 1);
  const changed = () => {
    reload();
    onLifecycleChanged?.();
  };

  return (
    <div style={{ ...LC.stack, gap: 16 }}>
      <SysCard>
        <div style={LC.stack}>
          <PanelHeader title={t("systems.lifecycle.asBuilt.title")} busy={list.refreshing} onReload={reload}>
            <SysButton
              variant="primary"
              size="compact"
              icon={Plus}
              disabled={approved.length === 0}
              onClick={() => setRegistering(true)}
            >
              {t("systems.lifecycle.asBuilt.register")}
            </SysButton>
          </PanelHeader>
          <p style={LC.hint}>{t("systems.lifecycle.humanOnly")}</p>
          {approved.length === 0 ? (
            <Notice tone="info">
              {t(versions === null ? "systems.lifecycle.versionsFailed" : "systems.lifecycle.asBuilt.noApproved")}
            </Notice>
          ) : null}
          {list.state.status !== "ready" ? (
            <ReadPending state={list.state} reference={name} onRetry={reload} />
          ) : units.length === 0 ? (
            <p style={LC.text}>{t("systems.lifecycle.asBuilt.empty")}</p>
          ) : (
            <div style={{ maxWidth: 420 }}>
              <SelectField
                label={t("systems.lifecycle.asBuilt.unit")}
                value={unitId ?? ""}
                onChange={setChosen}
                options={units.map((u) => {
                  const open = u.desviaciones.filter((d) => d.estado === "abierta").length;
                  const label = [u.unit_id, u.node_id, u.numero_serie].filter(Boolean).join(" · ");
                  return {
                    value: u.unit_id,
                    label: open > 0 ? `${label} · ${t("systems.lifecycle.asBuilt.openDeviations", { n: open })}` : label,
                  };
                })}
              />
            </div>
          )}
        </div>
      </SysCard>
      {unitId === null ? null : (
        <UnitSection
          key={unitId}
          name={name}
          unitId={unitId}
          versions={versions ?? []}
          existingIds={units.flatMap((u) => u.desviaciones.map((d) => d.deviation_id))}
          tick={tick}
          onStale={reload}
          onChanged={changed}
        />
      )}
      {registering ? (
        <RegisterUnitDialog
          name={name}
          version={version}
          spec={spec}
          approved={approved}
          onClose={(stale) => {
            setRegistering(false);
            if (stale) reload();
          }}
          onDone={(id) => {
            setRegistering(false);
            setChosen(id);
            changed();
          }}
        />
      ) : null}
    </div>
  );
}
