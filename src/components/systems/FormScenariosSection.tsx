"use client";

// Paso 5 del formulario de autoría 2.0 (fase 20, SYS-44; 20-UI-SPEC §S2′; D-412, D-415): escenarios
// ConOps por filas, con sus actores (interesados vigentes), pasos ordenados (el orden es contenido),
// necesidades que ilustran, estado y la cita de su fuente, obligatoria en los vigentes (la marca
// `shapeErrors`).
//
// Fase 23 (D-466..D-468): `mode_ids` son los hitos de modo del escenario, una lista ORDENADA en la que
// un modo puede repetirse si no es contiguo (Nominal → Espera → Nominal). Se editan por índice
// (añadir al final, subir, bajar y quitar en una posición), nunca con un selector que deduplique. Un
// camino roto entre hitos se puede guardar en borrador (D-468): lo juzga el servidor al revisar.

import { useState, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  blankScenarioValues,
  fieldDomId,
  newRowKey,
  type FormRow,
  type ScenarioValues,
} from "@/lib/systemsForm";
import {
  FIELD_LABEL_STYLE,
  FieldGrid,
  FormHint,
  FormListField,
  MultiNodeField,
  PreservedBlock,
  RowTable,
  SECTION_STACK,
  SelectField,
  TextField,
  patchRow,
  preservedEntries,
  type FieldErrors,
  type SectionProps,
} from "./FormFields";
import { estadoOptions } from "./FormNeedsSection";
import { FOCUS_RING, SysButton } from "./ui";

const MONO = "var(--quasar-font-mono)";
const ICON_BUTTON: CSSProperties = {
  width: 32,
  height: 32,
  flexShrink: 0,
  borderRadius: 8,
  border: "1px solid transparent",
  background: "transparent",
  color: "var(--ink-muted)",
};

/**
 * Hitos de modo ordenados de un escenario (D-466, D-467). Operaciones por índice: las repeticiones
 * sobreviven y la clave de React es la posición (dos hitos pueden tener el mismo id). El id del campo
 * (`fieldDomId("scenarios", rowKey, "mode_ids")`, el de «Ir al campo») lo lleva el selector de añadir.
 */
