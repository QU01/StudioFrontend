"use client";

// Vista "Domain Models" (D-45) con el patrón de Prime Radiant: cabecera de módulo, y
// debajo lista · detalle · panel lateral en una sola fila que se apila a anchura de móvil.
//   loading   → lista y detalle en skeleton
//   empty     → estado centrado (icono Atom 48px, crear desde cero)
//   error     → alert inline + "Retry" (outline, NO slab eléctrico)
//   populated → izquierda: buscar / filtrar / ordenar + lista agrupada (Propios · Phy);
//               centro: cabecera del modelo + pestañas Resumen | Editor | Banco de pruebas;
//               derecha (sólo en Resumen): banco, versiones, escalera y acciones.
// Detalle DENTRO de la vista (export estático, sin router — D-21). El Editor genera del
// schema del backend y se monta con la clave name@versión, así que publicar lo recarga.
//
// Todo el copy pasa por useT() (D-i18n).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Atom, Search, Plus, X, GraduationCap } from "lucide-react";
import {
  listDomainModels,
  getDomainModelVersion,
  skeletonSpec,
  type DomainModelGroup,
  type DomainModelSpec,
} from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ModuleHeader } from "@/components/shell/ModuleHeader";
import { Segmented } from "@/components/shell/Segmented";
import { STAGE_COLORS } from "@/components/pipeline/stages";
import { useTourStore } from "@/store/tourStore";
import { DomainModelEditor } from "./DomainModelEditor";
import { DomainModelsTour, DOMAIN_MODELS_TOUR_ID } from "./DomainModelsTour";
import { TestBenchPanel } from "./TestBenchPanel";
import { RegistryList, phyAdapterOf } from "./RegistryList";
import { ModelAside, ModelHeaderCard, ModelSummary } from "./DomainModelDetail";

interface DomainModelsViewProps {
  onNavigate?: (view: string) => void;
  /** La vista vive montada oculta (page.tsx): recarga el registro cada vez que se activa. */
  active?: boolean;
}

type LoadState = "loading" | "error" | "ready";
type DetailTab = "summary" | "editor" | "test";
type SortKey = "name" | "versions" | "domain";
type FilterKey = "all" | "own" | "phy";

function nextVersionSuggestion(model: DomainModelGroup): string {
  const versions = model.versions ?? [];
  if (versions.length === 0) return "0.1.0";
  const latest = versions[versions.length - 1]?.version ?? "0.1.0";
  const parts = latest.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return latest;
}

/** Pasos del tour que viven en otra pestaña del detalle (DomainModelsTour, orden de STEPS). */
function tourTab(stepIndex: number): DetailTab {
  if (stepIndex === 5) return "test";
  return stepIndex >= 3 ? "editor" : "summary";
}

const inputStyle: React.CSSProperties = {
  background: "var(--surface-3)",
  border: "1px solid var(--border)",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-mono)",
};

const outlineButtonStyle: React.CSSProperties = {
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
};

const PRIMARY =
  "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]";
const GHOST =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-3)] px-3.5 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]";

