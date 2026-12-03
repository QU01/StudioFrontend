"use client";

// Vista «Sistemas» de Studio (fase 17, D-332). Raíz de la vista y enrutado interno.
//
// Flujo: catálogo (S1, entrada) → espacio de trabajo de una versión exacta (S3–S10: árbol,
// requisitos, N2, presupuestos, campañas, VCRM, gates y firma) → autoría y revisión antes de
// publicar (S2 y S3, ruta `authoring` de 17-12): «Nuevo sistema» o «Copiar para versión nueva» en el
// catálogo y «Preparar versión nueva» en el espacio de trabajo; al publicar se abre el espacio de
// trabajo de la versión publicada y al salir se vuelve al catálogo.
//
// `active` llega de `page.tsx` (la vista se oculta con `display: none`, no se desmonta) y se
// propaga a los hijos que cargan o sondean, como en `DesignWorkflowsView`: con la vista oculta
// no se lanza ninguna petición nueva.
//
// El espacio de trabajo se monta con `key = name@version`: cambiar de versión lo recarga entero
// (estado, veredicto y selección) y conserva la pestaña (D-336).
//
// Las variables `--sys-*` [C-1] se declaran aquí, una sola vez, para toda la vista.

import { useState } from "react";
import { AuthoringView, type AuthoringMode } from "./AuthoringView";
import { CatalogView } from "./CatalogView";
import { SYS_VARS } from "./ui";
import { WorkspaceView, type WorkspaceTab } from "./WorkspaceView";

export type SystemsRoute =
  | { screen: "catalog" }
  | { screen: "workspace"; name: string; version: string; tab: WorkspaceTab }
  | { screen: "authoring"; mode: AuthoringMode };

export function SystemsView({ active }: { active: boolean }) {
  const [route, setRoute] = useState<SystemsRoute>({ screen: "catalog" });

  return (
    <div
      style={{
        ...SYS_VARS,
        minHeight: "100%",
        height: route.screen === "workspace" ? "100%" : undefined,
        background: "var(--surface-0)",
      }}
    >
      {route.screen === "catalog" ? (
        <CatalogView
          active={active}
          onOpen={(name, version) => setRoute({ screen: "workspace", name, version, tab: "requirements" })}
          onNew={() => setRoute({ screen: "authoring", mode: { kind: "new" } })}
          onCopy={(name, version) => setRoute({ screen: "authoring", mode: { kind: "copy", name, version } })}
        />
      ) : null}
      {route.screen === "workspace" ? (
        <WorkspaceView
          key={`${route.name}@${route.version}`}
          name={route.name}
          version={route.version}
          tab={route.tab}
          active={active}
          onTabChange={(tab) => setRoute({ ...route, tab })}
          onBack={() => setRoute({ screen: "catalog" })}
          onSwitchVersion={(v) => setRoute({ ...route, version: v })}
          onPrepareVersion={() =>
            setRoute({ screen: "authoring", mode: { kind: "copy", name: route.name, version: route.version } })
          }
        />
      ) : null}
      {route.screen === "authoring" ? (
        <AuthoringView
          key={
            route.mode.kind === "new"
              ? "authoring:new"
              : route.mode.kind === "copy"
                ? `authoring:${route.mode.name}@${route.mode.version}`
                : `authoring:${route.mode.name}@_new`
          }
          mode={route.mode}
          onExit={() => setRoute({ screen: "catalog" })}
          onPublished={(data) =>
            setRoute({ screen: "workspace", name: data.name, version: data.version, tab: "requirements" })
          }
        />
      ) : null}
    </div>
  );
}
