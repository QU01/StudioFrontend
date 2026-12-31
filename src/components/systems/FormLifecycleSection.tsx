"use client";

// Paso 15 «Ciclo de vida y acuerdos» del formulario de autoría 2.0 (fase 26, 26-13; SYS-69..SYS-72, D-536,
// D-537, D-542..D-544, D-550). Siete editores sobre el modelo de `systemsForm.ts`:
//
// - Etapas y gates (`lifecycle`). Sin gates propios valen los seis por defecto. Un ciclo propio los declara
//   todos: G1–G6 conservan su id y su orden, así que esos seis no se quitan, no cambian de id y no se mueven; los
//   añadidos van delante, entre medias o detrás. Si un borrador llega con la plantilla rota se ofrece repararla.
//   Cada criterio lo juzga un control automático (`GET /lifecycle/controls`) o lo confirma una persona con
//   evidencia (`regla: null`). `margen_pct` se guarda, pero ningún gate lo aplica: su ayuda lo dice.
// - Ficha as-built (`as_built`): la baseline, las unidades previstas con sus magnitudes y las notas.
// - Puntos de entrega, incidencias, tareas de mantenimiento y de retiro y especificaciones a proveedor.
//
// Aquí sólo se preparan plantillas (T-26-52). Los estados, las desviaciones, la matriz de cumplimiento y los datos
// de una unidad los registra una persona en la pestaña «Ciclo de vida y acuerdos» de una baseline publicada:
// viajan intactos en la fila original y sólo se enseñan en «Campos que se conservan sin editar».
//
// Los ids del DOM son los de `fieldDomId`, así que `locateField` lleva a cada control el hallazgo del servidor
// (`lifecycle.gates[G7].criterios[C1].regla`) y `shapeErrors` marca los obligatorios. Todo el texto del spec y de
// los controles se pinta como texto de React (T-26-53).

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { Notice } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { getLifecycleControls } from "@/lib/systems";
import {
  AS_BUILT_ROW,
  LIFECYCLE_ROW,
  PUBLISH_VERSION,
  TEMPLATE_GATES,
  blankAsBuiltComponentValues,
  blankAsBuiltValues,
  blankDeliveryItemValues,
  blankDisposalTaskValues,
  blankExternalMagnitudeValues,
  blankIncidentValues,
  blankLifecycleCriterionValues,
  blankLifecycleGateValues,
  blankLifecycleStageValues,
  blankLifecycleValues,
  blankMaintenanceTaskValues,
  blankSupplierSpecValues,
  canMoveGate,
  fieldDomId,
  isTemplateGate,
  moveGate,
  newRowKey,
  nextGateId,
  nextLifecycleId,
  orderGateIds,
  restoreTemplateGates,
  templateGatesBroken,
  type AsBuiltComponentRow,
  type AsBuiltComponentValues,
  type AsBuiltValues,
  type DeliveryItemRow,
  type DisposalTaskRow,
  type ExternalMagnitudeRow,
  type ExternalMagnitudeValues,
  type FormRow,
  type IncidentRow,
  type LifecycleCriterionRow,
  type LifecycleCriterionValues,
  type LifecycleGateRow,
  type LifecycleGateValues,
  type LifecycleStageRow,
  type LifecycleStageValues,
  type LifecycleValues,
  type MaintenanceTaskRow,
  type SupplierSpecRow,
  type SystemForm,
} from "@/lib/systemsForm";
import type { IncidentSeverity, LifecycleControlMeta } from "@/lib/systemsTypes";
import {
  CheckboxField,
  FieldGrid,
  FormHint,
  MultiNodeField,
  NumberField,
  PreservedBlock,
  RowTable,
  SECTION_STACK,
  SelectField,
  TextField,
  patchRow,
  preservedEntries,
  type NodeOption,
  type SectionProps,
  type SelectOption,
} from "./FormFields";
import { SysButton } from "./ui";

/**
 * Controles que miden lo que pasa después de aprobar el producto (`CONTROLES_TRAS_LA_APROBACION` de
 * `app/systems/lifecycle.py`). En un gate hasta G6 el servidor avisa; aquí se adelanta el aviso, que no bloquea.
 */
const AFTER_APPROVAL: readonly string[] = ["as_built.no_open_deviations", "delivery.all_mandatory_closed", "incidents.no_open_blocking"];
const SEVERITIES: readonly IncidentSeverity[] = ["bloqueante", "mayor", "menor", "observacion"];

type ListKey = "delivery_items" | "incidents" | "maintenance_tasks" | "disposal_tasks" | "supplier_specs";

const STACK: CSSProperties = { display: "flex", flexDirection: "column", gap: 12 };
const WIDE: CSSProperties = { gridColumn: "1 / -1" };
const PANEL: CSSProperties = { ...STACK, padding: 16, borderRadius: 12, border: "1px solid var(--sys-divider)" };

