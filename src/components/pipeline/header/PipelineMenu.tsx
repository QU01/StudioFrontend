"use client";

import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useT, type Translate } from "@/lib/i18n";
import type { ProjectRef } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";

export interface RenameDialogContentProps {
  name: string;
  project: ProjectRef | null;
  projects: ProjectRef[];
  projectError?: boolean;
  onNameChange: (value: string) => void;
  onProjectChange: (value: ProjectRef | null) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export interface SaveCopyDialogContentProps {
  name: string;
  onNameChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

const FIELD_STYLE = {
  height: 40, width: "100%", borderRadius: 12, padding: "0 12px", fontSize: 14,
  background: chrome.composer, border: "1px solid var(--border)", color: "var(--ink-primary)",
} as const;

const BUTTON_STYLE = {
  height: 36, borderRadius: 10, padding: "0 12px", fontSize: 14, fontWeight: 600, cursor: "pointer",
} as const;

function MenuDialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-w-[420px] gap-0 rounded-[14px] p-6 sm:max-w-[420px]"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--ink-primary)" }}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** D-214 rename dialog: the pipeline name plus the project it belongs to. */
export function RenameDialogContent({
  name, project, projects, projectError, onNameChange, onProjectChange, onSubmit, onCancel,
}: RenameDialogContentProps) {
  const t = useT();
  const id = useId();
  return (
    <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
      <h2 id={`${id}-title`} className="text-sm font-semibold text-[var(--ink-primary)]" style={{ margin: 0 }}>
        {t("pipeline.header.renameTitle")}
      </h2>
      <label htmlFor={`${id}-name`} className="flex flex-col gap-1 text-xs text-[var(--ink-muted)]">
        <span>{t("pipeline.header.nameLabel")}</span>
        <input id={`${id}-name`} value={name} autoFocus onChange={event => onNameChange(event.target.value)} style={FIELD_STYLE} />
      </label>
      <label htmlFor={`${id}-project`} className="flex flex-col gap-1 text-xs text-[var(--ink-muted)]">
        <span>{t("pipeline.header.projectLabel")}</span>
        <select
          id={`${id}-project`}
          value={project ? String(project.remote_id) : ""}
          onChange={event => {
            const value = event.target.value;
            onProjectChange(value === "" ? null : projects.find(item => String(item.remote_id) === value) ?? null);
          }}
          style={FIELD_STYLE}
        >
          <option value="">{t("pipeline.header.projectNone")}</option>
          {projects.map(item => <option key={item.remote_id} value={item.remote_id}>{item.name}</option>)}
        </select>
      </label>
      {projectError && (
        <p role="alert" className="text-xs" style={{ margin: 0, color: "var(--warning)" }}>
          {t("pipeline.header.projectLoadError")}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} style={{ ...BUTTON_STYLE, background: "transparent", border: "1px solid rgba(255,255,255,0.10)", color: "var(--ink-primary)" }}>
          {t("pipeline.confirm.cancel")}
        </button>
        <button type="submit" style={{ ...BUTTON_STYLE, background: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)", color: "var(--ink-primary)" }}>
          {t("pipeline.header.renameConfirm")}
        </button>
      </div>
    </form>
  );
}

/** D-214 save-as-copy dialog: the copy keeps the current graph and gets its own version 1. */
export function SaveCopyDialogContent({ name, onNameChange, onSubmit, onCancel }: SaveCopyDialogContentProps) {
  const t = useT();
  const id = useId();
  return (
    <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
      <h2 id={`${id}-title`} className="text-sm font-semibold text-[var(--ink-primary)]" style={{ margin: 0 }}>
        {t("pipeline.header.saveCopyTitle")}
      </h2>
      <label htmlFor={`${id}-name`} className="flex flex-col gap-1 text-xs text-[var(--ink-muted)]">
        <span>{t("pipeline.header.nameLabel")}</span>
        <input id={`${id}-name`} value={name} autoFocus onChange={event => onNameChange(event.target.value)} style={FIELD_STYLE} />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} style={{ ...BUTTON_STYLE, background: "transparent", border: "1px solid rgba(255,255,255,0.10)", color: "var(--ink-primary)" }}>
          {t("pipeline.confirm.cancel")}
        </button>
        <button type="submit" style={{ ...BUTTON_STYLE, background: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)", color: "var(--ink-primary)" }}>
          {t("pipeline.header.saveCopyConfirm")}
        </button>
      </div>
    </form>
  );
}

export type PipelineMenuEntryId = "rename" | "saveCopy" | "openOther" | "autoML" | "publish" | "clear";

export interface PipelineMenuEntry {
  id: PipelineMenuEntryId;
  label: string;
  onSelect: () => void;
  separatorBefore?: boolean;
  variant?: "destructive";
}

export interface PipelineMenuActions {
  rename: () => void;
  saveCopy: () => void;
  openOther: () => void;
  autoML?: () => void;
  publish?: () => void;
  clear: () => void;
}

/** D-214 menu model: every action of the old Toolbar, grouped as the UI-SPEC lists them. */
export function pipelineMenuEntries(t: Translate, actions: PipelineMenuActions): PipelineMenuEntry[] {
  return [
    { id: "rename", label: t("pipeline.header.menuRename"), onSelect: actions.rename },
    { id: "saveCopy", label: t("pipeline.header.menuSaveCopy"), onSelect: actions.saveCopy },
    { id: "openOther", label: t("pipeline.header.menuOpenOther"), onSelect: actions.openOther },
    ...(actions.autoML ? [{ id: "autoML" as const, label: t("pipeline.header.menuAutoML"), onSelect: actions.autoML, separatorBefore: true }] : []),
    ...(actions.publish ? [{ id: "publish" as const, label: t("pipeline.header.menuPublish"), onSelect: actions.publish }] : []),
    { id: "clear", label: t("pipeline.header.menuClear"), onSelect: actions.clear, separatorBefore: true, variant: "destructive" },
  ];
}

export interface PipelineMenuViewProps {
  name: string;
  /** The save-state line painted under the name (PipelinesHeader owns its copy). */
  saveLine: ReactNode;
  disabled?: boolean;
  projects?: ProjectRef[];
  projectError?: boolean;
  currentProject?: ProjectRef | null;
  onOpenOther: () => void;
  onAutoML?: () => void;
  onPublish?: () => void;
  onClear: () => void;
  onRename: (name: string, project: ProjectRef | null) => void;
  onSaveCopy: (name: string) => void;
  /** Harness only: paints the menu content without opening it by hand. */
  openMenu?: boolean;
}

/** D-214: the pipeline button and its menu; every action of the old Toolbar survives here. */
export function PipelineMenuView({
  name, saveLine, disabled, projects = [], projectError, currentProject, onOpenOther, onAutoML, onPublish, onClear, onRename, onSaveCopy, openMenu,
}: PipelineMenuViewProps) {
  const t = useT();
  const [renameOpen, setRenameOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [draftProject, setDraftProject] = useState<ProjectRef | null>(currentProject ?? null);
  const [copyName, setCopyName] = useState("");

  function openRename() {
    setDraftName(name);
    setDraftProject(currentProject ?? null);
    setRenameOpen(true);
  }

  function openCopy() {
    setCopyName(t("pipeline.conflict.copyName", { name }));
    setCopyOpen(true);
  }

  return (
    <>
      <DropdownMenu {...(openMenu === undefined ? {} : { open: openMenu })}>
        <div className="flex min-h-10 min-w-0 items-center gap-2 rounded-xl border px-3 py-2"
          style={{ background: chrome.composer, borderColor: "var(--border)" }}>
          <div className="flex min-w-0 flex-col items-start gap-0.5">
            <DropdownMenuTrigger
              disabled={disabled}
              render={<button type="button" aria-label={t("pipeline.header.pipelineMenu", { name })} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]" />}
            >
              <span className="truncate">{name}</span>
              <ChevronDown size={14} aria-hidden="true" data-icon="ChevronDown" className="shrink-0 text-[var(--ink-muted)]" />
            </DropdownMenuTrigger>
            {saveLine}
          </div>
        </div>
        <DropdownMenuContent align="start" sideOffset={6} className="w-[260px]">
          {pipelineMenuEntries(t, {
            rename: openRename, saveCopy: openCopy, openOther: onOpenOther,
            ...(onAutoML ? { autoML: onAutoML } : {}), ...(onPublish ? { publish: onPublish } : {}), clear: onClear,
          }).map(entry => (
            <Fragment key={entry.id}>
              {entry.separatorBefore ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem variant={entry.variant} onClick={entry.onSelect}
                style={entry.variant === "destructive" ? { color: "var(--error)" } : undefined}>
                {entry.label}
              </DropdownMenuItem>
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <MenuDialog open={renameOpen} onClose={() => setRenameOpen(false)}>
        <RenameDialogContent
          name={draftName} project={draftProject} projects={projects} projectError={projectError}
          onNameChange={setDraftName} onProjectChange={setDraftProject}
          onSubmit={() => { setRenameOpen(false); onRename(draftName.trim(), draftProject); }}
          onCancel={() => setRenameOpen(false)}
        />
      </MenuDialog>

      <MenuDialog open={copyOpen} onClose={() => setCopyOpen(false)}>
        <SaveCopyDialogContent
          name={copyName} onNameChange={setCopyName}
          onSubmit={() => { setCopyOpen(false); onSaveCopy(copyName.trim()); }}
          onCancel={() => setCopyOpen(false)}
        />
      </MenuDialog>
    </>
  );
}

export interface PipelineMenuProps {
  name: string;
  saveLine: ReactNode;
  disabled?: boolean;
  onOpenOther: () => void;
  onAutoML?: () => void;
  onPublish?: () => void;
  onClear: () => void;
}

/** Connected menu: loads the user's projects and keeps the document metadata in the store. */
export function PipelineMenu({ name, saveLine, disabled, onOpenOther, onAutoML, onPublish, onClear }: PipelineMenuProps) {
  const api = usePipelineStore(s => s.api);
  const doc = usePipelineStore(s => s.doc);
  const [projects, setProjects] = useState<ProjectRef[]>([]);
  const [projectError, setProjectError] = useState(false);

  useEffect(() => {
    let alive = true;
    api.listProjects()
      .then(items => { if (alive) setProjects(items); })
      .catch(() => { if (alive) setProjectError(true); });
    return () => { alive = false; };
  }, [api]);

  async function rename(nextName: string, project: ProjectRef | null) {
    const current = usePipelineStore.getState().doc;
    if (!current) return;
    try {
      const updated = await api.updateMeta(current.doc_id, { name: nextName, project });
      usePipelineStore.setState(state => state.doc && state.doc.doc_id === updated.doc_id
        ? { doc: { ...state.doc, name: updated.name, project: updated.project } }
        : {});
    } catch {
      // The next doc.meta event refreshes the metadata.
    }
  }

  async function saveCopy(nextName: string) {
    const current = usePipelineStore.getState().doc;
    if (!current) return;
    try {
      const copy = await api.copyDocument(current.doc_id, nextName);
      await api.saveVersion(copy.doc_id, copy.base_version);
      await usePipelineStore.getState().openDocument(copy.doc_id);
    } catch {
      // Keeping the current canvas is the safe outcome when the copy cannot be saved.
    }
  }

  return (
    <PipelineMenuView
      name={name} saveLine={saveLine} disabled={disabled} projects={projects} projectError={projectError}
      currentProject={doc?.project ?? null} onOpenOther={onOpenOther} onAutoML={onAutoML} onPublish={onPublish}
      onClear={onClear} onRename={rename} onSaveCopy={saveCopy}
    />
  );
}
