"use client";

// CadStudioView (09-14, 09-UI-SPEC §S1/§S2; D-161, H-7, CAD-16) — contenedor de la vista
// «CAD» del sidebar. `page.tsx` lo monta oculto con `display:none` y le pasa `active`
// (patrón `PhyModelsView`): nada de red ni de WebGL mientras la vista no está activa.
//
// Dos vistas internas: `home` (`CadHome`: borradores, generadores publicados, estado del
// backend) y `editor` (`CadEditor`, 09-15: árbol · visor · parámetros, autoguardado con `rev`,
// regeneración incremental). Consume `useCadNavigation.pendingOpen` al activarse y mientras
// está activa (patrón `usePhyNavigation`, 08-28):
//   · home      ⇒ inicio;
//   · draft     ⇒ abre el borrador existente;
//   · generator ⇒ `openGeneratorAsDraft(ref)` (borrador NUEVO; el editor muestra el
//                 `Notice info` «Estás editando una copia de …», D-149);
//   · from_run  ⇒ `createCadDraft` con el árbol/script del generador (si lo hay), los
//                 parámetros del candidato y sus bindings, `origin.kind = "from_run"` —
//                 etiquetado `run {id} · candidato {i}` (D-157: NO entra en el bundle);
//   · from_node ⇒ análogo con `origin.kind = "from_node"` («nodo {id} (exploratorio)»).
// La resolución es asíncrona: el estado React se escribe sólo tras cada `await` (nunca en
// el cuerpo de un efecto). Todo copy por `t` bajo `cad.studio.*` (D-162).
//
// Mallar y simular un borrador son etapas del propio editor («Diseño · Mallado · Simulación»,
// `MeshStudio` embebido): `mesh_new` con `draftId` abre el editor en Mallado. La tercera vista
// `mesh` (`MeshStudio` suelto) queda para lo que no nace de un borrador: `mesh` abre una corrida
// (pestaña «Mallado» o la que lanzó QUO con `mesh_cfd`/`mesh_fem`) y `mesh_new` con
// `geometryPath` malla una geometría del workspace. «Volver» regresa al inicio.

