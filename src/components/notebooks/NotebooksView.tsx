"use client";

// Sección Notebooks (ADR 0023). Montada oculta como las demás: con `active` en falso no sondea, no arranca kernels y
// suelta el canal de eventos; al volver recibe sólo lo que se perdió.
import { useEffect } from "react";
import { useNotebook } from "@/stores/notebook";
import { NotebookEditor } from "./NotebookEditor";
import { NotebookHome } from "./NotebookHome";

export function NotebooksView({ active }: { active: boolean }) {
  const openId = useNotebook((s) => s.openId);
  const { open, close, setVisible } = useNotebook.getState();
  useEffect(() => setVisible(active), [active, setVisible]);
  return openId ? (
    <NotebookEditor key={openId} active={active} onBack={() => void close()} onOpen={(id) => void close().then(() => open(id))} />
  ) : (
    <div className="h-full overflow-y-auto"><NotebookHome active={active} onOpen={open} /></div>
  );
}