/** Bloque con título, para lo que no es una tabla de filas (gates y ficha as-built). */
function Section({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} style={STACK}>
      <h3 id={id} style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)" }}>
        {title}
      </h3>
      <FormHint>{hint}</FormHint>
      {children}
    </section>
  );
}

/** Botón que pide una segunda pulsación: para lo que descarta varias filas de una vez. */
function ConfirmButton({ label, question, confirm, cancel, onConfirm }: { label: string; question: string; confirm: string; cancel: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <SysButton variant="ghost" size="compact" onClick={() => setAsking(true)}>
        {label}
      </SysButton>
    );
  }
  return (
    <span role="alert" className="flex flex-wrap items-center" style={{ gap: 8, fontSize: 13, color: "var(--ink-primary)" }}>
      {question}
      <SysButton
        variant="secondary"
        size="compact"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirm}
      </SysButton>
      <SysButton variant="ghost" size="compact" onClick={() => setAsking(false)}>
        {cancel}
      </SysButton>
    </span>
  );
}

/** Subir y bajar una fila cuyo orden es contenido. */
function MoveButtons({ up, down, upLabel, downLabel, onMove }: { up: boolean; down: boolean; upLabel: string; downLabel: string; onMove: (delta: -1 | 1) => void }) {
  return (
    <span className="inline-flex items-center" style={{ gap: 4 }}>
      <SysButton variant="ghost" size="compact" icon={ArrowUp} disabled={!up} aria-label={upLabel} title={upLabel} onClick={() => onMove(-1)} />
      <SysButton variant="ghost" size="compact" icon={ArrowDown} disabled={!down} aria-label={downLabel} title={downLabel} onClick={() => onMove(1)} />
    </span>
  );
}

function optionsOf<T extends { id: string }>(rows: readonly FormRow<T>[], name: (v: T) => string): NodeOption[] {
  return rows.filter((r) => r.values.id.trim() !== "").map((r) => ({ id: r.values.id, nombre: name(r.values) }));
}

/** Lo que puede citar un `ref_ids` de esta fase: cualquier elemento de la spec, una vez cada id. */
function refOptions(form: SystemForm, ownId: string): NodeOption[] {
  const risks = Array.isArray(form.specExtras.risks) ? (form.specExtras.risks as unknown[]) : [];
  const all: NodeOption[] = [
    ...optionsOf(form.tree, (v) => v.nombre),
    ...optionsOf(form.requirements, (v) => v.texto),
    ...optionsOf(form.interfaces, (v) => v.nombre),
    ...optionsOf(form.needs, (v) => v.texto),
    ...optionsOf(form.verifications, (v) => v.descripcion),
    ...optionsOf(form.validations, (v) => v.criterio),
    ...optionsOf(form.functions, (v) => v.nombre),
    ...optionsOf(form.logical_elements, (v) => v.nombre),
    ...optionsOf(form.modes, (v) => v.nombre),
    ...optionsOf(form.decisions, (v) => v.titulo),
    ...optionsOf(form.work_packages, (v) => v.nombre),
    ...optionsOf(form.integration_steps, (v) => v.nombre),
    ...optionsOf(form.delivery_items, (v) => v.titulo),
    ...optionsOf(form.incidents, (v) => v.titulo),
    ...optionsOf(form.maintenance_tasks, (v) => v.nombre),
    ...optionsOf(form.disposal_tasks, (v) => v.nombre),
    ...optionsOf(form.supplier_specs, (v) => v.proveedor),
    ...optionsOf(form.as_built?.values.componentes ?? [], (v) => v.descripcion),
    ...risks.flatMap((r) => {
      const o = r as { id?: unknown; descripcion?: unknown } | null;
      return typeof o?.id === "string" ? [{ id: o.id, nombre: typeof o.descripcion === "string" ? o.descripcion : "" }] : [];
    }),
  ];
  const byId = new Map<string, NodeOption>();
  for (const o of all) if (o.id !== ownId && !byId.has(o.id)) byId.set(o.id, o);
  return [...byId.values()];
}

/** Nodos que se pueden comprar: las hojas físicas, con modelo o sin él (`all_leaf_node_ids`). */
function leafNodes(form: SystemForm): NodeOption[] {
  const externos = new Set(form.external_components.map((r) => r.values.node_id));
  const hojas = form.tree.filter((r) => r.values.leafKind.trim() !== "" || externos.has(r.values.id));
  return optionsOf(hojas, (v) => v.nombre);
}

