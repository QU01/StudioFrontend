import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { PublishedWidget } from "../types";
import { markdownComponents, safeUrlTransform } from "./markdownComponents";
import { useRenderT } from "../lang";

/**
 * Markdown endurecido (mismo criterio que AgentMarkdown en Studio): react-markdown +
 * remark-gfm y nada más. Sin rehype-raw ni HTML crudo — el escape por defecto es la
 * defensa XSS del contenido que publica un tercero.
 */
export function MarkdownWidget({ widget }: { widget: PublishedWidget }) {
  const tx = useRenderT({ es: { none: "Sin contenido" }, en: { none: "No content" } });
  const content = typeof widget.config?.content === "string" ? widget.config.content : "";
  if (!content.trim()) {
    return <div className="flex h-full items-center justify-center text-xs text-white/20">{tx.none}</div>;
  }
  return (
    <div className="h-full overflow-auto p-3 text-[13px] leading-relaxed text-ink-muted">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents} urlTransform={safeUrlTransform}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
