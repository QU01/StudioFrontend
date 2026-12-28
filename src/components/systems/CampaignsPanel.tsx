"use client";

// Pestaña Campañas del espacio de trabajo (fase 17, UI-SPEC §S8, D-340, D-341, D-343, SYS-28).
//
// - Selector de campaña de la versión (más nueva primero) y, por campaña, un monitor montado con
//   `key = campaign_id` para que cambiar de campaña empiece de cero sin efectos que reinicien estado.
// - Sondeo del contrato acotado de 17-03 (`getCampaignMonitor` con `limite: 10`): `setTimeout`
//   recursivo cada `POLL_MS`, sólo con la vista activa, la pestaña visible y la campaña no
//   terminal; la primera lectura se hace también con una campaña terminal (T-17-22). Un fallo de
//   red o un 5xx no borra el último dato: avisa «Sin conexión con el backend · reintentando» y
//   reintenta con retroceso exponencial. Un 404 (campaña desaparecida) o un 409
//   `estado_ilegible` detienen el sondeo y muestran el motivo (WR-01).
// - Estado actual primero: iteración en curso sobre su tope, residual máximo de la última cerrada,
//   corridas sobre su tope y qué hace cada componente de la iteración abierta.
// - Detener pide confirmación destructiva (T-17-24); una interrumpida ofrece «Reanudar campaña».
// - `aria-live` sólo anuncia el cierre de una iteración y el paso a estado terminal.
// - Mensajes y causas del servidor como nodos de texto de React (T-17-25).

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Circle, CircleCheck, CircleX, Contrast, Square } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import {
  cancelCampaign,
  getCampaignMonitor,
  readCampaignIteration,
  readCampaignMonitor,
  resumeCampaign,
  type MonitorRead,
} from "@/lib/systems";
import { campaignStateKind, formatNumber, isTerminalCampaign, residualTone } from "@/lib/systemsModel";
import type {
  CampaignEstado,
  CampaignMonitor,
  CampaignStatus,
  IterationSummary,
  LiveLeaf,
  ResidualRow,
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
import { hasActiveModes, MultipointCampaignPanel } from "./MultipointCampaignPanel";
import { ExplorationPanel } from "./ExplorationPanel";
import { ResidualTrendChart } from "./ResidualTrendChart";
import { RunLink, type RunLinkProps } from "./RunLink";
import { FilterChip, FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

/** Cadencia del sondeo (D-343; las iteraciones duran minutos). */
export const POLL_MS = 2000;
/** Tope del retroceso exponencial cuando el backend no responde (WR-01). */
const MAX_BACKOFF_MS = 30000;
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
  /** Abre el asistente de lanzamiento (CTA del estado vacío). */
  onLaunch?: () => void;
  /** Tras detener o reanudar, para que el espacio de trabajo relea la lista de campañas. */
  onCampaignsChanged?: () => void;
  /**
   * El monitor vio pasar la campaña a un estado terminal (WR-03): el espacio de trabajo relee la
   * lista y recalcula el veredicto para que rail, árbol y selector no queden desfasados.
   */
  onCampaignFinished?: (cid: string) => void;
}

function isRunning(estado: CampaignEstado): boolean {
  return estado === "en_cola" || estado === "en_marcha";
}

function defaultCampaignId(campaigns: CampaignStatus[], initial: string | null): string | null {
  if (initial && campaigns.some((c) => c.campaign_id === initial)) return initial;
  return campaigns.find((c) => isRunning(c.estado))?.campaign_id ?? campaigns[0]?.campaign_id ?? null;
}

/**
 * Pestaña Campañas. En una 2.0 con modos activos (fase 23, SYS-57) monta además el panel multipunto
 * encima del de un solo punto; en 1.0, 1.1 y 2.0 sin modos el panel de un solo punto queda exactamente
 * como estaba. Debajo va siempre el de exploraciones (MD-4), que vale para cualquier esquema.
 */
export function CampaignsPanel(props: CampaignsPanelProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {hasActiveModes(props.spec) ? (
        <MultipointCampaignPanel
          name={props.name}
          version={props.version}
          spec={props.spec}
          active={props.active}
          visible={props.visible}
          onCampaignFinished={props.onCampaignFinished}
        />
      ) : null}
      <SinglePointCampaigns {...props} />
      <ExplorationPanel
        // Otra baseline es otro panel: ni plan revisado ni selección de la anterior.
        key={`${props.name}@${props.version}`}
        name={props.name}
        version={props.version}
        spec={props.spec}
        active={props.active}
        visible={props.visible}
        canLaunch={props.onLaunch !== undefined}
      />
    </div>
  );
}

