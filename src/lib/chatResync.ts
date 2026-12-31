// Relectura de un chat tras un corte del WebSocket. Funciones PURAS: el store las usa al reconectar
// y el arnés `scripts/harness/agent-reconnect.mts` las prueba sin red ni DOM.
import type { StreamEntry } from "@/components/agent/AgentPage";
import type { AgentEvent } from "@/lib/agent-api";

const USUARIO = "usuario";

type Texto = Extract<StreamEntry, { kind: "text" | "thinking" }>;

function esTexto(e: StreamEntry | undefined, como?: Texto): e is Texto {
  if (!e || (e.kind !== "text" && e.kind !== "thinking") || e.taskId) return false;
  return !como || (e.kind === como.kind && e.agent === como.agent);
}

/** Misma entrada, sin contar los textos a medias (ver `continuan`). */
function iguales(a: StreamEntry, b: StreamEntry): boolean {
  switch (a.kind) {
    case "text":
    case "thinking":
      if (!esTexto(b, a) || a.taskId) return false;
      if (a.content.trim() === b.content.trim()) return true;
      // El backend añade el contexto del CAD al final del mensaje del usuario.
      return a.kind === "text" && a.agent === USUARIO && b.content.startsWith(`${a.content}\n\n`);
    case "tool":
      return (
        b.kind === "tool" && !a.taskId && a.tool === b.tool && a.agent === b.agent &&
        JSON.stringify(a.input) === JSON.stringify(b.input)
      );
    case "hitl":
    case "plan_confirm":
      return (b.kind === "hitl" || b.kind === "plan_confirm") && a.confirmId === b.confirmId;
    case "documents_request":
      return b.kind === "documents_request" && a.request.request_id === b.request.request_id;
    case "transfer":
      return b.kind === "transfer" && a.from === b.from && a.to === b.to;
    case "verdict":
      return b.kind === "verdict" && a.verdict.run_id === b.verdict.run_id;
    default:
      return false; // sólo existen en pantalla: tareas, corridas, avisos y errores
  }
}

/**
 * Mensaje con el que la plataforma abre un turno automático. Se guarda como si fuera del usuario,
 * pero en vivo no se ve: la relectura no puede hacerlo aparecer en su chat.
 */
export function esAvisoInterno(texto: string): boolean {
  return /^\s*<(task_updates|job_updates|auto_mode|project)>/.test(texto);
}

/** Un texto del agente es el principio del otro: el corte lo dejó a medias. */
function continuan(a: StreamEntry, b: StreamEntry | undefined): b is Texto {
  if (!esTexto(a) || a.agent === USUARIO || !esTexto(b, a) || !a.content || !b.content) return false;
  return a.content.startsWith(b.content) || b.content.startsWith(a.content);
}

/**
 * Lo que hay en pantalla (`prev`) más lo que el historial releído (`guardadas`) tiene de más.
 *
 * Nunca quita nada: una entrada que el historial no guarda (tareas, corridas, errores, un mensaje
 * que no llegó a salir) se queda donde estaba. Conserva los objetos y los ids de lo que no cambia,
 * de modo que React no remonta el chat; si no falta nada devuelve `prev` tal cual.
 */
