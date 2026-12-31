"use client";

import { Fragment, memo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useT } from "@/lib/i18n";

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

// ── Citación de adjunto en la prosa del agente (D-118/D-86) ─────────────────────
// El backend (05.1-06) pega una etiqueta `attachment:<id>` a los bytes de cada
// adjunto y le pide al modelo que la cite. Aquí esa cita deja de ser texto suelto y
// se convierte en el artefacto que es.
//
// El id es `sha256[:12]` (contrato D-118), así que el patrón exige 12 hex EXACTOS y
// el lookahead cierra el borde: una cita malformada —o una tira de hex más larga que
// un id real— se queda como TEXTO PLANO en vez de linkificar un prefijo truncado y
// disfrazarse de artefacto que no existe.
const RE_CITA_ADJUNTO = /attachment:[0-9a-f]{12}(?![0-9a-f])/g;
const PREFIJO_CITA = "attachment:";

/**
 * Tratamiento de enlace de artefacto: mono electric con borde inferior punteado —
 * IDÉNTICO al de `run {id}` (`VerdictCard`, `RejectionBlock`, `HitlCard`), que es lo
 * que pide el UI-SPEC al meter `attachment:{id}` en la lista reservada del accent.
 *
 * Se exporta para que no nazca un cuarto estilo: hoy ese tratamiento vive copiado a
 * mano en esos 3 componentes y NINGUNO lo exporta, así que no había renderizador que
 * reusar. Consolidar los 3 es trabajo del bloque E (registrado en deferred-items).
 */
export function ArtifactCitation({ id }: { id: string }) {
  const t = useT();
  return (
    <span
      title={t("cards.stream.attachmentCited", { id })}
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--electric)",
        borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
      }}
    >
      {PREFIJO_CITA}
      {id}
    </span>
  );
}

/**
 * Convierte las citas `attachment:<id>` de un texto en elementos React.
 *
 * SEGURIDAD (T-05.1-11): opera sobre STRINGS ya parseados por react-markdown y sólo
 * emite `<span>` a partir de lo que casa el patrón; el resto sigue siendo texto React
 * escapado. No construye HTML ni habilita ninguna vía de HTML crudo — un adjunto
 * envenenado que el agente reproduzca no puede estilizarse solo para parecer inocuo.
 * (El literal de la prop de HTML crudo no se escribe ni en los comentarios: los gates
 * de esta fase son greps literales y una mención en prosa los rompe — lección 05.1-04.)
 *
 * Se aplica en los contenedores de PROSA (p/li/td) y deliberadamente NO en `code`:
 * dentro de un bloque de código, `attachment:<id>` es contenido literal, no una cita.
 */
function linkificarCitas(children: ReactNode): ReactNode {
  const trocear = (texto: string, clave: string): ReactNode => {
    const re = new RegExp(RE_CITA_ADJUNTO.source, "g");
    const partes: ReactNode[] = [];
    let ultimo = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(texto)) !== null) {
      if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
      partes.push(
        <ArtifactCitation key={`${clave}-${m.index}`} id={m[0].slice(PREFIJO_CITA.length)} />,
      );
      ultimo = m.index + m[0].length;
    }
    if (partes.length === 0) return texto; // sin citas → el string intacto
    if (ultimo < texto.length) partes.push(texto.slice(ultimo));
    return partes;
  };

  if (typeof children === "string") return trocear(children, "c");
  if (Array.isArray(children)) {
    return children.map((hijo, i) =>
      typeof hijo === "string" ? <Fragment key={`c${i}`}>{trocear(hijo, `c${i}`)}</Fragment> : hijo,
    );
  }
  return children;
}

/** Memoizado: el mismo texto no se vuelve a analizar cuando cambia otra parte del chat. */
export const AgentMarkdown = memo(function AgentMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ children }) => (
          <p className="mb-2 last:mb-0" style={BODY}>
            {linkificarCitas(children)}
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
            //
            // E3 (espaciado): el 4px horizontal está en la escala. El 2px VERTICAL es
            // una excepción tasada aquí, no un valor mágico: el padding vertical de un
            // elemento inline NO expande su caja de línea, así que a 4px el fondo del
            // code invade las líneas de arriba y abajo del párrafo (14px de texto +
            // 8px de padding = 22px dentro de una línea de 21px), y a 0 el fondo va
            // pegado al glifo. El único valor que respeta la escala Y no rompe la prosa
            // del agente sería 0; 2px es el que la lee bien. Se declara en vez de
            // maquillarlo — mismo criterio con el que el UI-SPEC tasa la cabecera de
            // 36px, la pill de 32px y la barra de 4px.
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
        li: ({ children }) => <li style={BODY}>{linkificarCitas(children)}</li>,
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
          <td style={{ padding: "4px 8px", color: "var(--ink-primary)" }}>
            {linkificarCitas(children)}
          </td>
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
});

export default AgentMarkdown;
