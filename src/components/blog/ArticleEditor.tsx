"use client";

// Envoltorio sin SSR del editor (10-09): tiptap toca el DOM al crear el editor y
// el export estático de Next prerenderiza la página, así que el módulo real
// (ArticleEditorInner) sólo se carga en el cliente y sólo cuando se abre un artículo.

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import type { ArticleEditorProps } from "./ArticleEditorInner";

export type { ArticleEditorProps };

export const ArticleEditor = dynamic<ArticleEditorProps>(() => import("./ArticleEditorInner"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-full" style={{ color: "var(--ink-dim)" }}>
      <Loader2 size={20} className="animate-spin" />
    </div>
  ),
});
