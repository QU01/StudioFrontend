"use client";

/**
 * "Publicar" del editor de artículos (PUB-6, 10-10). Congela cada widgetEmbed con
 * las corridas autenticadas (`freezeArticleDoc`), deja elegir qué fuentes congelar
 * para los CustomJS que usen `api.sources` (mismo opt-in que el dashboard), enseña
 * lo que saldrá del equipo y hace el `POST articles/<id>/publish/` con
 * `published_json` + `published_md`.
 *
 * Estado derivado con `requestKey` + `{key, value}` (como PublishDashboardDialog):
 * nada de setState síncrono en efectos.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthContext";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
import { publishArticle, type Article } from "@/lib/articles";
import { collectWidgetEmbeds, freezeArticleDoc, type FrozenArticle } from "@/lib/articlePublish";
import { listRuns } from "@/lib/dashboardSources";
import {
  MAX_ARTICLE_ARTIFACT_CARDS,
  MAX_ARTICLE_DASHBOARD_EMBEDS,
  MAX_ARTICLE_IMAGES,
  MAX_ARTICLE_WIDGET_EMBEDS,
  SLUG_RE,
  publicArticleUrl,
  usesSources,
  type SnapshotOptions,
  type SnapshotReport,
} from "@/lib/publishing";
import type { RunSummary } from "@/components/dashboard-builder/types";
import { PublishDialog, type PublishFormValues } from "./PublishDialog";

export interface PublishArticleDialogProps {
  isOpen: boolean;
  onClose: () => void;
  article: Article;
  /** Documento actual del editor (content_json vivo, sin snapshots). */
  editorDoc: JSONContent;
  onPublished?: (article: Article) => void;
  /** Visibilidad/licencia elegidas fuera del diálogo (carril "Publicación" del editor, 10-14). */
  initial?: { visibility?: "public" | "unlisted"; license?: string };
}

const SOURCE_LABELS: Array<{ key: keyof SnapshotOptions; label: string }> = [
  { key: "boundRun", label: "Corrida del widget" },
  { key: "designRuns", label: "Corridas de diseño (hasta 8)" },
  { key: "datasetPreview", label: "Vista previa del dataset activo" },
  { key: "datasetProfile", label: "Perfil del dataset activo" },
];

