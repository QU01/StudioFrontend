"use client";

// TEMPORAL 08-14 → se borra en 08-16.
//
// Mapa `id de modelo → vista legacy` para el toggle de comparación de paridad
// (`#phy-legacy`) que usa el checkpoint 08-15 (recomendación 4 del checker:
// baseline en vivo antes de retirar las vistas legacy). Es la ÚNICA referencia a
// ids literales de modelo permitida en `components/phy/`, aislada en este módulo
// `.ts` para que ningún componente (`*.tsx`) contenga ramas por id (V1, D-134).
//
// Las vistas legacy se cargan bajo demanda (`next/dynamic`): fuera del toggle no
// entran en el bundle de la vista genérica. `check-phy-ui.sh --strict` falla
// mientras este archivo exista; 08-16 lo elimina junto con `phycc/` y `phyrp/`.

import dynamic from "next/dynamic";
import type { ComponentType } from "react";

export interface LegacyViewProps {
  active: boolean;
}

export const LEGACY_VIEWS: Readonly<Record<string, ComponentType<LegacyViewProps>>> = {
  phycc: dynamic(() => import("../phycc/PhyccView").then((m) => m.PhyccView), { ssr: false }),
  phyrp: dynamic(() => import("../phyrp/PhyrpView").then((m) => m.PhyrpView), { ssr: false }),
};
