// arnes-tasks-section.mts (11-25; 11-UI-SPEC §S6.4 y §S7.4, D-187, D-210, C-14, D-162; ARN-41 y
// la bandera de ARN-37) — harness DURADERO de la sección «Tareas y pendientes» del cockpit, la
// franja del drawer, la pill del mini-panel y las utilidades de aviso de `lib/attention.ts`.
// Render SSR (`react-dom/server.renderToStaticMarkup`, SIN DOM ni jsdom).
//
// Qué fija:
//   1. Resumen colapsado: 1 tarea `running` + 2 confirmaciones `pending` ⇒ «running: 1 · pending: 2»
//      con los pendientes en `var(--warning)`; sin nada abierto ⇒ «nothing open» en `--ink-dim`.
//      Expandida: confirmaciones ordenadas por `expires_at`, tareas abiertas, y cada fila con un
//      botón sólo-icono de 32×32 y `aria-label` «Go to card». Vacía ⇒ «No open tasks…».
//   2. Interruptor `auto_resume_on_task_done`: `role="switch"` y `aria-checked="false"` por defecto
//      (sin respuesta del REST cuenta como desactivado), con `autoResume` y `autoResumeHelp`.
//   3. `titleWithPending("Quasar Studio", 3)` = «(3) Quasar Studio»; con 0 sin prefijo; idempotente.
//   4. `shouldNotify(id, now)` ⇒ `false` si ese id se notificó hace menos de 60 s; `notifyAttention`
//      sólo pasa `{title, body, confirmationId}` al puente y respeta el tope; `clearAttention` limpia.
//   5. Pill del mini-panel: 2 pendientes del mismo agente ⇒ «design_copilot · pending: 2»; con 1 no
//      hay pill de recuento (se conserva el copy existente).
//   6. Franja del drawer «pending: 2 · running: 1» + «Go»; nada abierto ⇒ no se pinta.
//   7. `goToCard` hace scroll a la tarjeta y la resalta con el borde electric de la regla 6.
//   8. Cero hex y cero HTML crudo en el markup de la sección.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-tasks-section.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX:
// `.mts` usa `createElement`. `LocaleProvider` arranca en `en`: las aserciones van sobre el inglés.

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
const excerpt = (html: string, n = 700) => html.slice(0, n);
const text = (html: string) => html.replace(/<[^>]+>/g, "");

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider, translate } = await import("@/lib/i18n");
const section = await import("@/components/agent/cockpit/TasksPendingSection");
const { TasksPendingSection, TasksPendingSummary, TasksPendingStrip, openItems } = section;
const attention = await import("@/lib/attention");
const { titleWithPending, shouldNotify, notifyAttention, clearAttention, goToCard } = attention;
const { pendingPill } = await import("@/components/agent/AgentMiniPanel");
type TaskSnapshot = import("@/lib/agentTasks").TaskSnapshot;
type ConfirmationState = import("@/lib/pendingConfirmations").ConfirmationState;

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));

const T0 = Date.parse("2026-09-28T10:00:00Z");
const MIN = 60_000;
const H = 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();

function task(over: Partial<TaskSnapshot> = {}): TaskSnapshot {
  return {
    task_id: "task_3fa9c1d2e4b5a6f7",
    session_id: "s1",
    agent: "researcher",
    kind: "delegation",
    brief: "b",
    mode: "async",
    status: "running",
    created_at: iso(T0),
    updated_at: iso(T0),
    max_seconds: 1800,
    max_tool_calls: 60,
    used_seconds: 0,
    used_tool_calls: 0,
    parent_id: null,
    resume_from: null,
    resumed_as: null,
    report: null,
    partial: false,
    reason: null,
    artifacts: [],
    last_activity: null,
    moved_async_after_s: null,
    cycle: null,
    ...over,
  };
}

