import { Fragment, type ReactNode } from "react";
import { DashboardRenderer } from "./DashboardRenderer";
import { DEFAULT_RENDER_META, type ArticleDoc, type PMMark, type PMNode, type PublishedWidget } from "./types";
import { WidgetCard } from "./WidgetCard";
import { RenderLangContext, pickRender, useRenderLang, type RenderDict, type RenderLang } from "./lang";

const ARTICLE_TEXT = {
  es: {
    empty: "Este artículo no tiene contenido.",
    dashboardFallback: "Dashboard",
    unavailable: "Dashboard no disponible",
    openDashboard: "Abrir dashboard",
    viewDashboard: "Ver dashboard",
    yes: "sí",
    no: "no",
    items: (n: number) => `${n} elementos`,
  },
  en: {
    empty: "This article has no content.",
    dashboardFallback: "Dashboard",
    unavailable: "Dashboard unavailable",
    openDashboard: "Open dashboard",
    viewDashboard: "View dashboard",
    yes: "yes",
    no: "no",
    items: (n: number) => `${n} items`,
  },
};

// ── Utilidades de seguridad ────────────────────────────────────────────────────
/** Sólo http(s)/mailto (mismo criterio que `_safe_href` en publishing.py). */
export function safeHref(href: unknown): string | null {
  if (typeof href !== "string" || href.length > 2048) return null;
  const trimmed = href.trim();
  const colon = trimmed.indexOf(":");
  if (colon < 0) return null;
  const scheme = trimmed.slice(0, colon).toLowerCase();
  return scheme === "http" || scheme === "https" || scheme === "mailto" ? trimmed : null;
}

/** `src` de imagen: http(s) absoluto o ruta relativa del propio sitio. */
export function safeImageSrc(src: unknown): string | null {
  if (typeof src !== "string" || src.length > 2048) return null;
  const trimmed = src.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  const colon = trimmed.indexOf(":");
  if (colon < 0) return null;
  const scheme = trimmed.slice(0, colon).toLowerCase();
  return scheme === "http" || scheme === "https" ? trimmed : null;
}

const MAX_DEPTH = 40;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

// ── Marcas ─────────────────────────────────────────────────────────────────────
function applyMarks(text: ReactNode, marks: PMMark[] | undefined): ReactNode {
  if (!Array.isArray(marks) || marks.length === 0) return text;
  let out: ReactNode = text;
  // Se aplican de dentro hacia fuera; el link va siempre por fuera.
  const ordered = [...marks].sort((a, b) => (a.type === "link" ? 1 : 0) - (b.type === "link" ? 1 : 0));
  for (const mark of ordered) {
    if (!isRecord(mark)) continue;
    switch (mark.type) {
      case "bold":
        out = <strong className="font-semibold text-ink-primary">{out}</strong>;
        break;
      case "italic":
        out = <em>{out}</em>;
        break;
      case "strike":
        out = <s className="text-ink-dim">{out}</s>;
        break;
      case "underline":
        out = <u className="underline-offset-2">{out}</u>;
        break;
      case "code":
        out = <code className="rounded bg-white/5 px-1 py-0.5 font-mono text-[0.9em] text-quasar-glow">{out}</code>;
        break;
      case "link": {
        const href = safeHref(mark.attrs?.href);
        if (href) {
          out = (
            <a
              href={href}
              target="_blank"
              rel="noopener nofollow noreferrer"
              className="text-quasar-glow underline decoration-quasar-glow/40 underline-offset-2 hover:decoration-quasar-glow"
            >
              {out}
            </a>
          );
        }
        break;
      }
      default:
        // Marca desconocida: se ignora, el texto se conserva.
        break;
    }
  }
  return out;
}

// ── Nodos especiales ───────────────────────────────────────────────────────────
function ImageNode({ attrs }: { attrs: Record<string, unknown> }) {
  const src = safeImageSrc(attrs.src);
  if (!src) return null;
  const alt = typeof attrs.alt === "string" ? attrs.alt : "";
  const caption = str(attrs.caption);
  const width = typeof attrs.width === "number" && attrs.width > 0 ? attrs.width : undefined;
  const height = typeof attrs.height === "number" && attrs.height > 0 ? attrs.height : undefined;
  return (
    <figure className="my-6">
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        className="mx-auto h-auto max-w-full rounded-xl border border-white/10"
      />
      {caption && <figcaption className="mt-2 text-center text-xs text-ink-dim">{caption}</figcaption>}
    </figure>
  );
}

function isPublishedWidget(v: unknown): v is PublishedWidget {
  return isRecord(v) && typeof v.id === "string" && typeof v.type === "string" && isRecord(v.config);
}

