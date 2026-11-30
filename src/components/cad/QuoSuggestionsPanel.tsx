"use client";

// QuoSuggestionsPanel (09-28, rediseño del editor CAD; D-153, CAD-25) — la sección de sugerencias
// de QUO en la pestaña «Código»: un panel lateral de 440px con (1) la propuesta PENDIENTE sobre el
// borrador abierto, pintada con el MISMO `<OpTreeDiff/>` del árbol (diff calculado en el backend,
// «Aceptar cambios» neutro, «Rechazar» ghost, preview opcional) más el motivo y las revisiones;
// (2) la última propuesta resuelta (aceptada/rechazada/reemplazada), atenuada; (3) un composer para
// PEDIR un cambio a QUO en lenguaje llano, que viaja por el WS único del agente (`useAgentStream`,
// AG-10) con el contexto del borrador (id, nombre, rev) en el propio texto — QUO decide si llama a
// `cad_optree_edit`, y la propuesta resultante llega por el sondeo que el editor ya hace (09-19).
// La respuesta en streaming del agente se muestra aquí mismo (texto React escapado, T-05.1-38),
// nunca se aplica nada sin «Aceptar». En modo script libre QUO edita con `cad_script_edit`: el
// composer sigue abierto y la tarjeta HITL de esa tool (diff + geometría) se pinta aquí mismo
// cuando apunta a este borrador. Copy por `t` bajo `cad.quo.*` (D-162).
//
// Chat NUEVO por defecto (petición del fundador, 09-28): la primera petición desde este panel
// abre una sesión global nueva del agente (`createAgentSession` + `setSessionId`, el mismo camino
// que «Nuevo chat» del SessionPicker) titulada con el nombre del borrador, para no mezclar las
// sugerencias CAD con la conversación que hubiera en el drawer; las siguientes peticiones del
// mismo panel siguen en esa sesión. Si el backend no crea la sesión, se envía en la actual y se
// dice (nunca se finge un chat que no existe).

import { useCallback, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ChevronRight, Send } from "lucide-react";
import type { CadDraft, CadProposal, CadSchemaResponse } from "@/lib/cadGenerators";
import type { CadDocument } from "@/lib/cadDocument";
import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { useAgentStream } from "@/stores/agentStream";
import { createAgentSession, renameAgentSession } from "@/lib/agent-api";
import { OpTreeDiff } from "./OpTreeDiff";
import { HitlCard } from "@/components/agent/cockpit/HitlCard";
import { PendingConfirmCard } from "@/components/agent/cockpit/PendingConfirmCard";
import type { CadContextPayload } from "@/lib/cadQuo";
import { QuoRefImpact } from "./QuoRefImpact";

export interface QuoSuggestionsPanelProps {
  draft: CadDraft;
  doc: CadDocument;
  schema: CadSchemaResponse | null;
  /** Última propuesta conocida (cualquier estado) y la pendiente (null si no la hay). */
  proposal: CadProposal | null;
  pendingProposal: CadProposal | null;
  currentRev: number;
  busy: boolean;
  previewing: boolean;
  previewDisabledTitle: string | null;
  error: string | null;
  onAccept: () => void;
  onReject: () => void;
  onPreview: () => void;
  onClose: () => void;
  /** Modo script libre: QUO no puede proponer cambios al árbol. */
  freeMode: boolean;
  width?: number;
  /**
   * CV-6 (criterio 2): selección y vista del visor para adjuntar al mensaje (`shell/useQuoContext`).
   * Sin ella el panel no ofrece adjuntar nada.
   */
  collectContext?: (withSelection: boolean, withView: boolean) => Promise<{ payload: CadContextPayload | null; selectionFailed: boolean }>;
  hasSelection?: boolean;
  /** Nombre legible de un paso (para «Operaciones posteriores»). */
  stepLabel?: (stepId: string) => string;
}

const QUICK_KEYS = ["explain", "parametrize", "ranges", "simplify"] as const;

const cardStyle: CSSProperties = {
  background: "var(--surface-2)",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: "12px",
};

function QuoMark({ size = 26 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-lg"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        background: "rgba(58,160,255,0.16)",
        color: "var(--electric-bright)",
        fontFamily: "var(--quasar-font-display)",
        fontSize: `${Math.round(size * 0.42)}px`,
        fontWeight: 600,
        letterSpacing: "0.04em",
      }}
    >
      Q
    </span>
  );
}

