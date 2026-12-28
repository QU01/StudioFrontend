// Qué tiene abierto el usuario junto al panel de QUO. Una vista lo publica mientras está activa y el panel lo enseña
// sobre la caja de texto y lo adjunta al enviar. Sin contexto el panel funciona exactamente igual que siempre.
import { create } from "zustand";
import type { SendMessageOptions } from "@/lib/agent-api";

export interface ChatContext {
  label: string;
  /** Aviso con una acción: p. ej. «este chat no es el del notebook». */
  notice?: { text: string; action: string; run: () => void };
  /** Se llama justo antes de enviar: guarda lo pendiente, elige el chat y devuelve los campos del turno. */
  prepare: () => Promise<SendMessageOptions>;
}

interface ChatContextState {
  context: ChatContext | null;
  /** Hay texto a medias en el panel: cambiar de chat por detrás lo mandaría al que no es. */
  hasDraft: boolean;
}

export const useChatContext = create<ChatContextState>(() => ({ context: null, hasDraft: false }));
