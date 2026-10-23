"use client";

// CfdExtractInspector — inspector de la pantalla 2 «Extraer volumen de fluido» (plan CFD nativo, 5.4).
//
// «1 · Bocas»: una tarjeta por boca con su papel (Entrada / Salida / Pared), el intercambio de entrada
// y salida y la elección de caras de tapa a mano (en el visor o por id). Una boca que no se puede tapar
// sale como tarjeta de error con la causa, el id de su cara y dos salidas: «Elegir caras de tapa» o
// «Tratar como pared cerrada». «2 · Cavidad»: volumen y número de cavidades. Al pie, «Volver a externo»
// y «Crear sólido de fluido», que avisa antes de guardar la pieza nueva del CAD.

import { useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, ArrowLeftRight, Droplets, Loader2, MousePointerClick, RotateCcw, X, XCircle } from "lucide-react";
import {
  MOUTH_ROLES,
  confirmBlock,
  fmtVolume,
  parseFaceIds,
  roleCounts,
  roleOf,
  shapeText,
  swapRoles,
  type FluidExtractResult,
  type FluidIssue,
  type FluidMouth,
  type MouthRole,
} from "@/lib/cfdExtract";
import { FLOW_AXES } from "@/lib/cfdDomain";
import type { FlowDirection } from "@/lib/meshing";
import { inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import type { UseFluidExtract } from "./useFluidExtract";

export const ROLE_COLORS: Record<MouthRole | "error", string> = {
  inlet: "#3AA0FF",
  outlet: "#F59E0B",
  wall: "#B0BEC5",
  error: "#EF4444",
};

const box: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 10,
  padding: "12px 14px",
  borderRadius: 10,
  background: "var(--surface-1)",
  border: "1px solid rgba(255,255,255,0.06)",
};
const hint: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
const ghost: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  color: "var(--ink-muted)",
  background: "transparent",
  border: "1px solid var(--surface-3)",
};
const cta: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  color: "#0A0E14",
  background: "var(--electric)",
  border: "1px solid var(--electric)",
};
const BTN = "inline-flex h-8 items-center gap-2 rounded-md px-3 disabled:opacity-50";

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={box}>
      <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{title}</span>
      {children}
    </section>
  );
}

export interface CfdExtractInspectorProps {
  ex: UseFluidExtract;
  flowAxis: FlowDirection;
  onFlowAxis: (axis: FlowDirection) => void;
  picking: boolean;
  onPicking: (on: boolean) => void;
  /** Nombre de la pieza de origen (para el nombre por defecto de la nueva). */
  partName: string | null;
  disabled?: boolean;
  onBack: () => void;
  onCreated: (result: FluidExtractResult) => void;
}

