"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plug, Trash2 } from "lucide-react";
import {
  installMcpServer,
  listMcpServers,
  patchMcpServer,
  probeMcpServer,
  removeMcpServer,
  type McpServerInput,
  type McpServerView,
  type McpTransport,
} from "@/lib/agent-api";

// ── Servidores MCP externos (ADR 0005, D-165) ───────────────────────────────────
//
// Los SECRETOS (variables de entorno, cabeceras) entran por aquí y nunca por el chat: el
// backend los persiste y sólo devuelve sus CLAVES. El flujo es «Probar» (handshake que
// lista las herramientas) → «Instalar» (persiste esa lista exacta). Cada herramienta
// instalada pedirá aprobación por llamada salvo que el servidor se marque de sólo lectura.

const INPUT_STYLE = {
  backgroundColor: "var(--surface-3)",
  border: "1px solid rgba(255,255,255,0.08)",
  color: "#fff",
} as const;

function parseKv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const idx = line.indexOf("=");
    if (idx <= 0) continue;
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

function parseArgs(text: string): string[] {
  return text
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function McpServersPanel() {
  const [servers, setServers] = useState<McpServerView[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<McpTransport>("stdio");
  const [command, setCommand] = useState("npx");
  const [args, setArgs] = useState("-y @modelcontextprotocol/server-everything");
  const [url, setUrl] = useState("");
  const [env, setEnv] = useState("");
  const [headers, setHeaders] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  const [probed, setProbed] = useState<{ name: string; description: string }[] | null>(null);
  const [busy, setBusy] = useState<"probe" | "install" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const res = await listMcpServers();
    setServers(res.servers);
    setEnabled(res.enabled);
  }, []);

  // Carga inicial vía promesa (nunca setState síncrono en el efecto — React 19).
  useEffect(() => {
    let cancelado = false;
    void listMcpServers().then((res) => {
      if (cancelado) return;
      setServers(res.servers);
      setEnabled(res.enabled);
    });
    return () => {
      cancelado = true;
    };
  }, []);

  const input = (): McpServerInput => ({
    name: name.trim().toLowerCase(),
    transport,
    command: transport === "stdio" ? command.trim() : undefined,
    args: transport === "stdio" ? parseArgs(args) : [],
    env: transport === "stdio" ? parseKv(env) : {},
    url: transport !== "stdio" ? url.trim() : undefined,
    headers: transport !== "stdio" ? parseKv(headers) : {},
    read_only: readOnly,
  });

  const onProbe = async () => {
    setBusy("probe");
    setError(null);
    setProbed(null);
    const res = await probeMcpServer(input());
    setBusy(null);
    if ("error" in res) setError(res.error);
    else setProbed(res.tools);
  };

  const onInstall = async () => {
    setBusy("install");
    setError(null);
    const res = await installMcpServer(input());
    setBusy(null);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    setProbed(null);
    setName("");
    await reload();
  };

  const onRemove = async (n: string) => {
    if (await removeMcpServer(n)) await reload();
  };

  const onToggle = async (n: string, patch: { enabled?: boolean; read_only?: boolean }) => {
    if (await patchMcpServer(n, patch)) await reload();
  };

  const canProbe = name.trim().length >= 2 && (transport === "stdio" ? command.trim() : url.trim());

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Plug size={13} className="text-white/50" />
        <label className="text-[11px] uppercase tracking-widest text-white/40">Servidores MCP externos</label>
      </div>
      {!enabled && (
        <p className="text-[10px] leading-relaxed" style={{ color: "var(--warning)" }}>
          Desactivados por configuración (QUASAR_MCP_ENABLED=0). Los instalados no se cargarán.
        </p>
      )}

      {/* Instalados */}
      {servers === null ? (
        <p className="text-[10px] text-white/30">cargando…</p>
      ) : servers.length === 0 ? (
        <p className="text-[10px] text-white/30 leading-relaxed">
          Ninguno todavía. Las herramientas de un servidor se llaman <code>mcp_&lt;nombre&gt;_&lt;tool&gt;</code>.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {servers.map((s) => (
            <li
              key={s.name}
              className="rounded-lg px-3 py-2 text-[11px]"
              style={{ backgroundColor: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.06)" }}
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-white/90">{s.name}</span>
                <span className="text-white/35">{s.transport}</span>
                <span className="text-white/35">· {s.tools.length} tools</span>
                <span className="flex-1" />
                <label className="flex items-center gap-1 text-white/50">
                  <input type="checkbox" checked={s.enabled} onChange={(e) => void onToggle(s.name, { enabled: e.target.checked })} />
                  activo
                </label>
                <label className="flex items-center gap-1 text-white/50">
                  <input type="checkbox" checked={s.read_only} onChange={(e) => void onToggle(s.name, { read_only: e.target.checked })} />
                  sólo lectura
                </label>
                <button
                  type="button"
                  onClick={() => void onRemove(s.name)}
                  aria-label={`Quitar ${s.name}`}
                  className="text-white/40 hover:text-white/80"
                >
                  <Trash2 size={12} />
                </button>
              </div>
              <div className="mt-1 font-mono text-[10px] text-white/40 break-all">
                {s.transport === "stdio" ? [s.command, ...s.args].join(" ") : s.url}
              </div>
              {(s.env_keys.length > 0 || s.header_keys.length > 0) && (
                <div className="mt-0.5 text-[10px] text-white/30">
                  secretos: {[...s.env_keys, ...s.header_keys].join(", ")} (valores ocultos)
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Alta */}
      <div className="space-y-1.5 rounded-lg p-2.5" style={{ border: "1px dashed rgba(255,255,255,0.10)" }}>
        <div className="grid grid-cols-2 gap-1.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="nombre (a-z, 0-9, _)"
            className="rounded-lg px-2 py-1.5 text-[12px] font-mono focus:outline-none"
            style={INPUT_STYLE}
          />
          <select
            value={transport}
            onChange={(e) => setTransport(e.target.value as McpTransport)}
            className="rounded-lg px-2 py-1.5 text-[12px] focus:outline-none"
            style={INPUT_STYLE}
          >
            <option value="stdio">stdio (proceso local)</option>
            <option value="http">http (streamable)</option>
            <option value="sse">sse</option>
          </select>
        </div>
        {transport === "stdio" ? (
          <>
            <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="comando (npx, uvx, python)" className="w-full rounded-lg px-2 py-1.5 text-[12px] font-mono focus:outline-none" style={INPUT_STYLE} />
            <input value={args} onChange={(e) => setArgs(e.target.value)} placeholder="argumentos separados por espacio" className="w-full rounded-lg px-2 py-1.5 text-[12px] font-mono focus:outline-none" style={INPUT_STYLE} />
            <textarea value={env} onChange={(e) => setEnv(e.target.value)} placeholder={"variables de entorno, una por línea: API_KEY=…"} rows={2} className="w-full rounded-lg px-2 py-1.5 text-[12px] font-mono focus:outline-none" style={INPUT_STYLE} />
          </>
        ) : (
          <>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://servidor/mcp" className="w-full rounded-lg px-2 py-1.5 text-[12px] font-mono focus:outline-none" style={INPUT_STYLE} />
            <textarea value={headers} onChange={(e) => setHeaders(e.target.value)} placeholder={"cabeceras, una por línea: Authorization=Bearer …"} rows={2} className="w-full rounded-lg px-2 py-1.5 text-[12px] font-mono focus:outline-none" style={INPUT_STYLE} />
          </>
        )}
        <label className="flex items-center gap-2 text-[11px] text-white/60">
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} />
          Sólo lectura (sus herramientas no pedirán aprobación por llamada)
        </label>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => void onProbe()}
            disabled={!canProbe || busy !== null}
            className="flex-1 rounded-lg py-1.5 text-[12px] font-semibold disabled:opacity-40"
            style={{ backgroundColor: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)", color: "#fff" }}
          >
            {busy === "probe" ? <Loader2 size={12} className="inline animate-spin" /> : "Probar"}
          </button>
          <button
            type="button"
            onClick={() => void onInstall()}
            disabled={!probed || busy !== null}
            className="flex-1 rounded-lg py-1.5 text-[12px] font-semibold disabled:opacity-40"
            style={{ backgroundColor: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)", color: "#fff" }}
          >
            {busy === "install" ? <Loader2 size={12} className="inline animate-spin" /> : "Instalar"}
          </button>
        </div>
        {probed && (
          <div className="text-[10px] text-white/50 leading-relaxed">
            {probed.length} herramientas descubiertas:{" "}
            <span className="font-mono text-white/70">{probed.map((t) => t.name).join(", ")}</span>
          </div>
        )}
        {error && (
          <div className="text-[11px]" style={{ color: "var(--quasar-error, #EF4444)" }}>
            {error}
          </div>
        )}
        <p className="text-[10px] text-white/30 leading-relaxed">
          Los secretos se guardan en el workspace local y nunca vuelven al navegador ni al chat.
        </p>
      </div>
    </div>
  );
}