function SinglePointCampaigns({
  name,
  version,
  spec,
  active,
  visible,
  campaigns,
  initialCampaignId,
  residualFilter,
  onClearResidualFilter,
  onCampaignsChanged,
  onCampaignFinished,
  onLaunch,
}: CampaignsPanelProps) {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);

  // El espacio de trabajo sólo monta el panel con la versión cargada: `null` es un fallo de lectura.
  if (campaigns === null) {
    return <Notice tone="err">{t("systems.camp.listFailed")}</Notice>;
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
        {/* Primario: sin campaña no hay firma posible, así que es el único electric visible (UI-SPEC l. 388). */}
        {onLaunch ? (
          <SysButton variant="primary" onClick={onLaunch} style={{ marginTop: 16 }}>
            {t("systems.ws.launch")}
          </SysButton>
        ) : null}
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
          residualFilter={residualFilter}
          onClearResidualFilter={onClearResidualFilter}
          onCampaignsChanged={onCampaignsChanged}
          onCampaignFinished={onCampaignFinished}
        />
      ) : null}
    </div>
  );
}

// ── Monitor de una campaña ───────────────────────────────────────────────────

type Announcement =
  | { kind: "iteration"; k: number; r: number | null }
  | { kind: "final"; id: string; status: Pick<CampaignStatus, "estado" | "causas"> };

/** Fusiona iteraciones por `k` sin duplicar (las nuevas mandan) y las deja en orden ascendente. */
function mergeByK(cur: IterationSummary[], add: IterationSummary[]): IterationSummary[] {
  const byK = new Map(cur.map((it) => [it.k, it]));
  for (const it of add) byK.set(it.k, it);
  return [...byK.values()].sort((a, b) => a.k - b.k);
}

const ROW_RANK: Record<ResidualRow["estado"], number> = { fuera_de_tol: 0, sin_dato: 1, ok: 2 };

/** Fuera de tolerancia por residual descendente, después sin dato, después ok. */
function sortRows(rows: ResidualRow[]): ResidualRow[] {
  return [...rows].sort((a, b) => {
    const byRank = (ROW_RANK[a.estado] ?? 3) - (ROW_RANK[b.estado] ?? 3);
    if (byRank !== 0) return byRank;
    return (b.residual ?? -1) - (a.residual ?? -1);
  });
}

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
  completada: { icon: CircleCheck, tone: "success" },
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

/** Fallo que no se arregla reintentando (WR-01): campaña desaparecida o estado ilegible. */
type Halted = { kind: "gone" | "unreadable"; mensaje: string };

function haltedOf<T>(r: MonitorRead<T>): Halted | null {
  if ("gone" in r) return { kind: "gone", mensaje: r.mensaje };
  if ("unreadable" in r) return { kind: "unreadable", mensaje: r.mensaje };
  return null;
}

/** Aviso de un fallo definitivo, con el detalle del servidor si lo trae. */
function haltedText(t: Translate, h: Halted): string {
  const base = t(h.kind === "gone" ? "systems.camp.gone" : "systems.camp.unreadable");
  return h.mensaje ? `${base} (${h.mensaje})` : base;
}

