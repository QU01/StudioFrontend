"use client";

// Editor de artículos (10-09): cabecera (título, slug, etiquetas, resumen,
// portada), barra de herramientas y el tiptap. Autoguardado con debounce de
// 1,5 s a `PATCH articles/<id>/` con indicador Guardado / Guardando… / Error.
//
// Se carga SIEMPRE por `dynamic(..., { ssr: false })` desde ArticleEditor.tsx:
// tiptap necesita DOM. "Publicar" y "Vista previa" son ganchos para 10-10.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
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
import { buildExtensions, type SlashCallbacks } from "./extensions";
import { EditorToolbar } from "./EditorToolbar";
import { TagsInput } from "./TagsInput";

export interface ArticleEditorProps {
  articleId: number;
  onBack: () => void;
  /** 10-10: abre el diálogo de publicación con el artículo ya guardado. */
  onPublish?: (article: Article) => void;
  /** Cada autoguardado correcto (para refrescar la lista sin volver a pedirla). */
  onSaved?: (article: Article) => void;
}

const AUTOSAVE_MS = 1500;

export default function ArticleEditorInner({ articleId, onBack, onPublish, onSaved }: ArticleEditorProps) {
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
  return <EditorForm key={article.id} initial={article} onBack={onBack} onPublish={onPublish} onSaved={onSaved} />;
}

// ─── Formulario + editor ──────────────────────────────────────────────────────

type SaveStatus = "saved" | "dirty" | "saving" | "error";

function EditorForm({
  initial,
  onBack,
  onPublish,
  onSaved,
}: {
  initial: Article;
  onBack: () => void;
  onPublish?: (article: Article) => void;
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
  const [preview, setPreview] = useState(false);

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
  const slashCallbacks = useMemo<SlashCallbacks>(
    () => ({
      onUnavailable: (what) => toast.info(tRef.current("blog.editor.insertSoon", { what })),
    }),
    [],
  );
  const extensions = useMemo(
    () =>
      buildExtensions({
        ...slashCallbacks,
        onUploadError: (err) => toast.error(err instanceof Error ? err.message : tRef.current("blog.editor.uploadFailed")),
      }),
    [slashCallbacks],
  );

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

  // ── Acciones de cabecera ──────────────────────────────────────────────────
  const handlePublish = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    await flush();
    if (Object.keys(pendingRef.current).length > 0) return; // el guardado falló: el toast ya avisó
    if (onPublish) onPublish(latestRef.current);
    else toast.info(t("blog.editor.publishSoon"));
  };

  const publicUrl = username && slugValid ? publicArticleUrl(PUBLIC_SITE_BASE, username, slug) : null;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Barra superior */}
      <div className="qa-topbar">
        <button type="button" onClick={onBack} className="qa-btn-ghost">
          <ArrowLeft size={13} />
          {t("blog.editor.back")}
        </button>
        <div className="flex-1" />
        <SaveIndicator status={status} />
        <button
          type="button"
          onClick={() => setPreview((p) => !p)}
          className="qa-btn-ghost"
          aria-pressed={preview}
          data-active={preview ? "true" : undefined}
        >
          {preview ? <EyeOff size={13} /> : <Eye size={13} />}
          {t("blog.editor.preview")}
        </button>
        <button type="button" onClick={() => void handlePublish()} className="qa-btn-primary" disabled={status === "saving"}>
          <Send size={13} />
          {t("blog.editor.publish")}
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

          {/* Metadatos */}
          <section className="qa-meta">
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
          </section>

          {preview && (
            <div className="qa-preview-note" role="note">
              <Eye size={14} />
              <span>{t("blog.editor.previewSoon")}</span>
            </div>
          )}

          {/* Editor */}
          <div className="qa-editor-shell">
            <EditorToolbar editor={editor} callbacks={slashCallbacks} />
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>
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
