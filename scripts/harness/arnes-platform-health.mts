// arnes-platform-health.mts (11-34; 11-UI-SPEC §S9, D-189, D-211, D-203, D-115, D-162; ARN-42 y el
// marcador de ARN-28) — harness DURADERO del diagnóstico de la plataforma en Ajustes
// (`PlatformHealthPanel` / `PlatformHealthView`, cliente `lib/platformHealth.ts`) y del marcador
// de salida recortada del stream. Render SSR (`react-dom/server.renderToStaticMarkup`, SIN DOM ni
// jsdom) + `fetch` y `WebSocket` simulados.
//
// Qué fija:
//   1. Antes de pulsar: sólo intro + `Run diagnostics`; montar el panel NO llama a
//      `/api/system/platform-health` (D-189: la evaluación e2e arranca el sandbox).
//   2. En curso: «Running diagnostics…» con el botón deshabilitado.
//   3. Informe: los nueve micro-labels en el orden del UI-SPEC; `warn` ⇒ «check» + motivo íntegro;
//      `missing` ⇒ «unavailable»; `packages_to_reinstall` ⇒ «Packages to reinstall after the
//      interpreter change: pint==0.24.4»; e2e ok ⇒ «toy model evaluated in 812 ms»; e2e ko ⇒
//      `Notice err` con `health.e2eFail`; un motivo con `<script>` sale como texto; el grupo
//      Intérpretes no tiene ningún botón (D-211); «last run …» + `Copy report` 32×32 con aria-label.
//   4. `fetch` rechazado ⇒ `Notice err` con `health.failed` + `Retry`; al reintentar con éxito
//      desaparece.
//   5. Cliente: `HEALTH_GROUP_ORDER`, `fetchPlatformHealth` (HTTP 500 ⇒ `{error}` con el detail;
//      nunca lanza), `pingBackend`, `formatHealthAgo`; paridad en/es de `health.*`.
//   6. Marcador de salida recortada (D-203): un `tool_end` con `truncated`/`result_handle` deja la
//      entrada `tool` con `truncated === true` y `resultHandle`; sin ellos la entrada es idéntica a
//      la de hoy; el replay del historial conserva ambos campos; `ToolEntry` pinta «trimmed for the
//      model» con el `title` que cita el handle.
//   7. Cero hex, cero HTML crudo y sólo tamaños del contrato en el markup del panel.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-platform-health.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX:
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

// `fetch` simulado: cada prueba fija su respuesta; se registran las URL pedidas.
type FetchImpl = (url: string) => Promise<Response>;
const calls: string[] = [];
let fetchImpl: FetchImpl = async () => new Response(JSON.stringify({ detail: "no stub" }), { status: 404 });
g.fetch = async (input: unknown) => {
  const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
  calls.push(url);
  return fetchImpl(url);
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// `WebSocket` simulado para el reductor del stream (sólo recoge `onmessage`).
class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(): void {}
  close(): void {}
}
g.WebSocket = FakeWebSocket;

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────
const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}
const excerpt = (html: string, n = 700) => html.slice(0, n);

/** Texto visible (entidades decodificadas) para comparar contra el copy. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** Botones: etiqueta de apertura + texto visible. */
function buttons(html: string): { tag: string; label: string }[] {
  const out: { tag: string; label: string }[] = [];
  const re = /(<button\b[^>]*>)([\s\S]*?)<\/button>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push({ tag: m[1], label: text(m[2]).trim() });
  return out;
}
const buttonByLabel = (html: string, label: string) => buttons(html).find((b) => b.label === label);

/** Bloque de un grupo del informe (`data-health-group="…"` hasta el siguiente grupo). */
function groupBlock(html: string, id: string): string {
  const start = html.indexOf(`data-health-group="${id}"`);
  if (start < 0) return "";
  const next = html.indexOf("data-health-group=", start + 20);
  return html.slice(start, next < 0 ? undefined : next);
}

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider, translate } = await import("@/lib/i18n");
const health = await import("@/lib/platformHealth");
const { HEALTH_GROUP_ORDER, fetchPlatformHealth, pingBackend, runPlatformHealth, INITIAL_HEALTH_STATE } = health;
type HealthPanelState = import("@/lib/platformHealth").HealthPanelState;
const { PlatformHealthPanel, PlatformHealthView, formatHealthAgo } = await import(
  "@/components/settings/PlatformHealthPanel"
);

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const view = (state: HealthPanelState, now = 1_000_000 + 5_000) =>
  render(
    createElement(PlatformHealthView, {
      state,
      now,
      copied: false,
      onRun: () => {},
      onCopy: () => {},
      onGoToPackages: () => {},
    }),
  );