import { useCallback, useEffect, useRef, useState } from "react";
import type { CadDraft, CadParamSpec, CreateCadDraftBody } from "@/lib/cadGenerators";
import {
  createCadDraft,
  getCadDraft,
  getCadGenerator,
  openGeneratorAsDraft,
  parseCadGeneratorRef,
} from "@/lib/cadGenerators";
import { useCadNavigation, type CadOpenTarget } from "@/stores/cadNavigation";
import { Notice, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { useCadBackend } from "./BackendStatusBadge";
import { CadEditor, type CadEditorOpenedFrom, type CadEditorStage } from "./CadEditor";
import { CadHome, type CadHomeTab } from "./CadHome";
import { TurboWorkspace } from "./cfd/TurboWorkspace";
import { CfxWorkspace } from "./cfd/CfxWorkspace";
import { MeshStudio, type MeshStudioTarget } from "./mesh/MeshStudio";
import { MdaoWorkspace, type MdaoTarget } from "./mdao/MdaoWorkspace";

export interface CadStudioViewProps {
  active: boolean;
}

type View = "home" | "editor" | "mesh" | "turbo" | "mdao";

interface MeshState {
  target: MeshStudioTarget;
  /** Remonta `MeshStudio` en cada apertura (cada destino arranca con su propio formulario). */
  key: number;
}

/** De dónde nace el borrador abierto — decide el `Notice info` de la cabecera del editor. */
type OpenedFrom = CadEditorOpenedFrom | null;

interface EditorState {
  draft: CadDraft;
  openedFrom: OpenedFrom;
  stage: CadEditorStage;
}

/** Sobrescribe los `default` de la spec con los valores del candidato (θ resuelto). */
function paramsWithValues(spec: CadParamSpec[], values?: Record<string, number>): CadParamSpec[] {
  if (!values) return spec;
  return spec.map((p) => (p.nombre in values ? { ...p, default: values[p.nombre] } : p));
}

/** Cuerpo de `createCadDraft` a partir de un generador publicado (árbol o script). */
async function bodyFromGenerator(
  ref: string | undefined,
  values: Record<string, number> | undefined,
): Promise<Partial<CreateCadDraftBody> & { generatorMissing?: boolean }> {
  if (!ref) return {};
  const parsed = parseCadGeneratorRef(ref);
  if (!parsed) return { generatorMissing: true };
  const detail = await getCadGenerator(parsed.name, parsed.version);
  if (!detail) return { generatorMissing: true };
  const src = detail.spec.source;
  if (src.kind === "script") return { script: src.script ?? "" };
  return { optree: src.optree ?? null, params: paramsWithValues(detail.spec.params, values) };
}

export function CadStudioView({ active }: CadStudioViewProps) {
  const t = useT();
  const backend = useCadBackend(active);
  const [view, setView] = useState<View>("home");
  const [homeTab, setHomeTab] = useState<CadHomeTab | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [turbo, setTurbo] = useState<{caseId?: string; runId?: string; engine?: "multall" | "cfx"; cfxSourceId?: string; cfxRunId?: string}>({});
  const [mesh, setMesh] = useState<MeshState | null>(null);
  const [mdao, setMdao] = useState<{ target: MdaoTarget; key: number }>({ target: {}, key: 0 });
  /** Apertura en curso (`pendingOpen` o «Nuevo diseño») y su error, si lo hubo. */
  const [opening, setOpening] = useState<{ busy: boolean; error: string | null }>({
    busy: false,
    error: null,
  });
  const openSeq = useRef(0);

  const openEditor = useCallback((draft: CadDraft, openedFrom: OpenedFrom, stage: CadEditorStage = "design") => {
    setEditor({ draft, openedFrom, stage });
    setView("editor");
    setOpening({ busy: false, error: null });
    setRefreshKey((k) => k + 1);
  }, []);

  /** Resuelve un destino de `useCadNavigation` (o «Nuevo diseño»). Asíncrono siempre. */
  const openTarget = useCallback(
    async (target: CadOpenTarget) => {
      const seq = ++openSeq.current;
      const stale = () => seq !== openSeq.current;
      if (target.kind === "cfd_turbo") { setTurbo(target); setView("turbo"); setOpening({busy: false, error: null}); return; }
      if (target.kind === "mdao") {
        setMdao((m) => ({ target, key: m.key + 1 }));
        setHomeTab("meshes");
        setView("mdao");
        setOpening({ busy: false, error: null });
        return;
      }
      if (target.kind === "home") {
        setView("home");
        setOpening({ busy: false, error: null });
        return;
      }
      if (target.kind === "mesh" || (target.kind === "mesh_new" && !target.draftId)) {
        setMesh((m) => ({ target, key: (m?.key ?? 0) + 1 }));
        setHomeTab("meshes");
        setView("mesh");
        setOpening({ busy: false, error: null });
        return;
      }
      setOpening({ busy: true, error: null });
      const fail = (message: string) => {
        if (stale()) return;
        setOpening({ busy: false, error: message });
      };
      try {
        if (target.kind === "draft" || target.kind === "mesh_new") {
          const id = target.draftId ?? "";
          const draft = await getCadDraft(id);
          if (stale()) return;
          if (!draft) return fail(t("cad.studio.draftNotFound", { id }));
          return openEditor(draft, null, target.kind === "mesh_new" ? "mesh" : "design");
        }
        if (target.kind === "generator") {
          const out = await openGeneratorAsDraft(target.ref);
          if (stale()) return;
          if ("ok" in out) return openEditor(out.value, { kind: "generator", ref: target.ref });
          return fail("errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error);
        }
        // from_run / from_node: borrador NUEVO con el árbol del generador y los valores del candidato.
        const values = target.params;
        const base = await bodyFromGenerator(target.generatorRef, values);
        if (stale()) return;
        const body: CreateCadDraftBody =
          target.kind === "from_run"
            ? {
                ...base,
                name: t("cad.studio.fromRunName", {
                  id: target.runId.slice(0, 12),
                  candidate: target.candidateId,
                }),
                origin: {
                  kind: "from_run",
                  run_id: target.runId,
                  candidate_id: target.candidateId,
                  generator_ref: target.generatorRef ?? null,
                  ...(base.generatorMissing ? { generator_missing: true } : {}),
                },
                bindings: target.bindings ?? null,
              }
            : {
                ...base,
                name: t("cad.studio.fromNodeName", { node: target.nodeId }),
                origin: {
                  kind: "from_node",
                  run_id: target.runId,
                  node_id: target.nodeId,
                  family: target.family,
                  index: target.index,
                  generator_ref: target.generatorRef ?? null,
                  ...(base.generatorMissing ? { generator_missing: true } : {}),
                },
              };
        delete (body as { generatorMissing?: boolean }).generatorMissing;
        const out = await createCadDraft(body);
        if (stale()) return;
        if ("ok" in out) {
          return openEditor(
            out.value,
            target.kind === "from_run"
              ? { kind: "from_run", runId: target.runId, candidateId: target.candidateId }
              : { kind: "from_node", nodeId: target.nodeId },
          );
        }
        return fail("errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error);
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
    },
    [openEditor, t],
  );

  // Consumo del destino pendiente: al activarse y mientras está activa (suscripción).
  useEffect(() => {
    if (!active) return;
    const pending = useCadNavigation.getState().consumePending();
    // Diferido a una microtarea (patrón de `LocaleProvider`): la resolución es asíncrona y
    // ningún setState corre en el cuerpo del efecto.
    if (pending) void Promise.resolve().then(() => openTarget(pending));
    return useCadNavigation.subscribe((state, prev) => {
      if (state.pendingOpen && state.pendingOpen !== prev.pendingOpen) {
        const target = useCadNavigation.getState().consumePending();
        if (target) void openTarget(target);
      }
    });
  }, [active, openTarget]);

  const newDraft = useCallback(async () => {
    const seq = ++openSeq.current;
    setOpening({ busy: true, error: null });
    const out = await createCadDraft({ name: t("cad.home.newDraftName") });
    if (seq !== openSeq.current) return;
    if ("ok" in out) openEditor(out.value, null);
    else setOpening({ busy: false, error: "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error });
  }, [openEditor, t]);

  const backHome = useCallback(() => {
    setView("home");
    setEditor(null);
    setRefreshKey((k) => k + 1);
  }, []);

  if (view === "turbo" && turbo.engine === "cfx") return <CfxWorkspace key={`cfx:${turbo.cfxSourceId}:${turbo.cfxRunId}`} onBack={backHome} initialSource={turbo.cfxSourceId} initialRun={turbo.cfxRunId} />;
  if (view === "turbo") return <TurboWorkspace key={`${turbo.caseId}:${turbo.runId}`} part={null} onBack={backHome} initialCase={turbo.caseId} initialRun={turbo.runId} />;

  if (view === "mdao") return <MdaoWorkspace key={mdao.key} active={active} target={mdao.target} onBack={backHome} />;

  if (view === "mesh" && mesh) {
    return (
      <MeshStudio
        key={mesh.key}
        active={active}
        target={mesh.target}
        onBack={backHome}
      />
    );
  }

  if (view === "editor" && editor) {
    return (
      <CadEditor
        key={editor.draft.draft_id}
        draftId={editor.draft.draft_id}
        initialDraft={editor.draft}
        active={active}
        backend={backend}
        openedFrom={editor.openedFrom}
        onBack={backHome}
        initialStage={editor.stage}
      />
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {opening.busy || opening.error ? (
        <div className="px-6 pt-6">
          {opening.error ? (
            <Notice tone="err">{t("cad.studio.openFailed", { error: opening.error })}</Notice>
          ) : (
            <span style={{ ...monoStyle, fontSize: "12px" }} aria-busy="true">
              {t("cad.studio.opening")}
            </span>
          )}
        </div>
      ) : null}
      <CadHome
        active={active}
        backend={backend}
        tab={homeTab}
        onTabChange={setHomeTab}
        onOpenDraft={(draftId) => void openTarget({ kind: "draft", draftId })}
        onNewDraft={() => void newDraft()}
        onOpenGenerator={(ref) => void openTarget({ kind: "generator", ref })}
        onOpenMeshRun={(runId) => void openTarget({ kind: "mesh", runId })}
        onNewMesh={(geometryPath) => void openTarget({ kind: "mesh_new", geometryPath })}
        refreshKey={refreshKey}
      />
    </div>
  );
}

export default CadStudioView;
