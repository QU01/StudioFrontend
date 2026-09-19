import type { Components } from "react-markdown";

/** Sólo http(s)/mailto, anclas y rutas relativas; cualquier otro esquema se descarta. */
export function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("#") || trimmed.startsWith("/")) return trimmed;
  const colon = trimmed.indexOf(":");
  if (colon < 0) return trimmed;
  const scheme = trimmed.slice(0, colon).toLowerCase();
  return scheme === "http" || scheme === "https" || scheme === "mailto" ? trimmed : "";
}

const HAIRLINE = "1px solid rgba(255,255,255,0.08)";

/**
 * Mapa de componentes para react-markdown: tipografía compacta y enlaces con rel/target
 * seguros. No introduce ninguna vía de HTML crudo.
 */
export const markdownComponents: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-ink-primary">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener nofollow noreferrer"
      className="text-quasar-glow underline decoration-quasar-glow/40 underline-offset-2 hover:decoration-quasar-glow"
    >
      {children}
    </a>
  ),
  code: ({ children, className }) => {
    const isBlock = className?.includes("language-");
    return isBlock ? (
      <code className="mb-2 mt-1 block overflow-x-auto whitespace-pre rounded bg-quasar-deepest px-3 py-2 font-mono text-[12px] text-quasar-glow">
        {children}
      </code>
    ) : (
      <code className="rounded bg-white/5 px-1 py-0.5 font-mono text-[12px] text-quasar-glow">{children}</code>
    );
  },
  pre: ({ children }) => <>{children}</>,
  ul: ({ children }) => <ul className="mb-2 list-disc pl-4">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal pl-4">{children}</ol>,
  li: ({ children }) => <li className="mb-0.5">{children}</li>,
  h1: ({ children }) => <h1 className="mb-2 mt-2 text-[16px] font-semibold text-ink-primary">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-1 mt-2 text-[14px] font-semibold text-ink-primary">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1 mt-2 text-[13px] font-semibold text-ink-primary">{children}</h3>,
  h4: ({ children }) => <h4 className="mb-1 mt-2 text-[13px] font-semibold text-ink-primary">{children}</h4>,
  table: ({ children }) => (
    <div className="mb-2 overflow-x-auto">
      <table className="w-full border-collapse text-[12px]">{children}</table>
    </div>
  ),
  tr: ({ children }) => <tr style={{ borderBottom: HAIRLINE }}>{children}</tr>,
  th: ({ children }) => (
    <th className="bg-quasar-surface px-2 py-1 text-left font-semibold text-ink-muted">{children}</th>
  ),
  td: ({ children }) => <td className="px-2 py-1 text-ink-primary">{children}</td>,
  hr: () => <hr className="my-2 border-0" style={{ borderTop: HAIRLINE }} />,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-quasar-glow/40 pl-3 italic text-ink-muted">{children}</blockquote>
  ),
  img: ({ src, alt }) =>
    src ? <img src={src} alt={alt ?? ""} loading="lazy" className="max-w-full rounded" /> : null,
};
