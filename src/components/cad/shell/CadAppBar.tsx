"use client";

// CadAppBar (CV-1; CV-0-CONTRATO-VISUAL §3.1) — barra de aplicación del editor CAD (44 px):
// volver · nombre (editable) · modo · estado del guardado | etapas Diseño · Mallado · Simulación |
// deshacer · rehacer · buscador de comandos (S) · vistas Modelo/Código/Mixta · «Caso CFD» ·
// Publicar · Exportar (primario único). Cromo fijo del lienzo: despacha acciones del editor; las
// etapas, la exportación, la publicación y el paso a CFD son los de siempre (criterio 7).

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MONO, focusRing, iconButton, kbdStyle, primaryButton, secondaryButton } from "./shellUi";

export type CadStage = "design" | "mesh" | "solve";
export type CadView = "viewer" | "code" | "split";

export interface CadAppBarProps {
  name: string;
  nameEditor: ReactNode | null;
  onRename: (() => void) | null;
  badges: ReactNode;
  saveLabel: string;
  saveWarn: boolean;
  onBack: () => void;
  stage: CadStage;
  onStage: (s: CadStage) => void;
  view: CadView;
  onView: (v: CadView) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  undoTitle: string;
  redoTitle: string;
  onSearch: (() => void) | null;
  searchShortcut: string | null;
  onExtract: () => void;
  extractLabel: string;
  extractTitle: string;
  onExport: () => void;
  onPublish: () => void;
  actionsDisabled: boolean;
  actionsTitle: string | null;
  /** Hay un primario más importante (propuesta de QUO pendiente): Exportar pasa a secundario. */
  exportSecondary: boolean;
}

export function CadAppBar(p: CadAppBarProps) {
  const t = useT();
  const stageBtn = (key: CadStage, label: string) => {
    const on = p.stage === key;
    return (
      <button key={key} type="button" role="tab" aria-selected={on} onClick={() => p.onStage(key)} className={focusRing} style={{ padding: "4px 14px", border: 0, borderRadius: "var(--radius-sm)", background: on ? "var(--surface-3)" : "transparent", color: on ? "var(--ink-primary)" : "var(--ink-muted)", fontWeight: on ? 600 : 400, fontSize: "12px", cursor: "pointer" }}>
        {label}
      </button>
    );
  };
  const viewBtn = (key: CadView, label: string, icon: string) => {
    const on = p.view === key;
    return (
      <button key={key} type="button" role="tab" aria-selected={on} aria-label={label} title={label} onClick={() => p.onView(key)} className={focusRing} style={{ ...iconButton, width: 28, height: 24, background: on ? "var(--surface-3)" : "transparent", color: on ? "var(--ink-primary)" : "var(--ink-muted)" }}>
        <CadIcon name={icon} />
      </button>
    );
  };
  return (
    <header aria-label={t("cad.shell.appBar")} className="flex shrink-0 flex-wrap items-center" style={{ minHeight: 44, padding: "0 12px", gap: 12, background: "var(--surface-0)", borderBottom: "1px solid var(--border)" }}>
      <div className="flex min-w-0 items-center" style={{ gap: 10, flex: "1 1 0" }}>
        <button type="button" onClick={p.onBack} aria-label={t("cad.shell.back")} title={t("cad.shell.back")} className={`hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] ${focusRing}`} style={iconButton}>
          <CadIcon name="back" size={20} />
        </button>
        {p.nameEditor ?? (
          <button type="button" onClick={p.onRename ?? undefined} disabled={!p.onRename} title={t("cad.editor.rename")} aria-label={t("cad.editor.rename")} className={`min-w-0 truncate hover:bg-[var(--surface-2)] ${focusRing}`} style={{ border: 0, background: "transparent", padding: "2px 4px", borderRadius: "var(--radius-sm)", cursor: p.onRename ? "pointer" : "default" }}>
            <h1 className="truncate" style={{ margin: 0, fontFamily: MONO, fontSize: "13px", fontWeight: 500, color: "var(--ink-primary)" }}>{p.name}</h1>
          </button>
        )}
        {p.badges}
        <span role="status" className="truncate" style={{ fontSize: "12px", color: p.saveWarn ? "var(--warning)" : "var(--ink-dim)" }}>{p.saveLabel}</span>
      </div>
      <div role="tablist" aria-label={t("cad.editor.stageTabs")} className="flex shrink-0" style={{ gap: 2, padding: 3, background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }}>
        {stageBtn("design", t("cad.editor.stageDesign"))}
        {stageBtn("mesh", t("cad.editor.stageMesh"))}
        {stageBtn("solve", t("cad.editor.stageSolve"))}
      </div>
      <div className="flex min-w-0 items-center justify-end" style={{ gap: 8, flex: "1 1 0" }}>
        {p.stage === "design" ? (
          <>
            <button type="button" onClick={p.onUndo} disabled={!p.canUndo} aria-label={t("cad.editor.undo")} title={p.undoTitle} className={`hover:bg-[var(--surface-3)] disabled:opacity-40 ${focusRing}`} style={iconButton}>
              <CadIcon name="undo" size={20} />
            </button>
            <button type="button" onClick={p.onRedo} disabled={!p.canRedo} aria-label={t("cad.editor.redo")} title={p.redoTitle} className={`hover:bg-[var(--surface-3)] disabled:opacity-40 ${focusRing}`} style={iconButton}>
              <CadIcon name="redo" size={20} />
            </button>
            {p.onSearch ? (
              <button type="button" onClick={p.onSearch} className={`flex items-center ${focusRing}`} style={{ width: 210, height: 30, padding: "0 10px", gap: 8, background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "var(--radius-control)", color: "var(--ink-muted)", fontSize: "12px", cursor: "pointer" }}>
                <CadIcon name="search" />
                <span className="flex-1 text-left">{t("cad.shell.searchCommands")}</span>
                {p.searchShortcut ? <span style={kbdStyle}>{p.searchShortcut}</span> : null}
              </button>
            ) : null}
            <div role="tablist" aria-label={t("cad.editor.viewTabs")} className="flex shrink-0" style={{ gap: 2, padding: 2, border: "1px solid var(--border)", borderRadius: "var(--radius-control)" }}>
              {viewBtn("viewer", t("cad.editor.viewViewer"), "view-iso")}
              {viewBtn("code", t("cad.editor.viewCode"), "code")}
              {viewBtn("split", t("cad.editor.viewSplit"), "mixed")}
            </div>
          </>
        ) : null}
        <button type="button" onClick={p.onExtract} disabled={p.actionsDisabled} aria-label={p.extractLabel} title={p.actionsTitle ?? p.extractTitle} className={`truncate ${focusRing}`} style={{ ...secondaryButton(p.actionsDisabled), color: "var(--ink-muted)" }}>
          {p.extractLabel}
        </button>
        <button type="button" onClick={p.onPublish} disabled={p.actionsDisabled} title={p.actionsTitle ?? t("cad.editor.publish")} className={focusRing} style={secondaryButton(p.actionsDisabled)}>
          {t("cad.editor.publish")}
        </button>
        <button type="button" onClick={p.onExport} disabled={p.actionsDisabled} title={p.actionsTitle ?? t("cad.editor.export")} className={focusRing} style={p.exportSecondary ? secondaryButton(p.actionsDisabled) : primaryButton(p.actionsDisabled)}>
          {t("cad.editor.export")}
        </button>
      </div>
    </header>
  );
}