function WidgetEmbedNode({ attrs }: { attrs: Record<string, unknown> }) {
  const widget = attrs.widget;
  if (!isPublishedWidget(widget)) return null;
  const rows = typeof attrs.h === "number" && attrs.h >= 1 ? Math.min(40, Math.trunc(attrs.h)) : 4;
  const caption = str(attrs.caption);
  return (
    <figure className="my-6">
      <WidgetCard widget={widget} style={{ height: rows * DEFAULT_RENDER_META.row_height }} />
      {caption && <figcaption className="mt-2 text-center text-xs text-ink-dim">{caption}</figcaption>}
    </figure>
  );
}

function DashboardEmbedNode({ attrs, doc }: { attrs: Record<string, unknown>; doc: ArticleDoc }) {
  const lang = useRenderLang();
  const tx = pickRender(lang, ARTICLE_TEXT);
  const id = attrs.published_dashboard_id;
  const dashboard = id != null ? doc.embedded_dashboards?.[String(id)] : undefined;
  const username = str(attrs.username) ?? doc.author?.username;
  const slug = str(attrs.slug);
  const title = str(attrs.title) ?? dashboard?.title ?? tx.dashboardFallback;
  if (!dashboard || !Array.isArray(dashboard.widgets)) {
    const href = username && slug ? `/u/${encodeURIComponent(username)}/d/${encodeURIComponent(slug)}` : null;
    return (
      <aside className="my-6 rounded-xl border border-dashed border-white/15 p-4 text-sm text-ink-dim">
        {tx.unavailable}{title ? `: ${title}` : ""}.
        {href && (
          <>
            {" "}
            <a href={href} className="text-quasar-glow underline underline-offset-2">
              {tx.openDashboard}
            </a>
          </>
        )}
      </aside>
    );
  }
  const href = `/u/${encodeURIComponent(dashboard.author?.username ?? username ?? "")}/d/${encodeURIComponent(dashboard.slug)}`;
  return (
    <figure className="my-6 rounded-2xl border border-white/10 bg-quasar-bg/40 p-3 sm:p-4">
      <figcaption className="mb-3 flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold text-ink-primary">{title}</span>
        <a href={href} className="shrink-0 text-xs text-quasar-glow underline underline-offset-2">
          {tx.viewDashboard}
        </a>
      </figcaption>
      <DashboardRenderer doc={dashboard} compact />
    </figure>
  );
}

const KIND_LABEL: Record<string, RenderDict<string>> = {
  dataset: { es: "Dataset", en: "Dataset" },
  pipeline: { es: "Pipeline", en: "Pipeline" },
  checkpoint: { es: "Checkpoint", en: "Checkpoint" },
  designer: { es: "Diseñador", en: "Designer" },
  domain_model: { es: "Modelo de dominio", en: "Domain model" },
  cad_generator: { es: "Generador CAD", en: "CAD generator" },
  design_workflow: { es: "Flujo de diseño", en: "Design workflow" },
  phy_run: { es: "Corrida Phy", en: "Phy run" },
};

const MAX_META_ENTRIES = 6;

function fmtMeta(v: unknown, lang: RenderLang): string {
  const tx = pickRender(lang, ARTICLE_TEXT);
  if (v == null) return "—";
  if (typeof v === "number") return v.toLocaleString(undefined, { maximumFractionDigits: 4 });
  if (typeof v === "string") return v.length > 80 ? `${v.slice(0, 77)}…` : v;
  if (typeof v === "boolean") return v ? tx.yes : tx.no;
  if (Array.isArray(v)) return tx.items(v.length);
  return "…";
}

function ArtifactCardNode({ attrs }: { attrs: Record<string, unknown> }) {
  const lang = useRenderLang();
  const kind = str(attrs.kind);
  const title = str(attrs.title);
  if (!kind || !title) return null;
  const summary = str(attrs.summary);
  const meta = isRecord(attrs.meta) ? attrs.meta : {};
  const entries = Object.entries(meta)
    .filter(([, v]) => v != null && (typeof v !== "object" || Array.isArray(v)))
    .slice(0, MAX_META_ENTRIES);
  return (
    <aside className="my-6 rounded-xl border border-quasar-primary/30 bg-quasar-primary/5 p-4">
      <div className="flex items-center gap-2">
        <span className="rounded-full border border-quasar-primary/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-quasar-glow">
          {KIND_LABEL[kind]?.[lang] ?? kind}
        </span>
        <span className="truncate text-sm font-semibold text-ink-primary">{title}</span>
      </div>
      {summary && <p className="mt-2 text-sm text-ink-muted">{summary}</p>}
      {entries.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] sm:grid-cols-3">
          {entries.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="truncate text-ink-dim">{k}</dt>
              <dd className="truncate text-ink-primary">{fmtMeta(v, lang)}</dd>
            </div>
          ))}
        </dl>
      )}
    </aside>
  );
}

