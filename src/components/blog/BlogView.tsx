"use client";

// Vista "Blog" (10-09): lista de mis artículos + editor en la misma vista
// (`editingId`). Se monta oculta en page.tsx como el resto de vistas y sólo pide
// la lista la primera vez que se activa. Exportar/Importar .md usan
// `articleMarkdown.ts` (importado bajo demanda: arrastra tiptap).
//
// 10-10: Publicar / Republicar (vN) / Despublicar desde la tarjeta. Publicar abre
// `PublishArticleDialog` con el artículo completo (pide `content_json`); el
// enlace público sale de `publicArticleUrl`.
//
// 10-14: rediseño editorial — cabecera con eyebrow, cuatro mosaicos (publicados,
// borradores, dashboards publicados, perfil público), filtros (pestañas, búsqueda,
// orden) y rejilla de tarjetas con el último publicado destacado a dos columnas.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  EyeOff,
  FileText,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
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
import { listPublishedDashboards, publicArticleUrl, slugify } from "@/lib/publishing";
import { PublishArticleDialog } from "@/components/publishing/PublishArticleDialog";
import { ArticleEditor } from "./ArticleEditor";

interface BlogViewProps {
  /** `true` cuando la vista está visible (page.tsx monta todas ocultas). */
  active?: boolean;
}

type Filter = "all" | "drafts" | "published";
type Sort = "newest" | "oldest";

