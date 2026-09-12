"use client";

// PhyModelsView (05-09, generalizado en 08-11 — UI-SPEC §S1) — contenedor
// "Phy Models" del panel lateral.
//
// Primero un SELECTOR con los modelos Phy del registry (GET /api/phy-models/) en
// sus CINCO estados, derivados por el backend y nunca inferidos aquí: la card
// pinta `state`, `reason` y `remedy_command` tal cual llegan (texto React
// escapado — el comando se muestra, jamás se ejecuta). Un modelo no seleccionable
// se atenúa y explica su causa DENTRO de la card; nunca se oculta (RQ-G-3).
// Cualquier id con `api_base` abre la vista genérica `PhyGenericView` (D-134,
// D-135): desde 08-12 no queda ninguna rama por id de modelo en este árbol.
// Botón hermano "Corridas Phy" para el historial unificado (S3, D-136):
// `Reabrir` fija `reopen` y la vista del modelo lo recibe como `initialRunId`.
//
// TEMPORAL (08-14 → se retira en 08-16): con el hash `#phy-legacy` en la URL y
// un modelo con vista legacy (`LEGACY_VIEWS`, único módulo con ids literales),
// se monta la legacy en lugar de la genérica, con un aviso arriba, para que el
// checkpoint 08-15 compare la paridad con ambas en pantalla. Kit único `./ui`.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, History } from "lucide-react";
import type { PhyModelInfo } from "@/lib/phyModels";
import { fetchPhyModelsIndex } from "@/lib/phyModels";
import { Badge, Notice, labelStyle, monoStyle } from "./ui";
import { PhyGenericView } from "./PhyGenericView";
import { PhyRunsHistory } from "./PhyRunsHistory";
import { LEGACY_VIEWS } from "./legacyViews";

interface PhyModelsViewProps {
  active: boolean;
}

type View = "selector" | "model" | "history";

interface ReopenTarget {
  modelId: string;
  runId: string;
}

// ── Toggle TEMPORAL de comparación con las vistas legacy (08-14 → 08-16) ──────
// El hash es estado de vista, no de ruta (export estático). Se lee con
// `useSyncExternalStore` para no escribir estado dentro de un efecto.
const LEGACY_HASH = "#phy-legacy";

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readLegacyToggle(): boolean {
  return typeof window !== "undefined" && window.location.hash === LEGACY_HASH;
}

function useLegacyCompareToggle(): boolean {
  return useSyncExternalStore(subscribeHash, readLegacyToggle, () => false);
}

const HAIRLINE = "1px solid rgba(255,255,255,0.06)";

const ghostButtonStyle: React.CSSProperties = {
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};

const GHOST_CLASS =
  "flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

