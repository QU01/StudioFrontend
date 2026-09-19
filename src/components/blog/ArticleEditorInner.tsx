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
//
// 10-14: rediseño a tres carriles. Izquierda: ESQUEMA (títulos y bloques del
// documento, clic = ir al nodo) + INSERTAR. Centro: portada como banner, título
// Orbitron, chips de metadatos, píldora de herramientas sticky y la prosa.
// Derecha: PUBLICACIÓN (visibilidad/licencia que el diálogo recibe como valores
// iniciales), SALE DE TU EQUIPO (freezeArticleDoc con debounce de 1,5 s: lo mismo
// que verá el diálogo), ASÍ SE VERÁ (mini tarjeta + URL) y Publicar/Despublicar.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  Eye,
  Hash,
  Image as ImageIcon,
  ImagePlus,
  LayoutDashboard,
  LayoutPanelTop,
  Link2,
  Loader2,
  Package,
  Send,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthContext";
import { useT } from "@/lib/i18n";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
import { uploadImage } from "@/lib/profile";
import { SLUG_RE, formatBytes, publicArticleUrl, slugify } from "@/lib/publishing";
import { freezeArticleDoc, walkDoc, type FrozenArticle } from "@/lib/articlePublish";
import { listRuns } from "@/lib/dashboardSources";
import type { RunSummary } from "@/components/dashboard-builder/types";
import {
  ARTICLE_LIMITS,
  ArticleError,
  RESERVED_SLUGS,
  emptyDoc,
  getArticle,
  unpublishArticle,
  updateArticle,
  type Article,
  type ArticlePatch,
} from "@/lib/articles";
import { PublishArticleDialog } from "@/components/publishing/PublishArticleDialog";
import { LICENSES } from "@/components/publishing/PublishDialog";
import {
  ARTIFACT_KIND_LABELS,
  buildExtensions,
  clampRows,
  pickImageAndInsert,
  type ArtifactCardAttrs,
  type ArtifactKind,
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
/** Retardo del recálculo de "Sale de tu equipo" tras el último cambio del documento. */
const FREEZE_MS = 1500;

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

// ─── Esquema y estadísticas del documento ─────────────────────────────────────

type OutlineKind = "heading" | "widget" | "dashboard" | "artifact" | "image";

interface OutlineEntry {
  pos: number;
  kind: OutlineKind;
  level: number;
  label: string;
}

interface DocStats {
  outline: OutlineEntry[];
  words: number;
  readingMin: number;
}

/** Caché por documento ProseMirror: las transacciones de sólo selección no recalculan nada. */
const statsCache = new WeakMap<ProseMirrorNode, DocStats>();

function computeDocStats(doc: ProseMirrorNode): DocStats {
  const cached = statsCache.get(doc);
  if (cached) return cached;
  const outline: OutlineEntry[] = [];
  doc.descendants((node, pos) => {
    switch (node.type.name) {
      case "heading": {
        const level = Number(node.attrs.level) || 1;
        outline.push({ pos, kind: "heading", level, label: node.textContent.trim() || "…" });
        return false;
      }
      case "widgetEmbed": {
        const w = (node.attrs as WidgetEmbedAttrs).widget;
        const title = w && typeof w.config?.title === "string" && w.config.title.trim() ? w.config.title : w?.type ?? "—";
        outline.push({ pos, kind: "widget", level: 2, label: title });
        return false;
      }
      case "dashboardEmbed": {
        outline.push({ pos, kind: "dashboard", level: 2, label: (node.attrs as DashboardEmbedAttrs).title || "—" });
        return false;
      }
      case "artifactCard": {
        const a = node.attrs as ArtifactCardAttrs;
        const kind = a.kind && a.kind in ARTIFACT_KIND_LABELS ? ARTIFACT_KIND_LABELS[a.kind as ArtifactKind] : "Artefacto";
        outline.push({ pos, kind: "artifact", level: 2, label: `${kind.toUpperCase()} · ${a.title || "—"}` });
        return false;
      }
      case "image": {
        outline.push({ pos, kind: "image", level: 2, label: String(node.attrs.alt || "") });
        return false;
      }
      default:
        return true;
    }
  });
  const words = doc.textBetween(0, doc.content.size, " ", " ").split(/\s+/).filter(Boolean).length;
  const stats: DocStats = { outline, words, readingMin: Math.max(1, Math.round(words / 200)) };
  statsCache.set(doc, stats);
  return stats;
}

/** Lo que el carril derecho enseña además de los widgets congelados (referencias, uploads). */
interface LeavesInfo {
  frozen: FrozenArticle;
  images: number;
  dashboards: string[];
  artifacts: Array<{ kind: string; title: string }>;
}

function collectLeaves(doc: JSONContent, frozen: FrozenArticle): LeavesInfo {
  let images = 0;
  const dashboards: string[] = [];
  const artifacts: Array<{ kind: string; title: string }> = [];
  walkDoc(doc, (n) => {
    if (n.type === "image") images++;
    else if (n.type === "dashboardEmbed") dashboards.push(String(n.attrs?.title || "—"));
    else if (n.type === "artifactCard") {
      const kind = n.attrs?.kind as string | undefined;
      artifacts.push({
        kind: kind && kind in ARTIFACT_KIND_LABELS ? ARTIFACT_KIND_LABELS[kind as ArtifactKind] : "Artefacto",
        title: String(n.attrs?.title || "—"),
      });
    }
  });
  return { frozen, images, dashboards, artifacts };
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
  /** Dimensiones reales de la portada (se leen del <img> al cargar). */
  const [coverDims, setCoverDims] = useState<{ url: string; w: number; h: number } | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [serverError, setServerError] = useState<{ field: string | null; message: string } | null>(null);
  // Vista previa: el documento se captura al activarla (el editor sigue montado, oculto).
  const [previewDoc, setPreviewDoc] = useState<JSONContent | null>(null);
  // Estado de publicación (cambia al publicar/republicar/despublicar desde aquí).
  // `visibility`/`license` también son lo que el carril derecho edita: el diálogo los recibe como iniciales.
  const [pub, setPub] = useState<Pick<Article, "status" | "published_version" | "published_at" | "visibility" | "license">>({
    status: initial.status,
    published_version: initial.published_version,
    published_at: initial.published_at,
    visibility: initial.visibility,
    license: initial.license,
  });
  const [unpublishing, setUnpublishing] = useState(false);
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
        const ts = Date.now();
        setSavedAt(ts);
        setNow(ts);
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

  // "Guardado · hace N s": el reloj sólo corre mientras hay algo guardado que fechar.
  useEffect(() => {
    if (status !== "saved" || savedAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, [status, savedAt]);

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
      if (up.width && up.height) setCoverDims({ url: up.url, w: up.width, h: up.height });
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

  // "Sale de tu equipo": el documento se vuelve a congelar 1,5 s después del último cambio.
  const [docTick, setDocTick] = useState(0);
  const freezeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleFreeze = useCallback(() => {
    if (freezeTimerRef.current) clearTimeout(freezeTimerRef.current);
    freezeTimerRef.current = setTimeout(() => {
      freezeTimerRef.current = null;
      setDocTick((k) => k + 1);
    }, FREEZE_MS);
  }, []);
  useEffect(() => {
    return () => {
      if (freezeTimerRef.current) clearTimeout(freezeTimerRef.current);
    };
  }, []);

  const editor = useEditor(
    {
      extensions,
      content: initial.content_json && initial.content_json.type === "doc" ? initial.content_json : emptyDoc(),
      immediatelyRender: false,
      editorProps: { attributes: { class: "quasar-article-editor", spellcheck: "true" } },
      onUpdate: ({ editor: e }) => {
        queue({ content_json: e.getJSON() });
        scheduleFreeze();
      },
    },
    [extensions, queue, scheduleFreeze],
  );

  // Esquema + recuento de palabras (cacheado por documento: ver computeDocStats).
  // `useEditorState` no refresca su snapshot cuando el editor pasa de null a instancia
  // (sólo en la primera transacción): hasta entonces se lee el documento directamente.
  const liveStats = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? computeDocStats(e.state.doc) : null),
  });
  const docStats = liveStats ?? (editor ? computeDocStats(editor.state.doc) : null);

  const goToNode = (entry: OutlineEntry) => {
    if (!editor) return;
    if (entry.kind === "heading") editor.chain().focus().setTextSelection(entry.pos + 1).run();
    else editor.chain().focus().setNodeSelection(entry.pos).run();
    const dom = editor.view.nodeDOM(entry.pos);
    const el = dom instanceof HTMLElement ? dom : ((dom as Node | null)?.parentElement ?? null);
    // Tras el scroll mínimo que hace ProseMirror al enfocar: centrar el nodo en la columna.
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "center" }));
  };

  // Corridas (una vez) + congelación ligada al tick del documento.
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    listRuns()
      .then((rs) => {
        if (!cancelled) setRuns(rs);
      })
      .catch(() => {
        if (!cancelled) setRuns([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [leaves, setLeaves] = useState<{ key: number; value: LeavesInfo } | null>(null);
  useEffect(() => {
    if (!editor || !runs) return;
    let cancelled = false;
    const doc = editor.getJSON();
    freezeArticleDoc(doc, runs, {}).then((frozen) => {
      if (!cancelled) setLeaves({ key: docTick, value: collectLeaves(doc, frozen) });
    });
    return () => {
      cancelled = true;
    };
  }, [editor, runs, docTick]);
  const leavesStale = !leaves || leaves.key !== docTick;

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

  /** Aplica lo que devuelve el servidor tras publicar / despublicar. */
  const applyServerArticle = (saved: Article) => {
    latestRef.current = saved;
    setTitle(saved.title);
    setSlug(saved.slug);
    setSlugTouched(true);
    setSummary(saved.summary ?? "");
    setPub({ status: saved.status, published_version: saved.published_version, published_at: saved.published_at, visibility: saved.visibility, license: saved.license });
    onSavedRef.current?.(saved);
  };

  const handleUnpublish = async () => {
    if (!window.confirm(t("blog.confirmUnpublish", { title: title || t("blog.untitled") }))) return;
    setUnpublishing(true);
    try {
      const saved = await unpublishArticle(latestRef.current.id);
      applyServerArticle(saved);
      toast.success(t("blog.unpublished"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("blog.loadFailed"));
    } finally {
      setUnpublishing(false);
    }
  };

  const togglePreview = () => {
    if (previewDoc) setPreviewDoc(null);
    else if (editor) setPreviewDoc(editor.getJSON());
  };

  const publicUrl = username && slugValid ? publicArticleUrl(PUBLIC_SITE_BASE, username, slug) : null;
  const isPublished = pub.status === "published" && pub.published_version > 0 && pub.visibility !== "private";
  const publishedUrl = isPublished && username ? publicArticleUrl(PUBLIC_SITE_BASE, username, latestRef.current.slug) : null;
  const visibility: "public" | "unlisted" = pub.visibility === "unlisted" ? "unlisted" : "public";
  const setVisibility = (v: "public" | "unlisted") => setPub((p) => ({ ...p, visibility: v }));
  const setLicense = (l: string) => setPub((p) => ({ ...p, license: l }));
  const publishLabel = isPublished ? t("blog.editor.republish", { n: pub.published_version + 1 }) : t("blog.editor.publish");
  const publishDisabled = status === "saving" || !editor;

  const coverFormat = cover ? formatFromUrl(cover.url) : "";
  const coverBadge = cover
    ? coverDims && coverDims.url === cover.url
      ? t("blog.editor.coverBadge", { w: coverDims.w, h: coverDims.h, fmt: coverFormat })
      : t("blog.editor.coverLoading")
    : null;

  return (
    <div className="qa-ed">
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
      <div className={previewDoc ? "hidden" : "qa-ed"}>
        {/* Barra superior */}
        <header className="qa-topbar">
          <button type="button" onClick={onBack} className="qa-btn-ghost" title={t("blog.editor.back")}>
            <ArrowLeft size={14} strokeWidth={2.2} />
            {t("blog.editor.backShort")}
          </button>
          <span className="qa-ed-crumb-sep">/</span>
          <span className="qa-ed-crumb" title={title}>
            {title || t("blog.untitled")}
          </span>
          {isPublished &&
            (pub.visibility === "unlisted" ? (
              <span className="qa-pill qa-pill--unlisted">{t("blog.list.statusUnlisted")}</span>
            ) : (
              <span className="qa-pill qa-pill--published">{t("blog.editor.publishedBadge", { n: pub.published_version })}</span>
            ))}
          <div className="flex-1" />
          <SaveIndicator status={status} savedAt={savedAt} now={now} />
          {docStats && (
            <span className="qa-ed-stats">{t("blog.editor.wordCount", { words: formatNumber(docStats.words), min: docStats.readingMin })}</span>
          )}
          <button type="button" onClick={togglePreview} className="qa-btn-ghost" disabled={!editor}>
            <Eye size={14} />
            {t("blog.editor.publicView")}
          </button>
          <button type="button" onClick={() => void handlePublish()} className="qa-btn-primary" disabled={publishDisabled}>
            <Send size={14} strokeWidth={2.2} />
            {publishLabel}
          </button>
        </header>

        <div className="qa-ed-grid">
          {/* Carril izquierdo: esquema + insertar */}
          <aside className="qa-ed-rail qa-ed-rail--left" aria-label="Esquema e inserción">
            <div className="qa-ed-rail-section">
              <span className="qa-eyebrow">{t("blog.editor.outline")}</span>
              {docStats && docStats.outline.length > 0 ? (
                <nav className="qa-outline">
                  {docStats.outline.map((entry, i) => (
                    <button
                      type="button"
                      key={`${entry.pos}-${i}`}
                      data-level={entry.level}
                      data-kind={entry.kind}
                      onClick={() => goToNode(entry)}
                      title={entry.label}
                    >
                      <OutlineIcon kind={entry.kind} />
                      <span>{outlineText(entry, t)}</span>
                    </button>
                  ))}
                </nav>
              ) : (
                <span className="qa-outline-empty">{t("blog.editor.outlineEmpty")}</span>
              )}
            </div>
            <div className="qa-ed-rail-section">
              <span className="qa-eyebrow">{t("blog.editor.insert")}</span>
              <div className="qa-insert-grid">
                <button type="button" className="qa-insert-btn" disabled={!editor} onClick={() => editor && pickImageAndInsert(editor)}>
                  <ImageIcon size={18} strokeWidth={1.8} />
                  {t("blog.toolbar.image")}
                </button>
                <button type="button" className="qa-insert-btn qa-insert-btn--accent" disabled={!editor} onClick={() => editor && slashCallbacks.onInsertWidget?.(editor)}>
                  <LayoutPanelTop size={18} strokeWidth={1.8} />
                  {t("blog.toolbar.widget")}
                </button>
                <button type="button" className="qa-insert-btn" disabled={!editor} onClick={() => editor && slashCallbacks.onInsertDashboard?.(editor)}>
                  <LayoutDashboard size={18} strokeWidth={1.8} />
                  {t("blog.toolbar.dashboard")}
                </button>
                <button type="button" className="qa-insert-btn" disabled={!editor} onClick={() => editor && slashCallbacks.onInsertArtifact?.(editor)}>
                  <Package size={18} strokeWidth={1.8} />
                  {t("blog.toolbar.artifact")}
                </button>
              </div>
              <span className="qa-insert-hint">
                <InsertHint text={t("blog.editor.insertHint", { slash: "{slash}" })} />
              </span>
            </div>
          </aside>

          {/* Columna de escritura */}
          <section className="qa-ed-center" aria-label="Artículo">
            <div className="qa-ed-scroll">
              <div className="qa-ed-toolbar-wrap">
                <EditorToolbar editor={editor} callbacks={slashCallbacks} />
              </div>
              <article className="qa-ed-article">
                {/* Portada */}
                <CoverBanner
                  cover={cover}
                  badge={coverBadge}
                  uploading={coverUploading}
                  onPick={handleCover}
                  onRemove={removeCover}
                  onLoaded={(url, w, h) => setCoverDims({ url, w, h })}
                />

                {/* Título */}
                <TitleInput value={title} onChange={handleTitle} placeholder={t("blog.editor.titlePlaceholder")} />

                {/* Metadatos (plegados) */}
                <section className="qa-meta" data-open={metaOpen || !!slugError ? "true" : "false"}>
                  <button type="button" className="qa-meta-toggle" onClick={() => setMetaOpen((o) => !o)} aria-expanded={metaOpen || !!slugError}>
                    <span className="qa-meta-chip" style={slugError ? { color: "var(--error)" } : undefined}>
                      <Link2 size={12} />
                      <span className="qa-mono truncate">{slugError ? t("blog.editor.slug") + " ✕" : publicUrl ? publicUrl.replace(/^https?:\/\/[^/]+/, "") : `/${slug || "…"}`}</span>
                    </span>
                    <span className="qa-meta-chip">
                      <Hash size={12} />
                      <span className="truncate">{tags.length ? tags.map((x) => `#${x}`).join(" ") : t("blog.editor.tags")}</span>
                    </span>
                    <span className="qa-meta-chip">{summary.trim() ? t("blog.editor.summaryDone") : t("blog.editor.summary")}</span>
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
                        <span className="qa-label">{t("blog.editor.tags")}</span>
                        <TagsInput value={tags} onChange={handleTags} />
                      </div>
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

                {/* Prosa */}
                <EditorContent editor={editor} />
              </article>
            </div>
          </section>

          {/* Carril derecho: publicación */}
          <aside className="qa-ed-rail qa-ed-rail--right" aria-label={t("blog.editor.publication")}>
            <div className="qa-ed-rail-section" style={{ gap: 10 }}>
              <span className="qa-eyebrow">{t("blog.editor.publication")}</span>
              <div role="radiogroup" aria-label={t("blog.editor.visibility")} className="qa-vis">
                <label data-checked={visibility === "public" ? "true" : "false"}>
                  <input type="radio" name="qa-vis" value="public" checked={visibility === "public"} onChange={() => setVisibility("public")} />
                  {t("blog.editor.visPublic")}
                </label>
                <label data-checked={visibility === "unlisted" ? "true" : "false"}>
                  <input type="radio" name="qa-vis" value="unlisted" checked={visibility === "unlisted"} onChange={() => setVisibility("unlisted")} />
                  {t("blog.editor.visUnlisted")}
                </label>
              </div>
              <label className="qa-license">
                <span className="qa-eyebrow" style={{ letterSpacing: "0.16em" }}>{t("blog.editor.license")}</span>
                <select className="qa-select" value={pub.license ?? ""} onChange={(e) => setLicense(e.target.value)}>
                  {LICENSES.map((l) => (
                    <option key={l} value={l}>
                      {l || t("blog.editor.licenseNone")}
                    </option>
                  ))}
                  {pub.license && !LICENSES.includes(pub.license) && <option value={pub.license}>{pub.license}</option>}
                </select>
              </label>
            </div>

            <LeavesCard leaves={leaves?.value ?? null} stale={leavesStale} hasCover={!!cover} />

            <div className="qa-ed-rail-section">
              <span className="qa-eyebrow">{t("blog.editor.looksLike")}</span>
              <div className="qa-mini">
                <div className={cover ? "qa-mini-cover" : "qa-mini-cover qa-grid-cover"}>
                  {cover && (
                    // eslint-disable-next-line @next/next/no-img-element -- upload del usuario, URL absoluta del Django
                    <img src={cover.url} alt="" />
                  )}
                </div>
                <div className="qa-mini-body">
                  <span className="qa-mini-title" title={title}>
                    {title || t("blog.untitled")}
                  </span>
                  <span className="qa-mini-meta">
                    @{username || "—"} · {docStats?.readingMin ?? 1} min{tags.length ? ` · ${tags.map((x) => `#${x}`).join(" ")}` : ""}
                  </span>
                </div>
              </div>
              {(publishedUrl ?? publicUrl) && (
                <a className="qa-mini-link" href={publishedUrl ?? publicUrl ?? "#"} target="_blank" rel="noopener noreferrer">
                  <span>{(publishedUrl ?? publicUrl ?? "").replace(/^https?:\/\//, "")}</span>
                  <ArrowUpRight size={11} strokeWidth={2.2} />
                </a>
              )}
            </div>

            <div className="qa-ed-rail-bottom">
              <button type="button" onClick={() => void handlePublish()} className="qa-btn-primary qa-btn--lg" disabled={publishDisabled}>
                {publishLabel}
              </button>
              {isPublished && (
                <button type="button" onClick={() => void handleUnpublish()} className="qa-btn-ghost" disabled={unpublishing}>
                  {unpublishing ? <Loader2 size={13} className="animate-spin" /> : null}
                  {t("blog.editor.unpublish")}
                </button>
              )}
            </div>
          </aside>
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
          initial={{ visibility, license: pub.license ?? "" }}
          onPublished={applyServerArticle}
        />
      )}
    </div>
  );
}

// ─── Piezas ───────────────────────────────────────────────────────────────────

/** Título como <textarea> de una línea que crece con el texto (los títulos largos se parten como el h1 del mockup). */
function TitleInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, []);
  useLayoutEffect(() => {
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [value, resize]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, " "))}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      placeholder={placeholder}
      maxLength={ARTICLE_LIMITS.titleMax}
      className="qa-title-input"
      aria-label={placeholder}
      spellCheck
    />
  );
}

function SaveIndicator({ status, savedAt, now }: { status: SaveStatus; savedAt: number | null; now: number }) {
  const t = useT();
  const ago = savedAt !== null ? formatAgo(Math.max(0, now - savedAt), t) : null;
  const map: Record<SaveStatus, { icon: ReactNode; label: string; color: string }> = {
    saved: {
      icon: <span className="qa-dot qa-dot--glow" />,
      label: ago ? t("blog.editor.savedAgo", { ago }) : t("blog.editor.saved"),
      color: "var(--success)",
    },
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

function formatAgo(ms: number, t: ReturnType<typeof useT>): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return t("blog.editor.agoSeconds", { n: s });
  const m = Math.round(s / 60);
  if (m < 60) return t("blog.editor.agoMinutes", { n: m });
  return t("blog.editor.agoHours", { n: Math.round(m / 60) });
}

/** `1 240` (espacio fino como separador de miles, como en el mockup). */
function formatNumber(n: number): string {
  return n.toLocaleString("es-MX").replace(/,/g, " ");
}

function formatFromUrl(url: string): string {
  const m = /\.(webp|png|jpe?g|gif|avif)(?:[?#]|$)/i.exec(url);
  if (!m) return "IMG";
  const ext = m[1].toLowerCase();
  return ext === "jpg" || ext === "jpeg" ? "JPEG" : ext.toUpperCase();
}

function outlineText(entry: OutlineEntry, t: ReturnType<typeof useT>): string {
  switch (entry.kind) {
    case "widget":
      return `${t("blog.editor.outlineWidget")} · ${entry.label}`;
    case "dashboard":
      return `${t("blog.editor.outlineDashboard")} · ${entry.label}`;
    case "image":
      return entry.label ? `${t("blog.editor.outlineImage")} · ${entry.label}` : t("blog.editor.outlineImage");
    default:
      return entry.label;
  }
}

function OutlineIcon({ kind }: { kind: OutlineKind }) {
  switch (kind) {
    case "heading":
      return <span className="qa-outline-dot" aria-hidden="true" />;
    case "widget":
      return <LayoutPanelTop size={12} />;
    case "dashboard":
      return <LayoutDashboard size={12} />;
    case "artifact":
      return <Package size={12} />;
    case "image":
      return <ImageIcon size={12} />;
  }
}

/** "O escribe {slash} en cualquier línea." con la tecla resaltada. */
function InsertHint({ text }: { text: string }) {
  const [before, after] = text.split("{slash}");
  return (
    <>
      {before}
      <span className="qa-key">/</span>
      {after}
    </>
  );
}

function CoverBanner({
  cover,
  badge,
  uploading,
  onPick,
  onRemove,
  onLoaded,
}: {
  cover: { id: number; url: string } | null;
  badge: string | null;
  uploading: boolean;
  onPick: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemove: () => void;
  onLoaded: (url: string, w: number, h: number) => void;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className={cover ? "qa-cover-banner" : "qa-cover-banner qa-grid-cover"}>
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element -- upload del usuario, URL absoluta del Django
        <img
          src={cover.url}
          alt=""
          onLoad={(e) => onLoaded(cover.url, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
        />
      ) : (
        <span className="qa-cover-banner-empty">
          <ImagePlus size={22} strokeWidth={1.6} />
        </span>
      )}
      {badge && <span className="qa-cover-banner-badge">{badge}</span>}
      <div className="qa-cover-banner-actions">
        <button type="button" className="qa-btn-ghost" disabled={uploading} onClick={() => inputRef.current?.click()}>
          {uploading ? <Loader2 size={12} className="animate-spin" /> : null}
          {uploading ? t("blog.editor.coverUploading") : cover ? t("blog.editor.coverChange") : t("blog.editor.coverPick")}
        </button>
        {cover && (
          <button type="button" className="qa-btn-ghost qa-danger" disabled={uploading} onClick={onRemove} title={t("blog.editor.coverRemove")}>
            <Trash2 size={12} />
            {t("blog.editor.coverRemove")}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPick} />
    </div>
  );
}

/** SALE DE TU EQUIPO: widgets congelados (bytes) + referencias/uploads informativos. */
function LeavesCard({ leaves, stale, hasCover }: { leaves: LeavesInfo | null; stale: boolean; hasCover: boolean }) {
  const t = useT();
  const report = leaves?.frozen.report ?? null;
  const images = leaves?.images ?? 0;
  const uploadsLabel = hasCover && images > 0 ? t("blog.editor.leavesCoverImages", { n: images }) : hasCover ? t("blog.editor.leavesCover") : images > 0 ? t("blog.editor.leavesImages", { n: images }) : null;
  const errors = report ? Array.from(new Set(report.errors)) : [];
  return (
    <div className="qa-leaves" aria-busy={stale}>
      <div className="qa-leaves-head">
        <span className="qa-eyebrow" style={{ letterSpacing: "0.16em" }}>{t("blog.editor.leaves")}</span>
        <span className="qa-leaves-total">
          {report ? formatBytes(report.total_bytes) : <Loader2 size={12} className="animate-spin" />}
          {report && stale ? " ·" : ""}
          {report && stale ? <Loader2 size={11} className="animate-spin" style={{ display: "inline", marginLeft: 4, verticalAlign: -1 }} /> : null}
        </span>
      </div>
      {!leaves ? (
        <span className="qa-leaves-note">{t("blog.editor.leavesComputing")}</span>
      ) : (
        <div className="qa-leaves-rows">
          {report && report.rows.length === 0 && !uploadsLabel && leaves.dashboards.length === 0 && leaves.artifacts.length === 0 && (
            <span className="qa-leaves-note">{t("blog.editor.leavesNone")}</span>
          )}
          {report?.rows.map((r) => (
            <div key={r.id} className="qa-leaves-row" data-error={r.errors.length ? "true" : undefined} title={`${r.title} · ${r.origin}`}>
              <span>
                {r.title} · {r.origin}
              </span>
              <span>{formatBytes(r.bytes)}</span>
            </div>
          ))}
          {uploadsLabel && (
            <div className="qa-leaves-row">
              <span>{uploadsLabel}</span>
              <span>{t("blog.editor.leavesUploaded")}</span>
            </div>
          )}
          {leaves.dashboards.map((d, i) => (
            <div key={`d-${i}`} className="qa-leaves-row" title={d}>
              <span>Dashboard {d}</span>
              <span>{t("blog.editor.leavesReference")}</span>
            </div>
          ))}
          {leaves.artifacts.map((a, i) => (
            <div key={`a-${i}`} className="qa-leaves-row" title={`${a.kind} ${a.title}`}>
              <span>
                {a.kind} {a.title}
              </span>
              <span>{t("blog.editor.leavesMetaOnly")}</span>
            </div>
          ))}
        </div>
      )}
      {errors.length > 0 && (
        <span className="qa-leaves-error">
          {errors.map((e) => (
            <span key={e} style={{ display: "block" }}>
              • {e}
            </span>
          ))}
        </span>
      )}
      <span className="qa-leaves-note">{t("blog.editor.leavesNote")}</span>
    </div>
  );
}
