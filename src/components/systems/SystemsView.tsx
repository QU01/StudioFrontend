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
//
// Saltos desde fuera (22-16, `stores/systemsNavigation`): «Abrir en el borrador» de una tarjeta de
// `system_propose_draft` ya aprobada deja un destino pendiente; `page.tsx` activa esta vista y aquí se
// consume (al activarse y, mientras está activa, por suscripción; patrón de `CadStudioView`). Un
// borrador con versión base abre la autoría en `copy` sobre esa versión; sin versión base (sistema
// sin publicar, borrador `_new`) abre `draft-new` con el nombre, nunca el formulario vacío de `new`,
// que no leería el borrador del servidor. `nonce` va en la clave de montaje: reabrir un borrador que
// QUO acaba de actualizar remonta la autoría y vuelve a pedirlo al servidor.
//
// Fase 25 (25-18, D-515): la autoría admite el modo `order` (borrador propio de una orden aprobada sobre su
// base efectiva), con su propia clave de montaje por nombre y `crId`: cambiar de orden remonta el
// formulario y nunca reutiliza el estado de otra orden ni de la copia de la base. «Editar el borrador de la
// orden» del panel «Cambios» llega por `onEditOrderDraft` (WorkspaceView → ManagementView → ChangesPanel). Salir
// de esa autoría vuelve a «Gestión técnica» de la base con la orden abierta, y las negativas de la puerta en la
// revisión abren lo mismo o, sin orden, el registro de una solicitud (D-521), con `focus` en la ruta.

import { useCallback, useEffect, useState } from "react";
import { useSystemsNavigation, type SystemsOpenTarget } from "@/stores/systemsNavigation";
import { AuthoringView, type AuthoringMode } from "./AuthoringView";
import { CatalogView } from "./CatalogView";
import type { ManagementFocus } from "./ManagementView";
import { SYS_VARS } from "./ui";
import { WorkspaceView, type WorkspaceTab } from "./WorkspaceView";

export type SystemsRoute =
  | { screen: "catalog" }
  | { screen: "workspace"; name: string; version: string; tab: WorkspaceTab; focus?: ManagementFocus | null }
  | { screen: "authoring"; mode: AuthoringMode; nonce?: number };

/** «Gestión técnica» de `name@version`, con una orden abierta (`crId`) o el registro de una solicitud. */
function managementRoute(name: string, version: string, crId: string | null): SystemsRoute {
  return {
    screen: "workspace",
    name,
    version,
    tab: "management",
    focus: crId !== null ? { kind: "order", crId } : { kind: "file" },
  };
}

/** Modo de autoría de un destino `draft`: `copy` con versión base, `draft-new` sin ella. */
function draftTargetMode(target: { name: string; baseVersion: string | null }): AuthoringMode {
  return target.baseVersion
    ? { kind: "copy", name: target.name, version: target.baseVersion }
    : { kind: "draft-new", name: target.name };
}

export function SystemsView({ active }: { active: boolean }) {
  const [route, setRoute] = useState<SystemsRoute>({ screen: "catalog" });

  // Resuelve un destino de `useSystemsNavigation`; el nonce sube en cada apertura de borrador.
  const openTarget = useCallback((target: SystemsOpenTarget) => {
    if (target.kind === "draft") {
      setRoute((prev) => ({
        screen: "authoring",
        mode: draftTargetMode(target),
        nonce: (prev.screen === "authoring" ? prev.nonce ?? 0 : 0) + 1,
      }));
      return;
    }
    setRoute({ screen: "workspace", name: target.name, version: target.version, tab: target.tab ?? "interfaces" });
  }, []);

  // Consumo del destino pendiente: al activarse y mientras está activa (suscripción). Con la vista
  // oculta no se consume (p. ej. si la guarda de Pipeline retuvo el cambio de vista).
  useEffect(() => {
    if (!active) return;
    const pending = useSystemsNavigation.getState().consumePending();
    // Diferido a una microtarea (patrón de `CadStudioView`): ningún setState en el cuerpo del efecto.
    if (pending) void Promise.resolve().then(() => openTarget(pending));
    return useSystemsNavigation.subscribe((state, prev) => {
      if (state.pendingOpen && state.pendingOpen !== prev.pendingOpen) {
        const target = useSystemsNavigation.getState().consumePending();
        if (target) openTarget(target);
      }
    });
  }, [active, openTarget]);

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
          // El foco de «Gestión técnica» sólo vale para la llegada: al cambiar de pestaña o de versión se olvida.
          onTabChange={(tab) => setRoute({ ...route, tab, focus: null })}
          onBack={() => setRoute({ screen: "catalog" })}
          onSwitchVersion={(v) => setRoute({ ...route, version: v, focus: null })}
          onPrepareVersion={() =>
            setRoute({ screen: "authoring", mode: { kind: "copy", name: route.name, version: route.version } })
          }
          onEditOrderDraft={(crId, baseVersion) =>
            setRoute({ screen: "authoring", mode: { kind: "order", name: route.name, version: baseVersion, crId } })
          }
          managementFocus={route.focus ?? null}
        />
      ) : null}
      {route.screen === "authoring" ? (
        <AuthoringView
          key={`${
            route.mode.kind === "new"
              ? "authoring:new"
              : route.mode.kind === "copy"
                ? `authoring:${route.mode.name}@${route.mode.version}`
                : route.mode.kind === "order"
                  ? `authoring:order:${route.mode.name}:${route.mode.crId}`
                  : `authoring:${route.mode.name}@_new`
          }#${route.nonce ?? 0}`}
          mode={route.mode}
          onExit={() =>
            // Del borrador de una orden se vuelve a esa orden en «Gestión técnica» de su base.
            setRoute(
              route.mode.kind === "order"
                ? managementRoute(route.mode.name, route.mode.version, route.mode.crId)
                : { screen: "catalog" },
            )
          }
          onPublished={(data) =>
            setRoute({ screen: "workspace", name: data.name, version: data.version, tab: "requirements" })
          }
          onOpenManagement={(version, crId) => {
            if (route.mode.kind === "new") return;
            setRoute(managementRoute(route.mode.name, version, crId));
          }}
        />
      ) : null}
    </div>
  );
}