function relativeTime(t: (k: string, v?: Record<string, string | number>) => string, iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return t("cad.quo.ago", { t: `${s} s` });
  if (s < 3600) return t("cad.quo.ago", { t: `${Math.round(s / 60)} min` });
  return t("cad.quo.ago", { t: `${Math.round(s / 3600)} h` });
}

export function QuoSuggestionsPanel({
  draft,
  doc,
  schema,
  proposal,
  pendingProposal,
  currentRev,
  busy,
  previewing,
  previewDisabledTitle,
  error,
  onAccept,
  onReject,
  onPreview,
  onClose,
  freeMode,
  width = 440,
  collectContext,
  hasSelection = false,
  stepLabel,
}: QuoSuggestionsPanelProps) {
  const t = useT();
  const [text, setText] = useState("");
  // CV-6: adjuntar la selección y la vista del visor (la selección, sólo si hay algo elegido).
  const [attachSelection, setAttachSelection] = useState(true);
  const [attachView, setAttachView] = useState(false);
  const [contextNotice, setContextNotice] = useState<string | null>(null);
  /** Momento del último envío desde este panel: sólo cuentan las respuestas posteriores. */
  const [sentAt, setSentAt] = useState<number | null>(null);
  const messages = useAgentStream((s) => s.messages);
  const isStreaming = useAgentStream((s) => s.isStreaming);
  const connected = useAgentStream((s) => s.connected);
  const connect = useAgentStream((s) => s.connect);
  const sendMessage = useAgentStream((s) => s.sendMessage);
  const sessionId = useAgentStream((s) => s.sessionId);
  const setSessionId = useAgentStream((s) => s.setSessionId);
  const clear = useAgentStream((s) => s.clear);
  const entries = useAgentStream((s) => s.entries);
  const confirmations = useAgentStream((s) => s.confirmations);
  const verdicts = useAgentStream((s) => s.verdicts);
  const sendConfirmation = useAgentStream((s) => s.sendConfirmation);
  /** Sesión global abierta por este panel (null hasta la primera petición); "fallback" si no se pudo crear. */
  const [ownSession, setOwnSession] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  // La última respuesta del agente POSTERIOR a nuestro envío (las anteriores son de otras conversaciones).
  const reply = useMemo(() => {
    if (sentAt === null) return null;
    const since = sentAt;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant" && m.timestamp >= since) return m;
    }
    return null;
  }, [messages, sentAt]);

  const send = useCallback(
    async (body: string) => {
      const ask = body.trim();
      if (!ask || opening) return;
      // Primera petición desde el panel ⇒ chat global NUEVO (también si el drawer cambió de chat después).
      if (ownSession === null || (ownSession !== "fallback" && sessionId !== ownSession)) {
        setOpening(true);
        const creada = await createAgentSession();
        setOpening(false);
        if (creada) {
          clear();
          setSessionId(creada.id); // sin historial que re-proyectar (patrón SessionPicker)
          setOwnSession(creada.id);
          setSessionNotice(t("cad.quo.newChat", { name: draft.name }));
          void renameAgentSession(creada.id, t("cad.quo.sessionTitle", { name: draft.name }));
        } else {
          setOwnSession("fallback");
          setSessionNotice(t("cad.quo.newChatFailed"));
        }
      }
      if (!connected) connect();
      // CV-6: selección (traducida en el backend a selector o huella) y vista de la cámara. Viajan en
      // el campo `cad_context` del mensaje; el backend las valida contra el borrador antes del turno.
      const withSel = attachSelection && hasSelection;
      let cadCtx: CadContextPayload | null = null;
      setContextNotice(null);
      if (collectContext && (withSel || attachView)) {
        setOpening(true);
        const got = await collectContext(withSel, attachView);
        setOpening(false);
        cadCtx = got.payload;
        if (got.selectionFailed) setContextNotice(t("cad.quo.attach.selectionFailed"));
      }
      setSentAt(Date.now());
      // Contexto del borrador en el propio turno: QUO usa `draft_id` para `cad_optree_edit`
      // (árbol) o `cad_script_edit` (script libre).
      const prefijo = freeMode ? "cad.quo.contextPrefixScript" : "cad.quo.contextPrefix";
      sendMessage(`${t(prefijo, { id: draft.draft_id, name: draft.name, rev: currentRev })}\n\n${ask}`,
        cadCtx ? { cad_context: cadCtx as unknown as Record<string, unknown> } : undefined);
      setText("");
    },
    [connected, connect, sendMessage, freeMode, opening, ownSession, sessionId, clear, setSessionId, draft.draft_id, draft.name, currentRev, t,
      attachSelection, attachView, hasSelection, collectContext],
  );

  const resolved = proposal && proposal.status !== "pending" ? proposal : null;
  // Edición de script de QUO pendiente sobre ESTE borrador: la misma tarjeta que el drawer y el cockpit.
  const scriptEdit = entries.find(
    (e): e is Extract<typeof e, { kind: "hitl" }> =>
      e.kind === "hitl" &&
      e.tool === "cad_script_edit" &&
      e.status === "pending" &&
      e.payload?.draft_id === draft.draft_id,
  );

  return (
    <aside
      aria-label={t("cad.quo.title")}
      className="flex h-full shrink-0 flex-col"
      style={{ width: `${width}px`, background: "var(--surface-1)", borderLeft: "1px solid rgba(255,255,255,0.12)" }}
    >
      <div className="flex shrink-0 items-center gap-2.5" style={{ height: "44px", padding: "0 10px 0 14px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <QuoMark size={24} />
        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", fontWeight: 600, color: "var(--ink-primary)" }}>{t("cad.quo.title")}</span>
        {pendingProposal ? <Badge tone="warn">{t("cad.quo.pendingCount", { n: 1 })}</Badge> : null}
        <span className="flex-1" />
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)" }}>{t("cad.quo.scope")}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("cad.quo.close")}
          title={t("cad.quo.close")}
          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          style={{ background: "transparent", border: "none", color: "var(--ink-dim)", padding: 0 }}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {pendingProposal ? (
          <article className="flex flex-col gap-2.5 p-3" style={{ ...cardStyle, border: "1px solid rgba(245,158,11,0.35)" }} data-proposal-id={pendingProposal.proposal_id}>
            <div className="flex items-center gap-2">
              <QuoMark />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate" style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}>
                  {t("cad.quo.proposalTitle", { n: pendingProposal.diff.n_changes })}
                </span>
                <span className="truncate" style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)" }}>
                  {relativeTime(t, pendingProposal.created_at)}
                  {" · "}
                  {t("cad.quo.revs", { base: pendingProposal.base_rev, rev: currentRev })}
                </span>
              </div>
              <Badge tone="warn">{t("cad.quo.statusPending")}</Badge>
            </div>
            <OpTreeDiff
              proposal={pendingProposal}
              doc={doc}
              schema={schema}
              currentRev={currentRev}
              busy={busy}
              previewing={previewing}
              previewDisabledTitle={previewDisabledTitle}
              error={error}
              onAccept={onAccept}
              onReject={onReject}
              onPreview={onPreview}
            />
            <QuoRefImpact raw={pendingProposal.ref_impact} stepLabel={stepLabel} />
            {(pendingProposal.sketch_notes ?? []).map((note, i) => (
              <Notice key={i} tone="warn">{note}</Notice>
            ))}
          </article>
        ) : scriptEdit ? (
          <PendingConfirmCard confirmation={confirmations[scriptEdit.confirmId]} live offline={!connected}>
            <HitlCard
              confirmId={scriptEdit.confirmId}
              tool={scriptEdit.tool}
              hint={scriptEdit.hint}
              status={scriptEdit.status}
              mode={confirmations[scriptEdit.confirmId]?.mode}
              disabled={!connected}
              verdicts={verdicts}
              payload={scriptEdit.payload}
              onRespond={(approved, payload) => sendConfirmation(scriptEdit.confirmId, approved, payload)}
              compact
            />
            <div className="px-3 pb-3">
              <QuoRefImpact raw={(scriptEdit.payload as Record<string, unknown> | undefined)?.ref_impact} stepLabel={stepLabel} />
            </div>
          </PendingConfirmCard>
        ) : (
          <div className="flex flex-col gap-1 rounded-xl px-3 py-2.5" style={cardStyle}>
            <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              {freeMode ? t("cad.quo.freeModeNote") : t("cad.quo.noPending")}
            </span>
          </div>
        )}

        {resolved ? (
          <article
            className="flex items-center gap-2 rounded-xl px-3 py-2.5"
            style={{ border: "1px dashed rgba(255,255,255,0.12)", opacity: 0.85 }}
            data-proposal-id={resolved.proposal_id}
          >
            <QuoMark size={22} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate" style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", fontWeight: 500, color: "var(--ink-muted)" }}>
                {resolved.note || t("cad.quo.proposalTitle", { n: resolved.diff.n_changes })}
              </span>
              <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)" }}>
                {relativeTime(t, resolved.resolved_at ?? resolved.created_at)}
                {resolved.status === "accepted" ? ` · ${t("cad.quo.undoHint")}` : ""}
              </span>
            </div>
            <Badge tone={resolved.status === "accepted" ? "ok" : "dim"}>{t(`cad.quo.status.${resolved.status}`)}</Badge>
          </article>
        ) : null}

        {reply || (isStreaming && sentAt !== null) ? (
          <article className="flex flex-col gap-2 p-3" style={cardStyle} aria-live="polite">
            <div className="flex items-center gap-2">
              <QuoMark />
              <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", fontWeight: 600, color: "var(--ink-primary)" }}>{t("cad.quo.replyTitle")}</span>
              {isStreaming ? <Badge tone="dim">{t("cad.quo.replying")}</Badge> : null}
            </div>
            {/* Texto del agente como texto React escapado (T-05.1-38): nunca markdown ni HTML. */}
            <p
              style={{
                margin: 0,
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "12.5px",
                lineHeight: 1.5,
                color: "var(--ink-muted)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                maxHeight: "40vh",
                overflow: "auto",
              }}
            >
              {reply?.content || t("cad.quo.waiting")}
            </p>
            {reply?.toolCalls?.length ? (
              <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>
                {t("cad.quo.toolsUsed", { tools: reply.toolCalls.map((c) => c.tool).join(", ") })}
              </span>
            ) : null}
          </article>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col gap-2 px-3 pb-3 pt-2.5" style={{ borderTop: "1px solid rgba(255,255,255,0.08)", background: "rgba(10,14,20,0.35)" }}>
        <div className="flex gap-1.5 overflow-x-auto">
          {QUICK_KEYS.map((k) => (
            <button
              key={k}
              type="button"
              disabled={isStreaming}
              onClick={() => void send(t(`cad.quo.quick.${k}.prompt`))}
              className="shrink-0 rounded-full px-2.5 transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                height: "26px",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "11.5px",
                color: "var(--ink-muted)",
                background: "var(--surface-2)",
                border: "1px solid rgba(255,255,255,0.12)",
                cursor: "pointer",
              }}
            >
              {t(`cad.quo.quick.${k}.label`)}
            </button>
          ))}
        </div>
        {collectContext ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1" style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "11.5px", color: "var(--ink-muted)" }}>
            <label className="inline-flex items-center gap-1.5" title={hasSelection ? undefined : t("cad.quo.attach.selectionNone")} style={{ opacity: hasSelection ? 1 : 0.5 }}>
              <input type="checkbox" checked={attachSelection && hasSelection} disabled={!hasSelection} onChange={(e) => setAttachSelection(e.target.checked)} />
              {t("cad.quo.attach.selection")}
            </label>
            <label className="inline-flex items-center gap-1.5" title={t("cad.quo.attach.viewHint")}>
              <input type="checkbox" checked={attachView} onChange={(e) => setAttachView(e.target.checked)} />
              {t("cad.quo.attach.view")}
            </label>
          </div>
        ) : null}
        <form
          className="flex items-end gap-2 rounded-[10px] px-3 py-2"
          style={{ background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.12)" }}
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void send(text);
              }
            }}
            rows={2}
            placeholder={t("cad.quo.placeholder")}
            aria-label={t("cad.quo.askLabel")}
            className="min-w-0 flex-1 resize-none bg-transparent outline-none disabled:cursor-not-allowed"
            style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", lineHeight: 1.5, color: "var(--ink-primary)", border: "none", padding: 0 }}
          />
          <button
            type="submit"
            disabled={isStreaming || opening || !text.trim()}
            aria-label={t("cad.quo.send")}
            title={`${t("cad.quo.send")} (Ctrl+Enter)`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: "var(--electric)", border: "1px solid var(--electric)", color: "var(--surface-0)", padding: 0 }}
          >
            <Send size={15} aria-hidden="true" />
          </button>
        </form>
        {contextNotice ? (
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--warning)" }}>{contextNotice}</span>
        ) : null}
        {sessionNotice ? (
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: ownSession === "fallback" ? "var(--warning)" : "var(--electric-bright)" }}>{sessionNotice}</span>
        ) : null}
        {!connected ? (
          <span className="inline-flex items-center gap-1.5" style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--warning)" }}>
            <AlertTriangle size={12} aria-hidden="true" />
            {t("cad.quo.disconnected")}
          </span>
        ) : null}
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{t("cad.quo.disclaimer")}</span>
      </div>
      {error && !pendingProposal ? (
        <div className="px-3 pb-3">
          <Notice tone="err">{error}</Notice>
        </div>
      ) : null}
    </aside>
  );
}

export default QuoSuggestionsPanel;
