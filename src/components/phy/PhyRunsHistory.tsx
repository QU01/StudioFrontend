"use client";

// PhyRunsHistory (08-14, UI-SPEC §S3 — D-136, PHYF-7) — historial unificado
// "Corridas Phy": TODAS las corridas de los modelos Phy de esta máquina
// (`GET /api/phy-models/runs`), con filtro por modelo (chips con contador),
// fila `{Modelo} · {resumen} · {estado} · fidelidad X→Y · {coste} · {fecha}`,
// acción `Reabrir` y, SÓLO en modo selector (`mode="picker"`, desde un slot
// `sibling_run`), `Usar como corrida hermana` (D-144).
//
// Reglas duras:
//   - Tolerancia a corridas legacy: todo campo ausente se pinta `—` en
//     `--ink-dim`; jamás `undefined`/`null` ni una fila que desaparece.
//   - Sin acciones destructivas (no hay borrado de corridas — UI-SPEC A8).
//   - Cero ramas por id de modelo (V1): los nombres vienen del backend.
//   - Cuatro estados obligatorios: cargando (skeleton 5 filas), vacío global,
//     vacío por filtro y error + `Reintentar`.
//   - Todo texto del backend (`spec_summary`, `model_name`) es texto React
//     escapado (T-08-51).

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { PhyRunRow } from "@/lib/phyModels";
import { fetchAllPhyRuns } from "@/lib/phyModels";
import { Badge, Notice, monoStyle } from "./ui";
import { BUTTON_CLASS, fmtDuration, ghostButtonStyle } from "./stages/common";
import { RUN_STATUS } from "./stages/RunStage";

export type PhyRunsHistoryMode = "page" | "picker";

export interface PhyRunsHistoryProps {
  active: boolean;
  /** `page`: vista hermana del selector. `picker`: selector inline de un slot `sibling_run`. */
  mode?: PhyRunsHistoryMode;
  /** Filtro inicial por `model_id` (el chip activo); `null`/ausente = `todos`. */
  filterModel?: string | null;
  /** Modo picker: sólo corridas de estos modelos (los que el schema declara compatibles). */
  compatibleModels?: string[];
  /** Nombres de modelo del índice, para el copy del filtro cuando un modelo no tiene corridas. */
  modelNames?: Record<string, string>;
  onReopen?: (modelId: string, runId: string) => void;
  onUseAsSibling?: (row: PhyRunRow) => void;
  onBack?: () => void;
  /** Copy del estado vacío global (el slot `sibling_run` pone el suyo). */
  emptyMessage?: ReactNode;
}

const ALL = "todos";
const ROW_BORDER = "1px solid rgba(255,255,255,0.05)";

