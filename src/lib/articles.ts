// Cliente de artículos del blog (Django, 10-09). Contrato: `GET/POST articles/`,
// `GET/PATCH/DELETE articles/<id>/`. El listado NO trae `content_json`; el
// detalle sí (más `published_json` y `published_md`, sólo lectura).
//
// Todas las funciones lanzan `ArticleError` con un mensaje legible en español
// (400 `{slug: [...]}`, `{errors: [...]}`, `{detail}`) listo para un toast.

import { DJANGO_API_BASE, fetchWithAuth } from "@/lib/auth";
import type { JSONContent } from "@tiptap/core";

export type ArticleStatus = "draft" | "published";

export interface ArticleSummary {
  id: number;
  title: string;
  slug: string;
  summary: string;
  status: ArticleStatus;
  visibility: "public" | "unlisted" | "private";
  license: string;
  tags: string[];
  excerpt: string;
  cover: number | null;
  cover_url: string | null;
  reading_time_min: number;
  published_version: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Article extends ArticleSummary {
  content_json: JSONContent | null;
  published_json: JSONContent | null;
  published_md: string;
}

export interface ArticleCreate {
  title: string;
  slug: string;
  content_json?: JSONContent;
  summary?: string;
  tags?: string[];
  cover?: number | null;
}

export type ArticlePatch = Partial<ArticleCreate>;

/** Límites del contrato (espejo de core/publishing.py y del serializer). */
export const ARTICLE_LIMITS = {
  titleMax: 200,
  summaryMax: 300,
  tagsMax: 10,
  tagMaxLen: 30,
} as const;

/** Slugs que el servidor rechaza aunque cumplan el patrón. */
export const RESERVED_SLUGS = new Set(["d", "p", "a", "edit", "new", "feed", "index"]);

const FIELD_LABELS: Record<string, string> = {
  slug: "Slug",
  title: "Título",
  summary: "Resumen",
  tags: "Etiquetas",
  cover: "Portada",
  content_json: "Contenido",
  non_field_errors: "",
  detail: "",
};

export class ArticleError extends Error {
  status: number;
  errors: string[];
  /** Campo del formulario al que apunta el primer error (si lo hay). */
  field: string | null;
  constructor(status: number, errors: string[], field: string | null = null) {
    super(errors.join("\n"));
    this.name = "ArticleError";
    this.status = status;
    this.errors = errors;
    this.field = field;
  }
}

function messagesFromBody(body: unknown): { errors: string[]; field: string | null } {
  if (!body || typeof body !== "object") return { errors: [], field: null };
  const obj = body as Record<string, unknown>;
  if (Array.isArray(obj.errors)) return { errors: obj.errors.map(String), field: null };
  if (typeof obj.detail === "string" && obj.detail) return { errors: [obj.detail], field: null };
  const out: string[] = [];
  let field: string | null = null;
  for (const [key, value] of Object.entries(obj)) {
    if (key === "code") continue;
    const list = Array.isArray(value) ? value : [value];
    for (const item of list) {
      if (typeof item !== "string" || !item) continue;
      const label = FIELD_LABELS[key] ?? key;
      out.push(label ? `${label}: ${item}` : item);
      if (field === null && key in FIELD_LABELS && FIELD_LABELS[key]) field = key;
    }
  }
  return { errors: out, field };
}

async function readError(res: Response, fallback: string): Promise<ArticleError> {
  if (res.status === 429) return new ArticleError(429, ["Demasiadas peticiones, espera un momento."]);
  if (res.status === 401) return new ArticleError(401, ["Tu sesión expiró. Vuelve a iniciar sesión."]);
  if (res.status === 404) return new ArticleError(404, ["El artículo ya no existe."]);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* sin cuerpo JSON */
  }
  const { errors, field } = messagesFromBody(body);
  return new ArticleError(res.status, errors.length ? errors : [fallback], field);
}

const BASE = `${DJANGO_API_BASE}/articles/`;

export async function listArticles(): Promise<ArticleSummary[]> {
  const res = await fetchWithAuth(BASE);
  if (!res.ok) throw await readError(res, "No se pudieron cargar los artículos.");
  const data = (await res.json()) as unknown;
  if (Array.isArray(data)) return data as ArticleSummary[];
  // DRF paginado, por si el servidor lo activa: {results: [...]}.
  const results = (data as { results?: unknown })?.results;
  return Array.isArray(results) ? (results as ArticleSummary[]) : [];
}

export async function getArticle(id: number): Promise<Article> {
  const res = await fetchWithAuth(`${BASE}${id}/`);
  if (!res.ok) throw await readError(res, "No se pudo cargar el artículo.");
  return (await res.json()) as Article;
}

export async function createArticle(payload: ArticleCreate): Promise<Article> {
  const res = await fetchWithAuth(BASE, { method: "POST", body: JSON.stringify(payload) });
  if (!res.ok) throw await readError(res, "No se pudo crear el artículo.");
  return (await res.json()) as Article;
}

export async function updateArticle(id: number, patch: ArticlePatch): Promise<Article> {
  const res = await fetchWithAuth(`${BASE}${id}/`, { method: "PATCH", body: JSON.stringify(patch) });
  if (!res.ok) throw await readError(res, "No se pudo guardar el artículo.");
  return (await res.json()) as Article;
}

export async function deleteArticle(id: number): Promise<void> {
  const res = await fetchWithAuth(`${BASE}${id}/`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw await readError(res, "No se pudo eliminar el artículo.");
}

// ── Publicación (10-10, PUB-6) ───────────────────────────────────────────────
// `POST articles/<id>/publish/`: el documento congelado (`published_json`, cada
// widgetEmbed con su `data_snapshot`) y el Markdown de exportación. El servidor
// vuelve a validar todo (core/publishing.py: validate_article(frozen=True)) y
// responde con el artículo (`status: "published"`, `published_version` + 1).

export interface ArticlePublishPayload {
  slug: string;
  title?: string;
  summary?: string;
  visibility: "public" | "unlisted";
  license?: string;
  tags?: string[];
  cover?: number | null;
  published_json: JSONContent;
  published_md: string;
}

export async function publishArticle(id: number, payload: ArticlePublishPayload): Promise<Article> {
  const res = await fetchWithAuth(`${BASE}${id}/publish/`, { method: "POST", body: JSON.stringify(payload) });
  if (!res.ok) throw await readError(res, "No se pudo publicar el artículo.");
  return (await res.json()) as Article;
}

/** Vuelve a borrador (`visibility: private`); la URL pública deja de responder. */
export async function unpublishArticle(id: number): Promise<Article> {
  const res = await fetchWithAuth(`${BASE}${id}/unpublish/`, { method: "POST" });
  if (!res.ok) throw await readError(res, "No se pudo despublicar el artículo.");
  return (await res.json()) as Article;
}

/**
 * Prefijo absoluto de `/media/` del Django al que apunta la app: el servidor exige
 * que `image.src` empiece por él. `DJANGO_API_BASE` termina en `/api`; el media
 * cuelga de la misma raíz.
 */
export function mediaPrefix(apiBase: string = DJANGO_API_BASE): string {
  return `${apiBase.replace(/\/+$/, "").replace(/\/api$/, "")}/media/`;
}

/** Documento vacío válido para el servidor. */
export function emptyDoc(): JSONContent {
  return { type: "doc", content: [{ type: "paragraph" }] };
}
