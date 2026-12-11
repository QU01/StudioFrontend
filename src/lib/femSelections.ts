// Selecciones con nombre sobre una malla FEM: «Brida», «Apoyo trasero»… = conjuntos de caras.
//
// El contrato `fem-solve` sólo conoce los grupos de caras de la malla (`QFACE_n` por cara), así que
// el nombre es una capa del navegador (localStorage, ligada a la corrida de malla): al aplicar una
// condición, la selección se expande a sus caras y esas caras viajan en `groups`. Además aquí viven
// los ayudantes para leer/escribir el objetivo (`group` + `groups`) de apoyos y cargas.

import { useSyncExternalStore } from "react";

export interface NamedSelection {
  id: string;
  name: string;
  faces: string[];
}

/** Separador del nombre canónico de un grupo unión (`a+b`); coincide con `GROUP_SEP` del backend. */
export const GROUP_SEP = "+";

/** Caras (grupos de la malla) a las que apunta una condición; vacío = aún sin elegir. */
export function groupsOf(c: { group?: string | null; groups?: string[] | null }): string[] {
  if (c.groups) return c.groups;
  return c.group ? c.group.split(GROUP_SEP) : [];
}

/** Campos `group`/`groups` de una condición para un conjunto de caras. */
export function targetPatch(groups: string[]): { group: string; groups: string[] } {
  return { group: groups.join(GROUP_SEP), groups };
}

/** Añade o quita `face` del conjunto (alterna). */
export function toggleFace(groups: string[], face: string): string[] {
  return groups.includes(face) ? groups.filter((g) => g !== face) : [...groups, face];
}

/** Nombre de la selección cuyas caras coinciden EXACTAMENTE con `groups`, si existe. */
export function selectionNameFor(groups: string[], selections: NamedSelection[]): string | null {
  const key = [...groups].sort().join(GROUP_SEP);
  return selections.find((s) => [...s.faces].sort().join(GROUP_SEP) === key)?.name ?? null;
}

const STORAGE_KEY = "quasar.fem.selections.v1";
type Store = Record<string, NamedSelection[]>;
const EMPTY: Store = {};
const NONE: NamedSelection[] = [];
let cache: { raw: string | null; value: Store } = { raw: null, value: EMPTY };
let memoryOnly = false;
const listeners = new Set<() => void>();

function sanitize(v: unknown): NamedSelection[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const o = x as Partial<NamedSelection>;
    if (typeof o?.id !== "string" || typeof o.name !== "string" || !Array.isArray(o.faces)) return [];
    const faces = o.faces.filter((f): f is string => typeof f === "string" && f.length > 0 && !f.includes(GROUP_SEP));
    return faces.length ? [{ id: o.id, name: o.name, faces }] : [];
  });
}

function readStore(): Store {
  if (memoryOnly) return cache.value;
  let raw: string | null = null;
  try { raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY); } catch { raw = null; }
  if (raw === cache.raw) return cache.value;
  let value: Store = EMPTY;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      value = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, sanitize(v)]));
    } catch { value = EMPTY; }
  }
  cache = { raw, value };
  return value;
}

function writeStore(next: Store) {
  const raw = JSON.stringify(next);
  try { localStorage.setItem(STORAGE_KEY, raw); memoryOnly = false; } catch { memoryOnly = true; }
  cache = { raw, value: next };
  listeners.forEach((l) => l());
}

export function saveSelections(meshId: string | null, selections: NamedSelection[]) {
  if (!meshId) return;
  const next = { ...readStore() };
  if (selections.length) next[meshId] = selections;
  else delete next[meshId];
  writeStore(next);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY) listener(); };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** Selecciones con nombre de una malla y su setter; `[]` en el servidor o sin malla. */
export function useFemSelections(meshId: string | null): [NamedSelection[], (next: NamedSelection[]) => void] {
  const store = useSyncExternalStore(subscribe, readStore, () => EMPTY);
  return [meshId ? store[meshId] ?? NONE : NONE, (next) => saveSelections(meshId, next)];
}

export function newSelection(name: string, faces: string[]): NamedSelection {
  return { id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: name.trim(), faces };
}

// ── Secciones: nombres propios para los cuerpos de la malla ─────────────────────────────────
// Los cuerpos (ELSET) se nombran al mallar; cambiarles el nombre real exigiría remallar. Aquí se
// guarda un ALIAS de visualización por malla («Eje» en vez de `body1`), que el backend no ve.

const SECTION_KEY = "quasar.fem.sections.v1";
type SectionStore = Record<string, Record<string, string>>;
const NO_ALIASES: Record<string, string> = {};
let sectionCache: { raw: string | null; value: SectionStore } = { raw: null, value: {} };
let sectionMemory = false;

function readSections(): SectionStore {
  if (sectionMemory) return sectionCache.value;
  let raw: string | null = null;
  try { raw = typeof localStorage === "undefined" ? null : localStorage.getItem(SECTION_KEY); } catch { raw = null; }
  if (raw === sectionCache.raw) return sectionCache.value;
  let value: SectionStore = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      value = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k,
        Object.fromEntries(Object.entries((v && typeof v === "object" ? v : {}) as Record<string, unknown>)
          .filter(([, a]) => typeof a === "string" && a.trim()) as [string, string][])]));
    } catch { value = {}; }
  }
  sectionCache = { raw, value };
  return value;
}

export function saveSectionAliases(meshId: string | null, aliases: Record<string, string>) {
  if (!meshId) return;
  const next = { ...readSections() };
  if (Object.keys(aliases).length) next[meshId] = aliases;
  else delete next[meshId];
  const raw = JSON.stringify(next);
  try { localStorage.setItem(SECTION_KEY, raw); sectionMemory = false; } catch { sectionMemory = true; }
  sectionCache = { raw, value: next };
  listeners.forEach((l) => l());
}

/** Alias de los cuerpos de una malla (`{ body1: "Eje" }`) y su setter. */
export function useSectionAliases(meshId: string | null): [Record<string, string>, (next: Record<string, string>) => void] {
  const store = useSyncExternalStore(subscribe, readSections, () => ({} as SectionStore));
  return [meshId ? store[meshId] ?? NO_ALIASES : NO_ALIASES, (next) => saveSectionAliases(meshId, next)];
}