/** Publicado y visible (pública o sólo con enlace); `private` es un borrador despublicado. */
function isLive(a: ArticleSummary): boolean {
  return a.status === "published" && a.visibility !== "private";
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
  /** Dashboards publicados (mosaico); null mientras cargan. */
  const [dashboardsCount, setDashboardsCount] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const loadedOnceRef = useRef(false);
  const importRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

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

  const reloadDashboards = useCallback(async () => {
    try {
      const list = await listPublishedDashboards();
      setDashboardsCount(list.filter((d) => d.visibility !== "private").length);
    } catch {
      setDashboardsCount((prev) => prev ?? 0);
    }
  }, []);

  useEffect(() => {
    if (!active || loadedOnceRef.current) return;
    loadedOnceRef.current = true;
    void reload();
    void reloadDashboards();
  }, [active, reload, reloadDashboards]);

  // ⌘K / Ctrl+K enfoca la búsqueda (sólo con la vista activa y sin editor abierto).
  useEffect(() => {
    if (!active || editingId !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, editingId]);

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

  // ── Derivados del listado ─────────────────────────────────────────────────
  const all = useMemo(() => articles ?? [], [articles]);
  const publishedCount = useMemo(() => all.filter(isLive).length, [all]);
  const draftsCount = all.length - publishedCount;
  const normalizedQuery = query.trim().toLowerCase();

  const visible = useMemo(() => {
    const byFilter = all.filter((a) => (filter === "all" ? true : filter === "published" ? isLive(a) : !isLive(a)));
    const searched = normalizedQuery
      ? byFilter.filter((a) => {
          const hay = [a.title, a.slug, ...a.tags].join(" ").toLowerCase();
          return hay.includes(normalizedQuery);
        })
      : byFilter;
    const dir = sort === "newest" ? -1 : 1;
    return [...searched].sort((x, y) => dir * (Date.parse(x.updated_at) - Date.parse(y.updated_at)));
  }, [all, filter, normalizedQuery, sort]);

  /** El publicado más reciente va destacado (sólo en Todos/Publicados y sin búsqueda). */
  const featured = useMemo(() => {
    if (normalizedQuery || filter === "drafts") return null;
    const live = all.filter(isLive);
    if (live.length === 0) return null;
    return live.reduce((best, a) => (Date.parse(a.published_at ?? a.updated_at) > Date.parse(best.published_at ?? best.updated_at) ? a : best));
  }, [all, filter, normalizedQuery]);
  const rest = useMemo(() => (featured ? visible.filter((a) => a.id !== featured.id) : visible), [visible, featured]);

  const profileUrl = username ? `${PUBLIC_SITE_BASE.replace(/\/+$/, "")}/u/${username}` : null;

  if (editingId !== null) {
    return (
      <ArticleEditor
        articleId={editingId}
        onBack={() => {
          setEditingId(null);
          void reload();
          void reloadDashboards();
        }}
        onSaved={handleSaved}
      />
    );
  }

  const cardProps = (a: ArticleSummary) => ({
    article: a,
    busy: busyId === a.id,
    publicUrl: isLive(a) && username ? publicArticleUrl(PUBLIC_SITE_BASE, username, a.slug) : null,
    onEdit: () => setEditingId(a.id),
    onExport: () => void handleExport(a),
    onDelete: () => void handleDelete(a),
    onPublish: () => void handlePublish(a),
    onUnpublish: () => void handleUnpublish(a),
  });

  return (
    <div className="qa-blog">
      {/* Cabecera editorial */}
      <header className="qa-blog-header">
        <div>
          <span className="qa-blog-eyebrow">{t("blog.list.eyebrow", { username: username || "…" })}</span>
          <h1 className="qa-blog-h1">{t("blog.list.heading")}</h1>
          <p className="qa-blog-sub">{t("blog.list.subtitle")}</p>
        </div>
        <div className="qa-blog-actions">
          <button type="button" className="qa-btn-ghost qa-btn--lg" disabled={importing} onClick={() => importRef.current?.click()}>
            {importing ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
            {t("blog.importMd")}
          </button>
          <input ref={importRef} type="file" accept=".md,.markdown,text/markdown,text/plain" className="hidden" onChange={(e) => void handleImport(e)} />
          <button type="button" className="qa-btn-primary qa-btn--lg" disabled={busyId === -1} onClick={() => void openNew()}>
            {busyId === -1 ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} strokeWidth={2.4} />}
            {t("blog.newArticle")}
          </button>
        </div>
      </header>

      {/* Métricas + perfil público */}
      <section aria-label="Resumen" className="qa-tiles">
        <Tile label={t("blog.list.tilePublished")} value={articles ? publishedCount : "…"} hint={t("blog.list.tilePublishedHint")} />
        <Tile label={t("blog.list.tileDrafts")} value={articles ? draftsCount : "…"} hint={t("blog.list.tileDraftsHint")} />
        <Tile label={t("blog.list.tileDashboards")} value={dashboardsCount ?? "…"} hint={t("blog.list.tileDashboardsHint")} />
        {profileUrl ? (
          <a className="qa-tile qa-tile--profile" href={profileUrl} target="_blank" rel="noopener noreferrer">
            <span className="qa-tile-label">{t("blog.list.tileProfile")}</span>
            <span className="qa-tile-value" title={profileUrl}>/u/{username}</span>
            <span className="qa-tile-hint">
              {t("blog.list.tileProfileOpen")}
              <ArrowUpRight size={12} strokeWidth={2.2} />
            </span>
          </a>
        ) : (
          <div className="qa-tile qa-tile--profile">
            <span className="qa-tile-label">{t("blog.list.tileProfile")}</span>
            <span className="qa-tile-value">/u/…</span>
          </div>
        )}
      </section>

      {/* Filtros */}
      <div className="qa-filters">
        <div role="tablist" aria-label={t("blog.list.filterLabel")} className="qa-tabs">
          <FilterTab current={filter} value="all" onSelect={setFilter}>{t("blog.list.filterAll")} · {all.length}</FilterTab>
          <FilterTab current={filter} value="drafts" onSelect={setFilter}>{t("blog.list.filterDrafts")} · {draftsCount}</FilterTab>
          <FilterTab current={filter} value="published" onSelect={setFilter}>{t("blog.list.filterPublished")} · {publishedCount}</FilterTab>
        </div>
        <label className="qa-search">
          <Search size={15} />
          <span className="sr-only">{t("blog.list.searchLabel")}</span>
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("blog.list.searchPlaceholder")} />
          <span className="qa-kbd" aria-hidden="true">⌘K</span>
        </label>
        <button type="button" className="qa-sort" onClick={() => setSort((s) => (s === "newest" ? "oldest" : "newest"))}>
          {sort === "newest" ? t("blog.list.sortNewest") : t("blog.list.sortOldest")}
          {sort === "newest" ? <ChevronDown size={13} strokeWidth={2.2} /> : <ChevronUp size={13} strokeWidth={2.2} />}
        </button>
      </div>

      {/* Artículos */}
      {articles === null || (loading && articles.length === 0) ? (
        <div className="flex items-center justify-center py-20" style={{ color: "var(--ink-dim)" }}>
          <Loader2 size={20} className="animate-spin" />
        </div>
      ) : (
        <section aria-label="Artículos" className="qa-cards">
          {all.length === 0 ? (
            <div className="qa-blog-empty">
              <FileText size={26} style={{ color: "var(--ink-dim)" }} />
              <strong>{t("blog.empty")}</strong>
              <span>{t("blog.emptyHint")}</span>
              <button type="button" className="qa-btn-primary qa-btn--lg" style={{ marginTop: 8 }} disabled={busyId === -1} onClick={() => void openNew()}>
                <Plus size={15} strokeWidth={2.4} />
                {t("blog.list.emptyCta")}
              </button>
            </div>
          ) : visible.length === 0 && !featured ? (
            <div className="qa-blog-empty">
              <Search size={22} style={{ color: "var(--ink-dim)" }} />
              <span>{t("blog.list.noResults")}</span>
            </div>
          ) : (
            <>
              {featured && <FeaturedCard {...cardProps(featured)} />}
              {rest.map((a) => (
                <ArticleCard key={a.id} {...cardProps(a)} />
              ))}
            </>
          )}
        </section>
      )}

      {publishTarget && (
        <PublishArticleDialog
          isOpen
          onClose={() => setPublishTarget(null)}
          article={publishTarget}
          editorDoc={publishTarget.content_json && publishTarget.content_json.type === "doc" ? publishTarget.content_json : emptyDoc()}
          onPublished={(saved) => {
            handleSaved(saved);
            setPublishTarget(null);
          }}
        />
      )}
    </div>
  );
}