export function fusionarEntradas(prev: StreamEntry[], guardadas: StreamEntry[]): StreamEntry[] {
  const out: StreamEntry[] = [];
  let j = 0;
  // Resto de un texto guardado de una pieza que en pantalla puede seguir en otra entrada (la parte
  // una tarjeta de corrida en medio). `en` es la entrada que lo recibe si nadie más lo cubre.
  let resto: { texto: string; en: number } | null = null;
  const cerrarResto = () => {
    if (resto?.texto.trim()) {
      const e = out[resto.en] as Texto;
      out[resto.en] = { ...e, content: e.content + resto.texto };
    }
    resto = null;
  };

  for (const p of prev) {
    if (resto && esTexto(p, out[resto.en] as Texto) && p.content && resto.texto.startsWith(p.content)) {
      out.push(p);
      resto = { texto: resto.texto.slice(p.content.length), en: out.length - 1 };
      continue;
    }
    let k = j;
    if (!continuan(p, guardadas[j])) while (k < guardadas.length && !iguales(p, guardadas[k])) k++;
    // Sin una igual, un texto a medias puede continuar tras entradas que aquí no se vieron.
    const sigue = k === guardadas.length && esTexto(p) ? guardadas.findIndex((g, i) => i >= j && esTexto(g, p)) : k;
    if (continuan(p, guardadas[sigue])) {
      cerrarResto();
      out.push(...guardadas.slice(j, sigue));
      const g = guardadas[sigue] as Texto;
      j = sigue + 1;
      out.push(p);
      const texto = (p as Texto).content;
      if (g.content.length > texto.length) {
        resto = { texto: g.content.slice(texto.length), en: out.length - 1 };
      } else {
        // En pantalla es una sola entrada y guardada son varias seguidas.
        let cola = texto.slice(g.content.length);
        for (let sig = guardadas[j]; esTexto(sig, p as Texto) && sig.content && cola.startsWith(sig.content); sig = guardadas[j]) {
          cola = cola.slice(sig.content.length);
          j++;
        }
        // Y la última de ellas, a medias.
        const ultima = guardadas[j];
        if (cola && esTexto(ultima, p as Texto) && ultima.content.startsWith(cola)) {
          resto = { texto: ultima.content.slice(cola.length), en: out.length - 1 };
          j++;
        }
      }
      continue;
    }
    if (k === guardadas.length) {
      if (esTexto(p) || (p.kind === "tool" && !p.taskId)) cerrarResto();
      out.push(p);
      continue;
    }
    cerrarResto();
    out.push(...guardadas.slice(j, k));
    const g = guardadas[k];
    j = k + 1;
    // Una tool que en pantalla seguía en curso y ya tiene resultado guardado.
    out.push(
      p.kind === "tool" && p.status === "running" && g.kind === "tool" && g.status !== "running"
        ? { ...g, id: p.id, ts: p.ts }
        : p,
    );
  }
  cerrarResto();
  out.push(...guardadas.slice(j));
  return out.length === prev.length && out.every((e, i) => e === prev[i]) ? prev : out;
}

/** Lo que el historial guarda al cerrar un turno. */
const GUARDADOS = new Set(["text_chunk", "tool_start", "tool_end"]);

function mismoEvento(a: AgentEvent, b: AgentEvent): boolean {
  return (
    a.type === b.type && a.agent === b.agent && a.content === b.content &&
    a.tool === b.tool && a.output === b.output && a.id === b.id
  );
}

/** Lo que hay que saber de una lectura del chat para no repetir lo que llegó mientras tanto. */
export interface Lectura {
  /** Eventos de `live_turn`; `null` si no lo traía. */
  vivos: AgentEvent[] | null;
  /** El turno seguía en curso al leer. */
  turnoVivo: boolean;
  /** Cuándo se pidió (epoch ms). */
  pedido: number;
}

/**
 * Eventos llegados mientras se releía el chat, sin los que ya venían en la lectura.
 *
 * Los del turno propio llevan `turn_seq`: con el turno aún vivo los filtra el reductor, y si la
 * lectura ya lo encontró cerrado, lo trae entero. Los de un turno automático no lo llevan: se
 * descartan los publicados (`ts`) antes de pedir la lectura y, del resto, los que coinciden con el
 * final de `live_turn`.
 */
export function descartarYaVistos(eventos: AgentEvent[], { vivos, turnoVivo, pedido }: Lectura): AgentEvent[] {
  const numerado = (e: AgentEvent) => typeof e.turn_seq === "number";
  const quedan = eventos.filter((e) => {
    if (numerado(e)) return turnoVivo || !GUARDADOS.has(e.type);
    return typeof e.ts !== "number" || e.ts * 1000 >= pedido || (!vivos && !GUARDADOS.has(e.type));
  });
  if (!vivos || quedan.some(numerado)) return quedan;
  for (let n = Math.min(quedan.length, vivos.length); n > 0; n--) {
    const final = vivos.slice(-n);
    if (final.every((e, i) => mismoEvento(e, quedan[i]))) return quedan.slice(n);
  }
  return quedan;
}

/**
 * Espera antes del intento `n` (0, 1, 2…) de reconexión: 1 s, 2 s, 4 s… hasta 10 s, con jitter. El
 * tope es bajo porque el backend es local: reintentar es barato y volver tarde se nota.
 */
export function esperaReconexion(n: number, azar: () => number = Math.random): number {
  return Math.min(10_000, 1000 * 2 ** Math.min(n, 4)) * (0.5 + azar() / 2);
}

/** `exp` del JWT ya pasado (sin verificar la firma: sólo decide si conviene renovarlo antes). */
export function tokenCaducado(token: string, ahoraMs = Date.now()): boolean {
  try {
    const cuerpo = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: unknown };
    return typeof cuerpo.exp === "number" && cuerpo.exp * 1000 <= ahoraMs;
  } catch {
    return false;
  }
}