const tEn = (path: string, vars?: Record<string, string | number>) => translate("en", path, vars);

// ── Fixture: el informe de 11-19 con los nueve grupos (orden del backend DESORDENADO a propósito) ──
function report(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    generated_at: "2026-09-28T23:55:00Z",
    groups: [
      { id: "e2e", label: "Evaluación de extremo a extremo", items: [{ component: "modelo de juguete", value: "evaluado en 812 ms", status: "ok", ms: 812 }] },
      { id: "versions", label: "Versiones", items: [{ component: "backend", value: "0.1.0", status: "ok" }] },
      { id: "runtime", label: "Runtime del agente", items: [{ component: "proveedor", value: "claude_code (por defecto)", status: "warn", reason: "sin proveedor elegido: se usa el de por defecto" }] },
      {
        id: "interpreters",
        label: "Intérpretes",
        items: [
          { component: "backend", value: "3.13.1", status: "ok" },
          { component: "CAD", value: "sin intérprete", status: "missing", reason: "no hay intérprete de CAD configurado", read_only: true },
        ],
      },
      { id: "modules", label: "Módulos críticos", items: [{ component: "numpy", value: "2.1.3", status: "ok" }] },
      { id: "packages", label: "Paquetes instalados", items: [{ component: "registro", value: 1, status: "warn", reason: "paquetes de un ABI anterior" }] },
      { id: "engines", label: "Motores de campaña", items: [{ component: "phycore_psl", value: "no disponible", status: "missing", reason: "phycore no está instalado <script>alert(1)</script>" }] },
      { id: "services", label: "Servicios", items: [{ component: "MCP de Studio", value: "activo", status: "ok" }] },
      { id: "open_work", label: "Tareas y confirmaciones abiertas", items: [{ component: "tareas en curso", value: 0, status: "ok" }] },
    ],
    packages_to_reinstall: ["pint==0.24.4"],
    e2e: { ok: true, ms: 812 },
    ...over,
  };
}

const GROUP_LABELS_EN = [
  "Versions",
  "Agent runtime",
  "Interpreters",
  "Critical modules",
  "Installed packages",
  "Campaign engines",
  "Services",
  "Open tasks and confirmations",
  "End-to-end evaluation",
];

// ── 1 · antes de pulsar ──────────────────────────────────────────────────────────────────
{
  calls.length = 0;
  const html = render(createElement(PlatformHealthPanel));
  const s = text(html);
  check("1 sección", s.includes("Platform diagnostics"), excerpt(s));
  check("1 intro", s.includes(tEn("health.intro")), excerpt(s));
  const run = buttonByLabel(html, "Run diagnostics");
  check("1 botón Run diagnostics", !!run, buttons(html).map((b) => b.label).join(" | "));
  check("1 botón habilitado", !!run && !/\bdisabled=""/.test(run.tag), run?.tag);
  check("1 sin grupos", !GROUP_LABELS_EN.some((l) => s.includes(l)), excerpt(s));
  check("1 sin last run", !s.includes("last run"));
  check("1 un solo botón", buttons(html).length === 1, buttons(html).map((b) => b.label).join(" | "));
  await new Promise((r) => setTimeout(r, 20));
  check("1 NO se llamó a platform-health al montar", !calls.some((u) => u.includes("platform-health")), calls.join(" | "));
  const idle = text(view(INITIAL_HEALTH_STATE));
  check("1 vista idle = panel", idle.includes("Run diagnostics") && !GROUP_LABELS_EN.some((l) => idle.includes(l)));
}

// ── 2 · en curso ─────────────────────────────────────────────────────────────────────────
{
  const html = view({ phase: "running", report: null, ranAt: null, error: null });
  const s = text(html);
  check("2 Running diagnostics…", s.includes("Running diagnostics…"), excerpt(s));
  const btn = buttons(html).find((b) => b.label.includes("Running diagnostics…"));
  check("2 botón deshabilitado", !!btn && /\bdisabled=""/.test(btn.tag), btn?.tag);
  check("2 spinner", html.includes("animate-spin"));
  check("2 aria-busy", html.includes('aria-busy="true"'));
}

