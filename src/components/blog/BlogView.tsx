"use client";

// Vista "Blog" (10-09): lista de mis artículos + editor en la misma vista
// (`editingId`). Se monta oculta en page.tsx como el resto de vistas y sólo pide
// la lista la primera vez que se activa. Exportar/Importar .md usan
// `articleMarkdown.ts` (importado bajo demanda: arrastra tiptap).
//
// 10-10: Publicar / Republicar (vN) / Despublicar desde la tarjeta. Publicar abre
// `PublishArticleDialog` con el artículo completo (pide `content_json`); el
// enlace público sale de `publicArticleUrl`.

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { Clock, Download, ExternalLink, EyeOff, FileText, Loader2, Pencil, Plus, Send, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/components/auth/AuthContext";
import { useT } from "@/lib/i18n";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
import {
  createArticle,
  deleteArticle,
  emptyDoc,
  getArticle,
  listArticles,
  mediaPrefix,
  unpublishArticle,
  ArticleError,
  type Article,
  type ArticleSummary,
} from "@/lib/articles";
import { publicArticleUrl, slugify } from "@/lib/publishing";
import { PublishArticleDialog } from "@/components/publishing/PublishArticleDialog";
import { ArticleEditor } from "./ArticleEditor";

interface BlogViewProps {
  /** `true` cuando la vista está visible (page.tsx monta todas ocultas). */
  active?: boolean;
}

export function BlogView({ active = true }: BlogViewProps) {
  const t = useT();
  const { user } = useAuth();
  const username = user?.username ?? "";
  const [articles, setArticles] = useState<ArticleSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  /** Artículo completo cuyo diálogo de publicación está abierto. */
  const [publishTarget, setPublishTarget] = useState<Article | null>(null);
  const loadedOnceRef = useRef(false);
  const importRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setArticles(await listArticles());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.loadFailed"));
      setArticles((prev) => prev ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!active || loadedOnceRef.current) return;
    loadedOnceRef.current = true;
    void reload();
  }, [active, reload]);

  // El editor devuelve el artículo en cada autoguardado: la lista se actualiza sin red.
  const handleSaved = useCallback((saved: Article) => {
    setArticles((prev) => (prev ?? []).map((a) => (a.id === saved.id ? { ...a, ...summaryOf(saved) } : a)));
  }, []);

  const openNew = async () => {
    setBusyId(-1);
    try {
      const created = await createArticle({ title: t("blog.untitled"), slug: uniqueSlug(t("blog.untitled"), articles ?? []) });
      setArticles((prev) => [summaryOf(created), ...(prev ?? [])]);
      setEditingId(created.id);
      toast.success(t("blog.created"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.loadFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (a: ArticleSummary) => {
    if (!window.confirm(t("blog.confirmDelete", { title: a.title || t("blog.untitled") }))) return;
    setBusyId(a.id);
    try {
      await deleteArticle(a.id);
      setArticles((prev) => (prev ?? []).filter((x) => x.id !== a.id));
      toast.success(t("blog.deleted"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.loadFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handlePublish = async (a: ArticleSummary) => {
    setBusyId(a.id);
    try {
      setPublishTarget(await getArticle(a.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.loadFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleUnpublish = async (a: ArticleSummary) => {
    if (!window.confirm(t("blog.confirmUnpublish", { title: a.title || t("blog.untitled") }))) return;
    setBusyId(a.id);
    try {
      const saved = await unpublishArticle(a.id);
      handleSaved(saved);
      toast.success(t("blog.unpublished"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.loadFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = async (a: ArticleSummary) => {
    setBusyId(a.id);
    try {
      const [{ toMarkdown }, full] = await Promise.all([import("@/lib/articleMarkdown"), getArticle(a.id)]);
      const doc = full.content_json && full.content_json.type === "doc" ? full.content_json : { type: "doc", content: [] };
      const md = `# ${full.title}\n\n${toMarkdown(doc)}`;
      downloadText(`${full.slug || "articulo"}.md`, md);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.exportFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const [{ fromMarkdown }, text] = await Promise.all([import("@/lib/articleMarkdown"), file.text()]);
      const doc = fromMarkdown(text, { mediaPrefix: mediaPrefix() });
      // El primer H1 del documento es el título del artículo (y sale del cuerpo).
      let title = file.name.replace(/\.(md|markdown|txt)$/i, "").trim() || t("blog.untitled");
      const first = doc.content?.[0];
      if (first?.type === "heading" && first.attrs?.level === 1) {
        const text1 = (first.content ?? []).map((n) => n.text ?? "").join("").trim();
        if (text1) {
          title = text1.slice(0, 200);
          doc.content = doc.content!.slice(1);
          if (doc.content.length === 0) doc.content.push({ type: "paragraph" });
        }
      }
      const created = await createWithSlugRetry({ title, slug: uniqueSlug(title, articles ?? []), content_json: doc });
      setArticles((prev) => [summaryOf(created), ...(prev ?? [])]);
      setEditingId(created.id);
      toast.success(t("blog.imported"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.importFailed"));
    } finally {
      setImporting(false);
    }
  };

  if (editingId !== null) {
    return (
      <ArticleEditor
        articleId={editingId}
        onBack={() => {
          setEditingId(null);
          void reload();
        }}
        onSaved={handleSaved}
      />
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-8 py-10">
      <header className="flex items-start justify-between gap-6 mb-8">
        <div>
          <h1
            className="text-[22px] font-bold tracking-tight"
            style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)", letterSpacing: "0.04em" }}
          >
            {t("blog.title")}
          </h1>
          <p className="text-[13px] mt-1" style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}>
            {t("blog.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="qa-btn-ghost" disabled={importing} onClick={() => importRef.current?.click()}>
            {importing ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
            {t("blog.importMd")}
          </button>
          <input ref={importRef} type="file" accept=".md,.markdown,text/markdown,text/plain" className="hidden" onChange={(e) => void handleImport(e)} />
          <button type="button" className="qa-btn-primary" disabled={busyId === -1} onClick={() => void openNew()}>
            {busyId === -1 ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            {t("blog.newArticle")}
          </button>
        </div>
      </header>

      {articles === null || (loading && articles.length === 0) ? (
        <div className="flex items-center justify-center py-20" style={{ color: "var(--ink-dim)" }}>
          <Loader2 size={20} className="animate-spin" />
        </div>
      ) : articles.length === 0 ? (
        <div
          className="rounded-xl p-10 flex flex-col items-center gap-2 text-center"
          style={{ background: "var(--surface-1)", border: "1px dashed var(--border)", color: "var(--ink-muted)" }}
        >
          <FileText size={22} style={{ color: "var(--ink-dim)" }} />
          <span className="text-[14px]" style={{ color: "var(--ink-primary)" }}>
            {t("blog.empty")}
          </span>
          <span className="text-[12px]">{t("blog.emptyHint")}</span>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {articles.map((a) => (
            <li key={a.id}>
              <ArticleCard
                article={a}
                busy={busyId === a.id}
                publicUrl={a.status === "published" && username ? publicArticleUrl(PUBLIC_SITE_BASE, username, a.slug) : null}
                onEdit={() => setEditingId(a.id)}
                onExport={() => void handleExport(a)}
                onDelete={() => void handleDelete(a)}
                onPublish={() => void handlePublish(a)}
                onUnpublish={() => void handleUnpublish(a)}
              />
            </li>
          ))}
        </ul>
      )}

      {publishTarget && (
        <PublishArticleDialog
          isOpen
          onClose={() => setPublishTarget(null)}
          article={publishTarget}
          editorDoc={publishTarget.content_json && publishTarget.content_json.type === "doc" ? publishTarget.content_json : emptyDoc()}
          onPublished={handleSaved}
        />
      )}
    </div>
  );
}

// ─── Tarjeta ──────────────────────────────────────────────────────────────────

function ArticleCard({
  article: a,
  busy,
  publicUrl,
  onEdit,
  onExport,
  onDelete,
  onPublish,
  onUnpublish,
}: {
  article: ArticleSummary;
  busy: boolean;
  publicUrl: string | null;
  onEdit: () => void;
  onExport: () => void;
  onDelete: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
}) {
  const t = useT();
  const published = a.status === "published";
  return (
    <article
      className="rounded-xl p-5 flex gap-5 items-start transition-colors"
      style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}
    >
      {a.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- upload del usuario, URL absoluta del Django
        <img src={a.cover_url} alt="" className="w-24 h-16 rounded-md object-cover shrink-0" style={{ background: "var(--surface-0)" }} />
      ) : (
        <div
          className="w-24 h-16 rounded-md shrink-0 flex items-center justify-center"
          style={{ background: "var(--surface-0)", color: "var(--ink-dim)", border: "1px solid var(--border)" }}
        >
          <FileText size={18} />
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onEdit}
            className="text-[15px] font-semibold text-left truncate hover:underline"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
          >
            {a.title || t("blog.untitled")}
          </button>
          <span
            className="qa-badge"
            style={{
              color: published ? "var(--success)" : "var(--ink-muted)",
              borderColor: published ? "color-mix(in srgb, var(--success) 45%, transparent)" : "var(--border)",
            }}
          >
            {published ? t("blog.status.published") : t("blog.status.draft")}
          </span>
          {published && a.published_version > 0 && <span className="qa-badge">{t("blog.card.version", { n: a.published_version })}</span>}
        </div>
        {a.excerpt && (
          <p className="text-[12px] mt-1 truncate" style={{ color: "var(--ink-muted)" }}>
            {a.excerpt}
          </p>
        )}
        <div className="flex items-center gap-4 mt-2 text-[11px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}>
          <span className="inline-flex items-center gap-1">
            <Clock size={11} />
            {t("blog.card.updated", { date: formatDate(a.updated_at) })}
          </span>
          <span>{t("blog.card.reading", { min: a.reading_time_min })}</span>
          {publicUrl ? (
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline truncate" style={{ color: "var(--electric)" }} title={publicUrl}>
              <ExternalLink size={11} />
              {publicUrl.replace(/^https?:\/\//, "")}
            </a>
          ) : (
            <span>/{a.slug}</span>
          )}
          {a.tags.length > 0 && <span className="truncate">{a.tags.map((x) => `#${x}`).join(" ")}</span>}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button type="button" className="qa-btn-ghost" onClick={onEdit} disabled={busy} title={t("blog.card.edit")}>
          <Pencil size={13} />
          {t("blog.card.edit")}
        </button>
        <button
          type="button"
          className="qa-btn-ghost"
          onClick={onPublish}
          disabled={busy}
          title={published ? t("blog.card.republish", { n: a.published_version + 1 }) : t("blog.card.publish")}
        >
          <Send size={13} />
          {published ? t("blog.card.republish", { n: a.published_version + 1 }) : t("blog.card.publish")}
        </button>
        {published && (
          <button type="button" className="qa-btn-ghost" onClick={onUnpublish} disabled={busy} title={t("blog.card.unpublish")}>
            <EyeOff size={13} />
            {t("blog.card.unpublish")}
          </button>
        )}
        <button type="button" className="qa-btn-ghost" onClick={onExport} disabled={busy} title={t("blog.card.exportMd")}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          {t("blog.card.exportMd")}
        </button>
        <button type="button" className="qa-btn-ghost qa-danger" onClick={onDelete} disabled={busy} title={t("blog.card.delete")} aria-label={t("blog.card.delete")}>
          <Trash2 size={13} />
        </button>
      </div>
    </article>
  );
}

// ─── Utilidades ───────────────────────────────────────────────────────────────

function summaryOf(a: Article): ArticleSummary {
  const rest: ArticleSummary & Partial<Pick<Article, "content_json" | "published_json" | "published_md">> = { ...a };
  delete rest.content_json;
  delete rest.published_json;
  delete rest.published_md;
  return rest;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Slug a partir del título, con sufijo si ya existe entre mis artículos. */
function uniqueSlug(title: string, existing: ArticleSummary[]): string {
  const base = slugify(title) || "articulo";
  const taken = new Set(existing.map((a) => a.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base.slice(0, 80 - String(i).length - 1)}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, 60)}-${Date.now().toString(36)}`;
}

/** Si el servidor rechaza el slug (colisión/reservado), reintenta una vez con sufijo. */
async function createWithSlugRetry(payload: Parameters<typeof createArticle>[0]): Promise<Article> {
  try {
    return await createArticle(payload);
  } catch (err) {
    if (err instanceof ArticleError && err.field === "slug") {
      return createArticle({ ...payload, slug: `${payload.slug.slice(0, 70)}-${Date.now().toString(36).slice(-5)}` });
    }
    throw err;
  }
}

function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
