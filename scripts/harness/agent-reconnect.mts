// agent-reconnect.mts — el chat del agente tras un corte del WebSocket: reanuncio de chats, eventos
// perdidos, orden, duplicados, cola sin conexión y un solo socket vivo. Store y cliente REALES con
// `WebSocket` y `fetch` simulados (mismo patrón que `arnes-request-docs.mts`, sin DOM).
//
// Se ejecuta desde `frontend/`:
//   npx --yes tsx@4.23.13 --tsconfig tsconfig.json scripts/harness/agent-reconnect.mts

// ── Stubs (ANTES de importar los módulos del proyecto) ──────────────────────────────────
const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};
// Las esperas de reconexión (0,5–10 s) se acortan; `esperas` guarda las pedidas.
const realSetTimeout = globalThis.setTimeout;
const esperas: number[] = [];
g.setTimeout = ((f: () => void, ms = 0) => {
  if (ms >= 400) esperas.push(ms);
  return realSetTimeout(f, ms >= 400 ? 5 : ms);
}) as unknown;
const pausa = (ms = 25) => new Promise<void>((r) => realSetTimeout(r, ms));

type Json = Record<string, unknown>;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

/** Backend simulado: historial por chat, turno vivo y registros. `null` ⇒ la lectura falla. */
const backend = {
  historial: {} as Record<string, Json[] | null>,
  vivo: {} as Record<string, Json | undefined>,
  confirmaciones: [] as Json[],
  corridas: {} as Record<string, Json>,
  lecturas: 0,
  renovaciones: 0,
  /** Se ejecuta con la lectura pedida y aún sin responder. */
  durante: null as null | (() => void),
};
let enVuelo = 0;
g.fetch = async (input: unknown) => {
  enVuelo++;
  try {
    return await responder(String(input));
  } finally {
    enVuelo--;
  }
};
async function responder(url: string): Promise<Response> {
  if (url.includes("/auth/refresh/")) {
    backend.renovaciones++;
    return json({ access: jwt(3600), refresh: "r2" });
  }
  const run = url.match(/\/design-runs\/([^/?]+)$/);
  if (run) return backend.corridas[run[1]] ? json(backend.corridas[run[1]]) : json({}, 404);
  if (url.includes("/confirmations")) return json({ confirmations: backend.confirmaciones });
  const chat = url.match(/\/api\/agent\/sessions\/([^/?]+)$/);
  if (!chat) return json({ tasks: [], requests: [], sessions: [] });
  backend.lecturas++;
  const entradas = backend.historial[chat[1]];
  const vivo = backend.vivo[chat[1]];
  const cuerpo = entradas && { id: chat[1], title: "t", entries: [...entradas], turn_active: Boolean(vivo), live_turn: vivo ?? null };
  await pausa(5);
  backend.durante?.();
  await pausa(5);
  return cuerpo ? json(cuerpo) : json({}, 503);
}

