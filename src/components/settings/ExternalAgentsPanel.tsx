"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, Copy, Eye, EyeOff, Loader2, RefreshCw, X } from "lucide-react";
import {
  fetchMcpServerStatus,
  fetchMcpSnippets,
  forgetExternalSession,
  revealMcpToken,
  rotateMcpToken,
  setMcpServerEnabled,
  type McpServerStatus,
  type McpSnippet,
} from "@/lib/mcp-server-api";
import { useExternalAgents } from "@/stores/externalAgents";

// ── Studio como servidor MCP local (ADR 0006) ───────────────────────────────────
//
// Distinto de `McpServersPanel` (Studio como CLIENTE de servidores MCP ajenos): aquí se
// habilita que agentes EXTERNOS (Claude Code, Claude Desktop, Cursor, Codex…) usen las
// herramientas de QUO contra este Studio. El token sólo sale por aquí (JWT de Studio);
// las acciones consecuentes siguen pidiendo aprobación en esta ventana.

const BOX_STYLE = { backgroundColor: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.06)" } as const;
const BTN_STYLE = { backgroundColor: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)", color: "#fff" } as const;

function mask(token: string): string {
  return token.length > 10 ? `${token.slice(0, 6)}${"•".repeat(18)}${token.slice(-4)}` : "••••";
}