function conf(over: Partial<ConfirmationState> = {}): ConfirmationState {
  return {
    id: "c1",
    tool: "run_workspace_command",
    agent: "design_copilot",
    taskId: null,
    mode: "pending",
    createdAt: iso(T0),
    expiresAt: iso(T0 + 2 * H),
    status: "pending",
    ...over,
  };
}

const tasks: Record<string, TaskSnapshot> = {
  task_3fa9c1d2e4b5a6f7: task(),
  task_done: task({ task_id: "task_done", status: "completed" }),
  task_other: task({ task_id: "task_other", session_id: "s2" }),
};
const confirmations: Record<string, ConfirmationState> = {
  late: conf({ id: "late", tool: "cad_script_edit", expiresAt: iso(T0 + 5 * H) }),
  soon: conf({ id: "soon", tool: "domain_model_edit", expiresAt: iso(T0 + 30 * MIN) }),
  gone: conf({ id: "gone", tool: "install_packages", status: "approved" }),
};

// ── 1 · resumen y lista expandida ────────────────────────────────────────────────────────
{
  const items = openItems(tasks, confirmations, "s1");
  check("1 openItems pendientes", items.pending.length === 2, String(items.pending.length));
  check("1 openItems en curso (sin terminales ni otra sesión)", items.running.length === 1, String(items.running.length));
  check("1 orden por caducidad", items.pending[0]?.id === "soon" && items.pending[1]?.id === "late");

  const sum = render(createElement(TasksPendingSummary, { tasks, confirmations, sessionId: "s1" }));
  check("1 resumen texto", text(sum).includes("running: 1 · pending: 2"), excerpt(sum));
  check(
    "1 pendientes en --warning",
    /<span[^>]*style="[^"]*color:var\(--warning\)[^"]*"[^>]*>pending: 2<\/span>/.test(sum),
    excerpt(sum),
  );
  const none = render(createElement(TasksPendingSummary, { tasks: {}, confirmations: {}, sessionId: "s1" }));
  check("1 sin nada abierto", text(none).includes("nothing open"), excerpt(none));
  check("1 sin nada ⇒ --ink-dim", none.includes("var(--ink-dim)"), excerpt(none));
  const onlyRunning = render(
    createElement(TasksPendingSummary, { tasks, confirmations: {}, sessionId: "s1" }),
  );
  check("1 sin pendientes ⇒ sin --warning", !onlyRunning.includes("var(--warning)"), excerpt(onlyRunning));

  const body = render(
    createElement(TasksPendingSection, { tasks, confirmations, sessionId: "s1", now: T0 + 3 * MIN }),
  );
  const iSoon = body.indexOf("domain_model_edit");
  const iLate = body.indexOf("cad_script_edit");
  check("1 expandida: las dos confirmaciones", iSoon >= 0 && iLate >= 0, excerpt(body, 1500));
  check("1 expandida: ordenadas por expires_at", iSoon < iLate, `${iSoon} / ${iLate}`);
  check("1 expandida: sin la aprobada", !body.includes("install_packages"));
  check("1 expandida: caduca en", body.includes("expires in 27 min"), excerpt(body, 1500));
  check("1 expandida: origen", body.includes("from design_copilot"));
  check("1 expandida: tarea abierta citada", body.includes("task 3fa9c1d2"), excerpt(body, 2000));
  check("1 expandida: agente de la tarea", body.includes("researcher"));
  check("1 expandida: estado de la tarea", text(body).includes("running"));
  const goButtons = body.match(/<button\b[^>]*aria-label="Go to card"[^>]*>/g) ?? [];
  check("1 un «Go to card» por fila (2 + 1)", goButtons.length === 3, String(goButtons.length));
  check(
    "1 botones 32×32",
    goButtons.every((b) => /width:32px/.test(b) && /height:32px/.test(b)),
    goButtons.join(" | "),
  );
  const empty = render(
    createElement(TasksPendingSection, { tasks: {}, confirmations: {}, sessionId: "s1", now: T0 }),
  );
  check("1 vacío", empty.includes("No open tasks or confirmations."), excerpt(empty));
}

