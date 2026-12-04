"use client";

// Paso 3 del formulario de autoría (17-12; UI-SPEC §S2; D-333): requisitos por filas. Cada requisito
// lleva texto, padre, nodos asignados, tipo, método previsto (opcional en 1.1) y la cita de su fuente
// (obligatoria); «Tiene criterio cuantitativo» despliega la cantidad (QoI o ruta de salida,
// operador, valor, unidad y tolerancia) y «KPP» despliega umbral y objetivo.
//
// Campos 1.1 (fase 19): necesidades que cubre, estado, prioridad, estabilidad y responsable. El estado
// admite `acordado`: aquí acuerda una persona (D-399).
//
// 2.0 (fase 20, paso 6; SYS-45): «MoE» enlaza el requisito con las medidas de efectividad vigentes
// (`moe_ids`), sólo en un formulario 2.0 (en uno 1.1 `requirementOut` no lo escribiría). El resto de
// campos 2.0 que no se editan aquí (`variant_tags`, `external_id` de las fases 24–26) viaja intacto y
// se lista en «Campos que se conservan sin editar».
//
// Fase 21 (D-434): «Funciones que lo cumplen» enlaza el requisito con funciones (`function_ids`),
// también sólo en 2.0. Puede enlazarse a una función padre cuando la cumple el conjunto entero.
//
// Fase 23 (D-469): «Modos» limita el requisito a unos modos (`mode_ids`, conjunto sin orden), sólo en
// 2.0. Vacío = aplica en todos los modos activos.

import { useT } from "@/lib/i18n";
import { blankRequirementValues, newRowKey, type FormRow, type RequirementValues } from "@/lib/systemsForm";
import { isSpec20 } from "@/lib/systemsModel";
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
  type SectionProps,
  type SelectOption,
} from "./FormFields";
import { estadoOptions, prioridadOptions } from "./FormNeedsSection";

const TYPES = ["funcional", "rendimiento", "interfaz", "restriccion", "calidad"] as const;
const STABILITIES = ["estable", "inestable"] as const;
const METHODS = ["T", "A", "I", "D"] as const;
const OPS = ["<=", ">=", "=="] as const;

