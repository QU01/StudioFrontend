"use client";

// El notebook y el panel de QUO. El chat activo es uno solo en toda la aplicación, así que nada aquí lo cambia por
// detrás si hay un turno en marcha o texto a medias: se avisa y decide el usuario.
import { useEffect } from "react";
import { createAgentSession, hasActiveChatService, listAgentSessions, renameAgentSession } from "@/lib/agent-api";
import { agentOpenChat } from "@/lib/agent-events";
import { useT } from "@/lib/i18n";
import { useAgentStream } from "@/stores/agentStream";
import { useChatContext } from "@/stores/chatContext";
import { useNotebook } from "@/stores/notebook";

export function useNotebookChat(active: boolean): void {
  const t = useT();
  const id = useNotebook((s) => s.doc?.id ?? null);
  const name = useNotebook((s) => s.doc?.name ?? "");
  const linked = useNotebook((s) => s.doc?.chatSessionId ?? null);
  const position = useNotebook((s) => (s.doc ? s.doc.cells.findIndex((c) => c.id === s.activeId) + 1 : 0));
  const current = useAgentStream((s) => s.sessionId);

  // Al abrir: enseña el panel (si hay proveedor) y vuelve a su chat, si existe y no se interrumpe nada.
  useEffect(() => {
    if (!active || !id) return;
    let alive = true;
    void hasActiveChatService().then((ok) => alive && ok && agentOpenChat());
    const chat = useNotebook.getState().doc?.chatSessionId;
    if (chat) {
      void listAgentSessions().then((sessions) => {
        if (!alive || !sessions.length) return; // vacía también si falló la lectura: no es prueba de que se borrara
        if (!sessions.some((s) => s.id === chat)) {
          void useNotebook.getState().linkChat(null).catch(() => undefined); // el chat se borró: el próximo mensaje crea otro
          return;
        }
        const stream = useAgentStream.getState();
        if (!stream.isStreaming && !stream.queuedMessages.length && !useChatContext.getState().hasDraft) void stream.switchSession(chat);
      });
    }
    return () => {
      alive = false;
    };
  }, [active, id]);

  useEffect(() => {
    if (!active || !id) return;
    const prepare = async () => {
      const notebook = useNotebook.getState();
      await notebook.flush(); // QUO lee del backend: lo que se ve en pantalla tiene que estar allí
      const doc = notebook.doc && useNotebook.getState().doc;
      if (doc && !doc.chatSessionId) {
        const stream = useAgentStream.getState();
        // Un chat vacío, o con ficheros ya adjuntos a este mensaje, se queda como el del notebook: los adjuntos viven en
        // la carpeta de SU chat y crear otro los perdería.
        const adopt = stream.messages.length === 0 || stream.pendingAttachments.length > 0;
        const chat = adopt ? await stream.ensureSession() : ((await createAgentSession())?.id ?? null);
        if (chat) {
          if (!adopt) {
            stream.clear();
            stream.setSessionId(chat);
          }
          if (stream.messages.length === 0 || !adopt) void renameAgentSession(chat, t("notebooks.chat.sessionTitle", { name: doc.name }));
          await notebook.linkChat(chat).catch(() => undefined);
        } else {
          notebook.setProblem({ code: "generic", message: t("notebooks.chat.createFailed") });
        }
      }
      // `pipeline_target: null` explícito: sin él el envío adjunta el pipeline que esté abierto.
      return { notebook_context: { notebook_id: id, active_cell_id: useNotebook.getState().activeId }, pipeline_target: null };
    };
    useChatContext.setState({
      context: {
        label: position ? t("notebooks.chat.contextCell", { name, n: position }) : t("notebooks.chat.context", { name }),
        ...(linked && current !== linked
          ? { notice: { text: t("notebooks.chat.otherChat"), action: t("notebooks.chat.switch"), run: () => void useAgentStream.getState().switchSession(linked) } }
          : {}),
        prepare,
      },
    });
    return () => useChatContext.setState({ context: null });
  }, [active, id, name, linked, current, position, t]);
}