// ── Recorrido ──────────────────────────────────────────────────────────────────
function renderChildren(node: PMNode, doc: ArticleDoc, depth: number): ReactNode[] {
  if (!Array.isArray(node.content)) return [];
  return node.content.map((child, i) => <Fragment key={i}>{renderNode(child, doc, depth + 1)}</Fragment>);
}

export function renderNode(node: PMNode, doc: ArticleDoc, depth = 0): ReactNode {
  if (depth > MAX_DEPTH || !isRecord(node) || typeof node.type !== "string") return null;
  const attrs = isRecord(node.attrs) ? node.attrs : {};
  switch (node.type) {
    case "doc":
      return <>{renderChildren(node, doc, depth)}</>;
    case "text":
      return typeof node.text === "string" ? applyMarks(node.text, node.marks) : null;
    case "paragraph": {
      const kids = renderChildren(node, doc, depth);
      return <p className="my-4 text-[16px] leading-relaxed text-ink-muted">{kids.length ? kids : <br />}</p>;
    }
    case "heading": {
      const level = typeof attrs.level === "number" ? attrs.level : 2;
      const kids = renderChildren(node, doc, depth);
      switch (level) {
        case 1:
          return <h1 className="mb-4 mt-10 text-3xl font-bold tracking-tight text-ink-primary">{kids}</h1>;
        case 3:
          return <h3 className="mb-2 mt-6 text-lg font-semibold text-ink-primary">{kids}</h3>;
        case 4:
          return <h4 className="mb-2 mt-5 text-base font-semibold text-ink-primary">{kids}</h4>;
        default:
          return <h2 className="mb-3 mt-8 text-2xl font-semibold tracking-tight text-ink-primary">{kids}</h2>;
      }
    }
    case "bulletList":
      return <ul className="my-4 list-disc space-y-1 pl-6 text-[16px] text-ink-muted">{renderChildren(node, doc, depth)}</ul>;
    case "orderedList": {
      const start = typeof attrs.start === "number" && attrs.start > 0 ? attrs.start : undefined;
      return (
        <ol start={start} className="my-4 list-decimal space-y-1 pl-6 text-[16px] text-ink-muted">
          {renderChildren(node, doc, depth)}
        </ol>
      );
    }
    case "listItem":
      return <li className="[&>p]:my-1">{renderChildren(node, doc, depth)}</li>;
    case "blockquote":
      return (
        <blockquote className="my-6 border-l-2 border-quasar-glow/50 pl-4 italic text-ink-muted [&>p]:my-2">
          {renderChildren(node, doc, depth)}
        </blockquote>
      );
    case "codeBlock": {
      const language = str(attrs.language);
      const text = (node.content ?? []).map((c) => (isRecord(c) && typeof c.text === "string" ? c.text : "")).join("");
      return (
        <pre
          className="my-5 overflow-x-auto rounded-xl border border-white/10 bg-quasar-deepest p-4 font-mono text-[13px] leading-relaxed text-ink-primary"
          data-language={language ?? undefined}
        >
          <code>{text}</code>
        </pre>
      );
    }
    case "horizontalRule":
      return <hr className="my-8 border-0 border-t border-white/10" />;
    case "hardBreak":
      return <br />;
    case "image":
      return <ImageNode attrs={attrs} />;
    case "widgetEmbed":
      return <WidgetEmbedNode attrs={attrs} />;
    case "dashboardEmbed":
      return <DashboardEmbedNode attrs={attrs} doc={doc} />;
    case "artifactCard":
      return <ArtifactCardNode attrs={attrs} />;
    default:
      // Nodo fuera de la whitelist del servidor: no se pinta nada (y no se lanza).
      return null;
  }
}

/** Artículo publicado: recorre `doc.content` con la whitelist de nodos/marcas. */
export function ArticleRenderer({ doc, lang }: { doc: ArticleDoc; lang?: RenderLang }) {
  const inherited = useRenderLang();
  const L = lang ?? inherited;
  const content = isRecord(doc?.content) && doc.content.type === "doc" ? doc.content : null;
  if (!content) {
    return (
      <RenderLangContext.Provider value={L}>
        <p className="text-sm text-ink-dim">{pickRender(L, ARTICLE_TEXT).empty}</p>
      </RenderLangContext.Provider>
    );
  }
  return (
    <RenderLangContext.Provider value={L}>
      <article className="quasar-article max-w-none" data-article-slug={doc.slug}>
        {renderNode(content, doc)}
      </article>
    </RenderLangContext.Provider>
  );
}
