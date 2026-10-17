"use client";

// FemNamingPanel — «Nombrar caras y secciones» (etapa Mallado de una malla FEM lista).
//
// El usuario marca varias caras en el visor, les pone un nombre («Brida», «Apoyo trasero») y esa
// selección queda disponible en la etapa Simulación para aplicar un apoyo o una carga de un clic en
// lugar de elegir las caras una por una. Las selecciones viven en el navegador (`femSelections`);
// los cuerpos (secciones de material) se nombran en el formulario de mallado y aquí sólo se listan.

import { useState, type CSSProperties } from "react";
import { Check, Pencil, Target, Trash2 } from "lucide-react";
import { Badge, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { newSelection, type NamedSelection } from "@/lib/femSelections";
import { Section, smallInput } from "./MeshSetupForm";

export interface FemNamingPanelProps {
  selections: NamedSelection[];
  onChange: (next: NamedSelection[]) => void;
  /** Caras marcadas ahora en el visor (borrador de la selección nueva). */
  draftFaces: string[];
  /** ¿Se están marcando caras en el visor? */
  marking: boolean;
  onToggleMarking: () => void;
  /** Resalta una selección guardada en el visor. */
  onHighlight: (faces: string[]) => void;
  bodies: string[];
  /** Alias de visualización de los cuerpos (secciones). */
  aliases: Record<string, string>;
  onAliases: (next: Record<string, string>) => void;
}

const hintStyle: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
const buttonStyle: CSSProperties = { ...smallInput, width: "auto", flexShrink: 0, background: "transparent", cursor: "pointer" };
const iconStyle: CSSProperties = { ...buttonStyle, width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center" };

export function FemNamingPanel({ selections, onChange, draftFaces, marking, onToggleMarking, onHighlight, bodies, aliases, onAliases }: FemNamingPanelProps) {
  const t = useT();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const clean = name.trim();
  const taken = (n: string, except?: string) => selections.some((s) => s.id !== except && s.name.toLowerCase() === n.trim().toLowerCase());
  const canSave = clean.length > 0 && draftFaces.length > 0 && !taken(clean);

  const save = () => {
    if (!canSave) return;
    onChange([...selections, newSelection(clean, draftFaces)]);
    setName("");
    onToggleMarking();
  };

  return (
    <Section title={t("cad.solve.nameTitle")}>
      <span style={hintStyle}>{t("cad.solve.nameHint")}</span>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" style={{ ...buttonStyle, borderColor: marking ? "var(--electric)" : undefined }}
          className="inline-flex items-center gap-1" aria-pressed={marking} onClick={onToggleMarking}>
          {marking ? <Check size={13} /> : <Target size={13} />}
          {t(marking ? "cad.solve.nameStopPick" : "cad.solve.namePick")}
        </button>
        {marking ? <span style={hintStyle}>{t("cad.solve.nameSelected", { n: draftFaces.length })}</span> : null}
      </div>
      {marking ? (
        <div className="flex items-center gap-2">
          <input aria-label={t("cad.solve.namePlaceholder")} placeholder={t("cad.solve.namePlaceholder")} value={name}
            maxLength={60} style={{ ...smallInput, flex: 1, minWidth: 0 }}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
          <button type="button" style={buttonStyle} disabled={!canSave} onClick={save}>{t("cad.solve.nameCreate")}</button>
        </div>
      ) : null}
      {selections.length === 0 ? <span style={hintStyle}>{t("cad.solve.nameNone")}</span> : null}
      {selections.map((s) => (
        <div key={s.id} className="flex items-center gap-2 rounded-lg p-2"
          style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.06)" }}>
          {editing?.id === s.id ? (
            <input aria-label={t("cad.solve.nameRename")} autoFocus value={editing.name} maxLength={60} style={{ ...smallInput, flex: 1, minWidth: 0 }}
              onChange={(e) => setEditing({ id: s.id, name: e.target.value })}
              onBlur={() => {
                if (editing.name.trim() && !taken(editing.name, s.id)) onChange(selections.map((x) => (x.id === s.id ? { ...x, name: editing.name.trim() } : x)));
                setEditing(null);
              }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") (e.target as HTMLInputElement).blur(); }} />
          ) : (
            <button type="button" onClick={() => onHighlight(s.faces)}
              style={{ ...monoStyle, fontSize: "12px", flex: 1, minWidth: 0, textAlign: "left", background: "transparent", border: 0, cursor: "pointer", color: "var(--ink-primary)" }}>
              {s.name} <span style={hintStyle}>· {t("cad.solve.facesCount", { n: s.faces.length })}</span>
            </button>
          )}
          <button type="button" style={iconStyle} title={t("cad.solve.nameRename")} aria-label={t("cad.solve.nameRename")}
            onClick={() => setEditing({ id: s.id, name: s.name })}><Pencil size={13} /></button>
          <button type="button" style={iconStyle} title={t("cad.solve.nameDelete")} aria-label={t("cad.solve.nameDelete")}
            onClick={() => onChange(selections.filter((x) => x.id !== s.id))}><Trash2 size={13} /></button>
        </div>
      ))}
      {bodies.length ? (
        <>
          <span style={{ ...hintStyle, marginTop: 4 }}>{t("cad.solve.nameSections")}</span>
          {bodies.map((b) => (
            <div key={b} className="grid items-center gap-2" style={{ gridTemplateColumns: "auto 1fr" }}>
              <Badge tone="dim">{b}</Badge>
              <input aria-label={t("cad.solve.sectionName", { body: b })} placeholder={t("cad.solve.sectionPlaceholder")}
                value={aliases[b] ?? ""} maxLength={60} style={smallInput}
                onChange={(e) => {
                  const { [b]: _drop, ...rest } = aliases;
                  void _drop;
                  onAliases(e.target.value.trim() ? { ...rest, [b]: e.target.value } : rest);
                }} />
            </div>
          ))}
          <span style={hintStyle}>{t("cad.solve.nameSectionsHint")}</span>
        </>
      ) : null}
    </Section>
  );
}

export default FemNamingPanel;
