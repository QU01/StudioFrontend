// arnes-pending-confirm.mts (11-22; 11-UI-SPEC §S7.1–§S7.3, D-187, D-115, C-12, C-15, C-16, D-162;
// ARN-41) — harness DURADERO de las confirmaciones persistentes: utilidades puras de
// `lib/pendingConfirmations.ts` (reconciliación por `confirmation_id`, cuenta atrás con reloj
// inyectado) y render SSR (`react-dom/server.renderToStaticMarkup`, SIN DOM ni jsdom) de
// `PendingConfirmCard` y de los estados terminales nuevos de `HitlCard`.
//
// Qué fija:
//   1. `reconcileConfirmations(entries, registry)`: entrada `hitl` con id `pending` en el registro
//      ⇒ viva; `expired` ⇒ `expired`; `denied` ⇒ `rejected`; sin registro ⇒ sigue `legacy`; el
//      `plan_confirm` aprobado pasa a `confirmed`; una `pending` del registro sin entrada se añade;
//      una decisión local no retrocede a `pending`; pura (no muta).
//   2. `formatRemaining` (`2 h 5 min`, `42 s`, `7 min`), `remainingTone` (dim > 1 h, warn ≤ 1 h,
//      err < 5 min) y `refreshIntervalMs` (60 000 / 15 000 / 1 000) por tramo.
//   3. `PendingConfirmCard` viva en modo `pending`: origen con tarea, «waiting for», «expires in»,
//      `title` con la fecha absoluta y la nota `nonBlocking`; en `foreground` sin la nota; tono
//      por tramo con el reloj inyectado.
//   4. `HitlCard` `expired`: «Expired without an answer» + detalle, sin «Rejected» y con otro
//      color que `denied`; `legacy`: «Confirmation from an earlier session», ningún botón.
//      `approved` en modo `pending`: «Approved — QUO continues with the result once it finishes.».
//   5. `offline` ⇒ botones de la tarjeta viva `disabled` + aviso; la tarjeta no se colapsa.
//   6. Sin `aria-live` en la cuenta atrás; cero hex en los estilos del marco.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-pending-confirm.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX:
// `.mts` usa `createElement`. `LocaleProvider` arranca en `en`: las aserciones van sobre el inglés.

import { createElement, type ReactElement, type ReactNode } from "react";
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
const excerpt = (html: string, n = 600) => html.slice(0, n);

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider } = await import("@/lib/i18n");
const pc = await import("@/lib/pendingConfirmations");
const { reconcileConfirmations, formatRemaining, remainingTone, refreshIntervalMs, applyConfirmationUpdate } = pc;
const { PendingConfirmCard } = await import("@/components/agent/cockpit/PendingConfirmCard");
const { HitlCard } = await import("@/components/agent/cockpit/HitlCard");
type ConfirmationSnapshot = import("@/lib/pendingConfirmations").ConfirmationSnapshot;
type ConfirmationState = import("@/lib/pendingConfirmations").ConfirmationState;
type ConfirmStreamEntry = import("@/lib/pendingConfirmations").ConfirmStreamEntry;

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));

/** Textos visibles de los botones y si están deshabilitados. */
function buttons(html: string): { text: string; disabled: boolean }[] {
  const out: { text: string; disabled: boolean }[] = [];
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    out.push({ text: m[2].replace(/<[^>]+>/g, "").trim(), disabled: /\bdisabled=""/.test(m[1]) });
  }
  return out;
}

/** Tono y estilo del bloque «expires in» (marcado con `data-remaining-tone`). */
function remainingStyle(html: string): { tone: string; style: string } {
  const m = html.match(/<span[^>]*data-remaining-tone="(\w+)"[^>]*style="([^"]*)"/);
  return m ? { tone: m[1], style: m[2] } : { tone: "", style: "" };
}

const T0 = Date.parse("2026-09-28T10:00:00Z");
const MIN = 60_000;
const H = 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();

