"use client";

// CommandDiff (D-115) — "qué cambió desde la última vez que aprobaste esto".
//
// Es la MITAD del único control que D-117 deja vivo sobre el camino de comandos
// (ADR 0002): aprobar `python script.py` una vez no puede convertirse en aprobar
// todas sus versiones futuras. Sin diff, el segundo diálogo es indistinguible del
// primero y el humano releería 400 líneas — o, lo realista, no releería nada.
//
// El diff YA VIENE CALCULADO del backend (`difflib.unified_diff`, stdlib, 05.1-09).
// Aquí no se calcula nada y no se instala ningún diff-viewer (UI-SPEC §Registry
// Safety): un diff casero es código que puede mentir sobre lo que cambió, y una
// librería de terceros es superficie nueva en el único control que queda.
//
// Se renderiza EXPANDIDO por defecto y como texto React escapado — jamás markdown,
// jamás HTML: un script no puede estilizarse a sí mismo para parecer inocuo.

const DIFF_LABEL = "Cambios desde la última aprobación";

/** Copy verbatim del Copywriting Contract (UI-SPEC §5.5). */
const FIRST_EXECUTION_NOTICE = "Primera ejecución — sin aprobación previa. Todo el contenido es nuevo.";

/**
 * `diff` vacío es AMBIGUO por sí solo: puede ser "primera vez" o "no ha cambiado
 * nada desde que lo aprobaste". Son dos mensajes muy distintos para quien decide,
 * así que el backend añadió `first_execution` (05.1-09) para no tener que adivinar.
 * En tono neutro a propósito: "sin cambios" no es una buena noticia que celebrar en
 * --success, es un dato. El fichero íntegro sigue arriba y sigue habiendo que leerlo.
 */
const NO_CHANGES_NOTICE = "Sin cambios desde tu última aprobación.";

type DiffTone = "add" | "del" | "meta" | "context";

/**
 * Clasifica por PREFIJO de línea, y el orden importa: `--- última aprobación` y
 * `+++ ahora` son las cabeceras de fichero del formato unificado. Si se miraran
 * `+`/`-` primero, la cabecera se pintaría como una línea borrada en rojo y otra
 * añadida en verde — el diálogo estrenaría con dos cambios que nadie hizo.
 */
function toneOf(line: string): DiffTone {
  if (line.startsWith("---") || line.startsWith("+++")) return "meta";
  if (line.startsWith("@@")) return "meta";
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "del";
  return "context";
}

function colorOf(tone: DiffTone): string {
  if (tone === "add") return "var(--success)";
  if (tone === "del") return "var(--error)";
  if (tone === "meta") return "var(--ink-dim)";
  return "var(--ink-muted)";
}

function backgroundOf(tone: DiffTone): string {
  if (tone === "add") return "color-mix(in oklch, var(--success) 8%, transparent)";
  if (tone === "del") return "color-mix(in oklch, var(--error) 8%, transparent)";
  return "transparent";
}

function MonoLabel({ text }: { text: string }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "11px",
        textTransform: "uppercase",
        letterSpacing: "0.12em",
        color: "var(--ink-dim)",
      }}
    >
      {text}
    </span>
  );
}

function Notice({ text, tone }: { text: string; tone: "warning" | "muted" }) {
  return (
    <div
      style={{
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "12px",
        lineHeight: 1.5,
        color: tone === "warning" ? "var(--warning)" : "var(--ink-muted)",
      }}
    >
      {text}
    </div>
  );
}

export interface CommandDiffProps {
  /** `diff_since_last_approval` del payload — unified diff ya calculado, o "". */
  diff: string;
  /** `first_execution` del payload: deshace la ambigüedad de un diff vacío. */
  firstExecution: boolean;
}

export function CommandDiff({ diff, firstExecution }: CommandDiffProps) {
  const lines = diff.length > 0 ? diff.split("\n") : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <MonoLabel text={DIFF_LABEL} />
      {lines.length === 0 ? (
        // Primera ejecución manda sobre "sin cambios": si no consta aprobación previa,
        // NO hay contra qué comparar y el humano tiene que leerse el fichero entero.
        firstExecution ? (
          <Notice text={FIRST_EXECUTION_NOTICE} tone="warning" />
        ) : (
          <Notice text={NO_CHANGES_NOTICE} tone="muted" />
        )
      ) : (
        // Scroll, nunca colapso: el diff nace EXPANDIDO (UI-SPEC §5.5) y el límite de
        // alto sólo existe para que los botones no acaben a tres pantallas de aquí.
        // Con `pre-wrap` nada se esconde a la derecha del viewport (ver FileBlock).
        <div
          style={{
            maxHeight: "30vh",
            overflowY: "auto",
            padding: "10px 12px",
            borderRadius: "var(--radius-sm)",
            background: "var(--surface-3)",
          }}
        >
          {lines.map((line, i) => {
            const tone = toneOf(line);
            return (
              <div
                key={i}
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  lineHeight: 1.5,
                  color: colorOf(tone),
                  background: backgroundOf(tone),
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {/* Una línea vacía colapsaría a 0px y descuadraría la lectura del diff:
                    se le da cuerpo con un espacio duro. No oculta nada — la línea ES
                    vacía. */}
                {line === "" ? " " : line}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default CommandDiff;