export function FormRequirementsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<RequirementValues>) =>
    onChange((prev) => ({ ...prev, requirements: patchRow(prev.requirements, key, patch) }));

  const nodes = form.tree.map((r) => ({ id: r.values.id, nombre: r.values.nombre }));
  const needs = form.needs.map((r) => ({ id: r.values.id, nombre: r.values.texto }));
  const spec20 = isSpec20({ sys_schema_version: form.sysSchemaVersion });
  const typeOptions: SelectOption[] = TYPES.map((x) => ({ value: x, label: t(`systems.form.fields.types.${x}`) }));
  const methodOptions: SelectOption[] = [
    { value: "", label: t("systems.req.noMethod") },
    ...METHODS.map((x) => ({ value: x, label: t(`systems.form.fields.methods.${x}`) })),
  ];
  const stabilityOptions: SelectOption[] = [
    { value: "", label: f("unset") },
    ...STABILITIES.map((x) => ({ value: x, label: t(`systems.stability.${x}`) })),
  ];
  const opOptions: SelectOption[] = OPS.map((x) => ({ value: x, label: x }));

  const renderRow = (row: FormRow<RequirementValues>) => {
    const v = row.values;
    const base = { section: "requirements" as const, rowKey: row.key, errors };
    const parentOptions: SelectOption[] = [
      { value: "", label: t("systems.form.fields.noneOption") },
      ...form.requirements
        .filter((r) => r.key !== row.key && r.values.id.trim() !== "")
        .map((r) => ({ value: r.values.id, label: r.values.id })),
    ];
    // MoE vigentes, más las retiradas que ya estén elegidas (para verlas con su nombre).
    const moeNodes = form.moes
      .filter((m) => m.values.estado !== "retirado" || v.moe_ids.includes(m.values.id))
      .map((m) => ({ id: m.values.id, nombre: m.values.nombre }));
    // Funciones vigentes, más las retiradas que ya estén enlazadas.
    const functionNodes = form.functions
      .filter((fn) => fn.values.estado !== "retirado" || v.function_ids.includes(fn.values.id))
      .map((fn) => ({ id: fn.values.id, nombre: fn.values.nombre }));
    // Modos vigentes, más los retirados que ya estén elegidos.
    const modeNodes = form.modes
      .filter((md) => md.values.estado !== "retirado" || v.mode_ids.includes(md.values.id))
      .map((md) => ({ id: md.values.id, nombre: md.values.nombre }));
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setRow(row.key, { id: x })} mono required />
        <SelectField
          {...base}
          field="parent_id"
          label={f("parent")}
          value={v.parent_id}
          options={parentOptions}
          onChange={(x) => setRow(row.key, { parent_id: x })}
          mono
        />
        <SelectField
          {...base}
          field="tipo"
          label={f("tipo")}
          value={v.tipo}
          options={typeOptions}
          onChange={(x) => setRow(row.key, { tipo: x })}
          required
        />
        <SelectField
          {...base}
          field="metodo"
          label={f("metodo")}
          value={v.metodo}
          options={methodOptions}
          onChange={(x) => setRow(row.key, { metodo: x })}
        />
        <SelectField
          {...base}
          field="estado"
          label={f("estado")}
          value={v.estado}
          options={estadoOptions(t)}
          onChange={(x) => setRow(row.key, { estado: x })}
        />
        <SelectField
          {...base}
          field="prioridad"
          label={f("prioridad")}
          value={v.prioridad}
          options={prioridadOptions(t)}
          onChange={(x) => setRow(row.key, { prioridad: x })}
        />
        <SelectField
          {...base}
          field="estabilidad"
          label={f("estabilidad")}
          value={v.estabilidad}
          options={stabilityOptions}
          onChange={(x) => setRow(row.key, { estabilidad: x })}
        />
        <TextField {...base} field="owner" label={f("owner")} value={v.owner} onChange={(x) => setRow(row.key, { owner: x })} />
        <TextField
          {...base}
          field="texto"
          label={f("texto")}
          value={v.texto}
          onChange={(x) => setRow(row.key, { texto: x })}
          multiline
          wide
          required
        />
        <MultiNodeField
          {...base}
          field="need_ids"
          label={f("needIds")}
          value={v.need_ids}
          nodes={needs}
          emptyLabel={f("noNeeds")}
          emptyHint={f("noNeedsYet")}
          onChange={(x) => setRow(row.key, { need_ids: x })}
        />
        {spec20 ? (
          <MultiNodeField
            {...base}
            field="moe_ids"
            label={f("moes")}
            value={v.moe_ids}
            nodes={moeNodes}
            emptyLabel={f("noneOption")}
            emptyHint={t("systems.form.emptySection", { items: t("systems.form.items.moes") })}
            onChange={(x) => setRow(row.key, { moe_ids: x })}
          />
        ) : null}
        {spec20 ? (
          <MultiNodeField
            {...base}
            field="function_ids"
            label={t("systems.arch.crud.functionIds")}
            hint={t("systems.arch.crud.functionIdsHint")}
            value={v.function_ids}
            nodes={functionNodes}
            emptyLabel={f("noneOption")}
            emptyHint={t("systems.form.emptySection", { items: t("systems.form.items.functions") })}
            onChange={(x) => setRow(row.key, { function_ids: x })}
          />
        ) : null}
        {spec20 ? (
          <MultiNodeField
            {...base}
            field="mode_ids"
            label={t("systems.form.modes.modeIds")}
            hint={t("systems.form.modes.modeIdsHint")}
            value={v.mode_ids}
            nodes={modeNodes}
            emptyLabel={t("systems.behavior.inspector.requirementGlobal")}
            emptyHint={t("systems.form.modes.noModes")}
            onChange={(x) => setRow(row.key, { mode_ids: x })}
          />
        ) : null}
        <MultiNodeField
          {...base}
          field="allocated_to"
          label={f("allocatedTo")}
          value={v.allocated_to}
          nodes={nodes}
          onChange={(x) => setRow(row.key, { allocated_to: x })}
        />
        <TextField
          {...base}
          field="cita"
          label={f("source")}
          value={v.cita}
          onChange={(x) => setRow(row.key, { cita: x })}
          required
          minWidth={240}
        />
        <CheckboxField
          {...base}
          field="hasQuantity"
          label={f("hasQuantity")}
          checked={v.hasQuantity}
          onChange={(x) => setRow(row.key, { hasQuantity: x })}
        />
        <CheckboxField {...base} field="kpp" label={f("kpp")} checked={v.kpp} onChange={(x) => setRow(row.key, { kpp: x })} />
        {v.hasQuantity ? (
          <>
            <TextField {...base} field="qoi" label={f("qoi")} value={v.qoi} onChange={(x) => setRow(row.key, { qoi: x })} mono />
            <TextField
              {...base}
              field="output_path"
              label={f("outputPath")}
              value={v.output_path}
              onChange={(x) => setRow(row.key, { output_path: x })}
              mono
            />
            <SelectField
              {...base}
              field="op"
              label={f("op")}
              value={v.op}
              options={opOptions}
              onChange={(x) => setRow(row.key, { op: x })}
              mono
              required
              minWidth={90}
            />
            <NumberField
              {...base}
              field="value"
              label={f("value")}
              value={v.value}
              onChange={(x) => setRow(row.key, { value: x })}
              required
              minWidth={110}
            />
            <TextField
              {...base}
              field="unit"
              label={f("unit")}
              value={v.unit}
              onChange={(x) => setRow(row.key, { unit: x })}
              mono
              required
              minWidth={90}
            />
            <NumberField {...base} field="tol" label={f("tol")} value={v.tol} onChange={(x) => setRow(row.key, { tol: x })} minWidth={90} />
          </>
        ) : null}
        {v.kpp ? (
          <>
            <NumberField
              {...base}
              field="threshold"
              label={f("threshold")}
              value={v.threshold}
              onChange={(x) => setRow(row.key, { threshold: x })}
            />
            <NumberField
              {...base}
              field="objective"
              label={f("objective")}
              value={v.objective}
              onChange={(x) => setRow(row.key, { objective: x })}
            />
          </>
        ) : null}
        <PreservedBlock fields={preservedEntries(preserved.requirements[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.agreedHint")}</FormHint>
      <FormHint>{t("systems.form.caseHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.requirements")}
        itemLabel={t("systems.form.items.requirement")}
        itemsLabel={t("systems.form.items.requirements")}
        rows={form.requirements}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            requirements: [
              ...prev.requirements,
              { key: newRowKey("r"), original: null, values: blankRequirementValues() },
            ],
          }))
        }
        onRemove={(key) =>
          onChange((prev) => ({ ...prev, requirements: prev.requirements.filter((r) => r.key !== key) }))
        }
      />
    </div>
  );
}
