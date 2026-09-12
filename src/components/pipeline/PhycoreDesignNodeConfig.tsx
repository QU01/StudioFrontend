"use client";

// Config del nodo "Diseño phycore" (phycoreDesign, D-138 #3 / PHYF-9, plan 08-32).
//
// Panel inline del inspector (mismo mecanismo que DomainModelNodeConfig): picker
// del registro nombre → versión que escribe params.ref = "nombre@versión", más la
// búsqueda (nsga2 | psl), la fidelidad de la escalera del modelo elegido y el
// presupuesto (n_init / rounds / batch_size / pop / generations / seed) con los
// topes del backend (_PHYCORE_NODE_CAPS, T-08-90) como `max`.
//
// Desviación declarada en 08-27 (UI-SPEC §S5): el modelo entra por params.ref y no
// por un puerto DomainModel (ningún nodo del canvas lo emite). Sin ref el panel
// muestra «Selecciona un Modelo de Dominio en el panel del nodo» en --warning.
//
// El picker SOLO escribe refs del listado del registro (T-08-94): jamás construye
// un ref arbitrario; el backend re-valida con parse_ref.
//
// Disponibilidad de torch (T-08-115): NUNCA se asume. Igual que S4.1 (08-28) se
// consulta GET /api/system/physics-capabilities y se usa `core.available` como
// proxy (CoreTorchBackend importa torch). Sin torch, psl queda deshabilitada con
// el helper EXACTO que devuelve el backend al rechazarla:
// «Instala torch para habilitar la búsqueda PSL».
//
// Convención de texto: el directorio pipeline/ hardcodea español (no usa useT);
// se sigue esa convención (ver DomainModelNodeConfig / PhysicsNodeConfig).

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  listDomainModels,
  getDomainModelVersion,
  type DomainModelGroup,
  type FidelityLevel,
} from "@/lib/domainModels";
import { getPhysicsCapabilities, findBackend } from "@/lib/physicsCapabilities";

interface Props {
  params: Record<string, unknown>;
  onChange: (p: Record<string, unknown>) => void;
}

type PhycoreSearch = "nsga2" | "psl";

/** Helper literal del backend (pipeline_service, 08-27) y de S4.1 (08-28). */
const PSL_NEEDS_TORCH = "Instala torch para habilitar la búsqueda PSL";
/** Copy del nodo sin modelo (desviación declarada en 08-27 del UI-SPEC §S5). */
const NO_REF_HINT = "Selecciona un Modelo de Dominio en el panel del nodo";

/** Topes del backend (_PHYCORE_NODE_CAPS, T-08-90): el panel los espeja como `max`. */
const CAPS = { n_init: 512, rounds: 20, batch_size: 64, pop: 256, generations: 200 } as const;
/** Defaults del backend (_PHYCORE_NODE_DEFAULTS) + los del plan para pop/generations/seed. */
const DEFAULTS = { n_init: 24, rounds: 2, batch_size: 8, pop: 32, generations: 12, seed: 71 } as const;

const SEARCH_OPTIONS: Array<{ id: PhycoreSearch; label: string; helper: string; research?: boolean }> = [
  { id: "nsga2", label: "NSGA-II", helper: "motor de la familia Phy" },
  { id: "psl", label: "PSL", helper: "Pareto Set Learning (exige torch)", research: true },
];

const fieldLabel = "text-[11px] text-white/40 uppercase tracking-wider font-bold";
// Cero hex (RQ-G-5): alias Tailwind del @theme (bg-surface-2, border-magenta) en vez
// de los literales que aún arrastra DomainModelNodeConfig.
const controlClass =
  "w-full bg-surface-2 border border-white/10 rounded-md px-2.5 py-1.5 text-[13px] text-white/80 focus:outline-none focus:border-magenta transition-colors";

/** Parsea "nombre@versión" → { name, version }; tolerante a ref vacío. */
function parseRef(ref: string): { name: string; version: string } {
  const at = ref.lastIndexOf("@");
  if (at <= 0) return { name: ref, version: "" };
  return { name: ref.slice(0, at), version: ref.slice(at + 1) };
}

/** Entero acotado en [1, cap] o null si el campo está vacío (el backend deriva). */
function clampInt(raw: string, cap: number, fallback: number | null): number | null {
  if (raw.trim() === "") return fallback;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(cap, Math.max(1, n));
}

