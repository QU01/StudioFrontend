"use client";

// Paso 4 del formulario de autoría (17-12; UI-SPEC §S2; D-333): interfaces por filas (emisor y
// receptor entre los nodos del árbol) y, bajo cada una, la subtabla de variables que viajan de una
// salida del emisor a una entrada del receptor. El esquema exige al menos una variable por interfaz:
// `shapeErrors` lo marca en el botón «Añadir variable».
//
// Fase 22 (Plan 22-14; SYS-52, D-447..D-450): en un formulario 2.0 el paso 8 tiene tres bloques
// separados: puertos (`ports`), interfaces con `from_port` / `to_port` (filtrados por el nodo del
// extremo y por dirección: un origen no puede ser una entrada ni un destino una salida) y `flujo`, y la
// secuencia de integración (`integration_steps`). Un puerto o una interfaz sin flujo (los migrados de
// 1.x, D-448) lleva un aviso para que la persona elija el tipo antes de publicar; guardar el borrador
// sigue permitido y el flujo nunca se inventa. En 1.0/1.1 sólo se edita la tabla de interfaces.

import { CircleAlert } from "lucide-react";

import { useT } from "@/lib/i18n";
import {
  blankIntegrationStepValues,
  blankInterfaceValues,
  blankPortValues,
  blankVariableValues,
  fieldDomId,
  newRowKey,
  nextIntegrationStepId,
  nextPortId,
  type FormRow,
  type IntegrationStepValues,
  type InterfaceValues,
  type PortValues,
  type VariableValues,
} from "@/lib/systemsForm";
import { isSpec20 } from "@/lib/systemsModel";
import {
  FieldGrid,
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
import { TONES } from "./ui";

type VariableRows = FormRow<VariableValues>[];

const FLOWS = ["material", "energia", "informacion", "mecanico", "termico", "electrico", "otro"] as const;
const DIRECTIONS = ["entrada", "salida", "bidireccional"] as const;
const STEP_STATES = ["planificada", "retirada"] as const;

/** Aviso de flujo sin declarar (D-448): visible, sin bloquear el borrador. */
function FlowWarning({ text }: { text: string }) {
  return (
    <div
      className="flex items-start"
      style={{ gridColumn: "1 / -1", gap: 6, fontSize: 12, lineHeight: 1.4, color: TONES.warning.text }}
    >
      <CircleAlert size={14} strokeWidth={1.5} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{text}</span>
    </div>
  );
}

export function FormInterfacesSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const p = (k: string) => t(`systems.form.ports.${k}`);
  const is20 = isSpec20({ sys_schema_version: form.sysSchemaVersion });
  const setPort = (key: string, patch: Partial<PortValues>) =>
    onChange((prev) => ({ ...prev, ports: patchRow(prev.ports, key, patch) }));
  const setStep = (key: string, patch: Partial<IntegrationStepValues>) =>
    onChange((prev) => ({ ...prev, integration_steps: patchRow(prev.integration_steps, key, patch) }));
  const flowOptions: SelectOption[] = [
    { value: "", label: p("noFlow") },
    ...FLOWS.map((x) => ({ value: x, label: t(`systems.interfaces.flows.${x}`) })),
  ];
  const directionOptions: SelectOption[] = DIRECTIONS.map((d) => ({ value: d, label: t(`systems.form.ports.directions.${d}`) }));
  const stepStateOptions: SelectOption[] = STEP_STATES.map((s) => ({ value: s, label: t(`systems.states.${s}`) }));
  const portLabel = (r: FormRow<PortValues>) => (r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id);
  /** Puertos de `nodeId` que pueden ser `end` de una interfaz (origen: no entrada; destino: no salida). */
  const portOptions = (nodeId: string, end: "from" | "to"): SelectOption[] => [
    { value: "", label: p("choosePort") },
    ...form.ports
      .filter(
        (r) =>
          r.values.id.trim() !== "" &&
          nodeId.trim() !== "" &&
          r.values.node_id === nodeId &&
          r.values.direccion !== (end === "from" ? "entrada" : "salida"),
      )
      .map((r) => ({ value: r.values.id, label: portLabel(r) })),
  ];
  const treeNodes: NodeOption[] = form.tree.map((r) => ({ id: r.values.id, nombre: r.values.nombre }));
  const interfaceNodes: NodeOption[] = form.interfaces.map((r) => ({ id: r.values.id, nombre: r.values.nombre }));
  const setRow = (key: string, patch: Partial<InterfaceValues>) =>
    onChange((prev) => ({ ...prev, interfaces: patchRow(prev.interfaces, key, patch) }));
  const setVariables = (key: string, update: (rows: VariableRows) => VariableRows) =>
    onChange((prev) => ({
      ...prev,
      interfaces: prev.interfaces.map((r) =>
        r.key === key ? { ...r, values: { ...r.values, variables: update(r.values.variables) } } : r,
      ),
    }));

  const nodeOptions: SelectOption[] = [
    { value: "", label: t("systems.form.fields.noneOption") },
    ...form.tree
      .filter((r) => r.values.id.trim() !== "")
      .map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id })),
  ];

  const renderVariable = (ifKey: string, vr: FormRow<VariableValues>) => {
    const v = vr.values;
    const base = { section: "interfaces" as const, rowKey: vr.key, errors };
    const set = (patch: Partial<VariableValues>) => setVariables(ifKey, (rows) => patchRow(rows, vr.key, patch));
    return (
      <FieldGrid min={150}>
        <TextField {...base} field="nombre" label={f("varName")} value={v.nombre} onChange={(x) => set({ nombre: x })} mono required />
        <TextField
          {...base}
          field="from_output"
          label={f("fromOutput")}
          value={v.from_output}
          onChange={(x) => set({ from_output: x })}
          mono
          required
        />
        <TextField
          {...base}
          field="to_input"
          label={f("toInput")}
          value={v.to_input}
          onChange={(x) => set({ to_input: x })}
          mono
          required
        />
        <TextField {...base} field="unit" label={f("unit")} value={v.unit} onChange={(x) => set({ unit: x })} mono required minWidth={90} />
        <NumberField {...base} field="tol" label={f("tol")} value={v.tol} onChange={(x) => set({ tol: x })} minWidth={90} />
      </FieldGrid>
    );
  };

  const renderRow = (row: FormRow<InterfaceValues>) => {
    const v = row.values;
    const base = { section: "interfaces" as const, rowKey: row.key, errors };
    const varsId = fieldDomId("interfaces", row.key, "variables");
    const subs = { variables: new Map(v.variables.map((vr) => [vr.values.nombre, vr.original] as const)) };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <FieldGrid>
          <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setRow(row.key, { id: x })} mono required />
          <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => setRow(row.key, { nombre: x })} />
          <SelectField
            {...base}
            field="from_node"
            label={f("fromNode")}
            value={v.from_node}
            options={nodeOptions}
            onChange={(x) => setRow(row.key, { from_node: x })}
            mono
            required
          />
          <SelectField
            {...base}
            field="to_node"
            label={f("toNode")}
            value={v.to_node}
            options={nodeOptions}
            onChange={(x) => setRow(row.key, { to_node: x })}
            mono
            required
          />
          {is20 ? (
            <>
              <SelectField
                {...base}
                field="from_port"
                label={p("fromPort")}
                value={v.from_port}
                options={portOptions(v.from_node, "from")}
                onChange={(x) => setRow(row.key, { from_port: x })}
                mono
              />
              <SelectField
                {...base}
                field="to_port"
                label={p("toPort")}
                value={v.to_port}
                options={portOptions(v.to_node, "to")}
                onChange={(x) => setRow(row.key, { to_port: x })}
                mono
              />
              <SelectField
                {...base}
                field="flujo"
                label={p("flow")}
                value={v.flujo}
                options={flowOptions}
                onChange={(x) => setRow(row.key, { flujo: x })}
              />
              {v.flujo === "" ? <FlowWarning text={p("flowRequired")} /> : null}
            </>
          ) : null}
          <TextField
            {...base}
            field="descripcion"
            label={f("description")}
            value={v.descripcion}
            onChange={(x) => setRow(row.key, { descripcion: x })}
            multiline
            wide
          />
        </FieldGrid>
        <div style={{ paddingLeft: 16, borderLeft: "2px solid var(--sys-divider)" }}>
          <RowTable
            nested
            title={t("systems.form.fields.variablesTitle")}
            itemLabel={t("systems.form.items.variable")}
            itemsLabel={t("systems.form.items.variables")}
            rows={v.variables}
            rowLabel={(r) => r.values.nombre}
            renderRow={(vr) => renderVariable(row.key, vr)}
            addId={varsId}
            addError={errors[varsId] ? t("systems.form.errVariables") : undefined}
            onAdd={() =>
              setVariables(row.key, (rows) => [
                ...rows,
                { key: newRowKey(`${row.key}v`), original: null, values: blankVariableValues() },
              ])
            }
            onRemove={(key) => setVariables(row.key, (rows) => rows.filter((r) => r.key !== key))}
          />
        </div>
        <FieldGrid>
          <PreservedBlock fields={preservedEntries(preserved.interfaces[row.key], row.original, subs)} />
        </FieldGrid>
      </div>
    );
  };

  const renderPort = (row: FormRow<PortValues>) => {
    const v = row.values;
    const base = { section: "ports" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setPort(row.key, { id: x })} mono required />
        <SelectField
          {...base}
          field="node_id"
          label={p("node")}
          value={v.node_id}
          options={nodeOptions}
          onChange={(x) => setPort(row.key, { node_id: x })}
          mono
          required
        />
        <TextField {...base} field="nombre" label={p("name")} value={v.nombre} onChange={(x) => setPort(row.key, { nombre: x })} required />
        <SelectField
          {...base}
          field="direccion"
          label={p("direction")}
          value={v.direccion}
          options={directionOptions}
          onChange={(x) => setPort(row.key, { direccion: x })}
          required
        />
        <SelectField
          {...base}
          field="flujo"
          label={p("flow")}
          value={v.flujo}
          options={flowOptions}
          onChange={(x) => setPort(row.key, { flujo: x })}
        />
        <TextField {...base} field="unidad" label={p("unit")} value={v.unidad} onChange={(x) => setPort(row.key, { unidad: x })} mono minWidth={90} />
        <TextField
          {...base}
          field="descripcion"
          label={p("description")}
          value={v.descripcion}
          onChange={(x) => setPort(row.key, { descripcion: x })}
          wide
        />
        {v.flujo === "" ? <FlowWarning text={p("noFlow")} /> : null}
        <PreservedBlock fields={preservedEntries(preserved.ports[row.key], row.original)} />
      </FieldGrid>
    );
  };

  const renderStep = (row: FormRow<IntegrationStepValues>) => {
    const v = row.values;
    const base = { section: "integration_steps" as const, rowKey: row.key, errors };
    const others: NodeOption[] = form.integration_steps
      .filter((r) => r.key !== row.key)
      .map((r) => ({ id: r.values.id, nombre: r.values.nombre }));
    const i = (k: string) => t(`systems.form.integration.${k}`);
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setStep(row.key, { id: x })} mono required />
        <TextField {...base} field="nombre" label={i("name")} value={v.nombre} onChange={(x) => setStep(row.key, { nombre: x })} required />
        <SelectField
          {...base}
          field="estado"
          label={i("state")}
          value={v.estado}
          options={stepStateOptions}
          onChange={(x) => setStep(row.key, { estado: x })}
        />
        <MultiNodeField
          {...base}
          field="node_ids"
          label={i("nodes")}
          value={v.node_ids}
          nodes={treeNodes}
          onChange={(x) => setStep(row.key, { node_ids: x })}
          wide
        />
        <MultiNodeField
          {...base}
          field="interface_ids"
          label={i("interfaces")}
          value={v.interface_ids}
          nodes={interfaceNodes}
          emptyLabel={t("systems.common.none")}
          emptyHint={t("systems.form.emptySection", { items: t("systems.form.items.interfaces") })}
          onChange={(x) => setStep(row.key, { interface_ids: x })}
          wide
        />
        <MultiNodeField
          {...base}
          field="predecesor_ids"
          label={i("predecessors")}
          value={v.predecesor_ids}
          nodes={others}
          emptyLabel={t("systems.common.none")}
          emptyHint={i("empty")}
          onChange={(x) => setStep(row.key, { predecesor_ids: x })}
          wide
        />
        <TextField
          {...base}
          field="descripcion"
          label={i("description")}
          value={v.descripcion}
          onChange={(x) => setStep(row.key, { descripcion: x })}
          multiline
          rows={2}
          wide
        />
        {/* D-550: lo que hay que registrar al ejecutar el paso; es una previsión, no evidencia. */}
        <TextField
          {...base}
          field="evidencia_esperada"
          label={i("expectedEvidence")}
          value={v.evidencia_esperada}
          hint={i("expectedEvidenceHint")}
          onChange={(x) => setStep(row.key, { evidencia_esperada: x })}
          multiline
          rows={2}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.integration_steps[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      {is20 ? (
        <RowTable
          title={p("title")}
          itemLabel={p("title").toLowerCase()}
          itemsLabel={p("title").toLowerCase()}
          rows={form.ports}
          rowLabel={(r) => r.values.id}
          renderRow={renderPort}
          onAdd={() =>
            onChange((prev) => ({
              ...prev,
              ports: [...prev.ports, { key: newRowKey("prt"), original: null, values: { ...blankPortValues(), id: nextPortId(prev.ports) } }],
            }))
          }
          onRemove={(key) => onChange((prev) => ({ ...prev, ports: prev.ports.filter((r) => r.key !== key) }))}
        />
      ) : null}
      <RowTable
        title={t("systems.form.steps.interfaces")}
        itemLabel={t("systems.form.items.interface")}
        itemsLabel={t("systems.form.items.interfaces")}
        rows={form.interfaces}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            interfaces: [...prev.interfaces, { key: newRowKey("i"), original: null, values: blankInterfaceValues() }],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, interfaces: prev.interfaces.filter((r) => r.key !== key) }))}
      />
      {is20 ? (
        <RowTable
          title={t("systems.form.integration.title")}
          itemLabel={t("systems.form.items.step")}
          itemsLabel={t("systems.form.items.steps")}
          rows={form.integration_steps}
          rowLabel={(r) => r.values.id}
          renderRow={renderStep}
          onAdd={() =>
            onChange((prev) => ({
              ...prev,
              integration_steps: [
                ...prev.integration_steps,
                {
                  key: newRowKey("int"),
                  original: null,
                  values: { ...blankIntegrationStepValues(), id: nextIntegrationStepId(prev.integration_steps) },
                },
              ],
            }))
          }
          onRemove={(key) =>
            onChange((prev) => ({ ...prev, integration_steps: prev.integration_steps.filter((r) => r.key !== key) }))
          }
        />
      ) : null}
    </div>
  );
}
