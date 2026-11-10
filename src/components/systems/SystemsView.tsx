"use client";

// Vista «Sistemas» de Studio (fase 17, D-332). Raíz de la vista y enrutado interno.
//
// Flujo previsto: catálogo (S1, entrada) → espacio de trabajo de una versión exacta (S3–S10:
// árbol, requisitos, N2, presupuestos, campañas, VCRM, gates y firma) → autoría y revisión
// antes de publicar (S2). Este plan monta sólo el catálogo; los planes siguientes añaden
// `workspace` y `authoring` a la unión `SystemsRoute`.
//
// `active` llega de `page.tsx` (la vista se oculta con `display: none`, no se desmonta) y se
// propaga a los hijos que cargan o sondean, como en `DesignWorkflowsView`: con la vista oculta
// no se lanza ninguna petición nueva.
//
// Las variables `--sys-*` [C-1] se declaran aquí, una sola vez, para toda la vista.

import { useState } from "react";
import { SYS_VARS } from "./ui";

export type SystemsRoute = { screen: "catalog" };

export function SystemsView({ active }: { active: boolean }) {
  const [route] = useState<SystemsRoute>({ screen: "catalog" });

  return (
    <div
      style={{ ...SYS_VARS, minHeight: "100%", background: "var(--surface-0)" }}
      data-screen={route.screen}
      data-active={active}
    />
    // La pantalla «catalog» (CatalogView) se monta en el commit siguiente de 17-04.
  );
}