function jwt(segundos: number): string {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "none" })}.${b({ exp: Math.floor(Date.now() / 1000) + segundos })}.x`;
}

class FakeWebSocket {
  static OPEN = 1;
  static todos: FakeWebSocket[] = [];
  /** Con `false` el servidor no acepta: el navegador sólo ve `onclose`. */
  static acepta = true;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 0;
  enviados: Json[] = [];
  constructor(public url: string) {
    FakeWebSocket.todos.push(this);
    realSetTimeout(() => {
      if (!FakeWebSocket.acepta) return this.cortar();
      this.readyState = 1;
      this.onopen?.();
    }, 0);
  }
  send(raw: string): void {
    this.enviados.push(JSON.parse(raw) as Json);
  }
  close(): void {
    this.readyState = 3;
  }
  cortar(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  emitir(ev: Json): void {
    this.onmessage?.({ data: JSON.stringify(ev) });
  }
}
g.WebSocket = FakeWebSocket;
const ultimo = () => FakeWebSocket.todos[FakeWebSocket.todos.length - 1];

const fallos: string[] = [];
let hechas = 0;
function check(nombre: string, cond: boolean, detalle?: unknown): void {
  hechas++;
  if (!cond) fallos.push(detalle === undefined ? nombre : `${nombre} — ${JSON.stringify(detalle)}`);
}

store.set("quasar_access_token", jwt(3600));
store.set("quasar_refresh_token", "r1");
const { fusionarEntradas, descartarYaVistos, esperaReconexion, tokenCaducado } = await import("@/lib/chatResync");
const { useAgentStream } = await import("@/stores/agentStream");
type StreamEntry = import("@/components/agent/AgentPage").StreamEntry;
type AgentEvent = import("@/lib/agent-api").AgentEvent;
const S = () => useAgentStream.getState();

// ── 1 · fusión pura ──────────────────────────────────────────────────────────────────────
let n = 0;
const txt = (agent: string, content: string): StreamEntry => ({ kind: "text", id: `e${n++}`, agent, content });
const tool = (input: Json, status: "running" | "done" = "done", output = "ok"): StreamEntry => ({
  kind: "tool", id: `e${n++}`, agent: "quo", tool: "leer", input, output: status === "done" ? output : "", status, ts: 1,
});
const corrida = (): StreamEntry => ({ kind: "run_progress", id: `e${n++}`, runId: "r1", status: "running", progress: {}, ts: 1 });
const ver = (es: StreamEntry[]) =>
  es.map((e) => (e.kind === "text" ? `${e.agent[0]}:${e.content}` : e.kind === "tool" ? `t:${JSON.stringify(e.input)}:${e.status}` : e.kind)).join("|");
{
  const p = [txt("usuario", "hola"), txt("quo", "respuesta"), tool({ a: 1 })];
  check("1 sin cambios devuelve el mismo array", fusionarEntradas(p, [txt("usuario", "hola"), txt("quo", "respuesta"), tool({ a: 1 })]) === p);

  const f = fusionarEntradas(p, [...p.map((e) => ({ ...e, id: "z" })), txt("quo", "nuevo")] as StreamEntry[]);
  check("1 añade lo que falta al final", ver(f) === 'u:hola|q:respuesta|t:{"a":1}:done|q:nuevo', ver(f));
  check("1 conserva los objetos de pantalla", f[0] === p[0] && f[2] === p[2]);

  const medio = [txt("usuario", "hola"), txt("quo", "La presión es")];
  const m = fusionarEntradas(medio, [txt("usuario", "hola"), txt("quo", "La presión es 70 bar"), tool({ a: 2 })]);
  check("1 completa el texto a medias con el mismo id", ver(m) === 'u:hola|q:La presión es 70 bar|t:{"a":2}:done' && m[1].id === medio[1].id, ver(m));

  const enCurso = [tool({ a: 1 }, "running")];
  const r = fusionarEntradas(enCurso, [tool({ a: 1 }, "done", "fin")]);
  check("1 cierra la tool en curso con el mismo id", r.length === 1 && r[0].id === enCurso[0].id && ver(r).endsWith("done"), ver(r));

  const partido = [txt("quo", "uno "), corrida(), txt("quo", "dos")];
  check("1 texto partido por una corrida no se duplica", fusionarEntradas(partido, [txt("quo", "uno dos")]) === partido);
  const pd = fusionarEntradas(partido, [txt("quo", "uno dos tres"), tool({ b: 1 })]);
  check("1 y lo que falta va a su último trozo", ver(pd) === 'q:uno |run_progress|q:dos tres|t:{"b":1}:done', ver(pd));
  const junto = [txt("quo", "uno dos")];
  check("1 guardado en dos piezas tampoco", fusionarEntradas(junto, [txt("quo", "uno "), txt("quo", "dos")]) === junto);

  const sinSalir = [txt("usuario", "a"), txt("quo", "b"), txt("usuario", "no llegó")];
  check("1 no borra un mensaje que el servidor no tiene", fusionarEntradas(sinSalir, [txt("usuario", "a"), txt("quo", "b")]) === sinSalir);

  const sondeos = [tool({ r: 1 }), tool({ r: 1 }), tool({ r: 1 })];
  check("1 llamadas repetidas se casan una a una", ver(fusionarEntradas(sondeos, [...sondeos, tool({ r: 1 })])).split("|").length === 4);

  // Turno automático a medias: su texto sigue en la entrada anterior (nada la cerró) o en otra.
  const aviso = { kind: "task_notice", id: "av", taskId: "t", taskAgent: "x", status: "completed", autoResume: true, ts: 1 } as unknown as StreamEntry;
  const separado = [txt("quo", "fin1"), aviso, txt("quo", "auto1 ")];
  const sep = fusionarEntradas(separado, [txt("quo", "fin1"), txt("quo", "auto1 auto2")]);
  check("1 turno automático a medias tras un aviso", ver(sep) === "q:fin1|task_notice|q:auto1 auto2", ver(sep));
  const pegado = fusionarEntradas([txt("quo", "fin1auto1 ")], [txt("quo", "fin1"), txt("quo", "auto1 auto2")]);
  check("1 y pegado al texto anterior", ver(pegado) === "q:fin1auto1 auto2", ver(pegado));
  const ajeno = fusionarEntradas([txt("usuario", "a"), txt("quo", "a medias")], [txt("usuario", "a"), txt("usuario", "desde otra ventana"), txt("quo", "a medias, completa")]);
  check("1 un texto a medias casa tras algo que aquí no se vio", ver(ajeno) === "u:a|u:desde otra ventana|q:a medias, completa", ver(ajeno));

  const hueco = fusionarEntradas([txt("usuario", "a"), tool({ x: 9 })], [txt("usuario", "a"), txt("quo", "medio"), tool({ x: 9 })]);
  check("1 un hueco en medio se rellena en su sitio", ver(hueco) === 'u:a|q:medio|t:{"x":9}:done', ver(hueco));
}

// ── 2 · eventos ya vistos, esperas y token ───────────────────────────────────────────────
{
  const ev = (content: string, ts?: number, turn_seq?: number): AgentEvent => ({ type: "text_chunk", agent: "quo", content, ts, turn_seq }) as AgentEvent;
  const cont = (es: AgentEvent[]) => es.map((e) => e.content).join("");
  check("2 descarta lo publicado antes de la lectura", cont(descartarYaVistos([ev("a", 1), ev("b", 3)], { vivos: null, turnoVivo: false, pedido: 2000 })) === "b");
  check("2 descarta el solape con el turno vivo", cont(descartarYaVistos([ev("b", 9), ev("c", 9), ev("d", 9)], { vivos: [ev("a"), ev("b"), ev("c")], turnoVivo: true, pedido: 0 })) === "d");
  check("2 los numerados los filtra el reductor", descartarYaVistos([ev("a", undefined, 0)], { vivos: [ev("a")], turnoVivo: true, pedido: 0 }).length === 1);
  const err = { type: "error", content: "x", ts: 1 } as AgentEvent;
  check("2 un error no está en el historial: no se pierde", descartarYaVistos([err], { vivos: null, turnoVivo: false, pedido: 2000 }).length === 1);
  const topes = [0, 1, 2, 3, 4, 50].map((i) => [esperaReconexion(i, () => 0), esperaReconexion(i, () => 1)]);
  check("2 espera exponencial con jitter y tope de 10 s", JSON.stringify(topes) === "[[500,1000],[1000,2000],[2000,4000],[4000,8000],[5000,10000],[5000,10000]]", topes);
  check("2 token caducado", tokenCaducado(jwt(-5)) && !tokenCaducado(jwt(60)) && !tokenCaducado("raro"));
}

// ── 3 · corte y reconexión con el store real ─────────────────────────────────────────────
const textos = () => S().entries.map((e) => ("content" in e ? e.content : e.kind)).join("|");
const watches = (ws: FakeWebSocket) => ws.enviados.filter((m) => m.type === "watch").map((m) => m.session_id);
/** Espera a que haya socket y ninguna petición pendiente (y no un tiempo fijo: la CPU puede ir cargada). */
async function asentar() {
  for (let i = 0, quieto = 0; i < 1000 && quieto < 4; i++) {
    await pausa(5);
    quieto = enVuelo === 0 && S().connected && ultimo().readyState === 1 ? quieto + 1 : 0;
  }
}
async function reconexion() {
  ultimo().cortar();
  await asentar();
}
const U = (content: string): Json => ({ type: "text_chunk", agent: "user", content });
const Q = (content: string): Json => ({ type: "text_chunk", agent: "quo", content });

S().connect();
S().connect();
await asentar();
check("3 connect() repetido abre un solo socket", FakeWebSocket.todos.length === 1);
backend.historial.B = [U("chat b")];
backend.historial.A = [U("uno"), Q("dos")];
await S().switchSession("B");
await S().switchSession("A");
check("3 chat abierto", textos() === "uno|dos", textos());
{
  const antes = S().entries;
  backend.historial.A.push(Q("|perdido"));
  await reconexion();
  check("3 reanuncia TODOS los chats de la conexión", JSON.stringify(watches(ultimo())) === '["B","A"]', watches(ultimo()));
  check("3 aparece lo publicado durante el corte, una vez", textos() === "uno|dos|perdido", textos());
  check("3 sin remontar lo que ya estaba", S().entries[0] === antes[0] && S().entries[1].id === antes[1].id);
  ultimo().emitir({ type: "text_chunk", agent: "quo", content: "+vivo", session_id: "A" });
  check("3 los eventos posteriores llegan, en orden", textos() === "uno|dos|perdido+vivo", textos());
  backend.historial.A.push(Q("+vivo"));
  const quieto = S().entries;
  await reconexion();
  check("3 reconectar sin novedades no repinta el chat", S().entries.every((e, i) => e === quieto[i]) && S().entries.length === quieto.length);
}
{
  const antes = textos();
  const guardado = backend.historial.A!;
  const lecturas = backend.lecturas;
  backend.historial.A = null;
  await reconexion();
  check("3 lectura fallida: el chat se queda como estaba", textos() === antes && S().sessionId === "A", textos());
  check("3 se reintenta, pero no para siempre", backend.lecturas - lecturas === 6, backend.lecturas - lecturas);
  let fallidas = 0;
  backend.durante = () => {
    if (++fallidas < 3) return;
    backend.durante = null;
    backend.historial.A = [...guardado, U("perdido y releído")];
  };
  await reconexion();
  check("3 y al recuperarse trae lo que falta", textos().endsWith("perdido y releído"), textos());
}

// ── 4 · turno cortado con el socket ──────────────────────────────────────────────────────
{
  await S().sendMessage("sigue");
  check("4 el mensaje sale por el socket", ultimo().enviados.some((m) => m.type === "message" && m.content === "sigue"));
  ultimo().emitir({ type: "tool_start", agent: "quo", tool: "leer", input: { f: 1 }, session_id: "A", turn_seq: 0 });
  check("4 turno en curso", S().isStreaming);
  backend.vivo.A = { user_message: "sigue", events: [{ type: "tool_start", agent: "quo", tool: "leer", input: { f: 1 } }], next_seq: 1 };
  await reconexion();
  check("4 un turno que murió con el socket no bloquea el compositor", !S().isStreaming);
  check("4 ni deja su tool girando", !S().entries.some((e) => e.kind === "tool" && e.status === "running"));
  check("4 ni duplica el mensaje", textos().split("sigue").length === 2, textos());
  backend.vivo.A = undefined;
  backend.historial.A!.push(U("sigue"), { type: "tool_start", agent: "quo", tool: "leer", input: { f: 1 } });
}

// ── 5 · turno automático en marcha durante el corte ──────────────────────────────────────
{
  const ahora = () => Date.now() / 1000 + 1;
  // Como lo guarda `invoke_agent_stream`: el aviso que abre el turno figura como mensaje del usuario.
  const bloque = "<task_updates>\n- task_id: t1 · estado: completed\n</task_updates>";
  ultimo().emitir({ ...Q("auto1 "), session_id: "A", ts: ahora() });
  backend.vivo.A = { user_message: bloque, events: [Q("auto1 "), Q("auto2 ")], next_seq: 2 };
  backend.durante = () => {
    backend.durante = null;
    ultimo().emitir({ ...Q("auto2 "), session_id: "A", ts: ahora() });
    ultimo().emitir({ ...Q("auto3"), session_id: "A", ts: ahora() });
  };
  await reconexion();
  check("5 el turno automático sigue y bloquea el compositor", S().isStreaming);
  check("5 sin duplicar lo que llegó durante la lectura", textos().split("auto1").length === 2 && textos().endsWith("auto1 auto2 auto3"), textos());
  check("5 el aviso interno no aparece como mensaje del usuario", !textos().includes("task_updates") && !S().messages.some((m) => m.content.includes("task_updates")));
  ultimo().emitir({ type: "done", session_id: "A" });
  check("5 su done lo libera", !S().isStreaming);
  backend.vivo.A = undefined;
  backend.historial.A!.push(U(bloque), Q("auto1 auto2 auto3"));
  const antes = textos();
  await reconexion();
  check("5 releerlo ya guardado no repite nada", textos() === antes, textos());
}

// ── 6 · escribir sin conexión ────────────────────────────────────────────────────────────
{
  FakeWebSocket.acepta = false;
  esperas.length = 0;
  ultimo().cortar();
  const modo = await S().sendMessage("escrito sin red");
  check("6 sin conexión el mensaje espera a la vista", modo === "queued" && S().queuedMessages.length === 1 && !S().isStreaming);
  for (let i = 0; i < 200 && esperas.length < 4; i++) await pausa(5);
  check("6 los reintentos se espacian", esperas.length >= 4 && esperas[3] > esperas[0], esperas.slice(0, 5));
  FakeWebSocket.acepta = true;
  for (let i = 0; i < 200 && !S().isStreaming; i++) await pausa(5);
  const enviados = ultimo().enviados;
  const pos = enviados.findIndex((m) => m.type === "message");
  check("6 sale al reconectar, una vez y tras el watch", pos > 0 && enviados[0].type === "watch" && enviados.filter((m) => m.type === "message").length === 1, enviados.map((m) => m.type));
  check("6 y la cola queda vacía", S().queuedMessages.length === 0 && S().isStreaming);
  ultimo().emitir({ type: "done", session_id: "A" });
  backend.historial.A!.push(U("escrito sin red"));
}

// ── 6b · el turno acaba mientras se relee, con dos mensajes esperando ────────────────────
{
  await S().sendMessage("primero");
  await S().sendMessage("segundo");
  await S().sendMessage("tercero");
  check("6b dos en la cola", S().isStreaming && S().queuedMessages.length === 2);
  const salidos = () => ultimo().enviados.filter((m) => m.type === "message").map((m) => m.content);
  backend.vivo.A = { user_message: "primero", events: [], next_seq: 0 };
  backend.durante = () => {
    backend.durante = null;
    ultimo().emitir({ type: "done", session_id: "A", turn_seq: 0 });
  };
  ultimo().emitir({ type: "session_mode", mode: "production", session_id: "A", resync: true });
  await asentar();
  check("6b sale uno, no los dos a la vez", salidos().at(-1) === "segundo" && S().queuedMessages.length === 1 && S().isStreaming, salidos());
  backend.vivo.A = undefined;
  ultimo().emitir({ type: "done", session_id: "A" });
  await asentar();
  check("6b y el otro al cerrar su turno", salidos().at(-1) === "tercero" && S().queuedMessages.length === 0);
  ultimo().emitir({ type: "done", session_id: "A" });
  backend.historial.A!.push(U("primero"), U("segundo"), U("tercero"));
}

// ── 6d · el turno propio acaba entre la petición y la lectura ─────────────────────────────
{
  await S().sendMessage("corto");
  const antes = [...backend.historial.A!];
  backend.historial.A = [...antes, U("corto"), Q("respuesta corta")]; // la lectura ya lo trae entero
  backend.durante = () => {
    backend.durante = null;
    ultimo().emitir({ ...Q("respuesta corta"), session_id: "A", turn_seq: 0 });
    ultimo().emitir({ type: "done", session_id: "A", turn_seq: 1 });
  };
  ultimo().emitir({ type: "session_mode", mode: "production", session_id: "A", resync: true });
  await asentar();
  check("6d su respuesta no sale dos veces", textos().split("respuesta corta").length === 2 && !S().isStreaming, textos().slice(-60));
}

// ── 6e · escribir mientras el chat se está abriendo ──────────────────────────────────────
{
  const abriendo = S().switchSession("B");
  const modo = await S().sendMessage("con prisa");
  await abriendo;
  await asentar();
  check("6e espera a que cargue y sale después", modo === "queued" && textos() === "chat b|con prisa" && S().isStreaming, textos());
  ultimo().emitir({ type: "done", session_id: "B" });
  await S().switchSession("A");
}

// ── 6c · sin conexión y sin chat ─────────────────────────────────────────────────────────
{
  const { comprobarEnvio } = await import("@/stores/agentStream");
  FakeWebSocket.acepta = false;
  ultimo().cortar();
  check("6c con chat abierto, a la cola", (await comprobarEnvio()) === "listo");
  S().clear();
  S().setSessionId(null);
  check("6c sin chat no se puede encolar: se dice y el texto no se toca", (await comprobarEnvio()) === "sin-conexion" && textos().startsWith("error"), textos());
  FakeWebSocket.acepta = true;
  await asentar();
  await S().switchSession("A");
}

// ── 7 · hueco avisado por el servidor, corridas y token ──────────────────────────────────
{
  backend.historial.A!.push(Q("descartado por la cola"));
  const lecturas = backend.lecturas;
  ultimo().emitir({ type: "session_mode", mode: "production", session_id: "A", resync: true });
  ultimo().emitir({ type: "session_mode", mode: "production", session_id: "A", resync: true });
  await asentar();
  check("7 `resync: true` relee el chat", textos().endsWith("descartado por la cola"), textos());
  check("7 varios avisos seguidos no encadenan lecturas", backend.lecturas - lecturas === 2, backend.lecturas - lecturas);

  ultimo().emitir({ type: "run_progress", run_id: "r9", status: "running", progress: { evals_done: 1 } });
  backend.corridas.r9 = { run_id: "r9", status: "interrupted", progress: {} };
  await reconexion();
  const run = S().entries.find((e) => e.kind === "run_progress");
  check("7 una corrida que murió con el backend no queda «en curso»", run?.kind === "run_progress" && run.status === "stopped" && !S().activeRuns.r9);

  store.set("quasar_access_token", jwt(-10));
  await reconexion();
  check("7 el token caducado se renueva antes de abrir", backend.renovaciones === 1 && S().connected && !ultimo().url.includes(encodeURIComponent(jwt(-10))));
}

// ── 8 · cambiar de chat a mitad de la relectura; muchas reconexiones ─────────────────────
{
  ultimo().cortar();
  await pausa(8);
  await S().switchSession("B");
  await asentar();
  check("8 la relectura del chat anterior no pisa al nuevo", textos() === "chat b", textos());
  await S().switchSession("A");
  const base = textos();
  const cuantos = S().entries.length;
  for (let i = 0; i < 30; i++) await reconexion();
  check("8 30 reconexiones: ni una entrada de más", S().entries.length === cuantos && textos() === base);
  check("8 un solo socket abierto", FakeWebSocket.todos.filter((w) => w.readyState === 1).length === 1);
  check("8 cada chat se anuncia una vez por conexión", JSON.stringify(watches(ultimo())) === '["B","A"]', watches(ultimo()));
  const viejo = FakeWebSocket.todos[FakeWebSocket.todos.length - 2];
  S().disconnect();
  const abiertos = FakeWebSocket.todos.length;
  ultimo().emitir({ type: "text_chunk", agent: "quo", content: "tarde", session_id: "A" });
  ultimo().onclose?.({ code: 1000 });
  viejo.onclose?.({ code: 1006 });
  await pausa(40);
  check("8 cerrado: ni eventos ni reconexiones", FakeWebSocket.todos.length === abiertos && !textos().endsWith("tarde"));
}

if (fallos.length) {
  console.error(`agent-reconnect: FALLA (${fallos.length}/${hechas})\n  · ${fallos.join("\n  · ")}`);
  process.exit(1);
}
console.log(`agent-reconnect: OK (${hechas})`);
process.exit(0);
