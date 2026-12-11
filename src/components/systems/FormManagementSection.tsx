"use client";

// Paso 14 «Gestión» del formulario de autoría 2.0 (fase 25, 25-20; SYS-65..SYS-67; D-512, D-513, D-517).
// Tres editores sobre el modelo de `systemsForm.ts`:
//
// - Paquetes de trabajo (D-512): id, nombre, responsable, entrega, nodos del árbol de producto que cubre
//   (varios) y paquete padre opcional, más la descripción. El ESTADO no se edita aquí: lo registra una
//   persona en Gestión técnica (25-12/25-13) y viaja intacto en la fila original; sólo se enseña como texto
//   (T-25-2002). La entrega es obligatoria salvo en un paquete retirado (regla `paquete_sin_entrega`).
// - Medidas seguidas (D-513): clase MoE/KPP/TPM, QoI, operador, unidad, umbral, objetivo y la referencia,
//   filtrada por la clase (una MoE apunta a una medida de efectividad; un KPP o un TPM, a un requisito o a una
//   medida de efectividad). Con ellas el servidor calcula la tendencia frente a la baseline anterior.
// - Origen de variante (D-517): UNA entrada de `variants` con el `baseline_ref` «nombre@versión» de otro
//   sistema, escrito como dos controles (sistema y versión). Sin origen la baseline no es una variante, y
//   publicar una variante no necesita orden de cambio. Una spec con varias entradas, o con una sin origen, se
//   enseña tal cual con su aviso: el servidor la juzga (`variante_origen_multiple`, `variante_origen_invalido`).
//
// Los ids del DOM son los de `fieldDomId`, así que `locateField` lleva a cada control el hallazgo del servidor
// (`work_packages[WP-001].entrega`, `measures[MED-1].ref_id`, `variants[VAR-1].baseline_ref`) y `shapeErrors`
// marca los obligatorios. Todo el texto del spec se pinta como texto de React (T-25-2003).

import { Notice } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import {
  MEASURE_CLASSES,
  PUBLISH_VERSION,
  blankMeasureValues,
  blankVariantOriginValues,
  blankWorkPackageValues,
  joinBaselineRef,
  newRowKey,
  nextMeasureId,
  nextVariantId,
  nextWorkPackageId,
  splitBaselineRef,
  type MeasureRow,
  type MeasureValues,
  type VariantOriginRow,
  type VariantOriginValues,
  type WorkPackageRow,
  type WorkPackageValues,
} from "@/lib/systemsForm";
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
import { SysButton } from "./ui";

/** Operadores de una medida: valor enviado → etiqueta visible (los de una MoE). */
const OPS: readonly { value: string; label: string }[] = [
  { value: ">=", label: "≥" },
  { value: "<=", label: "≤" },
  { value: "==", label: "=" },
];

const PACKAGE_STATES: readonly string[] = ["pendiente", "en_curso", "hecho", "bloqueado", "retirado"];

/** Lista de datos de las QoIs de sistema para el campo QoI de una medida. */
const QOI_LIST_ID = "sys-f-measures-qois";

/** Nombres de las QoIs de sistema de la spec (`qois_sistema`), tolerando basura. */
function systemQoiNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((q: unknown) => {
    const o = q as { nombre?: unknown } | null;
    return typeof o?.nombre === "string" && o.nombre.trim() !== "" ? [o.nombre] : [];
  });
}

function originalState(row: WorkPackageRow): string {
  const estado = row.original?.estado;
  return typeof estado === "string" ? estado : "";
}

