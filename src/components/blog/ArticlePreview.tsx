"use client";

// Vista previa pública del artículo (10-10): renderiza el documento actual con el
// MISMO renderer que la web pública (`@/lib/quasar-render`, espejo byte a byte de
// website/src/quasar-render) y con los mismos datos que saldrían al publicar:
// cada widgetEmbed se congela al vuelo con `freezeArticleDoc` (corridas
// autenticadas) y cada dashboardEmbed se resuelve con `getPublishedDashboard`.
//
// Excepción documentada: los widgets CustomJS del renderer público corren en un
// `<iframe src="/sandbox.html">` (segunda entrada de Vite del website) que NO existe
// en la app Next; `ArticleRenderer`/`WidgetCard` no admiten sobrescribir esa URL y el
// espejo no se toca. Para la vista previa se sustituyen por una tarjeta Markdown que
// lo explica ("se ejecuta en la web pública"); el resto del documento es fiel.

import { useEffect, useMemo, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { ArrowLeft, Clock, Eye, Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthContext";
import { collectDashboardIds, freezeArticleDoc, walkDoc } from "@/lib/articlePublish";
import { listRuns } from "@/lib/dashboardSources";
import { getPublishedDashboard } from "@/lib/publishing";
import { ArticleRenderer, type ArticleDoc, type PMNode, type PublicAuthor, type PublishedDashboardDoc } from "@/lib/quasar-render";
import { useT } from "@/lib/i18n";

export interface ArticlePreviewMeta {
  slug: string;
  title: string;
  summary: string;
  tags: string[];
  license: string;
  cover_url: string | null;
  published_version: number;
  published_at: string | null;
}

export interface ArticlePreviewProps {
  article: ArticlePreviewMeta;
  /** Documento vivo del editor (sin snapshots). */
  doc: JSONContent;
  onBack: () => void;
}

export const CUSTOMJS_PREVIEW_NOTE =
  "**Widget CustomJS** — se ejecuta en la web pública dentro de un sandbox aislado. Esta vista previa de Studio no lo monta; el resto del artículo se ve tal como se publicará.";

/** Sustituye los widgets CustomJS por una tarjeta Markdown explicativa (sólo vista previa). */
export function replaceCustomJsForPreview(doc: JSONContent): JSONContent {
  const copy = JSON.parse(JSON.stringify(doc)) as JSONContent;
  walkDoc(copy, (n) => {
    if (n.type !== "widgetEmbed" || !n.attrs) return;
    const w = n.attrs.widget as { type?: string; config?: Record<string, unknown> } | null;
    if (!w || w.type !== "CustomJS") return;
    const title = typeof w.config?.title === "string" && w.config.title.trim() ? w.config.title : "Widget JS";
    n.attrs.widget = {
      ...w,
      type: "Markdown",
      config: { title, content: CUSTOMJS_PREVIEW_NOTE },
      data_snapshot: { schema: 1, value: null, bytes: 0 },
    };
  });
  return copy;
}

function countWords(doc: JSONContent): number {
  let n = 0;
  walkDoc(doc, (node) => {
    if (node.type === "text" && typeof node.text === "string") n += node.text.split(/\s+/).filter(Boolean).length;
  });
  return n;
}

interface Resolved {
  content: PMNode;
  embedded_dashboards: Record<string, PublishedDashboardDoc>;
  errors: string[];
}

async function resolvePreview(doc: JSONContent, author: PublicAuthor): Promise<Resolved> {
  const runs = await listRuns().catch(() => []);
  const frozen = await freezeArticleDoc(doc, runs, {});
  const content = replaceCustomJsForPreview(frozen.published_json) as PMNode;
  const embedded: Record<string, PublishedDashboardDoc> = {};
  await Promise.all(
    collectDashboardIds(doc).map(async (id) => {
      const full = await getPublishedDashboard(id).catch(() => null);
      // El contrato del servidor y el del renderer son el mismo JSON; sólo difieren en
      // lo estricto del tipado (`sources.dataset_preview`, `render_meta.schema`).
      if (full && full.visibility !== "private") {
        const { widgets, render_meta, ...rest } = full;
        embedded[String(id)] = {
          ...rest,
          author,
          widgets: widgets as unknown as PublishedDashboardDoc["widgets"],
          render_meta: render_meta ? { ...render_meta, schema: 1 } : null,
        };
      }
    }),
  );
  return { content, embedded_dashboards: embedded, errors: frozen.report.errors };
}

export function ArticlePreview({ article, doc, onBack }: ArticlePreviewProps) {
  const t = useT();
  const { user } = useAuth();
  const author = useMemo<PublicAuthor>(
    () => ({
      username: user?.username ?? "",
      display_name: user?.profile.display_name || user?.username || null,
      avatar_url: user?.profile.avatar_url ?? null,
    }),
    [user],
  );

  // Resolución ligada a la petición que la produjo (sin setState síncrono en efectos).
  const requestKey = useMemo(() => JSON.stringify([doc, author.username]), [doc, author.username]);
  const [result, setResult] = useState<{ key: string; value: Resolved } | null>(null);
  useEffect(() => {
    let cancelled = false;
    resolvePreview(doc, author).then((value) => {
      if (!cancelled) setResult({ key: requestKey, value });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);
  const current = result && result.key === requestKey ? result.value : null;

  const words = useMemo(() => countWords(doc), [doc]);
  const readingMin = Math.max(1, Math.round(words / 200));

  const articleDoc: ArticleDoc | null = current
    ? {
        slug: article.slug,
        title: article.title,
        summary: article.summary,
        tags: article.tags,
        license: article.license,
        cover_url: article.cover_url,
        reading_time_min: readingMin,
        published_version: article.published_version,
        published_at: article.published_at,
        author,
        content: current.content,
        embedded_dashboards: current.embedded_dashboards,
      }
    : null;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="qa-topbar">
        <button type="button" onClick={onBack} className="qa-btn-ghost">
          <ArrowLeft size={13} />
          {t("blog.preview.backToEditor")}
        </button>
        <span className="qa-save-indicator" style={{ color: "var(--ink-dim)" }}>
          <Eye size={12} />
          {t("blog.preview.label")}
        </span>
        <div className="flex-1" />
        {current && current.errors.length > 0 && (
          <span className="text-[11px]" style={{ color: "var(--warning)" }}>
            {t("blog.preview.withIssues", { n: current.errors.length })}
          </span>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto qa-preview-scroll">
        <div className="max-w-3xl mx-auto px-8 pt-10 pb-24">
          {!current ? (
            <div className="flex items-center justify-center py-20 gap-2 text-sm" style={{ color: "var(--ink-dim)" }}>
              <Loader2 size={16} className="animate-spin" />
              {t("blog.preview.resolving")}
            </div>
          ) : (
            <>
              <header className="mb-8">
                {article.cover_url && (
                  // eslint-disable-next-line @next/next/no-img-element -- upload del usuario, URL absoluta del Django
                  <img src={article.cover_url} alt="" className="w-full max-h-[320px] object-cover rounded-2xl border border-white/10 mb-6" />
                )}
                <h1 className="text-3xl font-bold tracking-tight text-ink-primary">{article.title || t("blog.untitled")}</h1>
                {article.summary && <p className="mt-3 text-[16px] text-ink-muted">{article.summary}</p>}
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-mono text-ink-dim">
                  <span>@{author.username || "—"}</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock size={11} />
                    {t("blog.card.reading", { min: readingMin })}
                  </span>
                  {article.tags.length > 0 && <span>{article.tags.map((x) => `#${x}`).join(" ")}</span>}
                  {article.license && <span>{article.license}</span>}
                </div>
                {current.errors.length > 0 && (
                  <ul className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-200 list-disc pl-7">
                    {Array.from(new Set(current.errors)).map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                )}
              </header>
              {articleDoc && <ArticleRenderer doc={articleDoc} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
