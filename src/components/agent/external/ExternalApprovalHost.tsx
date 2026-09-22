"use client";

import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { HitlCard } from "@/components/agent/cockpit/HitlCard";
import { respondExternalApproval, subscribeStudioEvents } from "@/lib/mcp-server-api";
import { useExternalAgents } from "@/stores/externalAgents";

// ── Aprobaciones de agentes externos (ADR 0006, D-173) ──────────────────────────
//
// Montado UNA vez en la página principal (no dentro del chat): un agente externo puede
// pedir aprobación esté el usuario donde esté. Reutiliza la MISMA `HitlCard` que QUO —
// el control de una ejecución no puede depender de quién la pida — con una cabecera que
// deja claro que la petición viene de fuera (cliente MCP + cuenta atrás).

const EMPTY_VERDICTS = {};

function formatRemaining(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function ExternalApprovalHost() {
  const approvals = useExternalAgents((s) => s.approvals);
  const apply = useExternalAgents((s) => s.apply);
  const dropApproval = useExternalAgents((s) => s.dropApproval);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => subscribeStudioEvents(apply), [apply]);

  useEffect(() => {
    if (approvals.length === 0) return;
    const id = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, [approvals.length]);

  if (approvals.length === 0) return null;

  const respond = async (id: string, approved: boolean) => {
    setBusy(id);
    const ok = await respondExternalApproval(id, approved);
    setBusy(null);
    // 404 = ya resuelta (otra ventana, timeout): la card sobra igualmente.
    if (!ok) dropApproval(id);
  };

  return (
    <div
      className="fixed bottom-4 right-4 z-[60] flex max-h-[80vh] w-[440px] flex-col gap-3 overflow-y-auto"
      role="region"
      aria-label="Aprobaciones pedidas por agentes externos"
    >
      {approvals.map((a) => (
        <div
          key={a.id}
          className="rounded-xl p-2 shadow-2xl"
          style={{ backgroundColor: "var(--surface-1, #0b0d12)", border: "1px solid var(--warning, #f5a524)" }}
        >
          <div className="mb-1.5 flex items-center gap-2 px-1 text-[11px] text-white/70">
            <Bot size={13} />
            <span className="font-semibold">Agente externo</span>
            <span className="font-mono text-white/50">· {a.client}</span>
            <span className="flex-1" />
            <span className="font-mono text-white/50">expira en {formatRemaining(a.expires_at - now)}</span>
          </div>
          <div className={busy === a.id ? "pointer-events-none opacity-60" : undefined}>
            <HitlCard
              confirmId={a.id}
              tool={a.tool}
              hint={a.hint}
              status="pending"
              verdicts={EMPTY_VERDICTS}
              payload={a.payload && typeof a.payload === "object" ? (a.payload as Record<string, unknown>) : undefined}
              onRespond={(approved) => void respond(a.id, approved)}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
