"use client";

// Paso 7 del formulario de autoría (fase 19; D-399, D-400): decisiones `DEC-…` por filas, con título,
// texto, justificación, estado, fecha y los elementos del sistema a los que se refieren. El estado
// admite `acordada`: aquí acuerda una persona. Una decisión propuesta con referencias da un aviso en G1.
//
// 2.0 (fase 25, D-506..D-509): la tabla de alternativas de cada decisión (criterios con unidad y peso,
// alternativas con sus datos por criterio con valor, unidad, tipo y nota, y los elementos a los que
// afecta cada una), la alternativa elegida, el criterio determinante, la justificación de un dato
// pendiente y la decisión a la que sustituye. Los controles usan los nombres de campo de `locateField`
// (subfila del criterio, la alternativa o el dato), así que un hallazgo del servidor cae en su control.
// En un formulario 1.1 la tabla no se escribe: sólo se avisa.

import { useT } from "@/lib/i18n";
import {
  DATUM_KINDS,
  blankDecisionAlternativeValues,
  blankDecisionCriterionValues,
  blankDecisionDatumValues,
  blankDecisionValues,
  fieldDomId,
  newRowKey,
  type DecisionAlternativeRow,
  type DecisionAlternativeValues,
  type DecisionCriterionRow,
  type DecisionCriterionValues,
  type DecisionDatumRow,
  type DecisionDatumValues,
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
  NumberField,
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

const SUB_BLOCK = { paddingLeft: 16, borderLeft: "2px solid var(--sys-divider)" } as const;

/** Siguiente id libre con ese prefijo (`C1`, `A2`…) entre las subfilas de una decisión. */
function nextSubId(prefix: string, rows: readonly FormRow<{ id: string }>[]): string {
  const used = new Set(rows.map((r) => r.values.id));
  let n = rows.length + 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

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
  const d = (k: string) => t(`systems.form.decisions.${k}`);
  const is20 = isSpec20({ sys_schema_version: form.sysSchemaVersion });
  const setRow = (key: string, patch: Partial<DecisionValues>) =>
    onChange((prev) => ({ ...prev, decisions: patchRow(prev.decisions, key, patch) }));
  /** Actualiza una lista de la decisión `key` (criterios o alternativas) a partir del último estado. */
  const setDecision = (key: string, update: (v: DecisionValues) => Partial<DecisionValues>) =>
    onChange((prev) => ({
      ...prev,
      decisions: prev.decisions.map((r) => (r.key === key ? { ...r, values: { ...r.values, ...update(r.values) } } : r)),
    }));
  const setCriteria = (key: string, update: (rows: DecisionCriterionRow[]) => DecisionCriterionRow[]) =>
    setDecision(key, (v) => ({ criterios: update(v.criterios) }));
  const setAlternatives = (key: string, update: (rows: DecisionAlternativeRow[]) => DecisionAlternativeRow[]) =>
    setDecision(key, (v) => ({ alternativas: update(v.alternativas) }));
  const setData = (key: string, altKey: string, update: (rows: DecisionDatumRow[]) => DecisionDatumRow[]) =>
    setAlternatives(key, (rows) =>
      rows.map((a) => (a.key === altKey ? { ...a, values: { ...a.values, datos: update(a.values.datos) } } : a)),
    );

  const estadoOptions: SelectOption[] = ESTADOS.map((x) => ({ value: x, label: t(`systems.states.${x}`) }));
  const kindOptions: SelectOption[] = DATUM_KINDS.map((k) => ({ value: k, label: t(`systems.decisions.kind.${k}`) }));

  const idLabel = (id: string, name: string) => (name.trim() !== "" ? `${id} · ${name}` : id);

  const renderCriterion = (decKey: string, cr: DecisionCriterionRow) => {
    const c = cr.values;
    const base = { section: "decisions" as const, rowKey: cr.key, errors };
    const set = (patch: Partial<DecisionCriterionValues>) => setCriteria(decKey, (rows) => patchRow(rows, cr.key, patch));
    return (
      <FieldGrid min={160}>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={c.id}
          placeholder={d("criterionIdPh")}
          onChange={(x) => set({ id: x })}
          mono
          required
        />
        <TextField {...base} field="nombre" label={f("nombre")} value={c.nombre} onChange={(x) => set({ nombre: x })} required />
        <TextField {...base} field="unidad" label={d("unit")} value={c.unidad} onChange={(x) => set({ unidad: x })} mono />
        <NumberField {...base} field="peso" label={d("weight")} value={c.peso} onChange={(x) => set({ peso: x })} />
        <TextField
          {...base}
          field="descripcion"
          label={f("description")}
          value={c.descripcion}
          onChange={(x) => set({ descripcion: x })}
          wide
        />
      </FieldGrid>
    );
  };

  const renderDatum = (decKey: string, altKey: string, criteria: DecisionCriterionRow[], xr: DecisionDatumRow) => {
    const x = xr.values;
    const base = { section: "decisions" as const, rowKey: xr.key, errors };
    const set = (patch: Partial<DecisionDatumValues>) => setData(decKey, altKey, (rows) => patchRow(rows, xr.key, patch));
    const unknown = x.tipo === "desconocido";
    const criterion = criteria.find((c) => c.values.id === x.criterio_id);
    const criterionOptions: SelectOption[] = criteria
      .filter((c) => c.values.id.trim() !== "")
      .map((c) => ({ value: c.values.id, label: idLabel(c.values.id, c.values.nombre) }));
    return (
      <FieldGrid min={160}>
        <SelectField
          {...base}
          field="criterio_id"
          label={d("datumCriterion")}
          value={x.criterio_id}
          options={criterionOptions}
          onChange={(v) => set({ criterio_id: v })}
          mono
          required
        />
        <SelectField
          {...base}
          field="tipo"
          label={d("kind")}
          value={x.tipo}
          options={kindOptions}
          // Un dato desconocido no lleva valor: se vacía en el mismo cambio (sin efectos).
          onChange={(v) => set(v === "desconocido" ? { tipo: v, valor: "" } : { tipo: v })}
          required
        />
        <NumberField
          {...base}
          field="valor"
          label={d("value")}
          value={x.valor}
          onChange={(v) => set({ valor: v })}
          disabled={unknown}
          hint={unknown ? d("valueUnknown") : undefined}
        />
        <TextField
          {...base}
          field="unidad"
          label={d("unit")}
          value={x.unidad}
          placeholder={criterion?.values.unidad || undefined}
          onChange={(v) => set({ unidad: v })}
          mono
        />
        <TextField {...base} field="nota" label={d("note")} value={x.nota} onChange={(v) => set({ nota: v })} wide />
      </FieldGrid>
    );
  };

  const renderAlternative = (decKey: string, decId: string, criteria: DecisionCriterionRow[], ar: DecisionAlternativeRow) => {
    const a = ar.values;
    const base = { section: "decisions" as const, rowKey: ar.key, errors };
    const set = (patch: Partial<DecisionAlternativeValues>) => setAlternatives(decKey, (rows) => patchRow(rows, ar.key, patch));
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <FieldGrid min={160}>
          <TextField
            {...base}
            field="id"
            label={f("id")}
            value={a.id}
            placeholder={d("alternativeIdPh")}
            onChange={(x) => set({ id: x })}
            mono
            required
          />
          <TextField {...base} field="nombre" label={f("nombre")} value={a.nombre} onChange={(x) => set({ nombre: x })} required />
          <TextField
            {...base}
            field="descripcion"
            label={f("description")}
            value={a.descripcion}
            onChange={(x) => set({ descripcion: x })}
            wide
          />
          <MultiNodeField
            {...base}
            field="refIds"
            label={d("affected")}
            value={a.refIds}
            nodes={refOptions(form, decId)}
            emptyLabel={d("noAffected")}
            emptyHint={f("noRefsYet")}
            onChange={(x) => set({ refIds: x })}
            wide
          />
        </FieldGrid>
        <div style={SUB_BLOCK}>
          {criteria.length === 0 && a.datos.length === 0 ? (
            <FormHint>{d("noCriteriaYet")}</FormHint>
          ) : (
            <RowTable
              nested
              title={d("data")}
              // Un hallazgo sobre un dato que ya no existe lleva a la lista (`locateField`: subfila de la alternativa, `datos`).
              addId={fieldDomId("decisions", ar.key, "datos")}
              itemLabel={d("datum")}
              itemsLabel={d("dataItems")}
              rows={a.datos}
              rowLabel={(r) => r.values.criterio_id}
              renderRow={(xr) => renderDatum(decKey, ar.key, criteria, xr)}
              onAdd={() =>
                setData(decKey, ar.key, (rows) => {
                  // El primer criterio que aún no tiene dato en esta alternativa.
                  const taken = new Set(rows.map((r) => r.values.criterio_id));
                  const free = criteria.find((c) => c.values.id.trim() !== "" && !taken.has(c.values.id));
                  return [
                    ...rows,
                    {
                      key: newRowKey(`${ar.key}x`),
                      original: null,
                      values: { ...blankDecisionDatumValues(), criterio_id: free?.values.id ?? "" },
                    },
                  ];
                })
              }
              onRemove={(key) => setData(decKey, ar.key, (rows) => rows.filter((r) => r.key !== key))}
            />
          )}
        </div>
      </div>
    );
  };

  /** Tabla de alternativas, elegida, criterio determinante, dato pendiente y sustitución (2.0). */
  const renderTable = (row: FormRow<DecisionValues>) => {
    const v = row.values;
    const base = { section: "decisions" as const, rowKey: row.key, errors };
    const criteria = v.criterios;
    const chosenOptions: SelectOption[] = [
      { value: "", label: d("noChosen") },
      ...v.alternativas
        .filter((a) => a.values.id.trim() !== "")
        .map((a) => ({ value: a.values.id, label: idLabel(a.values.id, a.values.nombre) })),
    ];
    const decidingOptions: SelectOption[] = [
      { value: "", label: d("noDeciding") },
      ...criteria
        .filter((c) => c.values.id.trim() !== "")
        .map((c) => ({ value: c.values.id, label: idLabel(c.values.id, c.values.nombre) })),
    ];
    const seen = new Set<string>();
    const supersedesOptions: SelectOption[] = [{ value: "", label: d("noSupersedes") }];
    for (const r of form.decisions) {
      const id = r.values.id;
      if (r.key === row.key || id.trim() === "" || id === v.id || seen.has(id)) continue;
      seen.add(id);
      supersedesOptions.push({ value: id, label: idLabel(id, r.values.titulo) });
    }
    return (
      <div style={{ ...SUB_BLOCK, gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 12 }}>
        <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>{d("tableTitle")}</span>
        <FormHint>{d("tableIntro")}</FormHint>
        <RowTable
          nested
          title={d("criteria")}
          addId={fieldDomId("decisions", row.key, "criterios")}
          itemLabel={d("criterion")}
          itemsLabel={d("criteriaItems")}
          rows={criteria}
          rowLabel={(r) => r.values.id}
          renderRow={(cr) => renderCriterion(row.key, cr)}
          onAdd={() =>
            setCriteria(row.key, (rows) => [
              ...rows,
              { key: newRowKey(`${row.key}c`), original: null, values: { ...blankDecisionCriterionValues(), id: nextSubId("C", rows) } },
            ])
          }
          onRemove={(key) => setCriteria(row.key, (rows) => rows.filter((r) => r.key !== key))}
        />
        <RowTable
          nested
          title={d("alternatives")}
          addId={fieldDomId("decisions", row.key, "alternativas")}
          itemLabel={d("alternative")}
          itemsLabel={d("alternativesItems")}
          rows={v.alternativas}
          rowLabel={(r) => r.values.id}
          renderRow={(ar) => renderAlternative(row.key, v.id, criteria, ar)}
          onAdd={() =>
            setAlternatives(row.key, (rows) => [
              ...rows,
              { key: newRowKey(`${row.key}a`), original: null, values: { ...blankDecisionAlternativeValues(), id: nextSubId("A", rows) } },
            ])
          }
          onRemove={(key) => setAlternatives(row.key, (rows) => rows.filter((r) => r.key !== key))}
        />
        <FieldGrid min={200}>
          <SelectField
            {...base}
            field="elegida"
            label={d("chosen")}
            value={v.elegida}
            options={chosenOptions}
            onChange={(x) => setRow(row.key, { elegida: x })}
            mono
          />
          <SelectField
            {...base}
            field="criterioDeterminante"
            label={d("deciding")}
            value={v.criterioDeterminante}
            options={decidingOptions}
            onChange={(x) => setRow(row.key, { criterioDeterminante: x })}
            mono
          />
          <SelectField
            {...base}
            field="sustituye"
            label={d("supersedes")}
            value={v.sustituye}
            options={supersedesOptions}
            onChange={(x) => setRow(row.key, { sustituye: x })}
            hint={d("supersedesHint")}
            mono
          />
          <TextField
            {...base}
            field="datoPendiente"
            label={d("pending")}
            value={v.datoPendiente}
            onChange={(x) => setRow(row.key, { datoPendiente: x })}
            hint={d("pendingHint")}
            multiline
            wide
          />
        </FieldGrid>
      </div>
    );
  };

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
        {is20 ? renderTable(row) : null}
        <PreservedBlock fields={preservedEntries(preserved.decisions[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.agreedHint")}</FormHint>
      {!is20 ? <FormHint>{d("only20")}</FormHint> : null}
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