export function ExternalAgentsPanel() {
  const [status, setStatus] = useState<McpServerStatus | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [snippets, setSnippets] = useState<McpSnippet[] | null>(null);
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const liveSessions = useExternalAgents((s) => s.sessions);
  const activity = useExternalAgents((s) => s.activity);

  const loadDetails = useCallback(async () => {
    const [tok, snips] = await Promise.all([revealMcpToken(), fetchMcpSnippets()]);
    setToken(tok);
    setSnippets(snips);
  }, []);

  // Carga inicial vía promesa (nunca setState síncrono en el efecto — React 19).
  useEffect(() => {
    let cancelado = false;
    void fetchMcpServerStatus().then(async (st) => {
      if (cancelado) return;
      setStatus(st);
      if (st?.enabled) {
        try {
          const [tok, snips] = await Promise.all([revealMcpToken(), fetchMcpSnippets()]);
          if (!cancelado) {
            setToken(tok);
            setSnippets(snips);
          }
        } catch (e) {
          if (!cancelado) setError((e as Error).message);
        }
      }
    });
    return () => {
      cancelado = true;
    };
  }, []);

  const onToggle = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await setMcpServerEnabled(enabled);
      setStatus(await fetchMcpServerStatus());
      if (enabled) await loadDetails();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onRotate = async () => {
    setConfirmRotate(false);
    setBusy(true);
    setError(null);
    try {
      await rotateMcpToken();
      await loadDetails();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      setError("No se pudo copiar al portapapeles");
    }
  };

  const sessions = liveSessions.length > 0 ? liveSessions : (status?.sessions ?? []);
  const recent = activity.filter((a) => a.type === "tool_end").slice(-8).reverse();

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Bot size={13} className="text-white/50" />
        <label className="text-[11px] uppercase tracking-widest text-white/40">
          Agentes externos (Studio como servidor MCP)
        </label>
      </div>

      {status === null ? (
        <p className="text-[10px] text-white/30">cargando…</p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-[12px] text-white/80">
            <input
              type="checkbox"
              checked={status.enabled}
              disabled={busy || status.env_locked}
              onChange={(e) => void onToggle(e.target.checked)}
            />
            Permitir que agentes externos usen las herramientas de QUO
            {busy && <Loader2 size={12} className="animate-spin text-white/50" />}
          </label>
          {status.env_locked && (
            <p className="text-[10px] leading-relaxed" style={{ color: "var(--warning)" }}>
              Fijado por el entorno (QUASAR_MCP_SERVER_ENABLED); no se puede cambiar desde aquí.
            </p>
          )}
          <p className="text-[10px] text-white/35 leading-relaxed">
            Sólo local: escucha en <span className="font-mono">{status.url}</span>. Studio debe estar
            abierto. Las acciones con consecuencias o coste piden tu aprobación en esta ventana.
          </p>

          {status.enabled && (
            <>
              {/* Token */}
              <div className="rounded-lg px-3 py-2 text-[11px]" style={BOX_STYLE}>
                <div className="mb-1 text-white/40">Token de acceso</div>
                <div className="flex items-center gap-2">
                  <span className="flex-1 break-all font-mono text-white/85">
                    {token ? (showToken ? token : mask(token)) : "…"}
                  </span>
                  <button type="button" aria-label={showToken ? "Ocultar token" : "Mostrar token"}
                    onClick={() => setShowToken((v) => !v)} className="text-white/50 hover:text-white/90">
                    {showToken ? <EyeOff size={12} /> : <Eye size={12} />}
                  </button>
                  <button type="button" aria-label="Copiar token" disabled={!token}
                    onClick={() => token && void copy("token", token)} className="text-white/50 hover:text-white/90">
                    <Copy size={12} />
                  </button>
                  <button type="button" aria-label="Rotar token" disabled={busy}
                    onClick={() => setConfirmRotate(true)} className="text-white/50 hover:text-white/90">
                    <RefreshCw size={12} />
                  </button>
                </div>
                {copied === "token" && <div className="mt-1 text-[10px] text-white/40">copiado</div>}
                {confirmRotate && (
                  <div className="mt-2 flex items-center gap-2 text-[10px]">
                    <span className="flex-1" style={{ color: "var(--warning)" }}>
                      El token actual dejará de funcionar en todos los clientes configurados.
                    </span>
                    <button type="button" onClick={() => void onRotate()} className="rounded px-2 py-1" style={BTN_STYLE}>
                      Rotar
                    </button>
                    <button type="button" onClick={() => setConfirmRotate(false)} className="rounded px-2 py-1" style={BTN_STYLE}>
                      Cancelar
                    </button>
                  </div>
                )}
              </div>

              {/* Snippets por cliente */}
              {snippets && snippets.length > 0 && (
                <div className="rounded-lg p-2 text-[11px]" style={BOX_STYLE}>
                  <div className="mb-1.5 flex flex-wrap gap-1">
                    {snippets.map((s, i) => (
                      <button
                        key={s.client}
                        type="button"
                        onClick={() => setTab(i)}
                        className="rounded px-2 py-0.5 text-[10px]"
                        style={{
                          ...BTN_STYLE,
                          backgroundColor: i === tab ? "rgba(0,240,255,0.12)" : BTN_STYLE.backgroundColor,
                        }}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-black/30 p-2 font-mono text-[10px] text-white/80">
                    {showToken || !token
                      ? snippets[tab]?.content
                      : snippets[tab]?.content.split(token).join(mask(token))}
                  </pre>
                  <div className="mt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => snippets[tab] && void copy(`snip-${tab}`, snippets[tab].content)}
                      className="rounded px-2 py-1 text-[10px]"
                      style={BTN_STYLE}
                    >
                      <Copy size={10} className="mr-1 inline" />
                      Copiar configuración
                    </button>
                    {copied === `snip-${tab}` && <span className="text-[10px] text-white/40">copiado</span>}
                  </div>
                </div>
              )}

              {/* Sesiones */}
              <div className="space-y-1">
                <div className="text-[10px] uppercase tracking-widest text-white/30">Clientes conectados</div>
                {sessions.length === 0 ? (
                  <p className="text-[10px] text-white/30">Ninguno.</p>
                ) : (
                  sessions.map((s) => (
                    <div key={s.session_id} className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-[11px]" style={BOX_STYLE}>
                      <span className="font-mono text-white/85">{s.client}</span>
                      <span className="text-white/35">{s.client_version}</span>
                      <span className="flex-1" />
                      <button type="button" aria-label={`Olvidar ${s.client}`}
                        onClick={() => void forgetExternalSession(s.session_id)} className="text-white/40 hover:text-white/80">
                        <X size={12} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Actividad reciente */}
              {recent.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] uppercase tracking-widest text-white/30">Actividad reciente</div>
                  {recent.map((a) => (
                    <div key={`${a.ts}-${a.tool}`} className="flex items-center gap-2 text-[10px]">
                      <span style={{ color: a.ok ? "var(--success, #22c55e)" : "var(--quasar-error, #EF4444)" }}>●</span>
                      <span className="font-mono text-white/75">{a.tool}</span>
                      <span className="text-white/35">· {a.client}</span>
                      <span className="flex-1" />
                      <span className="text-white/30">{new Date(a.ts * 1000).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}

      {error && (
        <div className="text-[11px]" style={{ color: "var(--quasar-error, #EF4444)" }}>
          {error}
        </div>
      )}
    </div>
  );
}
