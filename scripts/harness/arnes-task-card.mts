// arnes-task-card.mts (11-15; 11-UI-SPEC §S6.1–§S6.3, D-184, D-185, D-186, D-188, D-210, D-162;
// ARN-37..40) — harness DURADERO de la tarjeta de tarea asíncrona (`TaskCard`), del aviso de fin
// de tarea (`TaskNotice`) y del reductor puro `applyTaskUpdate`, renderizados en servidor
// (`react-dom/server.renderToStaticMarkup`) SIN DOM ni jsdom.
//
// Qué fija:
//   1. `applyTaskUpdate` ×5 con el mismo `task_id` ⇒ UNA entrada `task` y el último snapshot en el
//      mapa; un `task_id` nuevo añade otra entrada al final (actualización en sitio, D-184).
//   2. Barras de presupuesto: `aria-valuetext` «30 of 60 tool calls»; relleno electric < 80 %,
//      warning ≥ 80 %, ink-dim en estados terminales (D-186).
//   3. Acciones por estado: en curso ⇒ Cancel task + View log (sin Resume task); interrumpida y
//      presupuesto agotado ⇒ Partial report + motivo + Resume task; completada ⇒ sin Resume task.
//   4. Encargo largo ⇒ clamp de 3 líneas + `Show full brief`.
//   5. Variante `iterate` en `waiting`: Iteration, cycle 2 of 5, condición en mono, aviso
//      `waitingNotice` y SÓLO `Stop iteration` (ningún botón «continue», D-210).
//   6. `moved_async_after_s` ⇒ badge «moved to background after 300 s»; `resume_from` ⇒
//      «resumes task …».
//   7. `TaskNotice`: `doneNotice` sin auto_resume; `doneNoticeAuto` con él.
//   8. Cero hex en estilos y cero HTML crudo en el markup.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-task-card.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX: `.mts`
// usa `createElement`. `LocaleProvider` arranca en `en`: las aserciones van sobre el copy inglés.

import { createElement, type ReactElement } from "react";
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
const excerpt = (html: string, n = 400) => html.slice(0, n);

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider } = await import("@/lib/i18n");
const { applyTaskUpdate } = await import("@/lib/agentTasks");
const { TaskCard } = await import("@/components/agent/cockpit/TaskCard");
const { TaskNotice } = await import("@/components/agent/cockpit/TaskNotice");
type TaskSnapshot = import("@/lib/agentTasks").TaskSnapshot;

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const card = (task: TaskSnapshot) => render(createElement(TaskCard, { task, sessionId: "s1" }));

/** Textos visibles de los botones (sin etiquetas internas como los iconos svg). */
function buttons(html: string): string[] {
  const out: string[] = [];
  const re = /<button\b[^>]*>([\s\S]*?)<\/button>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push(m[1].replace(/<[^>]+>/g, "").trim());
  return out;
}

/** Estilo del relleno de la barra cuyo `aria-valuetext` es `valuetext`. */
function fillOf(html: string, valuetext: string): string {
  const i = html.indexOf(`aria-valuetext="${valuetext}"`);
  if (i < 0) return "";
  const rest = html.slice(i);
  const m = rest.match(/<div[^>]*style="([^"]*)"/);
  return m ? m[1] : "";
}

function snap(over: Partial<TaskSnapshot> = {}): TaskSnapshot {
  return {
    task_id: "task_3fa9c1d2e4b5a6f7",
    session_id: "s1",
    agent: "design_copilot",
    kind: "delegation",
    brief: "Explora el frente de Pareto del anillo.",
    mode: "async",
    status: "running",
    created_at: "2026-09-28T10:00:00Z",
    updated_at: "2026-09-28T10:05:00Z",
    max_seconds: 1800,
    max_tool_calls: 60,
    used_seconds: 120,
    used_tool_calls: 30,
    parent_id: null,
    resume_from: null,
    resumed_as: null,
    report: null,
    partial: false,
    reason: null,
    artifacts: [],
    last_activity: { tool: "run_design_study", ts: "2026-09-28T10:04:58Z" },
    moved_async_after_s: null,
    cycle: null,
    ...over,
  };
}

