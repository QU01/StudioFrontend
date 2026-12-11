// arnes-projects.mts (ADR 0018) — harness de los proyectos del agente en el frontend.
//
// Qué fija:
//   1. `groupSessionsByProject`: cada chat va a su proyecto; un chat con un `project_id` que no
//      está en la lista cae a sueltos (nunca desaparece); los proyectos con chats van primero,
//      por el chat más reciente, y los vacíos detrás.
//   2. `filterGrouped`: un proyecto cuyo nombre coincide entra con todos sus chats; si no, sólo
//      con los chats que coinciden; los chats sin título se buscan por el título por defecto.
//   3. Cliente: `createAgentSession()` sin argumento hace un POST SIN cuerpo (como siempre) y con
//      `projectId` manda `{project_id}`; `convertSessionToProject` devuelve el `detail` del 409
//      como error legible; `listAgentProjects` descarta filas mal formadas.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-projects.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX.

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

interface Llamada {
  url: string;
  method: string;
  body: string | undefined;
}
const llamadas: Llamada[] = [];
let respuesta: { status: number; body: unknown } = { status: 200, body: {} };
g.fetch = async (url: string, init: RequestInit = {}) => {
  llamadas.push({ url: String(url), method: init.method ?? "GET", body: init.body as string | undefined });
  return new Response(JSON.stringify(respuesta.body), {
    status: respuesta.status,
    headers: { "Content-Type": "application/json" },
  });
};

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────
const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { groupSessionsByProject, filterGrouped } = await import("@/lib/agentProjects");
const api = await import("@/lib/agent-api");
type AgentSession = import("@/lib/agent-api").AgentSession;
type AgentProject = import("@/lib/agent-api").AgentProject;

const proyecto = (id: string, name: string): AgentProject => ({ id, name, description: "", created: null, sessions: [] });
const chat = (id: string, title: string, t: number, project_id: string | null = null): AgentSession => ({
  id,
  title,
  last_update_time: t,
  project_id,
});

// ── 1 · Agrupación ───────────────────────────────────────────────────────────────────────
{
  const proyectos = [proyecto("pa", "Avión"), proyecto("pb", "Barco"), proyecto("pv", "Vacío")];
  const chats = [
    chat("c1", "Requisitos", 300, "pb"),
    chat("c2", "Suelto", 250),
    chat("c3", "ConOps", 200, "pa"),
    chat("c4", "Misión", 100, "pb"),
    chat("c5", "Huérfano", 50, "borrado"),
  ];
  const r = groupSessionsByProject(chats, proyectos);
  check("1 orden de proyectos", r.projects.map((x) => x.project.id).join() === "pb,pa,pv", r.projects.map((x) => x.project.id).join());
  check("1 chats del proyecto en orden", r.projects[0].sessions.map((s) => s.id).join() === "c1,c4");
  check("1 proyecto vacío presente", r.projects[2].sessions.length === 0);
  check("1 sueltos incluyen el huérfano", r.loose.map((s) => s.id).join() === "c2,c5", r.loose.map((s) => s.id).join());
  check("1 sin proyectos: todo suelto", groupSessionsByProject(chats, []).loose.length === chats.length);
}

// ── 2 · Búsqueda ─────────────────────────────────────────────────────────────────────────
{
  const proyectos = [proyecto("pa", "Avión solar"), proyecto("pb", "Barco")];
  const chats = [
    chat("c1", "Requisitos", 3, "pa"),
    chat("c2", "ConOps", 2, "pa"),
    chat("c3", "Requisitos del casco", 1, "pb"),
    chat("c4", "", 0),
  ];
  const grupos = groupSessionsByProject(chats, proyectos);
  const porNombre = filterGrouped(grupos, "solar");
  check("2 nombre de proyecto: todos sus chats", porNombre.projects.length === 1 && porNombre.projects[0].sessions.length === 2);
  const porChat = filterGrouped(grupos, "requisitos");
  check(
    "2 por chat: sólo los que coinciden",
    porChat.projects.map((x) => `${x.project.id}:${x.sessions.map((s) => s.id).join("+")}`).join() === "pa:c1,pb:c3",
  );
  check("2 sin título se busca por el defecto", filterGrouped(grupos, "nuevo", "Chat nuevo").loose.map((s) => s.id).join() === "c4");
  check("2 consulta vacía no filtra", filterGrouped(grupos, "  ") === grupos);
}

// ── 3 · Cliente ──────────────────────────────────────────────────────────────────────────
{
  respuesta = { status: 200, body: { id: "s1", title: "Chat nuevo", last_update_time: 1, project_id: null } };
  llamadas.length = 0;
  await api.createAgentSession();
  check("3 sin proyecto: POST sin cuerpo", llamadas[0]?.method === "POST" && llamadas[0]?.body === undefined, JSON.stringify(llamadas[0]));

  llamadas.length = 0;
  await api.createAgentSession("pa");
  check("3 con proyecto: cuerpo {project_id}", llamadas[0]?.body === JSON.stringify({ project_id: "pa" }), JSON.stringify(llamadas[0]));

  respuesta = { status: 409, body: { detail: "el chat ya pertenece a un proyecto" } };
  const conflicto = await api.convertSessionToProject("s1");
  check("3 conversión 409: error legible", conflicto.project === null && conflicto.error === "el chat ya pertenece a un proyecto", JSON.stringify(conflicto));

  respuesta = { status: 200, body: { id: "p9", name: "Convertido", description: "", created: null, sessions: ["s1"] } };
  llamadas.length = 0;
  const ok = await api.convertSessionToProject("s1");
  check("3 conversión OK", ok.error === null && ok.project?.id === "p9");
  check("3 conversión: cuerpo from_session", llamadas[0]?.body === JSON.stringify({ from_session: "s1" }), JSON.stringify(llamadas[0]));

  respuesta = { status: 200, body: { projects: [{ id: "p1", name: "Bien" }, { name: "sin id" }, null] } };
  const lista = await api.listAgentProjects();
  check("3 lista descarta filas mal formadas", lista.length === 1 && lista[0].id === "p1", JSON.stringify(lista));

  respuesta = { status: 409, body: { detail: { message: "x", sessions: ["s1"] } } };
  check("3 borrar con chats: false", (await api.deleteAgentProject("p1")) === false);
}

// ── 4 · «Abrir en…» ──────────────────────────────────────────────────────────────────────
{
  respuesta = { status: 200, body: { openers: { explorer: true, vscode: false, devin: "sí", terminal: true } } };
  const disp = await api.getWorkspaceOpeners();
  check("4 disponibles: sólo `true` cuenta", disp.explorer && !disp.vscode && !disp.devin && disp.terminal, JSON.stringify(disp));

  respuesta = { status: 500, body: {} };
  const caido = await api.getWorkspaceOpeners();
  check("4 backend caído: todo false", !Object.values(caido).some(Boolean));

  respuesta = { status: 200, body: { ok: true } };
  llamadas.length = 0;
  check("4 abrir OK: null", (await api.openSessionWorkspace("s1", "vscode")) === null);
  check(
    "4 abrir: POST con {target}",
    llamadas[0]?.url.endsWith("/api/agent/sessions/s1/workspace/open") && llamadas[0]?.body === JSON.stringify({ target: "vscode" }),
    JSON.stringify(llamadas[0]),
  );

  respuesta = { status: 409, body: { detail: "Visual Studio Code no está instalado" } };
  check("4 abrir 409: detalle legible", (await api.openSessionWorkspace("s1", "vscode")) === "Visual Studio Code no está instalado");
}

// ── Resultado ────────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-projects: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-projects: OK");
process.exit(0);
