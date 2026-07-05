"use client";

// DesignerDetail (01-UI-SPEC §2) — detalle de un Diseñador con tabs
// "Versiones" | "Historial de runs". Header: nombre (Orbitron 25px), badge
// "Candidato preliminar" (RQ-G-3: honestidad de claims), descripción.
//
// Tab Versiones: tabla de versiones INMUTABLES (sin editar/borrar por versión) —
// versión (mono), hash truncado a 12 chars con tooltip del hash completo,
// fecha, acciones "Ejecutar" (abre RunForm) y "Exportar" (disabled hasta plan 06).
// Tab Historial: monta RunHistoryTable.
//
// Colores SOLO vía variables CSS de marca. Español. Solo JSX escapado (T-01-19).

import { useMemo, useState } from "react";
import { ArrowLeft, Rocket } from "lucide-react";
import { toast } from "sonner";
import {
  exportDesigner,
  type Designer,
  type DesignerVersion,
  type DesignRunConfig,
  type ExecutionRun,
} from "@/lib/designers";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RunForm } from "./RunForm";
import { RunHistoryTable } from "./RunHistoryTable";
import { DesignRunConfigurator } from "./DesignRunConfigurator";
import { RunProgressPanel } from "./RunProgressPanel";
import { DesignRunDetail } from "./DesignRunDetail";

interface DesignerDetailProps {
  designer: Designer;
  onBack: () => void;
}

function formatDate(iso: string | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("es-MX", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "—";
  }
}

