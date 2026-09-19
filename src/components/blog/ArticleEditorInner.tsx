"use client";

// Editor de artículos (10-09): cabecera (título, slug, etiquetas, resumen,
// portada), barra de herramientas y el tiptap. Autoguardado con debounce de
// 1,5 s a `PATCH articles/<id>/` con indicador Guardado / Guardando… / Error.
//
// Se carga SIEMPRE por `dynamic(..., { ssr: false })` desde ArticleEditor.tsx:
// tiptap necesita DOM.
//
// 10-10: los tres selectores (widget / dashboard / artefacto) entran por los
// callbacks de `buildExtensions` — las funciones que recibe el editor son estables
// (sólo llaman a un setter) para no recrearlo —, "Publicar" abre
// `PublishArticleDialog` con el documento vivo y "Vista previa" pinta el artículo
// con el renderer público (ArticlePreview).

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ExternalLink,
  Hash,
  Image as ImageIcon,
  Link2,
  Eye,
  ImagePlus,
  Loader2,
  Send,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthContext";
import { useT } from "@/lib/i18n";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
import { uploadImage } from "@/lib/profile";
import { SLUG_RE, publicArticleUrl, slugify } from "@/lib/publishing";
import {
  ARTICLE_LIMITS,
  ArticleError,
  RESERVED_SLUGS,
  emptyDoc,
  getArticle,
  updateArticle,
  type Article,
  type ArticlePatch,
} from "@/lib/articles";
import { PublishArticleDialog } from "@/components/publishing/PublishArticleDialog";
import {
  buildExtensions,
  clampRows,
  type ArtifactCardAttrs,
  type DashboardEmbedAttrs,
  type EditorCallbacks,
  type SlashCallbacks,
  type UpdateAttrs,
  type WidgetEmbedAttrs,
} from "./extensions";
import { EditorToolbar } from "./EditorToolbar";
import { TagsInput } from "./TagsInput";
import { ArticlePreview } from "./ArticlePreview";
import { WidgetPickerModal, type WidgetPickerValue } from "./pickers/WidgetPickerModal";
import { DashboardPickerModal, type DashboardPickerValue } from "./pickers/DashboardPickerModal";
import { ArtifactPickerModal, type ArtifactPickerValue } from "./pickers/ArtifactPickerModal";

export interface ArticleEditorProps {
  articleId: number;
  onBack: () => void;
  /** Cada autoguardado o publicación correctos (para refrescar la lista sin volver a pedirla). */
  onSaved?: (article: Article) => void;
}

const AUTOSAVE_MS = 1500;