function CampaignMonitorView({
  name,
  version,
  cid,
  spec,
  active,
  visible,
  listedEstado,
  residualFilter,
  onClearResidualFilter,
  onCampaignsChanged,
  onCampaignFinished,
}: {
  name: string;
  version: string;
  cid: string;
  spec: SystemSpecJson;
  active: boolean;
  visible: boolean;
  /** Estado de la lista: decide si se sigue sondeando mientras no llega la primera lectura. */
  listedEstado: CampaignEstado;
  residualFilter: string | null;
  onClearResidualFilter: () => void;
  onCampaignsChanged?: () => void;
  onCampaignFinished?: (cid: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [data, setData] = useState<CampaignMonitor | null>(null);
  const [offline, setOffline] = useState(false);
  const [halted, setHalted] = useState<Halted | null>(null);
  const [pollKey, setPollKey] = useState(0);
  const [announce, setAnnounce] = useState<Announcement | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const lastRef = useRef<CampaignMonitor | null>(null);
  // Iteraciones vistas (recortadas: sólo residuales no ok), de las ventanas del sondeo y de las
  // páginas anteriores pedidas bajo demanda; y las completas de `/iterations/{k}`.
  const [iters, setIters] = useState<IterationSummary[]>([]);
  const [full, setFull] = useState<Record<number, IterationSummary>>({});
  const [fullFailed, setFullFailed] = useState<{ k: number; halted: Halted | null } | null>(null);
  const [detailK, setDetailK] = useState<number | null>(null);
  const [showIn, setShowIn] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const requestedRef = useRef<Set<number>>(new Set());
  // Último callback de fin de campaña, sin meterlo en las dependencias del sondeo (cambia en cada render).
  const finishedRef = useRef(onCampaignFinished);
  useEffect(() => {
    finishedRef.current = onCampaignFinished;
  });

  // Sondeo (T-17-22): `setTimeout` recursivo con bandera de cancelación y limpieza.
  useEffect(() => {
    if (!active || !visible) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;

    const tick = async () => {
      let r: MonitorRead<CampaignMonitor>;
      try {
        r = await readCampaignMonitor(name, version, cid, { limite: WINDOW });
      } catch {
        r = { offline: true };
      }
      if (cancelled) return;
      const prev = lastRef.current;
      const m = "ok" in r ? r.data : null;
      if (m) {
        failures = 0;
        lastRef.current = m;
        setData(m);
        setOffline(false);
        setHalted(null);
        const windowIters = m.iteraciones ?? [];
        if (windowIters.length > 0) setIters((cur) => mergeByK(cur, windowIters));
        const a = announcementFor(prev, m);
        if (a) setAnnounce(a);
        // Paso a terminal visto aquí (WR-03): avisa al espacio de trabajo una sola vez.
        if (!isTerminalCampaign(prev?.estado ?? listedEstado) && isTerminalCampaign(m.estado)) {
          finishedRef.current?.(cid);
        }
      } else {
        const stop = haltedOf(r);
        if (stop) {
          // 404 o 409 `estado_ilegible`: reintentar no lo arregla; se detiene el sondeo (WR-01).
          setOffline(false);
          setHalted(stop);
          return;
        }
        // Red o 5xx: el último dato se conserva; sólo se avisa y se reintenta con retroceso.
        failures += 1;
        setOffline(true);
      }
      const estado = m?.estado ?? prev?.estado ?? listedEstado;
      if (isTerminalCampaign(estado)) return; // terminal: se detiene el sondeo.
      const delay = failures === 0 ? POLL_MS : Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS);
      timer = setTimeout(() => void tick(), delay);
    };

    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [name, version, cid, active, visible, pollKey, listedEstado]);

  const nodeName = (nid: string) => spec.product_tree.find((n) => n.id === nid)?.nombre || nid;

  // ── Detalle e historial (D-341, D-343) ──────────────────────────────────────
  const known = useMemo(() => new Map(iters.map((it) => [it.k, it])), [iters]);
  const knownKs = iters.map((it) => it.k);
  const lastClosedK = knownKs.length > 0 ? Math.max(...knownKs) : lastSerieK(data);
  const minK = knownKs.length > 0 ? Math.min(...knownKs) : null;
  const detailKey = detailK ?? lastClosedK;
  const trimmed = detailKey !== null ? (known.get(detailKey) ?? null) : null;
  const complete = detailKey !== null ? (full[detailKey] ?? null) : null;
  const allIn = trimmed !== null && trimmed.n_fuera_de_tol === 0 && trimmed.n_sin_dato === 0;
  // La iteración completa hace falta para las filas ok, si todo está dentro o si no está en memoria.
  const wantFull = detailKey !== null && (showIn || allIn || trimmed === null);
  const hasFull = complete !== null;

  useEffect(() => {
    if (detailKey === null || !wantFull || hasFull || requestedRef.current.has(detailKey)) return;
    const k = detailKey;
    requestedRef.current.add(k);
    void (async () => {
      let r: MonitorRead<IterationSummary>;
      try {
        r = await readCampaignIteration(name, version, cid, k);
      } catch {
        r = { offline: true };
      }
      if ("ok" in r) {
        const got = r.data;
        setFull((cur) => ({ ...cur, [k]: got }));
        setFullFailed((f) => (f?.k === k ? null : f));
      } else {
        const stop = haltedOf(r);
        // Una iteración ilegible (409) no se vuelve a pedir; un 404 o un fallo de red, sí.
        if (stop?.kind !== "unreadable") requestedRef.current.delete(k);
        setFullFailed({ k, halted: stop });
      }
    })();
  }, [name, version, cid, detailKey, wantFull, hasFull]);

  const loadOlder = async () => {
    if (minK === null || minK <= 0) return;
    const desde = Math.max(0, minK - WINDOW);
    setLoadingOlder(true);
    try {
      const m = await getCampaignMonitor(name, version, cid, { desde: desde, limite: minK - desde });
      if (m) setIters((cur) => mergeByK(cur, m.iteraciones ?? []));
      else setOffline(true);
    } catch {
      setOffline(true);
    }
    setLoadingOlder(false);
  };

  const viewDetail = (k: number) => {
    setDetailK(k);
    setShowIn(false);
  };

  /** Props del enlace a la corrida de una hoja en la iteración `it` (D-341). */
  const runLinkProps = (nid: string | undefined, it: IterationSummary): RunLinkProps | null => {
    if (!nid) return null;
    const node = spec.product_tree.find((n) => n.id === nid);
    const comp = node?.component;
    const leaf = it.hojas?.[nid];
    return {
      nodeName: node?.nombre || nid,
      modo: leaf?.modo ?? data?.hojas_plan?.[nid]?.modo ?? null,
      runId: leaf?.run_id ?? null,
      modelId: comp && comp.kind === "phy_model" ? String(comp.model_id) : null,
    };
  };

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

  const haltedNotice = halted ? <Notice tone="err">{haltedText(t, halted)}</Notice> : null;

  if (!data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {haltedNotice}
        {offline ? <Notice tone="warn">{t("systems.camp.offline")}</Notice> : null}
        {halted ? null : (
          <>
            <Skeleton style={{ height: 160 }} />
            <Skeleton style={{ height: 240 }} />
          </>
        )}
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
  const lastPoint = data.serie.length > 0 ? data.serie[data.serie.length - 1] : null;
  // Una sola convención (WR-04): la iteración se nombra por su `k` (desde 0), como en el resto de la
  // vista, el gráfico y `/iterations/{k}`; la cuenta desde 1 sólo aparece junto al tope, explícita.
  const currentK = running && open ? open.k : (lastPoint?.k ?? null);
  const iterCount = running && open ? open.k + 1 : data.iteraciones_total;
  // Un `iNNNN.json` ilegible vacía `iteraciones` y `serie` aunque haya cerradas (WR-02, D-282).
  const itersUnreadable = data.iteraciones_ilegibles === true;
  const residualColor = TONES[residualTone(lastPoint?.residual_max)].text;
  const firstCause = data.causas?.[0]?.mensaje ?? null;
  const errorText = data.error || firstCause;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {haltedNotice}
      {offline ? <Notice tone="warn">{t("systems.camp.offline")}</Notice> : null}
      {itersUnreadable ? (
        <Notice tone="err">{t("systems.camp.itersUnreadable", { n: data.iteraciones_total })}</Notice>
      ) : null}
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
              {currentK === null ? "—" : formatNumber(currentK, locale, 0)}
              <span style={figureSuffix}>
                {t("systems.camp.iterOfMax", {
                  n: formatNumber(iterCount, locale, 0),
                  max: formatNumber(data.topes?.iteraciones ?? null, locale, 0),
                })}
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
            {lastPoint || data.iteraciones_total > 0 ? null : (
              <span style={noteStyle}>{t("systems.camp.noClosed")}</span>
            )}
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
        {itersUnreadable ? (
          <p style={{ ...noteStyle, margin: 0 }}>{t("systems.camp.itersUnreadableShort")}</p>
        ) : (
          <ResidualTrendChart
            serie={data.serie}
            openK={open?.k ?? null}
            labels={{ tol: t("systems.camp.chartTol"), inProgress: t("systems.camp.chartInProgress") }}
          />
        )}
      </SysCard>

      {/* ── Detalle de iteración ────────────────────────────────────────── */}
      {detailKey !== null ? (
        <SysCard>
          {(() => {
            const base = complete ?? trimmed;
            const nOut = base?.n_fuera_de_tol ?? 0;
            const nRes = base?.n_residuales ?? 0;
            const nIn = Math.max(0, nRes - nOut - (base?.n_sin_dato ?? 0));
            const includeOk = showIn || allIn;
            // Mientras llega la completa se ven las no ok de la recortada (no hay filas ok en ella).
            const source = complete ?? trimmed;
            const failedHere = fullFailed?.k === detailKey ? fullFailed : null;
            const pendingFull = wantFull && !hasFull && failedHere === null;
            const rows = sortRows(
              (source?.residuales ?? []).filter(
                (r) => (includeOk || r.estado !== "ok") && (!residualFilter || r.interfaz === residualFilter),
              ),
            );
            const th: CSSProperties = {
              textAlign: "left",
              padding: "8px 12px",
              fontSize: 12,
              fontWeight: 600,
              lineHeight: 1.4,
              color: "var(--ink-muted)",
              borderBottom: "1px solid var(--sys-line)",
              whiteSpace: "nowrap",
            };
            const td: CSSProperties = {
              padding: "8px 12px",
              fontSize: 14,
              lineHeight: 1.5,
              color: "var(--ink-primary)",
              borderBottom: "1px solid var(--sys-divider)",
              verticalAlign: "top",
            };
            const num: CSSProperties = { ...td, fontFamily: MONO, whiteSpace: "nowrap" };
            return (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginBottom: 12 }}>
                  <h2 style={cardTitle}>
                    {allIn
                      ? t("systems.camp.detailAllIn", { n: detailKey })
                      : t("systems.camp.detailOut", { n: detailKey })}
                  </h2>
                  {!allIn && base ? (
                    <StatusChip
                      tone={nOut > 0 ? "warning" : "neutral"}
                      icon={nOut > 0 ? CircleX : Circle}
                      label={t("systems.camp.countOut", { k: nOut, m: nRes })}
                    />
                  ) : null}
                  {residualFilter ? (
                    <FilterChip
                      label={t("systems.camp.filtered", { if: residualFilter })}
                      onClear={onClearResidualFilter}
                      clearLabel={t("systems.camp.clearFilter")}
                    />
                  ) : null}
                  <span style={{ flex: 1 }} />
                  {!allIn && nIn > 0 ? (
                    <SysButton variant="ghost" size="compact" onClick={() => setShowIn((v) => !v)}>
                      {showIn ? t("systems.camp.hideIn", { n: nIn }) : t("systems.camp.showIn", { n: nIn })}
                    </SysButton>
                  ) : null}
                </div>
                {failedHere ? (
                  <div style={{ marginBottom: 12 }}>
                    <Notice tone="err">
                      {failedHere.halted?.kind === "unreadable"
                        ? t("systems.camp.iterationUnreadable", { k: detailKey })
                        : t("systems.camp.iterationFailed", { k: detailKey })}
                    </Notice>
                  </div>
                ) : null}
                {pendingFull ? (
                  <p style={{ ...noteStyle, margin: "0 0 12px" }} aria-busy="true">
                    {t("systems.camp.loading")}
                  </p>
                ) : null}
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", minWidth: 900, borderCollapse: "collapse" }}>
                    <thead>
                      <tr>
                        <th style={th}>{t("systems.camp.cols.interface")}</th>
                        <th style={th}>{t("systems.camp.cols.variable")}</th>
                        <th style={th}>{t("systems.camp.cols.source")}</th>
                        <th style={th}>{t("systems.camp.cols.destination")}</th>
                        <th style={th}>{t("systems.camp.cols.unit")}</th>
                        <th style={th}>{t("systems.camp.cols.tolerance")}</th>
                        <th style={th}>{t("systems.camp.cols.residual")}</th>
                        <th style={th}>{t("systems.camp.cols.runs")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const iface = spec.interfaces.find((i) => i.id === r.interfaz);
                        const it = source;
                        const fromLink = it ? runLinkProps(iface?.from_node, it) : null;
                        const toLink = it ? runLinkProps(iface?.to_node, it) : null;
                        return (
                          <tr key={r.clave || `${r.interfaz}:${r.variable}`}>
                            <td style={{ ...td, fontFamily: MONO, fontSize: 12 }}>{r.interfaz}</td>
                            <td style={td}>{r.variable}</td>
                            <td style={num}>{formatNumber(r.valor_from, locale)}</td>
                            <td style={num}>{formatNumber(r.valor_to, locale)}</td>
                            <td style={num}>{r.unidad || "—"}</td>
                            <td style={num}>{formatNumber(r.tol, locale)}</td>
                            <td style={{ ...num, fontWeight: 600, color: TONES[residualTone(r.residual)].text }}>
                              {r.residual === null ? "—" : `${formatNumber(r.residual, locale, 3)} ${t("systems.camp.xTol")}`}
                            </td>
                            <td style={td}>
                              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                {fromLink ? <RunLink {...fromLink} /> : null}
                                {toLink ? <RunLink {...toLink} /> : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {rows.length === 0 && !pendingFull ? (
                  <p style={{ ...noteStyle, margin: "12px 0 0" }}>{t("systems.camp.noRows")}</p>
                ) : null}
              </>
            );
          })()}
        </SysCard>
      ) : null}

      {/* ── Historial ──────────────────────────────────────────────────── */}
      {iters.length > 0 ? (
        <SysCard>
          <h2 style={{ ...cardTitle, marginBottom: 12 }}>{t("systems.camp.history")}</h2>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {[...iters].reverse().map((it) => {
              const selectedRow = it.k === detailKey;
              const notes = [
                it.n_fuera_de_tol > 0 ? t("systems.camp.countOut", { k: it.n_fuera_de_tol, m: it.n_residuales }) : null,
                it.parcial ? t("systems.camp.partial") : null,
                it.final ? t("systems.camp.final") : null,
              ].filter((x): x is string => x !== null);
              return (
                <li
                  key={it.k}
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: 16,
                    padding: "8px 12px",
                    borderRadius: 12,
                    background: "var(--surface-2)",
                    border: `1px solid ${selectedRow ? RUNNING_BORDER : "transparent"}`,
                  }}
                >
                  <span style={{ fontFamily: MONO, fontSize: 14, color: "var(--ink-primary)", minWidth: 72 }}>
                    {t("systems.camp.iterShort", { k: it.k })}
                  </span>
                  <span
                    style={{
                      fontFamily: MONO,
                      fontSize: 14,
                      fontWeight: 600,
                      color: TONES[residualTone(it.residual_max)].text,
                      minWidth: 110,
                    }}
                  >
                    {it.residual_max === null
                      ? "—"
                      : `${formatNumber(it.residual_max, locale, 3)} ${t("systems.camp.xTol")}`}
                  </span>
                  <span style={{ ...noteStyle, flex: 1 }}>{notes.join(" · ")}</span>
                  <SysButton
                    variant="ghost"
                    size="compact"
                    aria-pressed={selectedRow}
                    onClick={() => viewDetail(it.k)}
                  >
                    {t("systems.camp.viewDetail")}
                  </SysButton>
                </li>
              );
            })}
          </ul>
          {minK !== null && minK > 0 ? (
            <div style={{ marginTop: 12 }}>
              <SysButton variant="secondary" size="compact" loading={loadingOlder} onClick={() => void loadOlder()}>
                {loadingOlder ? t("systems.camp.loading") : t("systems.camp.loadOlder", { n: minK })}
              </SysButton>
            </div>
          ) : null}
        </SysCard>
      ) : null}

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
