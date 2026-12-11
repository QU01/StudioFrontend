"use client";

// CadHome (09-14, 09-UI-SPEC §S1; D-149, D-97, D-100, CAD-16, CAD-21, D-162) — inicio de la
// vista CAD: cabecera con el estado del backend, dos pestañas (Borradores · Generadores
// publicados) con sus cards y acciones, y la degradación HONESTA cuando CadQuery no está.
//
//   · Cabecera: Display 24 «CAD» + subtítulo Data 12 + `BackendStatusBadge`. Sin CadQuery
//     (`available: false`) va un `Notice err` con la causa y el remedio LITERALES del backend
//     en bloque mono seleccionable (texto React escapado, jamás ejecutado — T-09-12). Las
//     pestañas y las cards siguen visibles; «Nuevo diseño» y «Abrir» funcionan (sólo lectura);
//     «Ejecutar» queda deshabilitado con `title` = causa (§T).
//   · Borradores: skeleton 3 cards → grilla; card = nombre + badge de origen (árbol / script
//     libre) + meta mono 11 (`{n} operaciones · {m} parámetros · guardado {relativo}` + de
//     dónde viene) + «Abrir» / «Eliminar» (única acción destructiva: diálogo de confirmación
//     `--error`). CTA electric ÚNICO de la pantalla: «Nuevo diseño».
//   · Generadores publicados: card = `name` + `@version` + origen + descripción + meta +
//     «Abrir en CAD» (borrador NUEVO derivado; el `Notice info` lo pinta el editor) ·
//     «Ejecutar» (parámetros → diálogo de coste `GenerateGeometryDialog kind="cad"` →
//     `runCadGenerator` → polling → artefactos sueltos «sin procedencia de campaña») ·
//     «Ver versiones». Sin borrado: el registry es inmutable (D-149).
// Kit `@/components/phy/ui`; tipografía 24/18/14/13 (+12/11); cero hex; copy por `t` bajo
// `cad.home.*` / `cad.backend.*` / `cad.degraded.*`. Las listas se leen con error explícito
// (`fetchCadDrafts` / `fetchCadGenerators`) para poder ofrecer «Reintentar».

import { useCallback, useEffect, useRef, useState } from "react";
import { Cuboid, Play, Trash2 } from "lucide-react";
import { retentionReasonText, type GeometryBackend } from "@/lib/geometry";
import type {
  CadArtifact,
  CadDraftSummary,
  CadGeneratorDetail,
  CadGeneratorSummary,
  CadParamSpec,
  CadRunStatus,
} from "@/lib/cadGenerators";
import {
  cadArtifactFilename,
  cadGeneratorRef,
  cadRunArtifactUrl,
  deleteCadDraft,
  fetchCadDrafts,
  fetchCadGenerators,
  getCadGenerator,
  getCadRun,
  listCadVersions,
  runCadGenerator,
} from "@/lib/cadGenerators";
import { Badge, Notice, inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import { GenerateGeometryDialog } from "@/components/geometry/GenerateGeometryDialog";
import { useT, type Translate } from "@/lib/i18n";
import { BackendStatusBadge, type CadBackendState } from "./BackendStatusBadge";
import { CfdRunRegistry } from "./cfd/CfdRunRegistry";
import { MeshRunsTab } from "./mesh/MeshRunsTab";
import { CadDownloadButton } from "./CadArtifactDownload";

export type CadHomeTab = "drafts" | "generators" | "meshes";

export interface CadHomeProps {
  active: boolean;
  backend: CadBackendState;
  /** Pestaña elegida; `null` ⇒ Borradores si hay alguno, si no Generadores publicados. */
  tab: CadHomeTab | null;
  onTabChange: (tab: CadHomeTab) => void;
  onOpenDraft: (draftId: string) => void;
  onNewDraft: () => void;
  /** «Abrir en CAD» de un publicado: borrador NUEVO derivado de `name@version`. */
  onOpenGenerator: (ref: string) => void;
  /** Pestaña «Mallado»: abrir una corrida de mallado CFD / mallar una geometría subida. */
  onOpenMeshRun?: (runId: string) => void;
  onNewMesh?: (geometryPath: string) => void;
  /** Súbelo para forzar una relectura (p. ej. al volver del editor). */
  refreshKey?: number;
}

// ── Estilos (roles del UI-SPEC) ───────────────────────────────────────────────

const HAIRLINE = "1px solid rgba(255,255,255,0.06)";

const displayStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-display)",
  fontSize: "24px",
  fontWeight: 600,
  color: "var(--ink-primary)",
  letterSpacing: "0.04em",
  lineHeight: 1.15,
};

const headingStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-display)",
  fontSize: "18px",
  fontWeight: 600,
  color: "var(--ink-primary)",
  lineHeight: 1.15,
};

const bodyStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  color: "var(--ink-muted)",
  lineHeight: 1.5,
};

const metaStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  color: "var(--ink-dim)",
  lineHeight: 1.6,
};

const BUTTON_CLASS =
  "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

const ghostStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "transparent",
  color: "var(--ink-primary)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};

const ghostErrorStyle: React.CSSProperties = {
  ...ghostStyle,
  color: "var(--error)",
  border: "1px solid rgba(239,68,68,0.35)",
};

/** CTA electric — UNO por pantalla (UI-SPEC §Color, regla 1). */
const electricStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  fontWeight: 600,
  background: "var(--electric)",
  color: "var(--surface-0)",
  border: "1px solid transparent",
  cursor: "pointer",
};

const errorCtaStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  fontWeight: 600,
  background: "var(--error)",
  color: "var(--surface-0)",
  border: "1px solid transparent",
  cursor: "pointer",
};

const cardClass = "flex flex-col gap-4 rounded-lg p-6";
const cardStyle: React.CSSProperties = { background: "var(--surface-1)", border: HAIRLINE };

// ── Helpers de presentación ───────────────────────────────────────────────────

/** «guardado hace {t}» a partir de `updated_at` y del instante de la lectura. */
function relativeTime(iso: string, now: number, t: Translate): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return iso;
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return t("cad.home.rel.now");
  const m = Math.round(s / 60);
  if (m < 60) return t("cad.home.rel.min", { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t("cad.home.rel.h", { n: h });
  return t("cad.home.rel.d", { n: Math.round(h / 24) });
}

/** Fecha `YYYY-MM-DD` de un ISO (neutra de locale, mono). */
function isoDate(iso: string | undefined): string {
  return iso && iso.length >= 10 ? iso.slice(0, 10) : "—";
}

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null;
}

/** Línea de origen de un borrador según `origin.kind` (copy del UI-SPEC §S1). */
function originLine(origin: Record<string, unknown>, t: Translate): string | null {
  const kind = str(origin.kind);
  if (kind === "from_generator" || kind === "generator") {
    const ref = str(origin.ref);
    return ref ? t("cad.home.originGenerator", { ref }) : null;
  }
  if (kind === "from_run") {
    const id = str(origin.run_id) ?? "—";
    const idx = str(origin.candidate_index);
    if (idx !== null) return t("cad.home.originRun", { id, i: idx });
    return t("cad.home.originRunId", { id, candidate: str(origin.candidate_id) ?? "—" });
  }
  if (kind === "from_node") {
    return t("cad.home.originNode", { node: str(origin.node_id) ?? "—" });
  }
  return null;
}

// ── Componente ────────────────────────────────────────────────────────────────

interface Loaded<T> {
  tick: number;
  items: T[];
  error: string | null;
  at: number;
}