// ── 2 · interruptor auto_resume_on_task_done ─────────────────────────────────────────────
{
  const body = render(
    createElement(TasksPendingSection, { tasks: {}, confirmations: {}, sessionId: "s1", now: T0 }),
  );
  const sw = body.match(/<button\b[^>]*role="switch"[^>]*>/);
  check("2 role=switch", !!sw, excerpt(body, 1500));
  check("2 aria-checked=false por defecto", !!sw && /aria-checked="false"/.test(sw[0]), sw?.[0]);
  check("2 label", body.includes("Resume QUO automatically when a task finishes"));
  check("2 ayuda", body.includes("Off: you get a notice and QUO sees the result with your next message."));
  const noSession = render(
    createElement(TasksPendingSection, { tasks: {}, confirmations: {}, sessionId: null, now: T0 }),
  );
  check("2 sin chat no hay interruptor", !noSession.includes('role="switch"'));
}

// ── 3 · prefijo del título (C-14) ────────────────────────────────────────────────────────
{
  check("3 prefijo", titleWithPending("Quasar Studio", 3) === "(3) Quasar Studio", titleWithPending("Quasar Studio", 3));
  check("3 sin pendientes", titleWithPending("Quasar Studio", 0) === "Quasar Studio");
  check("3 idempotente", titleWithPending("(2) Quasar Studio", 5) === "(5) Quasar Studio");
  check("3 quita el prefijo al llegar a 0", titleWithPending("(2) Quasar Studio", 0) === "Quasar Studio");
}

// ── 4 · tope de avisos y puente ──────────────────────────────────────────────────────────
{
  check("4 primera vez", shouldNotify("n1", T0) === true);
  check("4 a los 30 s no", shouldNotify("n1", T0 + 30_000) === false);
  check("4 a los 61 s sí", shouldNotify("n1", T0 + 61_000) === true);
  check("4 otro id independiente", shouldNotify("n2", T0 + 30_000) === true);

  // Sin puente (web/dev): no hace nada y no lanza.
  check("4 sin puente devuelve false", notifyAttention({ title: "t", body: "b", confirmationId: "w1" }) === false);

  const sent: unknown[] = [];
  const cleared: unknown[] = [];
  g.window = {
    __quasar__: {
      attention: {
        notify: (p: unknown) => {
          sent.push(p);
          return Promise.resolve({ ok: true });
        },
        clear: (id: unknown) => {
          cleared.push(id);
          return Promise.resolve({ ok: true });
        },
        onClick: () => () => {},
      },
    },
  };
  const title = translate("en", "agent.pending.notifyTitle");
  const body = translate("en", "agent.pending.notifyBody", { tool: "run_workspace_command", time: "1 h 57 min" });
  check("4 copy localizado", title === "QUO is waiting for your approval" && body === "run_workspace_command · expires in 1 h 57 min", `${title} / ${body}`);
  const first = notifyAttention({ title, body, confirmationId: "b1", now: T0 });
  const again = notifyAttention({ title, body, confirmationId: "b1", now: T0 + 10_000 });
  check("4 notifica", first === true && sent.length === 1, JSON.stringify(sent));
  check("4 no repite en el minuto", again === false && sent.length === 1);
  check(
    "4 sólo título, cuerpo e id",
    JSON.stringify(Object.keys((sent[0] ?? {}) as object).sort()) === JSON.stringify(["body", "confirmationId", "title"]),
    JSON.stringify(sent[0]),
  );
  const bad = notifyAttention({ title, body, confirmationId: "../etc/passwd", now: T0 });
  check("4 id inválido no sale", bad === false && sent.length === 1);
  clearAttention("b1");
  check("4 clear al puente", cleared.length === 1 && cleared[0] === "b1", JSON.stringify(cleared));
  check("4 tras clear vuelve a poder avisar", shouldNotify("b1", T0 + 20_000) === true);
  delete g.window;
}

