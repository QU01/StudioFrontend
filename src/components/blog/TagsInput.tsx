"use client";

import { useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { ARTICLE_LIMITS } from "@/lib/articles";

interface TagsInputProps {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

/**
 * Chips de etiquetas del artículo (10-09). Mismo gesto que SkillsInput del perfil
 * (Enter/coma añaden, Backspace vacío borra la última) pero con las reglas del
 * servidor para tags: minúsculas, 30 caracteres, máximo 10, sin duplicados.
 */
export function TagsInput({ value, onChange, disabled }: TagsInputProps) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const full = value.length >= ARTICLE_LIMITS.tagsMax;

  const commit = (raw: string) => {
    const tag = raw.trim().toLowerCase().slice(0, ARTICLE_LIMITS.tagMaxLen);
    setDraft("");
    if (!tag || full || value.includes(tag)) return;
    onChange([...value, tag]);
  };

  const remove = (index: number) => onChange(value.filter((_, i) => i !== index));

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit(draft);
    } else if (e.key === "Backspace" && draft === "" && value.length > 0) {
      e.preventDefault();
      remove(value.length - 1);
    }
  };

  return (
    <div>
      <div
        className="flex flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1.5 min-h-[40px] transition-colors focus-within:border-[var(--electric)]"
        style={{ background: "var(--surface-0)", border: "1px solid var(--border)", opacity: disabled ? 0.6 : 1 }}
        onClick={(e) => e.currentTarget.querySelector("input")?.focus()}
      >
        {value.map((tag, i) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full pl-2 pr-1 py-0.5 text-[11px] font-medium"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              background: "color-mix(in srgb, var(--electric) 14%, var(--surface-2))",
              color: "var(--ink-primary)",
              border: "1px solid color-mix(in srgb, var(--electric) 35%, transparent)",
            }}
          >
            #{tag}
            <button
              type="button"
              aria-label={`${t("common.delete")} ${tag}`}
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                remove(i);
              }}
              className="rounded-full p-0.5 transition-colors hover:bg-white/10"
              style={{ color: "var(--ink-muted)", background: "none", border: "none", cursor: "pointer" }}
            >
              <X size={10} />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={draft}
          disabled={disabled || full}
          maxLength={ARTICLE_LIMITS.tagMaxLen}
          placeholder={full ? t("blog.editor.tagsFull", { max: ARTICLE_LIMITS.tagsMax }) : value.length === 0 ? t("blog.editor.tagsPlaceholder") : ""}
          onChange={(e) => {
            if (e.target.value.includes(",")) {
              const parts = e.target.value.split(",");
              parts.slice(0, -1).forEach(commit);
              setDraft(parts[parts.length - 1]);
            } else {
              setDraft(e.target.value);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => commit(draft)}
          className="flex-1 min-w-[120px] bg-transparent outline-none text-[12px] placeholder:text-[var(--ink-dim)]"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
        />
      </div>
      <div className="mt-1 flex justify-end text-[10px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}>
        {value.length}/{ARTICLE_LIMITS.tagsMax}
      </div>
    </div>
  );
}
