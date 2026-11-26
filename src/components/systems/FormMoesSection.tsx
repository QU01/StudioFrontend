"use client";

// Paso 4 del formulario de autoría 2.0 (fase 20, SYS-45; 20-UI-SPEC §S2′; D-415, D-420): medidas de
// efectividad por filas. Cada MoE mide una QoI de sistema (`qois_sistema` de la spec, que viaja en
// `specExtras` porque el formulario no la edita) contra un umbral con un operador (`≥`, `≤`, `=`, que
// envían `>=`, `<=`, `==` del enum `Operador` de `qse_core.spec20`), en una unidad; el objetivo sólo se
// informa y la tolerancia es opcional y ≥ 0. QoI, operador, umbral, unidad y fuente son obligatorios en
// las vigentes (los marca `shapeErrors`); la compatibilidad de unidad la decide el servidor en la
// revisión (`moe_unidad_incompatible`). Sin QoIs de sistema el select queda deshabilitado con su motivo.

import { useT } from "@/lib/i18n";
import { blankMoeValues, newRowKey, type FormRow, type MoeValues } from "@/lib/systemsForm";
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
  type SectionProps,
  type SelectOption,
} from "./FormFields";
import { estadoOptions } from "./FormNeedsSection";

/** Valor enviado → etiqueta visible (la misma que usa el criterio de la tabla de Validación). */
const OPS: readonly { value: string; label: string }[] = [
  { value: ">=", label: "≥" },
  { value: "<=", label: "≤" },
  { value: "==", label: "=" },
];

interface SystemQoiOption {
  nombre: string;
  unidad: string;
}

/** QoIs de sistema declaradas en la spec (`SystemQoI {nombre, unidad, descripcion}`), tolerando basura. */
function systemQois(raw: unknown): SystemQoiOption[] {
  if (!Array.isArray(raw)) return [];
  const out: SystemQoiOption[] = [];
  for (const q of raw) {
    if (typeof q !== "object" || q === null || Array.isArray(q)) continue;
    const o = q as Record<string, unknown>;
    if (typeof o.nombre !== "string" || o.nombre.trim() === "") continue;
    out.push({ nombre: o.nombre, unidad: typeof o.unidad === "string" ? o.unidad : "" });
  }
  return out;
}

const VIGENTE = (estado: string) => estado !== "retirado";

export function FormMoesSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<MoeValues>) =>
    onChange((prev) => ({ ...prev, moes: patchRow(prev.moes, key, patch) }));

  const qois = systemQois(form.specExtras.qois_sistema);
  const noQois = qois.length === 0;
  const qoiOptions: SelectOption[] = [
    { value: "", label: f("unset") },
    ...qois.map((q) => ({ value: q.nombre, label: q.unidad ? `${q.nombre} (${q.unidad})` : q.nombre })),
  ];
  const opOptions: SelectOption[] = OPS.map((o) => ({ value: o.value, label: o.label }));
  const needs = form.needs.map((r) => ({ id: r.values.id, nombre: r.values.texto }));

  const renderRow = (row: FormRow<MoeValues>) => {
    const v = row.values;
    const vigente = VIGENTE(v.estado);
    const base = { section: "moes" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="MOE-001"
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
        <SelectField
          {...base}
          field="qoi"
          label={f("qoi")}
          value={v.qoi}
          options={qoiOptions}
          onChange={(x) => {
            // Elegir una QoI con unidad propone esa unidad si la medida aún no tiene ninguna.
            const unidad = qois.find((q) => q.nombre === x)?.unidad ?? "";
            setRow(row.key, v.unidad.trim() === "" && unidad ? { qoi: x, unidad } : { qoi: x });
          }}
          disabled={noQois && v.qoi === ""}
          hint={noQois ? t("systems.form.noQois") : undefined}
          mono
          required={vigente}
          minWidth={200}
        />
        <SelectField
          {...base}
          field="op"
          label={f("op")}
          value={v.op}
          options={opOptions}
          onChange={(x) => setRow(row.key, { op: x })}
          mono
          required={vigente}
          minWidth={90}
        />
        <NumberField
          {...base}
          field="umbral"
          label={f("threshold")}
          value={v.umbral}
          onChange={(x) => setRow(row.key, { umbral: x })}
          required={vigente}
          minWidth={110}
        />
        <TextField
          {...base}
          field="unidad"
          label={f("unit")}
          value={v.unidad}
          onChange={(x) => setRow(row.key, { unidad: x })}
          mono
          required={vigente}
          minWidth={90}
        />
        <NumberField
          {...base}
          field="objetivo"
          label={f("target")}
          value={v.objetivo}
          onChange={(x) => setRow(row.key, { objetivo: x })}
          minWidth={110}
        />
        <NumberField
          {...base}
          field="tol"
          label={f("tolOptional")}
          value={v.tol}
          onChange={(x) => setRow(row.key, { tol: x })}
          minWidth={110}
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
        <TextField
          {...base}
          field="cita"
          label={f("sourceRequired")}
          value={v.cita}
          onChange={(x) => setRow(row.key, { cita: x })}
          required={vigente}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.moes[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.moeHint")}</FormHint>
      <FormHint>{t("systems.form.agreedHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.moes")}
        itemLabel={t("systems.form.items.moe")}
        itemsLabel={t("systems.form.items.moes")}
        rows={form.moes}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            moes: [...prev.moes, { key: newRowKey("m"), original: null, values: blankMoeValues() }],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, moes: prev.moes.filter((r) => r.key !== key) }))}
      />
    </div>
  );
}
