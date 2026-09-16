"use client";

// SelectorInput (09-15, 09-UI-SPEC §S2.5; D-159 slice base, D-39, CAD-17) — selector CadQuery
// asistido: input mono 13 + desplegable de plantillas + lo que el backend dice que captura.
//
// El frontend NO evalúa selectores: el texto va tal cual al backend (`POST /select`, validado
// por regex y ejecutado en el worker) y aquí sólo se pinta el resultado — `Badge` `{n} caras`
// / `{n} aristas`, `Badge warn` «0 caras — revisa el selector» cuando no captura nada y el
// mensaje de error del backend (texto React escapado, T-09-15) con borde `--error`. Las
// plantillas son la lista fija del UI-SPEC/RESEARCH (`%CIRCLE` antes que `|Z` desnudo, Pitfall
// 2); quien monta el input puede ampliarlas con `x-cad-selectors` del schema si el backend lo
// expone. El botón «Seleccionar en el visor» (picking 3D) es del slice final (09-18) y NO se
// renderiza aquí. Copy por `t` bajo `cad.selector.*` (D-162).

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Badge, inputStyle, labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

/** Plantillas base (UI-SPEC §S2.5 / RESEARCH): por eje, por tipo y encadenadas. */
export const SELECTOR_TEMPLATES: readonly string[] = [
  'faces(">Z")',
  'faces("<Z")',
  'faces("|X")',
  'faces("%PLANE")',
  'edges("%CIRCLE")',
  'edges("|Z")',
  'edges(">Z")',
  'faces(">Z").edges("%CIRCLE")',
];

export interface SelectorInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Plantillas del desplegable (por defecto `SELECTOR_TEMPLATES`). */
  templates?: readonly string[];
  /** Conteo devuelto por el backend para `value`; null mientras no se conoce. */
  count: number | null;
  /** `faces` · `edges` · `vertices` (del backend); null si no aplica. */
  kind: string | null;
  /** Error de sintaxis/evaluación del backend (literal, escapado). */
  error: string | null;
  /** Evaluación en curso. */
  checking?: boolean;
  disabled?: boolean;
  id?: string;
}

export function SelectorInput({
  value,
  onChange,
  templates = SELECTOR_TEMPLATES,
  count,
  kind,
  error,
  checking = false,
  disabled = false,
  id,
}: SelectorInputProps) {
  const t = useT();
  const autoId = useId();
  const inputId = id ?? `${autoId}-selector`;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Cierra el desplegable al hacer click fuera o con Escape (sin dependencias nuevas).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const countLabel =
    count === null
      ? null
      : count === 0
        ? t("cad.selector.none")
        : kind === "faces"
          ? t("cad.selector.faces", { n: count })
          : kind === "edges"
            ? t("cad.selector.edges", { n: count })
            : kind === "vertices"
              ? t("cad.selector.vertices", { n: count })
              : t("cad.selector.matches", { n: count });

  return (
    <div ref={rootRef} className="relative flex flex-col gap-1">
      <label htmlFor={inputId} style={labelStyle}>
        {t("cad.selector.label")}
      </label>
      <div className="flex items-stretch gap-1">
        <input
          id={inputId}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          placeholder={t("cad.selector.placeholder")}
          aria-invalid={error ? true : undefined}
          className="flex-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            ...inputStyle,
            width: undefined,
            border: `1px solid ${error ? "var(--error)" : "rgba(255,255,255,0.10)"}`,
          }}
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          disabled={disabled}
          aria-label={t("cad.selector.templates")}
          title={t("cad.selector.templates")}
          aria-haspopup="listbox"
          aria-expanded={open}
          className="flex h-auto w-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            background: "var(--surface-2)",
            color: "var(--ink-muted)",
            border: "1px solid rgba(255,255,255,0.10)",
          }}
        >
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <ul
          role="listbox"
          aria-label={t("cad.selector.templates")}
          className="absolute left-0 right-0 z-20 mt-1 flex max-h-56 flex-col overflow-auto rounded-lg py-1"
          style={{
            top: "100%",
            background: "var(--surface-2)",
            border: "1px solid rgba(255,255,255,0.10)",
          }}
        >
          {templates.map((tpl) => (
            <li key={tpl} role="option" aria-selected={tpl === value}>
              <button
                type="button"
                onClick={() => {
                  onChange(tpl);
                  setOpen(false);
                }}
                className="flex w-full items-center px-3 py-1.5 text-left transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ring)]"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "13px",
                  color: tpl === value ? "var(--electric)" : "var(--ink-primary)",
                  background: "transparent",
                }}
              >
                {tpl}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-2 flex-wrap">
        {checking ? (
          <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }} aria-busy="true">
            {t("cad.selector.checking")}
          </span>
        ) : countLabel ? (
          <Badge tone={count === 0 ? "warn" : "dim"}>{countLabel}</Badge>
        ) : null}
      </div>
      {error ? (
        <span
          role="alert"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--error)",
            whiteSpace: "pre-wrap",
          }}
        >
          {error}
        </span>
      ) : null}
      <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{t("cad.selector.help")}</span>
    </div>
  );
}

export default SelectorInput;
