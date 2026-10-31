// arnes-task-order.mts (D-184) — harness DURADERO del ORDEN de las tarjetas de tarea al reabrir un
// chat. Antes, `seedTasks` añadía cada tarjeta rehidratada al final de `entries` y el drawer las
// pintaba tras TODOS los mensajes: al abrir un chat con varias tareas, quedaban apiladas al fondo
// y había que subir por encima de ellas para leer la conversación.
//
// Qué fija:
//   1. `seedTasks`: cada tarjeta nueva va justo tras la tool cuya salida cita su `task_id` (la
//      primera: las lecturas posteriores también lo citan), en orden de creación entre las que
//      comparten ancla; la reanudada desde la tarjeta (sin tool) va tras su predecesora; sin
//      ancla, al final. Una tarjeta ya presente no se mueve.
//   2. `applyTaskUpdate` (en vivo) sigue añadiendo al final: el comportamiento vivo no cambia.
//   3. `placeTasksAfterMessages` (drawer): misma regla sobre los mensajes; tool aún corriendo ⇒
//      al final.
//   4. Camino real: `switchSession` del store con `fetch` simulado (historial + registro de
//      tareas) deja las entradas intercaladas, y el drawer (`AgentChatDrawer`, SSR) pinta cada
//      tarjeta entre sus mensajes y no al final.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-task-order.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// ── Stubs (ANTES de importar los módulos del proyecto) ──────────────────────────────────
const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────
const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { seedTasks, applyTaskUpdate, placeTasksAfterMessages } = await import("@/lib/agentTasks");
type TaskSnapshot = import("@/lib/agentTasks").TaskSnapshot;

const A = "task_aaaaaaaaaaaaaaaa";
const B = "task_bbbbbbbbbbbbbbbb";
const C = "task_cccccccccccccccc";
const D = "task_dddddddddddddddd";

function snap(over: Partial<TaskSnapshot> = {}): TaskSnapshot {
  return {
    task_id: A,
    session_id: "s1",
    agent: "researcher",
    kind: "delegation",
    brief: "Investiga el UAV.",
    mode: "async",
    status: "interrupted",
    created_at: "2026-10-20T10:00:00Z",
    updated_at: "2026-10-20T10:05:00Z",
    max_seconds: 1200,
    max_tool_calls: 60,
    used_seconds: 155,
    used_tool_calls: 45,
    parent_id: null,
    resume_from: null,
    resumed_as: null,
    report: null,
    partial: true,
    reason: "interrupted",
    artifacts: [],
    last_activity: null,
    moved_async_after_s: null,
    cycle: null,
    ...over,
  };
}

type E = { kind: string; id: string; output?: string; taskId?: string };
const tool = (id: string, output: string): E => ({ kind: "tool", id, output });
const text = (id: string): E => ({ kind: "text", id });
const ids = (es: readonly { id: string }[]) => es.map((e) => e.id).join(",");