export default function ArticleEditorInner({ articleId, onBack, onSaved }: ArticleEditorProps) {
  const t = useT();
  const [article, setArticle] = useState<Article | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getArticle(articleId)
      .then((a) => {
        if (!cancelled) setArticle(a);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : t("blog.editor.loadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [articleId, t]);

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3" style={{ color: "var(--ink-muted)" }}>
        <AlertCircle size={20} style={{ color: "var(--error)" }} />
        <span className="text-[13px]">{loadError}</span>
        <button type="button" onClick={onBack} className="qa-btn-ghost">
          <ArrowLeft size={13} />
          {t("blog.editor.back")}
        </button>
      </div>
    );
  }
  if (!article) {
    return (
      <div className="flex items-center justify-center h-full" style={{ color: "var(--ink-dim)" }}>
        <Loader2 size={20} className="animate-spin" />
      </div>
    );
  }
  // `key`: el formulario se inicializa desde el artículo cargado (sin setState en efectos).
  return <EditorForm key={article.id} initial={article} onBack={onBack} onSaved={onSaved} />;
}

// ─── Formulario + editor ──────────────────────────────────────────────────────

type SaveStatus = "saved" | "dirty" | "saving" | "error";

/** Selector abierto: inserción (con el editor) o edición de un nodo existente. */
type PickerState =
  | { kind: "widget"; mode: "insert"; editor: Editor }
  | { kind: "widget"; mode: "edit"; initial: WidgetPickerValue | null; update: UpdateAttrs }
  | { kind: "dashboard"; mode: "insert"; editor: Editor }
  | { kind: "dashboard"; mode: "edit"; initial: { published_dashboard_id: number | null; display: DashboardEmbedAttrs["display"] }; update: UpdateAttrs }
  | { kind: "artifact"; mode: "insert"; editor: Editor }
  | { kind: "artifact"; mode: "edit"; initial: { kind: ArtifactCardAttrs["kind"]; id: number | null }; update: UpdateAttrs };

function EditorForm({
  initial,
  onBack,
  onSaved,
}: {
  initial: Article;
  onBack: () => void;
  onSaved?: (article: Article) => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const username = user?.username ?? "";

  const [title, setTitle] = useState(initial.title);
  const [slug, setSlug] = useState(initial.slug);
  const [slugTouched, setSlugTouched] = useState(initial.slug !== slugify(initial.title));
  const [tags, setTags] = useState<string[]>(initial.tags ?? []);
  const [summary, setSummary] = useState(initial.summary ?? "");
  const [cover, setCover] = useState<{ id: number; url: string } | null>(
    initial.cover && initial.cover_url ? { id: initial.cover, url: initial.cover_url } : null,
  );
  const [coverUploading, setCoverUploading] = useState(false);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [serverError, setServerError] = useState<{ field: string | null; message: string } | null>(null);
  // Vista previa: el documento se captura al activarla (el editor sigue montado, oculto).
  const [previewDoc, setPreviewDoc] = useState<JSONContent | null>(null);
  // Estado de publicación (cambia al publicar/republicar desde aquí).
  const [pub, setPub] = useState<Pick<Article, "status" | "published_version" | "published_at" | "visibility" | "license">>({
    status: initial.status,
    published_version: initial.published_version,
    published_at: initial.published_at,
    visibility: initial.visibility,
    license: initial.license,
  });
  // Documento capturado al pulsar "Publicar" (el diálogo congela ESE documento).
  const [publishDoc, setPublishDoc] = useState<JSONContent | null>(null);
  // Metadatos plegados por defecto: la página es para escribir. Se abren a mano o si
  // el slug es inválido (hay que verlo para corregirlo).
  const [metaOpen, setMetaOpen] = useState(false);
  const [picker, setPicker] = useState<PickerState | null>(null);

  // ── Autoguardado ──────────────────────────────────────────────────────────
  const latestRef = useRef<Article>(initial);
  const pendingRef = useRef<ArticlePatch>({});
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  const flush = useCallback(async () => {
    if (inFlightRef.current) return;
    const patch = pendingRef.current;
    if (Object.keys(patch).length === 0) return;
    pendingRef.current = {};
    inFlightRef.current = true;
    setStatus("saving");
    try {
      const saved = await updateArticle(latestRef.current.id, patch);
      latestRef.current = saved;
      setServerError(null);
      onSavedRef.current?.(saved);
      inFlightRef.current = false;
      if (Object.keys(pendingRef.current).length > 0) {
        setStatus("dirty");
        void flush();
      } else {
        setStatus("saved");
      }
    } catch (err) {
      inFlightRef.current = false;
      // Lo que falló vuelve a la cola (lo más nuevo gana) para reintentar al siguiente cambio.
      pendingRef.current = { ...patch, ...pendingRef.current };
      setStatus("error");
      if (err instanceof ArticleError) {
        setServerError({ field: err.field, message: err.errors[0] ?? err.message });
        if (err.field === null) toast.error(err.errors[0] ?? err.message);
      } else {
        toast.error(err instanceof Error ? err.message : "No se pudo guardar el artículo.");
      }
    }
  }, []);

  const queue = useCallback(
    (patch: ArticlePatch) => {
      pendingRef.current = { ...pendingRef.current, ...patch };
      setStatus((s) => (s === "saving" ? s : "dirty"));
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flush();
      }, AUTOSAVE_MS);
    },
    [flush],
  );

  useEffect(() => {
    return () => {
      // Al desmontar, lo pendiente se envía sin esperar al debounce.
      if (timerRef.current) clearTimeout(timerRef.current);
      void flush();
    };
  }, [flush]);

  // ── Slug ──────────────────────────────────────────────────────────────────
  const slugError = useMemo(() => {
    if (!SLUG_RE.test(slug)) return t("blog.editor.slugInvalid");
    if (RESERVED_SLUGS.has(slug)) return t("blog.editor.slugReserved");
    if (serverError?.field === "slug") return serverError.message;
    return null;
  }, [slug, serverError, t]);
  const slugValid = SLUG_RE.test(slug) && !RESERVED_SLUGS.has(slug);

  const handleTitle = (value: string) => {
    const next = value.slice(0, ARTICLE_LIMITS.titleMax);
    setTitle(next);
    const patch: ArticlePatch = { title: next };
    if (!slugTouched) {
      const auto = slugify(next);
      setSlug(auto);
      if (SLUG_RE.test(auto) && !RESERVED_SLUGS.has(auto)) patch.slug = auto;
    }
    queue(patch);
  };

  const handleSlug = (value: string) => {
    const next = value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80);
    setSlugTouched(true);
    setSlug(next);
    setServerError((e) => (e?.field === "slug" ? null : e));
    if (SLUG_RE.test(next) && !RESERVED_SLUGS.has(next)) queue({ slug: next });
  };

  const handleTags = (next: string[]) => {
    setTags(next);
    queue({ tags: next });
  };

  const handleSummary = (value: string) => {
    const next = value.slice(0, ARTICLE_LIMITS.summaryMax);
    setSummary(next);
    queue({ summary: next });
  };

  const handleCover = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCoverUploading(true);
    try {
      const up = await uploadImage(file);
      setCover({ id: up.id, url: up.url });
      queue({ cover: up.id });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.editor.coverFailed"));
    } finally {
      setCoverUploading(false);
    }
  };

  const removeCover = () => {
    setCover(null);
    queue({ cover: null });
  };

  // ── Editor ────────────────────────────────────────────────────────────────
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  // Los callbacks que recibe el editor son estables: sólo abren el selector con
  // `setPicker` (un setter) y el resto del estado se lee al confirmar.
  const slashCallbacks = useMemo<SlashCallbacks>(
    () => ({
      onInsertWidget: (editor) => setPicker({ kind: "widget", mode: "insert", editor }),
      onInsertDashboard: (editor) => setPicker({ kind: "dashboard", mode: "insert", editor }),
      onInsertArtifact: (editor) => setPicker({ kind: "artifact", mode: "insert", editor }),
      onUnavailable: (what) => toast.info(tRef.current("blog.editor.insertSoon", { what })),
    }),
    [],
  );
  const extensions = useMemo(() => {
    const callbacks: EditorCallbacks = {
      ...slashCallbacks,
      onUploadError: (err) => toast.error(err instanceof Error ? err.message : tRef.current("blog.editor.uploadFailed")),
      onConfigureWidget: (node: ProseMirrorNode, update) => {
        const attrs = node.attrs as WidgetEmbedAttrs;
        setPicker({ kind: "widget", mode: "edit", initial: attrs.widget ? { widget: attrs.widget, h: clampRows(attrs.h) } : null, update });
      },
      onConfigureDashboard: (node: ProseMirrorNode, update) => {
        const attrs = node.attrs as DashboardEmbedAttrs;
        setPicker({ kind: "dashboard", mode: "edit", initial: { published_dashboard_id: attrs.published_dashboard_id, display: attrs.display }, update });
      },
      onConfigureArtifact: (node: ProseMirrorNode, update) => {
        const attrs = node.attrs as ArtifactCardAttrs;
        setPicker({ kind: "artifact", mode: "edit", initial: { kind: attrs.kind, id: attrs.id }, update });
      },
    };
    return buildExtensions(callbacks);
  }, [slashCallbacks]);

  const editor = useEditor(
    {
      extensions,
      content: initial.content_json && initial.content_json.type === "doc" ? initial.content_json : emptyDoc(),
      immediatelyRender: false,
      editorProps: { attributes: { class: "quasar-article-editor", spellcheck: "true" } },
      onUpdate: ({ editor: e }) => queue({ content_json: e.getJSON() }),
    },
    [extensions, queue],
  );

  // ── Selectores (10-10) ────────────────────────────────────────────────────
  const closePicker = useCallback(() => setPicker(null), []);

  const confirmWidget = (value: WidgetPickerValue) => {
    if (!picker || picker.kind !== "widget") return;
    const attrs: WidgetEmbedAttrs = { schema: 1, h: clampRows(value.h), caption: "", widget: value.widget };
    if (picker.mode === "insert") picker.editor.chain().focus().insertContent({ type: "widgetEmbed", attrs }).run();
    else picker.update({ widget: value.widget, h: clampRows(value.h) });
    setPicker(null);
  };

  const confirmDashboard = (value: DashboardPickerValue) => {
    if (!picker || picker.kind !== "dashboard") return;
    if (picker.mode === "insert") picker.editor.chain().focus().insertContent({ type: "dashboardEmbed", attrs: { schema: 1, ...value } }).run();
    else picker.update({ ...value });
    setPicker(null);
  };

  const confirmArtifact = (value: ArtifactPickerValue) => {
    if (!picker || picker.kind !== "artifact") return;
    if (picker.mode === "insert") picker.editor.chain().focus().insertContent({ type: "artifactCard", attrs: { schema: 1, ...value } }).run();
    else picker.update({ ...value });
    setPicker(null);
  };

  // ── Acciones de cabecera ──────────────────────────────────────────────────
  /** Envía lo pendiente sin esperar al debounce; false si el guardado falló (el toast ya avisó). */
  const flushNow = async (): Promise<boolean> => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    await flush();
    return Object.keys(pendingRef.current).length === 0;
  };

  const handlePublish = async () => {
    if (!editor) return;
    if (!(await flushNow())) return;
    setPublishDoc(editor.getJSON());
  };

  const handlePublished = (saved: Article) => {
    latestRef.current = saved;
    setTitle(saved.title);
    setSlug(saved.slug);
    setSlugTouched(true);
    setSummary(saved.summary ?? "");
    setPub({ status: saved.status, published_version: saved.published_version, published_at: saved.published_at, visibility: saved.visibility, license: saved.license });
    onSavedRef.current?.(saved);
  };

  const togglePreview = () => {
    if (previewDoc) setPreviewDoc(null);
    else if (editor) setPreviewDoc(editor.getJSON());
  };

  const publicUrl = username && slugValid ? publicArticleUrl(PUBLIC_SITE_BASE, username, slug) : null;
  const isPublished = pub.status === "published" && pub.published_version > 0;
  const publishedUrl = isPublished && username ? publicArticleUrl(PUBLIC_SITE_BASE, username, latestRef.current.slug) : null;

  return (
    <div className="flex flex-col h-full min-h-0">
      {previewDoc && (
        <ArticlePreview
          article={{
            slug,
            title,
            summary,
            tags,
            license: pub.license,
            cover_url: cover?.url ?? null,
            published_version: pub.published_version,
            published_at: pub.published_at,
          }}
          doc={previewDoc}
          onBack={() => setPreviewDoc(null)}
        />
      )}
      {/* El editor sigue montado durante la vista previa (tiptap no se recrea). */}
      <div className={previewDoc ? "hidden" : "flex flex-col h-full min-h-0"}>
      {/* Barra superior */}
      <div className="qa-topbar">
        <button type="button" onClick={onBack} className="qa-btn-ghost">
          <ArrowLeft size={13} />
          {t("blog.editor.back")}
        </button>
        {isPublished && (
          <span className="qa-badge" style={{ color: "var(--success)", borderColor: "color-mix(in srgb, var(--success) 45%, transparent)" }}>
            {t("blog.editor.publishedBadge", { n: pub.published_version })}
          </span>
        )}
        {publishedUrl && (
          <a href={publishedUrl} target="_blank" rel="noopener noreferrer" className="qa-btn-ghost" title={publishedUrl}>
            <ExternalLink size={13} />
            {t("blog.editor.openPublic")}
          </a>
        )}
        <div className="flex-1" />
        <SaveIndicator status={status} />
        <button type="button" onClick={togglePreview} className="qa-btn-ghost" disabled={!editor}>
          <Eye size={13} />
          {t("blog.editor.preview")}
        </button>
        <button type="button" onClick={() => void handlePublish()} className="qa-btn-primary" disabled={status === "saving" || !editor}>
          <Send size={13} />
          {isPublished ? t("blog.editor.republish", { n: pub.published_version + 1 }) : t("blog.editor.publish")}
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-8 pt-8 pb-24">
          {/* Título */}
          <input
            value={title}
            onChange={(e) => handleTitle(e.target.value)}
            placeholder={t("blog.editor.titlePlaceholder")}
            maxLength={ARTICLE_LIMITS.titleMax}
            className="qa-title-input"
            aria-label={t("blog.editor.titlePlaceholder")}
          />

          {/* Metadatos (plegados) */}
          <section className="qa-meta" data-open={metaOpen || !!slugError ? "true" : "false"}>
            <button type="button" className="qa-meta-toggle" onClick={() => setMetaOpen((o) => !o)} aria-expanded={metaOpen || !!slugError}>
              <span className="qa-meta-chip" style={slugError ? { color: "var(--error)" } : undefined}>
                <Link2 size={12} />
                <span className="qa-mono truncate">{slugError ? t("blog.editor.slug") + " ✕" : publicUrl ?? `/${slug || "…"}`}</span>
              </span>
              <span className="qa-meta-chip"><Hash size={12} />{tags.length ? tags.map((x) => `#${x}`).join(" ") : t("blog.editor.tags")}</span>
              <span className="qa-meta-chip"><ImageIcon size={12} />{cover ? t("blog.editor.cover") + " ✓" : t("blog.editor.cover")}</span>
              <span className="flex-1" />
              <span className="qa-meta-chip qa-meta-chip--action">
                {t("blog.editor.details")}
                <ChevronDown size={13} className="qa-meta-chevron" />
              </span>
            </button>
            <div className="qa-meta-body">
            <div className="qa-meta-row">
              <label className="qa-field">
                <span className="qa-label">{t("blog.editor.slug")}</span>
                <input
                  value={slug}
                  onChange={(e) => handleSlug(e.target.value)}
                  placeholder={t("blog.editor.slugPlaceholder")}
                  className="qa-input qa-mono"
                  spellCheck={false}
                  aria-invalid={!!slugError}
                />
                <span className="qa-help" style={{ color: slugError ? "var(--error)" : "var(--ink-dim)" }}>
                  {slugError ?? (publicUrl ? `${t("blog.editor.publicUrl")}: ${publicUrl}` : "")}
                </span>
              </label>
              <div className="qa-field">
                <span className="qa-label">{t("blog.editor.cover")}</span>
                <CoverPicker cover={cover} uploading={coverUploading} onPick={handleCover} onRemove={removeCover} />
              </div>
            </div>
            <div className="qa-meta-row">
              <div className="qa-field">
                <span className="qa-label">{t("blog.editor.tags")}</span>
                <TagsInput value={tags} onChange={handleTags} />
              </div>
              <label className="qa-field">
                <span className="qa-label flex justify-between">
                  {t("blog.editor.summary")}
                  <span className="qa-mono" style={{ color: summary.length >= ARTICLE_LIMITS.summaryMax ? "var(--warning)" : "var(--ink-dim)" }}>
                    {summary.length}/{ARTICLE_LIMITS.summaryMax}
                  </span>
                </span>
                <textarea
                  value={summary}
                  onChange={(e) => handleSummary(e.target.value)}
                  placeholder={t("blog.editor.summaryPlaceholder")}
                  maxLength={ARTICLE_LIMITS.summaryMax}
                  rows={2}
                  className="qa-input resize-y"
                />
              </label>
            </div>
            </div>
          </section>

          {/* Editor */}
          <div className="qa-editor-shell">
            <EditorToolbar editor={editor} callbacks={slashCallbacks} />
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>
      </div>

      {/* Selectores (10-10) */}
      <WidgetPickerModal
        isOpen={picker?.kind === "widget"}
        initial={picker?.kind === "widget" && picker.mode === "edit" ? picker.initial : null}
        onClose={closePicker}
        onConfirm={confirmWidget}
      />
      <DashboardPickerModal
        isOpen={picker?.kind === "dashboard"}
        initial={picker?.kind === "dashboard" && picker.mode === "edit" ? picker.initial : null}
        onClose={closePicker}
        onConfirm={confirmDashboard}
      />
      <ArtifactPickerModal
        isOpen={picker?.kind === "artifact"}
        initial={picker?.kind === "artifact" && picker.mode === "edit" ? picker.initial : null}
        onClose={closePicker}
        onConfirm={confirmArtifact}
      />

      {/* Publicar (10-10) */}
      {publishDoc && (
        <PublishArticleDialog
          isOpen
          onClose={() => setPublishDoc(null)}
          article={{ ...latestRef.current, ...pub }}
          editorDoc={publishDoc}
          onPublished={handlePublished}
        />
      )}
    </div>
  );
}

