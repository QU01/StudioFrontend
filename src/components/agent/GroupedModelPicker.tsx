"use client";
import type { ProviderCatalogGroup, ProviderId } from "@/lib/agent-api";

export function GroupedModelPicker({
  groups,
  query = "",
  provider,
  model,
  onSelect,
  disabled = false,
}: {
  groups: ProviderCatalogGroup[];
  query?: string;
  provider?: string | null;
  model?: string | null;
  onSelect: (provider: ProviderId, model: string) => void;
  disabled?: boolean;
}) {
  const search = query.trim().toLowerCase();
  return (
    <div
      className="max-h-72 overflow-y-auto"
      role="listbox"
      aria-label="Modelos por proveedor"
    >
      {groups.map((group) => {
        const models = group.models.filter(
          (m) =>
            !search ||
            (group.provider + " " + group.label + " " + m.id + " " + m.label)
              .toLowerCase()
              .includes(search),
        );
        if (
          search &&
          !models.length &&
          !(group.provider + " " + group.label).toLowerCase().includes(search)
        )
          return null;
        return (
          <div key={group.provider} role="group" aria-label={group.label}>
            <div className="px-3 py-2 text-xs text-[var(--ink-muted)]">
              {group.label} ·{" "}
              {group.status === "ok"
                ? "Disponible"
                : group.status === "error"
                  ? "Error"
                  : "No disponible"}
            </div>
            {group.error && <p className="px-3 text-xs">{group.error}</p>}
            {models.map((m) => (
              <button
                key={m.id}
                type="button"
                role="option"
                disabled={disabled || group.status !== "ok"}
                aria-selected={provider === group.provider && model === m.id}
                onClick={() => onSelect(group.provider as ProviderId, m.id)}
                className="block w-full px-3 py-2 text-left text-xs hover:bg-[var(--surface-3)] disabled:opacity-50"
              >
                {provider === group.provider && model === m.id ? "✓ " : ""}
                {m.label || m.id}
                {m.vision === true ? " · visión" : ""}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