export function CadHome({
  active,
  backend,
  tab,
  onTabChange,
  onOpenDraft,
  onNewDraft,
  onOpenGenerator,
  onOpenMeshRun,
  onNewMesh,
  refreshKey = 0,
}: CadHomeProps) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const key = tick + refreshKey * 100000;
  const [drafts, setDrafts] = useState<Loaded<CadDraftSummary> | null>(null);
  const [generators, setGenerators] = useState<Loaded<CadGeneratorSummary> | null>(null);
  const [details, setDetails] = useState<Record<string, CadGeneratorDetail | null>>({});
  const [confirmDelete, setConfirmDelete] = useState<CadDraftSummary | null>(null);
  const [deleteState, setDeleteState] = useState<{ id: string; busy: boolean; error: boolean } | null>(null);
  const [runTarget, setRunTarget] = useState<CadGeneratorSummary | null>(null);
  const [versionsOf, setVersionsOf] = useState<Record<string, string[] | null>>({});

  // Relectura al VOLVER a la sección: la vista vive montada con `display:none`, y el
  // agente publica generadores fuera de ella (`cad_generator_create`), así que la foto
  // tomada en la primera activación se quedaba vieja hasta reiniciar la app.
  const prevActive = useRef(active);

  // Lectura de las dos listas al activarse y en cada `Reintentar` / `refreshKey`.
  useEffect(() => {
    if (!active) {
      prevActive.current = false;
      return;
    }
    const reactivated = !prevActive.current;
    prevActive.current = true;
    const fresh = drafts !== null && drafts.tick === key && generators !== null && generators.tick === key;
    if (fresh && !reactivated) return;
    let cancelled = false;
    (async () => {
      const [d, g] = await Promise.all([fetchCadDrafts(), fetchCadGenerators()]);
      if (cancelled) return;
      const at = Date.now();
      setDrafts({ tick: key, items: d.items, error: d.error, at });
      setGenerators({ tick: key, items: g.items, error: g.error, at });
      // Spec completo por generador (requeridos, bindings sugeridos): el registry es pequeño.
      const entries = await Promise.all(
        g.items.map(async (s) => [cadGeneratorRef(s), await getCadGenerator(s.name, s.version)] as const),
      );
      if (cancelled) return;
      setDetails(Object.fromEntries(entries));
    })();
    return () => {
      cancelled = true;
    };
  }, [active, key, drafts, generators]);

  const retry = useCallback(() => setTick((n) => n + 1), []);

  const draftsLoading = drafts === null || drafts.tick !== key;
  const generatorsLoading = generators === null || generators.tick !== key;
  const draftItems = draftsLoading ? [] : drafts.items;
  const generatorItems = generatorsLoading ? [] : generators.items;

  // Borradores por defecto si hay alguno (o si su lectura falló: el error se ve donde vive).
  const effectiveTab: CadHomeTab =
    tab ?? (draftsLoading || drafts.error || draftItems.length > 0 ? "drafts" : "generators");

  const disabledTitle = !backend.loading && !backend.available
    ? t("cad.degraded.disabledTitle", { reason: backend.reason ?? t("cad.backend.notRegistered") })
    : undefined;

  const doDelete = useCallback(
    async (draft: CadDraftSummary) => {
      setDeleteState({ id: draft.draft_id, busy: true, error: false });
      const ok = await deleteCadDraft(draft.draft_id);
      if (ok) {
        setConfirmDelete(null);
        setDeleteState(null);
        setDrafts((prev) =>
          prev ? { ...prev, items: prev.items.filter((d) => d.draft_id !== draft.draft_id) } : prev,
        );
      } else {
        setDeleteState({ id: draft.draft_id, busy: false, error: true });
      }
    },
    [],
  );

  const toggleVersions = useCallback(async (name: string) => {
    setVersionsOf((prev) => {
      if (name in prev) {
        const next = { ...prev };
        delete next[name];
        return next;
      }
      return { ...prev, [name]: null };
    });
    const res = await listCadVersions(name);
    setVersionsOf((prev) => (name in prev ? { ...prev, [name]: res?.versions ?? [] } : prev));
  }, []);

  const tabButton = (id: CadHomeTab, label: string) => {
    const on = effectiveTab === id;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onTabChange(id)}
        className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color: on ? "var(--ink-primary)" : "var(--ink-muted)",
          background: on ? "rgba(58,160,255,0.08)" : "var(--surface-2)",
          border: `1px solid ${on ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
          cursor: "pointer",
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-6 p-6">
      {/* Cabecera — siempre visible, también degradada. */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 style={displayStyle}>{t("cad.nav.label")}</h1>
          <BackendStatusBadge backend={backend.backend} />
          <span className="flex-1" />
          <button type="button" onClick={backend.reload} className={BUTTON_CLASS} style={{ ...ghostStyle, fontSize: "12px" }}>
            {t("cad.home.reprobe")}
          </button>
        </div>
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>{t("cad.home.subtitle")}</span>
      </div>

      {/* Degradación explícita (§T): causa y remedio LITERALES junto a lo que explican. */}
      {!backend.loading && !backend.available ? (
        <Notice tone="err">
          <span style={{ fontWeight: 600 }}>{t("cad.degraded.heading")}</span>
          {"\n"}
          {backend.backend === undefined
            ? t("cad.degraded.notRegisteredBody")
            : t("cad.degraded.body", { reason: backend.reason ?? "—" })}
          {backend.remedy ? (
            <code
              className="mt-2 block rounded-md px-3 py-2"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: "var(--ink-primary)",
                background: "var(--surface-0)",
                border: "1px solid rgba(255,255,255,0.10)",
                userSelect: "text",
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {backend.remedy}
            </code>
          ) : backend.backend !== undefined ? (
            <>
              {"\n"}
              {t("cad.degraded.noRemedy")}
            </>
          ) : null}
        </Notice>
      ) : null}

      {/* Pestañas (chips con `aria-pressed`) + CTA electric único. */}
      <div className="flex items-center gap-2 flex-wrap">
        {tabButton("drafts", t("cad.home.tabDrafts"))}
        {tabButton("generators", t("cad.home.tabGenerators"))}
        {onOpenMeshRun && onNewMesh ? tabButton("meshes", t("cad.mesh.runs.tab")) : null}
        <span className="flex-1" />
        {effectiveTab === "drafts" && !draftsLoading && draftItems.length > 0 ? (
          <button type="button" onClick={onNewDraft} className={BUTTON_CLASS} style={electricStyle}>
            <Cuboid size={14} aria-hidden="true" />
            {t("cad.home.newDraft")}
          </button>
        ) : null}
      </div>

      {effectiveTab === "meshes" && onOpenMeshRun && onNewMesh ? (
        <div className="flex flex-col gap-4"><MeshRunsTab active={active} onOpenRun={onOpenMeshRun} onNewMesh={onNewMesh} /><CfdRunRegistry /></div>
      ) : effectiveTab === "drafts" ? (
        draftsLoading ? (
          <SkeletonGrid />
        ) : drafts.error ? (
          <LoadError message={t("cad.home.loadErrorDrafts", { error: drafts.error })} onRetry={retry} t={t} />
        ) : draftItems.length === 0 ? (
          <div
            className="flex flex-col items-center gap-2 rounded-lg px-6 py-12 text-center"
            style={{ background: "var(--surface-1)", border: HAIRLINE }}
          >
            <span style={headingStyle}>{t("cad.home.emptyDraftsHeading")}</span>
            <span className="max-w-xl" style={bodyStyle}>
              {t("cad.home.emptyDraftsBody")}
            </span>
            <button type="button" onClick={onNewDraft} className={`${BUTTON_CLASS} mt-2`} style={electricStyle}>
              <Cuboid size={14} aria-hidden="true" />
              {t("cad.home.newDraft")}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {draftItems.map((d) => (
              <DraftCard
                key={d.draft_id}
                draft={d}
                now={drafts.at}
                t={t}
                onOpen={() => onOpenDraft(d.draft_id)}
                onDelete={() => {
                  setDeleteState(null);
                  setConfirmDelete(d);
                }}
              />
            ))}
          </div>
        )
      ) : generatorsLoading ? (
        <SkeletonGrid />
      ) : generators.error ? (
        <LoadError message={t("cad.home.loadErrorGenerators", { error: generators.error })} onRetry={retry} t={t} />
      ) : generatorItems.length === 0 ? (
        <div
          className="flex flex-col items-center gap-2 rounded-lg px-6 py-12 text-center"
          style={{ background: "var(--surface-1)", border: HAIRLINE }}
        >
          <span style={headingStyle}>{t("cad.home.emptyGeneratorsHeading")}</span>
          <span className="max-w-xl" style={bodyStyle}>
            {t("cad.home.emptyGeneratorsBody")}
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {generatorItems.map((g) => {
            const ref = cadGeneratorRef(g);
            return (
              <GeneratorCard
                key={ref}
                generator={g}
                detail={details[ref] ?? null}
                versions={g.name in versionsOf ? versionsOf[g.name] : undefined}
                runDisabledTitle={disabledTitle}
                runDisabled={backend.loading || !backend.available}
                t={t}
                onOpen={() => onOpenGenerator(ref)}
                onRun={() => setRunTarget(g)}
                onVersions={() => void toggleVersions(g.name)}
              />
            );
          })}
        </div>
      )}

      {/* Única acción destructiva de la fase: confirmación `--error` (UI-SPEC §Copywriting). */}
      {confirmDelete ? (
        <DeleteDraftDialog
          draft={confirmDelete}
          busy={deleteState?.id === confirmDelete.draft_id && deleteState.busy}
          failed={deleteState?.id === confirmDelete.draft_id && deleteState.error}
          t={t}
          onCancel={() => {
            setConfirmDelete(null);
            setDeleteState(null);
          }}
          onConfirm={() => void doDelete(confirmDelete)}
        />
      ) : null}

      {runTarget ? (
        <RunGeneratorDialog
          generator={runTarget}
          detail={details[cadGeneratorRef(runTarget)] ?? null}
          backend={backend.backend ?? null}
          t={t}
          onClose={() => setRunTarget(null)}
        />
      ) : null}
    </div>
  );
}

// ── Skeleton / error de carga ─────────────────────────────────────────────────

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className={`${cardClass} animate-pulse`} style={{ ...cardStyle, minHeight: "148px" }}>
          <div className="h-5 w-2/3 rounded" style={{ background: "var(--surface-3)" }} />
          <div className="h-3 w-full rounded" style={{ background: "var(--surface-3)" }} />
          <div className="h-3 w-1/2 rounded" style={{ background: "var(--surface-3)" }} />
        </div>
      ))}
    </div>
  );
}

function LoadError({ message, onRetry, t }: { message: string; onRetry: () => void; t: Translate }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Notice tone="err">{message}</Notice>
      <button type="button" onClick={onRetry} className={BUTTON_CLASS} style={ghostStyle}>
        {t("cad.common.retry")}
      </button>
    </div>
  );
}

// ── Card de borrador (anatomía fija del UI-SPEC §S1) ──────────────────────────

function DraftCard({
  draft,
  now,
  t,
  onOpen,
  onDelete,
}: {
  draft: CadDraftSummary;
  now: number;
  t: Translate;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const origin = originLine(draft.origin ?? {}, t);
  return (
    <div className={cardClass} style={cardStyle}>
      {/* 1 · nombre + badge de origen */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <span style={headingStyle}>{draft.name}</span>
        {draft.mode === "script" ? (
          <Badge tone="warn">{t("cad.home.originScript")}</Badge>
        ) : (
          <Badge tone="dim">{t("cad.home.originTree")}</Badge>
        )}
      </div>
      {/* 2 · meta mono 11 */}
      <div className="flex flex-col" style={metaStyle}>
        <span>
          {t("cad.home.draftMeta", {
            n: draft.n_steps,
            m: draft.n_params,
            ago: relativeTime(draft.updated_at, now, t),
          })}
        </span>
        {origin ? <span>{origin}</span> : null}
        {draft.published_as ? <span>{t("cad.home.publishedAs", { ref: draft.published_as })}</span> : null}
      </div>
      {/* 3 · acciones */}
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={onOpen} className={BUTTON_CLASS} style={ghostStyle}>
          {t("cad.common.open")}
        </button>
        <button type="button" onClick={onDelete} className={BUTTON_CLASS} style={ghostErrorStyle}>
          <Trash2 size={14} aria-hidden="true" />
          {t("cad.home.delete")}
        </button>
      </div>
    </div>
  );
}

// ── Card de generador publicado ───────────────────────────────────────────────

function GeneratorCard({
  generator,
  detail,
  versions,
  runDisabled,
  runDisabledTitle,
  t,
  onOpen,
  onRun,
  onVersions,
}: {
  generator: CadGeneratorSummary;
  detail: CadGeneratorDetail | null;
  /** undefined ⇒ plegado; null ⇒ leyendo; [] ⇒ lista. */
  versions: string[] | null | undefined;
  runDisabled: boolean;
  runDisabledTitle: string | undefined;
  t: Translate;
  onOpen: () => void;
  onRun: () => void;
  onVersions: () => void;
}) {
  const spec = detail?.spec ?? null;
  const outputs = (spec?.outputs ?? generator.outputs ?? []).map((o) => o.toUpperCase()).join(", ") || "—";
  const m = spec ? spec.params.length : generator.params_count ?? 0;
  const k = spec ? spec.params.filter((p) => p.requerido !== false).length : null;
  const nBindings = spec?.suggested_bindings?.length ?? 0;
  const kind = spec?.source.kind ?? generator.source_kind;
  const origin = spec?.origin ? originLine(spec.origin, t) : null;
  return (
    <div className={cardClass} style={cardStyle}>
      {/* 1 · name + @version + origen */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <span style={headingStyle}>{generator.name}</span>
        <span className="flex items-center gap-2 flex-wrap">
          <Badge tone="dim">@{generator.version}</Badge>
          {kind === "script" ? (
            <Badge tone="warn">{t("cad.home.originScript")}</Badge>
          ) : (
            <Badge tone="dim">{t("cad.home.originTree")}</Badge>
          )}
        </span>
      </div>
      {/* 2 · descripción (2 líneas) */}
      <p className="line-clamp-2" style={bodyStyle}>
        {spec?.description || generator.description || t("cad.home.noDescription")}
      </p>
      {/* 3 · meta mono 11 */}
      <div className="flex flex-col" style={metaStyle}>
        <span>
          {k !== null
            ? t("cad.home.generatorMeta", { m, k, outputs, date: isoDate(spec?.created_at ?? generator.created_at) })
            : t("cad.home.generatorMetaShort", { m, outputs, date: isoDate(generator.created_at) })}
        </span>
        {nBindings > 0 ? <span>{t("cad.home.suggestedBindings", { n: nBindings })}</span> : null}
        {origin ? <span>{origin}</span> : null}
      </div>
      {/* 4 · acciones */}
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={onOpen} className={BUTTON_CLASS} style={ghostStyle}>
          <Cuboid size={14} aria-hidden="true" />
          {t("cad.common.openInCad")}
        </button>
        <button
          type="button"
          onClick={onRun}
          disabled={runDisabled}
          title={runDisabledTitle}
          className={BUTTON_CLASS}
          style={ghostStyle}
        >
          <Play size={14} aria-hidden="true" />
          {t("cad.home.run")}
        </button>
        <button type="button" onClick={onVersions} aria-expanded={versions !== undefined} className={BUTTON_CLASS} style={ghostStyle}>
          {t("cad.common.viewVersions")}
        </button>
      </div>
      {versions !== undefined ? (
        <div className="flex flex-col gap-1" style={{ ...monoStyle, fontSize: "12px" }}>
          <span style={labelStyle}>{t("cad.home.versionsOf", { name: generator.name })}</span>
          {versions === null ? (
            <span>{t("cad.home.versionsLoading")}</span>
          ) : versions.length === 0 ? (
            <span>{t("cad.home.versionsNone")}</span>
          ) : (
            versions.map((v) => (
              <span key={v} style={{ color: v === generator.version ? "var(--ink-primary)" : "var(--ink-muted)" }}>
                @{v}
              </span>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

// ── Diálogo de confirmación de borrado (patrón destructivo 01-UI-SPEC) ─────────

function DeleteDraftDialog({
  draft,
  busy,
  failed,
  t,
  onCancel,
  onConfirm,
}: {
  draft: CadDraftSummary;
  busy: boolean;
  failed: boolean;
  t: Translate;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.55)" }}
      onClick={onCancel}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cad-delete-title"
        className="flex w-full max-w-md flex-col gap-4 rounded-xl p-6"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(239,68,68,0.35)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="cad-delete-title" style={headingStyle}>
          {t("cad.home.deleteTitle", { name: draft.name })}
        </h2>
        <p style={bodyStyle}>{t("cad.home.deleteBody")}</p>
        {failed ? <Notice tone="err">{t("cad.home.deleteFailed")}</Notice> : null}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className={BUTTON_CLASS} style={ghostStyle}>
            {t("cad.common.cancel")}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className={BUTTON_CLASS} style={errorCtaStyle}>
            <Trash2 size={14} aria-hidden="true" />
            {t("cad.home.deleteConfirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Ejecutar un generador publicado (parámetros → coste → artefactos sueltos) ─

const REQUIRED_OUTPUTS = ["step", "stl"];

function inRange(p: CadParamSpec, v: number): boolean {
  if (!Number.isFinite(v)) return false;
  if (p.min != null && v < p.min) return false;
  if (p.max != null && v > p.max) return false;
  return true;
}

function RunGeneratorDialog({
  generator,
  detail,
  backend,
  t,
  onClose,
}: {
  generator: CadGeneratorSummary;
  detail: CadGeneratorDetail | null;
  backend: GeometryBackend | null;
  t: Translate;
  onClose: () => void;
}) {
  const ref = cadGeneratorRef(generator);
  const params = detail?.spec.params ?? [];
  const outputs = detail?.spec.outputs?.length ? detail.spec.outputs : generator.outputs?.length ? generator.outputs : REQUIRED_OUTPUTS;
  const [values, setValues] = useState<Record<string, string>>({});
  const [costOpen, setCostOpen] = useState(false);
  const [launch, setLaunch] = useState<
    | { kind: "idle" }
    | { kind: "launching" }
    | { kind: "running"; invocationId: string }
    | { kind: "done"; run: CadRunStatus }
    | { kind: "failed"; message: string; remedy?: string | null }
  >({ kind: "idle" });
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !costOpen) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, costOpen]);

  // Polling de `status.json` mientras `running` (setState sólo tras cada await).
  const invocationId = launch.kind === "running" ? launch.invocationId : null;
  useEffect(() => {
    if (!invocationId) return;
    let cancelled = false;
    const startedAt = Date.now();
    (async () => {
      while (!cancelled) {
        const s = await getCadRun(invocationId);
        if (cancelled) return;
        setElapsed(Math.round((Date.now() - startedAt) / 1000));
        if (s && s.status !== "running") {
          setLaunch({ kind: "done", run: s });
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [invocationId]);

  const numeric = (p: CadParamSpec): number => {
    const raw = values[p.nombre];
    return raw === undefined || raw === "" ? p.default : Number(raw);
  };
  const invalid = params.filter((p) => !inRange(p, numeric(p)));

  const confirm = async (toleranceMm: number) => {
    setCostOpen(false);
    setLaunch({ kind: "launching" });
    const body = {
      params: Object.fromEntries(params.map((p) => [p.nombre, numeric(p)])),
      outputs,
      tolerance_mm: toleranceMm,
      origin: { kind: "generator", ref },
    };
    const out = await runCadGenerator(generator.name, generator.version, body);
    if ("ok" in out) {
      setLaunch({ kind: "running", invocationId: out.invocation_id });
    } else if ("unavailable" in out) {
      setLaunch({ kind: "failed", message: out.unavailable.reason, remedy: out.unavailable.remedy });
    } else if ("errors" in out) {
      setLaunch({ kind: "failed", message: out.errors.map((e) => e.mensaje).join(" · ") });
    } else {
      setLaunch({ kind: "failed", message: out.error });
    }
  };

  const run = launch.kind === "done" ? launch.run : null;
  const artifacts: CadArtifact[] = run?.artifacts ?? [];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.55)" }}
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cad-run-title"
        className="flex w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-xl p-6"
        style={{ maxHeight: "90vh", background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.10)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 id="cad-run-title" style={headingStyle}>
            {t("cad.home.runTitle", { ref })}
          </h2>
          <Badge tone="dim">{t("cad.home.runLoose")}</Badge>
        </div>

        {launch.kind === "idle" || launch.kind === "launching" ? (
          <>
            <span style={labelStyle}>{t("cad.home.runParams")}</span>
            {params.length === 0 ? (
              <span style={{ ...monoStyle, fontSize: "12px" }}>
                {detail ? t("cad.bindings.noParams") : t("cad.home.runLoadingSpec")}
              </span>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {params.map((p) => {
                  const v = numeric(p);
                  const bad = !inRange(p, v);
                  const range =
                    p.min != null || p.max != null ? `${p.min ?? "−∞"}–${p.max ?? "∞"} ${p.unidad}` : null;
                  return (
                    <label key={p.nombre} className="flex flex-col gap-1">
                      <span style={labelStyle}>
                        {p.nombre} [{p.unidad}]
                        {p.requerido === false ? null : " *"}
                      </span>
                      <input
                        type="number"
                        step="any"
                        value={values[p.nombre] ?? String(p.default)}
                        onChange={(e) => setValues((prev) => ({ ...prev, [p.nombre]: e.target.value }))}
                        style={{ ...inputStyle, border: bad ? "1px solid var(--error)" : inputStyle.border }}
                        aria-invalid={bad}
                      />
                      <span style={{ ...metaStyle, color: bad ? "var(--error)" : "var(--ink-dim)" }}>
                        {bad && range ? t("cad.common.outOfRange", { lo: p.min ?? "−∞", hi: p.max ?? "∞", unit: p.unidad }) : range ?? p.descripcion ?? ""}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <div className="flex items-center gap-2 flex-wrap" style={{ ...monoStyle, fontSize: "12px" }}>
              <span style={labelStyle}>{t("cad.home.runOutputs")}</span>
              {outputs.map((o) => (
                <Badge key={o} tone="dim">
                  {o.toUpperCase()}
                </Badge>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={onClose} className={BUTTON_CLASS} style={ghostStyle}>
                {t("cad.common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => setCostOpen(true)}
                disabled={!detail || invalid.length > 0 || launch.kind === "launching"}
                className={BUTTON_CLASS}
                style={electricStyle}
              >
                <Play size={14} aria-hidden="true" />
                {t("cad.home.runContinue")}
              </button>
            </div>
          </>
        ) : launch.kind === "running" ? (
          <div className="flex items-center gap-3 flex-wrap" style={{ ...monoStyle, fontSize: "13px" }}>
            <span className="animate-pulse">
              <Badge tone="dim">{t("cad.home.runRunning", { t: elapsed })}</Badge>
            </span>
            <span style={{ color: "var(--ink-dim)" }}>{t("cad.home.runLaunched", { id: launch.invocationId })}</span>
          </div>
        ) : launch.kind === "failed" ? (
          <>
            <Notice tone="err">
              {t("cad.home.runFailed", { error: launch.message })}
              {launch.remedy ? (
                <code className="mt-2 block" style={{ whiteSpace: "pre-wrap", userSelect: "text" }}>
                  {launch.remedy}
                </code>
              ) : null}
            </Notice>
            <div className="flex items-center justify-end">
              <button type="button" onClick={onClose} className={BUTTON_CLASS} style={ghostStyle}>
                {t("cad.home.runClose")}
              </button>
            </div>
          </>
        ) : run ? (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              {run.status === "ok" ? (
                <Badge tone="ok">{t("cad.home.runOk")}</Badge>
              ) : run.status === "retained" ? (
                <Badge tone="warn">{t("cad.home.runRetained")}</Badge>
              ) : (
                <Badge tone="err">{t("cad.home.runError")}</Badge>
              )}
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                {t("cad.home.runLaunched", { id: run.invocation_id })}
              </span>
              {run.duration_s != null ? (
                <span style={{ ...monoStyle, fontSize: "12px" }}>{Math.round(run.duration_s)} s</span>
              ) : null}
            </div>
            {run.error ? (
              <Notice tone="err">
                {t("cad.home.runErrorLine", { code: run.error.code ?? "—", message: run.error.message ?? "" })}
              </Notice>
            ) : null}
            {retentionReasonText(run.reason) ? <Notice tone="warn">{retentionReasonText(run.reason)}</Notice> : null}
            <span style={labelStyle}>{t("cad.home.runArtifacts")}</span>
            {artifacts.length === 0 ? (
              <span style={{ ...monoStyle, fontSize: "12px" }}>{t("cad.home.runNoArtifacts")}</span>
            ) : (
              <ul className="flex flex-col gap-1">
                {artifacts.map((a) => {
                  const file = cadArtifactFilename(a.path);
                  return (
                    <li key={a.path} className="flex items-center gap-3 flex-wrap" style={{ ...monoStyle, fontSize: "13px" }}>
                      <Badge tone="dim">{(a.kind ?? "—").toUpperCase()}</Badge>
                      {/* Descarga autenticada (Bearer): un <a href> directo abre un 422. */}
                      <CadDownloadButton
                        url={cadRunArtifactUrl(run.invocation_id, file)}
                        filename={file}
                        style={{
                          ...monoStyle,
                          fontSize: "13px",
                          background: "transparent",
                          border: "none",
                          padding: 0,
                          color: "var(--electric)",
                          borderBottom: "1px dotted var(--electric)",
                        }}
                      >
                        {file}
                      </CadDownloadButton>
                      {a.size_bytes != null ? (
                        <span style={{ color: "var(--ink-dim)" }}>{(a.size_bytes / 1024).toFixed(1)} kB</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex items-center justify-end">
              <button type="button" onClick={onClose} className={BUTTON_CLASS} style={ghostStyle}>
                {t("cad.home.runClose")}
              </button>
            </div>
          </>
        ) : null}
      </div>

      {costOpen ? (
        <GenerateGeometryDialog
          open
          runId=""
          backend={backend}
          isFirstUse={false}
          kind="cad"
          cadContext={{
            generatorRef: ref,
            outputs,
            candidateLabel: t("cad.home.runCandidateLabel"),
            runIdShort: "—",
            exploratoryBody: t("cad.home.runBody"),
          }}
          onConfirm={(tol) => void confirm(tol)}
          onCancel={() => setCostOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default CadHome;