function snap(over: Partial<ConfirmationSnapshot> = {}): ConfirmationSnapshot {
  return {
    confirmation_id: "c1",
    session_id: "s1",
    tool: "run_workspace_command",
    agent: "design_copilot",
    task_id: "task_3fa9c1d2e4b5a6f7",
    args_summary: "",
    hint: "python x.py",
    payload: { command: ["python", "x.py"], cwd: "/w", files: [] },
    mode: "pending",
    created_at: iso(T0),
    expires_at: iso(T0 + 2 * H),
    status: "pending",
    decided_at: null,
    result: null,
    ...over,
  };
}

function hitl(confirmId: string, status: ConfirmStreamEntry["status"] = "legacy"): ConfirmStreamEntry {
  return {
    kind: "hitl",
    id: `e-${confirmId}`,
    confirmId,
    tool: "run_workspace_command",
    hint: "python x.py",
    status: status as "legacy",
    ts: 0,
  };
}

// ── 1 · reconciliación por confirmation_id ───────────────────────────────────────────────
{
  type E = { kind: string; id: string } | ConfirmStreamEntry;
  const entries: E[] = [
    { kind: "text", id: "t1" },
    hitl("live"),
    hitl("gone"),
    hitl("rej"),
    hitl("old"),
    { kind: "plan_confirm", id: "e-plan", confirmId: "plan", plan: { a: 1 }, status: "legacy", ts: 0 },
    hitl("mine", "approved"),
  ];
  const before = JSON.stringify(entries);
  const registry = [
    snap({ confirmation_id: "live", status: "pending" }),
    snap({ confirmation_id: "gone", status: "expired" }),
    snap({ confirmation_id: "rej", status: "denied" }),
    snap({ confirmation_id: "plan", status: "approved", payload: { plan: { a: 1 } } }),
    snap({ confirmation_id: "mine", status: "pending" }),
    snap({ confirmation_id: "bg", status: "pending", tool: "cad_script_edit", hint: "h" }),
    snap({ confirmation_id: "bgplan", status: "pending", payload: { plan: { x: 2 } } }),
    snap({ confirmation_id: "bgdone", status: "approved" }),
  ];
  const r = reconcileConfirmations(entries, registry);
  const st = (id: string) =>
    (r.entries.find((e) => "confirmId" in e && e.confirmId === id) as ConfirmStreamEntry | undefined)?.status;
  check("1 pending del registro ⇒ viva", st("live") === "pending", String(st("live")));
  check("1 expired ⇒ expired", st("gone") === "expired", String(st("gone")));
  check("1 denied ⇒ rejected", st("rej") === "rejected", String(st("rej")));
  check("1 sin registro ⇒ legacy", st("old") === "legacy", String(st("old")));
  check("1 plan aprobado ⇒ confirmed", st("plan") === "confirmed", String(st("plan")));
  check("1 decisión local no retrocede", st("mine") === "approved", String(st("mine")));
  check("1 pending sin entrada ⇒ se añade hitl", st("bg") === "pending", String(st("bg")));
  const added = r.entries.find((e) => "confirmId" in e && e.confirmId === "bgplan");
  check("1 pending con plan ⇒ plan_confirm", added?.kind === "plan_confirm", String(added?.kind));
  check("1 terminal sin entrada ⇒ no se añade", st("bgdone") === undefined);
  check("1 el texto se conserva", r.entries[0].kind === "text");
  check("1 mapa con metadatos", r.confirmations.live?.mode === "pending" && r.confirmations.live?.taskId === "task_3fa9c1d2e4b5a6f7");
  check("1 puro: no muta", JSON.stringify(entries) === before);

  const u = applyConfirmationUpdate(r.entries, r.confirmations, "live", "expired");
  const uLive = u.entries.find((e) => "confirmId" in e && e.confirmId === "live") as ConfirmStreamEntry;
  check("1 confirmation_update ⇒ expired en entrada", uLive.status === "expired", uLive.status);
  check("1 confirmation_update ⇒ expired en mapa", u.confirmations.live.status === "expired");
  const uPlan = applyConfirmationUpdate(r.entries, r.confirmations, "bgplan", "denied");
  const p = uPlan.entries.find((e) => "confirmId" in e && e.confirmId === "bgplan") as ConfirmStreamEntry;
  check("1 update plan denied ⇒ rejected", p.status === "rejected", p.status);
}

