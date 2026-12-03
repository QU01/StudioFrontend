"use client";

// Paso 1 del formulario de autoría (17-12; UI-SPEC §S2; D-333, D-334): datos generales del sistema
// (nombre de registro, nombre y descripción) y árbol de producto por filas. En los componentes, la
// hoja (Modelo de Dominio o modelo Phy) con sugerencias de los registros locales en un `datalist`
// (`nombre@versión` o id); la referencia sigue siendo texto libre y el servidor la comprueba.
//
// Fase 22 (Plan 22-14; D-451, D-453, D-460): en un formulario 2.0 un componente puede ser también una
// hoja sin modelo (`cots`, `black_box`, `external_actor`). El modo «sin modelo» NO se guarda en
// `leafKind` (que saldría como `component`): se deriva de que exista una fila de `external_components`
// con `node_id` igual al id del nodo. Elegirlo vacía la hoja ejecutable y crea esa fila; elegir otra
// hoja la quita (un nodo no puede tener las dos, `componente_doble_modelo`). Bajo el nodo se editan en
// línea la clase, la referencia, el proveedor, los parámetros escalares, las magnitudes con su
// localizador (`pagina` y `tabla` enteros, como `ParamSource`; `figura` y `cita` texto) y la copia
// verificable del documento (subida de hasta 5 MB o artefacto CAD), cuyo SHA-256 es el `attachment_id`.

import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";
import { listDomainModels } from "@/lib/domainModels";
import { fetchPhyModelsIndex } from "@/lib/phyModels";
import {
  GENERAL_ROW,
  blankExternalComponentValues,
  blankExternalMagnitudeValues,
  blankTreeValues,
  fieldDomId,
  newRowKey,
  nextExternalId,
  type ExternalComponentValues,
  type ExternalMagnitudeValues,
  type ExternalParamEntry,
  type FormRow,
  type SystemForm,
  type TreeValues,
} from "@/lib/systemsForm";
import { isSpec20 } from "@/lib/systemsModel";
import { ExternalDocumentControls } from "./ExternalSignaturePanel";
import {
  FIELD_LABEL_STYLE,
  FieldGrid,
  NumberField,
  PreservedBlock,
  RowTable,
  SECTION_STACK,
  SelectField,
  TextField,
  patchRow,
  preservedEntries,
  type FieldErrors,
  type SectionProps,
  type SelectOption,
} from "./FormFields";
import { FOCUS_RING } from "./ui";

const LEVELS = ["sistema", "subsistema", "componente"] as const;
const KNOWN_LEAVES = ["domain_model", "phy_model"] as const;
const EXTERNAL_KINDS = ["cots", "black_box", "external_actor"] as const;
/** Valor del selector de hoja para una hoja sin modelo (nunca se guarda en `leafKind`). */
const EXTERNAL_LEAF = "__external__";
const DM_LIST_ID = "sys-f-tree-dm-suggestions";
const PHY_LIST_ID = "sys-f-tree-phy-suggestions";
const NUMERIC_RE = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Texto de un parámetro escalar para su control. */
function paramText(v: ExternalParamEntry["valor"]): string {
  return v === null ? "" : String(v);
}

