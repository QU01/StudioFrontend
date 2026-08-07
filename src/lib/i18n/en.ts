// English dictionary — the default locale (D-i18n, quick task 260807-gvq).
//
// Client-only i18n: a plain TypeScript object consumed through `useT()`. No
// `next-intl`, no middleware, no locale route segments — D-21 (static export,
// client components, no router) forbids all three.
//
// NOTE: spec identifiers (`nombre`, `unidad`, `dominio`, `descripcion`,
// `metadatos`, `costo`, `barato`, `caro`, `soft`, `hard`, …) are persisted data
// keys and are NEVER translated. Only the labels around them live here.

export const en = {
  common: {
    back: "Back",
    cancel: "Cancel",
    retry: "Retry",
    delete: "Delete",
    save: "Save",
    close: "Close",
    loading: "Loading…",
    open: "Open",
    search: "Search",
    create: "Create",
    apply: "Apply",
    discard: "Discard",
  },
  settings: {
    language: {
      label: "Language",
      english: "English",
      spanish: "Español",
      helper:
        "Applies to the Domain Models section. Other sections follow as they are migrated.",
    },
  },
} as const;

/**
 * Widens the literal types produced by `as const` back to `string`, so a
 * translated dictionary must match `en`'s *shape* (every key, no extras) while
 * being free to carry different text. This is what makes a missing or
 * misspelled key in `es.ts` a compile error instead of a silent fallback.
 */
export type Widen<T> = T extends string
  ? string
  : { [K in keyof T]: Widen<T[K]> };

export type Dictionary = Widen<typeof en>;