// ── 1 · reductor en sitio ────────────────────────────────────────────────────────────────
{
  type E = { kind: string; id: string };
  let entries: E[] = [{ kind: "text", id: "t1" }];
  let tasks: Record<string, TaskSnapshot> = {};
  for (let i = 1; i <= 5; i++) {
    const r = applyTaskUpdate(entries, tasks, snap({ used_tool_calls: i * 10 }));
    entries = r.entries;
    tasks = r.tasks;
  }
  const taskEntries = entries.filter((e) => e.kind === "task");
  check("1 una sola entrada task tras 5 updates", taskEntries.length === 1, String(taskEntries.length));
  check("1 último snapshot en el mapa", tasks["task_3fa9c1d2e4b5a6f7"]?.used_tool_calls === 50);
  check("1 la entrada va tras el texto", entries.length === 2 && entries[1].kind === "task");
  const r2 = applyTaskUpdate(entries, tasks, snap({ task_id: "task_bbbbbbbbbbbbbbbb" }));
  check("1 id nuevo añade otra al final", r2.entries.length === 3 && r2.entries[2].kind === "task");
  const last = r2.entries[2] as unknown as { taskId: string };
  check("1 la nueva apunta a su task_id", last.taskId === "task_bbbbbbbbbbbbbbbb");
  check("1 el mapa conserva las dos", Object.keys(r2.tasks).length === 2);
  check("1 puro: no muta la entrada", entries.length === 2 && Object.keys(tasks).length === 1);
}

// ── 2 · barras de presupuesto ────────────────────────────────────────────────────────────
{
  const run30 = card(snap({ used_tool_calls: 30 }));
  const f30 = fillOf(run30, "30 of 60 tool calls");
  check("2 aria-valuetext 30 of 60", f30 !== "", excerpt(run30, 1500));
  check("2 30/60 electric", f30.includes("var(--electric)"), f30);
  check("2 role=progressbar", run30.includes('role="progressbar"'));
  const run50 = card(snap({ used_tool_calls: 50 }));
  const f50 = fillOf(run50, "50 of 60 tool calls");
  check("2 50/60 warning", f50.includes("var(--warning)"), f50);
  const done = card(snap({ status: "completed", used_tool_calls: 40, report: "Hecho." }));
  const fd = fillOf(done, "40 of 60 tool calls");
  check("2 completed ink-dim", fd.includes("var(--ink-dim)"), fd);
  check("2 medidor de llamadas", run30.includes("tool calls: 30 / 60"), excerpt(run30, 1500));
  check("2 medidor de tiempo con unidad", run30.includes("time: 120 s / 1800 s"), excerpt(run30, 1500));
}

// ── 3 · acciones por estado ──────────────────────────────────────────────────────────────
{
  const running = buttons(card(snap()));
  check("3 running: Cancel task", running.includes("Cancel task"), running.join(" | "));
  check("3 running: View log", running.includes("View log"), running.join(" | "));
  check("3 running: sin Resume task", !running.includes("Resume task"), running.join(" | "));

  const interrupted = card(snap({ status: "interrupted", partial: true, reason: "interrupted", report: "parcial" }));
  check("3 interrupted: Partial report", interrupted.includes("Partial report"));
  check(
    "3 interrupted: motivo",
    interrupted.includes("Built from the task log: the backend stopped while the task was running."),
    excerpt(interrupted, 2000),
  );
  check("3 interrupted: Resume task", buttons(interrupted).includes("Resume task"), buttons(interrupted).join(" | "));
  check("3 interrupted: sin Cancel task", !buttons(interrupted).includes("Cancel task"));

  const budget = card(snap({ status: "budget_exhausted", partial: true, reason: "tool_calls", used_tool_calls: 60 }));
  check("3 budget: Partial report", budget.includes("Partial report"));
  check("3 budget: motivo", budget.includes("the task used its whole budget"), excerpt(budget, 2000));
  check("3 budget: Resume task", buttons(budget).includes("Resume task"));
  check("3 budget: etiqueta de estado", budget.includes("budget exhausted"));

  const completed = card(snap({ status: "completed", report: "ok" }));
  check("3 completed: sin Resume task", !buttons(completed).includes("Resume task"), buttons(completed).join(" | "));
  check("3 completed: View report", buttons(completed).includes("View report"));

  const resumed = card(snap({ status: "interrupted", partial: true, resumed_as: "task_cccccccccccccccc" }));
  check("3 ya reanudada: sin Resume task", !buttons(resumed).includes("Resume task"));
  check("3 ya reanudada: resumed as", resumed.includes("resumed as task cccccccc"), excerpt(resumed, 2000));
}

// ── 4 · encargo largo con clamp ──────────────────────────────────────────────────────────
{
  const brief = Array.from({ length: 10 }, (_, i) => `Línea ${i + 1} del encargo.`).join("\n");
  const html = card(snap({ brief }));
  check("4 clamp de 3 líneas", html.includes("-webkit-line-clamp:3"), excerpt(html, 2000));
  check("4 Show full brief", buttons(html).includes("Show full brief"), buttons(html).join(" | "));
  const short = card(snap({ brief: "Corto." }));
  check("4 encargo corto sin control", !buttons(short).includes("Show full brief"));
}