function WaypointField({
  rowKey,
  value,
  modes,
  errors,
  onChange,
}: {
  rowKey: string;
  value: string[];
  modes: { id: string; nombre: string }[];
  errors: FieldErrors;
  onChange: (v: string[]) => void;
}) {
  const t = useT();
  const w = (k: string) => t(`systems.form.modes.${k}`);
  const [pick, setPick] = useState("");
  const [announce, setAnnounce] = useState("");
  const id = fieldDomId("scenarios", rowKey, "mode_ids");
  const error = errors[id];
  const nameOf = new Map(modes.map((m) => [m.id, m.nombre]));
  const choice = modes.some((m) => m.id === pick) ? pick : "";

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
    setAnnounce(t("systems.form.listMoved", { item: moved, n: from + 1, to: to + 1 }));
  };
  const removeAt = (i: number) => {
    onChange(value.filter((_, j) => j !== i));
    setAnnounce("");
  };
  const add = () => {
    if (choice === "") return;
    onChange([...value, choice]);
    setPick("");
  };

  return (
    <div role="group" aria-labelledby={`${id}-label`} style={{ display: "flex", flexDirection: "column", gap: 6, gridColumn: "1 / -1" }}>
      <span id={`${id}-label`} style={FIELD_LABEL_STYLE}>
        {w("waypoints")}
      </span>
      <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{w("waypointsHint")}</span>
      {value.length > 0 ? (
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          {value.map((mid, i) => {
            const n = i + 1;
            const nombre = nameOf.get(mid);
            return (
              <li key={i} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span aria-hidden style={{ minWidth: 20, textAlign: "right", fontFamily: MONO, fontSize: 12, color: "var(--ink-dim)" }}>
                  {n}
                </span>
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: "4px 10px",
                    borderRadius: 8,
                    border: `1px ${nombre === undefined ? "dashed" : "solid"} var(--sys-control-border)`,
                    background: "var(--surface-2)",
                    fontSize: 13,
                    color: nombre === undefined ? "var(--ink-muted)" : "var(--ink-primary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span style={{ fontFamily: MONO }}>{mid}</span>
                  {nombre ? ` · ${nombre}` : null}
                </span>
                <button
                  type="button"
                  onClick={() => move(i, i - 1)}
                  disabled={i === 0}
                  aria-label={`${w("waypointUp")} (${n})`}
                  title={w("waypointUp")}
                  className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                  style={{ ...ICON_BUTTON, cursor: i === 0 ? "not-allowed" : "pointer", opacity: i === 0 ? 0.4 : 1 }}
                >
                  <ArrowUp size={16} strokeWidth={1.5} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => move(i, i + 1)}
                  disabled={i === value.length - 1}
                  aria-label={`${w("waypointDown")} (${n})`}
                  title={w("waypointDown")}
                  className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                  style={{
                    ...ICON_BUTTON,
                    cursor: i === value.length - 1 ? "not-allowed" : "pointer",
                    opacity: i === value.length - 1 ? 0.4 : 1,
                  }}
                >
                  <ArrowDown size={16} strokeWidth={1.5} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => removeAt(i)}
                  aria-label={`${w("waypointRemove")} (${n})`}
                  title={w("waypointRemove")}
                  className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                  style={{ ...ICON_BUTTON, cursor: "pointer" }}
                >
                  <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <select
          id={id}
          value={choice}
          onChange={(e) => setPick(e.target.value)}
          aria-label={w("waypointAdd")}
          aria-invalid={error ? true : undefined}
          className={FOCUS_RING}
          style={{
            minWidth: 200,
            minHeight: 36,
            padding: "0 10px",
            borderRadius: 8,
            border: `1px solid ${error ? "#F87171" : "var(--sys-control-border)"}`,
            background: "var(--surface-2)",
            color: "var(--ink-primary)",
            fontFamily: MONO,
            fontSize: 14,
          }}
        >
          <option value="">{modes.length === 0 ? w("noModes") : "—"}</option>
          {modes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nombre ? `${m.id} · ${m.nombre}` : m.id}
            </option>
          ))}
        </select>
        <SysButton variant="ghost" size="compact" icon={Plus} onClick={add} disabled={choice === ""}>
          {w("waypointAdd")}
        </SysButton>
      </div>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}

export function FormScenariosSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const setRow = (key: string, patch: Partial<ScenarioValues>) =>
    onChange((prev) => ({ ...prev, scenarios: patchRow(prev.scenarios, key, patch) }));

  const needs = form.needs.map((r) => ({ id: r.values.id, nombre: r.values.texto }));

  const renderRow = (row: FormRow<ScenarioValues>) => {
    const v = row.values;
    const base = { section: "scenarios" as const, rowKey: row.key, errors };
    // Actores: interesados vigentes, más los retirados que ya estén elegidos (para verlos con su nombre).
    const actors = form.stakeholders
      .filter((s) => s.values.estado !== "retirado" || v.actor_ids.includes(s.values.id))
      .map((s) => ({ id: s.values.id, nombre: s.values.nombre }));
    // Modos declarados vigentes, más los retirados que ya sean hito (para verlos con su nombre).
    const modes = form.modes
      .filter((md) => md.values.id.trim() !== "" && (md.values.estado !== "retirado" || v.mode_ids.includes(md.values.id)))
      .map((md) => ({ id: md.values.id, nombre: md.values.nombre }));
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={f("id")}
          value={v.id}
          placeholder="SCN-001"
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
        <MultiNodeField
          {...base}
          field="actor_ids"
          label={f("actors")}
          value={v.actor_ids}
          nodes={actors}
          emptyLabel={f("noneOption")}
          emptyHint={t("systems.form.noStakeholdersYet")}
          onChange={(x) => setRow(row.key, { actor_ids: x })}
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
        <FormListField
          {...base}
          field="pasos"
          label={f("steps")}
          itemLabel={t("systems.form.items.step")}
          items={v.pasos}
          onChange={(x) => setRow(row.key, { pasos: x })}
          ordered
          multiline
          wide
        />
        <WaypointField
          rowKey={row.key}
          value={v.mode_ids}
          modes={modes}
          errors={errors}
          onChange={(x) => setRow(row.key, { mode_ids: x })}
        />
        <TextField
          {...base}
          field="cita"
          label={f("sourceRequired")}
          value={v.cita}
          onChange={(x) => setRow(row.key, { cita: x })}
          required={v.estado !== "retirado"}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.scenarios[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <FormHint>{t("systems.form.agreedHint")}</FormHint>
      <RowTable
        title={t("systems.form.steps.scenarios")}
        itemLabel={t("systems.form.items.scenario")}
        itemsLabel={t("systems.form.items.scenarios")}
        rows={form.scenarios}
        rowLabel={(r) => r.values.id}
        renderRow={renderRow}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            scenarios: [...prev.scenarios, { key: newRowKey("c"), original: null, values: blankScenarioValues() }],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, scenarios: prev.scenarios.filter((r) => r.key !== key) }))}
      />
    </div>
  );
}