// ── 5 · pill del mini-panel ──────────────────────────────────────────────────────────────
{
  const two = pendingPill({
    a: conf({ id: "a" }),
    b: conf({ id: "b", tool: "cad_script_edit" }),
    c: conf({ id: "c", status: "expired" }),
  });
  check("5 dos pendientes ⇒ pill", two?.agent === "design_copilot" && two?.n === 2, JSON.stringify(two));
  const label = two ? translate("en", "agent.pending.pill", { agent: two.agent, n: two.n }) : "";
  check("5 copy", label === "design_copilot · pending: 2", label);
  const one = pendingPill({ a: conf({ id: "a" }) });
  check("5 una ⇒ copy existente", one === null, JSON.stringify(one));
}

// ── 6 · franja del drawer ────────────────────────────────────────────────────────────────
{
  const strip = render(createElement(TasksPendingStrip, { tasks, confirmations, sessionId: "s1", onGo: () => {} }));
  check("6 franja texto", text(strip).includes("pending: 2 · running: 1"), excerpt(strip));
  check("6 franja pendientes en --warning", /color:var\(--warning\)[^>]*>pending: 2</.test(strip), excerpt(strip));
  check("6 franja alto 32", /height:32px/.test(strip), excerpt(strip));
  check("6 botón Go", /<button\b[^>]*>Go<\/button>/.test(strip), excerpt(strip));
  const nothing = render(createElement(TasksPendingStrip, { tasks: {}, confirmations: {}, sessionId: "s1", onGo: () => {} }));
  check("6 sin nada abierto no se pinta", nothing === "", excerpt(nothing));
}

// ── 7 · Ir a la tarjeta ──────────────────────────────────────────────────────────────────
{
  const calls: string[] = [];
  const style: Record<string, string> = { transition: "", boxShadow: "", borderRadius: "" };
  const el = {
    style,
    dataset: {} as Record<string, string>,
    scrollIntoView: () => calls.push("scroll"),
  };
  const root = {
    querySelector: (sel: string) => {
      calls.push(sel);
      return sel === '[data-confirm-id="soon"]' ? el : null;
    },
  };
  const ok = goToCard(root as unknown as ParentNode, { confirmId: "soon" });
  check("7 encuentra la tarjeta", ok === true, JSON.stringify(calls));
  check("7 hace scroll", calls.includes("scroll"));
  check("7 resalta electric 45 %", style.boxShadow.includes("color-mix(in oklch, var(--electric) 45%, transparent)"), style.boxShadow);
  const ms = Number((style.transition.match(/(\d+)ms/) ?? [])[1]);
  check("7 transición ≤ 300 ms", ms > 0 && ms <= 300, style.transition);
  const miss = goToCard(root as unknown as ParentNode, { taskId: "task_x" });
  check("7 tarea por data-task-card", miss === false && calls.includes('[data-task-card="task_x"]'), JSON.stringify(calls));
  check("7 sin raíz no lanza", goToCard(null, { confirmId: "x" }) === false);
}

// ── 8 · sin hex ni HTML crudo ────────────────────────────────────────────────────────────
{
  const html =
    render(createElement(TasksPendingSection, { tasks, confirmations, sessionId: "s1", now: T0 })) +
    render(createElement(TasksPendingSummary, { tasks, confirmations, sessionId: "s1" })) +
    render(createElement(TasksPendingStrip, { tasks, confirmations, sessionId: "s1", onGo: () => {} }));
  const styles = html.match(/style="[^"]*"/g) ?? [];
  const hex = styles.filter((s) => /#[0-9a-fA-F]{3,8}/.test(s));
  check("8 cero hex en estilos", hex.length === 0, hex.slice(0, 3).join(" | "));
  check("8 sin aria-live", !html.includes("aria-live"));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-tasks-section: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-tasks-section: OK");