/** Valor tipado de un parámetro desde su texto: número, booleano o texto (vacío, `null`). */
function paramValue(text: string, prev: ExternalParamEntry["valor"]): ExternalParamEntry["valor"] {
  // Sin cambio de texto, el valor original tal cual (la huella del grupo usa el valor crudo).
  if (paramText(prev) === text) return prev;
  const s = text.trim();
  if (s === "") return null;
  if (s === "true" || s === "false") return s === "true";
  if (NUMERIC_RE.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return text;
}

/**
 * Entero de un localizador (`pagina`, `tabla`): `type="number" min={1} step={1}`, como
 * `qse_core.provenance.ParamSource` (`int | None`). El valor sigue siendo la cadena del control y
 * `shapeErrors` marca «número» si no es un entero.
 */
function IntField({
  rowKey,
  field,
  label,
  value,
  onChange,
  errors,
}: {
  rowKey: string;
  field: "pagina" | "tabla";
  label: string;
  value: string;
  onChange: (v: string) => void;
  errors: FieldErrors;
}) {
  const t = useT();
  const id = fieldDomId("external_components", rowKey, field);
  const error = errors[id];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 100 }}>
      <label htmlFor={id} style={FIELD_LABEL_STYLE}>
        {label}
      </label>
      <input
        id={id}
        type="number"
        min={1}
        step={1}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        className={FOCUS_RING}
        style={{
          width: "100%",
          minHeight: 36,
          padding: "0 10px",
          borderRadius: 8,
          border: `1px solid ${error ? "#F87171" : "var(--sys-control-border)"}`,
          background: "var(--surface-2)",
          color: "var(--ink-primary)",
          fontFamily: "var(--quasar-font-mono)",
          fontSize: 14,
        }}
      />
      {error ? (
        <span id={`${id}-err`} style={{ fontSize: 12, lineHeight: 1.4, color: "#F87171" }}>
          {t("systems.form.errNumber")}
        </span>
      ) : null}
    </div>
  );
}

/** Fila de `external_components` ligada al nodo `nodeId` (la hoja sin modelo de ese componente). */
function externalRowOf(form: SystemForm, nodeId: string): FormRow<ExternalComponentValues> | undefined {
  const id = nodeId.trim();
  if (id === "") return undefined;
  return form.external_components.find((r) => r.values.node_id.trim() === id);
}

