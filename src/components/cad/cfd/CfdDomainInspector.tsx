"use client";

// CfdDomainInspector — inspector «Dominio» de la pantalla 1 del caso CFD (plan CFD nativo, fase 4).
//
// Sustituye al `<select>` de dirección de `MeshSetupForm`: tipo de flujo (Externo / Interno; Interno
// lleva a la pantalla 2, «Extraer volumen de fluido»), dirección por eje base + α + β con la lectura
// del vector unitario, y recinto alineado o girado con sus márgenes en múltiplos de L. Escribe la
// petición `cfd-mesh/1.1` con `applyDomain`; la geometría y los avisos salen de `lib/cfdDomain.ts`.

import { type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, Droplets, Info, Layers, RotateCcw, XCircle } from "lucide-react";
import type { CfdMeshRequest } from "@/lib/meshing";
import {
  ANGLE_LIMIT_DEG,
  upCandidates,
  upOf,
  AXIS_VEC,
  DEFAULT_MARGINS,
  FLOW_AXES,
  UNIT_BODY,
  applyDomain,
  cross,
  defaultUp,
  domainWarnings,
  enclosureBox,
  flowVector,
  fmtDeg,
  fmtVec,
  nearestAxis,
  readFlow,
  type CfdEngine,
  type DomainWarning,
  type EnclosureMargins,
  type EnclosureOrientation,
  type FlowKind,
  type FlowState,
} from "@/lib/cfdDomain";
import { setPerSolid } from "@/lib/meshing";
import { inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

const box: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 10,
  padding: "12px 14px",
  borderRadius: 10,
  background: "var(--surface-1)",
  border: "1px solid rgba(255,255,255,0.06)",
};
const small: CSSProperties = { ...inputStyle, padding: "6px 8px", fontSize: "12px" };
const hint: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={box}>
      <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{title}</span>
      {children}
    </section>
  );
}

