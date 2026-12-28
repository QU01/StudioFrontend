"use client";

// Markdown de los notebooks, con fórmulas. No reutiliza `AgentMarkdown`: aquél prohíbe cualquier plugin que genere
// HTML (render de la salida del agente, T-05.1-11) y las fórmulas lo necesitan. Aquí tampoco entra HTML crudo:
// react-markdown lo escapa y KaTeX corre con `trust: false`, su valor por defecto.
import "katex/dist/katex.min.css";
import { memo } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

const mono = "var(--quasar-font-mono)";

export const NotebookMarkdown = memo(function NotebookMarkdown({ children }: { children: string }) {
  return (
    <div className="min-w-0 text-[14px] leading-[1.65]" style={{ color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, errorColor: "var(--warning)" }]]}
        components={{
          h1: (p) => <h2 className="mb-2 mt-1 text-[22px] font-semibold leading-tight" style={{ textWrap: "balance" }}>{p.children}</h2>,
          h2: (p) => <h3 className="mb-2 mt-3 text-[18px] font-semibold leading-tight" style={{ textWrap: "balance" }}>{p.children}</h3>,
          h3: (p) => <h4 className="mb-1.5 mt-3 text-[15px] font-semibold">{p.children}</h4>,
          p: (p) => <p className="my-2 max-w-[76ch]">{p.children}</p>,
          ul: (p) => <ul className="my-2 max-w-[76ch] list-disc space-y-1 pl-5">{p.children}</ul>,
          ol: (p) => <ol className="my-2 max-w-[76ch] list-decimal space-y-1 pl-5">{p.children}</ol>,
          a: (p) => <a href={p.href} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2" style={{ color: "var(--electric-bright)" }}>{p.children}</a>,
          blockquote: (p) => <blockquote className="my-2 rounded-md px-3 py-1" style={{ background: "var(--surface-2)", color: "var(--ink-muted)" }}>{p.children}</blockquote>,
          pre: (p) => <pre className="my-2 overflow-x-auto rounded-md px-3 py-2 text-[12.5px]" style={{ background: "var(--surface-0)", fontFamily: mono }}>{p.children}</pre>,
          code: (p) => <code className="text-[0.9em]" style={{ fontFamily: mono, color: "var(--code-string)" }}>{p.children}</code>,
          table: (p) => <div className="my-2 overflow-x-auto"><table className="text-[13px] tabular-nums">{p.children}</table></div>,
          th: (p) => <th className="px-2.5 py-1 text-left font-semibold" style={{ borderBottom: "1px solid var(--border-strong)" }}>{p.children}</th>,
          td: (p) => <td className="px-2.5 py-1" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>{p.children}</td>,
          // eslint-disable-next-line @next/next/no-img-element
          img: (p) => <img src={typeof p.src === "string" ? p.src : undefined} alt={p.alt ?? ""} className="my-2 max-w-full rounded-md" />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
