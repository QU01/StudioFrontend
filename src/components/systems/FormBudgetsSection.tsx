"use client";

// Paso 4 del formulario de autoría (17-12; UI-SPEC §S2; D-333): presupuestos técnicos por filas
// (parámetro, unidad, total > 0 y contingencia en %) y, bajo cada uno, la subtabla de asignaciones a
// nodos. La regla (`suma`) y la unidad propia de cada asignación no se editan: viajan intactas y se
// ven en «Campos que se conservan sin editar». Los KPP se definen en Requisitos.

import { useT } from "@/lib/i18n";
import {
  blankAllocationValues,
  blankBudgetValues,
  newRowKey,
  type AllocationValues,
  type BudgetValues,
  type FormRow,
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

type AllocationRows = FormRow<AllocationValues>[];

export function FormBudgetsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<BudgetValues>) =>
    onChange((prev) => ({ ...prev, budgets: patchRow(prev.budgets, key, patch) }));
  const setAllocations = (key: string, update: (rows: AllocationRows) => AllocationRows) =>
    onChange((prev) => ({
      ...prev,
      budgets: prev.budgets.map((r) =>
        r.key === key ? { ...r, values: { ...r.values, asignaciones: update(r.values.asignaciones) } } : r,
      ),
    }));

  const nodeOptions: SelectOption[] = [
    { value: "", label: t("systems.form.fields.noneOption") },
    ...form.tree
      .filter((r) => r.values.id.trim() !== "")
      .map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id })),
  ];

  const renderAllocation = (budgetKey: string, ar: FormRow<AllocationValues>) => {
    const a = ar.values;
    const base = { section: "budgets" as const, rowKey: ar.key, errors };
    const set = (patch: Partial<AllocationValues>) => setAllocations(budgetKey, (rows) => patchRow(rows, ar.key, patch));
    return (
      <FieldGrid min={180}>
        <SelectField
          {...base}
          field="node_id"
          label={f("node")}
          value={a.node_id}
          options={nodeOptions}
          onChange={(x) => set({ node_id: x })}
          mono
          required
        />
        <NumberField {...base} field="valor" label={f("allocValue")} value={a.valor} onChange={(x) => set({ valor: x })} required />
      </FieldGrid>
    );
  };

  const renderRow = (row: FormRow<BudgetValues>) => {
    const v = row.values;
    const base = { section: "budgets" as const, rowKey: row.key, errors };
    const subs = { asignaciones: new Map(v.asignaciones.map((ar) => [ar.values.node_id, ar.original] as const)) };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <FieldGrid min={160}>
          <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setRow(row.key, { id: x })} mono required />
          <TextField
            {...base}
            field="parametro"
            label={f("parametro")}
            value={v.parametro}
            onChange={(x) => setRow(row.key, { parametro: x })}
            required
          />
          <TextField {...base} field="unit" label={f("unit")} value={v.unit} onChange={(x) => setRow(row.key, { unit: x })} mono required />
          <NumberField {...base} field="total" label={f("total")} value={v.total} onChange={(x) => setRow(row.key, { total: x })} required />
          <NumberField
            {...base}
            field="contingencia_pct"
            label={f("contingencyPct")}
            value={v.contingencia_pct}
            onChange={(x) => setRow(row.key, { contingencia_pct: x })}
          />
        </FieldGrid>
        <div style={{ paddingLeft: 16, borderLeft: "2px solid var(--sys-divider)" }}>
          <RowTable
            nested
            title={t("systems.form.fields.allocationsTitle")}
            itemLabel={t("systems.form.items.allocation")}
            itemsLabel={t("systems.form.items.allocations")}
            rows={v.asignaciones}
            rowLabel={(r) => r.values.node_id}
            renderRow={(ar) => renderAllocation(row.key, ar)}
            onAdd={() =>
              setAllocations(row.key, (rows) => [
                ...rows,
                { key: newRowKey(`${row.key}a`), original: null, values: blankAllocationValues() },
              ])
            }
            onRemove={(key) => setAllocations(row.key, (rows) => rows.filter((r) => r.key !== key))}
          />
        </div>
        <FieldGrid>
          <PreservedBlock fields={preservedEntries(preserved.budgets[row.key], row.original, subs)} />
        </FieldGrid>
      </div>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{t("systems.form.kppHint")}</p>
      <RowTable
        title={t("systems.form.steps.budgets")}
        itemLabel={t("systems.form.items.budget")}
        itemsLabel={t("systems.form.items.budgets")}
        rows={form.budgets}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            budgets: [...prev.budgets, { key: newRowKey("b"), original: null, values: blankBudgetValues() }],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, budgets: prev.budgets.filter((r) => r.key !== key) }))}
      />
    </div>
  );
}