// ─── Piezas del listado ───────────────────────────────────────────────────────

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint: string }) {
  return (
    <div className="qa-tile">
      <span className="qa-tile-label">{label}</span>
      <span className="qa-tile-value">{value}</span>
      <span className="qa-tile-hint">{hint}</span>
    </div>
  );
}

function FilterTab({ current, value, onSelect, children }: { current: Filter; value: Filter; onSelect: (f: Filter) => void; children: ReactNode }) {
  return (
    <button type="button" role="tab" aria-selected={current === value} className="qa-tab" onClick={() => onSelect(value)}>
      {children}
    </button>
  );
}

interface CardProps {
  article: ArticleSummary;
  busy: boolean;
  publicUrl: string | null;
  onEdit: () => void;
  onExport: () => void;
  onDelete: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
}

/** Pastilla de estado: publicado (verde) · sólo con enlace (cian) · borrador (ámbar). */
function StatusPill({ article: a }: { article: ArticleSummary }) {
  const t = useT();
  if (isLive(a) && a.visibility === "unlisted") return <span className="qa-pill qa-pill--unlisted">{t("blog.list.statusUnlisted")}</span>;
  if (isLive(a)) return <span className="qa-pill qa-pill--published">{t("blog.list.statusPublished", { n: a.published_version })}</span>;
  return <span className="qa-pill qa-pill--draft">{t("blog.list.statusDraft")}</span>;
}

function CoverArt({ article: a, featured }: { article: ArticleSummary; featured?: boolean }) {
  const t = useT();
  const live = isLive(a);
  const badge = live ? t("blog.list.statusPublished", { n: a.published_version }) : t("blog.list.statusDraft");
  if (a.cover_url) {
    return (
      <div className="qa-card-cover">
        {/* eslint-disable-next-line @next/next/no-img-element -- upload del usuario, URL absoluta del Django */}
        <img src={a.cover_url} alt="" loading="lazy" />
        {featured && <span className="qa-card-cover-badge">{badge}</span>}
      </div>
    );
  }
  return (
    <div className="qa-card-cover qa-grid-cover">
      {featured ? (
        <span className="qa-card-cover-badge">{badge}</span>
      ) : live ? (
        <BarChart3 size={26} strokeWidth={1.6} />
      ) : (
        <FileText size={26} strokeWidth={1.6} />
      )}
    </div>
  );
}