// ── 3 · informe ──────────────────────────────────────────────────────────────────────────
{
  calls.length = 0;
  fetchImpl = async (url) => (url.includes("/api/system/platform-health") ? json(report()) : json({ detail: "x" }, 404));
  const states: HealthPanelState[] = [];
  const final = await runPlatformHealth(INITIAL_HEALTH_STATE, (st) => states.push(st), () => 1_000_000);
  check("3 llamó a platform-health", calls.some((u) => u.endsWith("/api/system/platform-health")), calls.join(" | "));
  check("3 secuencia running → done", states.map((x) => x.phase).join(",") === "running,done", states.map((x) => x.phase).join(","));
  check("3 ranAt", final.ranAt === 1_000_000);
  const html = view(final);
  const s = text(html);
  const idx = GROUP_LABELS_EN.map((l) => s.indexOf(l));
  check("3 nueve grupos presentes", idx.every((i) => i >= 0), `${idx.join(",")} ${excerpt(s, 2000)}`);
  check("3 orden del UI-SPEC", idx.every((v, i) => i === 0 || v > idx[i - 1]), idx.join(","));
  check("3 fila componente · valor", s.includes("backend · 0.1.0"), excerpt(s, 2000));
  check("3 valor numérico", s.includes("tareas en curso · 0"), excerpt(s, 3000));
  const runtime = text(groupBlock(html, "runtime"));
  check("3 warn ⇒ check", runtime.includes(" check "), runtime);
  check("3 motivo íntegro", runtime.includes("sin proveedor elegido: se usa el de por defecto"), runtime);
  const interp = groupBlock(html, "interpreters");
  check("3 missing ⇒ unavailable", text(interp).includes("unavailable"), text(interp));
  check("3 Intérpretes sin botones (D-211)", interp.length > 0 && !/<button\b/.test(interp), excerpt(interp, 400));
  check("3 ok ⇒ ok", text(groupBlock(html, "versions")).includes(" ok "));
  check("3 reinstall", s.includes("Packages to reinstall after the interpreter change: pint==0.24.4"), excerpt(s, 3000));
  check("3 enlace a la sección Paquetes", !!buttonByLabel(groupBlock(html, "packages"), tEn("health.goToPackages")));
  check("3 e2e ok", s.includes("toy model evaluated in 812 ms"), excerpt(s, 4000));
  check("3 e2e ok sin Notice err", !s.includes("The toy evaluation failed"));
  check("3 <script> escapado", !html.includes("<script>") && s.includes("<script>alert(1)</script>"));
  check("3 last run", s.includes("last run a moment ago"), excerpt(s, 400));
  const copy = buttons(html).find((b) => b.tag.includes('aria-label="Copy report"'));
  check("3 Copy report con aria-label", !!copy, buttons(html).map((b) => b.tag).join(" | "));
  check("3 Copy report 32×32", !!copy && copy.tag.includes("width:32px") && copy.tag.includes("height:32px"), copy?.tag);
  check("3 Run diagnostics otra vez", !!buttonByLabel(html, "Run diagnostics"));
  check("3 copia el JSON íntegro", JSON.stringify(final.report?.raw) === JSON.stringify(report()));
}

// ── 3b · e2e fallida ─────────────────────────────────────────────────────────────────────
{
  fetchImpl = async () =>
    json(
      report({
        e2e: { ok: false, ms: 40.2, error: "boom" },
        groups: (report().groups as Record<string, unknown>[]).map((gr) =>
          gr.id === "e2e"
            ? { ...gr, items: [{ component: "modelo de juguete", value: "falla", status: "err", reason: "boom" }] }
            : gr,
        ),
      }),
    );
  const final = await runPlatformHealth(INITIAL_HEALTH_STATE, () => {}, () => 1_000_000);
  const html = view(final);
  const s = text(html);
  const e2e = groupBlock(html, "e2e");
  check(
    "3b e2eFail",
    text(e2e).includes("The toy evaluation failed: boom. Campaigns and evaluations will fail the same way."),
    text(e2e),
  );
  check("3b Notice err", e2e.includes("var(--error)"), excerpt(e2e, 600));
  check("3b sin e2eOk", !s.includes("toy model evaluated"));
}

