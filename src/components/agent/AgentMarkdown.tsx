"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// ── Render de markdown del output del agente (UI-SPEC §Superficie 1) ────────────
// Extraído del bloque inline de AgentView para que el OperationsStream del cockpit
// deje de mostrar texto plano con asteriscos. UN solo componente, dos contextos:
//
//   · AgentView  → dentro de una burbuja --surface-2
//   · OperationsStream → directamente sobre --surface-1 (timeline, sin burbuja)
//
// Por eso NO fija fondo propio: el fondo lo pone el contenedor.
//
// SEGURIDAD (no negociable, T-05.1-11): este componente usa react-markdown +
// remark-gfm y NADA más. Su escape por defecto es la defensa XSS del render del
// output del agente, y esta fase mete adjuntos NO confiables en su contexto
// (D-118): el agente puede reproducir el contenido de un adjunto envenenado
// dentro de su respuesta. Queda PROHIBIDO habilitar HTML crudo por cualquier vía
// —plugins de rehype que lo permitan o inyección directa de HTML sin escapar—.
// Las tasks de esta fase lo verifican con un gate de grep sobre este fichero.
//
// Tokenización (RQ-G-5 / criterio E1): cero hex hardcodeados. Los del bloque
// original quedan migrados a tokens de marca — superficie de burbuja y de bloque
// de código a --surface-2/--surface-3, color del código a --cyan-glow, texto a
// --ink-primary/--ink-muted, y las hairlines a rgba(255,255,255,0.08).

/** Mapa tipográfico del UI-SPEC §Typography — el markdown no introduce tamaños
 *  fuera del contrato (4 tamaños: 12/14/16/20 · 2 pesos: 400/600). */
const BODY: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  fontWeight: 400,
  lineHeight: 1.5,
  color: "var(--ink-primary)",
};

const MONO_CODE: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  fontWeight: 400,
  color: "var(--cyan-glow)",
  borderRadius: "var(--radius-sm)",
};

const HAIRLINE = "rgba(255,255,255,0.08)";

export function AgentMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ children }) => (
          <p className="mb-2 last:mb-0" style={BODY}>
            {children}
          </p>
        ),
        strong: ({ children }) => (
          <strong style={{ fontWeight: 600, color: "var(--ink-primary)" }}>{children}</strong>
        ),
        em: ({ children }) => (
          <em style={{ fontStyle: "italic", color: "var(--ink-muted)" }}>{children}</em>
        ),
        code: ({ children, className }) => {
          const isBlock = className?.includes("language-");
          return isBlock ? (
            // Bloque: --surface-3 + scroll horizontal (el código nunca se trunca).
            <code
              className="block mt-1 mb-2"
              style={{
                ...MONO_CODE,
                background: "var(--surface-3)",
                padding: "8px 12px",
                whiteSpace: "pre",
                overflowX: "auto",
              }}
            >
              {children}
            </code>
          ) : (
            // Inline: mix sobre --surface-0 — legible en burbuja y en timeline.
            <code
              style={{
                ...MONO_CODE,
                background: "color-mix(in oklch, var(--surface-0) 60%, transparent)",
                padding: "2px 4px",
              }}
            >
              {children}
            </code>
          );
        },
        // El <pre> lo aporta el propio <code> de bloque — se deja pasar.
        pre: ({ children }) => <>{children}</>,
        ul: ({ children }) => (
          <ul className="list-disc pl-4 mb-2" style={BODY}>
            {children}
          </ul>
        ),
        ol: ({ children }) => (
          <ol className="list-decimal pl-4 mb-2" style={BODY}>
            {children}
          </ol>
        ),
        li: ({ children }) => <li style={BODY}>{children}</li>,
        // Un h1 del agente NUNCA compite con el título de página → 16/600.
        h1: ({ children }) => (
          <h1
            className="mb-2 mt-2"
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "16px",
              fontWeight: 600,
              lineHeight: 1.15,
              color: "var(--ink-primary)",
            }}
          >
            {children}
          </h1>
        ),
        h2: ({ children }) => (
          <h2 className="mb-1 mt-2" style={{ ...BODY, fontWeight: 600 }}>
            {children}
          </h2>
        ),
        h3: ({ children }) => (
          <h3 className="mb-1 mt-2" style={{ ...BODY, fontWeight: 600 }}>
            {children}
          </h3>
        ),
        table: ({ children }) => (
          <div className="overflow-x-auto mb-2">
            <table
              className="w-full"
              style={{
                borderCollapse: "collapse",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "12px",
                fontWeight: 400,
              }}
            >
              {children}
            </table>
          </div>
        ),
        thead: ({ children }) => <thead>{children}</thead>,
        tbody: ({ children }) => <tbody>{children}</tbody>,
        tr: ({ children }) => <tr style={{ borderBottom: `1px solid ${HAIRLINE}` }}>{children}</tr>,
        th: ({ children }) => (
          <th
            style={{
              padding: "4px 8px",
              textAlign: "left",
              fontWeight: 600,
              color: "var(--ink-muted)",
              background: "var(--surface-3)",
            }}
          >
            {children}
          </th>
        ),
        td: ({ children }) => (
          <td style={{ padding: "4px 8px", color: "var(--ink-primary)" }}>{children}</td>
        ),
        hr: () => <hr style={{ border: "none", borderTop: `1px solid ${HAIRLINE}`, margin: "8px 0" }} />,
        blockquote: ({ children }) => (
          <blockquote
            style={{
              borderLeft: "2px solid color-mix(in oklch, var(--cyan-glow) 40%, transparent)",
              paddingLeft: "12px",
              margin: "8px 0",
              color: "var(--ink-muted)",
              fontStyle: "italic",
            }}
          >
            {children}
          </blockquote>
        ),
      }}
    >
      {children}
    </ReactMarkdown>
  );
}

export default AgentMarkdown;