// ── 2 · cuenta atrás ─────────────────────────────────────────────────────────────────────
{
  check("2 formatRemaining 2 h 5 min", formatRemaining(2 * H + 5 * MIN) === "2 h 5 min", formatRemaining(2 * H + 5 * MIN));
  check("2 formatRemaining 42 s", formatRemaining(42_000) === "42 s", formatRemaining(42_000));
  check("2 formatRemaining 7 min", formatRemaining(7 * MIN + 30_000) === "7 min", formatRemaining(7 * MIN + 30_000));
  check("2 formatRemaining negativo", formatRemaining(-5_000) === "0 s", formatRemaining(-5_000));
  check("2 tono dim > 1 h", remainingTone(H + 1) === "dim");
  check("2 tono warn = 1 h", remainingTone(H) === "warn");
  check("2 tono warn 5 min", remainingTone(5 * MIN) === "warn");
  check("2 tono err < 5 min", remainingTone(5 * MIN - 1) === "err");
  check("2 refresco 60 s > 1 h", refreshIntervalMs(2 * H) === 60_000);
  check("2 refresco 15 s ≤ 1 h", refreshIntervalMs(30 * MIN) === 15_000);
  check("2 refresco 1 s último minuto", refreshIntervalMs(40_000) === 1_000);
}

// ── 3 · PendingConfirmCard viva ──────────────────────────────────────────────────────────
const state = (over: Partial<ConfirmationState> = {}): ConfirmationState => ({
  id: "c1",
  tool: "run_workspace_command",
  agent: "design_copilot",
  taskId: "task_3fa9c1d2e4b5a6f7",
  mode: "pending",
  createdAt: iso(T0),
  expiresAt: iso(T0 + 2 * H),
  status: "pending",
  ...over,
});
const liveCard = (props: { disabled?: boolean }) =>
  createElement(HitlCard, {
    confirmId: "c1",
    tool: "run_workspace_command",
    hint: "python x.py",
    status: "pending",
    verdicts: {},
    payload: { command: ["python", "x.py"], cwd: "/w", files: [] },
    onRespond: () => {},
    disabled: props.disabled,
  });
const wrap = (conf: ConfirmationState, now: number, offline = false, child: ReactNode = liveCard({ disabled: offline })) =>
  render(createElement(PendingConfirmCard, { confirmation: conf, live: true, offline, now }, child));
{
  const html = wrap(state(), T0 + 3 * MIN);
  check("3 origen con tarea", html.includes("from design_copilot · task 3fa9c1d2"), excerpt(html));
  check("3 antigüedad", html.includes("waiting for 3 min"), excerpt(html));
  check("3 caduca en", html.includes("expires in 1 h 57 min"), excerpt(html));
  check("3 title fecha absoluta", /title="expires [^"]+"/.test(html), excerpt(html));
  check("3 nota nonBlocking", html.includes("The agent keeps working; your decision is applied when you give it."));
  check("3 icono Hourglass", html.includes("lucide-hourglass"), excerpt(html));
  const tone = remainingStyle(html);
  check("3 tono dim > 1 h", tone.tone === "dim" && tone.style.includes("var(--ink-dim)"), JSON.stringify(tone));
  const fg = wrap(state({ mode: "foreground" }), T0 + 3 * MIN);
  check("3 foreground sin nota", !fg.includes("The agent keeps working"), excerpt(fg));
  const warn = wrap(state(), T0 + 90 * MIN);
  const tw = remainingStyle(warn);
  check("3 tono warning ≤ 1 h", tw.tone === "warn" && tw.style.includes("var(--warning)"), JSON.stringify(tw));
  check("3 texto 30 min", warn.includes("expires in 30 min"), excerpt(warn, 900));
  const err = wrap(state(), T0 + 2 * H - 42_000);
  const te = remainingStyle(err);
  check("3 tono error < 5 min", te.tone === "err" && te.style.includes("var(--error)"), JSON.stringify(te));
  check("3 texto 42 s", err.includes("expires in 42 s"), excerpt(err, 900));
  const noTask = wrap(state({ taskId: null, agent: "quo" }), T0);
  check("3 origen sin tarea", noTask.includes("from quo") && !noTask.includes("· task"), excerpt(noTask));
  const bs = buttons(html);
  check("3 botones vivos habilitados", bs.length >= 2 && bs.every((b) => !b.disabled), JSON.stringify(bs));
  check("3 contenido íntegro de la tarjeta", html.includes("python x.py"));
  const terminal = render(
    createElement(PendingConfirmCard, { confirmation: state({ status: "expired" }), live: false, now: T0 }, liveCard({})),
  );
  check("3 terminal sin cabecera", !terminal.includes("expires in"), excerpt(terminal));
}