export function PhyModelsView({ active }: PhyModelsViewProps) {
  const [models, setModels] = useState<PhyModelInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View>("selector");
  /** Modelo con el que se abrió el historial (filtro inicial de S3), si lo hay. */
  const [historyModel, setHistoryModel] = useState<string | null>(null);
  // Corrida a reabrir en la vista del modelo (D-136): la fija `Reabrir` del
  // historial; viaja como `initialRunId` sólo si es del modelo seleccionado.
  const [reopen, setReopen] = useState<ReopenTarget | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const legacyCompare = useLegacyCompareToggle();

  // Carga del índice al activar la vista (una vez); "Reintentar" fuerza otra.
  const loadedRef = useRef(false);
  useEffect(() => {
    if (!active || (loadedRef.current && reloadTick === 0)) return;
    let cancelled = false;
    (async () => {
      const { models: list, error } = await fetchPhyModelsIndex();
      if (cancelled) return;
      // Set el ref tras el fetch NO cancelado (no antes): evita el bug StrictMode
      // de doble-invocación al montar que dejaba la vista en blanco (ver la vista legacy de Phy-CC).
      loadedRef.current = true;
      setLoadError(error);
      setModels(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, reloadTick]);

  const retry = useCallback(() => {
    setModels(null);
    setLoadError(null);
    setReloadTick((t) => t + 1);
  }, []);

  const openHistory = useCallback((modelId: string | null) => {
    setHistoryModel(modelId);
    setView("history");
  }, []);

  const selectedModel =
    selected && models ? models.find((m) => m.id === selected) ?? null : null;

  /** `id → nombre` del índice, para el copy de los slots que nombran otros modelos. */
  const modelNames = useMemo(
    () => Object.fromEntries((models ?? []).map((m) => [m.id, m.nombre])),
    [models],
  );

  const backToSelector = useCallback(() => {
    setSelected(null);
    setReopen(null);
    setView("selector");
  }, []);

  // ── Historial unificado (S3, D-136) ─────────────────────────────────────────
  if (view === "history") {
    return (
      <PhyRunsHistory
        active={active}
        mode="page"
        filterModel={historyModel}
        modelNames={modelNames}
        onReopen={(modelId, runId) => {
          setSelected(modelId);
          setReopen({ modelId, runId });
          setView("model");
        }}
        onBack={() => setView(selectedModel ? "model" : "selector")}
      />
    );
  }

  // ── Vista del modelo seleccionado (sólo con api_base y disponible) ──────────
  if (view === "model" && selectedModel && selectedModel.available && selectedModel.api_base) {
    // TEMPORAL 08-14 → 08-16: comparación de paridad con la vista legacy.
    const Legacy = legacyCompare ? LEGACY_VIEWS[selectedModel.id] : undefined;
    if (Legacy) {
      return (
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={backToSelector} className={GHOST_CLASS} style={ghostButtonStyle}>
              <ArrowLeft size={14} /> Phy Models
            </button>
            <button
              type="button"
              onClick={() => openHistory(selectedModel.id)}
              className={GHOST_CLASS}
              style={ghostButtonStyle}
            >
              <History size={14} /> Corridas Phy
            </button>
          </div>
          <Notice tone="warn">
            Vista legacy (sólo para comparar paridad; se retira al aprobar el checkpoint).
            Quita {LEGACY_HASH} de la URL para volver a la vista genérica.
          </Notice>
          <Legacy active={active} />
        </div>
      );
    }
    // La vista genérica pinta su propia cabecera (← Phy Models · Corridas Phy).
    return (
      <PhyGenericView
        key={selectedModel.id}
        modelId={selectedModel.id}
        modelName={selectedModel.nombre}
        modelDir={selectedModel.dir}
        active={active}
        initialRunId={reopen?.modelId === selectedModel.id ? reopen.runId : undefined}
        modelNames={modelNames}
        onBack={backToSelector}
        onOpenHistory={() => openHistory(selectedModel.id)}
      />
    );
  }

  // ── Selector (S1) ──────────────────────────────────────────────────────────
  const nAvailable = models ? models.filter((m) => m.state === "available").length : 0;

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center gap-3 flex-wrap">
        <h1 style={displayStyle}>Phy Models</h1>
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          modelos físicos de primera parte integrados directo a Studio (D-111)
        </span>
        {models && models.length > 0 ? (
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
            · {nAvailable}/{models.length} disponibles en esta máquina
          </span>
        ) : null}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => openHistory(null)}
          className={GHOST_CLASS}
          style={ghostButtonStyle}
        >
          <History size={14} /> Corridas Phy
        </button>
      </div>

      {models === null ? (
        <span style={{ ...monoStyle, fontSize: "13px" }}>Cargando modelos…</span>
      ) : loadError ? (
        <div className="flex flex-col items-start gap-3">
          <Notice tone="err">No se pudieron cargar los modelos Phy: {loadError}</Notice>
          <button type="button" onClick={retry} className={GHOST_CLASS} style={ghostButtonStyle}>
            Reintentar
          </button>
        </div>
      ) : models.length === 0 ? (
        <div
          className="flex flex-col items-center gap-2 rounded-lg px-6 py-12 text-center"
          style={{ background: "var(--surface-1)", border: HAIRLINE }}
        >
          <span style={headingStyle}>No hay modelos Phy registrados</span>
          <span style={bodyStyle}>
            Verifica que el backend esté activo y que existan manifests en Phy-Models/manifests/.
          </span>
          <button
            type="button"
            onClick={retry}
            className={`${GHOST_CLASS} mt-2`}
            style={ghostButtonStyle}
          >
            Reintentar
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {models.map((m) => (
            <ModelCard
              key={m.id}
              model={m}
              onSelect={() => {
                setSelected(m.id);
                setView("model");
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Card del selector (anatomía S1 en 5 filas) ────────────────────────────────

function ModelCard({ model, onSelect }: { model: PhyModelInfo; onSelect: () => void }) {
  // Seleccionable sólo si el registry lo declara disponible Y tiene flujo API.
  const selectable = model.state === "available" && model.available && model.api_base != null;

  return (
    <button
      type="button"
      onClick={selectable ? onSelect : undefined}
      aria-disabled={!selectable}
      className={`flex flex-col items-start gap-3 rounded-lg p-5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
        selectable ? "cursor-pointer" : "cursor-not-allowed opacity-60"
      }`}
      style={{ background: "var(--surface-1)", border: HAIRLINE }}
      onMouseEnter={(e) => {
        if (selectable) e.currentTarget.style.borderColor = "var(--electric)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = "rgba(255,255,255,0.06)";
      }}
    >
      {/* 1 · nombre + badge de estado */}
      <div className="flex w-full items-center justify-between gap-2 flex-wrap">
        <span style={headingStyle}>{model.nombre}</span>
        <span className="flex items-center gap-2 flex-wrap">
          <StateBadge model={model} />
        </span>
      </div>

      {/* 2 · eyebrow de dominio */}
      <span style={{ ...labelStyle, color: "var(--electric)" }}>{model.domain || "—"}</span>

      {/* 3 · descripción */}
      <p className="line-clamp-2" style={bodyStyle}>
        {model.descripcion || "Sin descripción."}
      </p>

      {/* 4 · metadatos */}
      <span
        className="flex flex-wrap gap-x-2"
        style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}
      >
        <span>CLI: {model.cli || "—"}</span>
        <span>·</span>
        <span>fidelidades: {model.fidelities?.length ? model.fidelities.join("/") : "—"}</span>
        <span>·</span>
        <span>geometría: {model.has_geometry ? "sí" : "no"}</span>
      </span>

      {/* 5 · causa + remedio, DENTRO de la card */}
      <StateNotice model={model} />
    </button>
  );
}

/** Badge(s) de estado — mapa EXACTO del UI-SPEC §S1. */
function StateBadge({ model }: { model: PhyModelInfo }) {
  switch (model.state) {
    case "available":
      return (
        <>
          <Badge tone="ok">disponible</Badge>
          {!model.has_geometry ? <Badge tone="warn">sin geometría</Badge> : null}
        </>
      );
    case "source_missing":
      return <Badge tone="err">fuente ausente</Badge>;
    case "no_api":
      return <Badge tone="warn">sin flujo en Studio todavía</Badge>;
    case "dependency_missing":
      return <Badge tone="warn">dependencia ausente</Badge>;
    default:
      // Un estado que esta versión no conoce se declara con su nombre literal.
      return <Badge tone="dim">{String(model.state)}</Badge>;
  }
}

/** Causa y comando de remedio (texto del backend, escapado) junto a lo que explican. */
function StateNotice({ model }: { model: PhyModelInfo }) {
  switch (model.state) {
    case "available":
      if (model.has_geometry) return null;
      return (
        <Notice tone="warn">
          Este modelo corre completo sin generar STL. La causa exacta está en la etapa
          Geometría.
        </Notice>
      );
    case "source_missing":
      if (model.remedy_command) {
        return (
          <Notice tone="err">
            La fuente portada de {model.nombre} no está en esta máquina. Clónala una vez:
            <RemedyCommand command={model.remedy_command} />
          </Notice>
        );
      }
      return (
        <Notice tone="err">
          {trimPeriod(model.reason) || `La fuente portada de ${model.nombre} no está disponible`}.
          El modelo queda registrado para que su ausencia sea explícita, no para ocultarla.
        </Notice>
      );
    case "no_api":
      return <Notice tone="warn">Registrado por su manifest; su servicio aún no está integrado.</Notice>;
    case "dependency_missing":
      return (
        <Notice tone="warn">
          {model.reason || `${model.nombre} necesita una dependencia que no está en el entorno del backend.`}{" "}
          Instálalo una vez:
          {model.remedy_command ? <RemedyCommand command={model.remedy_command} /> : null}
        </Notice>
      );
    default:
      return model.reason ? <Notice tone="warn">{model.reason}</Notice> : null;
  }
}

/** Comando de remedio en bloque mono seleccionable: se copia a mano, nunca se ejecuta. */
function RemedyCommand({ command }: { command: string }) {
  return (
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
      onClick={(e) => e.stopPropagation()}
    >
      {command}
    </code>
  );
}

function trimPeriod(text: string | null | undefined): string {
  return (text ?? "").trim().replace(/\.+$/, "");
}

// ── Roles tipográficos del UI-SPEC (Display 24 · Heading 18 · Body 14) ────────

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

export default PhyModelsView;
