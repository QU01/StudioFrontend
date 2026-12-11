"use client";

// useScriptToOps (CV-6, criterio 3) — «Convertir en operaciones» de un paso `script` encadenado
// simple. El backend reconoce el bloque por AST con lista blanca cerrada y compara en el worker el
// sólido del árbol convertido con el del script; sólo si coinciden devuelve el árbol. Aquí se
// aplica como UNA edición (`replaceTree`: un Ctrl+Z la deshace) por el camino de siempre
// (autoguardado con `rev`). Si no se reconoce o no coincide, el script queda intacto y se dice por qué.

import { useCallback, useRef, useState } from "react";
import { scriptStepToOps } from "@/lib/cadGenerators";
import { replaceTree, withRequiredVersion, type CadDocument } from "@/lib/cadDocument";
import type { Translate } from "@/lib/i18n";

export interface UseScriptToOpsOptions {
  t: Translate;
  draftId: string;
  sessionId: string;
  docRef: { current: CadDocument };
  edit: (key: string | null, fn: (d: CadDocument) => CadDocument) => boolean;
  /** Cierra la herramienta abierta (el panel del paso script) antes de sustituir el árbol. */
  closeTool: () => void;
}

export interface ScriptToOpsNotice {
  tone: "info" | "ok" | "warn";
  text: string;
}

export function useScriptToOps(o: UseScriptToOpsOptions) {
  const { t, draftId, sessionId, docRef, edit, closeTool } = o;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<ScriptToOpsNotice | null>(null);
  const running = useRef(false);

  const run = useCallback(
    async (stepId: string) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      setNotice({ tone: "info", text: t("cad.script.toOps.busy") });
      const before = docRef.current.tree;
      const out = await scriptStepToOps(draftId, stepId, { session_id: sessionId, optree: withRequiredVersion(before) });
      running.current = false;
      setBusy(false);
      if ("ok" in out) {
        if (docRef.current.tree !== before) {
          // El árbol cambió mientras el worker comparaba: el resultado ya no corresponde.
          setNotice({ tone: "warn", text: t("cad.script.toOps.stale") });
          return;
        }
        closeTool();
        edit(null, (d) => replaceTree(d, out.value.optree));
        setNotice({ tone: "ok", text: t("cad.script.toOps.done", { n: out.value.steps.length }) });
        return;
      }
      const reason = "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ")
        : "unavailable" in out ? out.unavailable.reason : "aborted" in out ? "" : out.error;
      setNotice({ tone: "warn", text: t("cad.script.toOps.failed", { reason }) });
    },
    [t, draftId, sessionId, docRef, edit, closeTool],
  );

  const dismiss = useCallback(() => setNotice(null), []);
  return { run, busy, notice, dismiss };
}