export function FormLifecycleSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const l = (k: string, vars?: Record<string, string | number>) => t(`systems.form.lifecycle.${k}`, vars);
  const loc = (k: string) => t(`systems.external.locator.${k}`, { n: "" }).trim();
  const is20 = form.sysSchemaVersion === PUBLISH_VERSION;

  // `undefined` mientras se leen; `null` si no se pudieron leer (los criterios que ya los nombran se conservan).
  const [controls, setControls] = useState<LifecycleControlMeta[] | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    getLifecycleControls().then(
      (list) => alive && setControls(list),
      () => alive && setControls(null),
    );
    return () => {
      alive = false;
    };
  }, []);

  const treeNodes = optionsOf(form.tree, (v) => v.nombre);
  const modes = optionsOf(form.modes, (v) => v.nombre);
  const requirements = optionsOf(form.requirements, (v) => v.texto);
  const interfaces = optionsOf(form.interfaces, (v) => v.nombre);
  const noneOf = (items: string) => ({
    emptyLabel: t("systems.common.none"),
    emptyHint: t("systems.form.emptySection", { items }),
  });

  // ── Etapas y gates ─────────────────────────────────────────────────────────
  const updateLifecycle = (update: (v: LifecycleValues) => LifecycleValues) =>
    onChange((prev) => {
      const row = prev.lifecycle ?? { key: LIFECYCLE_ROW, original: null, values: blankLifecycleValues() };
      return { ...prev, lifecycle: { ...row, values: update(row.values) } };
    });
  const ciclo = form.lifecycle?.values ?? blankLifecycleValues();
  const { etapas, gates } = ciclo;
  const broken = templateGatesBroken(gates);
  const lastTemplate = gates.findIndex((g) => g.values.id === "G6");
  const gateName = (id: string) => l(`templateNames.${id}`);

  const setGate = (key: string, patch: Partial<LifecycleGateValues>) =>
    updateLifecycle((v) => ({ ...v, gates: patchRow(v.gates, key, patch) }));
  const updateCriteria = (key: string, update: (rows: LifecycleCriterionRow[]) => LifecycleCriterionRow[]) =>
    updateLifecycle((v) => ({
      ...v,
      gates: v.gates.map((g) => (g.key === key ? { ...g, values: { ...g.values, criterios: update(g.values.criterios) } } : g)),
    }));
  const setStage = (key: string, patch: Partial<LifecycleStageValues>) =>
    updateLifecycle((v) => ({ ...v, etapas: patchRow(v.etapas, key, patch) }));
  // Las etapas siguen el orden de los gates: al mover uno, las suyas se reordenan con él.
  const shiftGate = (key: string, delta: -1 | 1) =>
    updateLifecycle((v) => {
      const next = moveGate(v.gates, key, delta);
      return { gates: next, etapas: v.etapas.map((e) => ({ ...e, values: { ...e.values, gate_ids: orderGateIds(e.values.gate_ids, next) } })) };
    });
  const shiftStage = (key: string, delta: -1 | 1) =>
    updateLifecycle((v) => {
      const i = v.etapas.findIndex((e) => e.key === key);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= v.etapas.length) return v;
      const next = [...v.etapas];
      [next[i], next[j]] = [next[j], next[i]];
      return { ...v, etapas: next };
    });

  const controlOptions: SelectOption[] = [
    { value: "", label: l("humanCriterion") },
    ...(controls ?? []).map((c) => ({ value: c.id, label: `${c.id} · ${c.descripcion}` })),
  ];

  const renderCriterion = (gate: LifecycleGateRow, index: number, row: LifecycleCriterionRow) => {
    const v = row.values;
    const base = { section: "lifecycle" as const, rowKey: row.key, errors };
    const set = (patch: Partial<LifecycleCriterionValues>) => updateCriteria(gate.key, (rows) => patchRow(rows, row.key, patch));
    const early = index <= lastTemplate && AFTER_APPROVAL.includes(v.regla);
    return (
      <FieldGrid min={150}>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => set({ id: x })} mono required />
        <SelectField
          {...base}
          field="momento"
          label={l("moment")}
          value={v.momento}
          options={["entrada", "salida"].map((m) => ({ value: m, label: t(`systems.lifecycle.gates.moments.${m}`) }))}
          onChange={(x) => set({ momento: x })}
        />
        <SelectField
          {...base}
          field="efecto"
          label={l("effect")}
          value={v.efecto}
          options={["bloquea", "avisa"].map((e) => ({ value: e, label: t(`systems.lifecycle.gates.effects.${e}`) }))}
          onChange={(x) => set({ efecto: x })}
        />
        <TextField {...base} field="texto" label={l("criterionText")} value={v.texto} onChange={(x) => set({ texto: x })} multiline rows={2} wide required />
        <SelectField
          {...base}
          field="regla"
          label={l("judgedBy")}
          value={v.regla}
          options={controlOptions}
          onChange={(x) => set({ regla: x })}
          hint={v.regla === "" ? l("humanHint") : l("controlHint")}
          wide
        />
        {early ? (
          <div style={WIDE}>
            <Notice tone="warn">{l("afterApproval")}</Notice>
          </div>
        ) : null}
      </FieldGrid>
    );
  };

  const renderGate = (row: LifecycleGateRow, index: number) => {
    const v = row.values;
    const base = { section: "lifecycle" as const, rowKey: row.key, errors };
    // Con el id repetido no se bloquea ninguno: hay que poder corregirlo.
    const template = isTemplateGate(gates, row) && gates.filter((g) => g.values.id === v.id).length === 1;
    const id = v.id.trim() || `#${index + 1}`;
    // Sólo un borrador con la plantilla rota trae otra `plantilla`: se enseña para poder quitarla.
    const templateOptions: SelectOption[] = template ? [{ value: v.plantilla, label: l("templateGate") }] : [{ value: "", label: l("addedGate") }];
    return (
      <li key={row.key} style={PANEL}>
        <div className="flex flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }}>
            <span style={{ fontFamily: "var(--quasar-font-mono)" }}>{id}</span>
            {v.nombre ? ` · ${v.nombre}` : ""}
          </span>
          {template ? (
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{l("templateFixed")}</span>
          ) : (
            <span className="inline-flex items-center" style={{ gap: 4 }}>
              <MoveButtons
                up={canMoveGate(gates, row.key, -1)}
                down={canMoveGate(gates, row.key, 1)}
                upLabel={l("moveUp", { id })}
                downLabel={l("moveDown", { id })}
                onMove={(delta) => shiftGate(row.key, delta)}
              />
              <SysButton
                variant="ghost"
                size="compact"
                icon={Trash2}
                aria-label={t("systems.form.remove", { item: l("gate"), id })}
                title={t("systems.form.remove", { item: l("gate"), id })}
                onClick={() => updateLifecycle((cur) => ({ ...cur, gates: cur.gates.filter((g) => g.key !== row.key) }))}
              />
            </span>
          )}
        </div>
        <FieldGrid>
          <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setGate(row.key, { id: x })} mono required disabled={template} />
          <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => setGate(row.key, { nombre: x })} required />
          <SelectField
            {...base}
            field="plantilla"
            label={l("template")}
            value={v.plantilla}
            options={templateOptions}
            onChange={(x) => setGate(row.key, { plantilla: x })}
            disabled={template || v.plantilla === ""}
          />
          <NumberField
            {...base}
            field="margen_pct"
            label={l("margin")}
            value={v.margen_pct}
            onChange={(x) => setGate(row.key, { margen_pct: x })}
            hint={l("marginHint")}
          />
        </FieldGrid>
        <RowTable
          nested
          title={l("criteria")}
          itemLabel={l("criterion")}
          itemsLabel={l("criteriaItems")}
          rows={v.criterios}
          rowLabel={(r) => r.values.id}
          renderRow={(r) => renderCriterion(row, index, r)}
          addId={fieldDomId("lifecycle", row.key, "criterios")}
          onAdd={() =>
            updateCriteria(row.key, (rows) => [
              ...rows,
              { key: newRowKey(`${row.key}c`), original: null, values: { ...blankLifecycleCriterionValues(), id: nextLifecycleId("C", rows) } },
            ])
          }
          onRemove={(key) => updateCriteria(row.key, (rows) => rows.filter((r) => r.key !== key))}
        />
        <PreservedBlock
          fields={preservedEntries(preserved.lifecycle[row.key], row.original, {
            criterios: new Map(v.criterios.map((r) => [r.values.id, r.original])),
          })}
        />
      </li>
    );
  };

  const gateOptions: NodeOption[] =
    gates.length > 0
      ? gates.filter((g) => g.values.id.trim() !== "").map((g) => ({ id: g.values.id, nombre: g.values.nombre }))
      : TEMPLATE_GATES.map((g) => ({ id: g, nombre: gateName(g) }));

  const renderStage = (row: LifecycleStageRow, index: number) => {
    const v = row.values;
    const base = { section: "lifecycle" as const, rowKey: row.key, errors };
    const id = v.id.trim() || `#${index + 1}`;
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setStage(row.key, { id: x })} mono required />
        <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => setStage(row.key, { nombre: x })} required />
        <MoveButtons
          up={index > 0}
          down={index < etapas.length - 1}
          upLabel={l("moveUp", { id })}
          downLabel={l("moveDown", { id })}
          onMove={(delta) => shiftStage(row.key, delta)}
        />
        <MultiNodeField
          {...base}
          field="gate_ids"
          label={l("stageGates")}
          value={v.gate_ids}
          nodes={gateOptions}
          emptyLabel={t("systems.common.none")}
          onChange={(x) => setStage(row.key, { gate_ids: orderGateIds(x, gates) })}
          hint={l("stageGatesHint")}
          wide
        />
        <TextField
          {...base}
          field="descripcion"
          label={f("description")}
          value={v.descripcion}
          onChange={(x) => setStage(row.key, { descripcion: x })}
          multiline
          rows={2}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.lifecycle[row.key], row.original)} />
      </FieldGrid>
    );
  };

  // ── Ficha as-built ─────────────────────────────────────────────────────────
  const ficha = form.as_built;
  const deviations = Array.isArray(ficha?.original?.desviaciones) ? ficha.original.desviaciones.length : 0;
  const updateAsBuilt = (update: (v: AsBuiltValues) => AsBuiltValues) =>
    onChange((prev) => (prev.as_built ? { ...prev, as_built: { ...prev.as_built, values: update(prev.as_built.values) } } : prev));
  const setComponent = (key: string, patch: Partial<AsBuiltComponentValues>) =>
    updateAsBuilt((v) => ({ ...v, componentes: patchRow(v.componentes, key, patch) }));
  const updateMagnitudes = (key: string, update: (rows: ExternalMagnitudeRow[]) => ExternalMagnitudeRow[]) =>
    updateAsBuilt((v) => ({
      ...v,
      componentes: v.componentes.map((c) => (c.key === key ? { ...c, values: { ...c.values, magnitudes: update(c.values.magnitudes) } } : c)),
    }));
  const nodeSelect: SelectOption[] = [
    { value: "", label: t("systems.lifecycle.chooseComponent") },
    ...treeNodes.map((n) => ({ value: n.id, label: n.nombre ? `${n.id} · ${n.nombre}` : n.id })),
  ];

  const renderMagnitude = (componentKey: string, row: ExternalMagnitudeRow) => {
    const q = row.values;
    const base = { section: "as_built" as const, rowKey: row.key, errors };
    const set = (patch: Partial<ExternalMagnitudeValues>) => updateMagnitudes(componentKey, (rows) => patchRow(rows, row.key, patch));
    return (
      <FieldGrid min={130}>
        <TextField {...base} field="nombre" label={f("nombre")} value={q.nombre} onChange={(x) => set({ nombre: x })} mono required />
        <NumberField {...base} field="valor" label={l("expectedValue")} value={q.valor} onChange={(x) => set({ valor: x })} required minWidth={110} />
        <TextField {...base} field="unidad" label={f("unit")} value={q.unidad} onChange={(x) => set({ unidad: x })} mono required minWidth={90} />
        <TextField {...base} field="cita" label={loc("cita")} value={q.cita} onChange={(x) => set({ cita: x })} minWidth={160} />
        <TextField {...base} field="pagina" label={loc("pagina")} value={q.pagina} onChange={(x) => set({ pagina: x })} mono minWidth={90} />
        <TextField {...base} field="tabla" label={loc("tabla")} value={q.tabla} onChange={(x) => set({ tabla: x })} mono minWidth={90} />
        <TextField {...base} field="figura" label={loc("figura")} value={q.figura} onChange={(x) => set({ figura: x })} minWidth={100} />
      </FieldGrid>
    );
  };

  const renderComponent = (row: AsBuiltComponentRow) => {
    const v = row.values;
    const base = { section: "as_built" as const, rowKey: row.key, errors };
    return (
      <div style={STACK}>
        <FieldGrid>
          <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setComponent(row.key, { id: x })} mono required />
          <SelectField
            {...base}
            field="node_id"
            label={t("systems.lifecycle.component")}
            value={v.node_id}
            options={nodeSelect}
            onChange={(x) => setComponent(row.key, { node_id: x })}
            mono
            required
          />
          <TextField
            {...base}
            field="descripcion"
            label={f("description")}
            value={v.descripcion}
            onChange={(x) => setComponent(row.key, { descripcion: x })}
            multiline
            rows={2}
            wide
          />
        </FieldGrid>
        <RowTable
          nested
          title={l("magnitudes")}
          itemLabel={l("magnitude")}
          itemsLabel={l("magnitudeItems")}
          rows={v.magnitudes}
          rowLabel={(r) => r.values.nombre}
          renderRow={(r) => renderMagnitude(row.key, r)}
          addId={fieldDomId("as_built", row.key, "magnitudes")}
          onAdd={() =>
            updateMagnitudes(row.key, (rows) => [
              ...rows,
              { key: newRowKey(`${row.key}m`), original: null, values: blankExternalMagnitudeValues() },
            ])
          }
          onRemove={(key) => updateMagnitudes(row.key, (rows) => rows.filter((r) => r.key !== key))}
        />
        <PreservedBlock
          fields={preservedEntries(preserved.as_built[row.key], row.original, {
            magnitudes: new Map(v.magnitudes.map((r) => [r.values.nombre, r.original])),
          })}
        />
      </div>
    );
  };

  // ── Entrega, operación y proveedores ───────────────────────────────────────
  const list = <T extends { id: string }>(section: ListKey, rowsOf: (s: SystemForm) => FormRow<T>[], blank: () => T, prefix: string) => ({
    set: (key: string, patch: Partial<T>) => onChange((prev) => ({ ...prev, [section]: patchRow(rowsOf(prev), key, patch) })),
    onAdd: () =>
      onChange((prev) => ({
        ...prev,
        [section]: [
          ...rowsOf(prev),
          { key: newRowKey(section.slice(0, 2)), original: null, values: { ...blank(), id: nextLifecycleId(prefix, rowsOf(prev)) } },
        ],
      })),
    onRemove: (key: string) => onChange((prev) => ({ ...prev, [section]: rowsOf(prev).filter((r) => r.key !== key) })),
  });
  const delivery = list("delivery_items", (s) => s.delivery_items, blankDeliveryItemValues, "ENT");
  const incidents = list("incidents", (s) => s.incidents, blankIncidentValues, "INC");
  const maintenance = list("maintenance_tasks", (s) => s.maintenance_tasks, blankMaintenanceTaskValues, "MNT");
  const disposal = list("disposal_tasks", (s) => s.disposal_tasks, blankDisposalTaskValues, "RET");
  const suppliers = list("supplier_specs", (s) => s.supplier_specs, blankSupplierSpecValues, "SPEC");

  const renderDelivery = (row: DeliveryItemRow) => {
    const v = row.values;
    const base = { section: "delivery_items" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => delivery.set(row.key, { id: x })} mono required />
        <TextField {...base} field="titulo" label={l("itemTitle")} value={v.titulo} onChange={(x) => delivery.set(row.key, { titulo: x })} required />
        <TextField {...base} field="owner" label={f("owner")} value={v.owner} onChange={(x) => delivery.set(row.key, { owner: x })} />
        <CheckboxField {...base} field="obligatorio" label={l("mandatory")} checked={v.obligatorio} onChange={(x) => delivery.set(row.key, { obligatorio: x })} />
        <MultiNodeField
          {...base}
          field="ref_ids"
          label={l("refs")}
          value={v.ref_ids}
          nodes={refOptions(form, v.id)}
          emptyLabel={t("systems.common.none")}
          emptyHint={l("noRefs")}
          onChange={(x) => delivery.set(row.key, { ref_ids: x })}
          wide
        />
        <TextField {...base} field="descripcion" label={f("description")} value={v.descripcion} onChange={(x) => delivery.set(row.key, { descripcion: x })} multiline rows={2} wide />
        <PreservedBlock fields={preservedEntries(preserved.delivery_items[row.key], row.original)} />
      </FieldGrid>
    );
  };

  const severityOptions: SelectOption[] = [
    { value: "", label: l("noSeverity") },
    ...SEVERITIES.map((s) => ({ value: s, label: t(`systems.lifecycle.incidents.severities.${s}`) })),
  ];
  const renderIncident = (row: IncidentRow) => {
    const v = row.values;
    const base = { section: "incidents" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => incidents.set(row.key, { id: x })} mono required />
        <TextField {...base} field="titulo" label={l("itemTitle")} value={v.titulo} onChange={(x) => incidents.set(row.key, { titulo: x })} required />
        <SelectField
          {...base}
          field="severidad"
          label={t("systems.lifecycle.incidents.severity")}
          value={v.severidad}
          options={severityOptions}
          onChange={(x) => incidents.set(row.key, { severidad: x })}
        />
        <MultiNodeField {...base} {...noneOf(l("modeItems"))} field="mode_ids" label={l("modes")} value={v.mode_ids} nodes={modes} onChange={(x) => incidents.set(row.key, { mode_ids: x })} wide />
        <MultiNodeField
          {...base}
          {...noneOf(t("systems.form.items.requirements"))}
          field="requirement_ids"
          label={l("requirements")}
          value={v.requirement_ids}
          nodes={requirements}
          onChange={(x) => incidents.set(row.key, { requirement_ids: x })}
          wide
        />
        <MultiNodeField
          {...base}
          field="ref_ids"
          label={l("refs")}
          value={v.ref_ids}
          nodes={refOptions(form, v.id)}
          emptyLabel={t("systems.common.none")}
          emptyHint={l("noRefs")}
          onChange={(x) => incidents.set(row.key, { ref_ids: x })}
          wide
        />
        <TextField {...base} field="descripcion" label={f("description")} value={v.descripcion} onChange={(x) => incidents.set(row.key, { descripcion: x })} multiline rows={2} wide />
        <PreservedBlock fields={preservedEntries(preserved.incidents[row.key], row.original)} />
      </FieldGrid>
    );
  };

  const renderTask = (section: "maintenance_tasks" | "disposal_tasks", row: MaintenanceTaskRow | DisposalTaskRow) => {
    const v = row.values;
    const base = { section, rowKey: row.key, errors };
    const set = section === "maintenance_tasks" ? maintenance.set : disposal.set;
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => set(row.key, { id: x })} mono required />
        <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => set(row.key, { nombre: x })} required />
        {"intervalo" in v ? (
          <TextField {...base} field="intervalo" label={l("interval")} value={v.intervalo} placeholder={l("intervalPh")} onChange={(x) => maintenance.set(row.key, { intervalo: x })} />
        ) : (
          <TextField {...base} field="normativa" label={l("regulation")} value={v.normativa} onChange={(x) => disposal.set(row.key, { normativa: x })} />
        )}
        <MultiNodeField
          {...base}
          field="node_ids"
          label={t("systems.lifecycle.components")}
          value={v.node_ids}
          nodes={treeNodes}
          onChange={(x) => set(row.key, { node_ids: x })}
          wide
          required
        />
        <TextField {...base} field="descripcion" label={f("description")} value={v.descripcion} onChange={(x) => set(row.key, { descripcion: x })} multiline rows={2} wide />
        <PreservedBlock fields={preservedEntries(preserved[section][row.key], row.original)} />
      </FieldGrid>
    );
  };

  const leaves = leafNodes(form);
  const renderSupplier = (row: SupplierSpecRow) => {
    const v = row.values;
    const base = { section: "supplier_specs" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => suppliers.set(row.key, { id: x })} mono required />
        <TextField {...base} field="proveedor" label={l("supplier")} value={v.proveedor} onChange={(x) => suppliers.set(row.key, { proveedor: x })} />
        <MultiNodeField
          {...base}
          field="node_ids"
          label={l("supplierNodes")}
          value={v.node_ids}
          nodes={leaves}
          emptyHint={l("noLeaves")}
          onChange={(x) => suppliers.set(row.key, { node_ids: x })}
          wide
          required
        />
        <MultiNodeField
          {...base}
          {...noneOf(t("systems.form.items.requirements"))}
          field="requirement_ids"
          label={l("requirements")}
          value={v.requirement_ids}
          nodes={requirements}
          onChange={(x) => suppliers.set(row.key, { requirement_ids: x })}
          wide
        />
        <MultiNodeField
          {...base}
          {...noneOf(t("systems.form.items.interfaces"))}
          field="interface_ids"
          label={l("interfaces")}
          value={v.interface_ids}
          nodes={interfaces}
          onChange={(x) => suppliers.set(row.key, { interface_ids: x })}
          wide
        />
        <TextField {...base} field="descripcion" label={f("description")} value={v.descripcion} onChange={(x) => suppliers.set(row.key, { descripcion: x })} multiline rows={2} wide />
        <PreservedBlock fields={preservedEntries(preserved.supplier_specs[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{l("intro")}</FormHint>
      {!is20 ? <Notice tone="warn">{t("systems.form.management.only20")}</Notice> : null}

      <Section id="sys-f-lifecycle-title" title={t("systems.sections.lifecycle")} hint={l("gatesHint")}>
        {controls === null ? <Notice tone="warn">{l("controlsFailed")}</Notice> : null}
        {broken ? (
          <Notice tone="warn">
            <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
              <span>{l("templateBroken")}</span>
              <SysButton variant="secondary" size="compact" onClick={() => updateLifecycle((v) => ({ ...v, gates: restoreTemplateGates(v.gates, gateName) }))}>
                {l("templateRepair")}
              </SysButton>
            </span>
          </Notice>
        ) : null}
        {gates.length === 0 ? (
          <div className="flex flex-wrap items-center" style={{ gap: 12 }}>
            <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>{l("defaultGates")}</span>
            <SysButton
              id={fieldDomId("lifecycle", LIFECYCLE_ROW, "gates")}
              variant="secondary"
              size="compact"
              onClick={() => updateLifecycle((v) => ({ ...v, gates: restoreTemplateGates([], gateName) }))}
            >
              {l("ownGates")}
            </SysButton>
          </div>
        ) : (
          <>
            <ol style={{ ...STACK, listStyle: "none", margin: 0, padding: 0 }}>{gates.map(renderGate)}</ol>
            <div className="flex flex-wrap items-center" style={{ gap: 12 }}>
              <SysButton
                id={fieldDomId("lifecycle", LIFECYCLE_ROW, "gates")}
                variant="secondary"
                size="compact"
                icon={Plus}
                onClick={() =>
                  updateLifecycle((v) => ({
                    ...v,
                    gates: [...v.gates, { key: newRowKey("lg"), original: null, values: { ...blankLifecycleGateValues(), id: nextGateId(v.gates) } }],
                  }))
                }
              >
                {t("systems.form.add", { item: l("gate") })}
              </SysButton>
              <ConfirmButton
                label={l("useDefaults")}
                question={l("useDefaultsAsk")}
                confirm={l("useDefaultsConfirm")}
                cancel={l("keep")}
                onConfirm={() => updateLifecycle((v) => ({ ...v, gates: [] }))}
              />
            </div>
          </>
        )}
        <RowTable
          title={l("stages")}
          itemLabel={l("stage")}
          itemsLabel={l("stageItems")}
          rows={etapas}
          rowLabel={(r) => r.values.id}
          renderRow={renderStage}
          addId={fieldDomId("lifecycle", LIFECYCLE_ROW, "etapas")}
          onAdd={() =>
            updateLifecycle((v) => ({
              ...v,
              etapas: [...v.etapas, { key: newRowKey("ls"), original: null, values: { ...blankLifecycleStageValues(), id: nextLifecycleId("ET", v.etapas) } }],
            }))
          }
          onRemove={(key) => updateLifecycle((v) => ({ ...v, etapas: v.etapas.filter((e) => e.key !== key) }))}
        />
      </Section>

      <Section id="sys-f-as_built-title" title={t("systems.sections.as_built")} hint={l("asBuiltHint")}>
        {ficha === null ? (
          <div className="flex flex-wrap items-center" style={{ gap: 12 }}>
            <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>{l("noAsBuilt")}</span>
            <SysButton
              variant="secondary"
              size="compact"
              onClick={() =>
                onChange((prev) => ({
                  ...prev,
                  as_built: {
                    key: AS_BUILT_ROW,
                    original: null,
                    values: { ...blankAsBuiltValues(), baseline_ref: prev.origin ? `${prev.registryName}@${prev.origin.version}` : "" },
                  },
                }))
              }
            >
              {l("prepareAsBuilt")}
            </SysButton>
          </div>
        ) : (
          <>
            <FieldGrid>
              <TextField
                section="as_built"
                rowKey={ficha.key}
                errors={errors}
                field="baseline_ref"
                label={l("baseline")}
                value={ficha.values.baseline_ref}
                placeholder={l("baselinePh")}
                hint={l("baselineHint")}
                onChange={(x) => updateAsBuilt((v) => ({ ...v, baseline_ref: x }))}
                minWidth={260}
                mono
                required
              />
              <TextField
                section="as_built"
                rowKey={ficha.key}
                errors={errors}
                field="notas"
                label={l("notes")}
                value={ficha.values.notas}
                onChange={(x) => updateAsBuilt((v) => ({ ...v, notas: x }))}
                multiline
                rows={2}
                wide
              />
            </FieldGrid>
            {deviations > 0 ? <FormHint>{l("deviationsKept", { n: deviations })}</FormHint> : null}
            <RowTable
              title={l("units")}
              itemLabel={l("unit")}
              itemsLabel={l("unitItems")}
              rows={ficha.values.componentes}
              rowLabel={(r) => r.values.id}
              renderRow={renderComponent}
              addId={fieldDomId("as_built", ficha.key, "componentes")}
              onAdd={() =>
                updateAsBuilt((v) => ({
                  ...v,
                  componentes: [
                    ...v.componentes,
                    { key: newRowKey("ac"), original: null, values: { ...blankAsBuiltComponentValues(), id: nextLifecycleId("AB", v.componentes) } },
                  ],
                }))
              }
              onRemove={(key) => updateAsBuilt((v) => ({ ...v, componentes: v.componentes.filter((c) => c.key !== key) }))}
            />
            <PreservedBlock fields={preservedEntries(preserved.as_built[ficha.key], ficha.original)} />
            <div>
              <ConfirmButton
                label={l("removeAsBuilt")}
                question={l("removeAsBuiltAsk", { n: deviations })}
                confirm={l("removeAsBuiltConfirm")}
                cancel={l("keep")}
                onConfirm={() => onChange((prev) => ({ ...prev, as_built: null }))}
              />
            </div>
          </>
        )}
      </Section>

      <div style={STACK}>
        <FormHint>{l("deliveryHint")}</FormHint>
        <RowTable
          title={t("systems.sections.delivery_items")}
          itemLabel={l("deliveryItem")}
          itemsLabel={l("deliveryItems")}
          rows={form.delivery_items}
          rowLabel={(r) => r.values.id}
          renderRow={renderDelivery}
          onAdd={delivery.onAdd}
          onRemove={delivery.onRemove}
        />
      </div>
      <div style={STACK}>
        <FormHint>{l("incidentsHint")}</FormHint>
        <RowTable
          title={t("systems.sections.incidents")}
          itemLabel={l("incident")}
          itemsLabel={l("incidentItems")}
          rows={form.incidents}
          rowLabel={(r) => r.values.id}
          renderRow={renderIncident}
          onAdd={incidents.onAdd}
          onRemove={incidents.onRemove}
        />
      </div>
      <RowTable
        title={t("systems.sections.maintenance_tasks")}
        itemLabel={l("maintenanceTask")}
        itemsLabel={l("maintenanceItems")}
        rows={form.maintenance_tasks}
        rowLabel={(r) => r.values.id}
        renderRow={(r) => renderTask("maintenance_tasks", r)}
        onAdd={maintenance.onAdd}
        onRemove={maintenance.onRemove}
      />
      <RowTable
        title={t("systems.sections.disposal_tasks")}
        itemLabel={l("disposalTask")}
        itemsLabel={l("disposalItems")}
        rows={form.disposal_tasks}
        rowLabel={(r) => r.values.id}
        renderRow={(r) => renderTask("disposal_tasks", r)}
        onAdd={disposal.onAdd}
        onRemove={disposal.onRemove}
      />
      <div style={STACK}>
        <FormHint>{l("suppliersHint")}</FormHint>
        <RowTable
          title={t("systems.sections.supplier_specs")}
          itemLabel={l("supplierSpec")}
          itemsLabel={l("supplierItems")}
          rows={form.supplier_specs}
          rowLabel={(r) => r.values.id}
          renderRow={renderSupplier}
          onAdd={suppliers.onAdd}
          onRemove={suppliers.onRemove}
        />
      </div>
    </div>
  );
}
