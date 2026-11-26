"use client";

// Paso 2a del formulario de autoría 2.0 (fase 20, SYS-44; 20-UI-SPEC §S2′; D-415, D-418): la misión es
// un bloque único, no una tabla. Problema, límites, objetivos (ordenados), supuestos, restricciones y la
// cita de su fuente. Si todo está vacío la misión no se publica y G1 avisa; con cualquier contenido,
// «Problema» y «Fuente (cita)» son obligatorios (los marca `shapeErrors`). «Quitar la misión» vacía el
// bloque sin confirmación: es reversible hasta publicar.
//
// Los controles usan siempre la fila `MISSION_ROW`, también sin misión: el primer cambio crea la fila.
// «Quitar» vacía los valores pero conserva la fila con su original, para que volver a escribir recupere
// los campos de `ParamSource` que no se editan (`doi`, `url`, `pagina`…); vacía, `missionOut` no la
// publica en ningún caso.
//
// Si la copia trae `metadatos.mision`, `metadatos.interesados` o `metadatos.conops`, se enseña arriba el
// aviso de texto heredado en solo lectura para copiarlo a mano: el formulario no lo migra ni lo borra
// (D-418). Las secciones de cada paso no llevan tarjeta propia: la pone `AuthoringView` (20-12 pinta una
// tarjeta para la misión y otra para los interesados).

import { useId, useState } from "react";
import { ChevronDown, ChevronRight, Eraser } from "lucide-react";

import { Notice } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import {
  MISSION_ROW,
  blankMissionValues,
  isMissionEmpty,
  type MissionValues,
} from "@/lib/systemsForm";
import { legacyMetadataKeys } from "@/lib/systemsModel";
import type { SystemSpecJson } from "@/lib/systemsTypes";
import {
  FieldGrid,
  FormHint,
  FormListField,
  PreservedBlock,
  SECTION_STACK,
  TextField,
  preservedEntries,
  type SectionProps,
} from "./FormFields";
import { FOCUS_RING, SysButton } from "./ui";

const MONO = "var(--quasar-font-mono)";

export function FormMissionSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const f = (k: string) => t(`systems.form.fields.${k}`);
  const item = (k: string) => t(`systems.form.items.${k}`);
  const uid = useId();
  const [legacyOpen, setLegacyOpen] = useState(false);

  const row = form.mission;
  const v = row?.values ?? blankMissionValues();
  const empty = isMissionEmpty(v);
  const set = (patch: Partial<MissionValues>) =>
    onChange((prev) => ({
      ...prev,
      mission: prev.mission
        ? { ...prev.mission, values: { ...prev.mission.values, ...patch } }
        : { key: MISSION_ROW, original: null, values: { ...blankMissionValues(), ...patch } },
    }));
  const clear = () =>
    onChange((prev) => ({ ...prev, mission: prev.mission ? { ...prev.mission, values: blankMissionValues() } : null }));

  // `metadatos` viaja en `specExtras` (el formulario no lo edita).
  const meta = form.specExtras.metadatos;
  const legacy = legacyMetadataKeys({ sys_schema_version: form.sysSchemaVersion, metadatos: meta } as SystemSpecJson);
  const metaObj = typeof meta === "object" && meta !== null && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
  const legacyId = `${uid}-legacy`;

  const base = { section: "mission" as const, rowKey: MISSION_ROW, errors };
  return (
    <div style={SECTION_STACK}>
      {legacy.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Notice tone="warn">{t("systems.mission.legacy")}</Notice>
          <button
            type="button"
            aria-expanded={legacyOpen}
            aria-controls={legacyId}
            onClick={() => setLegacyOpen((o) => !o)}
            className={`inline-flex items-center hover:underline ${FOCUS_RING}`}
            style={{
              alignSelf: "flex-start",
              gap: 4,
              minHeight: 32,
              padding: "0 4px",
              border: "none",
              borderRadius: 6,
              background: "transparent",
              color: "var(--electric)",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {legacyOpen ? (
              <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
            ) : (
              <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
            )}
            {t("systems.mission.legacyShow", { n: legacy.length })}
          </button>
          {legacyOpen ? (
            <div id={legacyId} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {legacy.map((k) => {
                const value = metaObj[k];
                const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
                return (
                  <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                      {`metadatos.${k}`}
                    </span>
                    <div
                      style={{
                        fontSize: 14,
                        lineHeight: 1.5,
                        color: "var(--ink-primary)",
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {text}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between" style={{ gap: 12, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)" }}>
          {t("systems.mission.title")}
        </h3>
        <SysButton variant="secondary" size="compact" icon={Eraser} onClick={clear} disabled={empty}>
          {t("systems.form.removeMission")}
        </SysButton>
      </div>
      {empty ? <FormHint>{t("systems.form.missionEmpty")}</FormHint> : null}

      <FieldGrid>
        <TextField
          {...base}
          field="problema"
          label={f("problem")}
          value={v.problema}
          onChange={(x) => set({ problema: x })}
          multiline
          wide
          required={!empty}
        />
        <TextField
          {...base}
          field="limites"
          label={f("limits")}
          value={v.limites}
          onChange={(x) => set({ limites: x })}
          multiline
          rows={2}
          wide
        />
        <FormListField
          {...base}
          field="objetivos"
          label={f("objectives")}
          itemLabel={item("objective")}
          items={v.objetivos}
          onChange={(x) => set({ objetivos: x })}
          ordered
          wide
        />
        <FormListField
          {...base}
          field="supuestos"
          label={f("assumptions")}
          itemLabel={item("assumption")}
          items={v.supuestos}
          onChange={(x) => set({ supuestos: x })}
          wide
        />
        <FormListField
          {...base}
          field="restricciones"
          label={f("constraints")}
          itemLabel={item("constraint")}
          items={v.restricciones}
          onChange={(x) => set({ restricciones: x })}
          wide
        />
        <TextField
          {...base}
          field="cita"
          label={f("sourceRequired")}
          value={v.cita}
          onChange={(x) => set({ cita: x })}
          required={!empty}
          wide
        />
        <PreservedBlock fields={preservedEntries(preserved.mission, row?.original ?? null)} />
      </FieldGrid>
    </div>
  );
}
