"use client";

// Paso 5 del formulario de autoría 2.0 (fase 23, SYS-56; D-465..D-468): modos de operación y
// transiciones, junto a los escenarios ConOps (que los recorren como hitos ordenados).
//
// - Modos: id, nombre, estado, «Modo inicial» (exactamente un modo activo debe serlo, D-465: aquí sólo
//   se avisa; lo juzga el servidor con `modo_inicial_faltante` / `modo_inicial_duplicado`), descripción,
//   punto de operación (escalares sin unidad, cada uno marcado como número o texto: número vacío o no
//   finito sale `null`, lo resuelve `systemsForm`) y condiciones con unidad (`NamedQuantity`) con la cita
//   de su fuente.
// - Transiciones: id, modo origen y destino (de los modos declarados), disparador, guarda (texto que no
//   se evalúa) y descripción. El cliente no bloquea un disparador vacío, pero el servidor rechaza una
//   transición activa sin él (`transicion_sin_disparador`): se avisa bajo el campo.
// - Cada control lleva `fieldDomId` con la clave de su fila (o de su subfila en el punto de operación y
//   las magnitudes) para que «Ir al campo» de la revisión llegue al control exacto; los hallazgos del
//   punto de operación o de las magnitudes en conjunto llevan al botón «Añadir» de su subtabla.
// - Todo texto se pinta como texto de React (T-23-20).

