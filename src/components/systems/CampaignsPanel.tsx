"use client";

// Pestaña Campañas del espacio de trabajo (fase 17, UI-SPEC §S8, D-340, D-341, D-343, SYS-28).
//
// - Selector de campaña de la versión (más nueva primero) y, por campaña, un monitor montado con
//   `key = campaign_id` para que cambiar de campaña empiece de cero sin efectos que reinicien estado.
// - Sondeo del contrato acotado de 17-03 (`getCampaignMonitor` con `limite: 10`): `setTimeout`
//   recursivo cada `POLL_MS`, sólo con la vista activa, la pestaña visible y la campaña no
//   terminal; la primera lectura se hace también con una campaña terminal (T-17-22). Un fallo no
//   borra el último dato: avisa «Sin conexión con el backend · reintentando» y reintenta.
// - Estado actual primero: iteración en curso sobre su tope, residual máximo de la última cerrada,
//   corridas sobre su tope y qué hace cada componente de la iteración abierta.
// - Detener pide confirmación destructiva (T-17-24); una interrumpida ofrece «Reanudar campaña».
// - `aria-live` sólo anuncia el cierre de una iteración y el paso a estado terminal.
// - Mensajes y causas del servidor como nodos de texto de React (T-17-25).

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Circle, CircleCheck, CircleX, Contrast, Square } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import { cancelCampaign, getCampaignMonitor, resumeCampaign } from "@/lib/systems";
import { campaignStateKind, formatNumber, isTerminalCampaign, residualTone } from "@/lib/systemsModel";
import type {
  CampaignEstado,
  CampaignMonitor,
  CampaignStatus,
  LiveLeaf,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { campaignStateLabel, SYS_SELECT_STYLE } from "./GateRail";
import { ResidualTrendChart } from "./ResidualTrendChart";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

/** Cadencia del sondeo (D-343; las iteraciones duran minutos). */
export const POLL_MS = 2000;
/** Iteraciones por ventana del monitor y por página del historial (D-343). */
const WINDOW = 10;

const MONO = "var(--quasar-font-mono)";
const RUNNING_BORDER = "rgba(58,160,255,0.45)";

type Translate = ReturnType<typeof useT>;
type Locale = "es" | "en";

export interface CampaignsPanelProps {
  name: string;
  version: string;
  spec: SystemSpecJson;
  /** Vista Sistemas activa en la app. */
  active: boolean;
  /** Pestaña Campañas visible. */
  visible: boolean;
  /** Campañas de la versión, más reciente primero (`null` = no se pudieron leer). */
  campaigns: CampaignStatus[] | null;
  /** Campaña a abrir por defecto (p. ej. recién lanzada). */
  initialCampaignId: string | null;
  /** Id de interfaz que llega desde la N2: filtra el detalle de la iteración. */
  residualFilter: string | null;
  onClearResidualFilter: () => void;
  /** Tras detener o reanudar, para que el espacio de trabajo relea la lista de campañas. */
  onCampaignsChanged?: () => void;
}

function isRunning(estado: CampaignEstado): boolean {
  return estado === "en_cola" || estado === "en_marcha";
}

function defaultCampaignId(campaigns: CampaignStatus[], initial: string | null): string | null {
  if (initial && campaigns.some((c) => c.campaign_id === initial)) return initial;
  return campaigns.find((c) => isRunning(c.estado))?.campaign_id ?? campaigns[0]?.campaign_id ?? null;
}

export function CampaignsPanel({
  name,
  version,
  spec,
  active,
  visible,
  campaigns,
  initialCampaignId,
  onCampaignsChanged,
}: CampaignsPanelProps) {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);

  if (campaigns === null) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Skeleton style={{ height: 36, maxWidth: 360 }} />
        <Skeleton style={{ height: 160 }} />
        <Skeleton style={{ height: 240 }} />
      </div>
    );
  }

  if (campaigns.length === 0) {
    return (
      <SysCard>
        <h2 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" }}>
          {t("systems.camp.emptyTitle")}
        </h2>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
          {t("systems.camp.emptyBody")}
        </p>
      </SysCard>
    );
  }

  const cid =
    chosen && campaigns.some((c) => c.campaign_id === chosen) ? chosen : defaultCampaignId(campaigns, initialCampaignId);
  const listed = campaigns.find((c) => c.campaign_id === cid) ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" }}>
          {t("systems.camp.selector")}
        </span>
        <select
          className={FOCUS_RING}
          style={SYS_SELECT_STYLE}
          value={cid ?? ""}
          onChange={(e) => setChosen(e.target.value)}
        >
          {campaigns.map((c) => (
            <option key={c.campaign_id} value={c.campaign_id}>
              {`${c.campaign_id} · ${campaignStateLabel(t, c)}`}
            </option>
          ))}
        </select>
      </label>
      {cid && listed ? (
        <CampaignMonitorView
          key={cid}
          name={name}
          version={version}
          cid={cid}
          spec={spec}
          active={active}
          visible={visible}
          listedEstado={listed.estado}
          onCampaignsChanged={onCampaignsChanged}
        />
      ) : null}
    </div>
  );
}