// `onNavigate` sigue en las props por compatibilidad: su único uso era el botón a la
// galería de plantillas, retirada.
export function DomainModelsView({ active = true }: DomainModelsViewProps) {
  const t = useT();
  const [models, setModels] = useState<DomainModelGroup[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  // Modelo elegido por el usuario; sin elección (o si desaparece) se muestra el primero visible.
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("summary");
  // Spec de la última versión publicada, por name@version ("error" si el registro falla).
  const [specCache, setSpecCache] = useState<Record<string, DomainModelSpec | "error">>({});
  // Flujo "Create from scratch": nombre nuevo + spec esqueleto + versión inicial.
  const [creating, setCreating] = useState<{ name: string; spec: DomainModelSpec; version: string } | null>(null);

  // Columna izquierda.
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [formName, setFormName] = useState("");
  const [formVersion, setFormVersion] = useState("0.1.0");
  const [formError, setFormError] = useState<string | null>(null);

  // Tour guiado (TB-1).
  const startTour = useTourStore((s) => s.start);
  const tourCompleted = useTourStore((s) => s.completed);
  const hydrateTours = useTourStore((s) => s.hydrate);
  const [inviteDismissed, setInviteDismissed] = useState(false);

  // hydrate() lee localStorage — jamás durante el render (export estático, D-21).
  useEffect(() => {
    hydrateTours();
  }, [hydrateTours]);

  const showTourInvite =
    !inviteDismissed && !tourCompleted.includes(DOMAIN_MODELS_TOUR_ID);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const list = await listDomainModels();
      setModels(list);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  // Carga al ACTIVAR la vista, no sólo al montar: page.tsx la monta oculta al arrancar
  // la app, así que un Modelo de Dominio publicado después (p.ej. por QUO) o una sesión
  // iniciada después del montaje no aparecían nunca — el registro se quedaba con la
  // lista (vacía) del arranque. Las recargas posteriores no vuelven al skeleton: la
  // lista anterior se ve hasta que llega la nueva. El fetch async encierra el setState
  // en su callback (satisface react-hooks/set-state-in-effect).
  useEffect(() => {
    if (!active) return;
    let alive = true;
    (async () => {
      try {
        const list = await listDomainModels();
        if (!alive) return;
        setModels(list);
        setState("ready");
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [active]);

  function openCreateDialog() {
    setFormName("");
    setFormVersion("0.1.0");
    setFormError(null);
    setCreateOpen(true);
  }

  /** Mismo efecto que el antiguo `startCreate`, ahora tras un diálogo con gates. */
  function submitCreate() {
    const name = formName.trim();
    const version = formVersion.trim();
    if (!name) {
      setFormError(t("domainModels.list.dialog.nameRequired"));
      return;
    }
    if (models.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
      setFormError(t("domainModels.list.dialog.nameTaken"));
      return;
    }
    if (!version) {
      setFormError(t("domainModels.list.dialog.versionRequired"));
      return;
    }
    setCreateOpen(false);
    setCreating({ name, spec: skeletonSpec(), version });
  }

  const counts = useMemo(() => {
    const phy = models.filter((m) => phyAdapterOf(m) !== null).length;
    return {
      all: models.length,
      own: models.length - phy,
      phy,
      versions: models.reduce((n, m) => n + m.versions.length, 0),
    };
  }, [models]);

  // Filtro cliente (procedencia + nombre/dominio) y orden. `models` ya viene ordenado por nombre.
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = models.filter((m) => {
      if (filter === "own" && phyAdapterOf(m) !== null) return false;
      if (filter === "phy" && phyAdapterOf(m) === null) return false;
      return !q || m.name.toLowerCase().includes(q) || (m.dominio ?? "").toLowerCase().includes(q);
    });
    const sorted = [...filtered];
    if (sortKey === "versions") {
      sorted.sort((a, b) => (b.versions?.length ?? 0) - (a.versions?.length ?? 0));
    } else if (sortKey === "domain") {
      sorted.sort(
        (a, b) =>
          (a.dominio ?? "").localeCompare(b.dominio ?? "") ||
          a.name.localeCompare(b.name),
      );
    } else {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
  }, [models, query, sortKey, filter]);

  const selected =
    (selectedName ? models.find((m) => m.name === selectedName) : undefined) ?? visible[0] ?? null;
  const latest = selected ? selected.versions[selected.versions.length - 1] : undefined;
  const specKey = selected && latest ? `${selected.name}@${latest.version}` : null;
  const cached = specKey ? specCache[specKey] : undefined;
  const spec = cached && cached !== "error" ? cached : null;

  // Spec de la última versión del modelo seleccionado (una vez por name@version).
  useEffect(() => {
    if (!selected || !latest || !specKey || specKey in specCache) return;
    let alive = true;
    (async () => {
      const detail = await getDomainModelVersion(selected.name, latest.version);
      if (!alive) return;
      setSpecCache((prev) => ({ ...prev, [specKey]: detail ? detail.spec : "error" }));
    })();
    return () => {
      alive = false;
    };
  }, [selected, latest, specKey, specCache]);

  function pick(model: DomainModelGroup) {
    if (model.name !== selected?.name) setTab("summary");
    setSelectedName(model.name);
  }

  // ── Diálogo de creación (compartido por la cabecera y el empty state) ──
  const createDialog = (
    <Dialog open={createOpen} onOpenChange={setCreateOpen}>
      <DialogContent
        className="max-w-md"
        style={{ background: "var(--surface-2)", color: "var(--ink-primary)" }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontFamily: "var(--quasar-font-sans)" }}>
            {t("domainModels.list.dialog.title")}
          </DialogTitle>
          <DialogDescription
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
          >
            {t("domainModels.list.dialog.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 mt-1">
          <label className="flex flex-col gap-1.5">
            <span
              className="text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.list.dialog.nameLabel")}
            </span>
            <input
              autoFocus
              value={formName}
              onChange={(e) => {
                setFormName(e.target.value);
                setFormError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitCreate();
              }}
              placeholder={t("domainModels.list.dialog.namePlaceholder")}
              className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
              style={inputStyle}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span
              className="text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.list.dialog.versionLabel")}
            </span>
            <input
              value={formVersion}
              onChange={(e) => {
                setFormVersion(e.target.value);
                setFormError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitCreate();
              }}
              placeholder={t("domainModels.list.dialog.versionPlaceholder")}
              className="w-32 rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
              style={inputStyle}
            />
          </label>
          {formError ? (
            <span
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
            >
              {formError}
            </span>
          ) : null}
        </div>
        <div className="flex items-center justify-end gap-2 mt-3">
          <button
            type="button"
            onClick={() => setCreateOpen(false)}
            className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
            style={outlineButtonStyle}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={submitCreate}
            className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
            style={{ background: "var(--electric)", color: "var(--surface-0)" }}
          >
            {t("domainModels.list.dialog.submit")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );

  const header = (actions: React.ReactNode) => (
    <div data-tour="dm-hero">
      <ModuleHeader
        glyphColor={STAGE_COLORS.physics}
        title={t("domainModels.list.title")}
        subtitle={t("domainModels.layout.tagline")}
      >
        <div className="ml-auto flex flex-wrap items-center gap-3">{actions}</div>
      </ModuleHeader>
    </div>
  );

  // ── Vista "Create from scratch" (editor con spec esqueleto) ──
  if (creating) {
    return (
      <div className="min-h-full bg-[var(--surface-0)] text-sm text-[var(--ink-primary)]">
        {header(null)}
        <div className="mx-auto max-w-[1640px] px-6 pb-10 pt-5">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setCreating(null)}
              className="text-[12.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              ← {t("common.back")}
            </button>
            <h2 className="font-mono text-xl font-semibold">{creating.name}</h2>
          </div>
          <DomainModelEditor
            name={creating.name}
            initialSpec={creating.spec}
            initialVersion={creating.version}
            onPublished={() => {
              setSelectedName(creating.name);
              setCreating(null);
              load();
            }}
          />
        </div>
      </div>
    );
  }

  const headerActions = (
    <>
      {state === "ready" && models.length > 0 ? (
        <span className="text-xs text-[var(--ink-muted)]">
          {t("domainModels.layout.registrySummary", { models: counts.all, versions: counts.versions })}
        </span>
      ) : null}
      {/* Lanzador del tour: ghost — el primary eléctrico sigue siendo "Nuevo Modelo de Dominio". */}
      <button type="button" onClick={() => startTour(DOMAIN_MODELS_TOUR_ID)} className={GHOST}>
        <GraduationCap size={14} aria-hidden="true" />
        {t("domainModels.tour.launch")}
      </button>
      <button
        type="button"
        onClick={openCreateDialog}
        className={PRIMARY}
        style={{ background: "var(--electric)", color: "var(--surface-0)" }}
      >
        <Plus size={16} aria-hidden="true" />
        {t("domainModels.list.newModel")}
      </button>
    </>
  );

  const detailTabs = [
    { id: "summary", label: t("domainModels.layout.tabSummary") },
    { id: "editor", label: t("domainModels.layout.tabEditor") },
    { id: "test", label: t("domainModels.layout.tabTest") },
  ];

  return (
    <div className="min-h-full bg-[var(--surface-0)] text-sm text-[var(--ink-primary)]">
      {header(headerActions)}

      <div className="mx-auto max-w-[1640px] px-6 pb-10 pt-5">
        {/* Invitación al tour: OFRECE, nunca autoarranca. Descartable. */}
        {showTourInvite && state === "ready" && (
          <div
            className="mb-4 flex items-center gap-3 rounded-lg px-4 py-2.5"
            style={{
              background: "color-mix(in srgb, var(--electric) 8%, var(--surface-2))",
              border: "1px solid color-mix(in srgb, var(--electric) 25%, transparent)",
            }}
          >
            <GraduationCap size={16} style={{ color: "var(--electric)", flexShrink: 0 }} />
            <span className="text-[length:var(--text-sm)] text-[var(--ink-muted)]">
              <strong className="text-[var(--ink-primary)]">{t("domainModels.tour.inviteTitle")}</strong>{" "}
              {t("domainModels.tour.inviteBody")}
            </span>
            <div className="ml-auto flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => startTour(DOMAIN_MODELS_TOUR_ID)}
                className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                style={{
                  background: "transparent",
                  color: "var(--electric)",
                  border: "1px solid rgba(58,160,255,0.45)",
                }}
              >
                {t("domainModels.tour.inviteStart")}
              </button>
              <button
                type="button"
                onClick={() => setInviteDismissed(true)}
                aria-label={t("domainModels.tour.inviteDismiss")}
                className="rounded p-1 transition-colors"
                style={{ color: "var(--ink-dim)" }}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* ── Loading: lista y detalle en skeleton ── */}
        {state === "loading" && (
          <div className="flex flex-wrap items-start gap-5">
            <div className="flex min-w-0 flex-[1_1_290px] flex-col gap-2">
              <Skeleton className="h-10 w-full" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[76px] w-full" />
              ))}
            </div>
            <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
              <Skeleton className="h-48 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          </div>
        )}

        {/* ── Error: alert inline + Retry (outline, nunca slab eléctrico) ── */}
        {state === "error" && (
          <div className={chrome.card + " flex flex-col gap-3 p-5"} style={{ borderColor: "rgba(239,68,68,0.35)" }}>
            <p className="text-[length:var(--text-sm)] font-semibold">{t("domainModels.errors.registryUnavailable")}</p>
            <p className="text-[length:var(--text-sm)] text-[var(--ink-muted)]">{t("domainModels.list.errorHint")}</p>
            <div>
              <button
                onClick={load}
                className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                style={outlineButtonStyle}
              >
                {t("common.retry")}
              </button>
            </div>
          </div>
        )}

        {/* ── Empty: estado centrado ── */}
        {state === "ready" && models.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Atom size={48} style={{ color: "var(--ink-dim)" }} />
            <h2 className="mt-6 text-[length:var(--text-lg)] font-semibold">{t("domainModels.list.empty.title")}</h2>
            <p className="mt-2 max-w-md text-[length:var(--text-sm)] leading-normal text-[var(--ink-muted)]">
              {t("domainModels.list.empty.body")}
            </p>
            <div className="mt-6 flex items-center gap-3">
              {/* La galería de plantillas se retiró (obsoleta, 2026-09-29): crear desde cero es
                  ahora la acción principal del estado vacío. */}
              <button
                onClick={openCreateDialog}
                className={PRIMARY}
                style={{ background: "var(--electric)", color: "var(--surface-0)" }}
              >
                {t("domainModels.list.empty.scratch")}
              </button>
            </div>
          </div>
        )}

        {/* ── Populated: lista · detalle · panel lateral ── */}
        {state === "ready" && models.length > 0 && (
          <div className="flex flex-wrap items-start gap-5">
            <aside aria-label={t("domainModels.layout.listLabel")} className="flex min-w-0 flex-[1_1_290px] flex-col gap-3">
              <div className="flex flex-col gap-2" data-tour="dm-toolbar">
                <label className="relative block">
                  <span className="sr-only">{t("domainModels.list.searchPlaceholder")}</span>
                  <Search
                    size={16}
                    aria-hidden="true"
                    className="absolute left-3 top-3 text-[var(--ink-dim)]"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("domainModels.list.searchPlaceholder")}
                    className="h-10 w-full rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] pl-9 pr-9 text-sm focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label={t("domainModels.list.clearSearch")}
                      className="absolute right-2 top-2 rounded p-1 text-[var(--ink-dim)]"
                    >
                      <X size={14} />
                    </button>
                  ) : null}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Segmented
                    ariaLabel={t("domainModels.layout.filterLabel")}
                    mode="pressed"
                    size={32}
                    value={filter}
                    onChange={(id) => setFilter(id as FilterKey)}
                    options={[
                      { id: "all", label: t("domainModels.layout.filterAll", { count: counts.all }) },
                      { id: "own", label: t("domainModels.layout.filterOwn", { count: counts.own }) },
                      { id: "phy", label: t("domainModels.layout.filterPhy", { count: counts.phy }) },
                    ]}
                  />
                  <select
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as SortKey)}
                    aria-label={t("domainModels.list.sortLabel")}
                    className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-2 text-[13px] text-[var(--ink-muted)]"
                  >
                    <option value="name">{t("domainModels.list.sortName")}</option>
                    <option value="versions">{t("domainModels.list.sortVersions")}</option>
                    <option value="domain">{t("domainModels.list.sortDomain")}</option>
                  </select>
                </div>
              </div>
              {visible.length === 0 ? (
                <p className="p-2 text-sm text-[var(--ink-muted)]">{t("domainModels.list.noResults", { query })}</p>
              ) : (
                <RegistryList
                  models={visible}
                  selectedName={selected?.name ?? null}
                  onPick={pick}
                  grouped={filter === "all"}
                />
              )}
            </aside>

            <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
              {!selected ? (
                <p className={chrome.card + " p-6 text-[var(--ink-muted)]"}>{t("domainModels.layout.selectPrompt")}</p>
              ) : (
                <>
                  <ModelHeaderCard model={selected} spec={spec} />
                  <div>
                    <Segmented
                      ariaLabel={t("domainModels.layout.tabsLabel")}
                      mode="tabs"
                      size={36}
                      value={tab}
                      onChange={(id) => setTab(id as DetailTab)}
                      options={detailTabs}
                    />
                  </div>
                  {cached === "error" ? (
                    <p className={chrome.card + " p-5 text-[var(--ink-muted)]"}>
                      {t("domainModels.layout.specUnavailable", { ref: specKey ?? selected.name })}
                    </p>
                  ) : !spec ? (
                    <div className="flex flex-col gap-3">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-24 w-full" />
                      ))}
                    </div>
                  ) : tab === "summary" ? (
                    <ModelSummary spec={spec} />
                  ) : tab === "editor" ? (
                    <DomainModelEditor
                      key={specKey}
                      name={selected.name}
                      initialSpec={spec}
                      initialVersion={nextVersionSuggestion(selected)}
                      onPublished={() => {
                        load();
                      }}
                    />
                  ) : (
                    // Banco de pruebas: evalúa la versión PUBLICADA, no la sugerencia del editor.
                    <TestBenchPanel key={specKey} name={selected.name} version={latest?.version ?? ""} spec={spec} />
                  )}
                </>
              )}
            </main>

            {selected && tab === "summary" ? (
              <ModelAside
                model={selected}
                spec={spec}
                onOpenTab={setTab}
                onDeleted={() => {
                  setSelectedName(null);
                  load();
                }}
              />
            ) : null}
          </div>
        )}
      </div>
      {createDialog}
      {/* Con un modelo seleccionado el tour recorre también el editor y el banco de pruebas. */}
      <DomainModelsTour
        includeMissingSteps={selected !== null && spec !== null}
        onStepChange={(i) => setTab(tourTab(i))}
      />
    </div>
  );
}
