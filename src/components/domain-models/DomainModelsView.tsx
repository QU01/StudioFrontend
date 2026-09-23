"use client";

// Vista "Domain Models" (D-45) con los 4 estados de 02-UI-SPEC §Screen 1:
//   loading → 3 skeleton cards con shimmer
//   empty   → estado centrado (icono Atom 48px, las dos vías de entrada)
//   error   → alert inline + "Retry" (outline, NO slab eléctrico)
//   populated → toolbar (buscar / ordenar / crear) + grid de DomainModelCard
// Detalle DENTRO de la vista (export estático, sin router — D-21): header Orbitron
// 25px + tabs. Tabla de versiones inmutable (versión mono, hash truncado 12 chars +
// tooltip, dominio). El Editor genera del schema del backend.
//
// Todo el copy pasa por useT() (D-i18n). Toda la tipografía va por tokens
// (--text-*), NUNCA px inline (lección 2 auditoría).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Atom, Search, Plus, X, GraduationCap } from "lucide-react";
import {
  listDomainModels,
  getDomainModelVersion,
  compareSemver,
  skeletonSpec,
  type DomainModelGroup,
  type DomainModelSpec,
} from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useTourStore } from "@/store/tourStore";
import { DomainModelCard } from "./DomainModelCard";
import { DomainModelEditor } from "./DomainModelEditor";
import { DomainModelsTour, DOMAIN_MODELS_TOUR_ID } from "./DomainModelsTour";
import { TestBenchPanel } from "./TestBenchPanel";

interface DomainModelsViewProps {
  onNavigate?: (view: string) => void;
  /** La vista vive montada oculta (page.tsx): recarga el registro cada vez que se activa. */
  active?: boolean;
}

type LoadState = "loading" | "error" | "ready";
type DetailTab = "versions" | "editor" | "test";
type SortKey = "name" | "versions" | "domain";

function truncateHash(sha: string | undefined): string {
  if (!sha) return "—";
  return sha.length > 12 ? sha.slice(0, 12) : sha;
}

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

