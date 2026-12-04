"use client";

// Paso 7 del formulario de autoría 2.0 (fase 21; SYS-48, SYS-50; D-434..D-438): arquitectura
// funcional y lógica.
//
// - En la misma pantalla (D-435): el diagrama de flujo funcional y la matriz de asignación, los dos
//   editables, comparten `expandedIds` (al abrir sólo se ve el primer nivel, D-438) y
//   `selectedFunctionId`. La cobertura de G2 se recalcula en el cliente con cada cambio del borrador.
// - Arrastrar de una función a otra abre el formulario del flujo (D-437); al confirmarlo se escribe en
//   `salidas` del origen y en `entradas` del destino. Borrarlo en el diagrama quita los dos extremos.
// - Cada celda de la matriz elige o crea un elemento lógico (D-436). «Crear y asignar» llama a
//   `onCreateLogicalElement` y a `onChangeAllocations` seguidos en el mismo manejador: los dos usan
//   actualizadores funcionales y el id `LOG-NNN` se genera en el momento de la llamada, para que la
//   segunda escritura no pise la primera.
// - Debajo, las tablas de funciones, elementos lógicos y asignaciones. Cada función elige sus modos
//   (`mode_ids`, fase 23, D-471, D-472; conjunto sin orden): vacío = hereda los del antecesor más cercano
//   que los declare (y sin ninguno, todos). Cualquier clave que el formulario no edita viaja en la fila
//   original (`PreservedBlock`).
//   La tabla de asignaciones permite quitar las que apuntan a elementos retirados o inexistentes,
//   que la matriz oculta.
// - Todo texto de la spec se pinta como texto de React, nunca como HTML (T-21-25).

import { useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { Notice } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import {
  blankArchAllocationValues,
  blankFunctionValues,
  blankLogicalElementValues,
  fieldDomId,
  newRowKey,
  specFromForm,
  type ArchAllocationValues,
  type FormRow,
  type FunctionValues,
  type LogicalElementValues,
  type SystemForm,
} from "@/lib/systemsForm";
import { computeClientArchCoverage, isSpec20, nextArchAllocationId } from "@/lib/systemsModel";
import type {
  ArchitectureAllocationJson,
  FunctionFlowJson,
  LogicalElementJson,
  SystemFunctionJson,
} from "@/lib/systemsTypes";
import { AllocationMatrix } from "./AllocationMatrix";
import { ArchitectureFlowCanvas, type FunctionFlowRef, type NewFunctionFlow } from "./ArchitectureFlowCanvas";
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
import { estadoOptions } from "./FormNeedsSection";
import { FOCUS_RING, StatusChip, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";

// ── Utilidades puras ─────────────────────────────────────────────────────────

/** Primer id libre `{prefix}NNN` (como `nextArchAllocationId`). */
function nextFreeId(prefix: string, used: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const id = `${prefix}${String(n).padStart(3, "0")}`;
    if (!used.has(id)) return id;
  }
}

/** Mismo criterio que `normFlowName` de `systemsModel` (no exportado). */
function normFlowName(nombre: unknown): string {
  return typeof nombre === "string" ? nombre.trim().toLowerCase() : "";
}

/** Sin ids vacíos ni repetidos (se queda el primero): el diagrama y la matriz usan el id como clave. */
function firstUnique<T extends { id: string }>(list: readonly T[] | null | undefined): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of list ?? []) {
    if (typeof item.id !== "string" || item.id.trim() === "" || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** Antepasados de una función. Iterativo con visitados: un ciclo de un borrador no congela la vista. */
function ancestorIds(functions: readonly SystemFunctionJson[], id: string): string[] {
  const parentOf = new Map<string, string | null>();
  for (const f of functions) if (!parentOf.has(f.id)) parentOf.set(f.id, f.parent_id ?? null);
  const out: string[] = [];
  const visited = new Set<string>([id]);
  let cur = parentOf.get(id) ?? null;
  while (cur !== null && parentOf.has(cur) && !visited.has(cur)) {
    visited.add(cur);
    out.push(cur);
    cur = parentOf.get(cur) ?? null;
  }
  return out;
}

function allocValues(a: ArchitectureAllocationJson): ArchAllocationValues {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    id: s(a.id),
    source_id: s(a.source_id),
    source_kind: s(a.source_kind),
    target_id: s(a.target_id),
    target_kind: s(a.target_kind),
    rationale: s(a.rationale),
  };
}

/** Flujo de una función sin la declaración `(function_id, nombre)` dada. */
function withoutFlow(list: FunctionFlowJson[], otherId: string, nombre: string): FunctionFlowJson[] {
  const n = normFlowName(nombre);
  return list.filter((f) => !((f.function_id ?? null) === otherId && normFlowName(f.nombre) === n));
}

// ── Sección ──────────────────────────────────────────────────────────────────

export function FormArchitectureSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const c = (k: string, vars?: Record<string, string | number>) => t(`systems.arch.crud.${k}`, vars);
  const spec20 = isSpec20({ sys_schema_version: form.sysSchemaVersion });

  // Estado de pantalla compartido por el diagrama y la matriz (D-435, D-438).
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set<string>());
  const [selectedFunctionId, setSelectedFunctionId] = useState<string | null>(null);
  // Ids `LOG-NNN` ya entregados a la matriz y aún no visibles en `form` (sólo se lee en manejadores).
  const issuedLogicalIds = useRef<Set<string>>(new Set<string>());

  // JSON del borrador: la misma forma que se publicará (sólo en 2.0 lleva las tres secciones).
  const spec = useMemo(() => specFromForm(form), [form]);
  const functions = useMemo(() => firstUnique(spec.functions), [spec]);
  const logicalElements = useMemo(() => firstUnique(spec.logical_elements), [spec]);
  // Asignaciones que ve la matriz y la fila de la que sale cada objeto (por identidad: los helpers de
  // la matriz conservan los objetos que reciben y sólo añaden o filtran).
  const { matrixAllocations, rowKeyByAlloc } = useMemo(() => {
    const list = spec.allocations_arch ?? [];
    const byObj = new Map<ArchitectureAllocationJson, string>();
    const seen = new Set<string>();
    const out: ArchitectureAllocationJson[] = [];
    list.forEach((a, i) => {
      const row = form.allocations_arch[i];
      if (!row || typeof a.id !== "string" || a.id.trim() === "" || seen.has(a.id)) return;
      seen.add(a.id);
      byObj.set(a, row.key);
      out.push(a);
    });
    return { matrixAllocations: out, rowKeyByAlloc: byObj };
  }, [spec, form.allocations_arch]);

  const coverage = useMemo(() => computeClientArchCoverage(spec), [spec]);
  const coveredFunctionIds = useMemo(() => new Set(coverage.covered_function_ids), [coverage]);
  const uncoveredLeafFunctionIds = useMemo(() => new Set(coverage.funciones_sin_asignar.map((f) => f.id)), [coverage]);
  const uncoveredLeafComponentIds = useMemo(
    () => new Set(coverage.componentes_sin_funcion.map((x) => x.id)),
    [coverage],
  );
  const leafComponents = useMemo(
    () =>
      firstUnique(spec.product_tree)
        .filter((n) => n.component !== null && n.component !== undefined)
        .map((n) => ({ id: n.id, nombre: n.nombre || n.id })),
    [spec],
  );
  const requirementCountsByFunction = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of form.requirements) {
      for (const fid of new Set(r.values.function_ids)) m.set(fid, (m.get(fid) ?? 0) + 1);
    }
    return m;
  }, [form.requirements]);

  if (!spec20) {
    return (
      <div style={SECTION_STACK}>
        <Notice tone="info">{t("systems.arch.notAvailable")}</Notice>
      </div>
    );
  }

  // ── Plegado y selección compartidos ────────────────────────────────────────

  const toggleExpand = (funcId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(funcId)) next.delete(funcId);
      else next.add(funcId);
      return next;
    });
  };

  const selectFunction = (funcId: string | null) => {
    if (funcId !== null) {
      const add = ancestorIds(functions, funcId);
      if (add.length > 0) {
        setExpandedIds((prev) => (add.every((id) => prev.has(id)) ? prev : new Set([...prev, ...add])));
      }
    }
    setSelectedFunctionId(funcId);
  };

  // ── Escrituras del diagrama y de la matriz (siempre funcionales) ───────────

  const onCreateFlow = (flow: NewFunctionFlow) => {
    const common = { nombre: flow.nombre, flujo: flow.flujo, unidad: flow.unidad, descripcion: "" };
    onChange((prev) => {
      const si = prev.functions.findIndex((r) => r.values.id === flow.sourceId);
      const ti = prev.functions.findIndex((r) => r.values.id === flow.targetId);
      if (si < 0 || ti < 0 || si === ti) return prev;
      return {
        ...prev,
        functions: prev.functions.map((r, i) => {
          if (i === si) return { ...r, values: { ...r.values, salidas: [...r.values.salidas, { ...common, function_id: flow.targetId }] } };
          if (i === ti) return { ...r, values: { ...r.values, entradas: [...r.values.entradas, { ...common, function_id: flow.sourceId }] } };
          return r;
        }),
      };
    });
  };

  const onDeleteFlow = (flow: FunctionFlowRef) => {
    onChange((prev) => {
      const si = prev.functions.findIndex((r) => r.values.id === flow.sourceId);
      const ti = prev.functions.findIndex((r) => r.values.id === flow.targetId);
      return {
        ...prev,
        functions: prev.functions.map((r, i) => {
          if (i !== si && i !== ti) return r;
          const values = { ...r.values };
          if (i === si) values.salidas = withoutFlow(r.values.salidas, flow.targetId, flow.nombre);
          if (i === ti) values.entradas = withoutFlow(r.values.entradas, flow.sourceId, flow.nombre);
          return { ...r, values };
        }),
      };
    });
  };

  const onChangeAllocations = (next: ArchitectureAllocationJson[]) => {
    const passed = new Set(rowKeyByAlloc.values());
    const kept = new Set<string>();
    const unknown: ArchitectureAllocationJson[] = [];
    for (const a of next) {
      const key = rowKeyByAlloc.get(a);
      if (key !== undefined) kept.add(key);
      else unknown.push(a);
    }
    // Un objeto desconocido con el id de una fila que la matriz soltó es esa fila modificada: conserva
    // su clave y su original. El resto son filas nuevas.
    const droppedById = new Map<string, string>();
    for (const [a, key] of rowKeyByAlloc) if (!kept.has(key)) droppedById.set(a.id, key);
    const replaced = new Map<string, ArchAllocationValues>();
    const added: FormRow<ArchAllocationValues>[] = [];
    for (const a of unknown) {
      const key = droppedById.get(a.id);
      if (key !== undefined && !replaced.has(key)) {
        replaced.set(key, allocValues(a));
        kept.add(key);
      } else {
        added.push({ key: newRowKey("aa"), original: null, values: allocValues(a) });
      }
    }
    onChange((prev) => ({
      ...prev,
      allocations_arch: [
        ...prev.allocations_arch
          .filter((r) => !passed.has(r.key) || kept.has(r.key))
          .map((r) => {
            const values = replaced.get(r.key);
            return values ? { ...r, values } : r;
          }),
        ...added,
      ],
    }));
  };

  const onCreateLogicalElement = (nombre: string): LogicalElementJson | null => {
    const clean = nombre.trim();
    if (!clean) return null;
    const used = new Set([...form.logical_elements.map((r) => r.values.id), ...issuedLogicalIds.current]);
    const id = nextFreeId("LOG-", used);
    issuedLogicalIds.current.add(id);
    const row: FormRow<LogicalElementValues> = {
      key: newRowKey("le"),
      original: null,
      values: { ...blankLogicalElementValues(), id, nombre: clean },
    };
    onChange((prev) => ({ ...prev, logical_elements: [...prev.logical_elements, row] }));
    return { id, nombre: clean, estado: "propuesto" };
  };

  // ── Filas de las tablas ────────────────────────────────────────────────────

  const setFunction = (key: string, patch: Partial<FunctionValues>) =>
    onChange((prev) => ({ ...prev, functions: patchRow(prev.functions, key, patch) }));
  const setLogical = (key: string, patch: Partial<LogicalElementValues>) =>
    onChange((prev) => ({ ...prev, logical_elements: patchRow(prev.logical_elements, key, patch) }));
  const setAllocation = (key: string, patch: Partial<ArchAllocationValues>) =>
    onChange((prev) => ({ ...prev, allocations_arch: patchRow(prev.allocations_arch, key, patch) }));

  const removeFlowEnd = (key: string, side: "entradas" | "salidas", index: number) =>
    onChange((prev) => ({
      ...prev,
      functions: prev.functions.map((r) =>
        r.key === key ? { ...r, values: { ...r.values, [side]: r.values[side].filter((_, i) => i !== index) } } : r,
      ),
    }));

  const retiredMark = (estado: string) => (estado === "retirado" ? ` (${c("retired")})` : "");
  const fnLabel = new Map(form.functions.map((r) => [r.values.id, r.values.nombre] as const));
  const optionsFrom = (
    rows: Array<{ id: string; nombre: string; estado: string }>,
    current: string,
    exclude?: string,
  ): SelectOption[] => {
    const out: SelectOption[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      if (r.id.trim() === "" || r.id === exclude || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({ value: r.id, label: `${r.id}${r.nombre ? ` · ${r.nombre}` : ""}${retiredMark(r.estado)}` });
    }
    if (current && !seen.has(current)) out.push({ value: current, label: c("missingRef", { id: current }) });
    return out;
  };
  const functionRefs = form.functions.map((r) => ({ id: r.values.id, nombre: r.values.nombre, estado: r.values.estado }));
  const logicalRefs = form.logical_elements.map((r) => ({ id: r.values.id, nombre: r.values.nombre, estado: r.values.estado }));
  const productRefs = form.tree.map((r) => ({ id: r.values.id, nombre: r.values.nombre, estado: "" }));
  const noneOption: SelectOption = { value: "", label: t("systems.form.fields.noneOption") };

  const renderFlowList = (row: FormRow<FunctionValues>, side: "entradas" | "salidas") => {
    const list = row.values[side];
    const id = fieldDomId("functions", row.key, side);
    const hasError = Boolean(errors[id]);
    return (
      <div id={id} tabIndex={-1} className={FOCUS_RING} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 220, borderRadius: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: hasError ? TONES.error.text : "var(--ink-muted)" }}>
          {c(side === "entradas" ? "inputs" : "outputs")}
        </span>
        {list.length === 0 ? (
          <span style={{ fontSize: 12, color: "var(--ink-dim)" }}>{c("noFlows")}</span>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            {list.map((fl, i) => {
              const other = fl.function_id ?? null;
              const otherText = other ? `${other}${fnLabel.get(other) ? ` · ${fnLabel.get(other)}` : ""}` : c("boundary");
              const meta = [fl.flujo ? t(`systems.arch.flow.types.${fl.flujo}`) : "", fl.unidad ?? ""].filter(Boolean).join(" · ");
              return (
                <li key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink-primary)" }}>
                  <span style={{ flex: 1, minWidth: 0, wordBreak: "break-word" }}>
                    <strong style={{ fontWeight: 600 }}>{fl.nombre}</strong>
                    {meta ? <span style={{ color: "var(--ink-muted)" }}> ({meta})</span> : null}
                    <span style={{ color: "var(--ink-muted)" }}>
                      {" "}
                      {side === "entradas" ? `${c("flowFrom")}:` : `${c("flowTo")}:`}{" "}
                    </span>
                    <span style={{ fontFamily: MONO }}>{otherText}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeFlowEnd(row.key, side, i)}
                    aria-label={c("removeFlow", { name: fl.nombre })}
                    title={c("removeFlow", { name: fl.nombre })}
                    className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                    style={{ width: 24, height: 24, borderRadius: 6, border: "none", background: "transparent", color: "var(--ink-muted)", cursor: "pointer" }}
                  >
                    <X size={14} strokeWidth={1.5} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const renderFunction = (row: FormRow<FunctionValues>) => {
    const v = row.values;
    const base = { section: "functions" as const, rowKey: row.key, errors };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <FieldGrid>
          <TextField {...base} field="id" label={c("id")} value={v.id} onChange={(x) => setFunction(row.key, { id: x })} mono required />
          <TextField {...base} field="nombre" label={c("name")} value={v.nombre} onChange={(x) => setFunction(row.key, { nombre: x })} required />
          <SelectField
            {...base}
            field="parent_id"
            label={c("parent")}
            value={v.parent_id}
            options={[{ value: "", label: c("parentNone") }, ...optionsFrom(functionRefs, v.parent_id, v.id)]}
            onChange={(x) => setFunction(row.key, { parent_id: x })}
            mono
          />
          <SelectField {...base} field="estado" label={t("systems.form.fields.estado")} value={v.estado} options={estadoOptions(t)} onChange={(x) => setFunction(row.key, { estado: x })} />
          <MultiNodeField
            {...base}
            field="mode_ids"
            label={t("systems.form.modes.modeIds")}
            hint={t("systems.form.modes.functionModeIdsHint")}
            value={v.mode_ids}
            nodes={form.modes
              .filter((md) => md.values.estado !== "retirado" || v.mode_ids.includes(md.values.id))
              .map((md) => ({ id: md.values.id, nombre: md.values.nombre }))}
            emptyLabel={t("systems.form.fields.noneOption")}
            emptyHint={t("systems.form.modes.noModes")}
            onChange={(x) => setFunction(row.key, { mode_ids: x })}
          />
          <TextField
            {...base}
            field="descripcion"
            label={c("description")}
            value={v.descripcion}
            onChange={(x) => setFunction(row.key, { descripcion: x })}
            multiline
            wide
          />
        </FieldGrid>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
          {renderFlowList(row, "entradas")}
          {renderFlowList(row, "salidas")}
        </div>
        <FieldGrid>
          <PreservedBlock fields={preservedEntries(preserved.functions[row.key], row.original)} />
        </FieldGrid>
      </div>
    );
  };

  const allocUse = (id: string) =>
    id ? form.allocations_arch.filter((a) => a.values.source_id === id || a.values.target_id === id).length : 0;

  const renderLogical = (row: FormRow<LogicalElementValues>) => {
    const v = row.values;
    const base = { section: "logical_elements" as const, rowKey: row.key, errors };
    const n = allocUse(v.id);
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={c("id")} value={v.id} onChange={(x) => setLogical(row.key, { id: x })} mono required />
        <TextField {...base} field="nombre" label={c("name")} value={v.nombre} onChange={(x) => setLogical(row.key, { nombre: x })} required />
        <SelectField
          {...base}
          field="parent_id"
          label={c("parentLogical")}
          value={v.parent_id}
          options={[noneOption, ...optionsFrom(logicalRefs, v.parent_id, v.id)]}
          onChange={(x) => setLogical(row.key, { parent_id: x })}
          mono
        />
        <TextField {...base} field="owner" label={c("owner")} value={v.owner} onChange={(x) => setLogical(row.key, { owner: x })} />
        <SelectField {...base} field="estado" label={t("systems.form.fields.estado")} value={v.estado} options={estadoOptions(t)} onChange={(x) => setLogical(row.key, { estado: x })} />
        <TextField
          {...base}
          field="descripcion"
          label={c("description")}
          value={v.descripcion}
          onChange={(x) => setLogical(row.key, { descripcion: x })}
          multiline
          wide
        />
        {n > 0 ? <span style={{ gridColumn: "1 / -1", fontSize: 12, color: "var(--ink-muted)" }}>{c("inUse", { n })}</span> : null}
        <PreservedBlock fields={preservedEntries(preserved.logical_elements[row.key], row.original)} />
      </FieldGrid>
    );
  };

  const sourceKindOptions: SelectOption[] = [
    { value: "function", label: c("kindFunction") },
    { value: "logical_element", label: c("kindLogical") },
  ];
  const targetKindOptions: SelectOption[] = [
    { value: "logical_element", label: c("kindLogical") },
    { value: "product_node", label: c("kindProduct") },
  ];

  const renderAllocation = (row: FormRow<ArchAllocationValues>) => {
    const v = row.values;
    const base = { section: "allocations_arch" as const, rowKey: row.key, errors };
    const sourceRefs = v.source_kind === "logical_element" ? logicalRefs : functionRefs;
    const targetRefs = v.target_kind === "product_node" ? productRefs : logicalRefs;
    return (
      <FieldGrid min={160}>
        <TextField {...base} field="id" label={c("id")} value={v.id} onChange={(x) => setAllocation(row.key, { id: x })} mono required />
        <SelectField
          {...base}
          field="source_kind"
          label={c("allocSourceKind")}
          value={v.source_kind}
          options={sourceKindOptions}
          // Sólo hay dos pares válidos: el destino sigue al origen.
          onChange={(x) =>
            setAllocation(row.key, {
              source_kind: x,
              target_kind: x === "logical_element" ? "product_node" : "logical_element",
              source_id: "",
              target_id: "",
            })
          }
          required
        />
        <SelectField
          {...base}
          field="source_id"
          label={c("allocSource")}
          value={v.source_id}
          options={[noneOption, ...optionsFrom(sourceRefs, v.source_id)]}
          onChange={(x) => setAllocation(row.key, { source_id: x })}
          mono
          required
        />
        <SelectField
          {...base}
          field="target_kind"
          label={c("allocTargetKind")}
          value={v.target_kind}
          options={targetKindOptions}
          onChange={(x) => setAllocation(row.key, { target_kind: x, target_id: "" })}
          required
        />
        <SelectField
          {...base}
          field="target_id"
          label={c("allocTarget")}
          value={v.target_id}
          options={[noneOption, ...optionsFrom(targetRefs, v.target_id)]}
          onChange={(x) => setAllocation(row.key, { target_id: x })}
          mono
          required
        />
        <TextField
          {...base}
          field="rationale"
          label={c("rationale")}
          value={v.rationale}
          onChange={(x) => setAllocation(row.key, { rationale: x })}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.allocations_arch[row.key], row.original)} />
      </FieldGrid>
    );
  };

  const addFunction = () => {
    const id = nextFreeId("FUN-", new Set(form.functions.map((r) => r.values.id)));
    const row: FormRow<FunctionValues> = { key: newRowKey("fn"), original: null, values: { ...blankFunctionValues(), id } };
    onChange((prev: SystemForm) => ({ ...prev, functions: [...prev.functions, row] }));
  };
  const addLogical = () => {
    const used = new Set([...form.logical_elements.map((r) => r.values.id), ...issuedLogicalIds.current]);
    const id = nextFreeId("LOG-", used);
    issuedLogicalIds.current.add(id);
    const row: FormRow<LogicalElementValues> = { key: newRowKey("le"), original: null, values: { ...blankLogicalElementValues(), id } };
    onChange((prev) => ({ ...prev, logical_elements: [...prev.logical_elements, row] }));
  };
  const addAllocation = () => {
    const taken = new Set(form.allocations_arch.map((r) => r.values.id));
    const id = nextArchAllocationId(matrixAllocations, taken);
    const row: FormRow<ArchAllocationValues> = { key: newRowKey("aa"), original: null, values: { ...blankArchAllocationValues(), id } };
    onChange((prev) => ({ ...prev, allocations_arch: [...prev.allocations_arch, row] }));
  };

  const summary = coverage.summary;
  const chipButton = (key: string, label: string, onClick: () => void) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      className={FOCUS_RING}
      style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer" }}
    >
      <StatusChip tone="error" icon={CircleAlert} label={label} />
    </button>
  );

  return (
    <div style={SECTION_STACK}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: "var(--ink-primary)" }}>{t("systems.arch.title")}</h2>
        <p style={{ fontSize: 13, color: "var(--ink-muted)", margin: "4px 0 0" }}>{t("systems.arch.subtitle")}</p>
      </div>

      {summary ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
            {summary.ok ? <StatusChip tone="success" icon={CircleCheck} label={t("systems.arch.coverage.ok")} /> : null}
            <StatusChip
              {...(summary.n_funciones_cubiertas === summary.n_funciones_hoja ? { tone: "success" as const, icon: CircleCheck } : { tone: "warning" as const, icon: CircleAlert })}
              label={t("systems.arch.coverage.functions", { covered: summary.n_funciones_cubiertas, total: summary.n_funciones_hoja })}
            />
            <StatusChip
              {...(summary.n_componentes_cubiertos === summary.n_componentes_hoja ? { tone: "success" as const, icon: CircleCheck } : { tone: "warning" as const, icon: CircleAlert })}
              label={t("systems.arch.coverage.components", { covered: summary.n_componentes_cubiertos, total: summary.n_componentes_hoja })}
            />
          </div>
          {summary.funciones_sin_asignar.length + summary.componentes_sin_funcion.length > 0 ? (
            <div className="flex flex-wrap items-center" style={{ gap: 6 }}>
              {summary.funciones_sin_asignar.map((f) =>
                chipButton(`f:${f.id}`, `${f.id}${f.nombre ? ` · ${f.nombre}` : ""}`, () => selectFunction(f.id)),
              )}
              {summary.componentes_sin_funcion.map((x) => (
                <span key={`c:${x.id}`} title={t("systems.arch.coverage.componentUncovered")}>
                  <StatusChip tone="error" icon={CircleAlert} label={`${x.id}${x.nombre ? ` · ${x.nombre}` : ""}`} />
                </span>
              ))}
            </div>
          ) : null}
          {summary.componentes_sin_funcion.length > 0 ? <FormHint>{t("systems.arch.coverage.assemblyNote")}</FormHint> : null}
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0, color: "var(--ink-primary)" }}>{t("systems.arch.canvas.title")}</h3>
        <FormHint>{functions.length === 0 ? t("systems.arch.emptyEditable") : t("systems.arch.canvas.hint")}</FormHint>
        <ArchitectureFlowCanvas
          functions={functions}
          expandedIds={expandedIds}
          onToggleExpand={toggleExpand}
          selectedFunctionId={selectedFunctionId}
          onSelectFunction={selectFunction}
          coveredFunctionIds={coveredFunctionIds}
          uncoveredLeafFunctionIds={uncoveredLeafFunctionIds}
          editable
          onCreateFlow={onCreateFlow}
          onDeleteFlow={onDeleteFlow}
          height={420}
        />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0, color: "var(--ink-primary)" }}>{t("systems.arch.matrix.title")}</h3>
        <FormHint>{t("systems.arch.matrix.hint")}</FormHint>
        <AllocationMatrix
          functions={functions}
          logicalElements={logicalElements}
          leafComponents={leafComponents}
          allocations={matrixAllocations}
          expandedIds={expandedIds}
          onToggleExpand={toggleExpand}
          selectedFunctionId={selectedFunctionId}
          onSelectFunction={selectFunction}
          requirementCountsByFunction={requirementCountsByFunction}
          uncoveredLeafFunctionIds={uncoveredLeafFunctionIds}
          uncoveredLeafComponentIds={uncoveredLeafComponentIds}
          editable
          onChangeAllocations={onChangeAllocations}
          onCreateLogicalElement={onCreateLogicalElement}
        />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <FormHint>{c("flowsHint")}</FormHint>
        <RowTable
          title={c("functions")}
          itemLabel={t("systems.form.items.function")}
          itemsLabel={t("systems.form.items.functions")}
          rows={form.functions}
          rowLabel={(r) => r.values.id}
          renderRow={renderFunction}
          onAdd={addFunction}
          onRemove={(key) => onChange((prev) => ({ ...prev, functions: prev.functions.filter((r) => r.key !== key) }))}
        />
      </div>

      <RowTable
        title={c("logicalElements")}
        itemLabel={t("systems.form.items.logicalElement")}
        itemsLabel={t("systems.form.items.logicalElements")}
        rows={form.logical_elements}
        rowLabel={(r) => r.values.id}
        renderRow={renderLogical}
        onAdd={addLogical}
        onRemove={(key) =>
          onChange((prev) => ({ ...prev, logical_elements: prev.logical_elements.filter((r) => r.key !== key) }))
        }
      />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <FormHint>{c("allocationsHint")}</FormHint>
        <RowTable
          title={c("allocations")}
          itemLabel={t("systems.form.items.archAllocation")}
          itemsLabel={t("systems.form.items.archAllocations")}
          rows={form.allocations_arch}
          rowLabel={(r) => r.values.id}
          renderRow={renderAllocation}
          onAdd={addAllocation}
          onRemove={(key) =>
            onChange((prev) => ({ ...prev, allocations_arch: prev.allocations_arch.filter((r) => r.key !== key) }))
          }
        />
      </div>
    </div>
  );
}
