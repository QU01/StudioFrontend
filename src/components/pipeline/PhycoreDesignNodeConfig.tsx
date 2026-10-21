"use client";

// @pipeline-ui-gate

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
// D-230 (11.5-36): todo el copy sale de `useT` bajo `pipeline.nodeConfig.phycore.*`;
// los identificadores (nsga2, psl, n_init, seed) no se traducen.

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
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

/** Topes del backend (_PHYCORE_NODE_CAPS, T-08-90): el panel los espeja como `max`. */
const CAPS = { n_init: 512, rounds: 20, batch_size: 64, pop: 256, generations: 200 } as const;
/** Defaults del backend (_PHYCORE_NODE_DEFAULTS) + los del plan para pop/generations/seed. */
const DEFAULTS = { n_init: 24, rounds: 2, batch_size: 8, pop: 32, generations: 12, seed: 71 } as const;

const SEARCH_OPTIONS: Array<{ id: PhycoreSearch; helperKey: string; research?: boolean }> = [
  { id: "nsga2", helperKey: "pipeline.nodeConfig.phycore.searchNsga2Helper" },
  { id: "psl", helperKey: "pipeline.nodeConfig.phycore.searchPslHelper", research: true },
];

// Alias Tailwind del @theme (bg-surface-2, border-*) y tokens de color: cero hex.
const controlClass =
  "w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-md px-2.5 py-2 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)] transition-colors";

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
  const t = useT();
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
        <label style={labelStyle}>{key}</label>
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
        className="rounded-lg px-3 py-2"
        style={
          ref
            ? { background: "color-mix(in oklch, var(--electric) 8%, transparent)", border: "1px solid color-mix(in oklch, var(--electric) 25%, transparent)" }
            : { background: "color-mix(in oklch, var(--warning) 8%, transparent)", border: "1px solid color-mix(in oklch, var(--warning) 30%, transparent)" }
        }
      >
        {ref ? (
          <div className="flex flex-col gap-0.5">
            <span className="text-[12px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--electric)" }}>
              {ref}
            </span>
            {selectedEntry?.phy_adapter && (
              <span className="text-[12px] text-[var(--ink-dim)]">
                {t("pipeline.nodeConfig.phycore.phyModelNote", { name: selectedEntry.phy_model_name ?? selectedEntry.phy_adapter })}
              </span>
            )}
          </div>
        ) : (
          <span className="text-[12px]" style={{ color: "var(--warning)" }}>
            {t("pipeline.nodeConfig.phycore.noRef")}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-[12px] text-[var(--ink-dim)] py-2">
          <Loader2 size={14} className="animate-spin" /> {t("pipeline.nodeConfig.phycore.loading")}
        </div>
      ) : groups.length === 0 ? (
        <p className="text-[12px] py-2" style={{ color: "var(--warning)" }}>
          {t("pipeline.nodeConfig.phycore.empty")}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <label style={labelStyle}>{t("pipeline.nodeConfig.phycore.model")}</label>
            <select className={controlClass} value={selName} onChange={(e) => handleNameChange(e.target.value)}>
              <option value="">{t("pipeline.nodeConfig.phycore.selectModel")}</option>
              {groups.map((g) => (
                <option key={g.name} value={g.name}>{g.name} · {g.dominio}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label style={labelStyle}>{t("pipeline.nodeConfig.phycore.version")}</label>
            <select
              className={controlClass}
              value={selVersion}
              onChange={(e) => handleVersionChange(e.target.value)}
              disabled={!selName}
            >
              <option value="">{t("pipeline.nodeConfig.phycore.selectVersion")}</option>
              {versions.map((v) => (
                <option key={v.version} value={v.version}>{v.version}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {/* Búsqueda: dos chips; psl con badge «investigación» y deshabilitada sin torch. */}
      <div className="flex flex-col gap-1">
        <label style={labelStyle}>{t("pipeline.nodeConfig.phycore.search")}</label>
        <div role="radiogroup" aria-label={t("pipeline.nodeConfig.phycore.searchAria")} className="grid grid-cols-2 gap-2">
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
                    ? { background: "color-mix(in oklch, var(--electric) 10%, transparent)", borderColor: "color-mix(in oklch, var(--electric) 45%, transparent)" }
                    : { background: "rgba(255,255,255,0.03)", borderColor: "rgba(255,255,255,0.10)" }
                }
              >
                <span className="flex items-center gap-1.5">
                  <span className="text-[12px] text-[var(--ink-primary)]" style={{ fontFamily: "var(--quasar-font-mono)" }}>
                    {opt.id}
                  </span>
                  {opt.research && (
                    <span
                      className="text-[12px] uppercase tracking-wider rounded px-1 py-px"
                      style={{ color: "var(--warning)", border: "1px solid var(--warning)" }}
                    >
                      {t("pipeline.nodeConfig.phycore.research")}
                    </span>
                  )}
                </span>
                <span className="text-[12px] text-[var(--ink-muted)]">{t(opt.helperKey)}</span>
              </button>
            );
          })}
        </div>
        {!pslAvailable && (
          <div
            className="text-[12px] rounded px-2 py-2"
            style={{ background: "color-mix(in oklch, var(--warning) 8%, transparent)", border: "1px solid color-mix(in oklch, var(--warning) 30%, transparent)", color: "var(--warning)" }}
          >
            {t("pipeline.nodeConfig.phycore.pslNeedsTorch")}
          </div>
        )}
      </div>

      {/* Fidelidad: niveles de la escalera del spec elegido (nombre; el backend lo resuelve a índice). */}
      <div className="flex flex-col gap-1">
        <label style={labelStyle}>{t("pipeline.nodeConfig.phycore.fidelity")}</label>
        <select
          className={controlClass}
          value={String(params.fidelity ?? "")}
          onChange={(e) => set("fidelity", e.target.value || null)}
          disabled={!ref}
        >
          <option value="">{t("pipeline.nodeConfig.phycore.level0")}</option>
          {ladder.map((lvl, idx) => (
            <option key={lvl.nombre} value={lvl.nombre}>
              {idx} · {lvl.nombre} · {lvl.costo}
            </option>
          ))}
        </select>
      </div>

      {/* Presupuesto: topes del backend como max; pop/generations vacíos → derivados. */}
      <div className="flex flex-col gap-1">
        <label style={labelStyle}>{t("pipeline.nodeConfig.phycore.budget")}</label>
        <div className="grid grid-cols-3 gap-2">
          {budgetField("n_init")}
          {budgetField("rounds")}
          {budgetField("batch_size")}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {budgetField("pop", t("pipeline.nodeConfig.phycore.derived"))}
          {budgetField("generations", t("pipeline.nodeConfig.phycore.derived"))}
          <div className="flex flex-col gap-1">
            <label style={labelStyle}>{t("pipeline.nodeConfig.phycore.seed")}</label>
            <input
              type="number"
              step={1}
              className={controlClass}
              value={Number(params.seed ?? DEFAULTS.seed)}
              onChange={(e) => set("seed", Math.floor(Number(e.target.value) || 0))}
            />
          </div>
        </div>
        <p className="text-[12px] text-[var(--ink-dim)]">
          {t("pipeline.nodeConfig.phycore.budgetCaps", {
            nInit: CAPS.n_init,
            rounds: CAPS.rounds,
            batchSize: CAPS.batch_size,
            pop: CAPS.pop,
            generations: CAPS.generations,
          })}
        </p>
      </div>
    </div>
  );
}