// ── 1 · seedTasks ancla cada tarjeta en su sitio ─────────────────────────────────────────
{
  const entries: E[] = [
    text("u1"),
    tool("t1", JSON.stringify({ task_id: A, status: "running", mode: "async" })),
    tool("t1b", JSON.stringify({ task_id: B, status: "running", mode: "async" })),
    text("a1"),
    text("u2"),
    tool("t2", JSON.stringify({ task_id: C, status: "running" })),
    text("a2"),
    // Lectura POSTERIOR que también cita A: no debe robarle el ancla a t1.
    tool("t3", JSON.stringify({ task_id: A, report: "…" })),
    text("u3"),
    text("a3"),
  ];
  const snapshots = [
    // Desordenadas a propósito: el backend las devuelve más recientes primero.
    snap({ task_id: D, created_at: "2026-10-20T12:00:00Z", resume_from: B }),
    snap({ task_id: C, created_at: "2026-10-20T11:00:00Z" }),
    snap({ task_id: B, created_at: "2026-10-20T10:00:02Z" }),
    snap({ task_id: A, created_at: "2026-10-20T10:00:01Z" }),
    snap({ task_id: "task_eeeeeeeeeeeeeeee", created_at: "2026-10-20T13:00:00Z" }),
    snap({ task_id: "task_ffffffffffffffff", session_id: "otra" }),
  ];
  const r = seedTasks(entries, {}, snapshots, "s1");
  const got = ids(r.entries);
  const want = [
    "u1",
    "t1",
    `task-${A}`,
    "t1b",
    `task-${B}`,
    // Reanudada desde la tarjeta (sin tool que la cite): tras su predecesora.
    `task-${D}`,
    "a1",
    "u2",
    "t2",
    `task-${C}`,
    "a2",
    "t3",
    "u3",
    "a3",
    // Sin ancla: al final, como antes.
    "task-task_eeeeeeeeeeeeeeee",
  ].join(",");
  check("1 tarjetas intercaladas en orden cronológico", got === want, `\n    got  ${got}\n    want ${want}`);
  check("1 la tarea de otra sesión no entra", !got.includes("ffff"));
  check("1 mapa con las 5 tareas del chat", Object.keys(r.tasks).length === 5);
  check("1 no muta la entrada", entries.length === 10);

  // Re-sincronizar (reconexión) no duplica ni mueve: actualiza el mapa en sitio.
  const again = seedTasks(r.entries, r.tasks, [snap({ task_id: A, status: "completed" })], "s1");
  check("1 resync sin duplicar ni mover", ids(again.entries) === got, ids(again.entries));
  check("1 resync actualiza el snapshot", again.tasks[A].status === "completed");

  // Dos tarjetas lanzadas por la MISMA tool: tras ella, por orden de creación.
  const shared = seedTasks(
    [text("u"), tool("t", `${A} ${B}`), text("a")],
    {},
    [snap({ task_id: B, created_at: "2026-10-20T10:00:02Z" }), snap({ task_id: A })],
    "s1",
  );
  check(
    "1 misma ancla ⇒ orden de creación",
    ids(shared.entries) === `u,t,task-${A},task-${B},a`,
    ids(shared.entries),
  );
}

// ── 2 · en vivo nada cambia: applyTaskUpdate añade al final ─────────────────────────────
{
  const entries: E[] = [text("u1"), tool("t1", JSON.stringify({ task_id: A })), text("a1")];
  const r = applyTaskUpdate(entries, {}, snap({ task_id: A, status: "running" }));
  check("2 applyTaskUpdate sigue añadiendo al final", ids(r.entries) === `u1,t1,a1,task-${A}`, ids(r.entries));
}

// ── 3 · drawer: placeTasksAfterMessages ─────────────────────────────────────────────────
{
  const messages = [
    { id: "m1" },
    { id: "m2", toolCalls: [{ output: JSON.stringify({ task_id: A }) }, { output: "otra cosa" }] },
    { id: "m3" },
    { id: "m4", toolCalls: [{ output: JSON.stringify({ task_id: C }) }, { output: JSON.stringify({ task_id: A }) }] },
    { id: "streaming", toolCalls: [{ output: "" }] },
  ];
  const tasks = [
    snap({ task_id: C, created_at: "2026-10-20T11:00:00Z" }),
    snap({ task_id: D, created_at: "2026-10-20T12:00:00Z", resume_from: A }),
    snap({ task_id: A }),
    // Tool aún corriendo (salida vacía): al final, donde está el usuario.
    snap({ task_id: B, created_at: "2026-10-20T13:00:00Z", status: "running" }),
  ];
  const m = placeTasksAfterMessages(messages, tasks);
  const of = (k: string | null) => (m.get(k) ?? []).map((t) => t.task_id).join(",");
  check("3 A y su reanudada D tras m2", of("m2") === `${A},${D}`, of("m2"));
  check("3 C tras m4 (A también citada ahí, pero antes en m2)", of("m4") === C, of("m4"));
  check("3 B en curso al final", of(null) === B, of(null));
  check("3 nada tras m1/m3", of("m1") === "" && of("m3") === "");
}