function sortedVersions(d: Designer): DesignerVersion[] {
  return [...(d.versions ?? [])].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

export function DesignerDetail({ designer, onBack }: DesignerDetailProps) {
  const versions = useMemo(() => sortedVersions(designer), [designer]);
  const versionIds = useMemo(() => versions.map((v) => v.id), [versions]);
  const [runFor, setRunFor] = useState<DesignerVersion | null>(null);
  // Configurador de corrida de diseño (Screen 5) — abierto desde el primary único.
  const [designRunFor, setDesignRunFor] = useState<DesignerVersion | null>(null);
  // Corrida de diseño en progreso (Screen 6) tras lanzar desde el configurador.
  const [activeRun, setActiveRun] = useState<{
    runId: string;
    config: DesignRunConfig;
    versionId: number;
    version: string;
  } | null>(null);
  // Detalle de una corrida de DISEÑO abierta desde el historial (Screen 7).
  const [openDesignRun, setOpenDesignRun] = useState<ExecutionRun | null>(null);
  // Bump para refrescar el historial tras una corrida exitosa (callback del RunForm).
  const [historyNonce, setHistoryNonce] = useState(0);

  const latestVersion = versions[0] ?? null;

  async function handleExport(version: string) {
    try {
      const filename = await exportDesigner(designer.name, version);
      toast.success(`Diseñador exportado: ${filename}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo exportar el Diseñador.");
    }
  }

  return (
    <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
      <div className="max-w-6xl mx-auto px-8 pt-10 pb-8">
        {/* Volver */}
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 mb-6 text-[13px] transition-colors"
          style={{ color: "var(--ink-muted)", fontFamily: "var(--quasar-font-sans)" }}
        >
          <ArrowLeft size={14} />
          Diseñadores
        </button>

        {/* Header */}
        <div className="mb-8 flex items-start gap-3 flex-wrap">
          <div className="min-w-0">
            <h1
              className="truncate"
              style={{
                fontFamily: "var(--quasar-font-display)",
                fontSize: "25px",
                fontWeight: 600,
                lineHeight: 1.15,
                color: "var(--ink-primary)",
              }}
              title={designer.name}
            >
              {designer.name}
            </h1>
            {designer.description ? (
              <p
                className="mt-2 max-w-xl"
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "14px",
                  color: "var(--ink-muted)",
                  lineHeight: 1.5,
                }}
              >
                {designer.description}
              </p>
            ) : null}
          </div>
          {/* Badge "Candidato preliminar" (RQ-G-3 — nunca "validado"). */}
          <span
            className="mt-1 inline-flex items-center rounded-full px-3 py-1"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--warning)",
              background: "rgba(245,158,11,0.12)",
              border: "1px solid rgba(245,158,11,0.35)",
            }}
          >
            Candidato preliminar
          </span>

          {/* Primary ÚNICO de la pantalla (accent use 1): lanzar corrida de diseño. */}
          <div className="ml-auto">
            {latestVersion ? (
              <button
                onClick={() => setDesignRunFor(latestVersion)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-[14px] font-semibold transition-all"
                style={{
                  background: "var(--electric)",
                  color: "var(--surface-0)",
                  boxShadow: "var(--glow-electric)",
                }}
              >
                <Rocket size={16} />
                Lanzar corrida de diseño
              </button>
            ) : null}
          </div>
        </div>

        <Tabs defaultValue="versiones" className="gap-6">
          <TabsList>
            <TabsTrigger value="versiones">Versiones</TabsTrigger>
            <TabsTrigger value="historial">Historial de runs</TabsTrigger>
          </TabsList>

          {/* ── Tab Versiones ── */}
          <TabsContent value="versiones">
            <div
              className="rounded-xl overflow-hidden"
              style={{
                background: "var(--surface-2)",
                border: "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Versión</TableHead>
                    <TableHead>Hash</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {versions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} style={{ color: "var(--ink-muted)" }}>
                        Sin versiones en el índice.
                      </TableCell>
                    </TableRow>
                  ) : (
                    versions.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-primary)",
                          }}
                        >
                          {v.version}
                        </TableCell>
                        <TableCell
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-muted)",
                            whiteSpace: "nowrap",
                          }}
                          title={v.sha256}
                        >
                          {v.sha256 ? v.sha256.slice(0, 12) : "—"}
                        </TableCell>
                        <TableCell
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            color: "var(--ink-dim)",
                          }}
                        >
                          {formatDate(v.created_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-2">
                            <RunRowButton onClick={() => setRunFor(v)} />
                            <button
                              onClick={() => void handleExport(v.version)}
                              className="px-3 py-1.5 rounded-md text-[13px] font-medium transition-all"
                              style={{
                                background: "transparent",
                                color: "var(--ink-muted)",
                                border: "1px solid var(--surface-3)",
                              }}
                            >
                              Exportar
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          {/* ── Tab Historial de runs ── */}
          <TabsContent value="historial">
            {openDesignRun?.results?.design_run ? (
              <DesignRunDetail
                result={openDesignRun.results.design_run}
                config={openDesignRun.results.design_config}
                onBack={() => setOpenDesignRun(null)}
              />
            ) : (
              <RunHistoryTable
                versionIds={versionIds}
                refreshNonce={historyNonce}
                onOpenDesignRun={setOpenDesignRun}
              />
            )}
          </TabsContent>
        </Tabs>
      </div>

      {/* RunForm (modal de ejecución spec-driven). */}
      {runFor ? (
        <RunForm
          designerName={designer.name}
          version={runFor}
          onClose={() => setRunFor(null)}
          onRunComplete={() => setHistoryNonce((n) => n + 1)}
        />
      ) : null}

      {/* Configurador de corrida de diseño (Screen 5). */}
      {designRunFor ? (
        <DesignRunConfigurator
          designerName={designer.name}
          version={designRunFor}
          onClose={() => setDesignRunFor(null)}
          onLaunched={(runId, config, versionId, version) => {
            setDesignRunFor(null);
            setActiveRun({ runId, config, versionId, version });
          }}
        />
      ) : null}

      {/* Corrida de diseño en progreso (Screen 6) — progreso + stop limpio. */}
      {activeRun ? (
        <RunProgressPanel
          runId={activeRun.runId}
          config={activeRun.config}
          designerVersionId={activeRun.versionId}
          version={activeRun.version}
          onClose={() => setActiveRun(null)}
          onFinished={() => {
            setActiveRun(null);
            setHistoryNonce((n) => n + 1);
          }}
        />
      ) : null}
    </div>
  );
}

// Acción "Ejecutar" a densidad de fila: outline que se rellena eléctrico en hover,
// sin glow (disciplina 60/30/10 — el glow es tratamiento de héroe, no de tabla).
function RunRowButton({ onClick }: { onClick: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="px-3 py-1.5 rounded-md text-[13px] font-semibold transition-all"
      style={{
        background: hover ? "var(--electric)" : "transparent",
        color: hover ? "#0A0E14" : "var(--electric)",
        border: "1px solid rgba(58,160,255,0.45)",
      }}
    >
      Ejecutar
    </button>
  );
}
