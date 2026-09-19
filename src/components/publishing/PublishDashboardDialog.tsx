"use client";

/**
 * "Publicar" del Dashboard Builder (PUB-4). Resuelve los snapshots con las corridas que
 * el builder ya tiene, deja al autor elegir qué fuentes congelar para cada CustomJS que
 * use `api.sources`, y hace el POST a `dashboards/<id>/publish/`.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthContext";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
import {
  buildDashboardSnapshot,
  publicDashboardUrl,
  publishDashboard,
  usesSources,
  type PublishedDashboardFull,
  type SnapshotOptions,
  type SnapshotReport,
} from "@/lib/publishing";
import type { DashboardDef, RunSummary } from "@/components/dashboard-builder/types";
import { PublishDialog, type PublishFormValues } from "./PublishDialog";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  dashboard: DashboardDef;
  runs: RunSummary[];
  /** Publicación previa de este dashboard (para precargar slug/visibilidad). */
  previous?: { slug: string; visibility: "public" | "unlisted"; license: string; summary: string } | null;
  onPublished?: (pub: PublishedDashboardFull) => void;
}

const SOURCE_LABELS: Array<{ key: keyof SnapshotOptions; label: string }> = [
  { key: "boundRun", label: "Corrida del widget" },
  { key: "designRuns", label: "Corridas de diseño (hasta 8)" },
  { key: "datasetPreview", label: "Vista previa del dataset activo" },
  { key: "datasetProfile", label: "Perfil del dataset activo" },
];

export function PublishDashboardDialog({ isOpen, onClose, dashboard, runs, previous, onPublished }: Props) {
  const { user } = useAuth();
  const customJsWithSources = useMemo(() => dashboard.widgets.filter(usesSources), [dashboard.widgets]);
  // Opt-in por fuente para cada CustomJS que use api.sources; por defecto sólo su corrida.
  const [overrides, setOverrides] = useState<Record<string, SnapshotOptions>>({});
  const optsById = useMemo(() => {
    const out: Record<string, SnapshotOptions> = {};
    for (const w of customJsWithSources) out[w.id] = { boundRun: true, ...overrides[w.id] };
    return out;
  }, [customJsWithSources, overrides]);

  // Resultado del snapshot ligado a la petición que lo produjo: si cambian los inputs se
  // vuelve a calcular y el anterior se descarta (sin setState síncrono en el efecto).
  type Frozen = Awaited<ReturnType<typeof buildDashboardSnapshot>>;
  const [result, setResult] = useState<{ key: string; value: Frozen } | null>(null);
  const requestKey = useMemo(
    () => (isOpen ? JSON.stringify([dashboard.widgets, runs.map((r) => r.id), optsById]) : ""),
    [isOpen, dashboard.widgets, runs, optsById],
  );

  useEffect(() => {
    if (!requestKey) return;
    let cancelled = false;
    buildDashboardSnapshot(dashboard.widgets, runs, optsById).then((value) => {
      if (!cancelled) setResult({ key: requestKey, value });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const current = result && result.key === requestKey ? result.value : null;
  const computing = Boolean(requestKey) && current === null;
  const report: SnapshotReport | null = current?.report ?? null;
  const frozen = useMemo(() => current?.widgets ?? [], [current]);

  const blocked = !dashboard.id
    ? "Guarda el dashboard antes de publicarlo."
    : user && user.is_active === false
      ? "Tu cuenta aún no está activada."
      : null;

  const onConfirm = useCallback(async (values: PublishFormValues) => {
    if (!dashboard.id) return;
    const pub = await publishDashboard(dashboard.id, {
      slug: values.slug,
      title: values.title,
      summary: values.summary,
      visibility: values.visibility,
      license: values.license,
      layout: dashboard.layout,
      widgets: frozen,
    });
    const url = user ? publicDashboardUrl(PUBLIC_SITE_BASE, user.username, pub.slug) : null;
    toast.success(`Dashboard publicado (v${pub.version})`, {
      description: url ?? undefined,
      action: url ? { label: "Abrir", onClick: () => window.open(url, "_blank", "noopener") } : undefined,
    });
    onPublished?.(pub);
    onClose();
  }, [dashboard.id, dashboard.layout, frozen, user, onPublished, onClose]);

  return (
    <PublishDialog
      isOpen={isOpen}
      onClose={onClose}
      heading={previous ? "Republicar dashboard" : "Publicar dashboard"}
      initial={{
        title: dashboard.name,
        slug: previous?.slug,
        visibility: previous?.visibility,
        license: previous?.license,
        summary: previous?.summary,
      }}
      report={report}
      computing={computing}
      blocked={blocked}
      urlPreview={user ? (slug) => publicDashboardUrl(PUBLIC_SITE_BASE, user.username, slug) : undefined}
      onConfirm={onConfirm}
      confirmLabel={previous ? "Republicar" : "Publicar"}
    >
      {customJsWithSources.length > 0 && (
        <div className="rounded-lg border border-white/10 p-3 flex flex-col gap-2">
          <div className="text-xs font-semibold text-white/50 uppercase tracking-wider">Fuentes a congelar para los widgets CustomJS</div>
          <p className="text-[12px] text-white/40">Estos widgets llaman a <code>api.sources</code>. En la web pública no hay Studio detrás: sólo verán lo que congeles aquí.</p>
          {customJsWithSources.map((w) => (
            <div key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-white/70">
              <span className="font-medium text-white/80 min-w-[120px] truncate">{(w.config.title as string) || w.id}</span>
              {SOURCE_LABELS.map(({ key, label }) => (
                <label key={key} className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(optsById[w.id]?.[key])}
                    onChange={(e) => setOverrides((o) => ({ ...o, [w.id]: { ...o[w.id], [key]: e.target.checked } }))}
                  />
                  {label}
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
    </PublishDialog>
  );
}