// ── 4 · camino real: switchSession + drawer ─────────────────────────────────────────────
{
  const history = {
    id: "s1",
    title: "UAV",
    entries: [
      { type: "text_chunk", agent: "user", content: "Diseña el drone ALFA" },
      { type: "tool_start", agent: "quo", tool: "delegate_task", input: { agent: "researcher" } },
      {
        type: "tool_end",
        agent: "quo",
        tool: "delegate_task",
        output: JSON.stringify({ task_id: A, agent: "researcher", status: "running", mode: "async" }),
      },
      { type: "text_chunk", agent: "quo", content: "Lancé la investigación BETA." },
      { type: "text_chunk", agent: "user", content: "Sigue sin los PDF GAMMA" },
      { type: "tool_start", agent: "quo", tool: "delegate_task", input: { agent: "design_copilot" } },
      {
        type: "tool_end",
        agent: "quo",
        tool: "delegate_task",
        output: JSON.stringify({ task_id: C, agent: "design_copilot", status: "running", mode: "async" }),
      },
      { type: "text_chunk", agent: "quo", content: "Continúo el diseño DELTA." },
      { type: "text_chunk", agent: "user", content: "Último mensaje EPSILON" },
      { type: "text_chunk", agent: "quo", content: "Respuesta final ZETA." },
    ],
  };
  const tareas = [
    snap({ task_id: C, agent: "design_copilot", brief: "Brief de la tarea CCC", created_at: "2026-10-20T11:00:00Z" }),
    snap({ task_id: A, agent: "researcher", brief: "Brief de la tarea AAA" }),
  ];
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  g.fetch = async (input: unknown) => {
    const url = String(input);
    if (/\/api\/agent\/sessions\/s1\/tasks\?/.test(url)) return json({ tasks: tareas });
    if (/\/api\/agent\/sessions\/s1$/.test(url)) return json(history);
    return json({});
  };

  const { useAgentStream } = await import("@/stores/agentStream");
  await useAgentStream.getState().switchSession("s1");
  // `sincronizarTareas` y las reconciliaciones van por promesa: dejar que se asienten.
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));

  const st = useAgentStream.getState();
  const kinds = st.entries.map((e) => (e.kind === "task" ? `task:${e.taskId.slice(5, 8)}` : e.kind)).join(",");
  const iA = st.entries.findIndex((e) => e.kind === "task" && e.taskId === A);
  const iC = st.entries.findIndex((e) => e.kind === "task" && e.taskId === C);
  const iEpsilon = st.entries.findIndex((e) => e.kind === "text" && e.content.includes("EPSILON"));
  const iDelta = st.entries.findIndex((e) => e.kind === "text" && e.content.includes("DELTA"));
  const iGamma = st.entries.findIndex((e) => e.kind === "text" && e.content.includes("GAMMA"));
  check("4 store: las dos tarjetas sembradas", iA >= 0 && iC >= 0, kinds);
  check("4 store: A antes del segundo turno del usuario", iA >= 0 && iA < iGamma, kinds);
  check("4 store: C antes de su texto y del último turno", iC >= 0 && iC < iDelta && iC < iEpsilon, kinds);

  const { LocaleProvider } = await import("@/lib/i18n");
  const { AgentChatDrawer } = await import("@/components/agent/AgentView");
  const html = renderToStaticMarkup(createElement(LocaleProvider, null, createElement(AgentChatDrawer, {})));
  const pos = (s: string) => html.indexOf(s);
  const p = {
    alfa: pos("ALFA"),
    aaa: pos("Brief de la tarea AAA"),
    gamma: pos("GAMMA"),
    ccc: pos("Brief de la tarea CCC"),
    epsilon: pos("EPSILON"),
    zeta: pos("ZETA"),
  };
  const all = Object.values(p).every((x) => x >= 0);
  check("4 drawer: todo presente", all, JSON.stringify(p));
  check(
    "4 drawer: tarjetas intercaladas, no al final",
    all && p.alfa < p.aaa && p.aaa < p.gamma && p.gamma < p.ccc && p.ccc < p.epsilon && p.epsilon < p.zeta,
    JSON.stringify(p),
  );
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-task-order: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-task-order: OK");
process.exit(0);
