"use client";

// Client-only i18n runtime (D-i18n, quick task 260807-gvq).
//
// D-21: the app is a static export (`output: "export"`) with no router, so the
// locale cannot live in a route segment and cannot be resolved by middleware.
// It lives in React context and is persisted in `localStorage`. The app defaults
// to Spanish; standalone providers keep English for existing callers.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { en } from "./en";
import { es } from "./es";

export type Locale = "en" | "es";

export const APP_DEFAULT_LOCALE: Locale = "es";

export const LOCALES: Locale[] = ["en", "es"];

export const LOCALE_STORAGE_KEY = "quasar.locale";

const DICTIONARIES: Record<Locale, unknown> = { en, es };

export type Translate = (
  path: string,
  vars?: Record<string, string | number>
) => string;

interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as string[]).includes(value);
}

/** Dot-path lookup. Returns the raw node, or `undefined` when the path breaks. */
function lookup(dict: unknown, path: string): unknown {
  let node: unknown = dict;
  for (const key of path.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

function interpolate(
  template: string,
  vars?: Record<string, string | number>
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match
  );
}

/**
 * Pure translator for code that lives OUTSIDE React (the WS store, 11-25): same resolution
 * order as `useT()` — active dictionary -> English -> the raw `path`.
 */
export function translate(
  locale: Locale,
  path: string,
  vars?: Record<string, string | number>
): string {
  const hit = lookup(DICTIONARIES[locale], path);
  if (typeof hit === "string") return interpolate(hit, vars);
  const fallback = lookup(en, path);
  if (typeof fallback === "string") return interpolate(fallback, vars);
  return path;
}

/**
 * The locale the user chose, read from `localStorage` (the same key `LocaleProvider`
 * persists). Without a saved choice the browser uses the app default; Node
 * callers keep English. Blocked storage also falls back to the app default.
 */
export function readStoredLocale(): Locale {
  try {
    if (typeof window === "undefined") return "en";
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : APP_DEFAULT_LOCALE;
  } catch {
    return APP_DEFAULT_LOCALE;
  }
}

export function LocaleProvider({
  children,
  defaultLocale = "en",
}: {
  children: ReactNode;
  defaultLocale?: Locale;
}) {
  // The initial render MUST be the static default. Reading `localStorage`
  // during render would desynchronise the prerendered HTML from the first
  // client render (this is the same reason `NeuralNetView` is loaded with
  // `ssr: false` in `page.tsx`).
  const [locale, setLocaleState] = useState<Locale>(defaultLocale);

  useEffect(() => {
    let alive = true;
    // The read is deferred to a microtask so the setState does not run
    // synchronously in the effect body (react-hooks/set-state-in-effect — the
    // same pattern DomainModelsView uses for its initial fetch). It also keeps
    // the first paint on the static default, which is what makes the
    // `output: "export"` prerender hydrate cleanly.
    void Promise.resolve().then(() => {
      if (!alive) return;
      let stored: string | null = null;
      try {
        stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      } catch {
        /* storage unavailable (private mode, embedded shell) — keep the default */
      }
      if (isLocale(stored)) {
        setLocaleState(stored);
        document.documentElement.lang = stored;
      } else {
        document.documentElement.lang = defaultLocale;
      }
    });
    return () => {
      alive = false;
    };
  }, [defaultLocale]);

  const setLocale = useCallback((next: Locale) => {
    if (!isLocale(next)) return;
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      /* non-fatal: the choice simply does not survive the reload */
    }
    document.documentElement.lang = next;
  }, []);

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, setLocale }),
    [locale, setLocale]
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error(
      "useLocale() must be used inside <LocaleProvider>. Mount it in app/layout.tsx."
    );
  }
  return ctx;
}

/**
 * Returns the translator for the active locale.
 *
 * Resolution order: active dictionary -> English -> the raw `path`. A missing
 * key therefore shows up as `domainModels.someKey` in the UI, which is visible
 * and fixable, never a blank string.
 */
export function useT(): Translate {
  const { locale } = useLocale();
  return useCallback<Translate>((path, vars) => translate(locale, path, vars), [locale]);
}
