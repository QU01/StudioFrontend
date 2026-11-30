// cadPalette (CV-1; CV-0-CONTRATO-VISUAL §6.1) — búsqueda de la paleta de comandos (tecla S):
// comandos del catálogo, pasos del diseño y parámetros, con los recientes primero.
//
// Puro: el componente traduce las etiquetas ANTES de llamar aquí (la búsqueda trabaja con el
// texto que ve el usuario, sus sinónimos y el nombre en inglés de la operación).

export type PaletteKind = "recent" | "command" | "step" | "param";

export interface PaletteItem {
  kind: Exclude<PaletteKind, "recent">;
  /** Id estable: el del comando, `step:<step_id>` o `param:<nombre>`. */
  id: string;
  label: string;
  /** Ruta visible («Sólido › Modificar», «Cuerpo 1»). */
  path?: string;
  /** Sinónimos y nombre técnico (`fillet`, `op`) que también encuentran el elemento. */
  keywords: string[];
  shortcut?: string | null;
  enabled: boolean;
  reason?: string | null;
  icon?: string;
  /** Pestaña de la cinta (para el estado vacío: comandos de la pestaña activa). */
  tab?: string;
}

export interface PaletteSection {
  kind: PaletteKind;
  items: PaletteItem[];
}

export const MAX_RECENTS = 5;
export const MAX_PER_SECTION = 8;
export const MAX_TOTAL = 12;

/** Minúsculas y sin tildes («Revolución» ⇒ «revolucion»). */
export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Puntuación de coincidencia; 0 = no coincide. Prefijo > inicio de palabra > subcadena > sinónimo. */
export function matchScore(item: PaletteItem, query: string): number {
  const q = normalizeText(query);
  if (!q) return 1;
  const label = normalizeText(item.label);
  if (label === q) return 100;
  if (label.startsWith(q)) return 80;
  if (label.split(/[\s›·_\-/]+/).some((w) => w.startsWith(q))) return 60;
  if (label.includes(q)) return 40;
  for (const k of item.keywords) {
    const nk = normalizeText(k);
    if (nk === q || nk.startsWith(q)) return 30;
    if (nk.split(/[\s,;_\-/]+/).some((w) => w.startsWith(q))) return 25;
    if (nk.includes(q)) return 15;
  }
  return 0;
}

/** Tramos `[inicio, fin)` del texto visible que coinciden con la búsqueda (para el 600). */
export function matchRanges(label: string, query: string): Array<[number, number]> {
  const q = normalizeText(query);
  if (!q) return [];
  // La normalización NFD quita marcas pero conserva un carácter por letra base en los textos
  // de la interfaz (español), así que los índices del texto normalizado valen para el original.
  const norm = normalizeText(label);
  if (norm.length !== label.trim().toLowerCase().length) return [];
  const offset = label.length - label.trimStart().length;
  const i = norm.indexOf(q);
  return i === -1 ? [] : [[i + offset, i + offset + q.length]];
}

/** Añade `id` al principio de los recientes (sin duplicados, máx. `MAX_RECENTS`). */
export function pushRecent(recents: readonly string[], id: string, max = MAX_RECENTS): string[] {
  return [id, ...recents.filter((r) => r !== id)].slice(0, max);
}

/**
 * Secciones de resultados. Sin texto: Recientes y los comandos de la pestaña activa. Con texto:
 * Recientes que coinciden · Comandos · Pasos del diseño · Parámetros, cada una ordenada por
 * puntuación (empates por orden de entrada), máx. `perSection` por sección y `total` en total.
 */
export function searchPalette(
  items: readonly PaletteItem[],
  query: string,
  recents: readonly string[],
  opts: { activeTab?: string | null; perSection?: number; total?: number } = {},
): PaletteSection[] {
  const per = opts.perSection ?? MAX_PER_SECTION;
  const total = opts.total ?? MAX_TOTAL;
  const q = query.trim();
  const byId = new Map(items.map((it) => [it.id, it]));
  const scored = items
    .map((it, i) => ({ it, i, s: matchScore(it, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i);
  const recentItems = recents
    .map((id) => byId.get(id))
    .filter((it): it is PaletteItem => !!it && (!q || matchScore(it, q) > 0))
    .slice(0, MAX_RECENTS);
  const used = new Set(recentItems.map((it) => it.id));
  const sections: PaletteSection[] = [];
  let left = total;
  const push = (kind: PaletteKind, list: PaletteItem[]) => {
    const take = list.slice(0, Math.min(per, left));
    if (take.length === 0) return;
    left -= take.length;
    sections.push({ kind, items: take });
  };
  push("recent", recentItems);
  if (!q) {
    push(
      "command",
      items.filter((it) => it.kind === "command" && !used.has(it.id) && (!opts.activeTab || it.tab === opts.activeTab)),
    );
    return sections;
  }
  for (const kind of ["command", "step", "param"] as const) {
    push(kind, scored.filter((x) => x.it.kind === kind && !used.has(x.it.id)).map((x) => x.it));
  }
  return sections;
}

/** Lista plana en el orden visible (↑/↓ recorren todas las secciones). */
export function flattenSections(sections: readonly PaletteSection[]): PaletteItem[] {
  return sections.flatMap((s) => s.items);
}

/** Índice de la primera fila de la siguiente sección (Tab cambia de sección). */
export function nextSectionStart(sections: readonly PaletteSection[], index: number): number {
  let start = 0;
  for (const s of sections) {
    const end = start + s.items.length;
    if (index < end) return end < flattenSections(sections).length ? end : 0;
    start = end;
  }
  return 0;
}

/** Nombre visible de cada paso: etiqueta del op + ordinal por op en el documento («Redondeo 2»). */
export function stepOrdinals(rows: ReadonlyArray<{ step_id: string; op: string }>): Map<string, number> {
  const count = new Map<string, number>();
  const out = new Map<string, number>();
  for (const r of rows) {
    const n = (count.get(r.op) ?? 0) + 1;
    count.set(r.op, n);
    out.set(r.step_id, n);
  }
  return out;
}