// ── 4 · error de la llamada y reintento ──────────────────────────────────────────────────
{
  fetchImpl = async () => {
    throw new TypeError("Failed to fetch");
  };
  const failed = await runPlatformHealth(INITIAL_HEALTH_STATE, () => {}, () => 1_000_000);
  check("4 phase failed", failed.phase === "failed", failed.phase);
  const html = view(failed);
  const s = text(html);
  check(
    "4 health.failed",
    s.includes("Diagnostics could not run: No connection with the backend. The backend may be down; restart Studio."),
    excerpt(s),
  );
  check("4 role=alert", html.includes('role="alert"'));
  check("4 Notice err", html.includes("var(--error)"));
  check("4 Retry", !!buttonByLabel(html, "Retry"), buttons(html).map((b) => b.label).join(" | "));
  check("4 sin grupos", !GROUP_LABELS_EN.some((l) => s.includes(l)));

  fetchImpl = async () => json(report());
  const retried = await runPlatformHealth(failed, () => {}, () => 1_000_000);
  const s2 = text(view(retried));
  check("4 al reintentar desaparece", !s2.includes("Diagnostics could not run") && !s2.includes("Retry"), excerpt(s2));
  check("4 al reintentar pinta el informe", s2.includes("Versions"));
}

// ── 5 · cliente y copy ───────────────────────────────────────────────────────────────────
{
  check(
    "5 HEALTH_GROUP_ORDER",
    HEALTH_GROUP_ORDER.join(",") === "versions,runtime,interpreters,modules,packages,engines,services,open_work,e2e",
    HEALTH_GROUP_ORDER.join(","),
  );
  fetchImpl = async () => json({ detail: "sandbox caído" }, 500);
  const e500 = await fetchPlatformHealth();
  check("5 HTTP 500 ⇒ {error} con detail", "error" in e500 && e500.error === "sandbox caído", JSON.stringify(e500));
  fetchImpl = async () => json({ foo: 1 });
  const bad = await fetchPlatformHealth();
  check("5 respuesta ilegible ⇒ {error}", "error" in bad, JSON.stringify(bad));
  fetchImpl = async () => {
    throw new Error("x");
  };
  const down = await fetchPlatformHealth();
  check("5 nunca lanza", "error" in down);

  calls.length = 0;
  fetchImpl = async () => json({ ok: true, latency_ms: 0.02, ts: "2026-09-28T23:55:00Z", backend_version: "0.1.0" });
  const ping = await pingBackend();
  check("5 ping ok", "ok" in ping && ping.ok === true && ping.backend_version === "0.1.0", JSON.stringify(ping));
  check("5 ping ruta", calls.some((u) => u.endsWith("/api/system/ping")), calls.join(" | "));
  check("5 ping roundtrip", "roundtrip_ms" in ping && typeof ping.roundtrip_ms === "number");
  fetchImpl = async () => {
    throw new Error("down");
  };
  const pingDown = await pingBackend();
  check("5 ping caído ⇒ {error}", "error" in pingDown);

  check("5 ago now", formatHealthAgo(5_000, tEn) === "a moment ago", formatHealthAgo(5_000, tEn));
  check("5 ago s", formatHealthAgo(42_000, tEn) === "42 s ago", formatHealthAgo(42_000, tEn));
  check("5 ago min", formatHealthAgo(5 * 60_000, tEn) === "5 min ago", formatHealthAgo(5 * 60_000, tEn));
  check("5 ago h", formatHealthAgo(3 * 3_600_000, tEn) === "3 h ago", formatHealthAgo(3 * 3_600_000, tEn));

  const tEs = (path: string, vars?: Record<string, string | number>) => translate("es", path, vars);
  check("5 es statusWarn", tEs("health.statusWarn") === "revisar");
  check("5 es statusMissing", tEs("health.statusMissing") === "no disponible");
  check("5 es running", tEs("health.running") === "Ejecutando diagnóstico…");
  check("5 es e2eOk", tEs("health.e2eOk", { ms: 812 }) === "modelo de juguete evaluado en 812 ms");
  check("5 es reinstall", tEs("health.reinstall", { list: "pint==0.24.4" }) === "Paquetes a reinstalar tras el cambio de intérprete: pint==0.24.4");
  check("5 es groupE2e", tEs("health.groupE2e") === "Evaluación de extremo a extremo");
  check("5 es truncated", tEs("agent.output.truncated") === "recortado para el modelo");
  check(
    "5 es truncatedHelp",
    tEs("agent.output.truncatedHelp", { handle: "res_1" }) ===
      "El agente recibió la primera parte y puede leer el resto con read_result (res_1).",
  );
}

