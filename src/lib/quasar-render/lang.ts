import { createContext, useContext } from "react";

// Idioma de los textos de INTERFAZ fijos del renderer (etiquetas, avisos, "Sin datos"…).
// El contenido publicado (títulos, textos, datos) nunca se traduce aquí.
// Este módulo no importa nada del website: la carpeta se copia tal cual al frontend.

export type RenderLang = "es" | "en";
export type RenderDict<T> = { es: T; en: T };

export const RenderLangContext = createContext<RenderLang>("es");

/** Idioma activo para los textos fijos. Lo fija `lang` en DashboardRenderer/ArticleRenderer. */
export function useRenderLang(): RenderLang {
  return useContext(RenderLangContext);
}

/** Rama del diccionario para el idioma activo (dentro de componentes). */
export function useRenderT<T>(dict: RenderDict<T>): T {
  return dict[useRenderLang()];
}

/** Versión sin hook, para componentes de clase o funciones que reciben `lang`. */
export function pickRender<T>(lang: RenderLang, dict: RenderDict<T>): T {
  return dict[lang];
}