// ── 4 · HitlCard expired / legacy / approved pending ─────────────────────────────────────
const collapsed = (status: "expired" | "legacy" | "rejected" | "approved", mode?: "pending" | "foreground") =>
  render(
    createElement(HitlCard, {
      confirmId: "c1",
      tool: "cad_script_edit",
      hint: "h",
      status,
      mode,
      verdicts: {},
      onRespond: () => {},
    }),
  );
{
  const expired = collapsed("expired");
  check("4 expired texto", expired.includes("Expired without an answer"), excerpt(expired));
  check("4 expired detalle", expired.includes("The agent was told it expired, not that you rejected it."));
  check("4 expired sin Rejected", !expired.includes("Rejected"));
  check("4 expired icono Clock", expired.includes("lucide-clock"), excerpt(expired));
  check("4 expired ink-muted", expired.includes("var(--ink-muted)"));
  const rejected = collapsed("rejected");
  check("4 denied texto Rejected", rejected.includes("Rejected"), excerpt(rejected));
  check("4 denied icono distinto", !rejected.includes("lucide-clock") && rejected.includes("lucide-circle-x"), excerpt(rejected));
  check("4 denied sin Expired", !rejected.includes("Expired"));
  const legacy = collapsed("legacy");
  check("4 legacy texto", legacy.includes("Confirmation from an earlier session"), excerpt(legacy));
  check("4 legacy sin botones", buttons(legacy).length === 0);
  check("4 legacy icono CircleDashed", legacy.includes("lucide-circle-dashed"), excerpt(legacy));
  check("4 expired sin botones", buttons(expired).length === 0);
  const apPending = collapsed("approved", "pending");
  check(
    "4 approved pending",
    apPending.replace(/<[^>]+>/g, "").includes("Approved — QUO continues with the result once it finishes."),
    excerpt(apPending),
  );
  const ap = collapsed("approved", "foreground");
  check("4 approved foreground", ap.includes("Approved") && !ap.includes("next turn"), excerpt(ap));
}

// ── 5 · sin conexión ─────────────────────────────────────────────────────────────────────
{
  const html = wrap(state(), T0 + 3 * MIN, true);
  const bs = buttons(html);
  check("5 botones deshabilitados", bs.length >= 2 && bs.every((b) => b.disabled), JSON.stringify(bs));
  check(
    "5 aviso offline",
    html.includes("No connection — the buttons return when Studio reconnects. The confirmation stays open."),
    excerpt(html, 1200),
  );
  check("5 la tarjeta sigue abierta", html.includes("python x.py") && html.includes("expires in"));
  const online = wrap(state(), T0 + 3 * MIN, false);
  check("5 sin aviso con conexión", !online.includes("No connection"));
}

// ── 6 · sin aria-live y sin hex en el marco ──────────────────────────────────────────────
{
  const html = wrap(state(), T0 + 3 * MIN, true, createElement("div", null, "x"));
  check("6 sin aria-live", !html.includes("aria-live"), excerpt(html));
  const styles = html.match(/style="[^"]*"/g) ?? [];
  const hex = styles.filter((s) => /#[0-9a-fA-F]{3,8}/.test(s));
  check("6 cero hex en estilos", hex.length === 0, hex.slice(0, 3).join(" | "));
  check("6 sin dangerouslySetInnerHTML", !html.includes("dangerouslySetInnerHTML"));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-pending-confirm: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-pending-confirm: OK");