/** Sugerencias de hoja de los registros locales (vacías si fallan: la referencia es texto libre). */
function useLeafSuggestions(): { dm: string[]; phy: string[] } {
  const [dm, setDm] = useState<string[]>([]);
  const [phy, setPhy] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void listDomainModels()
      .then((groups) => {
        if (alive) setDm(groups.flatMap((g) => g.versions.map((v) => `${g.name}@${v.version}`)));
      })
      .catch(() => undefined);
    void fetchPhyModelsIndex()
      .then((res) => {
        if (alive) setPhy(res.models.map((m) => m.id));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return { dm, phy };
}

export function FormTreeSection({ form, onChange, errors, preserved, isNew }: SectionProps & { isNew: boolean }) {
  const t = useT();
  const { dm, phy } = useLeafSuggestions();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const is20 = isSpec20({ sys_schema_version: form.sysSchemaVersion });
  const loc = (k: string) => t(`systems.external.locator.${k}`, { n: "" }).trim();
  const setRow = (key: string, patch: Partial<TreeValues>) =>
    onChange((prev) => ({ ...prev, tree: patchRow(prev.tree, key, patch) }));

  // El id del nodo arrastra el `node_id` de su hoja sin modelo (si no, la fila quedaría huérfana).
  const setNodeId = (key: string, id: string) =>
    onChange((prev) => {
      const old = prev.tree.find((r) => r.key === key)?.values.id.trim() ?? "";
      return {
        ...prev,
        tree: patchRow(prev.tree, key, { id }),
        external_components:
          old === "" || prev.tree.some((r) => r.key !== key && r.values.id.trim() === old)
            ? prev.external_components
            : prev.external_components.map((r) =>
                r.values.node_id.trim() === old ? { ...r, values: { ...r.values, node_id: id } } : r,
              ),
      };
    });

  // Hoja ejecutable o sin modelo: nunca las dos a la vez en el mismo nodo.
  const setLeaf = (key: string, nodeId: string, value: string) =>
    onChange((prev) => {
      const id = nodeId.trim();
      if (value === EXTERNAL_LEAF) {
        const bound = prev.external_components.some((r) => r.values.node_id.trim() === id);
        return {
          ...prev,
          tree: patchRow(prev.tree, key, { leafKind: "", leafRef: "" }),
          external_components: bound
            ? prev.external_components
            : [
                ...prev.external_components,
                {
                  key: newRowKey("ec"),
                  original: null,
                  values: { ...blankExternalComponentValues(), id: nextExternalId(prev.external_components), node_id: id },
                },
              ],
        };
      }
      return {
        ...prev,
        tree: patchRow(prev.tree, key, { leafKind: value }),
        external_components: id === "" ? prev.external_components : prev.external_components.filter((r) => r.values.node_id.trim() !== id),
      };
    });

  const setExternal = (ecKey: string, patch: Partial<ExternalComponentValues>) =>
    onChange((prev) => ({ ...prev, external_components: patchRow(prev.external_components, ecKey, patch) }));
  const updateExternal = (ecKey: string, fn: (v: ExternalComponentValues) => Partial<ExternalComponentValues>) =>
    onChange((prev) => ({
      ...prev,
      external_components: prev.external_components.map((r) => (r.key === ecKey ? { ...r, values: { ...r.values, ...fn(r.values) } } : r)),
    }));
  const setMagnitude = (ecKey: string, mKey: string, patch: Partial<ExternalMagnitudeValues>) =>
    updateExternal(ecKey, (v) => ({ magnitudes: patchRow(v.magnitudes, mKey, patch) }));

  const kindOptions: SelectOption[] = EXTERNAL_KINDS.map((k) => ({ value: k, label: t(`systems.external.classes.${k}`) }));
  // Hojas sin modelo cuyo `node_id` no es ningún nodo del árbol (p. ej. propuestas o manipuladas): se
  // enseñan aparte con su selector de nodo para que no queden invisibles.
  const treeIds = new Set(form.tree.map((r) => r.values.id.trim()).filter((id) => id !== ""));
  const orphanExternals = is20 ? form.external_components.filter((r) => !treeIds.has(r.values.node_id.trim())) : [];
  const nodeOptions: SelectOption[] = [
    { value: "", label: t("systems.form.fields.noneOption") },
    ...form.tree
      .filter((r) => r.values.id.trim() !== "")
      .map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id })),
  ];

  const renderMagnitude = (ecKey: string, mr: FormRow<ExternalMagnitudeValues>) => {
    const m = mr.values;
    const base = { section: "external_components" as const, rowKey: mr.key, errors };
    const set = (patch: Partial<ExternalMagnitudeValues>) => setMagnitude(ecKey, mr.key, patch);
    return (
      <FieldGrid min={130}>
        <TextField {...base} field="nombre" label={f("nombre")} value={m.nombre} onChange={(x) => set({ nombre: x })} mono required />
        <NumberField {...base} field="valor" label={f("value")} value={m.valor} onChange={(x) => set({ valor: x })} required minWidth={110} />
        <TextField {...base} field="unidad" label={f("unit")} value={m.unidad} onChange={(x) => set({ unidad: x })} mono required minWidth={90} />
        <IntField rowKey={mr.key} field="pagina" label={loc("pagina")} value={m.pagina} onChange={(x) => set({ pagina: x })} errors={errors} />
        <IntField rowKey={mr.key} field="tabla" label={loc("tabla")} value={m.tabla} onChange={(x) => set({ tabla: x })} errors={errors} />
        <TextField {...base} field="figura" label={loc("figura")} value={m.figura} onChange={(x) => set({ figura: x })} minWidth={100} />
        <TextField {...base} field="cita" label={loc("cita")} value={m.cita} onChange={(x) => set({ cita: x })} minWidth={160} />
        <TextField
          {...base}
          field="attachment_id"
          label={loc("attachment")}
          value={m.attachment_id}
          onChange={(x) => set({ attachment_id: x })}
          mono
          minWidth={200}
        />
      </FieldGrid>
    );
  };

  const renderExternal = (ec: FormRow<ExternalComponentValues>) => {
    const v = ec.values;
    const base = { section: "external_components" as const, rowKey: ec.key, errors };
    const params = v.parametros.map((p, i) => ({ key: String(i), p }));
    const setParam = (i: number, patch: Partial<ExternalParamEntry>) =>
      updateExternal(ec.key, (cur) => ({ parametros: cur.parametros.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
    return (
      <div
        style={{ gridColumn: "1 / -1", paddingLeft: 16, borderLeft: "2px solid var(--sys-divider)", display: "flex", flexDirection: "column", gap: 12 }}
      >
        <span style={{ ...FIELD_LABEL_STYLE, fontSize: 13 }}>{t("systems.external.title")}</span>
        <FieldGrid>
          <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setExternal(ec.key, { id: x })} mono required />
          <SelectField
            {...base}
            field="kind"
            label={t("systems.external.kind")}
            value={v.kind}
            options={kindOptions}
            onChange={(x) => setExternal(ec.key, { kind: x })}
            required
          />
          <TextField
            {...base}
            field="referencia"
            label={t("systems.external.reference")}
            value={v.referencia}
            onChange={(x) => setExternal(ec.key, { referencia: x })}
          />
          <TextField
            {...base}
            field="proveedor"
            label={t("systems.external.supplier")}
            value={v.proveedor}
            onChange={(x) => setExternal(ec.key, { proveedor: x })}
          />
          <TextField
            {...base}
            field="descripcion"
            label={f("description")}
            value={v.descripcion}
            onChange={(x) => setExternal(ec.key, { descripcion: x })}
            multiline
            rows={2}
            wide
          />
        </FieldGrid>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={FIELD_LABEL_STYLE}>{t("systems.external.document")}</span>
          <FieldGrid min={140}>
            <TextField
              {...base}
              field="attachment_id"
              label={loc("attachment")}
              value={v.attachment_id}
              onChange={(x) => setExternal(ec.key, { attachment_id: x })}
              mono
              minWidth={260}
            />
            <TextField
              {...base}
              field="research_file"
              label={loc("research_file")}
              value={v.research_file}
              onChange={(x) => setExternal(ec.key, { research_file: x })}
            />
            <TextField {...base} field="cita" label={loc("cita")} value={v.cita} onChange={(x) => setExternal(ec.key, { cita: x })} />
            <IntField rowKey={ec.key} field="pagina" label={loc("pagina")} value={v.pagina} onChange={(x) => setExternal(ec.key, { pagina: x })} errors={errors} />
            <IntField rowKey={ec.key} field="tabla" label={loc("tabla")} value={v.tabla} onChange={(x) => setExternal(ec.key, { tabla: x })} errors={errors} />
            <TextField {...base} field="figura" label={loc("figura")} value={v.figura} onChange={(x) => setExternal(ec.key, { figura: x })} minWidth={100} />
          </FieldGrid>
          <ExternalDocumentControls
            systemName={form.registryName}
            onStored={(info) =>
              updateExternal(ec.key, (cur) => ({
                attachment_id: info.sha256,
                research_file: cur.research_file.trim() === "" && info.nombre ? info.nombre : cur.research_file,
              }))
            }
          />
        </div>
        <RowTable
          nested
          title={t("systems.external.parameters")}
          itemLabel={t("systems.external.parameters").toLowerCase()}
          itemsLabel={t("systems.external.parameters").toLowerCase()}
          rows={params}
          rowLabel={(r) => r.p.clave}
          renderRow={(r) => {
            const i = Number(r.key);
            return (
              <FieldGrid min={150}>
                <TextField
                  section="external_components"
                  rowKey={`${ec.key}p${i}`}
                  field="clave"
                  label={f("nombre")}
                  value={r.p.clave}
                  onChange={(x) => setParam(i, { clave: x })}
                  errors={errors}
                  mono
                />
                <TextField
                  section="external_components"
                  rowKey={`${ec.key}p${i}`}
                  field="valor"
                  label={f("value")}
                  value={paramText(r.p.valor)}
                  onChange={(x) => setParam(i, { valor: paramValue(x, r.p.valor) })}
                  errors={errors}
                  mono
                />
              </FieldGrid>
            );
          }}
          onAdd={() => updateExternal(ec.key, (cur) => ({ parametros: [...cur.parametros, { clave: "", valor: "" }] }))}
          onRemove={(key) => updateExternal(ec.key, (cur) => ({ parametros: cur.parametros.filter((_, j) => j !== Number(key)) }))}
        />
        <RowTable
          nested
          title={t("systems.external.magnitudes")}
          itemLabel={t("systems.external.magnitudes").toLowerCase()}
          itemsLabel={t("systems.external.magnitudes").toLowerCase()}
          rows={v.magnitudes}
          rowLabel={(r) => r.values.nombre}
          renderRow={(mr) => renderMagnitude(ec.key, mr)}
          onAdd={() =>
            updateExternal(ec.key, (cur) => ({
              magnitudes: [...cur.magnitudes, { key: newRowKey(`${ec.key}m`), original: null, values: blankExternalMagnitudeValues() }],
            }))
          }
          onRemove={(mKey) => updateExternal(ec.key, (cur) => ({ magnitudes: cur.magnitudes.filter((r) => r.key !== mKey) }))}
        />
        <PreservedBlock fields={preservedEntries(preserved.external_components[ec.key], ec.original)} />
      </div>
    );
  };

  const levelOptions: SelectOption[] = LEVELS.map((l) => ({ value: l, label: t(`systems.form.fields.levels.${l}`) }));
  const trlOptions: SelectOption[] = [
    { value: "", label: t("systems.form.fields.noneOption") },
    ...Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
  ];

  const renderRow = (row: FormRow<TreeValues>) => {
    const v = row.values;
    const parentOptions: SelectOption[] = [
      { value: "", label: t("systems.form.fields.noneOption") },
      ...form.tree
        .filter((r) => r.key !== row.key && r.values.id.trim() !== "")
        .map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id })),
    ];
    const leafOptions: SelectOption[] = [
      { value: "", label: t("systems.form.fields.leafKinds.none") },
      ...KNOWN_LEAVES.map((k) => ({ value: k, label: t(`systems.form.fields.leafKinds.${k}`) })),
    ];
    if (v.leafKind && !(KNOWN_LEAVES as readonly string[]).includes(v.leafKind)) {
      leafOptions.push({ value: v.leafKind, label: t("systems.form.fields.leafKinds.opaque", { kind: v.leafKind }) });
    }
    // Hoja sin modelo (2.0): sólo en un componente con id, que es lo que liga la fila externa.
    const ext = is20 ? externalRowOf(form, v.id) : undefined;
    if (is20 && v.id.trim() !== "" && (v.nivel === "componente" || ext)) {
      leafOptions.push({ value: EXTERNAL_LEAF, label: t("systems.external.title") });
    }
    const showLeaf = v.nivel === "componente" || v.leafKind !== "" || ext !== undefined;
    const knownLeaf = ext === undefined && (v.leafKind === "domain_model" || v.leafKind === "phy_model");
    const base = { section: "tree" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setNodeId(row.key, x)} mono required />
        <TextField
          {...base}
          field="nombre"
          label={f("nombre")}
          value={v.nombre}
          onChange={(x) => setRow(row.key, { nombre: x })}
          required
        />
        <SelectField
          {...base}
          field="nivel"
          label={f("nivel")}
          value={v.nivel}
          options={levelOptions}
          onChange={(x) => setRow(row.key, { nivel: x })}
          required
        />
        <SelectField
          {...base}
          field="parent_id"
          label={f("parent")}
          value={v.parent_id}
          options={parentOptions}
          onChange={(x) => setRow(row.key, { parent_id: x })}
          mono
        />
        <SelectField
          {...base}
          field="trl"
          label={f("trl")}
          value={v.trl}
          options={trlOptions}
          onChange={(x) => setRow(row.key, { trl: x })}
          minWidth={100}
        />
        {showLeaf ? (
          <SelectField
            {...base}
            field="leafKind"
            label={f("leafKind")}
            value={ext ? EXTERNAL_LEAF : v.leafKind}
            options={leafOptions}
            onChange={(x) => setLeaf(row.key, v.id, x)}
          />
        ) : null}
        {showLeaf && knownLeaf ? (
          <TextField
            {...base}
            field="leafRef"
            label={v.leafKind === "domain_model" ? f("leafRefDomain") : f("leafRefPhy")}
            value={v.leafRef}
            list={v.leafKind === "domain_model" ? DM_LIST_ID : PHY_LIST_ID}
            onChange={(x) => setRow(row.key, { leafRef: x })}
            mono
            required
          />
        ) : null}
        {ext ? renderExternal(ext) : null}
        <PreservedBlock fields={preservedEntries(preserved.tree[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <section aria-labelledby="sys-f-general-title" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 id="sys-f-general-title" style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink-primary)" }}>
          {t("systems.form.generalTitle")}
        </h2>
        <FieldGrid min={240}>
          <TextField
            section="general"
            rowKey={GENERAL_ROW}
            field="registryName"
            label={f("registryName")}
            value={form.registryName}
            onChange={(x) => onChange((prev) => ({ ...prev, registryName: x }))}
            errors={errors}
            disabled={!isNew}
            mono
            required
          />
          <TextField
            section="general"
            rowKey={GENERAL_ROW}
            field="nombre"
            label={f("systemName")}
            value={form.general.nombre}
            onChange={(x) => onChange((prev) => ({ ...prev, general: { ...prev.general, nombre: x } }))}
            errors={errors}
            required
          />
          <TextField
            section="general"
            rowKey={GENERAL_ROW}
            field="descripcion"
            label={f("description")}
            value={form.general.descripcion}
            onChange={(x) => onChange((prev) => ({ ...prev, general: { ...prev.general, descripcion: x } }))}
            errors={errors}
            multiline
            wide
          />
          <PreservedBlock fields={preserved.spec.map((k) => ({ path: k, value: form.specExtras[k] }))} />
        </FieldGrid>
      </section>
      <RowTable
        title={t("systems.form.steps.tree")}
        itemLabel={t("systems.form.items.node")}
        itemsLabel={t("systems.form.items.nodes")}
        rows={form.tree}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            tree: [...prev.tree, { key: newRowKey("t"), original: null, values: blankTreeValues() }],
          }))
        }
        onRemove={(key) =>
          onChange((prev) => {
            const gone = prev.tree.find((r) => r.key === key)?.values.id.trim() ?? "";
            const stillThere = prev.tree.some((r) => r.key !== key && r.values.id.trim() === gone);
            return {
              ...prev,
              tree: prev.tree.filter((r) => r.key !== key),
              // Su hoja sin modelo se va con el nodo (no queda una fila sin nodo que no se ve).
              external_components:
                gone === "" || stillThere
                  ? prev.external_components
                  : prev.external_components.filter((r) => r.values.node_id.trim() !== gone),
            };
          })
        }
      />
      {is20 && orphanExternals.length > 0 ? (
        <RowTable
          title={t("systems.sections.external_components")}
          itemLabel={t("systems.external.title").toLowerCase()}
          itemsLabel={t("systems.sections.external_components").toLowerCase()}
          rows={orphanExternals}
          rowLabel={(r) => r.values.id}
          renderRow={(ec) => (
            <FieldGrid>
              <SelectField
                section="external_components"
                rowKey={ec.key}
                field="node_id"
                label={t("systems.form.ports.node")}
                value={ec.values.node_id}
                options={nodeOptions}
                onChange={(x) => setExternal(ec.key, { node_id: x })}
                errors={errors}
                mono
                required
              />
              {renderExternal(ec)}
            </FieldGrid>
          )}
          onAdd={() =>
            onChange((prev) => ({
              ...prev,
              external_components: [
                ...prev.external_components,
                { key: newRowKey("ec"), original: null, values: { ...blankExternalComponentValues(), id: nextExternalId(prev.external_components) } },
              ],
            }))
          }
          onRemove={(key) => onChange((prev) => ({ ...prev, external_components: prev.external_components.filter((r) => r.key !== key) }))}
        />
      ) : null}
      <datalist id={DM_LIST_ID}>
        {dm.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id={PHY_LIST_ID}>
        {phy.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}
