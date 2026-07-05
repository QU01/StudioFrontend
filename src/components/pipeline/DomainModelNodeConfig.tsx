"use client";

// Config del nodo "Modelo de Dominio" (domainModel, D-55/D-47, plan 02-08).
//
// Panel inline del inspector (mismo mecanismo que el resto de kinds en
// ConfigPanel): picker del registro nombre → versión que escribe
// params.ref = "nombre@versión", más n_samples / fidelity / seed. Sin selección
// el nodo muestra "no seleccionado" en tint --warning (patrón dataSource).
//
// Fuente de datos: listDomainModels / getDomainModelVersion (cliente del plan 07,
// lib/domainModels.ts). El picker SOLO escribe refs del listado del registro
// (T-02-32): jamás construye un ref arbitrario; el backend re-valida con parse_ref.

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  listDomainModels,
  getDomainModelVersion,
  type DomainModelGroup,
  type FidelityLevel,
} from "@/lib/domainModels";

interface Props {
  params: Record<string, unknown>;
  onChange: (p: Record<string, unknown>) => void;
}

const fieldLabel = "text-[11px] text-white/40 uppercase tracking-wider font-bold";
const controlClass =
  "w-full bg-[#1a2030] border border-white/10 rounded-md px-2.5 py-1.5 text-[13px] text-white/80 focus:outline-none focus:border-[#E23EC0] transition-colors";

/** Parsea "nombre@versión" → { name, version }; tolerante a ref vacío. */
function parseRef(ref: string): { name: string; version: string } {
  const at = ref.lastIndexOf("@");
  if (at <= 0) return { name: ref, version: "" };
  return { name: ref.slice(0, at), version: ref.slice(at + 1) };
}

export function DomainModelNodeConfig({ params, onChange }: Props) {
  const ref = String(params.ref ?? "");
  const { name: selName, version: selVersion } = useMemo(() => parseRef(ref), [ref]);

  const [groups, setGroups] = useState<DomainModelGroup[]>([]);
  const [loading, setLoading] = useState(true);
  // Escalera de fidelidad de la versión elegida (para el select de fidelity).
  const [ladder, setLadder] = useState<FidelityLevel[]>([]);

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

  // Al tener nombre+versión, traer la escalera de fidelidad de esa versión.
  useEffect(() => {
    let alive = true;
    if (!selName || !selVersion) {
      // Sin selección completa no hay escalera; el fetch resuelve a [] igualmente.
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

  // Cambiar de nombre: seleccionar la versión más reciente por default (o vaciar).
  const handleNameChange = (name: string) => {
    if (!name) { set("ref", ""); return; }
    const group = groups.find((g) => g.name === name);
    const latest = group?.versions[group.versions.length - 1]?.version ?? "";
    set("ref", latest ? `${name}@${latest}` : "");
  };

  const handleVersionChange = (version: string) => {
    if (!selName || !version) { set("ref", selName); return; }
    set("ref", `${selName}@${version}`);
  };

  return (
    <div className="space-y-4">
      {/* Estado del ref: preview {nombre}@{versión} mono, o "no seleccionado" warning. */}
      <div
        className="rounded-lg px-3 py-2.5"
        style={
          ref
            ? { background: "rgba(226,62,192,0.08)", border: "1px solid rgba(226,62,192,0.25)" }
            : { background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.30)" }
        }
      >
        {ref ? (
          <span className="text-[13px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "#E23EC0" }}>
            {ref}
          </span>
        ) : (
          <span className="text-[12px]" style={{ color: "var(--warning)" }}>
            no seleccionado — elige un Modelo de Dominio del registro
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

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label className={fieldLabel}>n_samples</label>
          <input
            type="number"
            min={1}
            className={controlClass}
            value={Number(params.n_samples ?? 64)}
            onChange={(e) => set("n_samples", Math.max(1, Number(e.target.value) || 64))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className={fieldLabel}>seed</label>
          <input
            type="number"
            className={controlClass}
            value={Number(params.seed ?? 42)}
            onChange={(e) => set("seed", Number(e.target.value))}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label className={fieldLabel}>Fidelidad</label>
        <select
          className={controlClass}
          value={String(params.fidelity ?? "")}
          onChange={(e) => set("fidelity", e.target.value || null)}
        >
          <option value="">Auto (más barata)</option>
          {ladder.map((lvl) => (
            <option key={lvl.nombre} value={lvl.nombre}>
              {lvl.nombre} · {lvl.costo}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
