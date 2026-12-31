"use client";

// El editor de código de Studio: Monaco con un <textarea> real para escribir. Impórtalo en vez de `@monaco-editor/react`.
//
// Monaco 0.55 escribe por defecto en un <div> con EditContext, que no parece un campo de texto. React Flow escucha el
// teclado en todo el documento para mover el lienzo con la barra espaciadora y le cancelaba la tecla al editor, también
// con el lienzo oculto en otra sección: el pipeline sigue montado al cambiar de vista.
import Editor, { type EditorProps } from "@monaco-editor/react";
import { useMemo } from "react";

export default function MonacoEditor({ options, ...props }: EditorProps) {
  const merged = useMemo(() => ({ editContext: false, ...options }), [options]);
  return <Editor {...props} options={merged} />;
}
