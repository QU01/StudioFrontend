"use client";

// Paso 1 del formulario de autoría (17-12; UI-SPEC §S2; D-333, D-334): datos generales del sistema
// (nombre de registro, nombre y descripción) y árbol de producto por filas. En los componentes, la
// hoja (Modelo de Dominio o modelo Phy) con sugerencias de los registros locales en un `datalist`
// (`nombre@versión` o id); la referencia sigue siendo texto libre y el servidor la comprueba.

import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";
import { listDomainModels } from "@/lib/domainModels";
import { fetchPhyModelsIndex } from "@/lib/phyModels";
import {
  GENERAL_ROW,
  blankTreeValues,
  newRowKey,
  type FormRow,
  type TreeValues,
} from "@/lib/systemsForm";
import {
  FieldGrid,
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

const LEVELS = ["sistema", "subsistema", "componente"] as const;
const KNOWN_LEAVES = ["domain_model", "phy_model"] as const;
const DM_LIST_ID = "sys-f-tree-dm-suggestions";
const PHY_LIST_ID = "sys-f-tree-phy-suggestions";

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
  const setRow = (key: string, patch: Partial<TreeValues>) =>
    onChange((prev) => ({ ...prev, tree: patchRow(prev.tree, key, patch) }));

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
    const showLeaf = v.nivel === "componente" || v.leafKind !== "";
    const knownLeaf = v.leafKind === "domain_model" || v.leafKind === "phy_model";
    const base = { section: "tree" as const, rowKey: row.key, errors };
    return (
      <FieldGrid>
        <TextField {...base} field="id" label={f("id")} value={v.id} onChange={(x) => setRow(row.key, { id: x })} mono required />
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
            value={v.leafKind}
            options={leafOptions}
            onChange={(x) => setRow(row.key, { leafKind: x })}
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
        onRemove={(key) => onChange((prev) => ({ ...prev, tree: prev.tree.filter((r) => r.key !== key) }))}
      />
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