export function FormManagementSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const m = (k: string, vars?: Record<string, string | number>) => t(`systems.form.management.${k}`, vars);
  const is20 = form.sysSchemaVersion === PUBLISH_VERSION;

  const setPackage = (key: string, patch: Partial<WorkPackageValues>) =>
    onChange((prev) => ({ ...prev, work_packages: patchRow(prev.work_packages, key, patch) }));
  const setMeasure = (key: string, patch: Partial<MeasureValues>) =>
    onChange((prev) => ({ ...prev, measures: patchRow(prev.measures, key, patch) }));
  const setVariant = (key: string, patch: Partial<VariantOriginValues>) =>
    onChange((prev) => ({ ...prev, variants: patchRow(prev.variants, key, patch) }));

  // ── Paquetes de trabajo ────────────────────────────────────────────────────
  const treeNodes = form.tree
    .filter((r) => r.values.id.trim() !== "")
    .map((r) => ({ id: r.values.id, nombre: r.values.nombre }));

  const stateText = (row: WorkPackageRow): string => {
    const estado = originalState(row);
    if (estado === "") return m("workPackages.stateNew");
    const label = PACKAGE_STATES.includes(estado) ? m(`workPackages.states.${estado}`) : estado;
    return m("workPackages.state", { state: label });
  };

  const renderPackage = (row: WorkPackageRow) => {
    const v = row.values;
    const base = { section: "work_packages" as const, rowKey: row.key, errors };
    const parentOptions: SelectOption[] = [
      { value: "", label: m("workPackages.noParent") },
      ...form.work_packages
        .filter((r) => r.key !== row.key && r.values.id.trim() !== "")
        .map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id })),
    ];
    const retired = originalState(row) === "retirado";
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="WP-001"
          onChange={(x) => setPackage(row.key, { id: x })}
          mono
          required
        />
        <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => setPackage(row.key, { nombre: x })} required />
        <TextField {...base} field="owner" label={f("owner")} value={v.owner} onChange={(x) => setPackage(row.key, { owner: x })} />
        <SelectField
          {...base}
          field="parent_id"
          label={m("workPackages.parent")}
          value={v.parent_id}
          options={parentOptions}
          onChange={(x) => setPackage(row.key, { parent_id: x })}
          mono
        />
        <TextField
          {...base}
          field="entrega"
          label={m("workPackages.deliverable")}
          value={v.entrega}
          placeholder={m("workPackages.deliverablePh")}
          hint={m("workPackages.deliverableHint")}
          onChange={(x) => setPackage(row.key, { entrega: x })}
          multiline
          rows={2}
          wide
          required={!retired}
        />
        <MultiNodeField
          {...base}
          field="node_ids"
          label={m("workPackages.nodes")}
          value={v.node_ids}
          nodes={treeNodes}
          emptyLabel={f("noNodes")}
          emptyHint={f("noNodesYet")}
          onChange={(x) => setPackage(row.key, { node_ids: x })}
          wide
        />
        <TextField
          {...base}
          field="descripcion"
          label={f("description")}
          value={v.descripcion}
          onChange={(x) => setPackage(row.key, { descripcion: x })}
          multiline
          rows={2}
          wide
        />
        <p style={{ gridColumn: "1 / -1", margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
          {stateText(row)}
        </p>
        <PreservedBlock fields={preservedEntries(preserved.work_packages[row.key], row.original)} />
      </FieldGrid>
    );
  };

  // ── Medidas ────────────────────────────────────────────────────────────────
  const moeRefs = form.moes
    .filter((r) => r.values.id.trim() !== "")
    .map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id }));
  const requirementRefs = form.requirements
    .filter((r) => r.values.id.trim() !== "")
    .map((r) => ({ value: r.values.id, label: r.values.texto ? `${r.values.id} · ${r.values.texto}` : r.values.id }));
  const classOptions: SelectOption[] = [
    { value: "", label: m("measures.chooseClass") },
    ...MEASURE_CLASSES.map((c) => ({ value: c, label: m(`measures.classes.${c}`) })),
  ];
  const opOptions: SelectOption[] = [{ value: "", label: m("measures.noOp") }, ...OPS];
  const qoiNames = systemQoiNames(form.specExtras.qois_sistema);

  const refHint = (clase: string): string => {
    if (clase === "moe") return m("measures.refHintMoe");
    if (clase === "kpp" || clase === "tpm") return m("measures.refHintKppTpm");
    return m("measures.refHintNoClass");
  };

  const renderMeasure = (row: MeasureRow) => {
    const v = row.values;
    const base = { section: "measures" as const, rowKey: row.key, errors };
    // D-513: una MoE apunta a una MoE; un KPP o un TPM, a un requisito o a una MoE.
    const candidates = v.clase === "moe" ? moeRefs : v.clase === "kpp" || v.clase === "tpm" ? [...requirementRefs, ...moeRefs] : [];
    const refOptions: SelectOption[] = [{ value: "", label: m("measures.refNone") }, ...candidates];
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="MED-001"
          onChange={(x) => setMeasure(row.key, { id: x })}
          mono
          required
        />
        <TextField {...base} field="nombre" label={f("nombre")} value={v.nombre} onChange={(x) => setMeasure(row.key, { nombre: x })} required />
        <SelectField
          {...base}
          field="clase"
          label={m("measures.clase")}
          value={v.clase}
          options={classOptions}
          onChange={(x) => setMeasure(row.key, { clase: x })}
          minWidth={220}
          required
        />
        <TextField
          {...base}
          field="qoi"
          label={f("qoi")}
          value={v.qoi}
          list={qoiNames.length > 0 ? QOI_LIST_ID : undefined}
          onChange={(x) => setMeasure(row.key, { qoi: x })}
          mono
        />
        <SelectField {...base} field="op" label={f("op")} value={v.op} options={opOptions} onChange={(x) => setMeasure(row.key, { op: x })} />
        <TextField {...base} field="unidad" label={f("unit")} value={v.unidad} onChange={(x) => setMeasure(row.key, { unidad: x })} mono />
        <NumberField {...base} field="umbral" label={f("threshold")} value={v.umbral} onChange={(x) => setMeasure(row.key, { umbral: x })} />
        <NumberField {...base} field="objetivo" label={f("objective")} value={v.objetivo} onChange={(x) => setMeasure(row.key, { objetivo: x })} />
        <SelectField
          {...base}
          field="ref_id"
          label={m("measures.ref")}
          value={v.ref_id}
          options={refOptions}
          onChange={(x) => setMeasure(row.key, { ref_id: x })}
          hint={refHint(v.clase)}
          minWidth={240}
          mono
        />
        <TextField
          {...base}
          field="descripcion"
          label={f("description")}
          value={v.descripcion}
          onChange={(x) => setMeasure(row.key, { descripcion: x })}
          multiline
          rows={2}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.measures[row.key], row.original)} />
      </FieldGrid>
    );
  };

  // ── Origen de variante ─────────────────────────────────────────────────────
  const renderVariant = (row: VariantOriginRow) => {
    const v = row.values;
    const base = { section: "variants" as const, rowKey: row.key, errors };
    // El `baseline_ref` es una sola cadena «nombre@versión»; los dos controles sólo la parten para escribirla.
    const origin = splitBaselineRef(v.baseline_ref);
    const label = v.id.trim() || v.nombre.trim();
    return (
      <div key={row.key} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {v.baseline_ref.trim() === "" ? <Notice tone="warn">{m("variant.noRef")}</Notice> : null}
        <FieldGrid>
          <TextField
            {...base}
            field="baseline_ref"
            label={m("variant.originSystem")}
            value={origin.name}
            placeholder={m("variant.originSystemPh")}
            onChange={(x) => setVariant(row.key, { baseline_ref: joinBaselineRef(x, origin.version) })}
            mono
          />
          <TextField
            {...base}
            field="baseline_version"
            label={m("variant.originVersion")}
            value={origin.version}
            placeholder={m("variant.originVersionPh")}
            onChange={(x) => setVariant(row.key, { baseline_ref: joinBaselineRef(origin.name, x) })}
            mono
          />
          <TextField {...base} field="nombre" label={m("variant.name")} value={v.nombre} onChange={(x) => setVariant(row.key, { nombre: x })} required />
          <TextField
            {...base}
            field="id"
            label={f("id")}
            value={v.id}
            placeholder="VAR-001"
            onChange={(x) => setVariant(row.key, { id: x })}
            mono
            required
          />
          <TextField
            {...base}
            field="descripcion"
            label={f("description")}
            value={v.descripcion}
            onChange={(x) => setVariant(row.key, { descripcion: x })}
            multiline
            rows={2}
            wide
          />
          <PreservedBlock fields={preservedEntries(preserved.variants[row.key], row.original)} />
        </FieldGrid>
        <div>
          <SysButton
            variant="ghost"
            size="compact"
            aria-label={m("variant.removeLabel", { id: label })}
            onClick={() => onChange((prev) => ({ ...prev, variants: prev.variants.filter((r) => r.key !== row.key) }))}
          >
            {m("variant.remove")}
          </SysButton>
        </div>
      </div>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{m("intro")}</FormHint>
      {!is20 ? <Notice tone="warn">{m("only20")}</Notice> : null}

      <RowTable
        title={m("workPackages.title")}
        itemLabel={m("workPackages.item")}
        itemsLabel={m("workPackages.items")}
        rows={form.work_packages}
        rowLabel={(r) => r.values.id}
        renderRow={renderPackage}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            work_packages: [
              ...prev.work_packages,
              { key: newRowKey("wp"), original: null, values: { ...blankWorkPackageValues(), id: nextWorkPackageId(prev.work_packages) } },
            ],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, work_packages: prev.work_packages.filter((r) => r.key !== key) }))}
      />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <FormHint>{m("measures.hint")}</FormHint>
        {qoiNames.length > 0 ? (
          <datalist id={QOI_LIST_ID}>
            {qoiNames.map((q) => (
              <option key={q} value={q} />
            ))}
          </datalist>
        ) : null}
        <RowTable
          title={m("measures.title")}
          itemLabel={m("measures.item")}
          itemsLabel={m("measures.items")}
          rows={form.measures}
          rowLabel={(r) => r.values.id}
          renderRow={renderMeasure}
          onAdd={() =>
            onChange((prev) => ({
              ...prev,
              measures: [
                ...prev.measures,
                { key: newRowKey("me"), original: null, values: { ...blankMeasureValues(), id: nextMeasureId(prev.measures) } },
              ],
            }))
          }
          onRemove={(key) => onChange((prev) => ({ ...prev, measures: prev.measures.filter((r) => r.key !== key) }))}
        />
      </div>

      <section aria-labelledby="sys-f-variants-title" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h3 id="sys-f-variants-title" style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)" }}>
          {m("variant.title")}
        </h3>
        <FormHint>{m("variant.hint")}</FormHint>
        <FormHint>{m("variant.noOrderHint")}</FormHint>
        {form.variants.length > 1 ? <Notice tone="warn">{m("variant.multiple", { n: form.variants.length })}</Notice> : null}
        {form.variants.length === 0 ? (
          <div className="flex flex-wrap items-center" style={{ gap: 12 }}>
            <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>{m("variant.none")}</span>
            <SysButton
              variant="secondary"
              size="compact"
              onClick={() =>
                onChange((prev) => ({
                  ...prev,
                  variants: [
                    ...prev.variants,
                    { key: newRowKey("vr"), original: null, values: { ...blankVariantOriginValues(), id: nextVariantId(prev.variants) } },
                  ],
                }))
              }
            >
              {m("variant.declare")}
            </SysButton>
          </div>
        ) : (
          form.variants.map(renderVariant)
        )}
      </section>
    </div>
  );
}