import { CircleAlert } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  blankExternalMagnitudeValues,
  blankModePointValues,
  blankModeValues,
  blankTransitionValues,
  fieldDomId,
  newRowKey,
  nextModeId,
  nextTransitionId,
  type ExternalMagnitudeValues,
  type FormRow,
  type ModePointValues,
  type ModeValues,
  type TransitionValues,
} from "@/lib/systemsForm";
import {
  CheckboxField,
  FIELD_LABEL_STYLE,
  FieldGrid,
  FormHint,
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
import { TONES } from "./ui";

export function FormModesSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const m = (k: string) => t(`systems.form.modes.${k}`);
  const loc = (k: string) => t(`systems.external.locator.${k}`, { n: "" }).trim();

  const setMode = (key: string, patch: Partial<ModeValues>) =>
    onChange((prev) => ({ ...prev, modes: patchRow(prev.modes, key, patch) }));
  const updateMode = (key: string, fn: (v: ModeValues) => Partial<ModeValues>) =>
    onChange((prev) => ({
      ...prev,
      modes: prev.modes.map((r) => (r.key === key ? { ...r, values: { ...r.values, ...fn(r.values) } } : r)),
    }));
  const setTransition = (key: string, patch: Partial<TransitionValues>) =>
    onChange((prev) => ({ ...prev, mode_transitions: patchRow(prev.mode_transitions, key, patch) }));

  const modeOptions: SelectOption[] = [
    { value: "", label: f("noneOption") },
    ...form.modes
      .filter((r) => r.values.id.trim() !== "")
      .map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id })),
  ];
  const kindOptions: SelectOption[] = [
    { value: "num", label: m("pointNumeric") },
    { value: "txt", label: m("pointText") },
  ];
  // D-465: exactamente un modo activo inicial. Sólo aviso; el servidor lo juzga al revisar.
  const activeInitials = form.modes.filter((r) => r.values.estado !== "retirado" && r.values.inicial).length;
  const initialWarning = form.modes.length > 0 && activeInitials !== 1;

  const renderPoint = (modeKey: string, pr: FormRow<ModePointValues>) => {
    const p = pr.values;
    const base = { section: "modes" as const, rowKey: pr.key, errors };
    const set = (patch: Partial<ModePointValues>) =>
      updateMode(modeKey, (cur) => ({ punto_operacion: patchRow(cur.punto_operacion, pr.key, patch) }));
    return (
      <FieldGrid min={150}>
        <TextField {...base} field="clave" label={m("pointKey")} value={p.clave} onChange={(x) => set({ clave: x })} mono required />
        <SelectField
          {...base}
          field="numerico"
          label={f("tipo")}
          value={p.numerico ? "num" : "txt"}
          options={kindOptions}
          onChange={(x) => set({ numerico: x === "num" })}
        />
        {p.numerico ? (
          <NumberField {...base} field="valor" label={m("pointValue")} value={p.valor} onChange={(x) => set({ valor: x })} />
        ) : (
          <TextField {...base} field="valor" label={m("pointValue")} value={p.valor} onChange={(x) => set({ valor: x })} />
        )}
      </FieldGrid>
    );
  };

  const renderMagnitude = (modeKey: string, mr: FormRow<ExternalMagnitudeValues>) => {
    const q = mr.values;
    const base = { section: "modes" as const, rowKey: mr.key, errors };
    const set = (patch: Partial<ExternalMagnitudeValues>) =>
      updateMode(modeKey, (cur) => ({ magnitudes: patchRow(cur.magnitudes, mr.key, patch) }));
    return (
      <FieldGrid min={130}>
        <TextField {...base} field="nombre" label={f("nombre")} value={q.nombre} onChange={(x) => set({ nombre: x })} mono required />
        <NumberField {...base} field="valor" label={f("value")} value={q.valor} onChange={(x) => set({ valor: x })} required minWidth={110} />
        <TextField {...base} field="unidad" label={f("unit")} value={q.unidad} onChange={(x) => set({ unidad: x })} mono required minWidth={90} />
        <TextField {...base} field="cita" label={loc("cita")} value={q.cita} onChange={(x) => set({ cita: x })} minWidth={160} />
        <TextField {...base} field="pagina" label={loc("pagina")} value={q.pagina} onChange={(x) => set({ pagina: x })} mono minWidth={90} />
        <TextField {...base} field="tabla" label={loc("tabla")} value={q.tabla} onChange={(x) => set({ tabla: x })} mono minWidth={90} />
        <TextField {...base} field="figura" label={loc("figura")} value={q.figura} onChange={(x) => set({ figura: x })} minWidth={100} />
        <TextField
          {...base}
          field="attachment_id"
          label={loc("attachment")}
          value={q.attachment_id}
          onChange={(x) => set({ attachment_id: x })}
          mono
          minWidth={200}
        />
      </FieldGrid>
    );
  };

  const renderMode = (row: FormRow<ModeValues>) => {
    const v = row.values;
    const base = { section: "modes" as const, rowKey: row.key, errors };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <FieldGrid>
          <TextField {...base} field="id" label={m("cols.id")} value={v.id} placeholder="MOD-001" onChange={(x) => setMode(row.key, { id: x })} mono required />
          <TextField {...base} field="nombre" label={m("cols.nombre")} value={v.nombre} onChange={(x) => setMode(row.key, { nombre: x })} required />
          <SelectField
            {...base}
            field="estado"
            label={m("cols.estado")}
            value={v.estado}
            options={estadoOptions(t)}
            onChange={(x) => setMode(row.key, { estado: x })}
          />
          <CheckboxField {...base} field="inicial" label={m("initialToggle")} checked={v.inicial} onChange={(x) => setMode(row.key, { inicial: x })} />
          <TextField
            {...base}
            field="descripcion"
            label={m("cols.descripcion")}
            value={v.descripcion}
            onChange={(x) => setMode(row.key, { descripcion: x })}
            multiline
            rows={2}
            wide
          />
        </FieldGrid>
        <RowTable
          nested
          title={m("operatingPoint")}
          itemLabel={m("pointKey").toLowerCase()}
          itemsLabel={m("operatingPoint").toLowerCase()}
          rows={v.punto_operacion}
          rowLabel={(r) => r.values.clave}
          renderRow={(pr) => renderPoint(row.key, pr)}
          addId={fieldDomId("modes", row.key, "punto_operacion")}
          onAdd={() =>
            updateMode(row.key, (cur) => ({
              punto_operacion: [...cur.punto_operacion, { key: newRowKey(`${row.key}p`), original: null, values: blankModePointValues() }],
            }))
          }
          onRemove={(pKey) => updateMode(row.key, (cur) => ({ punto_operacion: cur.punto_operacion.filter((r) => r.key !== pKey) }))}
        />
        <RowTable
          nested
          title={m("magnitudes")}
          itemLabel={m("magnitudes").toLowerCase()}
          itemsLabel={m("magnitudes").toLowerCase()}
          rows={v.magnitudes}
          rowLabel={(r) => r.values.nombre}
          renderRow={(mr) => renderMagnitude(row.key, mr)}
          addId={fieldDomId("modes", row.key, "magnitudes")}
          onAdd={() =>
            updateMode(row.key, (cur) => ({
              magnitudes: [...cur.magnitudes, { key: newRowKey(`${row.key}m`), original: null, values: blankExternalMagnitudeValues() }],
            }))
          }
          onRemove={(mKey) => updateMode(row.key, (cur) => ({ magnitudes: cur.magnitudes.filter((r) => r.key !== mKey) }))}
        />
        <FieldGrid>
          <PreservedBlock fields={preservedEntries(preserved.modes[row.key], row.original)} />
        </FieldGrid>
      </div>
    );
  };

  const renderTransition = (row: FormRow<TransitionValues>) => {
    const v = row.values;
    const base = { section: "mode_transitions" as const, rowKey: row.key, errors };
    // Transición activa: sus dos extremos son modos declarados y no retirados.
    const live = (id: string) => form.modes.some((r) => r.values.id === id && r.values.estado !== "retirado");
    const missingTrigger = v.trigger.trim() === "" && live(v.from_mode) && live(v.to_mode);
    return (
      <FieldGrid>
        <TextField
          {...base}
          field="id"
          label={m("cols.id")}
          value={v.id}
          placeholder="TRN-001"
          onChange={(x) => setTransition(row.key, { id: x })}
          mono
          required
        />
        <SelectField
          {...base}
          field="from_mode"
          label={m("cols.from")}
          value={v.from_mode}
          options={modeOptions}
          onChange={(x) => setTransition(row.key, { from_mode: x })}
          mono
          required
        />
        <SelectField
          {...base}
          field="to_mode"
          label={m("cols.to")}
          value={v.to_mode}
          options={modeOptions}
          onChange={(x) => setTransition(row.key, { to_mode: x })}
          mono
          required
        />
        <TextField
          {...base}
          field="trigger"
          label={m("cols.trigger")}
          value={v.trigger}
          onChange={(x) => setTransition(row.key, { trigger: x })}
          required
          hint={missingTrigger ? m("triggerHint") : undefined}
        />
        <TextField
          {...base}
          field="guard"
          label={m("cols.guard")}
          value={v.guard}
          onChange={(x) => setTransition(row.key, { guard: x })}
          mono
          hint={m("guardHint")}
        />
        <TextField
          {...base}
          field="descripcion"
          label={m("cols.descripcion")}
          value={v.descripcion}
          onChange={(x) => setTransition(row.key, { descripcion: x })}
          multiline
          rows={2}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.mode_transitions[row.key], row.original)} />
      </FieldGrid>
    );
  };

  return (
    <div style={SECTION_STACK}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ ...FIELD_LABEL_STYLE, fontSize: 16, color: "var(--ink-primary)" }}>{m("title")}</span>
        <FormHint>{m("initialHint")}</FormHint>
        {initialWarning ? (
          <p
            role="status"
            style={{
              margin: 0,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 10px",
              borderRadius: 8,
              fontSize: 12,
              lineHeight: 1.4,
              color: TONES.warning.emphasis?.text ?? TONES.warning.text,
              background: TONES.warning.emphasis?.bg ?? TONES.warning.chipBg,
              border: `1px solid ${TONES.warning.emphasis?.border ?? TONES.warning.text}`,
            }}
          >
            <CircleAlert size={14} strokeWidth={1.5} aria-hidden />
            {t(activeInitials === 0 ? "systems.rules.modo_inicial_faltante" : "systems.rules.modo_inicial_duplicado")}
          </p>
        ) : null}
      </div>
      <RowTable
        title={m("modes")}
        itemLabel={m("mode")}
        itemsLabel={t("systems.sections.modes").toLowerCase()}
        rows={form.modes}
        rowLabel={(r) => r.values.id}
        renderRow={renderMode}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            modes: [
              ...prev.modes,
              { key: newRowKey("md"), original: null, values: { ...blankModeValues(), id: nextModeId(prev.modes), inicial: prev.modes.length === 0 } },
            ],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, modes: prev.modes.filter((r) => r.key !== key) }))}
      />
      <RowTable
        title={m("transitions")}
        itemLabel={m("transition")}
        itemsLabel={t("systems.sections.mode_transitions").toLowerCase()}
        rows={form.mode_transitions}
        rowLabel={(r) => r.values.id}
        renderRow={renderTransition}
        onAdd={() =>
          onChange((prev) => ({
            ...prev,
            mode_transitions: [
              ...prev.mode_transitions,
              { key: newRowKey("tr"), original: null, values: { ...blankTransitionValues(), id: nextTransitionId(prev.mode_transitions) } },
            ],
          }))
        }
        onRemove={(key) => onChange((prev) => ({ ...prev, mode_transitions: prev.mode_transitions.filter((r) => r.key !== key) }))}
      />
    </div>
  );
}
