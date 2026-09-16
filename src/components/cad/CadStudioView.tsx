"use client";

// CadStudioView (09-14, 09-UI-SPEC §S1/§S2; D-161, H-7, CAD-16) — contenedor de la vista
// «CAD» del sidebar. `page.tsx` lo monta oculto con `display:none` y le pasa `active`
// (patrón `PhyModelsView`): nada de red ni de WebGL mientras la vista no está activa.
//
// Dos vistas internas: `home` (`CadHome`: borradores, generadores publicados, estado del
// backend) y `editor` (`CadEditor`, 09-15 — hasta entonces un placeholder con la cabecera
// del borrador y «← CAD»). Consume `useCadNavigation.pendingOpen` al activarse y mientras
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

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { CadDraft, CadParamSpec, CreateCadDraftBody } from "@/lib/cadGenerators";
import {
  createCadDraft,
  getCadDraft,
  getCadGenerator,
  openGeneratorAsDraft,
  parseCadGeneratorRef,
} from "@/lib/cadGenerators";
import { useCadNavigation, type CadOpenTarget } from "@/stores/cadNavigation";
import { Badge, Notice, Panel, PanelHeader, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { useCadBackend } from "./BackendStatusBadge";
import { CadHome, type CadHomeTab } from "./CadHome";

export interface CadStudioViewProps {
  active: boolean;
}

type View = "home" | "editor";

/** De dónde nace el borrador abierto — decide el `Notice info` de la cabecera del editor. */
type OpenedFrom =
  | { kind: "generator"; ref: string }
  | { kind: "from_run"; runId: string; candidateId: string }
  | { kind: "from_node"; nodeId: string }
  | null;

interface EditorState {
  draft: CadDraft;
  openedFrom: OpenedFrom;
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
  /** Apertura en curso (`pendingOpen` o «Nuevo diseño») y su error, si lo hubo. */
  const [opening, setOpening] = useState<{ busy: boolean; error: string | null }>({
    busy: false,
    error: null,
  });
  const openSeq = useRef(0);

  const openEditor = useCallback((draft: CadDraft, openedFrom: OpenedFrom) => {
    setEditor({ draft, openedFrom });
    setView("editor");
    setOpening({ busy: false, error: null });
    setRefreshKey((k) => k + 1);
  }, []);

  /** Resuelve un destino de `useCadNavigation` (o «Nuevo diseño»). Asíncrono siempre. */
  const openTarget = useCallback(
    async (target: CadOpenTarget) => {
      const seq = ++openSeq.current;
      const stale = () => seq !== openSeq.current;
      if (target.kind === "home") {
        setView("home");
        setOpening({ busy: false, error: null });
        return;
      }
      setOpening({ busy: true, error: null });
      const fail = (message: string) => {
        if (stale()) return;
        setOpening({ busy: false, error: message });
      };
      try {
        if (target.kind === "draft") {
          const draft = await getCadDraft(target.draftId);
          if (stale()) return;
          if (!draft) return fail(t("cad.studio.draftNotFound", { id: target.draftId }));
          return openEditor(draft, null);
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

  if (view === "editor" && editor) {
    return (
      <EditorPlaceholder
        draft={editor.draft}
        openedFrom={editor.openedFrom}
        degraded={!backend.loading && !backend.available}
        reason={backend.reason}
        t={t}
        onBack={backHome}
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
        refreshKey={refreshKey}
      />
    </div>
  );
}

// ── Placeholder del editor (09-15 lo sustituye por `CadEditor`) ───────────────

const displayStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-display)",
  fontSize: "24px",
  fontWeight: 600,
  color: "var(--ink-primary)",
  letterSpacing: "0.04em",
  lineHeight: 1.15,
};

function EditorPlaceholder({
  draft,
  openedFrom,
  degraded,
  reason,
  t,
  onBack,
}: {
  draft: CadDraft;
  openedFrom: OpenedFrom;
  degraded: boolean;
  reason: string | null;
  t: Translate;
  onBack: () => void;
}) {
  const nSteps = draft.optree?.bodies.reduce((n, b) => n + b.steps.length, 0) ?? 0;
  const from = openedFrom
    ? openedFrom.kind === "generator"
      ? (() => {
          const parsed = parseCadGeneratorRef(openedFrom.ref);
          return t("cad.home.openedCopyNotice", {
            name: parsed?.name ?? openedFrom.ref,
            version: parsed?.version ?? "—",
          });
        })()
      : openedFrom.kind === "from_run"
        ? t("cad.fromRun.openInCadNotice", { id: openedFrom.runId.slice(0, 12), i: openedFrom.candidateId })
        : t("cad.studio.fromNodeNotice", { node: openedFrom.nodeId })
    : null;
  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-6">
      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "13px",
            background: "transparent",
            color: "var(--ink-muted)",
            border: "1px solid var(--surface-3)",
            cursor: "pointer",
          }}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          {t("cad.nav.label")}
        </button>
        <h1 style={displayStyle}>{draft.name}</h1>
        {draft.mode === "script" ? (
          <Badge tone="warn">{t("cad.studio.modeScript")}</Badge>
        ) : (
          <Badge tone="dim">{t("cad.studio.modeTree")}</Badge>
        )}
        <Badge tone="dim">{t("cad.studio.steps", { n: nSteps })}</Badge>
        <Badge tone="dim">{t("cad.studio.params", { n: draft.params.length })}</Badge>
      </div>
      {degraded ? (
        <Notice tone="err">
          {t("cad.degraded.heading")}
          {reason ? ` — ${reason}` : ""}
        </Notice>
      ) : null}
      {from ? <Notice tone="info">{from}</Notice> : null}
      <Panel>
        <PanelHeader title={draft.name}>
          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>{draft.draft_id}</span>
        </PanelHeader>
        <Notice tone="info">{t("cad.studio.editorPending")}</Notice>
        <span style={labelStyle}>{t("cad.studio.scriptLabel")}</span>
        <pre
          className="overflow-auto rounded-md px-3 py-2"
          style={{
            ...monoStyle,
            fontSize: "13px",
            color: "var(--ink-primary)",
            background: "var(--surface-0)",
            border: "1px solid rgba(255,255,255,0.10)",
            maxHeight: "45vh",
            whiteSpace: "pre",
            userSelect: "text",
          }}
        >
          {draft.script}
        </pre>
      </Panel>
    </div>
  );
}

export default CadStudioView;
