import type { CatalogResponse, L10n, NodeSpec, ParamSpec } from "./contracts";
import type { Locale } from "../i18n/index";

/** D-230: catalogue text follows the active language and falls back to English. */
export function pickL10n(l10n: L10n | null | undefined, locale: Locale): string {
  if (!l10n) return "";
  const preferred = (l10n as unknown as Record<string, unknown>)[locale];
  if (typeof preferred === "string" && preferred.trim() !== "") return preferred;
  return typeof l10n.en === "string" ? l10n.en : "";
}

export function specOf(catalog: CatalogResponse | null | undefined, kind: string): NodeSpec | undefined {
  return catalog?.nodes.find(n => n.kind === kind);
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

function formatValue(param: ParamSpec | undefined, value: unknown, locale: Locale): string {
  if (typeof value === "number") return new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(value);
  if (typeof value === "boolean") return locale === "es" ? (value ? "sí" : "no") : (value ? "yes" : "no");
  if (Array.isArray(value)) return value.map(item => formatValue(undefined, item, locale)).join(", ");
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  const option = param?.options?.find(o => o.value === value);
  return option ? pickL10n(option.label, locale) : String(value);
}

/**
 * Fills `{param}` in the «QUÉ HACE» steps with the node's current values (number-formatted for the
 * locale). An unset parameter shows its label, never the raw placeholder; names that are not
 * parameters stay untouched. The result is plain text: it is rendered through React, never as HTML.
 */
export function interpolateSteps(spec: NodeSpec, params: Record<string, unknown>, locale: Locale): string[] {
  const byName = new Map(spec.params.map(p => [p.name, p]));
  return spec.howTo.steps.map(step => pickL10n(step, locale).replace(/\{(\w+)\}/g, (match, name: string) => {
    const param = byName.get(name);
    if (!param) return match;
    const value = Object.hasOwn(params, name) ? params[name] : undefined;
    if (!isEmpty(value)) return formatValue(param, value, locale);
    if (!isEmpty(param.default)) return formatValue(param, param.default, locale);
    return pickL10n(param.label, locale) || name;
  }));
}