// ── 5 · variante iterate en waiting ──────────────────────────────────────────────────────
{
  const html = card(
    snap({
      kind: "iterate",
      status: "waiting",
      cycle: {
        k: 2,
        max: 5,
        stop_condition: "front.feasible_count >= 1",
        stop_met: false,
        cycles: [
          { n: 1, status: "completed", summary: "sin factibles", task_id: "task_dddddddddddddddd" },
          { n: 2, status: "completed", summary: "sigue sin factibles", task_id: "task_eeeeeeeeeeeeeeee" },
        ],
      },
    }),
  );
  check("5 Iteration", html.includes("Iteration"), excerpt(html, 800));
  check("5 cycle 2 of 5", html.includes("cycle 2 of 5"), excerpt(html, 2000));
  check("5 condición tal cual", html.includes("front.feasible_count &gt;= 1"), excerpt(html, 2000));
  check("5 not met", html.includes("not met"));
  check(
    "5 waitingNotice",
    html.includes("Cycle 2 finished and QUO has its summary. Write to QUO to continue, adjust or stop."),
    excerpt(html, 2500),
  );
  const bs = buttons(html);
  check("5 Stop iteration", bs.includes("Stop iteration"), bs.join(" | "));
  check("5 ningún botón continue", !bs.some((b) => /continu/i.test(b)), bs.join(" | "));
  check("5 sin Cancel task", !bs.includes("Cancel task"), bs.join(" | "));
  check("5 lista de ciclos", html.includes("sigue sin factibles") && html.includes("task eeeeeeee"));
  check("5 estado waiting", html.includes("waiting for instructions"));
}

// ── 6 · badges de segundo plano y reanudación ────────────────────────────────────────────
{
  const html = card(snap({ moved_async_after_s: 300, resume_from: "task_ffffffffffffffff" }));
  check("6 moved to background", html.includes("moved to background after 300 s"), excerpt(html, 1500));
  check("6 resumes task", html.includes("resumes task ffffffff"), excerpt(html, 1500));
  check("6 cita task id corto", html.includes("task 3fa9c1d2"), excerpt(html, 800));
  check("6 title con el id completo", html.includes('title="task_3fa9c1d2e4b5a6f7"'));
}

// ── 7 · TaskNotice ───────────────────────────────────────────────────────────────────────
{
  const off = render(
    createElement(TaskNotice, { taskId: "task_3fa9c1d2e4b5a6f7", agent: "researcher", status: "completed", autoResume: false }),
  );
  check(
    "7 doneNotice",
    off.includes("Task 3fa9c1d2 from researcher finished: completed. QUO gets the result with your next message."),
    excerpt(off),
  );
  const on = render(
    createElement(TaskNotice, { taskId: "task_3fa9c1d2e4b5a6f7", agent: "researcher", status: "completed", autoResume: true }),
  );
  check("7 doneNoticeAuto", on.includes("QUO picks it up automatically."), excerpt(on));
  check("7 sin doneNotice con auto", !on.includes("with your next message"));
}

// ── 8 · cero hex y cero HTML crudo ───────────────────────────────────────────────────────
{
  const all = [
    card(snap()),
    render(
      createElement(TaskCard, {
        task: snap({ status: "interrupted", partial: true, report: "**parcial** <b>x</b>" }),
        sessionId: "s1",
        defaultReportOpen: true,
      }),
    ),
    card(snap({ kind: "iterate", status: "waiting", cycle: { k: 1, max: 3, stop_condition: "x", stop_met: true, cycles: [] } })),
    render(createElement(TaskNotice, { taskId: "task_1", agent: "a", status: "failed", autoResume: false })),
  ].join("\n");
  const styles = all.match(/style="[^"]*"/g) ?? [];
  const hex = styles.filter((s) => /#[0-9a-fA-F]{3,8}/.test(s));
  check("8 cero hex en estilos", hex.length === 0, hex.slice(0, 3).join(" | "));
  check("8 informe vía AgentMarkdown", /<strong\b[^>]*>parcial<\/strong>/.test(all), excerpt(all, 200));
  check("8 sin HTML crudo del informe", !all.includes("<b>x</b>"));
  check("8 sin dangerouslySetInnerHTML", !all.includes("dangerouslySetInnerHTML"));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-task-card: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-task-card: OK");
