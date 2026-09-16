"use client";

// BackendStatusBadge + useCadBackend (09-14, 09-UI-SPEC §S1 tabla de estados / §T; D-97,
// D-100, CAD-21) — estado del backend `cadquery` derivado SÓLO de `GET /geometry-backends`.
//
// El frontend no sondea ni inventa: pinta lo que el backend declara. Tres estados:
//   · disponible      ⇒ `Badge ok` `cadquery {versión} · OCP {versión}` + `Badge dim` por
//                       capacidad DECLARADA (STEP/STL/DXF/SVG — sólo las del manifest);
//   · no disponible   ⇒ `Badge err` «CadQuery no disponible» (la causa y el remedio LITERALES
//                       los pinta quien monta el badge, junto a lo que explican);
//   · no registrado   ⇒ `Badge err` «backend cadquery no registrado» (la entrada no está en
//                       la lista: el manifest no existe en el workspace).
// `useCadBackend()` es el hook compartido por S1/S2/S3/S5: una lectura por activación,
// `reload()` para «re-sondear» (el backend expone `invalidate_probe()`; aquí sólo se relee).
// Sin `setState` síncrono en efectos: la lectura se guarda con su `tick` y «cargando» se
// deriva comparando ticks (patrón de `GenerateGeometryDialog`).

import { useCallback, useEffect, useState } from "react";
import type { GeometryBackend } from "@/lib/geometry";
import { listGeometryBackends } from "@/lib/geometry";
import { Badge } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

/** Nombre del backend CadQuery en el manifest (`CADQUERY_BACKEND_NAME`). */
export const CADQUERY_BACKEND = "cadquery";

/** Capacidades que S1 muestra como badge, en este orden, sólo si el manifest las declara. */
const SHOWN_CAPABILITIES = ["step", "stl", "dxf", "svg"] as const;

export interface CadBackendState {
  /** Entrada `cadquery`: `null` mientras carga, `undefined` si no está registrada. */
  backend: GeometryBackend | null | undefined;
  /** true sólo con la entrada presente y `available !== false`. */
  available: boolean;
  /** Causa LITERAL del backend (`unavailable_reason`), null si no la hay. */
  reason: string | null;
  /** Remedio LITERAL del backend (`remedy`), null si no lo hay. Jamás se inventa aquí. */
  remedy: string | null;
  /** Capacidades declaradas por el manifest (minúsculas). */
  capabilities: string[];
  loading: boolean;
  /** Vuelve a leer `GET /geometry-backends` («re-sondear»). */
  reload: () => void;
}

/**
 * Lee `GET /geometry-backends` al activarse y en cada `reload()`. Con `active === false`
 * no hace red (las vistas se montan ocultas, D-161).
 */
export function useCadBackend(active: boolean = true): CadBackendState {
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState<{ tick: number; backends: GeometryBackend[] } | null>(null);

  useEffect(() => {
    if (!active) return;
    if (result !== null && result.tick === tick) return;
    let cancelled = false;
    (async () => {
      const backends = await listGeometryBackends();
      if (cancelled) return;
      setResult({ tick, backends });
    })();
    return () => {
      cancelled = true;
    };
  }, [active, tick, result]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  const loading = result === null || result.tick !== tick;
  const backend: GeometryBackend | null | undefined = loading
    ? null
    : result.backends.find((b) => b.name === CADQUERY_BACKEND);
  const available = !!backend && backend.available !== false;
  return {
    backend,
    available,
    reason: backend?.unavailable_reason ?? null,
    remedy: backend?.remedy ?? null,
    capabilities: backend ? backend.capabilities.map((c) => c.toLowerCase()) : [],
    loading,
    reload,
  };
}

export interface BackendStatusBadgeProps {
  /** Entrada `cadquery` de `listGeometryBackends`: `null` cargando, `undefined` no registrada. */
  backend: GeometryBackend | null | undefined;
}

/** Badge(s) de estado del backend — mapa EXACTO de la tabla del UI-SPEC §S1. */
export function BackendStatusBadge({ backend }: BackendStatusBadgeProps) {
  const t = useT();
  if (backend === null) {
    return <Badge tone="dim">{t("cad.backend.probing")}</Badge>;
  }
  if (backend === undefined) {
    return <Badge tone="err">{t("cad.backend.notRegistered")}</Badge>;
  }
  if (backend.available === false) {
    return <Badge tone="err">{t("cad.backend.unavailable")}</Badge>;
  }
  const caps = new Set(backend.capabilities.map((c) => c.toLowerCase()));
  return (
    <span className="inline-flex items-center gap-2 flex-wrap">
      <Badge tone="ok">
        {backend.ocp_version
          ? t("cad.backend.available", {
              version: backend.cadquery_version ?? "—",
              ocp: backend.ocp_version,
            })
          : t("cad.backend.version", { version: backend.cadquery_version ?? "—" })}
      </Badge>
      {SHOWN_CAPABILITIES.filter((c) => caps.has(c)).map((c) => (
        <Badge key={c} tone="dim">
          {c.toUpperCase()}
        </Badge>
      ))}
    </span>
  );
}

export default BackendStatusBadge;