// ── 6 · marcador de salida recortada (D-203) ─────────────────────────────────────────────
{
  const { useAgentStream } = await import("@/stores/agentStream");
  const { ToolEntry } = await import("@/components/agent/cockpit/OperationsStream");
  type StreamEntry = import("@/components/agent/AgentPage").StreamEntry;
  type ToolE = Extract<StreamEntry, { kind: "tool" }>;

  useAgentStream.getState().connect();
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  check("6 socket simulado", !!ws);
  ws.onopen?.();
  const emit = (ev: Record<string, unknown>) => ws.onmessage?.({ data: JSON.stringify(ev) });
  const tools = () => useAgentStream.getState().entries.filter((e): e is ToolE => e.kind === "tool");

  emit({ type: "tool_start", tool: "read_workspace_file", input: { path: "big.csv" }, agent: "quo" });
  emit({ type: "tool_end", tool: "read_workspace_file", output: "x".repeat(30_000), truncated: true, result_handle: "res_0123456789ab", agent: "quo" });
  emit({ type: "tool_start", tool: "ping", input: {}, agent: "quo" });
  emit({ type: "tool_end", tool: "ping", output: "{\"ok\": true}", agent: "quo" });
  const [big, small] = tools();
  check("6 en vivo: truncated", big?.truncated === true, JSON.stringify(big && { ...big, output: "…" }));
  check("6 en vivo: resultHandle", big?.resultHandle === "res_0123456789ab");
  check("6 en vivo: salida íntegra", big?.output.length === 30_000);
  check(
    "6 sin marcas la entrada es la de hoy (más el resultado de dominio)",
    !!small && Object.keys(small).sort().join(",") === "agent,id,input,kind,outcome,output,status,tool,ts",
    small ? Object.keys(small).sort().join(",") : "sin entrada",
  );

  // Replay del historial: el mismo par de eventos reproducido desde la sesión persistida.
  fetchImpl = async (url) =>
    url.includes("/api/agent/sessions/sess_replay")
      ? json({
          id: "sess_replay",
          entries: [
            { type: "tool_start", tool: "read_workspace_file", input: { path: "big.csv" }, agent: "quo" },
            { type: "tool_end", tool: "read_workspace_file", output: "preview", truncated: true, result_handle: "res_0123456789ab", agent: "quo" },
          ],
        })
      : json([], 200);
  await useAgentStream.getState().switchSession("sess_replay");
  const replayed = tools();
  check("6 replay: una entrada", replayed.length === 1, String(replayed.length));
  check("6 replay: truncated", replayed[0]?.truncated === true);
  check("6 replay: resultHandle", replayed[0]?.resultHandle === "res_0123456789ab");

  // ToolEntry: badge dim «trimmed for the model» con el title que cita el handle.
  const row = (entry: ToolE) => render(createElement(ToolEntry, { entry }));
  const withBadge = row(big!);
  const sb = text(withBadge);
  check("6 badge", sb.includes("trimmed for the model"), excerpt(sb));
  check(
    "6 title con el handle",
    withBadge.includes(
      'title="The agent received the first part and can read the rest with read_result (res_0123456789ab)."',
    ),
    excerpt(withBadge, 1500),
  );
  check("6 badge dim", withBadge.includes("var(--ink-muted)") && withBadge.includes("var(--surface-2)"));
  const plain = text(row(small!));
  check("6 sin marca no hay badge", !plain.includes("trimmed for the model"), excerpt(plain));
  const evil = row({ ...big!, resultHandle: "<img src=x onerror=alert(1)>" });
  check("6 handle escapado", !evil.includes("<img src=x"), excerpt(evil, 1500));
}

// ── 7 · cero hex, cero HTML crudo, tamaños del contrato ──────────────────────────────────
{
  const all = [
    view(INITIAL_HEALTH_STATE),
    view({ phase: "running", report: null, ranAt: null, error: null }),
    view({ phase: "failed", report: null, ranAt: null, error: "m" }),
    view(await runPlatformHealth(INITIAL_HEALTH_STATE, () => {}, () => 1_000_000)),
  ].join("\n");
  const styles = all.match(/style="[^"]*"/g) ?? [];
  const hex = styles.filter((s) => /#[0-9a-fA-F]{3,8}/.test(s));
  check("7 cero hex en estilos", hex.length === 0, hex.slice(0, 3).join(" | "));
  check("7 tamaños de fuente del contrato", !/font-size:(10|13|15|17|18)px/.test(all), (all.match(/font-size:(10|13|15|17|18)px/) ?? [""])[0]);
  check("7 pesos 400/600", !/font-weight:(?!400|600)\d+/.test(all), (all.match(/font-weight:\d+/g) ?? []).join(","));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-platform-health: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-platform-health: OK");
process.exit(0);
