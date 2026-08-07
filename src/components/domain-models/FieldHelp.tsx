"use client";

// Dos primitivas de ayuda en línea para el editor de Modelos de Dominio.
// Sin dependencias nuevas, token-clean, tipografía por tokens (--text-*) y nunca
// px inline salvo el tamaño del glifo lucide (que es una prop numérica, no CSS).

import { Info } from "lucide-react";

/** Párrafo explicativo bajo la cabecera de una `Section`. */
export function SectionHelp({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="text-[length:var(--text-sm)]"
      style={{
        fontFamily: "var(--quasar-font-sans)",
        color: "var(--ink-muted)",
        lineHeight: 1.5,
      }}
    >
      {children}
    </p>
  );
}

/** Glifo de ayuda para colocar junto a la etiqueta de un input concreto. */
export function FieldHelp({ text }: { text: string }) {
  return (
    <span
      className="inline-flex items-center align-middle"
      style={{ color: "var(--ink-dim)" }}
      title={text}
      aria-label={text}
      role="note"
    >
      <Info size={13} />
    </span>
  );
}
