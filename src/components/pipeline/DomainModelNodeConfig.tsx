"use client";

// @pipeline-ui-gate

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
//
// D-230 (11.5-36): todo el copy sale de `useT` bajo `pipeline.nodeConfig.domainModel.*`
// y los colores usan tokens del @theme (cero hex, RQ-G-5).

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

interface Props {
  params: Record<string, unknown>;
  onChange: (p: Record<string, unknown>) => void;
}

const controlClass =
  "w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-md px-2.5 py-2 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)] transition-colors";

/** Parsea "nombre@versión" → { name, version }; tolerante a ref vacío. */
function parseRef(ref: string): { name: string; version: string } {
  const at = ref.lastIndexOf("@");
  if (at <= 0) return { name: ref, version: "" };
  return { name: ref.slice(0, at), version: ref.slice(at + 1) };
}

export function DomainModelNodeConfig({ params, onChange }: Props) {
  const t = useT();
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
          <span className="text-[12px]" style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--electric)" }}>
            {ref}
          </span>
        ) : (
          <span className="text-[12px]" style={{ color: "var(--warning)" }}>
            {t("pipeline.nodeConfig.domainModel.noRef")}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-[12px] text-[var(--ink-dim)] py-2">
          <Loader2 size={14} className="animate-spin" /> {t("pipeline.nodeConfig.domainModel.loading")}
        </div>
      ) : groups.length === 0 ? (
        <p className="text-[12px] py-2" style={{ color: "var(--warning)" }}>
          {t("pipeline.nodeConfig.domainModel.empty")}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <label style={labelStyle}>{t("pipeline.nodeConfig.domainModel.model")}</label>
            <select className={controlClass} value={selName} onChange={(e) => handleNameChange(e.target.value)}>
              <option value="">{t("pipeline.nodeConfig.domainModel.selectModel")}</option>
              {groups.map((g) => (
                <option key={g.name} value={g.name}>{g.name} · {g.dominio}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label style={labelStyle}>{t("pipeline.nodeConfig.domainModel.version")}</label>
            <select
              className={controlClass}
              value={selVersion}
              onChange={(e) => handleVersionChange(e.target.value)}
              disabled={!selName}
            >
              <option value="">{t("pipeline.nodeConfig.domainModel.selectVersion")}</option>
              {versions.map((v) => (
                <option key={v.version} value={v.version}>{v.version}</option>
              ))}
            </select>
          </div>
        </>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>{t("pipeline.nodeConfig.domainModel.nSamples")}</label>
          <input
            type="number"
            min={1}
            className={controlClass}
            value={Number(params.n_samples ?? 64)}
            onChange={(e) => set("n_samples", Math.max(1, Number(e.target.value) || 64))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>{t("pipeline.nodeConfig.domainModel.seed")}</label>
          <input
            type="number"
            className={controlClass}
            value={Number(params.seed ?? 42)}
            onChange={(e) => set("seed", Number(e.target.value))}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label style={labelStyle}>{t("pipeline.nodeConfig.domainModel.fidelity")}</label>
        <select
          className={controlClass}
          value={String(params.fidelity ?? "")}
          onChange={(e) => set("fidelity", e.target.value || null)}
        >
          <option value="">{t("pipeline.nodeConfig.domainModel.fidelityAuto")}</option>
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
