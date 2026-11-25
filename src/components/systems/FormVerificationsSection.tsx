"use client";

// Paso 6 del formulario de autoría (fase 19, SYS-41; D-401, D-403): casos de verificación `VER-…` por
// filas, con los requisitos que verifican (los del formulario en curso), su método, descripción, estado
// y responsable. La evidencia no se edita aquí: se adjunta al caso desde la VCRM de la versión publicada.

import { useT } from "@/lib/i18n";
import { blankVerificationValues, newRowKey, type FormRow, type VerificationValues } from "@/lib/systemsForm";
import type { EstadoVerificacion } from "@/lib/systemsTypes";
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
const ESTADOS: readonly EstadoVerificacion[] = ["planificada", "retirada"];

export function FormVerificationsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<VerificationValues>) =>
    onChange((prev) => ({ ...prev, verifications: patchRow(prev.verifications, key, patch) }));

  const requirements = form.requirements.map((r) => ({ id: r.values.id, nombre: r.values.texto }));
  const methodOptions: SelectOption[] = METHODS.map((x) => ({ value: x, label: t(`systems.form.fields.methods.${x}`) }));
  const estadoOptions: SelectOption[] = ESTADOS.map((x) => ({ value: x, label: t(`systems.states.${x}`) }));

  const renderRow = (row: FormRow<VerificationValues>) => {
    const v = row.values;
    const base = { section: "verifications" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="VER-001"
          onChange={(x) => setRow(row.key, { id: x })}
          mono
          required
        />
        <MultiNodeField
          {...base}
          field="requirement_ids"
          label={f("requirementIds")}
          value={v.requirement_ids}
          nodes={requirements}
          emptyLabel={f("noRequirements")}
          emptyHint={f("noRequirementsYet")}
          onChange={(x) => setRow(row.key, { requirement_ids: x })}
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
        <TextField
          {...base}
          field="descripcion"
          label={f("caseDescription")}
          value={v.descripcion}
          onChange={(x) => setRow(row.key, { descripcion: x })}
          multiline
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.verifications[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.caseHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.verifications")}
        itemLabel={t("systems.form.items.verification")}
        itemsLabel={t("systems.form.items.verifications")}
        rows={form.verifications}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            verifications: [
              ...prev.verifications,
              { key: newRowKey("v"), original: null, values: blankVerificationValues() },
            ],
          }))
        }
        onRemove={(key) =>
          onChange((prev) => ({ ...prev, verifications: prev.verifications.filter((r) => r.key !== key) }))
        }
      />
    </div>
  );
}
