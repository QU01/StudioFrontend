"use client";

// Paso 2 del formulario de autoría (fase 19, SYS-40; D-398, D-399): necesidades por filas, con su
// interesado, justificación, estado, prioridad y, si la hay, la cita de su fuente. El estado admite
// `acordado`: aquí acuerda una persona, y al publicar queda en la baseline con su autor. Sin estado, la
// necesidad cuenta como propuesta. Las cubren los requisitos (`need_ids`, paso 3).
//
// Las opciones de estado y prioridad las comparte `FormRequirementsSection`.
//
// 2.0 (fase 20, paso 3; SYS-44): «Interesados» enlaza la necesidad con los interesados vigentes del paso
// 2 (`stakeholder_ids`; sin interesados declarados, el control se sustituye por la pista
// `form.noStakeholdersYet`) y «Responsable» (`owner`). El texto heredado «Interesado» sigue editable.
// Sólo se pintan en un formulario 2.0: en uno 1.1 `needOut` no los escribiría.

import { useT, type Translate } from "@/lib/i18n";
import { blankNeedValues, fieldDomId, newRowKey, type FormRow, type NeedValues } from "@/lib/systemsForm";
import { isSpec20 } from "@/lib/systemsModel";
import type { EstadoRequisito, Prioridad } from "@/lib/systemsTypes";
import {
  FIELD_LABEL_STYLE,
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
  const spec20 = isSpec20({ sys_schema_version: form.sysSchemaVersion });

  const renderRow = (row: FormRow<NeedValues>) => {
    const v = row.values;
    const base = { section: "needs" as const, rowKey: row.key, errors };
    // Interesados vigentes, más los retirados que ya estén elegidos (para verlos con su nombre).
    const stakeholders = form.stakeholders
      .filter((s) => s.values.estado !== "retirado" || v.stakeholder_ids.includes(s.values.id))
      .map((s) => ({ id: s.values.id, nombre: s.values.nombre }));
    const noStakeholders = stakeholders.every((s) => s.id.trim() === "") && v.stakeholder_ids.length === 0;
    const stakeholdersId = fieldDomId("needs", row.key, "stakeholder_ids");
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
        {spec20 ? (
          <TextField {...base} field="owner" label={f("owner")} value={v.owner} onChange={(x) => setRow(row.key, { owner: x })} />
        ) : null}
        {spec20 ? (
          noStakeholders ? (
            // Sin interesados que elegir, la pista ocupa el sitio del control (20-UI-SPEC §S2′). El id
            // del campo va en el contenedor para que «Ir al campo» siga llegando aquí.
            <div
              id={stakeholdersId}
              tabIndex={-1}
              role="group"
              aria-labelledby={`${stakeholdersId}-label`}
              style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 140 }}
            >
              <span id={`${stakeholdersId}-label`} style={FIELD_LABEL_STYLE}>
                {f("stakeholders")}
              </span>
              <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)", paddingTop: 8 }}>
                {t("systems.form.noStakeholdersYet")}
              </span>
            </div>
          ) : (
            <MultiNodeField
              {...base}
              field="stakeholder_ids"
              label={f("stakeholders")}
              value={v.stakeholder_ids}
              nodes={stakeholders}
              emptyLabel={f("noneOption")}
              emptyHint={t("systems.form.noStakeholdersYet")}
              onChange={(x) => setRow(row.key, { stakeholder_ids: x })}
            />
          )
        ) : null}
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