function Pill({ on, onClick, disabled, children, label }: { on: boolean; onClick: () => void; disabled?: boolean; children: ReactNode; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-50"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: on ? "var(--ink-primary)" : "var(--ink-muted)",
        background: on ? "rgba(58,160,255,0.10)" : "var(--surface-2)",
        border: `1px solid ${on ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      {children}
    </button>
  );
}

function AngleSlider({ id, label, title, value, onChange, disabled }: { id: string; label: string; title: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-1" title={title}>
      <label htmlFor={id} className="flex items-center gap-2" style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
        <span className="flex-1">{label}</span>
        <span data-testid={`${id}-value`} style={{ color: "var(--ink-primary)" }}>
          {fmtDeg(value)}
        </span>
      </label>
      <div className="flex items-center gap-2">
      <input
        id={id}
        type="range"
        min={-ANGLE_LIMIT_DEG}
        max={ANGLE_LIMIT_DEG}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ accentColor: "var(--electric)", flex: 1 }}
      />
      <input
        type="number"
        aria-label={label}
        data-testid={`${id}-input`}
        min={-ANGLE_LIMIT_DEG}
        max={ANGLE_LIMIT_DEG}
        step={0.1}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const x = Number(e.target.value);
          if (Number.isFinite(x)) onChange(Math.max(-ANGLE_LIMIT_DEG, Math.min(ANGLE_LIMIT_DEG, Math.round(x * 100) / 100)));
        }}
        style={{ ...monoStyle, fontSize: "12px", width: 64, padding: "2px 6px", background: "var(--surface-2)",
                 color: "var(--ink-primary)", border: "1px solid rgba(255,255,255,0.10)", borderRadius: 6 }}
      />
      </div>
    </div>
  );
}

export interface FlowDirectionControlProps {
  flow: FlowState;
  onChange: (next: FlowState) => void;
  disabled?: boolean;
}

/** Seis botones de eje, deslizadores de α y β (±30°) y la lectura del vector unitario. */
export function FlowDirectionControl({ flow, onChange, disabled }: FlowDirectionControlProps) {
  const t = useT();
  const v = flowVector(flow.axis, flow.alpha, flow.beta, flow.up);
  const up = upOf(flow.axis, flow.up);
  const side = nearestAxis(cross(AXIS_VEC[up], AXIS_VEC[flow.axis]));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span style={hint}>{t("cad.cfd.domain.axes")}</span>
        <div className="grid grid-cols-6 gap-1" role="group" aria-label={t("cad.cfd.domain.axes")}>
          {FLOW_AXES.map((a) => (
            <Pill key={a} on={flow.axis === a} disabled={disabled} onClick={() => onChange({ ...flow, axis: a, up: flow.up && flow.up[1] !== a[1] ? flow.up : null })}>
              {a.toUpperCase()}
            </Pill>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1" title={t("cad.cfd.domain.upHint")}>
        <span style={hint}>{t("cad.cfd.domain.up")}</span>
        <div className="grid grid-cols-4 gap-1" role="group" aria-label={t("cad.cfd.domain.up")} data-testid="cfd-flow-up">
          {upCandidates(flow.axis).map((a) => (
            <Pill key={a} on={up === a} disabled={disabled} onClick={() => onChange({ ...flow, up: a === defaultUp(flow.axis) ? null : a })}>
              {a.toUpperCase()}
            </Pill>
          ))}
        </div>
      </div>
      <AngleSlider
        id="cfd-alpha"
        label={t("cad.cfd.domain.alpha")}
        title={t("cad.cfd.domain.alphaHint", { up: up.toUpperCase() })}
        value={flow.alpha}
        disabled={disabled}
        onChange={(alpha) => onChange({ ...flow, alpha })}
      />
      <AngleSlider
        id="cfd-beta"
        label={t("cad.cfd.domain.beta")}
        title={t("cad.cfd.domain.betaHint", { side: side.toUpperCase() })}
        value={flow.beta}
        disabled={disabled}
        onChange={(beta) => onChange({ ...flow, beta })}
      />
      <div className="flex items-center gap-2" style={{ ...monoStyle, fontSize: "12px" }}>
        <span style={{ color: "var(--ink-dim)" }}>{t("cad.cfd.domain.vector")}</span>
        <span className="flex-1" />
        <span data-testid="cfd-flow-vector" style={{ color: "var(--ink-primary)" }}>
          {fmtVec(v)}
        </span>
      </div>
    </div>
  );
}

export interface EnclosureControlProps {
  orientation: EnclosureOrientation;
  margins: EnclosureMargins;
  bodyLength: number | null;
  onChange: (next: { orientation: EnclosureOrientation; margins: EnclosureMargins }) => void;
  disabled?: boolean;
}

/** Orientación del recinto y márgenes aguas arriba, aguas abajo y lateral en múltiplos de L. */
export function EnclosureControl({ orientation, margins, bodyLength, onChange, disabled }: EnclosureControlProps) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("cad.cfd.domain.orientation")}>
        {(["axis", "flow"] as const).map((o) => (
          <Pill key={o} on={orientation === o} disabled={disabled} onClick={() => onChange({ orientation: o, margins })}>
            {t(`cad.cfd.domain.orientation_${o}`)}
          </Pill>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(["upstream", "downstream", "lateral"] as const).map((k) => (
          <label key={k} className="flex min-w-0 flex-col gap-1">
            <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t(`cad.cfd.domain.${k}`)}</span>
            <span className="flex items-center gap-1">
              <input
                type="number"
                min={0.1}
                step={0.5}
                value={margins[k]}
                disabled={disabled}
                aria-label={t(`cad.cfd.domain.${k}`)}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n > 0) onChange({ orientation, margins: { ...margins, [k]: n } });
                }}
                style={{ ...small, width: "100%" }}
              />
              <span style={{ ...monoStyle, fontSize: "11px" }}>L</span>
            </span>
          </label>
        ))}
      </div>
      <span style={hint}>
        {bodyLength ? t("cad.cfd.domain.margins", { L: `${(bodyLength * 1000).toPrecision(4)} mm` }) : t("cad.cfd.domain.marginsUnmeasured")}
      </span>
    </div>
  );
}

function WarningLine({ w }: { w: DomainWarning }) {
  const t = useT();
  const color = w.tone === "err" ? "#EF4444" : w.tone === "warn" ? "#F59E0B" : "var(--cyan, #5CC8E8)";
  const Icon = w.tone === "err" ? XCircle : w.tone === "warn" ? AlertTriangle : Info;
  return (
    <div role={w.tone === "info" ? "note" : "alert"} data-warning={w.code} className="flex gap-2 rounded-md px-2 py-1.5"
      style={{ ...monoStyle, fontSize: "11.5px", lineHeight: 1.5, color: "var(--ink-muted)", border: `1px solid ${color}`, background: "var(--surface-0)" }}>
      <Icon size={14} color={color} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
      <span>{t(`cad.cfd.domain.warn_${w.code}`, { angle: fmtDeg(w.angle) })}</span>
    </div>
  );
}

export interface CfdDomainInspectorProps {
  req: CfdMeshRequest;
  onChange: (next: CfdMeshRequest) => void;
  engine: CfdEngine;
  bodyLength: number | null;
  disabled?: boolean;
  /** «Interno» lleva a la pantalla 2 (extraer el volumen de fluido); también el botón del bloque «Volumen de fluido». */
  onInternal?: () => void;
  onTurbo?: () => void;
  /** Resumen de la pieza de fluido extraída (o null si el CAD se malla tal cual). */
  fluidPart?: string | null;
  onMesh?: () => void;
  meshDisabled?: boolean;
  meshTitle?: string;
}

export function CfdDomainInspector({ req, onChange, engine, bodyLength, disabled, onInternal, onTurbo, fluidPart, onMesh, meshDisabled, meshTitle }: CfdDomainInspectorProps) {
  const t = useT();
  const kind: FlowKind = req.domain.mode;
  const flow = readFlow(req.domain.flow_direction);
  const orientation: EnclosureOrientation = req.domain.enclosure.orientation ?? "axis";
  const margins: EnclosureMargins = {
    upstream: req.domain.enclosure.upstream,
    downstream: req.domain.enclosure.downstream,
    lateral: req.domain.enclosure.lateral,
  };
  const write = (p: Partial<{ kind: FlowKind; flow: FlowState; orientation: EnclosureOrientation; margins: EnclosureMargins }>) =>
    onChange(applyDomain(req, { kind, flow, orientation, margins, ...p }));

  const v = flowVector(flow.axis, flow.alpha, flow.beta, flow.up);
  const warnings = domainWarnings({ kind, engine, axis: flow.axis, v, orientation });
  const counts = { inlet: 0, outlet: 0, farfield: 0 };
  for (const f of enclosureBox(UNIT_BODY, 1, flow.axis, v, orientation, margins).faces) counts[f.label] += 1;

  const reset = () => {
    onChange(applyDomain(req, { kind: "external", flow: { axis: "+x", alpha: 0, beta: 0 }, orientation: "axis", margins: DEFAULT_MARGINS }));
  };

  return (
    <div className="flex flex-col gap-3" data-testid="cfd-domain-inspector">
      <Block title={t("cad.cfd.domain.kind")}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("cad.cfd.domain.kind")}>
          <Pill on={kind === "external"} disabled={disabled} onClick={() => write({ kind: "external" })}>
            {t("cad.cfd.domain.external")}
          </Pill>
          <Pill
            on={kind === "internal"}
            disabled={disabled}
            onClick={() => {
              write({ kind: "internal" });
              onInternal?.();
            }}
          >
            {t("cad.cfd.domain.internal")}
          </Pill>
          {onTurbo && <Pill on={false} disabled={disabled} onClick={onTurbo}>{t("cad.turbo.title")}</Pill>}
        </div>
      </Block>
      {kind === "external" ? (
        <>
          <Block title={t("cad.cfd.domain.direction")}>
            <FlowDirectionControl flow={flow} disabled={disabled} onChange={(f) => write({ flow: f })} />
          </Block>
          <Block title={t("cad.cfd.domain.enclosure")}>
            <EnclosureControl
              orientation={orientation}
              margins={margins}
              bodyLength={bodyLength}
              disabled={disabled}
              onChange={(e) => write({ orientation: e.orientation, margins: e.margins })}
            />
            <span data-testid="cfd-face-counts" style={hint}>
              {t("cad.cfd.domain.faces", counts)}
            </span>
          </Block>
          {warnings.map((w) => (
            <WarningLine key={w.code} w={w} />
          ))}
        </>
      ) : (
        <>
        <Block title={t("cad.mesh.setup.perSolid")}>
          <div className="flex gap-2" role="group" aria-label={t("cad.mesh.setup.perSolid")}>
            <Pill on={req.volume_regions !== "per_solid"} disabled={disabled} onClick={() => onChange(setPerSolid(req, false))}>
              {t("cad.mesh.setup.off")}
            </Pill>
            <Pill on={req.volume_regions === "per_solid"} disabled={disabled} onClick={() => onChange(setPerSolid(req, true))}>
              {t("cad.mesh.setup.on")}
            </Pill>
          </div>
          <span style={hint} data-testid="cfd-per-solid-hint">{t("cad.mesh.setup.perSolidHint")}</span>
        </Block>
        <Block title={t("cad.cfd.extract.fluidTitle")}>
          <span data-testid="cfd-fluid-part" style={{ ...hint, color: "var(--ink-muted)" }}>
            {fluidPart ?? t("cad.cfd.extract.fluidNone")}
          </span>
          {onInternal ? (
            <button type="button" onClick={onInternal} disabled={disabled} className="inline-flex h-8 items-center gap-2 self-start rounded-md px-3" style={ghost}>
              <Droplets size={13} aria-hidden="true" />
              {t("cad.cfd.extract.openExtract")}
            </button>
          ) : null}
        </Block>
        </>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={reset} disabled={disabled} className="inline-flex h-9 items-center gap-2 rounded-md px-3" style={ghost}>
          <RotateCcw size={14} aria-hidden="true" />
          {t("cad.cfd.domain.reset")}
        </button>
        {onMesh ? (
          <button type="button" onClick={onMesh} disabled={disabled || meshDisabled} title={meshTitle}
            className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md px-3 disabled:opacity-50" style={cta}>
            <Layers size={14} aria-hidden="true" />
            {t("cad.cfd.domain.meshNext")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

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
