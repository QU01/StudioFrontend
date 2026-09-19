"use client";

// Selector de widget del artículo (10-10): reutiliza las piezas del Dashboard
// Builder tal cual (paleta, renderer y panel de configuración, todas controladas
// por props) sobre un widget LOCAL. Al confirmar devuelve `{widget, h}` y el editor
// lo mete en un `widgetEmbed`; los datos se congelan al publicar, no aquí.
//
// Con `initial` se abre en modo edición (el "Configurar" de la tarjeta).

import { useEffect, useMemo, useState } from "react";
import { LayoutPanelTop, Loader2 } from "lucide-react";
import { WidgetPalette } from "@/components/dashboard-builder/WidgetPalette";
import { WidgetConfigPanel } from "@/components/dashboard-builder/WidgetConfigPanel";
import { WidgetRenderer } from "@/components/dashboard-builder/WidgetRenderer";
import { starterCustomJsConfig } from "@/components/dashboard-builder/customjs/presets";
import type { RunSummary, Widget } from "@/components/dashboard-builder/types";
import { listRuns } from "@/lib/dashboardSources";
import { ROW_HEIGHT } from "@/lib/publishing";
import { PickerShell, pickerBtnGhost, pickerBtnPrimary } from "./PickerShell";

export interface WidgetPickerValue {
  widget: Widget;
  h: number;
}

export interface WidgetPickerModalProps {
  isOpen: boolean;
  /** Modo edición: widget y alto actuales del nodo. */
  initial?: WidgetPickerValue | null;
  onClose: () => void;
  onConfirm: (value: WidgetPickerValue) => void;
}

export const MIN_PICKER_ROWS = 2;
export const MAX_PICKER_ROWS = 12;
const DEFAULT_ROWS = 4;

function clampPickerRows(h: unknown): number {
  const n = typeof h === "number" && Number.isFinite(h) ? Math.round(h) : DEFAULT_ROWS;
  return Math.min(MAX_PICKER_ROWS, Math.max(MIN_PICKER_ROWS, n));
}

function makeWidget(type: Widget["type"], runs: RunSummary[], keepId?: string): Widget {
  return {
    id: keepId ?? `w-${Date.now()}`,
    type,
    binding: { run_id: runs[0]?.id ?? null, node_id: "", field_path: "" },
    config: type === "CustomJS" ? starterCustomJsConfig() : { title: type },
  };
}

export function WidgetPickerModal({ isOpen, initial, onClose, onConfirm }: WidgetPickerModalProps) {
  // El cuerpo se monta de cero en cada apertura: el estado inicial sale de `initial`
  // sin sincronizarlo en efectos.
  if (!isOpen) return null;
  return <WidgetPickerBody initial={initial ?? null} onClose={onClose} onConfirm={onConfirm} />;
}

function WidgetPickerBody({ initial, onClose, onConfirm }: { initial: WidgetPickerValue | null; onClose: () => void; onConfirm: (v: WidgetPickerValue) => void }) {
  const [widget, setWidget] = useState<Widget | null>(initial?.widget ?? null);
  const [h, setH] = useState<number>(clampPickerRows(initial?.h));
  const [runs, setRuns] = useState<RunSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listRuns()
      .then((rs) => {
        if (!cancelled) setRuns([...rs].sort((a, b) => b.id - a.id));
      })
      .catch(() => {
        if (!cancelled) setRuns([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runList = useMemo(() => runs ?? [], [runs]);
  const run = widget ? (runList.find((r) => r.id === widget.binding.run_id) ?? runList[0]) : undefined;
  const nodeResult = widget ? run?.results?.[widget.binding.node_id] : undefined;
  const editing = Boolean(initial);

  const pickType = (type: Widget["type"]) => {
    setWidget((w) => (w && w.type === type ? w : makeWidget(type, runList, w?.id)));
  };

  return (
    <PickerShell
      isOpen
      onClose={onClose}
      icon={<LayoutPanelTop size={18} />}
      heading={editing ? "Configurar widget" : "Insertar widget"}
      hint="Elige un tipo, enlázalo a una corrida y ajusta su alto. Los datos se congelan al publicar el artículo."
      widthClass="max-w-5xl"
      fixedBody
      footer={
        <>
          <label className="flex items-center gap-2 text-[12px] text-white/60 mr-auto">
            Alto
            <input
              type="range"
              min={MIN_PICKER_ROWS}
              max={MAX_PICKER_ROWS}
              value={h}
              onChange={(e) => setH(clampPickerRows(Number(e.target.value)))}
              aria-label="Alto en filas"
            />
            <span className="font-mono text-white/80 w-[92px]">
              {h} {h === 1 ? "fila" : "filas"} · {h * ROW_HEIGHT}px
            </span>
          </label>
          <button type="button" onClick={onClose} className={pickerBtnGhost}>
            Cancelar
          </button>
          <button type="button" onClick={() => widget && onConfirm({ widget, h })} disabled={!widget} className={pickerBtnPrimary}>
            {editing ? "Aplicar" : "Insertar"}
          </button>
        </>
      }
    >
      <div className="flex flex-1 min-h-0 h-[60vh]">
        <WidgetPalette onAddWidget={pickType} />
        <div className="flex-1 min-w-0 overflow-auto bg-[#181d23] p-4 flex flex-col">
          {runs === null ? (
            <div className="flex-1 flex items-center justify-center text-white/30 text-sm gap-2">
              <Loader2 size={14} className="animate-spin" />
              Cargando corridas…
            </div>
          ) : !widget ? (
            <div className="flex-1 flex flex-col items-center justify-center text-white/25 text-sm gap-1 select-none text-center">
              <LayoutPanelTop size={32} />
              <span>Elige un tipo de widget en la paleta</span>
              {runList.length === 0 && <span className="text-[12px] text-white/20">No hay corridas: el widget quedará sin datos hasta que ejecutes un pipeline.</span>}
            </div>
          ) : (
            <div
              className="rounded-lg overflow-hidden flex flex-col"
              style={{ background: "#222a35", border: "1.5px solid rgba(255,255,255,0.07)", height: h * ROW_HEIGHT, maxWidth: 720, margin: "0 auto", width: "100%" }}
            >
              <div className="flex items-center gap-2 px-3 py-1.5 bg-[#1a2030] border-b border-white/5 shrink-0">
                <span className="text-[11px] text-white/40 flex-1 truncate">{(widget.config.title as string) || widget.type}</span>
                <span className="text-[10px] font-mono text-white/25">{run ? `run #${run.id}` : "sin corrida"}</span>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                <WidgetRenderer widget={widget} value={nodeResult} />
              </div>
            </div>
          )}
        </div>
        <WidgetConfigPanel widget={widget} runs={runList} onUpdate={setWidget} />
      </div>
    </PickerShell>
  );
}