export function PublishArticleDialog({ isOpen, onClose, article, editorDoc, onPublished, initial }: PublishArticleDialogProps) {
  const { user } = useAuth();
  const widgets = useMemo(() => collectWidgetEmbeds(editorDoc), [editorDoc]);
  const customJsWithSources = useMemo(() => widgets.filter(usesSources), [widgets]);
  const [overrides, setOverrides] = useState<Record<string, SnapshotOptions>>({});
  const optsById = useMemo(() => {
    const out: Record<string, SnapshotOptions> = {};
    for (const w of customJsWithSources) out[w.id] = { boundRun: true, ...overrides[w.id] };
    return out;
  }, [customJsWithSources, overrides]);

  // Corridas: se piden al abrir (una vez por apertura).
  const [runsResult, setRunsResult] = useState<{ open: boolean; runs: RunSummary[] } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    listRuns()
      .then((rs) => {
        if (!cancelled) setRunsResult({ open: true, runs: rs });
      })
      .catch(() => {
        if (!cancelled) setRunsResult({ open: true, runs: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);
  const runs = isOpen && runsResult ? runsResult.runs : null;

  // Congelación ligada a la petición que la produjo.
  const [result, setResult] = useState<{ key: string; value: FrozenArticle } | null>(null);
  const requestKey = useMemo(
    () => (isOpen && runs ? JSON.stringify([editorDoc, runs.map((r) => r.id), optsById]) : ""),
    [isOpen, editorDoc, runs, optsById],
  );
  useEffect(() => {
    if (!requestKey || !runs) return;
    let cancelled = false;
    freezeArticleDoc(editorDoc, runs, optsById).then((value) => {
      if (!cancelled) setResult({ key: requestKey, value });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const current = result && result.key === requestKey ? result.value : null;
  const computing = isOpen && current === null;
  const report: SnapshotReport | null = current?.report ?? null;

  const blocked = !article.title.trim()
    ? "Ponle un título al artículo antes de publicarlo."
    : !SLUG_RE.test(article.slug)
      ? "El slug del artículo no es válido."
      : user && user.is_active === false
        ? "Tu cuenta aún no está activada."
        : null;

  const republish = article.status === "published" && article.published_version > 0;

  const onConfirm = useCallback(
    async (values: PublishFormValues) => {
      if (!current) return;
      // El Markdown de exportación sale del documento SIN snapshots (es el formato de
      // importación; los datos congelados viven en published_json). Import perezoso: tiptap.
      const { toMarkdown } = await import("@/lib/articleMarkdown");
      const published_md = `# ${values.title}\n\n${toMarkdown(editorDoc)}`;
      const saved = await publishArticle(article.id, {
        slug: values.slug,
        title: values.title,
        summary: values.summary,
        visibility: values.visibility,
        license: values.license,
        tags: article.tags,
        cover: article.cover,
        published_json: current.published_json,
        published_md,
      });
      const url = user ? publicArticleUrl(PUBLIC_SITE_BASE, user.username, saved.slug) : null;
      toast.success(`Artículo publicado (v${saved.published_version})`, {
        description: url ?? undefined,
        action: url ? { label: "Abrir", onClick: () => window.open(url, "_blank", "noopener") } : undefined,
      });
      onPublished?.(saved);
      onClose();
    },
    [current, editorDoc, article.id, article.tags, article.cover, user, onPublished, onClose],
  );

  const counts = current?.counts;

  return (
    <PublishDialog
      isOpen={isOpen}
      onClose={onClose}
      heading={republish ? `Republicar artículo (v${article.published_version + 1})` : "Publicar artículo"}
      initial={{
        title: article.title,
        slug: article.slug,
        summary: article.summary,
        visibility: initial?.visibility ?? (article.visibility === "unlisted" ? "unlisted" : "public"),
        license: initial?.license ?? article.license,
      }}
      report={report}
      computing={computing}
      blocked={blocked}
      urlPreview={user ? (slug) => publicArticleUrl(PUBLIC_SITE_BASE, user.username, slug) : undefined}
      onConfirm={onConfirm}
      confirmLabel={republish ? `Republicar (v${article.published_version + 1})` : "Publicar"}
    >
      <div className="rounded-lg border border-white/10 p-3 flex flex-col gap-1.5">
        <div className="text-xs font-semibold text-white/50 uppercase tracking-wider">Contenido del artículo</div>
        {counts ? (
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
            <CountRow label="Widgets" value={counts.widgets} max={MAX_ARTICLE_WIDGET_EMBEDS} />
            <CountRow label="Dashboards" value={counts.dashboards} max={MAX_ARTICLE_DASHBOARD_EMBEDS} />
            <CountRow label="Imágenes" value={counts.images} max={MAX_ARTICLE_IMAGES} />
            <CountRow label="Artefactos" value={counts.artifacts} max={MAX_ARTICLE_ARTIFACT_CARDS} />
          </dl>
        ) : (
          <div className="text-[12px] text-white/40">Contando bloques…</div>
        )}
        <p className="text-[11px] text-white/35">
          Los dashboards y artefactos se referencian por id (ya están publicados); las imágenes son tus uploads. Sólo los widgets llevan datos congelados.
        </p>
      </div>

      {customJsWithSources.length > 0 && (
        <div className="rounded-lg border border-white/10 p-3 flex flex-col gap-2">
          <div className="text-xs font-semibold text-white/50 uppercase tracking-wider">Fuentes a congelar para los widgets CustomJS</div>
          <p className="text-[12px] text-white/40">
            Estos widgets llaman a <code>api.sources</code>. En la web pública no hay Studio detrás: sólo verán lo que congeles aquí.
          </p>
          {customJsWithSources.map((w) => (
            <div key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-white/70">
              <span className="font-medium text-white/80 min-w-[120px] truncate">{(w.config.title as string) || w.id}</span>
              {SOURCE_LABELS.map(({ key, label }) => (
                <label key={key} className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(optsById[w.id]?.[key])}
                    onChange={(e) => setOverrides((o) => ({ ...o, [w.id]: { ...o[w.id], [key]: e.target.checked } }))}
                  />
                  {label}
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
    </PublishDialog>
  );
}

function CountRow({ label, value, max }: { label: string; value: number; max: number }) {
  const over = value > max;
  return (
    <div className="flex flex-col">
      <dt className="text-white/40">{label}</dt>
      <dd className={`font-mono ${over ? "text-red-400" : "text-white/80"}`}>
        {value} <span className="text-white/30">/ {max}</span>
      </dd>
    </div>
  );
}