export function PhyRunsHistory({
  active,
  mode = "page",
  filterModel,
  compatibleModels,
  modelNames,
  onReopen,
  onUseAsSibling,
  onBack,
  emptyMessage,
}: PhyRunsHistoryProps) {
  const [rows, setRows] = useState<PhyRunRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [filter, setFilter] = useState<string>(filterModel ?? ALL);

  // Carga de TODAS las corridas (el filtro es client-side para poder pintar el
  // contador de cada chip). `Reintentar` fuerza otra carga.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      const { runs, error } = await fetchAllPhyRuns();
      if (cancelled) return;
      setLoadError(error);
      setRows(error ? [] : runs);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, reloadTick]);

  const retry = useCallback(() => {
    setRows(null);
    setLoadError(null);
    setReloadTick((t) => t + 1);
  }, []);

  // Universo de filas de esta instancia: en modo picker sólo los modelos
  // compatibles y sólo corridas terminadas (una corrida hermana se toma de un
  // resultado, igual que la CLI). Orden por fecha desc, defensivo.
  const universe = useMemo(() => {
    const list = rows ?? [];
    const scoped =
      mode === "picker"
        ? list.filter(
            (r) =>
              (!compatibleModels || compatibleModels.includes(r.model_id)) && r.status === "done",
          )
        : list;
    return [...scoped].sort((a, b) => timeOf(b.created_at) - timeOf(a.created_at));
  }, [rows, mode, compatibleModels]);

  // Chips: `todos` + un chip por modelo CON corridas, con su contador.
  const chips = useMemo(() => {
    const counts = new Map<string, { name: string; n: number }>();
    for (const r of universe) {
      const cur = counts.get(r.model_id);
      if (cur) cur.n += 1;
      else counts.set(r.model_id, { name: r.model_name || r.model_id, n: 1 });
    }
    return [...counts.entries()]
      .map(([id, { name, n }]) => ({ id, name, n }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [universe]);

  const visible = filter === ALL ? universe : universe.filter((r) => r.model_id === filter);
  const filterName =
    filter === ALL
      ? null
      : (chips.find((c) => c.id === filter)?.name ?? modelNames?.[filter] ?? filter);

  const isPage = mode === "page";

  return (
    <div className={isPage ? "flex flex-col gap-6 p-6" : "flex flex-col gap-3"}>
      {isPage ? (
        <>
          {onBack ? (
            <div className="flex items-center gap-3 flex-wrap">
              <button type="button" onClick={onBack} className={GHOST_CLASS} style={ghostButtonStyle}>
                <ArrowLeft size={14} /> Phy Models
              </button>
            </div>
          ) : null}
          <div className="flex items-center gap-3 flex-wrap">
            <h1 style={displayStyle}>Corridas Phy</h1>
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
              todas las corridas de los modelos Phy de esta máquina
            </span>
          </div>
        </>
      ) : null}

      {/* Filtro por modelo (sólo si hay corridas de más de un modelo o hay filtro activo) */}
      {rows !== null && !loadError && (chips.length > 1 || filter !== ALL) ? (
        <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="filtro por modelo">
          <FilterChip active={filter === ALL} onClick={() => setFilter(ALL)}>
            {ALL} · {universe.length}
          </FilterChip>
          {chips.map((c) => (
            <FilterChip key={c.id} active={filter === c.id} onClick={() => setFilter(c.id)}>
              {c.name} · {c.n}
            </FilterChip>
          ))}
        </div>
      ) : null}

      {rows === null ? (
        <SkeletonRows />
      ) : loadError ? (
        <div className="flex flex-col items-start gap-3">
          <Notice tone="err">No se pudieron cargar las corridas Phy: {loadError}</Notice>
          <button type="button" onClick={retry} className={GHOST_CLASS} style={ghostButtonStyle}>
            Reintentar
          </button>
        </div>
      ) : universe.length === 0 ? (
        <EmptyState>
          {emptyMessage ?? (
            <>
              <span style={headingStyle}>Sin corridas Phy todavía</span>
              <span style={bodyStyle}>
                Elige un modelo en Phy Models, completa su spec y pulsa Diseñar. Cada corrida
                queda aquí con su coste y su fidelidad alcanzada.
              </span>
            </>
          )}
        </EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState>
          <span style={bodyStyle}>
            Sin corridas de {filterName} todavía. Quita el filtro para ver las de los demás
            modelos.
          </span>
          <button
            type="button"
            onClick={() => setFilter(ALL)}
            className={`${GHOST_CLASS} mt-2`}
            style={ghostButtonStyle}
          >
            Quitar el filtro
          </button>
        </EmptyState>
      ) : (
        <div
          className="max-h-[60vh] overflow-y-auto rounded-lg"
          style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
        >
          {visible.map((r) => (
            <RunRow
              key={`${r.model_id}/${r.run_id}`}
              row={r}
              mode={mode}
              onReopen={onReopen}
              onUseAsSibling={onUseAsSibling}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Fila ──────────────────────────────────────────────────────────────────────

function RunRow({
  row,
  mode,
  onReopen,
  onUseAsSibling,
}: {
  row: PhyRunRow;
  mode: PhyRunsHistoryMode;
  onReopen?: (modelId: string, runId: string) => void;
  onUseAsSibling?: (row: PhyRunRow) => void;
}) {
  const status = row.status ? RUN_STATUS[String(row.status)] : undefined;
  return (
    <div
      className="flex items-center gap-3 flex-wrap transition-colors"
      style={{ padding: "12px", borderBottom: ROW_BORDER }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = "var(--surface-2)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = "transparent";
      }}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {/* Modelo · resumen · estado */}
        <div className="flex items-center gap-2 flex-wrap">
          <span style={{ ...monoStyle, color: "var(--ink-primary)" }}>
            {row.model_name || row.model_id || <Dash />}
          </span>
          <span style={{ ...monoStyle, color: "var(--ink-dim)" }}>·</span>
          <span className="truncate" style={monoStyle} title={row.spec_summary ?? undefined}>
            {row.spec_summary ? row.spec_summary : <Dash />}
          </span>
          {status ? (
            <Badge tone={status.tone}>{status.label}</Badge>
          ) : row.status ? (
            <Badge tone="dim">{String(row.status)}</Badge>
          ) : (
            <Badge tone="dim">—</Badge>
          )}
        </div>
        {/* fidelidad X→Y · coste · fecha · run id */}
        <div
          className="flex items-center gap-2 flex-wrap"
          style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}
        >
          <span>
            fidelidad {row.fidelity_requested ?? "—"}→{row.fidelity_reached ?? "—"}
          </span>
          <span>·</span>
          <span>{row.cost_s != null && Number.isFinite(row.cost_s) ? fmtDuration(row.cost_s) : "—"}</span>
          <span>·</span>
          <span title={row.created_at ?? undefined}>{fmtRelativeDate(row.created_at)}</span>
          <span>·</span>
          <span
            className="select-text"
            style={{
              color: "var(--electric)",
              borderBottom: "1px dotted var(--electric)",
            }}
          >
            run {row.run_id}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        {onReopen ? (
          <button
            type="button"
            onClick={() => onReopen(row.model_id, row.run_id)}
            className={GHOST_CLASS}
            style={ghostButtonStyle}
          >
            Reabrir
          </button>
        ) : null}
        {mode === "picker" && onUseAsSibling ? (
          <button
            type="button"
            onClick={() => onUseAsSibling(row)}
            className={GHOST_CLASS}
            style={{ ...ghostButtonStyle, color: "var(--ink-primary)" }}
          >
            Usar como corrida hermana
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Dash() {
  return <span style={{ color: "var(--ink-dim)" }}>—</span>;
}

// ── Chips de filtro (`aria-pressed`; borde electric en el activo) ─────────────

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="rounded-lg px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
      style={{
        ...monoStyle,
        fontSize: "12px",
        color: active ? "var(--ink-primary)" : "var(--ink-muted)",
        background: active ? "var(--surface-2)" : "transparent",
        border: `1px solid ${active ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

// ── Estados ───────────────────────────────────────────────────────────────────

function SkeletonRows() {
  return (
    <div
      className="flex flex-col rounded-lg"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
      aria-busy="true"
      aria-label="cargando corridas"
    >
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex flex-col gap-2" style={{ padding: "12px", borderBottom: ROW_BORDER }}>
          <div
            className="h-3 w-2/3 rounded animate-pulse"
            style={{ background: "var(--surface-3)" }}
          />
          <div
            className="h-3 w-1/3 rounded animate-pulse"
            style={{ background: "var(--surface-3)" }}
          />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex flex-col items-center gap-2 rounded-lg px-6 text-center"
      style={{
        paddingTop: "48px",
        paddingBottom: "48px",
        background: "var(--surface-1)",
        border: "1px solid rgba(255,255,255,0.06)",
      }}
    >
      {children}
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function timeOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/** Fecha relativa: `hace 3 min` · `hace 3 h` · `ayer` · `hace 4 días` · fecha corta. `—` si falta. */
export function fmtRelativeDate(iso: string | null | undefined, now: number = Date.now()): string {
  const t = timeOf(iso);
  if (!t) return "—";
  const diffMin = Math.round((now - t) / 60_000);
  if (diffMin < 1) return "ahora";
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `hace ${diffH} h`;
  const diffD = Math.round(diffH / 24);
  if (diffD === 1) return "ayer";
  if (diffD < 7) return `hace ${diffD} días`;
  return new Date(t).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
}

const GHOST_CLASS = `flex items-center gap-2 ${BUTTON_CLASS}`;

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

export default PhyRunsHistory;
