"use client";

// Paso 2b del formulario de autoría 2.0 (fase 20, SYS-44; 20-UI-SPEC §S2′; D-415): interesados por
// filas, con nombre, rol, intereses (lista de textos), prioridad, estado (`activo`/`retirado`, los
// únicos de `qse_core.spec20`) y la cita de su fuente, obligatoria en los vigentes (la marca
// `shapeErrors`; vale también un `doi`, `url` o adjunto preservado). Los demás campos de la fuente y
// las claves que el formulario no edita se listan en «Campos que se conservan sin editar».
//
// Las necesidades (`stakeholder_ids`, paso 3) y los escenarios (`actor_ids`, paso 5) los enlazan.

import { useT } from "@/lib/i18n";
import { blankStakeholderValues, newRowKey, type FormRow, type StakeholderValues } from "@/lib/systemsForm";
import {
  FieldGrid,
  FormListField,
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
import { prioridadOptions } from "./FormNeedsSection";

const ESTADOS = ["activo", "retirado"] as const;

export function FormStakeholdersSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<StakeholderValues>) =>
    onChange((prev) => ({ ...prev, stakeholders: patchRow(prev.stakeholders, key, patch) }));

  const estadoOptions: SelectOption[] = ESTADOS.map((x) => ({ value: x, label: t(`systems.stakeholders.states.${x}`) }));

  const renderRow = (row: FormRow<StakeholderValues>) => {
    const v = row.values;
    const base = { section: "stakeholders" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="STK-001"
          onChange={(x) => setRow(row.key, { id: x })}
          mono
          required
        />
        <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => setRow(row.key, { nombre: x })} required />
        <TextField {...base} field="rol" label={f("role")} value={v.rol} onChange={(x) => setRow(row.key, { rol: x })} />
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
          field="estado"
          label={f("stakeholderState")}
          value={v.estado}
          options={estadoOptions}
          onChange={(x) => setRow(row.key, { estado: x })}
          required
        />
        <FormListField
          {...base}
          field="intereses"
          label={f("interests")}
          itemLabel={t("systems.form.items.interest")}
          items={v.intereses}
          onChange={(x) => setRow(row.key, { intereses: x })}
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
        <PreservedBlock fields={preservedEntries(preserved.stakeholders[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <RowTable
        title={t("systems.stakeholders.title")}
        itemLabel={t("systems.form.items.stakeholder")}
        itemsLabel={t("systems.form.items.stakeholders")}
        rows={form.stakeholders}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            stakeholders: [
              ...prev.stakeholders,
              { key: newRowKey("s"), original: null, values: blankStakeholderValues() },
            ],
          }))
        }
        onRemove={(key) =>
          onChange((prev) => ({ ...prev, stakeholders: prev.stakeholders.filter((r) => r.key !== key) }))
        }
      />
    </div>
  );
}