export function DomainModelsView({ onNavigate, active = true }: DomainModelsViewProps) {
  const t = useT();
  const [models, setModels] = useState<DomainModelGroup[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [selected, setSelected] = useState<DomainModelGroup | null>(null);
  const [tab, setTab] = useState<DetailTab>("versions");
  // Spec cargado para el editor del detalle (versión más reciente o esqueleto).
  const [editorSpec, setEditorSpec] = useState<DomainModelSpec | null>(null);
  // Versión SUGERIDA para publicar (la siguiente). No es la que existe en disco.
  const [editorVersion, setEditorVersion] = useState("0.1.0");
  // Versión PUBLICADA más reciente. El test bench evalúa contra ésta, no contra
  // la sugerencia de publicación.
  const [latestVersion, setLatestVersion] = useState("");
  // Flujo "Create from scratch": nombre nuevo + spec esqueleto.
  const [creating, setCreating] = useState<{ name: string } | null>(null);

  // Toolbar del registro.
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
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

  // Abrir un modelo: carga el spec de la versión más reciente para el tab Editor.
  const openModel = useCallback(async (model: DomainModelGroup) => {
    setSelected(model);
    setTab("versions");
    setEditorSpec(null);
    const latest = model.versions[model.versions.length - 1];
    setEditorVersion(nextVersionSuggestion(model));
    setLatestVersion(latest?.version ?? "");
    if (latest) {
      const detail = await getDomainModelVersion(model.name, latest.version);
      if (detail) setEditorSpec(detail.spec);
    }
  }, []);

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
    setCreating({ name });
    setEditorSpec(skeletonSpec());
    setEditorVersion(version);
  }

  // Filtro cliente (nombre + dominio) y orden. `models` ya viene ordenado por nombre.
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? models.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            (m.dominio ?? "").toLowerCase().includes(q),
        )
      : models;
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
  }, [models, query, sortKey]);

  // ── Diálogo de creación (compartido por la toolbar y el empty state) ──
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

  // ── Vista "Create from scratch" (editor con spec esqueleto) ──
  if (creating && editorSpec) {
    return (
      <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
        <div className="max-w-7xl mx-auto px-8 pt-10 pb-12">
          <button
            onClick={() => {
              setCreating(null);
              setEditorSpec(null);
            }}
            className="mb-4 text-[length:var(--text-sm)] transition-colors"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
          >
            ← {t("common.back")}
          </button>
          <h1
            className="mb-6 text-[length:var(--text-xl)] font-semibold leading-tight"
            style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)" }}
          >
            {creating.name}
          </h1>
          <DomainModelEditor
            name={creating.name}
            initialSpec={editorSpec}
            initialVersion={editorVersion}
            onPublished={() => {
              setCreating(null);
              setEditorSpec(null);
              load();
            }}
          />
        </div>
      </div>
    );
  }

  // ── Vista de detalle (tabs) ──
  if (selected) {
    const versionsDesc = [...selected.versions].sort((a, b) =>
      compareSemver(b.version, a.version),
    );
    // Definición de tabs elevada: añadir una entrada no obliga a tocar el layout.
    const tabs: { id: DetailTab; labelKey: string }[] = [
      { id: "versions", labelKey: "domainModels.detail.tabVersions" },
      { id: "editor", labelKey: "domainModels.detail.tabEditor" },
      { id: "test", labelKey: "domainModels.testBench.tab" },
    ];
    return (
      <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
        <div className="max-w-7xl mx-auto px-8 pt-10 pb-12">
          <button
            onClick={() => setSelected(null)}
            className="mb-4 text-[length:var(--text-sm)] transition-colors"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
          >
            ← {t("domainModels.detail.back")}
          </button>

          <div className="flex items-baseline gap-3 mb-6">
            <h1
              className="text-[length:var(--text-xl)] font-semibold leading-tight"
              style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)" }}
            >
              {selected.name}
            </h1>
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
            >
              {selected.dominio}
            </span>
            {/* La versión PUBLICADA más reciente (no la sugerencia de publicación). */}
            {latestVersion ? (
              <span
                className="text-[length:var(--text-xs)]"
                style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
                title={t("domainModels.detail.latestLabel")}
              >
                {t("domainModels.detail.latestLabel")} {latestVersion}
              </span>
            ) : null}
          </div>

          {/* Tabs */}
          <div
            className="flex items-center gap-1 mb-6"
            style={{ borderBottom: "1px solid var(--border)" }}
          >
            {tabs.map(({ id, labelKey }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className="px-4 py-2 text-[length:var(--text-sm)] font-medium transition-colors"
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    color: active ? "var(--ink-primary)" : "var(--ink-dim)",
                    borderBottom: active ? "2px solid var(--electric)" : "2px solid transparent",
                    marginBottom: "-1px",
                  }}
                >
                  {t(labelKey)}
                </button>
              );
            })}
          </div>

          {tab === "versions" && (
            <div
              className="rounded-xl overflow-hidden"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            >
              <div
                className="grid grid-cols-[1fr_2fr_1.5fr] px-4 py-2.5 text-[length:var(--text-xs)] uppercase"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  letterSpacing: "0.20em",
                  color: "var(--ink-dim)",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <span>{t("domainModels.detail.colVersion")}</span>
                <span>{t("domainModels.detail.colHash")}</span>
                <span>{t("domainModels.detail.colDomain")}</span>
              </div>
              {versionsDesc.map((v) => (
                <div
                  key={v.version}
                  className="grid grid-cols-[1fr_2fr_1.5fr] px-4 py-2.5 text-[length:var(--text-sm)] items-center"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    color: "var(--ink-muted)",
                    borderTop: "1px solid rgba(255,255,255,0.04)",
                  }}
                >
                  <span style={{ color: "var(--ink-primary)" }}>{v.version}</span>
                  <span title={v.sha256} style={{ color: "var(--ink-muted)" }}>
                    {truncateHash(v.sha256)}
                  </span>
                  <span style={{ color: "var(--ink-dim)" }}>{v.dominio ?? selected.dominio}</span>
                </div>
              ))}
              <div
                className="px-4 py-2.5 text-[length:var(--text-xs)]"
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  color: "var(--ink-dim)",
                  borderTop: "1px solid var(--border)",
                }}
              >
                {t("domainModels.detail.immutableNote")}
              </div>
            </div>
          )}

          {tab === "editor" &&
            (editorSpec ? (
              <DomainModelEditor
                name={selected.name}
                initialSpec={editorSpec}
                initialVersion={editorVersion}
                onPublished={() => {
                  load();
                  void openModel(selected);
                }}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ))}

          {/* Banco de pruebas: evalúa la versión PUBLICADA (latestVersion), no la
              sugerencia de publicación que usa el editor. */}
          {tab === "test" &&
            (editorSpec ? (
              <TestBenchPanel
                name={selected.name}
                version={latestVersion}
                spec={editorSpec}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ))}
        </div>
        {/* El tour también corre aquí: los pasos del editor (θ, hooks) sólo tienen
            ancla en esta rama; los de la lista se saltan solos. */}
        <DomainModelsTour />
      </div>
    );
  }

  // ── Vista de registro (lista) ──
  return (
    <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
      <div className="max-w-6xl mx-auto px-8 pt-10 pb-8">
        {/* Hero. El hueco a la derecha queda reservado para el lanzador del tour. */}
        <div className="mb-8 flex items-start justify-between gap-6" data-tour="dm-hero">
          <div>
            <h1
              className="text-[length:var(--text-xl)] font-semibold leading-tight"
              style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)" }}
            >
              {t("domainModels.list.title")}
            </h1>
            <p
              className="mt-2 max-w-2xl text-[length:var(--text-sm)]"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                color: "var(--ink-muted)",
                lineHeight: 1.5,
              }}
            >
              {t("domainModels.list.intro")}
            </p>
          </div>
          {/* Lanzador del tour: ghost/outline — el primary eléctrico de la
              pantalla sigue siendo "New Domain Model". */}
          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              onClick={() => startTour(DOMAIN_MODELS_TOUR_ID)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
              style={outlineButtonStyle}
            >
              <GraduationCap size={14} />
              {t("domainModels.tour.launch")}
            </button>
          </div>
        </div>

        {/* Invitación al tour: OFRECE, nunca autoarranca. Descartable. */}
        {showTourInvite && state === "ready" && (
          <div
            className="mb-5 flex items-center gap-3 rounded-lg px-4 py-2.5"
            style={{
              background: "color-mix(in srgb, var(--electric) 8%, var(--surface-2))",
              border: "1px solid color-mix(in srgb, var(--electric) 25%, transparent)",
            }}
          >
            <GraduationCap size={16} style={{ color: "var(--electric)", flexShrink: 0 }} />
            <span
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              <strong style={{ color: "var(--ink-primary)" }}>
                {t("domainModels.tour.inviteTitle")}
              </strong>{" "}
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

        {/* ── Loading: 3 skeleton cards con shimmer ── */}
        {state === "loading" && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="rounded-xl p-6 flex flex-col gap-4"
                style={{
                  background: "var(--surface-2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-9 w-full mt-2" />
              </div>
            ))}
          </div>
        )}

        {/* ── Error: alert inline + Retry (outline, nunca slab eléctrico) ── */}
        {state === "error" && (
          <div
            className="rounded-xl p-5 flex flex-col gap-3"
            style={{
              background: "var(--surface-2)",
              border: "1px solid rgba(239,68,68,0.35)",
            }}
          >
            <p
              className="text-[length:var(--text-sm)] font-semibold"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
            >
              {t("domainModels.errors.registryUnavailable")}
            </p>
            <p
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("domainModels.list.errorHint")}
            </p>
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

        {/* ── Empty: estado centrado con las dos vías de entrada ── */}
        {state === "ready" && models.length === 0 && (
          <div
            className="flex flex-col items-center justify-center text-center"
            style={{ paddingTop: "48px", paddingBottom: "48px" }}
          >
            <Atom size={48} style={{ color: "var(--ink-dim)" }} />
            <h2
              className="mt-6 text-[length:var(--text-lg)] font-semibold"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
            >
              {t("domainModels.list.empty.title")}
            </h2>
            <p
              className="mt-2 max-w-md text-[length:var(--text-sm)]"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                color: "var(--ink-muted)",
                lineHeight: 1.5,
              }}
            >
              {t("domainModels.list.empty.body")}
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                onClick={() => onNavigate?.("templates")}
                className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
                style={{ background: "var(--electric)", color: "var(--surface-0)" }}
              >
                {t("domainModels.list.empty.templates")}
              </button>
              <button
                onClick={openCreateDialog}
                className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                style={outlineButtonStyle}
              >
                {t("domainModels.list.empty.scratch")}
              </button>
            </div>
          </div>
        )}

        {/* ── Populated: toolbar + grid ── */}
        {state === "ready" && models.length > 0 && (
          <>
            <div
              className="mb-5 flex flex-wrap items-center gap-2"
              data-tour="dm-toolbar"
            >
              <div className="relative flex-1 min-w-[220px]">
                <Search
                  size={14}
                  style={{
                    color: "var(--ink-dim)",
                    position: "absolute",
                    left: 10,
                    top: "50%",
                    transform: "translateY(-50%)",
                  }}
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("domainModels.list.searchPlaceholder")}
                  aria-label={t("domainModels.list.searchPlaceholder")}
                  className="w-full rounded-lg pl-8 pr-8 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                  style={inputStyle}
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label={t("domainModels.list.clearSearch")}
                    style={{
                      color: "var(--ink-dim)",
                      position: "absolute",
                      right: 8,
                      top: "50%",
                      transform: "translateY(-50%)",
                    }}
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>

              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                aria-label={t("domainModels.list.sortLabel")}
                className="rounded-lg px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                style={{
                  background: "var(--surface-3)",
                  border: "1px solid var(--border)",
                  color: "var(--ink-muted)",
                  fontFamily: "var(--quasar-font-sans)",
                }}
              >
                <option value="name">{t("domainModels.list.sortName")}</option>
                <option value="versions">{t("domainModels.list.sortVersions")}</option>
                <option value="domain">{t("domainModels.list.sortDomain")}</option>
              </select>

              <button
                onClick={openCreateDialog}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
                style={{ background: "var(--electric)", color: "var(--surface-0)" }}
              >
                <Plus size={14} />
                {t("domainModels.list.newModel")}
              </button>
            </div>

            {visible.length === 0 ? (
              <p
                className="py-8 text-[length:var(--text-sm)]"
                style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
              >
                {t("domainModels.list.noResults", { query })}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {visible.map((m, i) => (
                  <div key={m.name} data-tour={i === 0 ? "dm-card" : undefined}>
                    <DomainModelCard model={m} onOpen={openModel} onChanged={load} />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {createDialog}
      <DomainModelsTour />
    </div>
  );
}