// ── Monitor de una campaña ───────────────────────────────────────────────────

type Announcement =
  | { kind: "iteration"; k: number; r: number | null }
  | { kind: "final"; id: string; status: Pick<CampaignStatus, "estado" | "causas"> };

function lastSerieK(m: CampaignMonitor | null): number | null {
  const serie = m?.serie ?? [];
  return serie.length > 0 ? serie[serie.length - 1].k : null;
}

/** Sólo el cierre de una iteración o el paso a terminal; nunca cada sondeo. */
function announcementFor(prev: CampaignMonitor | null, next: CampaignMonitor): Announcement | null {
  if (!prev) return null;
  if (!isTerminalCampaign(prev.estado) && isTerminalCampaign(next.estado)) {
    return { kind: "final", id: next.campaign_id, status: next };
  }
  const before = lastSerieK(prev);
  const after = lastSerieK(next);
  if (after !== null && (before === null || after > before)) {
    const last = next.serie[next.serie.length - 1];
    return { kind: "iteration", k: last.k, r: last.residual_max };
  }
  return null;
}

function announcementText(t: Translate, locale: Locale, a: Announcement | null): string {
  if (!a) return "";
  if (a.kind === "iteration") {
    return t("systems.camp.live", { n: a.k, r: formatNumber(a.r, locale, 3) });
  }
  return t("systems.camp.liveFinal", { id: a.id, state: campaignStateLabel(t, a.status) });
}

const STATE_ICON: Record<ReturnType<typeof campaignStateKind>, { icon: typeof Circle; tone: Tone }> = {
  en_curso: { icon: Contrast, tone: "info" },
  convergida: { icon: CircleCheck, tone: "success" },
  tope_iteraciones: { icon: CircleX, tone: "warning" },
  tope_corridas: { icon: CircleX, tone: "warning" },
  estancada: { icon: CircleX, tone: "warning" },
  sin_candidato: { icon: CircleX, tone: "warning" },
  no_convergida: { icon: CircleX, tone: "warning" },
  interrumpida: { icon: Circle, tone: "neutral" },
  cancelada: { icon: Circle, tone: "neutral" },
  error: { icon: CircleX, tone: "error" },
};

const LEAF_VISUAL: Record<LiveLeaf["estado"], { icon: typeof Circle; tone: Tone }> = {
  en_curso: { icon: Contrast, tone: "info" },
  terminada: { icon: CircleCheck, tone: "success" },
  pendiente: { icon: Circle, tone: "neutral" },
  sin_corrida: { icon: Circle, tone: "neutral" },
};

const figureLabel: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const figureValue: CSSProperties = { fontFamily: MONO, fontSize: 20, fontWeight: 600, lineHeight: 1.2 };
const figureSuffix: CSSProperties = { fontSize: 14, fontWeight: 400, color: "var(--ink-muted)", marginLeft: 6 };
const cardTitle: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const noteStyle: CSSProperties = { fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-muted)" };