export function PhycoreDesignNodeConfig({ params, onChange }: Props) {
  const ref = String(params.ref ?? "");
  const { name: selName, version: selVersion } = useMemo(() => parseRef(ref), [ref]);
  const search: PhycoreSearch = params.search === "psl" ? "psl" : "nsga2";

  const [groups, setGroups] = useState<DomainModelGroup[]>([]);
  const [loading, setLoading] = useState(true);
  // Escalera de fidelidad de la versión elegida (para el select de fidelity).
  const [ladder, setLadder] = useState<FidelityLevel[]>([]);
  // Proxy de torch: core.available del probe de capacidades (misma señal que 08-28).
  const [pslAvailable, setPslAvailable] = useState(true);

  const set = (key: string, value: unknown) => onChange({ ...params, [key]: value });

  // Cargar el registro agrupado por nombre al montar.
  useEffect(() => {
    let alive = true;
    listDomainModels()
      .then((gs) => { if (alive) setGroups(gs); })
      .catch(() => { if (alive) setGroups([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  // Disponibilidad de torch: sólo la dice el backend.
  useEffect(() => {
    let alive = true;
    getPhysicsCapabilities()
      .then((caps) => { if (alive) setPslAvailable(findBackend(caps, "core")?.available ?? false); })
      .catch(() => { if (alive) setPslAvailable(false); });
    return () => { alive = false; };
  }, []);

  // Al tener nombre+versión, traer la escalera de fidelidad de esa versión.
  useEffect(() => {
    let alive = true;
    if (!selName || !selVersion) {
      Promise.resolve().then(() => { if (alive) setLadder([]); });
      return () => { alive = false; };
    }
    getDomainModelVersion(selName, selVersion)
      .then((detail) => { if (alive) setLadder(detail?.spec?.fidelity_ladder ?? []); })
      .catch(() => { if (alive) setLadder([]); });
    return () => { alive = false; };
  }, [selName, selVersion]);

  const currentGroup = groups.find((g) => g.name === selName);
  const versions = currentGroup?.versions ?? [];
  const selectedEntry = versions.find((v) => v.version === selVersion);

  // Cambiar de nombre: seleccionar la versión más reciente por default (o vaciar).
  const handleNameChange = (name: string) => {
    if (!name) { onChange({ ...params, ref: "", fidelity: null }); return; }
    const group = groups.find((g) => g.name === name);
    const latest = group?.versions[group.versions.length - 1]?.version ?? "";
    onChange({ ...params, ref: latest ? `${name}@${latest}` : "", fidelity: null });
  };

  const handleVersionChange = (version: string) => {
    if (!selName || !version) { onChange({ ...params, ref: selName, fidelity: null }); return; }
    onChange({ ...params, ref: `${selName}@${version}`, fidelity: null });
  };

  const handleSearch = (id: PhycoreSearch) => {
    if (id === "psl" && !pslAvailable) return;
    set("search", id);
  };

  const budgetField = (
    key: "n_init" | "rounds" | "batch_size" | "pop" | "generations",
    placeholder?: string,
  ) => {
    const raw = params[key];
    const value = typeof raw === "number" && Number.isFinite(raw) ? raw : "";
    const fallback = key === "pop" || key === "generations" ? null : DEFAULTS[key];
    return (
      <div className="flex flex-col gap-1" key={key}>
        <label className={fieldLabel}>{key}</label>
        <input
          type="number"
          min={1}
          max={CAPS[key]}
          step={1}
          placeholder={placeholder}
          className={controlClass}
          value={value}
          onChange={(e) => set(key, clampInt(e.target.value, CAPS[key], fallback))}
        />
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Estado del ref: preview {nombre}@{versión} mono, o aviso warning sin modelo. */}
      <div
        className="rounded-lg px-3 py-2.5"
        style={
          ref
            ? { background: "rgba(226,62,192,0.08)", border: "1px solid rgba(226,62,192,0.25)" }
            : { background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.30)" }
        }
      >
        {ref ? (
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--magenta)" }}>
              {ref}
            </span>
            {selectedEntry?.phy_adapter && (
              <span className="text-[11px] text-white/40">
                Modelo Phy · {selectedEntry.phy_model_name ?? selectedEntry.phy_adapter} — su física vive en el CLI portado
              </span>
            )}
          </div>
        ) : (
          <span className="text-[12px]" style={{ color: "var(--warning)" }}>
            {NO_REF_HINT}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-[12px] text-white/40 py-2">
          <Loader2 size={14} className="animate-spin" /> Cargando registro…
        </div>
      ) : groups.length === 0 ? (
        <p className="text-[12px] text-yellow-400/70 py-2">
          No hay Modelos de Dominio en el registro. Instancia la plantilla de turbomáquinas
          desde Plantillas o crea uno en Modelos de Dominio.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <label className={fieldLabel}>Modelo de Dominio</label>
            <select className={controlClass} value={selName} onChange={(e) => handleNameChange(e.target.value)}>
              <option value="">— selecciona un modelo —</option>
              {groups.map((g) => (
                <option key={g.name} value={g.name}>{g.name} · {g.dominio}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className={fieldLabel}>Versión</label>
            <select
              className={controlClass}
              value={selVersion}
              onChange={(e) => handleVersionChange(e.target.value)}
              disabled={!selName}
            >
              <option value="">— selecciona versión —</option>
              {versions.map((v) => (
                <option key={v.version} value={v.version}>{v.version}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {/* Búsqueda: dos chips; psl con badge «investigación» y deshabilitada sin torch. */}
      <div className="flex flex-col gap-1.5">
        <label className={fieldLabel}>Búsqueda</label>
        <div role="radiogroup" aria-label="Búsqueda de phycore" className="grid grid-cols-2 gap-2">
          {SEARCH_OPTIONS.map((opt) => {
            const disabled = opt.id === "psl" && !pslAvailable;
            const active = search === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-disabled={disabled}
                disabled={disabled}
                onClick={() => handleSearch(opt.id)}
                className={`flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors ${
                  disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                }`}
                style={
                  active
                    ? { background: "rgba(226,62,192,0.10)", borderColor: "rgba(226,62,192,0.45)" }
                    : { background: "rgba(255,255,255,0.03)", borderColor: "rgba(255,255,255,0.10)" }
                }
              >
                <span className="flex items-center gap-1.5">
                  <span className="text-[13px] text-white/85" style={{ fontFamily: "var(--quasar-font-mono)" }}>
                    {opt.id}
                  </span>
                  {opt.research && (
                    <span
                      className="text-[10px] uppercase tracking-wider rounded px-1 py-px"
                      style={{ color: "var(--warning)", border: "1px solid var(--warning)" }}
                    >
                      investigación
                    </span>
                  )}
                </span>
                <span className="text-[11px] text-white/45">{opt.label} · {opt.helper}</span>
              </button>
            );
          })}
        </div>
        {!pslAvailable && (
          <div
            className="text-[11px] rounded px-2 py-1.5"
            style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.30)", color: "var(--warning)" }}
          >
            {PSL_NEEDS_TORCH}
          </div>
        )}
      </div>

      {/* Fidelidad: niveles de la escalera del spec elegido (nombre; el backend lo resuelve a índice). */}
      <div className="flex flex-col gap-1">
        <label className={fieldLabel}>Fidelidad</label>
        <select
          className={controlClass}
          value={String(params.fidelity ?? "")}
          onChange={(e) => set("fidelity", e.target.value || null)}
          disabled={!ref}
        >
          <option value="">Nivel 0 (más barato)</option>
          {ladder.map((lvl, idx) => (
            <option key={lvl.nombre} value={lvl.nombre}>
              {idx} · {lvl.nombre} · {lvl.costo}
            </option>
          ))}
        </select>
      </div>

      {/* Presupuesto: topes del backend como max; pop/generations vacíos → derivados. */}
      <div className="flex flex-col gap-1.5">
        <label className={fieldLabel}>Presupuesto</label>
        <div className="grid grid-cols-3 gap-2">
          {budgetField("n_init")}
          {budgetField("rounds")}
          {budgetField("batch_size")}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {budgetField("pop", "derivado")}
          {budgetField("generations", "derivado")}
          <div className="flex flex-col gap-1">
            <label className={fieldLabel}>seed</label>
            <input
              type="number"
              step={1}
              className={controlClass}
              value={Number(params.seed ?? DEFAULTS.seed)}
              onChange={(e) => set("seed", Math.floor(Number(e.target.value) || 0))}
            />
          </div>
        </div>
        <p className="text-[11px] text-white/35">
          Topes del backend: n_init ≤ {CAPS.n_init} · rounds ≤ {CAPS.rounds} · batch_size ≤ {CAPS.batch_size} · pop ≤ {CAPS.pop} · generations ≤ {CAPS.generations}.
          pop/generations vacíos se derivan del presupuesto. Resultado: «candidato preliminar».
        </p>
      </div>
    </div>
  );
}
