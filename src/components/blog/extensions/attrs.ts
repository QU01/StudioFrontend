// Helpers de atributos compartidos por los nodos atómicos del artículo (10-09).
// El JSON del documento es la fuente de verdad (es lo que valida el servidor);
// el HTML sólo importa para el portapapeles y `getHTML()`, así que cada atributo
// viaja como `data-*` y se recupera con `parseHTML`.

export function stringAttr(name: string, fallback = "") {
  return {
    default: fallback,
    parseHTML: (el: HTMLElement) => el.getAttribute(name) ?? fallback,
    renderHTML: (attrs: Record<string, unknown>) => {
      const key = name.replace(/^data-/, "").replace(/-/g, "_");
      const value = attrs[key];
      return typeof value === "string" && value ? { [name]: value } : {};
    },
  };
}

export function intAttr(name: string, fallback: number | null = null) {
  return {
    default: fallback,
    parseHTML: (el: HTMLElement) => {
      const raw = el.getAttribute(name);
      if (raw == null || raw === "") return fallback;
      const n = Number(raw);
      return Number.isFinite(n) ? Math.round(n) : fallback;
    },
    renderHTML: (attrs: Record<string, unknown>) => {
      const key = name.replace(/^data-/, "").replace(/-/g, "_");
      const value = attrs[key];
      return typeof value === "number" ? { [name]: String(value) } : {};
    },
  };
}

export function jsonAttr(name: string) {
  return {
    default: null,
    parseHTML: (el: HTMLElement) => {
      const raw = el.getAttribute(name);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return null;
      }
    },
    renderHTML: (attrs: Record<string, unknown>) => {
      const key = name.replace(/^data-/, "").replace(/-/g, "_");
      return attrs[key] == null ? {} : { [name]: JSON.stringify(attrs[key]) };
    },
  };
}
