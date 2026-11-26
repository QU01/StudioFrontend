"use client";

// Paso 5 del formulario de autoría 2.0 (fase 20, SYS-44; 20-UI-SPEC §S2′; D-412, D-415): escenarios
// ConOps por filas, con sus actores (interesados vigentes), pasos ordenados (el orden es contenido),
// necesidades que ilustran, estado y la cita de su fuente, obligatoria en los vigentes (la marca
// `shapeErrors`). `mode_ids` (fase 23) no se edita aquí: viaja intacto en la fila original y se lista
// en «Campos que se conservan sin editar».

import { useT } from "@/lib/i18n";
import { blankScenarioValues, newRowKey, type FormRow, type ScenarioValues } from "@/lib/systemsForm";
import {
  FieldGrid,
  FormHint,
  FormListField,
  MultiNodeField,
  PreservedBlock,
  RowTable,
  SECTION_STACK,
  SelectField,
  TextField,
  patchRow,
  preservedEntries,
  type SectionProps,
} from "./FormFields";
import { estadoOptions } from "./FormNeedsSection";

export function FormScenariosSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<ScenarioValues>) =>
    onChange((prev) => ({ ...prev, scenarios: patchRow(prev.scenarios, key, patch) }));

  const needs = form.needs.map((r) => ({ id: r.values.id, nombre: r.values.texto }));

  const renderRow = (row: FormRow<ScenarioValues>) => {
    const v = row.values;
    const base = { section: "scenarios" as const, rowKey: row.key, errors };
    // Actores: interesados vigentes, más los retirados que ya estén elegidos (para verlos con su nombre).
    const actors = form.stakeholders
      .filter((s) => s.values.estado !== "retirado" || v.actor_ids.includes(s.values.id))
      .map((s) => ({ id: s.values.id, nombre: s.values.nombre }));
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="SCN-001"
          onChange={(x) => setRow(row.key, { id: x })}
          mono
          required
        />
        <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => setRow(row.key, { nombre: x })} required />
        <SelectField
          {...base}
          field="estado"
          label={f("estado")}
          value={v.estado}
          options={estadoOptions(t)}
          onChange={(x) => setRow(row.key, { estado: x })}
        />
        <TextField
          {...base}
          field="descripcion"
          label={f("description")}
          value={v.descripcion}
          onChange={(x) => setRow(row.key, { descripcion: x })}
          multiline
          rows={2}
          wide
        />
        <MultiNodeField
          {...base}
          field="actor_ids"
          label={f("actors")}
          value={v.actor_ids}
          nodes={actors}
          emptyLabel={f("noneOption")}
          emptyHint={t("systems.form.noStakeholdersYet")}
          onChange={(x) => setRow(row.key, { actor_ids: x })}
        />
        <MultiNodeField
          {...base}
          field="need_ids"
          label={t("systems.scenarios.cols.needs")}
          value={v.need_ids}
          nodes={needs}
          emptyLabel={f("noNeeds")}
          emptyHint={f("noNeedsYet")}
          onChange={(x) => setRow(row.key, { need_ids: x })}
        />
        <FormListField
          {...base}
          field="pasos"
          label={f("steps")}
          itemLabel={t("systems.form.items.step")}
          items={v.pasos}
          onChange={(x) => setRow(row.key, { pasos: x })}
          ordered
          multiline
          wide
        />
        <TextField
          {...base}
          field="cita"
          label={f("sourceRequired")}
          value={v.cita}
          onChange={(x) => setRow(row.key, { cita: x })}
          required={v.estado !== "retirado"}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.scenarios[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.agreedHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.scenarios")}
        itemLabel={t("systems.form.items.scenario")}
        itemsLabel={t("systems.form.items.scenarios")}
        rows={form.scenarios}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            scenarios: [...prev.scenarios, { key: newRowKey("c"), original: null, values: blankScenarioValues() }],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, scenarios: prev.scenarios.filter((r) => r.key !== key) }))}
      />
    </div>
  );
}
