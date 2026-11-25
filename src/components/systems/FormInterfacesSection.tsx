"use client";

// Paso 4 del formulario de autoría (17-12; UI-SPEC §S2; D-333): interfaces por filas (emisor y
// receptor entre los nodos del árbol) y, bajo cada una, la subtabla de variables que viajan de una
// salida del emisor a una entrada del receptor. El esquema exige al menos una variable por interfaz:
// `shapeErrors` lo marca en el botón «Añadir variable».

import { useT } from "@/lib/i18n";
import {
  blankInterfaceValues,
  blankVariableValues,
  fieldDomId,
  newRowKey,
  type FormRow,
  type InterfaceValues,
  type VariableValues,
} from "@/lib/systemsForm";
import {
  FieldGrid,
  NumberField,
  PreservedBlock,
  RowTable,
  SECTION_STACK,
  SelectField,
  TextField,
  patchRow,
  preservedEntries,
  type SectionProps,
  type SelectOption,
} from "./FormFields";

type VariableRows = FormRow<VariableValues>[];

export function FormInterfacesSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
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

  return (
    <div style={SECTION_STACK}>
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
    </div>
  );
}
