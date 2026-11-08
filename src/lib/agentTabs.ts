// ── Pestañas del chat, generadas por los agentes que EXISTEN (fase 16) ──────────────
//
// Antes la cabecera pintaba una pestaña por agente de una lista fija de tres. Con la familia
// de 22 tipos de sub-agente de la fase 16 eso no escala: 22 pestañas permanentes no caben y
// la mayoría estarían vacías en cualquier chat. Ahora:
//
//   - El coordinador (QUO) tiene pestaña siempre: es a quien se le habla.
//   - Un sub-agente tiene pestaña cuando EXISTE en este chat: ha escrito o llamado a una tool
//     en el stream, tiene una tarea delegada, o está ejecutando/esperando ahora mismo.
//   - Un agente que aparece en el stream pero no en la topología (un tipo recién registrado, un
//     backend más nuevo que el frontend) también tiene pestaña: lo que existe se ve.
//   - El resto de agentes REGISTRADOS va al desplegable «Más (n)», para poder abrir su ficha.
//   - El verificador sigue fuera de las pestañas (servicio al que no se le habla, D-78).
//
// Función pura: el mismo cálculo en la cabecera y en los tests.

export interface TabAgent {
  name: string;
  kind: "coordinator" | "sub_agent" | "service";
}

export interface AgentTabsInput {
  /** Agentes registrados (topología), en su orden estable. */
  registered: readonly TabAgent[];
  /** Entradas del stream (sólo se lee `agent`, si la tienen). */
  entries: readonly { kind: string; agent?: string }[];
  /** Agentes con tareas delegadas en este chat. */
  taskAgents: Iterable<string>;
  /** Estado visible por agente. */
  agentStates: Readonly<Record<string, string>>;
  /** Agente por el que se filtra ahora (su pestaña se muestra aunque no tenga actividad). */
  selected?: string | null;
  /** Nombres que no son agentes (usuario, fallbacks). */
  ignore?: ReadonlySet<string>;
}

export interface AgentTabs {
  /** Agentes con pestaña, en orden: registrados primero, luego los descubiertos. */
  tabs: string[];
  /** Registrados sin pestaña (desplegable «Más»). */
  overflow: string[];
  /** Entradas del stream por agente (contador de la pestaña). */
  counts: Record<string, number>;
}

const SIEMPRE_IGNORADOS = new Set(["user", "usuario"]);

export function computeAgentTabs(input: AgentTabsInput): AgentTabs {
  const ignorar = (n: string) => !n || SIEMPRE_IGNORADOS.has(n) || (input.ignore?.has(n) ?? false);
  const servicios = new Set(input.registered.filter((a) => a.kind === "service").map((a) => a.name));

  const counts: Record<string, number> = {};
  const vistos: string[] = []; // orden de aparición en el stream
  for (const e of input.entries) {
    const a = e.agent;
    if (!a || ignorar(a)) continue;
    if (counts[a] === undefined) {
      counts[a] = 0;
      vistos.push(a);
    }
    counts[a] += 1;
  }

  const activos = new Set<string>(vistos);
  for (const a of input.taskAgents) if (!ignorar(a)) activos.add(a);
  for (const [a, st] of Object.entries(input.agentStates)) {
    if (st && st !== "idle" && !ignorar(a)) activos.add(a);
  }
  if (input.selected && !ignorar(input.selected)) activos.add(input.selected);

  const tabs: string[] = [];
  const overflow: string[] = [];
  const registrados = new Set<string>();
  for (const a of input.registered) {
    registrados.add(a.name);
    if (a.kind === "service") continue;
    if (a.kind === "coordinator" || activos.has(a.name)) tabs.push(a.name);
    else overflow.push(a.name);
  }
  // Descubiertos en el stream/tareas sin estar en la topología (orden de aparición).
  const extra = [...vistos, ...[...activos].filter((a) => !vistos.includes(a))];
  for (const a of extra) {
    if (!registrados.has(a) && !servicios.has(a) && !tabs.includes(a)) tabs.push(a);
  }
  return { tabs, overflow, counts };
}
