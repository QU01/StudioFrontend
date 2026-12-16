"use client";

// Segmentos «Entrega» y «Operación y sostenimiento» de «Ciclo de vida y acuerdos» (fase 26, SYS-71; D-542, D-543).
//
// - D-542: lista de entrega de cada unidad, con los puntos obligatorios y los opcionales a la vista. Cerrarla pide que
//   todos los obligatorios estén confirmados con responsable y evidencia; los opcionales abiertos se nombran antes y
//   después del cierre. Una unidad construida que no ha iniciado su lista se señala: cuenta como entrega pendiente.
// - D-543: una incidencia se abre sin saber aún el modo ni el requisito; al cerrarla se completan o se justifica por
//   qué no aplican. Las tareas de mantenimiento y de retiro van ligadas a componentes. Todo cierre pide responsable,
//   acción realizada y evidencia.
// - Los cierres no se pueden reabrir: cada uno pide una confirmación expresa.
// - Los nodos, modos y requisitos que se ofrecen son los de la baseline que rige el acto (la que autorizó la unidad o,
//   sin unidad, la última publicada), que es contra la que los comprueba el servidor.
// - Lo que una baseline declara cerrado o terminado no lo está hasta que una persona registra el cierre, y se dice.
//
// Amenazas: T-26-46, T-26-47 y T-26-48 las cubren las piezas de `LifecycleGatesPanel` (texto como nodos de React, tope
// de 5 MB y ningún campo de autor).

import { useCallback, useId, useState } from "react";
import { CircleAlert, CircleCheck, CircleDot, CircleX, FileText, Plus, Trash2, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  closeDeliveryChecklist,
  closeDisposalTask,
  closeMaintenanceTask,
  closeOperationalIncident,
  confirmDeliveryItem,
  getAsBuilt,
  getOperations,
  initDeliveryChecklist,
  openOperationalIncident,
  registerDisposalTask,
  registerMaintenanceTask,
  updateDisposalTask,
  updateMaintenanceTask,
  updateOperationalIncident,
  type LifecycleEvidenceArea,
} from "@/lib/systems";
import type {
  CatalogVersion,
  DeliveryChecklistView,
  DeliveryItemState,
  DeliveryItemView,
  IncidentSeverity,
  IncidentState,
  LifecycleTaskState,
  LifecycleTaskView,
  OperationalIncidentView,
  OperationalRecordView,
  OperationsViewResponse,
  SystemLedgerEntry,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { FindingList } from "./ThreeWayResolution";
import { FOCUS_RING, StatusChip, SysButton, SysCard, type Tone } from "./ui";
import { unitsOf, type AsBuiltUnit } from "./AsBuiltPanel";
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
  useBaselineSpec,
  useRead,
  who,
  type EvidenceDraft,
} from "./LifecycleGatesPanel";

type Dismiss = { onClose: (stale: boolean) => void; onDone: () => void };

/** La versión y la spec en pantalla, para no volver a pedir la baseline que ya está cargada. */
type OnScreen = { version: string; spec: SystemSpecJson };

/** Última baseline publicada sin retirar: la que rige un acto que no es de ninguna unidad. */
function latestPublished(versions: readonly CatalogVersion[] | null): string | null {
  const live = (versions ?? []).filter((v) => !v.retired);
  const at = (v: CatalogVersion) => (v.published_at ? Date.parse(v.published_at) || 0 : 0);
  return (live.length > 0 ? live : (versions ?? [])).reduce<CatalogVersion | null>(
    (last, v) => (last === null || at(v) > at(last) ? v : last),
    null,
  )?.version ?? null;
}

// ── Elegir elementos de la baseline ──────────────────────────────────────────

type Option = { id: string; label: string };

function nodeOptions(spec: SystemSpecJson): Option[] {
  return spec.product_tree.map((n) => ({ id: n.id, label: idName(n.id, n.nombre) }));
}

function modeOptions(spec: SystemSpecJson): Option[] {
  return (spec.modes ?? []).filter((m) => m.estado !== "retirado").map((m) => ({ id: m.id, label: idName(m.id, m.nombre) }));
}

function requirementOptions(spec: SystemSpecJson): Option[] {
  return spec.requirements.filter((r) => r.estado !== "retirado").map((r) => ({ id: r.id, label: idName(r.id, r.texto) }));
}

