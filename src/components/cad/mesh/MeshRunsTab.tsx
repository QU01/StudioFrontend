"use client";

// MeshRunsTab — pestaña «Mallado» del inicio CAD: corridas de mallado CFD (las de la UI y las que
// lanzó QUO, marcadas) y «Nuevo mallado» subiendo un STEP/BREP/STL al workspace. Para mallar un
// borrador se usa «Mallar CFD» en su editor (exporta el STEP antes). Lecturas tolerantes: un fallo
// de red se dice donde ocurre y se reintenta; nunca se finge una lista vacía.

import { useCallback, useEffect, useRef, useState } from "react";
import { Layers, Upload, Waypoints } from "lucide-react";
import {
  geometryLabel,
  getMeshAvailability,
  isInterruptedRun,
  listMeshRuns,
  meshStageLabel,
  uploadMeshGeometry,
  type MeshAvailability,
  type MeshRunStatus,
} from "@/lib/meshing";
import { Badge, Notice, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { openInCad } from "@/stores/cadNavigation";

export interface MeshRunsTabProps {
  active: boolean;
  onOpenRun: (runId: string) => void;
  onNewMesh: (geometryPath: string) => void;
}

const BUTTON = "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

function when(iso: string | undefined, t: Translate): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(t("cad.mesh.runs.locale"));
}

function RunCard({ run, t, onOpen }: { run: MeshRunStatus; t: Translate; onOpen: () => void }) {
  const s = run.summary;
  const verdict = s?.verdict;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex flex-col gap-2 rounded-lg p-4 text-left transition-colors hover:border-[var(--electric)]"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.08)", cursor: "pointer" }}
    >
      <div className="flex items-center gap-2">
        <Layers size={14} color="var(--electric)" aria-hidden="true" />
        <span className="truncate" style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", fontWeight: 600, color: "var(--ink-primary)" }}>
          {geometryLabel(run.geometry)}
        </span>
        <span className="flex-1" />
        {run.status === "running" ? (
          <Badge tone="dim">
            {[t("cad.mesh.runs.running"), meshStageLabel(run.stage, t)].filter(Boolean).join(" · ")}
          </Badge>
        ) : run.status === "error" ? (
          <Badge tone="err">{t(isInterruptedRun(run) ? "cad.mesh.runs.interrupted" : "cad.mesh.runs.error")}</Badge>
        ) : verdict ? (
          <Badge tone={verdict === "pass" ? "ok" : verdict === "warn" ? "warn" : "err"}>{t(`cad.mesh.verdict.${verdict}`)}</Badge>
        ) : null}
      </div>
      <span style={{ ...monoStyle, fontSize: "11.5px" }}>
        {t(`cad.mesh.setup.${run.mode ?? "external"}`)}
        {s?.elements
          ? ` · ${t(run.kind === "fem" ? "cad.mesh.fem.elementsN" : "cad.mesh.runs.cells", { n: s.elements.total.toLocaleString() })}`
          : ""}
        {run.outputs?.length ? ` · ${run.outputs.join(", ")}` : ""}
      </span>
      <div className="flex items-center gap-2">
        <span style={{ ...monoStyle, fontSize: "10.5px", color: "var(--ink-dim)" }}>
          {run.run_id} · {when(run.started_at, t)}
        </span>
        <span className="flex-1" />
        {run.recovered ? <Badge tone="dim">{t("cad.mesh.runs.recovered")}</Badge> : null}
        {run.origin === "quo" ? <Badge tone="dim">QUO</Badge> : null}
      </div>
      {run.status === "error" && run.error?.message ? (
        <span className="line-clamp-2" style={{ ...monoStyle, fontSize: "11px", color: "var(--error)" }}>
          {run.error.message}
        </span>
      ) : null}
    </button>
  );
}

export function MeshRunsTab({ active, onOpenRun, onNewMesh }: MeshRunsTabProps) {
  const t = useT();
  const [runs, setRuns] = useState<MeshRunStatus[] | null | "error">(null);
  const [avail, setAvail] = useState<MeshAvailability | null>(null);
  const [tick, setTick] = useState(0);
  const [upload, setUpload] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void (async () => {
      const [list, a] = await Promise.all([listMeshRuns(60), getMeshAvailability()]);
      if (cancelled) return;
      setRuns(list ?? "error");
      setAvail(a);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, tick]);

  // Mientras haya corridas en marcha, se refresca la lista.
  const running = Array.isArray(runs) && runs.some((r) => r.status === "running");
  useEffect(() => {
    if (!active || !running) return;
    const id = setInterval(() => setTick((n) => n + 1), 3000);
    return () => clearInterval(id);
  }, [active, running]);

  const onFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setUpload({ busy: true, error: null });
      const out = await uploadMeshGeometry(file);
      if ("error" in out) {
        setUpload({ busy: false, error: out.error });
        return;
      }
      setUpload({ busy: false, error: null });
      onNewMesh(out.path);
    },
    [onNewMesh],
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="max-w-2xl" style={{ ...monoStyle, fontSize: "12px", lineHeight: 1.6 }}>
          {t("cad.mesh.runs.intro")}
        </span>
        <span className="flex-1" />
        <input
          ref={fileRef}
          type="file"
          accept=".step,.stp,.brep,.stl"
          className="hidden"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          data-testid="open-mdao"
          onClick={() => openInCad({ kind: "mdao" })}
          className={BUTTON}
          style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", background: "var(--surface-2)", color: "var(--ink-primary)", border: "1px solid rgba(255,255,255,0.10)" }}
        >
          <Waypoints size={14} aria-hidden="true" />
          {t("mdao.open")}
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={upload.busy || (avail !== null && !avail.available)}
          className={BUTTON}
          style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", fontWeight: 600, background: "var(--electric)", color: "var(--surface-0)", border: "1px solid var(--electric)" }}
        >
          <Upload size={14} aria-hidden="true" />
          {upload.busy ? t("cad.mesh.runs.uploading") : t("cad.mesh.runs.newMesh")}
        </button>
      </div>
      {avail !== null && !avail.available ? (
        <Notice tone="err">
          {t("cad.mesh.studio.unavailable", { reason: avail.reason ?? "—" })}
          {avail.remedy ? `\n${avail.remedy}` : ""}
        </Notice>
      ) : null}
      {upload.error ? <Notice tone="err">{t("cad.mesh.runs.uploadFailed", { error: upload.error })}</Notice> : null}
      {runs === null ? (
        <span style={{ ...monoStyle, fontSize: "12px" }}>{t("cad.mesh.runs.loading")}</span>
      ) : runs === "error" ? (
        <Notice tone="err">
          {t("cad.mesh.runs.loadError")}{" "}
          <button type="button" onClick={() => setTick((n) => n + 1)} style={{ textDecoration: "underline", background: "none", border: "none", color: "inherit", cursor: "pointer" }}>
            {t("cad.mesh.runs.retry")}
          </button>
        </Notice>
      ) : runs.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg px-6 py-12 text-center" style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}>
          <Layers size={22} color="var(--ink-dim)" aria-hidden="true" />
          <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "15px", fontWeight: 600, color: "var(--ink-primary)" }}>{t("cad.mesh.runs.emptyHeading")}</span>
          <span className="max-w-xl" style={{ ...monoStyle, fontSize: "12px", lineHeight: 1.6 }}>{t("cad.mesh.runs.emptyBody")}</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {runs.map((r) => (
            <RunCard key={r.run_id} run={r} t={t} onOpen={() => onOpenRun(r.run_id)} />
          ))}
        </div>
      )}
    </div>
  );
}

export default MeshRunsTab;