function MouthCard({ m, n, role, ex, disabled, onPicking }: { m: FluidMouth; n: number; role: MouthRole; ex: UseFluidExtract; disabled?: boolean; onPicking: (on: boolean) => void }) {
  const t = useT();
  const shapes = {
    circle: t("cad.cfd.extract.shape_circle"),
    ellipse: t("cad.cfd.extract.shape_ellipse"),
    rectangle: t("cad.cfd.extract.shape_rectangle"),
    polygon: t("cad.cfd.extract.shape_polygon"),
    other: t("cad.cfd.extract.shape_other"),
  };
  const err = m.status === "error";
  const color = err ? ROLE_COLORS.error : ROLE_COLORS[role];
  return (
    <div
      data-testid="cfd-mouth"
      data-mouth={m.id}
      data-role={role}
      data-status={m.status}
      role={err ? "alert" : undefined}
      className="flex flex-col gap-2 rounded-md p-2.5"
      style={{ border: `1px solid ${color}`, background: err ? "rgba(239,68,68,0.08)" : "var(--surface-0)" }}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full" style={{ ...monoStyle, fontSize: "11px", color: "#0A0E14", background: color }}>
          {n}
        </span>
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}>
          {err ? t("cad.cfd.extract.errorTitle", { n }) : t("cad.cfd.extract.mouthN", { n })}
        </span>
        <span className="flex-1" />
        <span style={hint}>{t("cad.cfd.extract.face", { id: m.face })}</span>
      </div>
      <span style={hint}>
        {shapeText(m.shape, shapes)}
        {m.manual ? ` · ${t("cad.cfd.extract.manual")}` : ""}
        {m.proposed_role && !err ? ` · ${t("cad.cfd.extract.proposed", { role: t(`cad.cfd.extract.role_${m.proposed_role}`) })}` : ""}
      </span>
      {err ? (
        <>
          <span className="flex items-start gap-1.5" style={{ ...hint, color: "var(--ink-muted)" }}>
            <XCircle size={13} color={ROLE_COLORS.error} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            {m.error?.code === "boca_no_plana" ? t("cad.cfd.extract.err_boca_no_plana", { face: m.face }) : (m.error?.message ?? "—")}
          </span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} style={ghost} disabled={disabled} onClick={() => onPicking(true)}>
              <MousePointerClick size={13} aria-hidden="true" />
              {t("cad.cfd.extract.chooseCaps")}
            </button>
            <button type="button" className={BTN} style={ghost} disabled={disabled} onClick={() => ex.setRole(m.id, "wall")}>
              {t("cad.cfd.extract.treatWall")}
            </button>
          </div>
        </>
      ) : (
        <div className="flex gap-1" role="group" aria-label={t("cad.cfd.extract.mouthN", { n })}>
          {MOUTH_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={role === r}
              disabled={disabled}
              onClick={() => ex.setRole(m.id, r)}
              className="rounded-full px-2.5 py-1 disabled:opacity-50"
              style={{
                ...monoStyle,
                fontSize: "11px",
                color: role === r ? "var(--ink-primary)" : "var(--ink-muted)",
                background: role === r ? `${ROLE_COLORS[r]}22` : "transparent",
                border: `1px solid ${role === r ? ROLE_COLORS[r] : "rgba(255,255,255,0.10)"}`,
              }}
            >
              {t(`cad.cfd.extract.role_${r}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Issue({ issue, tone }: { issue: FluidIssue; tone: "warn" | "err" }) {
  const t = useT();
  const text =
    issue.code === "sin_cavidad"
      ? t("cad.cfd.extract.noCavity")
      : issue.code === "sin_inlet" || issue.code === "sin_outlet"
        ? t(`cad.cfd.extract.warn_${issue.code}`)
        : issue.message;
  const Icon = tone === "err" ? XCircle : AlertTriangle;
  return (
    <span data-issue={issue.code} role={tone === "err" ? "alert" : "status"} className="flex items-start gap-1.5" style={{ ...hint, color: "var(--ink-muted)" }}>
      <Icon size={13} color={tone === "err" ? ROLE_COLORS.error : "var(--warning)"} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
      {text}
    </span>
  );
}

export function CfdExtractInspector({ ex, flowAxis, onFlowAxis, picking, onPicking, partName, disabled, onBack, onCreated }: CfdExtractInspectorProps) {
  const t = useT();
  const [faceText, setFaceText] = useState("");
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const r = ex.result;
  const mouths = r?.mouths ?? [];
  const counts = roleCounts(mouths, ex.roles);
  const block = confirmBlock(r, ex.roles);
  const busy = disabled || ex.confirming;
  const defaultName = t("cad.cfd.extract.defaultName", { part: partName ?? "—" });

  const create = async () => {
    const out = await ex.confirm(name ?? defaultName);
    if (out) {
      setAsking(false);
      onCreated(out);
    }
  };

  return (
    <div className="flex flex-col gap-3" data-testid="cfd-extract-inspector">
      <section style={{ ...box, border: "1px solid rgba(58,160,255,0.30)" }}>
        <span className="flex items-center gap-2" style={{ ...labelStyle, color: "var(--ink-primary)" }}>
          <Droplets size={14} color="var(--electric)" aria-hidden="true" />
          {t("cad.cfd.extract.title")}
        </span>
        <span style={hint}>{t("cad.cfd.extract.intro")}</span>
        {ex.loading ? (
          <span role="status" className="flex items-center gap-2" style={hint}>
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            {t("cad.cfd.extract.loading")}
          </span>
        ) : null}
        {ex.error && !ex.loading ? (
          <div className="flex flex-col gap-2" role="alert" data-testid="cfd-extract-failed">
            <span style={{ ...hint, color: "var(--ink-muted)" }}>{t("cad.cfd.extract.failed", { error: ex.error })}</span>
            <button type="button" className={BTN} style={ghost} onClick={ex.retry} disabled={busy}>
              <RotateCcw size={13} aria-hidden="true" />
              {t("cad.cfd.extract.retry")}
            </button>
          </div>
        ) : null}
      </section>

      <Block title={t("cad.cfd.extract.flow")}>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("cad.cfd.extract.flow")}>
          {FLOW_AXES.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={flowAxis === a}
              disabled={busy}
              onClick={() => onFlowAxis(a)}
              className="rounded-md px-2 py-1 disabled:opacity-50"
              style={{ ...monoStyle, fontSize: "11px", minWidth: 36, color: flowAxis === a ? "var(--ink-primary)" : "var(--ink-muted)", border: `1px solid ${flowAxis === a ? "var(--electric)" : "rgba(255,255,255,0.10)"}`, background: "transparent" }}
            >
              {a.toUpperCase()}
            </button>
          ))}
        </div>
        <span style={hint}>{t("cad.cfd.extract.flowHint")}</span>
      </Block>

      <Block title={t("cad.cfd.extract.mouths")}>
        {r && mouths.length === 0 ? <span style={hint}>{t("cad.cfd.extract.noMouths")}</span> : null}
        {mouths.map((m, i) => (
          <MouthCard key={m.id} m={m} n={i + 1} role={roleOf(m, ex.roles)} ex={ex} disabled={busy} onPicking={onPicking} />
        ))}
        {r && r.ignored_openings.length > 0 ? <span style={hint}>{t("cad.cfd.extract.ignored", { n: r.ignored_openings.length })}</span> : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BTN}
            style={ghost}
            disabled={busy || counts.inlet + counts.outlet === 0}
            onClick={() => ex.setRoles(swapRoles(mouths, ex.roles))}
          >
            <ArrowLeftRight size={13} aria-hidden="true" />
            {t("cad.cfd.extract.swap")}
          </button>
          <button type="button" className={BTN} style={{ ...ghost, borderColor: picking ? "var(--electric)" : "var(--surface-3)" }} aria-pressed={picking} disabled={busy} onClick={() => onPicking(!picking)}>
            <MousePointerClick size={13} aria-hidden="true" />
            {picking ? t("cad.cfd.extract.pickStop") : t("cad.cfd.extract.pick")}
          </button>
        </div>
        {picking ? <span style={hint}>{t("cad.cfd.extract.picking")}</span> : null}
        <label className="flex flex-col gap-1" style={hint}>
          {t("cad.cfd.extract.facesLabel")}
          <span className="flex gap-2">
            <input
              id="cfd-cap-faces"
              value={faceText}
              placeholder={t("cad.cfd.extract.facesPlaceholder")}
              disabled={busy}
              onChange={(e) => setFaceText(e.target.value)}
              style={{ ...inputStyle, padding: "6px 8px", fontSize: "12px", flex: 1 }}
            />
            <button
              type="button"
              className={BTN}
              style={ghost}
              disabled={busy || parseFaceIds(faceText).length === 0}
              onClick={() => {
                ex.addFaces(parseFaceIds(faceText));
                setFaceText("");
              }}
            >
              {t("cad.cfd.extract.addFaces")}
            </button>
          </span>
        </label>
        {ex.mouthFaces.length > 0 ? (
          <div className="flex flex-wrap gap-1" data-testid="cfd-cap-faces">
            {ex.mouthFaces.map((f) => (
              <button key={f} type="button" disabled={busy} onClick={() => ex.removeFace(f)} aria-label={t("cad.cfd.extract.removeFace", { id: f })} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={{ ...ghost, fontSize: "11px" }}>
                {f}
                <X size={11} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : null}
      </Block>

      <Block title={t("cad.cfd.extract.cavity")}>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1" style={{ ...monoStyle, fontSize: "12px" }}>
          <dt style={{ color: "var(--ink-dim)" }}>{t("cad.cfd.extract.volume")}</dt>
          <dd data-testid="cfd-fluid-volume" style={{ color: "var(--ink-primary)" }}>{r ? fmtVolume(r.fluid_volume) : "—"}</dd>
          <dt style={{ color: "var(--ink-dim)" }}>{t("cad.cfd.extract.cavities")}</dt>
          <dd data-testid="cfd-cavities" style={{ color: "var(--ink-primary)" }}>{r ? r.cavities.length : "—"}</dd>
        </dl>
        {r?.errors.filter((e) => !e.mouth).map((e) => <Issue key={e.code} issue={e} tone="err" />)}
        {r?.warnings.map((w) =>
          w.code === "varias_cavidades" ? (
            <Issue key={w.code} issue={{ ...w, message: t("cad.cfd.extract.warn_varias_cavidades", { n: r.cavities.length }) }} tone="warn" />
          ) : (
            <Issue key={w.code} issue={w} tone="warn" />
          ),
        )}
      </Block>

      {asking ? (
        <section style={{ ...box, border: "1px solid rgba(58,160,255,0.30)" }} data-testid="cfd-extract-confirm">
          <span style={{ ...labelStyle, color: "var(--ink-primary)" }}>{t("cad.cfd.extract.confirmTitle")}</span>
          <span style={{ ...hint, color: "var(--ink-muted)" }}>{t("cad.cfd.extract.confirmBody")}</span>
          <label className="flex flex-col gap-1" style={hint}>
            {t("cad.cfd.extract.name")}
            <input id="cfd-fluid-name" value={name ?? defaultName} disabled={busy} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, padding: "6px 8px", fontSize: "12px" }} />
          </label>
          {ex.confirmError ? (
            <span role="alert" style={{ ...hint, color: "var(--ink-muted)" }}>
              {ex.confirmError}
            </span>
          ) : null}
          <div className="flex gap-2">
            <button type="button" className={BTN} style={ghost} disabled={ex.confirming} onClick={() => setAsking(false)}>
              {t("cad.cfd.extract.cancel")}
            </button>
            <button type="button" className={`${BTN} flex-1 justify-center`} style={cta} disabled={busy || block !== null} onClick={() => void create()}>
              {ex.confirming ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              {ex.confirming ? t("cad.cfd.extract.creating") : t("cad.cfd.extract.confirm")}
            </button>
          </div>
        </section>
      ) : null}

      {block && block !== "pending" ? <span style={hint}>{t(`cad.cfd.extract.blocked_${block}`)}</span> : null}
      <div className="flex gap-2">
        <button type="button" onClick={onBack} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-md px-3" style={ghost}>
          {t("cad.cfd.extract.back")}
        </button>
        <button
          type="button"
          onClick={() => setAsking(true)}
          disabled={busy || block !== null || asking}
          title={block ? t(`cad.cfd.extract.blocked_${block}`) : undefined}
          className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md px-3 disabled:opacity-50"
          style={cta}
        >
          <Droplets size={14} aria-hidden="true" />
          {t("cad.cfd.extract.create")}
        </button>
      </div>
    </div>
  );
}