/** Casillas de una lista larga, con filtro. Los `locked` ya están registrados: se ven marcados y no se quitan. */
function CheckList({
  legend,
  options,
  value,
  onChange,
  locked = [],
}: {
  legend: string;
  options: readonly Option[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  locked?: readonly string[];
}) {
  const t = useT();
  const uid = useId();
  const [filter, setFilter] = useState("");
  const fixed = new Set(locked);
  const known = new Set(options.map((o) => o.id));
  const all = [...locked.filter((id) => !known.has(id)).map((id) => ({ id, label: id })), ...options];
  const needle = filter.trim().toLowerCase();
  const shown = needle ? all.filter((o) => o.label.toLowerCase().includes(needle)) : all;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <fieldset style={{ border: "none", margin: 0, padding: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <legend style={{ ...LC.label, padding: 0, marginBottom: 4 }}>
        {legend} ({new Set([...locked, ...value]).size})
      </legend>
      {all.length > 8 ? (
        <input
          id={`${uid}-filter`}
          type="search"
          value={filter}
          aria-label={t("systems.lifecycle.filterAria", { list: legend })}
          placeholder={t("systems.lifecycle.filter")}
          onChange={(e) => setFilter(e.target.value)}
          className={FOCUS_RING}
          style={LC.input}
        />
      ) : null}
      <div style={{ maxHeight: 160, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
        {shown.length === 0 ? <span style={LC.hint}>{t("systems.lifecycle.noOptions")}</span> : null}
        {shown.map((o) => (
          <label key={o.id} style={{ ...LC.text, display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={fixed.has(o.id) || value.includes(o.id)}
              disabled={fixed.has(o.id)}
              onChange={() => toggle(o.id)}
              className={FOCUS_RING}
              style={{ marginTop: 3 }}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Avisa si no se pudo leer la baseline de la que salen las listas; `null` mientras carga o si está. */
function BaselineNotice({ state, reference }: { state: ReturnType<typeof useBaselineSpec>; reference: string }) {
  const t = useT();
  if (state.status === "loading") return <p style={LC.hint}>{t("systems.lifecycle.loading")}</p>;
  if (state.status === "ready") return <p style={LC.hint}>{t("systems.lifecycle.optionsFrom", { ref: reference })}</p>;
  return <FindingList findings={[state.finding]} title={t("systems.lifecycle.baselineFailed", { ref: reference })} />;
}

// ── Lista de entrega (D-542) ─────────────────────────────────────────────────

const ITEM_VISUAL: Record<DeliveryItemState, { tone: Tone; icon: LucideIcon }> = {
  pendiente: { tone: "neutral", icon: CircleDot },
  cumplido: { tone: "success", icon: CircleCheck },
  dispensado: { tone: "info", icon: CircleCheck },
};

type ExtraItem = { key: number; id: string; titulo: string; owner: string; obligatorio: boolean };

function InitDeliveryDialog({
  name,
  unit,
  onScreen,
  onClose,
  onDone,
}: { name: string; unit: AsBuiltUnit; onScreen: OnScreen } & Dismiss) {
  const t = useT();
  const [extras, setExtras] = useState<ExtraItem[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const baseline = useBaselineSpec(name, unit.autorizacion.baseline_version, onScreen);
  const own = baseline.status === "ready" ? (baseline.data.delivery_items ?? []) : null;
  const patch = (key: number, change: Partial<ExtraItem>) =>
    setExtras((cur) => cur.map((x) => (x.key === key ? { ...x, ...change } : x)));
  const add = () => {
    const taken = [...(own ?? []).map((i) => i.id), ...extras.map((x) => x.id)];
    setExtras((cur) => [...cur, { key: nextKey, id: nextId("ENT", taken), titulo: "", owner: "", obligatorio: true }]);
    setNextKey((n) => n + 1);
  };
  return (
    <ActDialog
      title={`${t("systems.lifecycle.delivery.init")} · ${unit.unit_id}`}
      description={t("systems.lifecycle.delivery.initHint")}
      submitLabel={t("systems.lifecycle.delivery.init")}
      doneMessage={t("systems.lifecycle.delivery.initialized", { unit: unit.unit_id })}
      check={() => [
        ...(own !== null && own.length + extras.length === 0 ? [t("systems.lifecycle.delivery.needItems")] : []),
        ...(extras.every((x) => isValidId(x.id)) ? [] : [t("systems.lifecycle.needId")]),
        ...(extras.every((x) => x.titulo.trim()) ? [] : [t("systems.lifecycle.delivery.needItemTitle")]),
      ]}
      run={() =>
        initDeliveryChecklist(
          name,
          unit.unit_id,
          extras.map((x) => ({ id: x.id.trim(), titulo: x.titulo.trim(), obligatorio: x.obligatorio, owner: x.owner })),
        )
      }
      onClose={onClose}
      onDone={onDone}
    >
      {own === null ? (
        <BaselineNotice state={baseline} reference={unit.autorizacion.baseline_ref} />
      ) : (
        <div style={LC.item}>
          <span style={LC.label}>
            {t("systems.lifecycle.delivery.baselineItems", { ref: unit.autorizacion.baseline_ref, n: own.length })}
          </span>
          {own.map((i) => (
            <span key={i.id} style={LC.text}>
              {idName(i.id, i.titulo)} ·{" "}
              {t(i.obligatorio === false ? "systems.lifecycle.delivery.optional" : "systems.lifecycle.delivery.mandatory")}
            </span>
          ))}
        </div>
      )}
      <div style={LC.stack}>
        <span style={LC.label}>{t("systems.lifecycle.delivery.extraItems")}</span>
        {extras.map((x) => (
          <div key={x.key} style={LC.item}>
            <div style={LC.grid}>
              <TextField
                label={`${t("systems.lifecycle.identifier")} *`}
                value={x.id}
                onChange={(id) => patch(x.key, { id })}
                maxLength={64}
                mono
              />
              <TextField
                label={`${t("systems.lifecycle.delivery.item")} *`}
                value={x.titulo}
                onChange={(titulo) => patch(x.key, { titulo })}
                maxLength={MAX_SHORT}
              />
              <TextField
                label={t("systems.lifecycle.responsible")}
                value={x.owner}
                onChange={(owner) => patch(x.key, { owner })}
                maxLength={MAX_SHORT}
              />
            </div>
            <div style={LC.row}>
              <label style={{ ...LC.text, display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={x.obligatorio}
                  onChange={(e) => patch(x.key, { obligatorio: e.target.checked })}
                  className={FOCUS_RING}
                />
                {t("systems.lifecycle.delivery.mandatory")}
              </label>
              <SysButton
                variant="ghost"
                size="compact"
                icon={Trash2}
                aria-label={t("systems.lifecycle.delivery.removeExtra", { id: x.id })}
                title={t("systems.lifecycle.delivery.removeExtra", { id: x.id })}
                onClick={() => setExtras((cur) => cur.filter((y) => y.key !== x.key))}
              />
            </div>
          </div>
        ))}
        <span>
          <SysButton variant="secondary" size="compact" icon={Plus} onClick={add}>
            {t("systems.lifecycle.delivery.addExtra")}
          </SysButton>
        </span>
      </div>
    </ActDialog>
  );
}

function ConfirmItemDialog({
  name,
  unitId,
  item,
  onClose,
  onDone,
}: { name: string; unitId: string; item: DeliveryItemView } & Dismiss) {
  const t = useT();
  // El responsable que propone la spec sólo se precarga: hay que enviarlo con la confirmación.
  const [responsable, setResponsable] = useState(item.responsable ?? item.owner ?? "");
  const [estado, setEstado] = useState<"cumplido" | "dispensado">("cumplido");
  const [nota, setNota] = useState("");
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  return (
    <ActDialog
      title={t("systems.lifecycle.delivery.confirmTitle", { id: item.item_id, unit: unitId })}
      submitLabel={t("systems.lifecycle.delivery.confirmSubmit")}
      doneMessage={t("systems.lifecycle.delivery.confirmed", { id: item.item_id })}
      check={() => [
        ...(responsable.trim() ? [] : [t("systems.lifecycle.needResponsible")]),
        ...(hasEvidence(evidence) ? [] : [t("systems.lifecycle.evidence.need")]),
      ]}
      run={() =>
        confirmDeliveryItem(name, unitId, item.item_id, {
          responsable: responsable.trim(),
          estado,
          nota,
          ...evidencePayload(evidence),
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>{item.titulo}</p>
      <div style={LC.grid}>
        <TextField
          label={`${t("systems.lifecycle.responsible")} *`}
          value={responsable}
          onChange={setResponsable}
          maxLength={MAX_SHORT}
        />
        <SelectField
          label={`${t("systems.lifecycle.state")} *`}
          value={estado}
          onChange={(v) => setEstado(v as "cumplido" | "dispensado")}
          options={(["cumplido", "dispensado"] as const).map((s) => ({
            value: s,
            label: t(`systems.lifecycle.delivery.states.${s}`),
          }))}
        />
      </div>
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
      <EvidenceFields value={evidence} onChange={setEvidence} />
    </ActDialog>
  );
}

function CloseDeliveryDialog({ name, list, onClose, onDone }: { name: string; list: DeliveryChecklistView } & Dismiss) {
  const t = useT();
  const [nota, setNota] = useState("");
  return (
    <ActDialog
      title={`${t("systems.lifecycle.delivery.close")} · ${list.unit_id}`}
      submitLabel={t("systems.lifecycle.delivery.close")}
      doneMessage={t("systems.lifecycle.delivery.closedList", { unit: list.unit_id })}
      final
      run={() => closeDeliveryChecklist(name, list.unit_id, nota)}
      onClose={onClose}
      onDone={onDone}
    >
      {list.opcionales_abiertos.length > 0 ? (
        <Notice tone="warn">{t("systems.lifecycle.delivery.closeOptional", { ids: list.opcionales_abiertos.join(", ") })}</Notice>
      ) : null}
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
    </ActDialog>
  );
}

function DeliveryTable({
  name,
  list,
  busy,
  onConfirm,
}: {
  name: string;
  list: DeliveryChecklistView;
  busy: boolean;
  onConfirm: (item: DeliveryItemView) => void;
}) {
  const t = useT();
  const closed = list.estado === "cerrada";
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.delivery.item")}
            </th>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.responsible")}
            </th>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.evidence.label")}
            </th>
            <th scope="col" style={LC.th}>
              {t("systems.lifecycle.state")}
            </th>
          </tr>
        </thead>
        <tbody>
          {list.items.map((i) => {
            const pending = i.estado === "pendiente";
            return (
              <tr key={i.item_id}>
                <td style={LC.td}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                    <span style={{ fontWeight: 600 }}>{idName(i.item_id, i.titulo)}</span>
                    <span style={LC.row}>
                      <StatusChip
                        tone={i.obligatorio ? "warning" : "neutral"}
                        icon={i.obligatorio ? CircleAlert : CircleDot}
                        label={t(i.obligatorio ? "systems.lifecycle.delivery.mandatory" : "systems.lifecycle.delivery.optional")}
                      />
                      <span style={LC.hint}>{t(`systems.lifecycle.delivery.origins.${i.origen}`)}</span>
                    </span>
                    {i.descripcion ? <span style={LC.hint}>{i.descripcion}</span> : null}
                    {i.ref_ids.length > 0 ? <span style={{ ...LC.hint, ...LC.mono }}>{i.ref_ids.join(", ")}</span> : null}
                  </div>
                </td>
                <td style={LC.td}>{i.responsable || i.owner || "—"}</td>
                <td style={LC.td}>
                  <EvidenceLink name={name} area="deliveries" evidence={i.evidencia} />
                </td>
                <td style={LC.td}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                    <StatusChip
                      {...(ITEM_VISUAL[i.estado] ?? ITEM_VISUAL.pendiente)}
                      label={t(`systems.lifecycle.delivery.states.${i.estado}`)}
                    />
                    {pending ? null : (
                      <Signed labelKey="systems.lifecycle.delivery.confirmedBy" autor={i.confirmado_por} fecha={i.fecha} />
                    )}
                    {i.nota ? <span style={LC.hint}>{i.nota}</span> : null}
                    {closed ? null : (
                      <SysButton variant={pending ? "secondary" : "ghost"} size="compact" disabled={busy} onClick={() => onConfirm(i)}>
                        {t(pending ? "systems.lifecycle.delivery.confirm" : "systems.lifecycle.delivery.reconfirm")}
                      </SysButton>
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

type DeliveryAct = { kind: "init" } | { kind: "confirm"; item: DeliveryItemView } | { kind: "close" };

function DeliverySection({
  name,
  data,
  units,
  onScreen,
  busy,
  onStale,
  onChanged,
}: {
  name: string;
  data: OperationsViewResponse;
  units: readonly AsBuiltUnit[];
  onScreen: OnScreen;
  busy: boolean;
  onStale: () => void;
  onChanged: () => void;
}) {
  const t = useT();
  const uid = useId();
  const [chosen, setChosen] = useState("");
  const [act, setAct] = useState<DeliveryAct | null>(null);
  const unit = units.find((u) => u.unit_id === chosen) ?? units[0] ?? null;
  const list = unit ? (data.entregas.find((e) => e.unit_id === unit.unit_id) ?? null) : null;
  const withoutList = data.unidades_sin_lista ?? [];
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

  const initButton = (
    <span>
      <SysButton variant="primary" size="compact" icon={Plus} disabled={busy} onClick={() => setAct({ kind: "init" })}>
        {t("systems.lifecycle.delivery.init")}
      </SysButton>
    </span>
  );

  const checklist = (l: DeliveryChecklistView) => {
    if (l.estado === "cerrada") {
      return (
        <>
          {l.cierre ? <Signed labelKey="systems.lifecycle.delivery.closedBy" autor={l.cierre.autor} fecha={l.cierre.fecha} /> : null}
          {typeof l.cierre?.nota === "string" && l.cierre.nota ? <p style={LC.hint}>{l.cierre.nota}</p> : null}
          {l.opcionales_abiertos.length > 0 ? (
            <Notice tone="warn">{t("systems.lifecycle.delivery.openOptional", { ids: l.opcionales_abiertos.join(", ") })}</Notice>
          ) : null}
        </>
      );
    }
    // Una lista sin puntos no se puede cerrar ni completar: admite otra alta.
    if (l.items.length === 0) {
      return (
        <>
          <p style={LC.hint}>{t("systems.lifecycle.delivery.closeNoItems")}</p>
          {initButton}
        </>
      );
    }
    const blocked = l.obligatorios_pendientes.length > 0;
    return (
      <div style={LC.row}>
        <SysButton
          variant="primary"
          size="compact"
          disabled={blocked || busy}
          aria-describedby={blocked ? `${uid}-blocked` : undefined}
          onClick={() => setAct({ kind: "close" })}
        >
          {t("systems.lifecycle.delivery.close")}
        </SysButton>
        {blocked ? (
          <span id={`${uid}-blocked`} style={LC.hint}>
            {t("systems.lifecycle.delivery.closeBlocked", { ids: l.obligatorios_pendientes.join(", ") })}
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <SysCard>
        <div style={LC.stack}>
          {withoutList.length > 0 ? (
            <Notice tone="warn">{t("systems.lifecycle.delivery.withoutList", { ids: withoutList.join(", ") })}</Notice>
          ) : null}
          {unit === null ? (
            <p style={LC.text}>{t("systems.lifecycle.delivery.needUnit")}</p>
          ) : (
            <>
              <div style={{ maxWidth: 420 }}>
                <SelectField
                  label={t("systems.lifecycle.asBuilt.unit")}
                  value={unit.unit_id}
                  onChange={setChosen}
                  options={units.map((u) => ({ value: u.unit_id, label: idName(u.unit_id, u.node_id) }))}
                />
              </div>
              <div style={LC.row}>
                <span style={LC.hint}>
                  {t("systems.lifecycle.asBuilt.reference")}: <span style={LC.mono}>{unit.autorizacion.baseline_ref}</span>
                </span>
                {list ? (
                  <StatusChip
                    tone={list.estado === "cerrada" ? "success" : "neutral"}
                    icon={list.estado === "cerrada" ? CircleCheck : CircleDot}
                    label={t(`systems.lifecycle.delivery.listStates.${list.estado}`)}
                  />
                ) : null}
              </div>
              {list ? (
                checklist(list)
              ) : (
                <>
                  <p style={LC.text}>{t("systems.lifecycle.delivery.empty")}</p>
                  {initButton}
                </>
              )}
            </>
          )}
        </div>
      </SysCard>
      {list && list.items.length > 0 ? (
        <SysCard>
          <DeliveryTable name={name} list={list} busy={busy} onConfirm={(item) => setAct({ kind: "confirm", item })} />
        </SysCard>
      ) : null}
      {unit && act?.kind === "init" ? <InitDeliveryDialog name={name} unit={unit} onScreen={onScreen} {...dismiss} /> : null}
      {unit && act?.kind === "confirm" ? <ConfirmItemDialog name={name} unitId={unit.unit_id} item={act.item} {...dismiss} /> : null}
      {list && act?.kind === "close" ? <CloseDeliveryDialog name={name} list={list} {...dismiss} /> : null}
    </>
  );
}

// ── Lo común de una incidencia y de una tarea ────────────────────────────────

/** Baseline que rige un acto sobre algo ya registrado: la de su unidad o, sin unidad, la suya. */
function governing(record: OperationalRecordView, units: readonly AsBuiltUnit[]): string {
  const unit = record.unit_id ? units.find((u) => u.unit_id === record.unit_id) : null;
  return unit?.autorizacion.baseline_version ?? record.baseline_version;
}

function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 12, rowGap: 2 }}>
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt style={LC.label}>{label}</dt>
          <dd style={{ ...LC.text, margin: 0 }}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function textOf(entry: SystemLedgerEntry, key: string): string {
  const v = entry[key];
  return typeof v === "string" ? v : "";
}

/** Cierre registrado y actos anteriores, del más nuevo al más viejo. */
function RecordTail({
  name,
  area,
  record,
  closedByKey,
}: {
  name: string;
  area: LifecycleEvidenceArea;
  record: OperationalRecordView;
  closedByKey: string;
}) {
  const t = useT();
  const c = record.cierre;
  const entries = [...record.historial].sort((a, b) => b.seq - a.seq);
  return (
    <>
      {c ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
          <Facts
            rows={[
              [t("systems.lifecycle.actionTaken"), c.accion_realizada],
              [t("systems.lifecycle.responsible"), c.responsable],
              ...(c.justificacion_sin_modos
                ? [[t("systems.lifecycle.incidents.noModes"), c.justificacion_sin_modos] as const]
                : []),
              ...(c.justificacion_sin_requisitos
                ? [[t("systems.lifecycle.incidents.noRequirements"), c.justificacion_sin_requisitos] as const]
                : []),
            ]}
          />
          <EvidenceLink name={name} area={area} evidence={c.evidencia} />
          <Signed labelKey={closedByKey} autor={c.autor} fecha={c.fecha} />
        </div>
      ) : null}
      {entries.length > 0 ? (
        <Collapsible title={`${t("systems.lifecycle.history")} (${entries.length})`}>
          <ul style={LC.list}>
            {entries.map((e) => {
              const tipo = textOf(e, "tipo");
              const desde = textOf(e, "desde");
              const estado = textOf(e, "estado");
              return (
                <li key={e.seq} style={LC.text}>
                  {t(`systems.lifecycle.entryKinds.${tipo}`)}
                  {desde && estado && desde !== estado ? <span style={LC.mono}>{` · ${desde} → ${estado}`}</span> : null}
                  {` · ${who(t, e.autor)} · ${shortDate(e.fecha)}`}
                  {textOf(e, "nota") ? <span style={LC.hint}>{` · ${textOf(e, "nota")}`}</span> : null}
                </li>
              );
            })}
          </ul>
        </Collapsible>
      ) : null}
    </>
  );
}

// ── Incidencias (D-543) ──────────────────────────────────────────────────────

const SEVERITIES: readonly IncidentSeverity[] = ["bloqueante", "mayor", "menor", "observacion"];

const SEVERITY_TONE: Record<IncidentSeverity, Tone> = {
  bloqueante: "error",
  mayor: "warning",
  menor: "info",
  observacion: "neutral",
};

const INCIDENT_VISUAL: Record<IncidentState, { tone: Tone; icon: LucideIcon }> = {
  abierto: { tone: "warning", icon: CircleAlert },
  investigando: { tone: "info", icon: CircleDot },
  cerrado: { tone: "success", icon: CircleCheck },
};

type RecordDialogContext = {
  name: string;
  units: readonly AsBuiltUnit[];
  onScreen: OnScreen;
  /** Última baseline publicada; `null` si no se leyó el catálogo. */
  latest: string | null;
} & Dismiss;

/** Baseline contra la que el servidor comprueba un alta. Sin catálogo se usa la que está en pantalla. */
function baselineFor(unitId: string, ctx: Pick<RecordDialogContext, "units" | "latest" | "onScreen">): string {
  const unit = ctx.units.find((u) => u.unit_id === unitId);
  return unit?.autorizacion.baseline_version ?? ctx.latest ?? ctx.onScreen.version;
}

function UnitSelect({
  units,
  value,
  onChange,
}: {
  units: readonly AsBuiltUnit[];
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  return (
    <SelectField
      label={t("systems.lifecycle.incidents.unit")}
      value={value}
      onChange={onChange}
      options={[
        { value: "", label: t("systems.lifecycle.incidents.anyUnit") },
        ...units.map((u) => ({ value: u.unit_id, label: idName(u.unit_id, u.node_id) })),
      ]}
    />
  );
}

function OpenIncidentDialog({ existingIds, ...ctx }: RecordDialogContext & { existingIds: readonly string[] }) {
  const t = useT();
  const { name, units } = ctx;
  const [id, setId] = useState(() => nextId("INC", existingIds));
  const [titulo, setTitulo] = useState("");
  const [severidad, setSeveridad] = useState<IncidentSeverity>("mayor");
  const [unitId, setUnitId] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [responsable, setResponsable] = useState("");
  const [fecha, setFecha] = useState("");
  const [nodes, setNodes] = useState<string[]>([]);
  const [modes, setModes] = useState<string[]>([]);
  const [reqs, setReqs] = useState<string[]>([]);
  const version = baselineFor(unitId, ctx);
  const baseline = useBaselineSpec(name, version, ctx.onScreen);
  return (
    <ActDialog
      title={t("systems.lifecycle.incidents.openTitle")}
      description={t("systems.lifecycle.incidents.openHint")}
      submitLabel={t("systems.lifecycle.incidents.open")}
      doneMessage={t("systems.lifecycle.incidents.opened", { id: id.trim() })}
      check={() => [
        ...(isValidId(id) ? [] : [t("systems.lifecycle.needId")]),
        ...(titulo.trim() ? [] : [t("systems.lifecycle.incidents.needTitle")]),
      ]}
      run={() =>
        openOperationalIncident(name, {
          incident_id: id.trim(),
          titulo: titulo.trim(),
          descripcion,
          severidad,
          unit_id: unitId,
          node_ids: nodes,
          mode_ids: modes,
          requirement_ids: reqs,
          responsable,
          fecha,
        })
      }
      onClose={ctx.onClose}
      onDone={ctx.onDone}
    >
      <div style={LC.grid}>
        <TextField label={`${t("systems.lifecycle.identifier")} *`} value={id} onChange={setId} maxLength={64} mono />
        <SelectField
          label={`${t("systems.lifecycle.incidents.severity")} *`}
          value={severidad}
          onChange={(v) => setSeveridad(v as IncidentSeverity)}
          options={SEVERITIES.map((s) => ({ value: s, label: t(`systems.lifecycle.incidents.severities.${s}`) }))}
        />
        <UnitSelect
          units={units}
          value={unitId}
          onChange={(v) => {
            setUnitId(v);
            // Otra unidad puede regirse por otra baseline, con otros elementos.
            setNodes([]);
            setModes([]);
            setReqs([]);
          }}
        />
      </div>
      <TextField
        label={`${t("systems.lifecycle.incidents.titleField")} *`}
        value={titulo}
        onChange={setTitulo}
        maxLength={MAX_SHORT}
      />
      <TextField label={t("systems.lifecycle.description")} value={descripcion} onChange={setDescripcion} rows={3} />
      <div style={LC.grid}>
        <TextField label={t("systems.lifecycle.responsible")} value={responsable} onChange={setResponsable} maxLength={MAX_SHORT} />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <BaselineNotice state={baseline} reference={`${name}@${version}`} />
      {baseline.status === "ready" ? (
        <>
          <CheckList
            legend={t("systems.lifecycle.incidents.modes")}
            options={modeOptions(baseline.data)}
            value={modes}
            onChange={setModes}
          />
          <CheckList
            legend={t("systems.lifecycle.incidents.requirements")}
            options={requirementOptions(baseline.data)}
            value={reqs}
            onChange={setReqs}
          />
          <CheckList legend={t("systems.lifecycle.components")} options={nodeOptions(baseline.data)} value={nodes} onChange={setNodes} />
        </>
      ) : null}
    </ActDialog>
  );
}

function UpdateIncidentDialog({ incident, ...ctx }: RecordDialogContext & { incident: OperationalIncidentView }) {
  const t = useT();
  const { name } = ctx;
  const [investigate, setInvestigate] = useState(incident.estado === "abierto");
  const [modes, setModes] = useState<string[]>([]);
  const [reqs, setReqs] = useState<string[]>([]);
  const [responsable, setResponsable] = useState(incident.responsable ?? "");
  const [nota, setNota] = useState("");
  const version = governing(incident, ctx.units);
  const baseline = useBaselineSpec(name, version, ctx.onScreen);
  const moves = incident.estado === "abierto" && investigate;
  const newResponsible = responsable.trim() && responsable.trim() !== incident.responsable ? responsable.trim() : null;
  const something = moves || modes.length > 0 || reqs.length > 0 || newResponsible !== null || nota.trim() !== "";
  return (
    <ActDialog
      title={t("systems.lifecycle.incidents.updateTitle", { id: incident.incident_id })}
      description={t("systems.lifecycle.incidents.updateHint")}
      submitLabel={t("systems.lifecycle.saveUpdate")}
      doneMessage={t("systems.lifecycle.incidents.updated", { id: incident.incident_id })}
      check={() => (something ? [] : [t("systems.lifecycle.needChange")])}
      run={() =>
        updateOperationalIncident(name, incident.incident_id, {
          ...(moves ? { estado: "investigando" as const } : {}),
          ...(modes.length > 0 ? { mode_ids: modes } : {}),
          ...(reqs.length > 0 ? { requirement_ids: reqs } : {}),
          ...(newResponsible !== null ? { responsable: newResponsible } : {}),
          ...(nota.trim() ? { nota } : {}),
        })
      }
      onClose={ctx.onClose}
      onDone={ctx.onDone}
    >
      {incident.estado === "abierto" ? (
        <label style={{ ...LC.text, display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={investigate}
            onChange={(e) => setInvestigate(e.target.checked)}
            className={FOCUS_RING}
          />
          {t("systems.lifecycle.incidents.investigate")}
        </label>
      ) : null}
      <TextField label={t("systems.lifecycle.responsible")} value={responsable} onChange={setResponsable} maxLength={MAX_SHORT} />
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
      <BaselineNotice state={baseline} reference={`${name}@${version}`} />
      {baseline.status === "ready" ? (
        <>
          <CheckList
            legend={t("systems.lifecycle.incidents.modes")}
            options={modeOptions(baseline.data)}
            value={modes}
            onChange={setModes}
            locked={incident.mode_ids}
          />
          <CheckList
            legend={t("systems.lifecycle.incidents.requirements")}
            options={requirementOptions(baseline.data)}
            value={reqs}
            onChange={setReqs}
            locked={incident.requirement_ids}
          />
        </>
      ) : null}
    </ActDialog>
  );
}

function CloseIncidentDialog({ incident, ...ctx }: RecordDialogContext & { incident: OperationalIncidentView }) {
  const t = useT();
  const { name } = ctx;
  const [responsable, setResponsable] = useState(incident.responsable ?? "");
  const [accion, setAccion] = useState("");
  const [fecha, setFecha] = useState("");
  const [modes, setModes] = useState<string[]>([]);
  const [reqs, setReqs] = useState<string[]>([]);
  const [noModes, setNoModes] = useState("");
  const [noReqs, setNoReqs] = useState("");
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  const version = governing(incident, ctx.units);
  const baseline = useBaselineSpec(name, version, ctx.onScreen);
  // D-543: un modo y un requisito al menos, o por qué no aplica el que falte.
  const withoutModes = incident.mode_ids.length + modes.length === 0;
  const withoutReqs = incident.requirement_ids.length + reqs.length === 0;
  return (
    <ActDialog
      title={t("systems.lifecycle.incidents.closeTitle", { id: incident.incident_id })}
      description={t("systems.lifecycle.incidents.closeHint")}
      submitLabel={t("systems.lifecycle.incidents.closeSubmit")}
      doneMessage={t("systems.lifecycle.incidents.closed", { id: incident.incident_id })}
      final
      check={() => [
        ...(responsable.trim() ? [] : [t("systems.lifecycle.needResponsible")]),
        ...(accion.trim() ? [] : [t("systems.lifecycle.needAction")]),
        ...(withoutModes && !noModes.trim() ? [t("systems.lifecycle.incidents.needModes")] : []),
        ...(withoutReqs && !noReqs.trim() ? [t("systems.lifecycle.incidents.needRequirements")] : []),
        ...(hasEvidence(evidence) ? [] : [t("systems.lifecycle.evidence.need")]),
      ]}
      run={() =>
        closeOperationalIncident(name, incident.incident_id, {
          responsable: responsable.trim(),
          accion_realizada: accion.trim(),
          mode_ids: [...incident.mode_ids, ...modes],
          requirement_ids: [...incident.requirement_ids, ...reqs],
          justificacion_sin_modos: withoutModes ? noModes : null,
          justificacion_sin_requisitos: withoutReqs ? noReqs : null,
          fecha,
          ...evidencePayload(evidence),
        })
      }
      onClose={ctx.onClose}
      onDone={ctx.onDone}
    >
      <p style={LC.text}>{incident.titulo}</p>
      <div style={LC.grid}>
        <TextField
          label={`${t("systems.lifecycle.responsible")} *`}
          value={responsable}
          onChange={setResponsable}
          maxLength={MAX_SHORT}
        />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField label={`${t("systems.lifecycle.actionTaken")} *`} value={accion} onChange={setAccion} rows={3} />
      <BaselineNotice state={baseline} reference={`${name}@${version}`} />
      <CheckList
        legend={t("systems.lifecycle.incidents.modes")}
        options={baseline.status === "ready" ? modeOptions(baseline.data) : []}
        value={modes}
        onChange={setModes}
        locked={incident.mode_ids}
      />
      {withoutModes ? <TextField label={t("systems.lifecycle.incidents.noModes")} value={noModes} onChange={setNoModes} rows={2} /> : null}
      <CheckList
        legend={t("systems.lifecycle.incidents.requirements")}
        options={baseline.status === "ready" ? requirementOptions(baseline.data) : []}
        value={reqs}
        onChange={setReqs}
        locked={incident.requirement_ids}
      />
      {withoutReqs ? (
        <TextField label={t("systems.lifecycle.incidents.noRequirements")} value={noReqs} onChange={setNoReqs} rows={2} />
      ) : null}
      <EvidenceFields value={evidence} onChange={setEvidence} />
    </ActDialog>
  );
}

type RecordContext = Omit<RecordDialogContext, "onClose" | "onDone"> & {
  busy: boolean;
  onStale: () => void;
  onChanged: () => void;
};

type IncidentAct = { kind: "open" } | { kind: "update" | "close"; incident: OperationalIncidentView };

function IncidentsSection({ incidents, ...ctx }: RecordContext & { incidents: readonly OperationalIncidentView[] }) {
  const t = useT();
  const { name, units, onScreen, latest, busy, onStale, onChanged } = ctx;
  const [act, setAct] = useState<IncidentAct | null>(null);
  const dialog: RecordDialogContext = {
    name,
    units,
    onScreen,
    latest,
    onClose: (stale) => {
      setAct(null);
      if (stale) onStale();
    },
    onDone: () => {
      setAct(null);
      onChanged();
    },
  };
  const links = (ids: readonly string[], closed: boolean) =>
    ids.length > 0 ? ids.join(", ") : closed ? "—" : t("systems.lifecycle.incidents.unidentified");
  return (
    <section aria-label={t("systems.lifecycle.incidents.title")} style={LC.stack}>
      <div style={LC.row}>
        <h4 style={LC.h4}>{t("systems.lifecycle.incidents.title")}</h4>
        <span style={{ marginLeft: "auto" }}>
          <SysButton variant="primary" size="compact" icon={Plus} disabled={busy} onClick={() => setAct({ kind: "open" })}>
            {t("systems.lifecycle.incidents.open")}
          </SysButton>
        </span>
      </div>
      {incidents.length === 0 ? <p style={LC.hint}>{t("systems.lifecycle.incidents.empty")}</p> : null}
      <ul style={LC.list}>
        {incidents.map((i) => {
          const closed = i.estado === "cerrado";
          return (
            <li key={i.incident_id} style={LC.item}>
              <div style={LC.row}>
                <span style={{ ...LC.mono, fontSize: 13, fontWeight: 600 }}>{i.incident_id}</span>
                <span style={{ ...LC.text, fontWeight: 600 }}>{i.titulo}</span>
                {i.severidad ? (
                  <StatusChip
                    tone={SEVERITY_TONE[i.severidad] ?? "neutral"}
                    icon={CircleAlert}
                    label={t(`systems.lifecycle.incidents.severities.${i.severidad}`)}
                  />
                ) : null}
                <StatusChip
                  {...(INCIDENT_VISUAL[i.estado] ?? INCIDENT_VISUAL.abierto)}
                  label={t(`systems.lifecycle.incidents.states.${i.estado}`)}
                />
                {i.origen === "spec" ? (
                  <StatusChip tone="neutral" icon={FileText} label={t("systems.lifecycle.incidents.fromSpec")} />
                ) : null}
              </div>
              {i.descripcion ? <p style={LC.text}>{i.descripcion}</p> : null}
              {!closed && i.estado_spec === "cerrado" ? (
                <Notice tone="warn">{t("systems.lifecycle.incidents.specClosed")}</Notice>
              ) : null}
              <Facts
                rows={[
                  [t("systems.lifecycle.incidents.unit"), i.unit_id ?? t("systems.lifecycle.incidents.anyUnit")],
                  [t("systems.lifecycle.incidents.modes"), links(i.mode_ids, closed)],
                  [t("systems.lifecycle.incidents.requirements"), links(i.requirement_ids, closed)],
                  ...(i.node_ids.length > 0 ? [[t("systems.lifecycle.components"), i.node_ids.join(", ")] as const] : []),
                  ...(i.ref_ids.length > 0 ? [[t("systems.lifecycle.incidents.elements"), i.ref_ids.join(", ")] as const] : []),
                  [t("systems.lifecycle.responsible"), i.responsable || "—"],
                  [t("systems.lifecycle.date"), shortDate(i.fecha)],
                ]}
              />
              <RecordTail name={name} area="incidents" record={i} closedByKey="systems.lifecycle.incidents.closedBy" />
              {closed ? null : (
                <div style={LC.row}>
                  <SysButton variant="secondary" size="compact" disabled={busy} onClick={() => setAct({ kind: "update", incident: i })}>
                    {t("systems.lifecycle.incidents.update")}
                  </SysButton>
                  <SysButton variant="secondary" size="compact" disabled={busy} onClick={() => setAct({ kind: "close", incident: i })}>
                    {t("systems.lifecycle.incidents.close")}
                  </SysButton>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {act?.kind === "open" ? <OpenIncidentDialog existingIds={incidents.map((i) => i.incident_id)} {...dialog} /> : null}
      {act?.kind === "update" ? <UpdateIncidentDialog incident={act.incident} {...dialog} /> : null}
      {act?.kind === "close" ? <CloseIncidentDialog incident={act.incident} {...dialog} /> : null}
    </section>
  );
}

// ── Mantenimiento y retiro (D-543) ───────────────────────────────────────────

type TaskKind = "maintenance" | "disposal";

const TASK_VISUAL: Record<LifecycleTaskState, { tone: Tone; icon: LucideIcon }> = {
  pendiente: { tone: "neutral", icon: CircleDot },
  en_curso: { tone: "info", icon: CircleDot },
  bloqueado: { tone: "error", icon: CircleX },
  hecho: { tone: "success", icon: CircleCheck },
  retirado: { tone: "removed", icon: CircleX },
};

/** Cambios que admite `operations.update_task` sin cerrarla; darla por hecha va por su cierre. */
const TASK_MOVES: Record<LifecycleTaskState, readonly ("en_curso" | "bloqueado")[]> = {
  pendiente: ["en_curso", "bloqueado"],
  en_curso: ["bloqueado"],
  bloqueado: ["en_curso"],
  hecho: [],
  retirado: [],
};

function RegisterTaskDialog({ kind, existingIds, ...ctx }: RecordDialogContext & { kind: TaskKind; existingIds: readonly string[] }) {
  const t = useT();
  const { name, units } = ctx;
  const maintenance = kind === "maintenance";
  const [id, setId] = useState(() => nextId(maintenance ? "MNT" : "RET", existingIds));
  const [nombre, setNombre] = useState("");
  const [unitId, setUnitId] = useState("");
  const [own, setOwn] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [responsable, setResponsable] = useState("");
  const [nodes, setNodes] = useState<string[]>([]);
  const version = baselineFor(unitId, ctx);
  const baseline = useBaselineSpec(name, version, ctx.onScreen);
  const run = () => {
    const body = { task_id: id.trim(), nombre: nombre.trim(), node_ids: nodes, unit_id: unitId, descripcion, responsable };
    return maintenance
      ? registerMaintenanceTask(name, { ...body, intervalo: own })
      : registerDisposalTask(name, { ...body, normativa: own });
  };
  return (
    <ActDialog
      title={t(maintenance ? "systems.lifecycle.tasks.addMaintenance" : "systems.lifecycle.tasks.addDisposal")}
      submitLabel={t("systems.lifecycle.tasks.add")}
      doneMessage={t("systems.lifecycle.tasks.registered", { id: id.trim() })}
      check={() => [
        ...(isValidId(id) ? [] : [t("systems.lifecycle.needId")]),
        ...(nombre.trim() ? [] : [t("systems.lifecycle.tasks.needName")]),
        ...(nodes.length > 0 ? [] : [t("systems.lifecycle.tasks.needComponent")]),
      ]}
      run={run}
      onClose={ctx.onClose}
      onDone={ctx.onDone}
    >
      <div style={LC.grid}>
        <TextField label={`${t("systems.lifecycle.identifier")} *`} value={id} onChange={setId} maxLength={64} mono />
        <TextField label={`${t("systems.lifecycle.tasks.name")} *`} value={nombre} onChange={setNombre} maxLength={MAX_SHORT} />
        <UnitSelect
          units={units}
          value={unitId}
          onChange={(v) => {
            setUnitId(v);
            setNodes([]);
          }}
        />
      </div>
      <div style={LC.grid}>
        <TextField
          label={t(maintenance ? "systems.lifecycle.tasks.interval" : "systems.lifecycle.tasks.regulation")}
          value={own}
          onChange={setOwn}
          maxLength={MAX_SHORT}
        />
        <TextField label={t("systems.lifecycle.responsible")} value={responsable} onChange={setResponsable} maxLength={MAX_SHORT} />
      </div>
      <TextField label={t("systems.lifecycle.description")} value={descripcion} onChange={setDescripcion} rows={2} />
      <BaselineNotice state={baseline} reference={`${name}@${version}`} />
      {baseline.status === "ready" ? (
        <CheckList
          legend={`${t("systems.lifecycle.components")} *`}
          options={nodeOptions(baseline.data)}
          value={nodes}
          onChange={setNodes}
        />
      ) : null}
    </ActDialog>
  );
}

function UpdateTaskDialog({ kind, task, name, onClose, onDone }: { kind: TaskKind; task: LifecycleTaskView; name: string } & Dismiss) {
  const t = useT();
  const [estado, setEstado] = useState<"" | "en_curso" | "bloqueado">("");
  const [responsable, setResponsable] = useState(task.responsable ?? "");
  const [nota, setNota] = useState("");
  const newResponsible = responsable.trim() && responsable.trim() !== task.responsable ? responsable.trim() : null;
  const something = estado !== "" || newResponsible !== null || nota.trim() !== "";
  const update = kind === "maintenance" ? updateMaintenanceTask : updateDisposalTask;
  return (
    <ActDialog
      title={t("systems.lifecycle.tasks.updateTitle", { id: task.task_id })}
      submitLabel={t("systems.lifecycle.saveUpdate")}
      doneMessage={t("systems.lifecycle.tasks.updated", { id: task.task_id })}
      check={() => (something ? [] : [t("systems.lifecycle.needChange")])}
      run={() =>
        update(name, task.task_id, {
          ...(estado ? { estado } : {}),
          ...(newResponsible !== null ? { responsable: newResponsible } : {}),
          ...(nota.trim() ? { nota } : {}),
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>{task.nombre}</p>
      <div style={LC.grid}>
        <SelectField
          label={t("systems.lifecycle.state")}
          value={estado}
          onChange={(v) => setEstado(v as "" | "en_curso" | "bloqueado")}
          options={[
            { value: "", label: t(`systems.lifecycle.tasks.states.${task.estado}`) },
            ...TASK_MOVES[task.estado].map((s) => ({
              value: s,
              label: t("systems.lifecycle.tasks.moveTo", { state: t(`systems.lifecycle.tasks.states.${s}`) }),
            })),
          ]}
        />
        <TextField label={t("systems.lifecycle.responsible")} value={responsable} onChange={setResponsable} maxLength={MAX_SHORT} />
      </div>
      <TextField label={t("systems.lifecycle.note")} value={nota} onChange={setNota} rows={2} />
    </ActDialog>
  );
}

function CloseTaskDialog({ kind, task, name, onClose, onDone }: { kind: TaskKind; task: LifecycleTaskView; name: string } & Dismiss) {
  const t = useT();
  const [responsable, setResponsable] = useState(task.responsable ?? "");
  const [accion, setAccion] = useState("");
  const [fecha, setFecha] = useState("");
  const [evidence, setEvidence] = useState<EvidenceDraft>(NO_EVIDENCE);
  const close = kind === "maintenance" ? closeMaintenanceTask : closeDisposalTask;
  return (
    <ActDialog
      title={t("systems.lifecycle.tasks.closeTitle", { id: task.task_id })}
      submitLabel={t("systems.lifecycle.tasks.closeSubmit")}
      doneMessage={t("systems.lifecycle.tasks.closed", { id: task.task_id })}
      final
      check={() => [
        ...(responsable.trim() ? [] : [t("systems.lifecycle.needResponsible")]),
        ...(accion.trim() ? [] : [t("systems.lifecycle.needAction")]),
        ...(hasEvidence(evidence) ? [] : [t("systems.lifecycle.evidence.need")]),
      ]}
      run={() =>
        close(name, task.task_id, {
          responsable: responsable.trim(),
          accion_realizada: accion.trim(),
          fecha,
          ...evidencePayload(evidence),
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <p style={LC.text}>{task.nombre}</p>
      <div style={LC.grid}>
        <TextField
          label={`${t("systems.lifecycle.responsible")} *`}
          value={responsable}
          onChange={setResponsable}
          maxLength={MAX_SHORT}
        />
        <TextField label={t("systems.lifecycle.date")} value={fecha} onChange={setFecha} type="date" />
      </div>
      <TextField label={`${t("systems.lifecycle.actionTaken")} *`} value={accion} onChange={setAccion} rows={3} />
      <EvidenceFields value={evidence} onChange={setEvidence} />
    </ActDialog>
  );
}

type TaskAct = { kind: "register" } | { kind: "update" | "close"; task: LifecycleTaskView };

function TasksSection({ kind, tasks, ...ctx }: RecordContext & { kind: TaskKind; tasks: readonly LifecycleTaskView[] }) {
  const t = useT();
  const { name, units, onScreen, latest, busy, onStale, onChanged } = ctx;
  const maintenance = kind === "maintenance";
  const [act, setAct] = useState<TaskAct | null>(null);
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
  const title = t(maintenance ? "systems.lifecycle.tasks.maintenance" : "systems.lifecycle.tasks.disposal");
  return (
    <section aria-label={title} style={LC.stack}>
      <div style={LC.row}>
        <h4 style={LC.h4}>{title}</h4>
        <span style={{ marginLeft: "auto" }}>
          <SysButton variant="secondary" size="compact" icon={Plus} disabled={busy} onClick={() => setAct({ kind: "register" })}>
            {t("systems.lifecycle.tasks.add")}
          </SysButton>
        </span>
      </div>
      {tasks.length === 0 ? (
        <p style={LC.hint}>
          {t(maintenance ? "systems.lifecycle.tasks.maintenanceEmpty" : "systems.lifecycle.tasks.disposalEmpty")}
        </p>
      ) : null}
      <ul style={LC.list}>
        {tasks.map((task) => {
          const closed = task.cierre !== null;
          return (
            <li key={task.task_id} style={LC.item}>
              <div style={LC.row}>
                <span style={{ ...LC.mono, fontSize: 13, fontWeight: 600 }}>{task.task_id}</span>
                <span style={{ ...LC.text, fontWeight: 600 }}>{task.nombre}</span>
                <StatusChip
                  {...(TASK_VISUAL[task.estado] ?? TASK_VISUAL.pendiente)}
                  label={t(`systems.lifecycle.tasks.states.${task.estado}`)}
                />
                {task.origen === "spec" ? (
                  <StatusChip tone="neutral" icon={FileText} label={t("systems.lifecycle.incidents.fromSpec")} />
                ) : null}
              </div>
              {task.descripcion ? <p style={LC.text}>{task.descripcion}</p> : null}
              {!closed && (task.estado_spec === "hecho" || task.estado_spec === "retirado") ? (
                <Notice tone="warn">{t("systems.lifecycle.tasks.specDone")}</Notice>
              ) : null}
              <Facts
                rows={[
                  [t("systems.lifecycle.components"), task.node_ids.join(", ") || "—"],
                  [t("systems.lifecycle.incidents.unit"), task.unit_id ?? t("systems.lifecycle.incidents.anyUnit")],
                  ...(task.intervalo ? [[t("systems.lifecycle.tasks.interval"), task.intervalo] as const] : []),
                  ...(task.normativa ? [[t("systems.lifecycle.tasks.regulation"), task.normativa] as const] : []),
                  [t("systems.lifecycle.responsible"), task.responsable || "—"],
                ]}
              />
              <RecordTail name={name} area={kind} record={task} closedByKey="systems.lifecycle.tasks.closedBy" />
              {closed ? null : (
                <div style={LC.row}>
                  <SysButton variant="secondary" size="compact" disabled={busy} onClick={() => setAct({ kind: "update", task })}>
                    {t("systems.lifecycle.tasks.update")}
                  </SysButton>
                  <SysButton variant="secondary" size="compact" disabled={busy} onClick={() => setAct({ kind: "close", task })}>
                    {t("systems.lifecycle.tasks.close")}
                  </SysButton>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {act?.kind === "register" ? (
        <RegisterTaskDialog
          kind={kind}
          existingIds={tasks.map((x) => x.task_id)}
          name={name}
          units={units}
          onScreen={onScreen}
          latest={latest}
          {...dismiss}
        />
      ) : null}
      {act?.kind === "update" ? <UpdateTaskDialog kind={kind} task={act.task} name={name} {...dismiss} /> : null}
      {act?.kind === "close" ? <CloseTaskDialog kind={kind} task={act.task} name={name} {...dismiss} /> : null}
    </section>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface OperationsPanelProps {
  name: string;
  /** Versión en pantalla. El contenedor lo monta con `key` por `name@version`. */
  version: string;
  spec: SystemSpecJson;
  /** Versiones del catálogo; `null` si no se pudo leer. */
  versions: readonly CatalogVersion[] | null;
  /** `delivery`: listas de entrega; `operations`: incidencias, mantenimiento y retiro. */
  mode: "delivery" | "operations";
  /** Tras registrar algo: el contenedor reevalúa el veredicto. */
  onLifecycleChanged?: () => void;
}

/** Entrega, incidencias, mantenimiento y retiro de un sistema (SYS-71). */
export function OperationsPanel({ name, version, spec, versions, mode, onLifecycleChanged }: OperationsPanelProps) {
  const t = useT();
  const [tick, setTick] = useState(0);
  // Las unidades salen del as-built: una que no ha iniciado su lista no está entre las entregas.
  const read = useCallback(async () => {
    const [operations, asBuilt] = await Promise.all([getOperations(name), getAsBuilt(name)]);
    return { operations, units: unitsOf(asBuilt) };
  }, [name]);
  const { state, refreshing } = useRead(read, tick);

  const reload = () => setTick((n) => n + 1);
  const changed = () => {
    reload();
    onLifecycleChanged?.();
  };

  const onScreen: OnScreen = { version, spec };
  const content = (data: OperationsViewResponse, units: readonly AsBuiltUnit[]) => {
    if (mode === "delivery") {
      return (
        <DeliverySection
          name={name}
          data={data}
          units={units}
          onScreen={onScreen}
          busy={refreshing}
          onStale={reload}
          onChanged={changed}
        />
      );
    }
    const ctx: RecordContext = {
      name,
      units,
      onScreen,
      latest: latestPublished(versions),
      busy: refreshing,
      onStale: reload,
      onChanged: changed,
    };
    return (
      <>
        <SysCard>
          <IncidentsSection incidents={data.incidencias} {...ctx} />
        </SysCard>
        <SysCard>
          <TasksSection kind="maintenance" tasks={data.mantenimiento} {...ctx} />
        </SysCard>
        <SysCard>
          <TasksSection kind="disposal" tasks={data.retiro} {...ctx} />
        </SysCard>
      </>
    );
  };

  return (
    <div style={{ ...LC.stack, gap: 16 }}>
      <SysCard>
        <div style={LC.stack}>
          <PanelHeader
            title={t(mode === "delivery" ? "systems.lifecycle.delivery.title" : "systems.lifecycle.segments.operations")}
            busy={refreshing}
            onReload={reload}
          />
          <p style={LC.hint}>{t("systems.lifecycle.humanOnly")}</p>
          {state.status === "ready" ? null : <ReadPending state={state} reference={name} onRetry={reload} />}
        </div>
      </SysCard>
      {state.status === "ready" ? content(state.data.operations, state.data.units) : null}
    </div>
  );
}
