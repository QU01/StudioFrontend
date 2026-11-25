"use client";

// Paso 2 del formulario de autoría (fase 19, SYS-40; D-398, D-399): necesidades por filas, con su
// interesado, justificación, estado, prioridad y, si la hay, la cita de su fuente. El estado admite
// `acordado`: aquí acuerda una persona, y al publicar queda en la baseline con su autor. Sin estado, la
// necesidad cuenta como propuesta. Las cubren los requisitos (`need_ids`, paso 3).
//
// Las opciones de estado y prioridad las comparte `FormRequirementsSection`.

import { useT, type Translate } from "@/lib/i18n";
import { blankNeedValues, newRowKey, type FormRow, type NeedValues } from "@/lib/systemsForm";
import type { EstadoRequisito, Prioridad } from "@/lib/systemsTypes";
import {
  FieldGrid,
  FormHint,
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

const ESTADOS: readonly EstadoRequisito[] = ["propuesto", "por_confirmar", "acordado", "retirado"];
const PRIORIDADES: readonly Prioridad[] = ["alta", "media", "baja"];

/** Estados de una necesidad o de un requisito, con la opción sin estado. */
export function estadoOptions(t: Translate): SelectOption[] {
  return [
    { value: "", label: t("systems.states.none") },
    ...ESTADOS.map((x) => ({ value: x, label: t(`systems.states.${x}`) })),
  ];
}

/** Prioridades, con la opción sin definir. */
export function prioridadOptions(t: Translate): SelectOption[] {
  return [
    { value: "", label: t("systems.form.fields.unset") },
    ...PRIORIDADES.map((x) => ({ value: x, label: t(`systems.priority.${x}`) })),
  ];
}

export function FormNeedsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<NeedValues>) =>
    onChange((prev) => ({ ...prev, needs: patchRow(prev.needs, key, patch) }));

  const renderRow = (row: FormRow<NeedValues>) => {
    const v = row.values;
    const base = { section: "needs" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="NEED-001"
          onChange={(x) => setRow(row.key, { id: x })}
          mono
          required
        />
        <TextField
          {...base}
          field="stakeholder"
          label={f("stakeholder")}
          value={v.stakeholder}
          onChange={(x) => setRow(row.key, { stakeholder: x })}
          required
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
        <TextField
          {...base}
          field="texto"
          label={f("needText")}
          value={v.texto}
          onChange={(x) => setRow(row.key, { texto: x })}
          multiline
          wide
          required
        />
        <TextField
          {...base}
          field="rationale"
          label={f("rationale")}
          value={v.rationale}
          onChange={(x) => setRow(row.key, { rationale: x })}
          multiline
          wide
        />
        <TextField
          {...base}
          field="cita"
          label={f("optionalSource")}
          value={v.cita}
          onChange={(x) => setRow(row.key, { cita: x })}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.needs[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.agreedHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.needs")}
        itemLabel={t("systems.form.items.need")}
        itemsLabel={t("systems.form.items.needs")}
        rows={form.needs}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            needs: [...prev.needs, { key: newRowKey("n"), original: null, values: blankNeedValues() }],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, needs: prev.needs.filter((r) => r.key !== key) }))}
      />
    </div>
  );
}
