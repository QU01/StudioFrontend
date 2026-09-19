"use client";

import { useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { PROFILE_LIMITS } from "@/lib/profile";

interface SkillsInputProps {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

/**
 * Entrada de chips para las skills del perfil: Enter o coma añaden, Backspace
 * con el campo vacío borra la última. Deduplica sin distinguir mayúsculas y
 * respeta los límites del backend (30 skills, 40 caracteres cada una).
 */
export function SkillsInput({ value, onChange, disabled }: SkillsInputProps) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const full = value.length >= PROFILE_LIMITS.skillsMax;

  const commit = (raw: string) => {
    const skill = raw.trim().slice(0, PROFILE_LIMITS.skillMaxLen);
    if (!skill) return;
    const exists = value.some((s) => s.toLowerCase() === skill.toLowerCase());
    if (exists || full) {
      setDraft("");
      return;
    }
    onChange([...value, skill]);
    setDraft("");
  };

  const remove = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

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
        className="flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 min-h-[46px] transition-colors focus-within:border-[var(--electric)]"
        style={{
          background: "var(--surface-0)",
          border: "1px solid var(--border)",
          opacity: disabled ? 0.6 : 1,
        }}
        onClick={(e) => {
          const input = e.currentTarget.querySelector("input");
          input?.focus();
        }}
      >
        {value.map((skill, i) => (
          <span
            key={`${skill}-${i}`}
            className="inline-flex items-center gap-1 rounded-full pl-2.5 pr-1.5 py-0.5 text-[12px] font-medium"
            style={{
              fontFamily: "var(--quasar-font-sans)",
              background: "color-mix(in srgb, var(--electric) 14%, var(--surface-2))",
              color: "var(--ink-primary)",
              border: "1px solid color-mix(in srgb, var(--electric) 35%, transparent)",
            }}
          >
            {skill}
            <button
              type="button"
              aria-label={`${t("common.delete")} ${skill}`}
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                remove(i);
              }}
              className="rounded-full p-0.5 transition-colors hover:bg-white/10"
              style={{ color: "var(--ink-muted)", background: "none", border: "none", cursor: "pointer" }}
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={draft}
          disabled={disabled || full}
          maxLength={PROFILE_LIMITS.skillMaxLen}
          placeholder={
            full
              ? t("profile.fields.skillsFull", { max: PROFILE_LIMITS.skillsMax })
              : value.length === 0
                ? t("profile.fields.skillsPlaceholder")
                : ""
          }
          onChange={(e) => {
            // Una coma pegada en medio del texto también separa.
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
          className="flex-1 min-w-[140px] bg-transparent outline-none text-[13px] placeholder:text-[var(--ink-dim)]"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
        />
      </div>
      <div
        className="mt-1.5 flex justify-between text-[11px]"
        style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
      >
        <span>{t("profile.fields.skillsHelp", { max: PROFILE_LIMITS.skillsMax })}</span>
        <span>
          {value.length}/{PROFILE_LIMITS.skillsMax}
        </span>
      </div>
    </div>
  );
}
