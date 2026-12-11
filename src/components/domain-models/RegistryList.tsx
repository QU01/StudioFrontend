"use client";

// Columna izquierda del registro (patrón Prime Radiant: lista · detalle · panel lateral).
// Un botón por modelo con su dominio y una marca por versión inmutable; los modelos
// Phy van en su propio grupo con borde discontinuo, porque se invocan y no se editan.

import type { DomainModelGroup } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";

/** Procedencia Phy: el marcador viene del índice (proyectado desde metadatos). */
export function phyAdapterOf(model: DomainModelGroup): string | null {
  return model.versions[model.versions.length - 1]?.phy_adapter ?? null;
}

const MAX_PIPS = 6;

function ModelButton({
  model,
  selected,
  onPick,
  tour,
}: {
  model: DomainModelGroup;
  selected: boolean;
  onPick: (model: DomainModelGroup) => void;
  tour?: string;
}) {
  const t = useT();
  const count = model.versions.length;
  const latest = model.versions[count - 1];
  const phy = phyAdapterOf(model) !== null;
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-tour={tour}
      onClick={() => onPick(model)}
      className={
        "w-full rounded-[10px] border p-3.5 text-left focus-visible:outline-2 focus-visible:outline-[var(--electric)] " +
        (selected
          ? "border-[var(--accent)] bg-[var(--surface-2)]"
          : (phy ? "border-dashed border-[#2E3846]" : "border-[var(--border)]") + " hover:bg-[#1F2937]")
      }
    >
      <span className="block truncate font-mono text-[13px] font-semibold" title={model.name}>
        {model.name}
      </span>
      <span className="mt-1 block truncate text-xs text-[var(--ink-muted)]" title={model.dominio}>
        {model.dominio}
      </span>
      <span className="mt-2.5 flex items-center gap-2.5">
        <span aria-hidden="true" className="flex gap-[3px]">
          {Array.from({ length: Math.min(count, MAX_PIPS) }).map((_, i) => (
            <span
              key={i}
              className="h-1 w-2.5 rounded-sm"
              style={{
                background:
                  i === Math.min(count, MAX_PIPS) - 1
                    ? selected
                      ? "var(--accent)"
                      : "#5B6B7A"
                    : "#3A4656",
              }}
            />
          ))}
        </span>
        <span className={"font-mono text-xs " + (selected ? "text-[var(--accent)]" : "")}>
          v{latest?.version ?? "—"}
        </span>
        <span className="ml-auto text-[11.5px] text-[var(--ink-dim)]">
          {count === 1
            ? t("domainModels.layout.versionsOne")
            : t("domainModels.layout.versionsOther", { count })}
        </span>
      </span>
    </button>
  );
}

function GroupLabel({ children }: { children: string }) {
  return (
    <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-dim)]">
      {children}
    </p>
  );
}

export function RegistryList({
  models,
  selectedName,
  onPick,
  grouped,
}: {
  models: DomainModelGroup[];
  selectedName: string | null;
  onPick: (model: DomainModelGroup) => void;
  /** Con el filtro "Todos" la lista se parte en Propios / Phy; con un filtro activo, no. */
  grouped: boolean;
}) {
  const t = useT();
  const own = models.filter((m) => phyAdapterOf(m) === null);
  const phy = models.filter((m) => phyAdapterOf(m) !== null);
  const groups = grouped
    ? [
        { key: "own", label: t("domainModels.layout.groupOwn"), items: own },
        { key: "phy", label: t("domainModels.layout.groupPhy"), items: phy },
      ].filter((g) => g.items.length > 0)
    : [{ key: "all", label: "", items: models }];
  const first = groups[0]?.items[0]?.name;
  return (
    <>
      {groups.map((group) => (
        <div key={group.key} className="flex flex-col gap-1.5">
          {group.label ? <GroupLabel>{group.label}</GroupLabel> : null}
          {group.items.map((m) => (
            <ModelButton
              key={m.name}
              model={m}
              selected={m.name === selectedName}
              onPick={onPick}
              tour={m.name === first ? "dm-card" : undefined}
            />
          ))}
        </div>
      ))}
    </>
  );
}
