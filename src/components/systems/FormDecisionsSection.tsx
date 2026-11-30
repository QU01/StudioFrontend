"use client";

// Paso 7 del formulario de autoría (fase 19; D-399, D-400): decisiones `DEC-…` por filas, con título,
// texto, justificación, estado, fecha y los elementos del sistema a los que se refieren. El estado
// admite `acordada`: aquí acuerda una persona. Una decisión propuesta con referencias da un aviso en G1.

import { useT } from "@/lib/i18n";
import {
  blankDecisionValues,
  newRowKey,
  type DecisionValues,
  type FormRow,
  type SystemForm,
} from "@/lib/systemsForm";
import { isSpec20 } from "@/lib/systemsModel";
import type { EstadoDecision } from "@/lib/systemsTypes";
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
  type NodeOption,
  type SectionProps,
  type SelectOption,
} from "./FormFields";

const ESTADOS: readonly EstadoDecision[] = ["propuesta", "acordada", "retirada"];

/** Riesgos de la spec copiada (el formulario los conserva sin editar). */
function riskRefs(form: SystemForm): NodeOption[] {
  const risks = form.specExtras.risks;
  if (!Array.isArray(risks)) return [];
  return risks.flatMap((r: unknown) => {
    const row = r as { id?: unknown; descripcion?: unknown } | null;
    if (typeof row?.id !== "string") return [];
    return [{ id: row.id, nombre: typeof row.descripcion === "string" ? row.descripcion : "" }];
  });
}

/** Lo que una decisión puede referir: cualquier sección con id, una vez cada id (salvo ella misma). */
function refOptions(form: SystemForm, ownId: string): NodeOption[] {
  const all: NodeOption[] = [
    ...form.tree.map((r) => ({ id: r.values.id, nombre: r.values.nombre })),
    ...form.needs.map((r) => ({ id: r.values.id, nombre: r.values.texto })),
    ...form.requirements.map((r) => ({ id: r.values.id, nombre: r.values.texto })),
    ...form.interfaces.map((r) => ({ id: r.values.id, nombre: r.values.nombre })),
    ...form.budgets.map((r) => ({ id: r.values.id, nombre: r.values.parametro })),
    ...form.verifications.map((r) => ({ id: r.values.id, nombre: r.values.descripcion })),
    ...form.decisions.map((r) => ({ id: r.values.id, nombre: r.values.titulo })),
    // Arquitectura (2.0, fase 21): una decisión de arquitectura cita funciones, elementos lógicos y
    // asignaciones. Fuera de 2.0 estas listas no se publican, así que no se ofrecen.
    ...(isSpec20({ sys_schema_version: form.sysSchemaVersion })
      ? [
          ...form.functions.map((r) => ({ id: r.values.id, nombre: r.values.nombre })),
          ...form.logical_elements.map((r) => ({ id: r.values.id, nombre: r.values.nombre })),
          ...form.allocations_arch.map((r) => ({
            id: r.values.id,
            nombre: `${r.values.source_id} → ${r.values.target_id}`,
          })),
        ]
      : []),
    ...riskRefs(form),
  ];
  const byId = new Map<string, NodeOption>();
  for (const o of all) {
    if (o.id.trim() !== "" && o.id !== ownId && !byId.has(o.id)) byId.set(o.id, o);
  }
  return [...byId.values()];
}

export function FormDecisionsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<DecisionValues>) =>
    onChange((prev) => ({ ...prev, decisions: patchRow(prev.decisions, key, patch) }));

  const estadoOptions: SelectOption[] = ESTADOS.map((x) => ({ value: x, label: t(`systems.states.${x}`) }));

  const renderRow = (row: FormRow<DecisionValues>) => {
    const v = row.values;
    const base = { section: "decisions" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="DEC-001"
          onChange={(x) => setRow(row.key, { id: x })}
          mono
          required
        />
        <TextField
          {...base}
          field="titulo"
          label={f("titulo")}
          value={v.titulo}
          onChange={(x) => setRow(row.key, { titulo: x })}
          minWidth={240}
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
        <TextField
          {...base}
          field="fecha"
          label={f("fecha")}
          value={v.fecha}
          placeholder={f("fechaPh")}
          onChange={(x) => setRow(row.key, { fecha: x })}
          mono
        />
        <TextField
          {...base}
          field="texto"
          label={f("decisionText")}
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
        <MultiNodeField
          {...base}
          field="ref_ids"
          label={f("refIds")}
          value={v.ref_ids}
          nodes={refOptions(form, v.id)}
          emptyLabel={f("noRefs")}
          emptyHint={f("noRefsYet")}
          onChange={(x) => setRow(row.key, { ref_ids: x })}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.decisions[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.agreedHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.decisions")}
        itemLabel={t("systems.form.items.decision")}
        itemsLabel={t("systems.form.items.decisions")}
        rows={form.decisions}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            decisions: [...prev.decisions, { key: newRowKey("d"), original: null, values: blankDecisionValues() }],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, decisions: prev.decisions.filter((r) => r.key !== key) }))}
      />
    </div>
  );
}