// ─── Piezas ───────────────────────────────────────────────────────────────────

function SaveIndicator({ status }: { status: SaveStatus }) {
  const t = useT();
  const map: Record<SaveStatus, { icon: ReactNode; label: string; color: string }> = {
    saved: { icon: <Check size={12} />, label: t("blog.editor.saved"), color: "var(--success)" },
    dirty: { icon: <span className="qa-dot" />, label: t("blog.editor.unsaved"), color: "var(--ink-dim)" },
    saving: { icon: <Loader2 size={12} className="animate-spin" />, label: t("blog.editor.saving"), color: "var(--ink-muted)" },
    error: { icon: <AlertCircle size={12} />, label: t("blog.editor.saveError"), color: "var(--error)" },
  };
  const { icon, label, color } = map[status];
  return (
    <span className="qa-save-indicator" style={{ color }} role="status" aria-live="polite">
      {icon}
      {label}
    </span>
  );
}

function CoverPicker({
  cover,
  uploading,
  onPick,
  onRemove,
}: {
  cover: { id: number; url: string } | null;
  uploading: boolean;
  onPick: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="qa-cover">
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element -- upload del usuario, URL absoluta del Django
        <img src={cover.url} alt="" className="qa-cover-thumb" />
      ) : (
        <div className="qa-cover-thumb qa-cover-empty">
          <ImagePlus size={16} />
        </div>
      )}
      <div className="flex flex-col gap-1">
        <button type="button" className="qa-btn-ghost" disabled={uploading} onClick={() => inputRef.current?.click()}>
          {uploading ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
          {uploading ? t("blog.editor.coverUploading") : cover ? t("blog.editor.coverChange") : t("blog.editor.coverPick")}
        </button>
        {cover && (
          <button type="button" className="qa-btn-ghost qa-danger" disabled={uploading} onClick={onRemove}>
            <Trash2 size={12} />
            {t("blog.editor.coverRemove")}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPick} />
    </div>
  );
}