function FeaturedCard({ article: a, busy, publicUrl, onEdit, onExport, onDelete, onPublish, onUnpublish }: CardProps) {
  const t = useT();
  return (
    <article className="qa-card qa-card--featured">
      <CoverArt article={a} featured />
      <div className="qa-card-body">
        <div className="qa-card-meta">
          <StatusPill article={a} />
          <span className="qa-card-date">
            {formatDate(a.published_at ?? a.updated_at)} · {t("blog.card.reading", { min: a.reading_time_min })}
          </span>
        </div>
        <button type="button" className="qa-card-title" onClick={onEdit}>
          {a.title || t("blog.untitled")}
        </button>
        <p className="qa-card-excerpt">{a.summary || a.excerpt || t("blog.list.noSummary")}</p>
        {a.tags.length > 0 && (
          <div className="qa-card-tags">
            {a.tags.map((x) => (
              <span key={x} className="qa-tag">#{x}</span>
            ))}
          </div>
        )}
        <div className="qa-card-actions">
          <button type="button" className="qa-btn-primary" onClick={onEdit} disabled={busy}>
            {t("blog.card.edit")}
          </button>
          {publicUrl && (
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="qa-btn-ghost" title={publicUrl}>
              {t("blog.list.viewPublic")}
            </a>
          )}
          <button type="button" className="qa-btn-ghost" onClick={onPublish} disabled={busy}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : null}
            {t("blog.list.republish")}
          </button>
          <span className="qa-card-slug" title={publicUrl ?? a.slug}>
            /u/{publicUrl ? publicUrl.replace(/^.*\/u\//, "") : a.slug}
          </span>
          <CardMenu busy={busy} published={isLive(a)} onExport={onExport} onUnpublish={onUnpublish} onDelete={onDelete} />
        </div>
      </div>
    </article>
  );
}

function ArticleCard({ article: a, busy, publicUrl, onEdit, onExport, onDelete, onPublish, onUnpublish }: CardProps) {
  const t = useT();
  const live = isLive(a);
  return (
    <article className={live ? "qa-card" : "qa-card qa-card--draft"}>
      <CoverArt article={a} />
      <div className="qa-card-body">
        <div className="qa-card-meta">
          <StatusPill article={a} />
          <span className="qa-card-date">
            {live ? formatDate(a.published_at ?? a.updated_at) : relativeDate(a.updated_at)} · {t("blog.card.reading", { min: a.reading_time_min })}
          </span>
        </div>
        <button type="button" className="qa-card-title" onClick={onEdit}>
          {a.title || t("blog.untitled")}
        </button>
        <p className="qa-card-excerpt">{a.summary || a.excerpt || t("blog.list.noSummary")}</p>
        {a.tags.length > 0 && (
          <div className="qa-card-tags">
            {a.tags.map((x) => (
              <span key={x} className="qa-tag">#{x}</span>
            ))}
          </div>
        )}
        <div className="qa-card-actions">
          <button type="button" className="qa-btn-ghost qa-btn--strong" onClick={onEdit} disabled={busy}>
            {live ? t("blog.card.edit") : t("blog.list.continueWriting")}
          </button>
          {live && publicUrl ? (
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="qa-btn-ghost" title={publicUrl}>
              {t("blog.list.viewPublic")}
            </a>
          ) : (
            <button type="button" className="qa-btn-ghost qa-btn--accent" onClick={onPublish} disabled={busy}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : null}
              {t("blog.card.publish")}
            </button>
          )}
          <CardMenu busy={busy} published={live} onExport={onExport} onUnpublish={onUnpublish} onDelete={onDelete} onRepublish={live ? onPublish : undefined} version={a.published_version} />
        </div>
      </div>
    </article>
  );
}

/** Menú "más acciones" de la tarjeta: Republicar · Exportar .md · Despublicar · Eliminar. */
function CardMenu({
  busy,
  published,
  onExport,
  onUnpublish,
  onDelete,
  onRepublish,
  version = 0,
}: {
  busy: boolean;
  published: boolean;
  onExport: () => void;
  onUnpublish: () => void;
  onDelete: () => void;
  onRepublish?: () => void;
  version?: number;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div className="qa-menu-wrap" ref={wrapRef}>
      <button type="button" className="qa-btn-icon" aria-label={t("blog.list.moreActions")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <MoreHorizontal size={15} />}
      </button>
      {open && (
        <div className="qa-menu" role="menu">
          {onRepublish && (
            <button type="button" role="menuitem" onClick={run(onRepublish)} disabled={busy}>
              <Upload size={13} />
              {t("blog.card.republish", { n: version + 1 })}
            </button>
          )}
          <button type="button" role="menuitem" onClick={run(onExport)} disabled={busy}>
            <Download size={13} />
            {t("blog.card.exportMd")}
          </button>
          {published && (
            <button type="button" role="menuitem" onClick={run(onUnpublish)} disabled={busy}>
              <EyeOff size={13} />
              {t("blog.card.unpublish")}
            </button>
          )}
          <button type="button" role="menuitem" className="qa-danger" onClick={run(onDelete)} disabled={busy}>
            <Trash2 size={13} />
            {t("blog.card.delete")}
          </button>
        </div>
      )}
    </div>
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

/** `18 sept 2026` (es-MX, sin hora). */
function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
}

/** `hace 2 h` / `ayer` / fecha, para borradores. */
function relativeDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diff = Date.now() - d.getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const days = Math.round(h / 24);
  if (days === 1) return "ayer";
  if (days < 7) return `hace ${days} días`;
  return formatDate(iso);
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