function CampaignMonitorView({
  name,
  version,
  cid,
  spec,
  active,
  visible,
  listedEstado,
  onCampaignsChanged,
}: {
  name: string;
  version: string;
  cid: string;
  spec: SystemSpecJson;
  active: boolean;
  visible: boolean;
  /** Estado de la lista: decide si se sigue sondeando mientras no llega la primera lectura. */
  listedEstado: CampaignEstado;
  onCampaignsChanged?: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [data, setData] = useState<CampaignMonitor | null>(null);
  const [offline, setOffline] = useState(false);
  const [pollKey, setPollKey] = useState(0);
  const [announce, setAnnounce] = useState<Announcement | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const lastRef = useRef<CampaignMonitor | null>(null);

  // Sondeo (T-17-22): `setTimeout` recursivo con bandera de cancelación y limpieza.
  useEffect(() => {
    if (!active || !visible) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      let m: CampaignMonitor | null = null;
      try {
        m = await getCampaignMonitor(name, version, cid, { limite: WINDOW });
      } catch {
        m = null;
      }
      if (cancelled) return;
      const prev = lastRef.current;
      if (m) {
        lastRef.current = m;
        setData(m);
        setOffline(false);
        const a = announcementFor(prev, m);
        if (a) setAnnounce(a);
      } else {
        // El último dato se conserva; sólo se avisa.
        setOffline(true);
      }
      const estado = m?.estado ?? prev?.estado ?? listedEstado;
      if (isTerminalCampaign(estado)) return; // terminal: se detiene el sondeo.
      timer = setTimeout(() => void tick(), POLL_MS);
    };

    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [name, version, cid, active, visible, pollKey, listedEstado]);

  const nodeName = (nid: string) => spec.product_tree.find((n) => n.id === nid)?.nombre || nid;

  const stop = async () => {
    setStopping(true);
    setActionError(null);
    try {
      const res = await cancelCampaign(name, version, cid);
      if ("conflict" in res) setActionError(res.conflict.mensaje);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
    setStopping(false);
    setConfirmStop(false);
    setPollKey((k) => k + 1);
    onCampaignsChanged?.();
  };

  const resume = async () => {
    setResuming(true);
    setActionError(null);
    try {
      const res = await resumeCampaign(name, version, cid);
      if ("conflict" in res) setActionError(res.conflict.mensaje);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
    setResuming(false);
    setPollKey((k) => k + 1);
    onCampaignsChanged?.();
  };

  const liveRegion = (
    <div aria-live="polite" className="sr-only">
      {announcementText(t, locale, announce)}
    </div>
  );

  if (!data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {offline ? <Notice tone="warn">{t("systems.camp.offline")}</Notice> : null}
        <Skeleton style={{ height: 160 }} />
        <Skeleton style={{ height: 240 }} />
        {liveRegion}
      </div>
    );
  }

  const running = isRunning(data.estado);
  const kind = campaignStateKind(data);
  const visual = STATE_ICON[kind];
  const stateLabel =
    campaignStateLabel(t, data) + (data.estado === "no_convergió" ? ` · ${t("systems.camp.diagnostic")}` : "");
  const open = data.iteracion_en_curso;
  const current = running && open ? open.k + 1 : data.iteraciones_total;
  const lastPoint = data.serie.length > 0 ? data.serie[data.serie.length - 1] : null;
  const residualColor = TONES[residualTone(lastPoint?.residual_max)].text;
  const firstCause = data.causas?.[0]?.mensaje ?? null;
  const errorText = data.error || firstCause;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {offline ? <Notice tone="warn">{t("systems.camp.offline")}</Notice> : null}
      {actionError ? <Notice tone="err">{actionError}</Notice> : null}

      {/* ── Estado ─────────────────────────────────────────────────────── */}
      <SysCard borderColor={running ? RUNNING_BORDER : undefined}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <StatusChip tone={visual.tone} icon={visual.icon} label={stateLabel} />
          <span style={{ fontFamily: MONO, fontSize: 14, color: "var(--ink-primary)" }}>{data.campaign_id}</span>
          <span style={{ flex: 1 }} />
          {running ? (
            <SysButton
              variant="danger-outline"
              size="compact"
              icon={Square}
              style={{ borderColor: "rgba(239,68,68,0.45)" }}
              onClick={() => setConfirmStop(true)}
            >
              {t("systems.camp.stop")}
            </SysButton>
          ) : null}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 32, marginTop: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={figureLabel}>{t("systems.camp.iteration")}</span>
            <span style={{ ...figureValue, color: "var(--ink-primary)" }}>
              {formatNumber(current, locale, 0)}
              <span style={figureSuffix}>
                {t("systems.camp.max", { n: formatNumber(data.topes?.iteraciones ?? null, locale, 0) })}
              </span>
            </span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={figureLabel}>
              {t("systems.camp.residual")}
              {lastPoint ? ` · ${t("systems.camp.closedAt", { n: lastPoint.k })}` : ""}
            </span>
            <span style={{ ...figureValue, color: lastPoint ? residualColor : "var(--ink-muted)" }}>
              {lastPoint ? formatNumber(lastPoint.residual_max, locale, 3) : "—"}
              {lastPoint ? <span style={figureSuffix}>{t("systems.camp.xTol")}</span> : null}
            </span>
            {lastPoint ? null : <span style={noteStyle}>{t("systems.camp.noClosed")}</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={figureLabel}>{t("systems.camp.runs")}</span>
            <span style={{ ...figureValue, color: "var(--ink-primary)" }}>
              {formatNumber(data.corridas_usadas, locale, 0)}
              <span style={figureSuffix}>
                {t("systems.camp.max", { n: formatNumber(data.topes?.corridas ?? null, locale, 0) })}
              </span>
            </span>
          </div>
        </div>

        {open && open.hojas.length > 0 ? (
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={figureLabel}>{t("systems.camp.perComponent", { n: open.k })}</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {open.hojas.map((leaf) => {
                const v = LEAF_VISUAL[leaf.estado] ?? LEAF_VISUAL.pendiente;
                const node = nodeName(leaf.node_id);
                const ref = data.hojas_plan?.[leaf.node_id]?.ref;
                const label =
                  leaf.estado === "sin_corrida"
                    ? t("systems.camp.compSkipped", { node })
                    : ref
                      ? t("systems.camp.compLabel", { node, ref })
                      : node;
                return (
                  <StatusChip key={leaf.node_id} tone={v.tone} icon={v.icon} label={label} title={leaf.run_id ?? undefined} />
                );
              })}
            </div>
          </div>
        ) : null}

        {data.estado === "interrumpida" ? (
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
            <Notice tone="info">{t("systems.camp.interrupted")}</Notice>
            <SysButton variant="secondary" size="compact" loading={resuming} onClick={() => void resume()}>
              {t("systems.camp.resume")}
            </SysButton>
          </div>
        ) : data.estado === "error" ? (
          errorText ? (
            <div style={{ marginTop: 16 }}>
              <Notice tone="err">{errorText}</Notice>
            </div>
          ) : null
        ) : !running && firstCause ? (
          <p style={{ ...noteStyle, margin: "12px 0 0" }}>{firstCause}</p>
        ) : null}
      </SysCard>

      {/* ── Tendencia ──────────────────────────────────────────────────── */}
      <SysCard>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 12, marginBottom: 8 }}>
          <h2 style={cardTitle}>{t("systems.camp.trend")}</h2>
          <span style={noteStyle}>{t("systems.camp.trendNote")}</span>
        </div>
        <ResidualTrendChart
          serie={data.serie}
          openK={open?.k ?? null}
          labels={{ tol: t("systems.camp.chartTol"), inProgress: t("systems.camp.chartInProgress") }}
        />
      </SysCard>

      {liveRegion}

      <Dialog open={confirmStop} onOpenChange={(o) => (stopping ? undefined : setConfirmStop(o))}>
        <DialogContent className="max-w-md" style={{ background: "var(--surface-2)", color: "var(--ink-primary)" }}>
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "var(--quasar-font-sans)", fontSize: 16, fontWeight: 600 }}>
              {t("systems.camp.stopTitle", { id: data.campaign_id })}
            </DialogTitle>
            <DialogDescription style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}>
              {t("systems.camp.stopBody")}
            </DialogDescription>
          </DialogHeader>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
            <SysButton variant="secondary" size="compact" disabled={stopping} onClick={() => setConfirmStop(false)}>
              {t("systems.camp.stopKeep")}
            </SysButton>
            <SysButton variant="danger-outline" size="compact" loading={stopping} onClick={() => void stop()}>
              {t("systems.camp.stopConfirm")}
            </SysButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
