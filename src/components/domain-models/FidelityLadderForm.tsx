"use client";

// FidelityLadderForm (02-UI-SPEC §Screen 2). Escalera de fidelidad ordenada
// barato→caro (L2-2): filas nombre / costo (barato|caro) / descripción. El backend
// exige ≥1 nivel 'barato' — el gate de validación lo hace visible en el ValidationPanel.
// Tipografía por tokens, sin px inline.

import { Plus, Trash2 } from "lucide-react";
import type { FidelityLevel } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import { FieldHelp } from "./FieldHelp";

interface FidelityLadderFormProps {
  levels: FidelityLevel[];
  onChange: (next: FidelityLevel[]) => void;
}

const inputStyle: React.CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--border)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-sans)",
};

export function FidelityLadderForm({ levels, onChange }: FidelityLadderFormProps) {
  const t = useT();
  function update(idx: number, patch: Partial<FidelityLevel>) {
    onChange(levels.map((lv, i) => (i === idx ? { ...lv, ...patch } : lv)));
  }
  function remove(idx: number) {
    onChange(levels.filter((_, i) => i !== idx));
  }
  function add() {
    onChange([...levels, { nombre: "", costo: "caro", descripcion: "" }]);
  }

  return (
    <div className="flex flex-col gap-2">
      {levels.map((lv, idx) => (
        <div
          key={idx}
          className="flex items-start gap-2 rounded-lg p-3"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                value={lv.nombre}
                onChange={(e) => update(idx, { nombre: e.target.value })}
                placeholder={t("domainModels.editor.sections.ladder.namePlaceholder")}
                className="flex-1 min-w-0 rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
                style={{ ...inputStyle, fontFamily: "var(--quasar-font-mono)" }}
              />
              <select
                value={lv.costo}
                onChange={(e) =>
                  update(idx, { costo: e.target.value as FidelityLevel["costo"] })
                }
                className="rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                style={{ ...inputStyle, fontFamily: "var(--quasar-font-mono)" }}
              >
                <option value="barato">barato</option>
                <option value="caro">caro</option>
              </select>
              <FieldHelp text={t("domainModels.editor.sections.ladder.costHelp")} />
            </div>
            <input
              value={lv.descripcion ?? ""}
              onChange={(e) => update(idx, { descripcion: e.target.value })}
              placeholder={t("domainModels.editor.sections.ladder.descriptionPlaceholder")}
              className="w-full rounded px-2 py-1 text-[length:var(--text-sm)] focus:outline-none"
              style={{ ...inputStyle, color: "var(--ink-muted)" }}
            />
          </div>
          <button
            type="button"
            onClick={() => remove(idx)}
            aria-label={t("domainModels.editor.sections.ladder.removeLabel")}
            className="mt-1 shrink-0 rounded p-1 transition-colors"
            style={{ color: "var(--ink-dim)" }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="inline-flex items-center gap-1.5 self-start text-[length:var(--text-sm)] font-medium transition-colors"
        style={{ color: "var(--electric)" }}
      >
        <Plus size={14} /> {t("domainModels.editor.sections.ladder.add")}
      </button>
    </div>
  );
}
