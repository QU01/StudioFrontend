"use client";

// Paso 10 del formulario de autoría 2.0 (fase 20, SYS-46; 20-UI-SPEC §S2′): casos de validación `VAL-…`
// por filas, con las necesidades que validan, las MoE y los escenarios en que se apoyan, su método, el
// criterio de aceptación, descripción, estado y responsable. Aquí sólo se planifica: aceptar o rechazar
// un caso se hace en la pestaña Validación de la versión publicada, con la identidad de quien lo hace.
// Los estados son sólo `planificada` y `retirada`, los únicos de `qse_core.spec20`.

import { useT } from "@/lib/i18n";
import { blankValidationCaseValues, newRowKey, type FormRow, type ValidationCaseValues } from "@/lib/systemsForm";
import {
  FieldGrid,
  FormHint,
  MultiNodeField,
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

const METHODS = ["T", "A", "I", "D"] as const;
const ESTADOS = ["planificada", "retirada"] as const;

export function FormValidationsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<ValidationCaseValues>) =>
    onChange((prev) => ({ ...prev, validations: patchRow(prev.validations, key, patch) }));

  const needs = form.needs.map((r) => ({ id: r.values.id, nombre: r.values.texto }));
  const moes = form.moes.map((r) => ({ id: r.values.id, nombre: r.values.nombre }));
  const scenarios = form.scenarios.map((r) => ({ id: r.values.id, nombre: r.values.nombre }));
  const methodOptions: SelectOption[] = METHODS.map((x) => ({ value: x, label: t(`systems.form.fields.methods.${x}`) }));
  const estadoOptions: SelectOption[] = ESTADOS.map((x) => ({ value: x, label: t(`systems.states.${x}`) }));
  const noneYet = (items: string) => t("systems.form.emptySection", { items: t(`systems.form.items.${items}`) });

  const renderRow = (row: FormRow<ValidationCaseValues>) => {
    const v = row.values;
    const base = { section: "validations" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="VAL-001"
          onChange={(x) => setRow(row.key, { id: x })}
          mono
          required
        />
        <SelectField
          {...base}
          field="metodo"
          label={f("caseMethod")}
          value={v.metodo}
          options={methodOptions}
          onChange={(x) => setRow(row.key, { metodo: x })}
          required
        />
        <SelectField
          {...base}
          field="estado"
          label={f("estado")}
          value={v.estado}
          options={estadoOptions}
          onChange={(x) => setRow(row.key, { estado: x })}
          required
        />
        <TextField {...base} field="owner" label={f("owner")} value={v.owner} onChange={(x) => setRow(row.key, { owner: x })} />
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
        <MultiNodeField
          {...base}
          field="moe_ids"
          label={f("moes")}
          value={v.moe_ids}
          nodes={moes}
          emptyLabel={f("noneOption")}
          emptyHint={noneYet("moes")}
          onChange={(x) => setRow(row.key, { moe_ids: x })}
        />
        <MultiNodeField
          {...base}
          field="scenario_ids"
          label={f("scenarios")}
          value={v.scenario_ids}
          nodes={scenarios}
          emptyLabel={f("noneOption")}
          emptyHint={noneYet("scenarios")}
          onChange={(x) => setRow(row.key, { scenario_ids: x })}
        />
        <TextField
          {...base}
          field="criterio"
          label={f("criterion")}
          value={v.criterio}
          onChange={(x) => setRow(row.key, { criterio: x })}
          multiline
          rows={2}
          wide
        />
        <TextField
          {...base}
          field="descripcion"
          label={f("caseDescription")}
          value={v.descripcion}
          onChange={(x) => setRow(row.key, { descripcion: x })}
          multiline
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.validations[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.validationHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.validations")}
        itemLabel={t("systems.form.items.validation")}
        itemsLabel={t("systems.form.items.validations")}
        rows={form.validations}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            validations: [
              ...prev.validations,
              { key: newRowKey("a"), original: null, values: blankValidationCaseValues() },
            ],
          }))
        }
        onRemove={(key) =>
          onChange((prev) => ({ ...prev, validations: prev.validations.filter((r) => r.key !== key) }))
        }
      />
    </div>
  );
}
