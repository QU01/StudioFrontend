"use client";

// Rail de gates del espacio de trabajo (fase 17, UI-SPEC §S4, D-344, D-346).
//
// - Los gates del veredicto que pide `WorkspaceView` con la campaña evaluada: G1–G6 o los que configura
//   el sistema (26-11, D-536), con los posteriores a G6 en un grupo aparte (D-538). Mientras carga, o si
//   falla, se pintan los seis de la plantilla. Cada gate es un botón (17-09, D-344) con `aria-pressed` y `aria-controls` hacia el
//   panel de causas, que se abre desde cualquier pestaña con el rail visible.
// - El selector «Campaña evaluada (G3–G6)» empieza en automático (sin `campaign_id`: elige el
//   servidor) y lista las campañas de esta versión con la elegibilidad que devuelve el servidor
//   (`campaignOption`). La campaña del veredicto automático no se repite como opción explícita:
//   elegirla equivale a la opción automática, y así una campaña heredada de otra versión también
//   aparece (en la propia opción automática).
// - «Firmar baseline» (17-10, D-347) a la derecha del selector, según `signAvailability`: primario
//   si se puede firmar; deshabilitado con el motivo visible y `aria-describedby` si no; con una
//   aprobación vigente, el chip «Aprobada por {firmante} · {fecha}» con los datos del servidor.
// - Ningún estado se inventa (T-17-18): cargando → «Evaluando…»; error → «—» y aviso con
//   «Reintentar».
// - 25-22 (D-510): un gate bloqueado por un hallazgo bloqueante abierto (`rid_bloqueante_abierto`) añade una línea
//   compacta por RID (`ridCausesForGate`: id, criterio afectado y acción de cierre) con «Abrir en Seguimiento»
//   (`onOpenRid`). `hallazgos_ilegibles` da un aviso de fallo cerrado. Textos del servidor como nodos de texto.
// - 26-11 (D-537): un gate con criterios que sólo avisan y no se cumplen lleva su cuenta, con el detalle al
//   pasar el puntero. Los que bloquean ya salen como causas del gate.

import { useId, useMemo, type CSSProperties } from "react";
import { Circle, CircleAlert, CircleCheck, CircleX, Download, LoaderCircle } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import {
  campaignOption,
  campaignStateKind,
  gateCriterionWarnings,
  gateDisplay,
  ridCausesForGate,
  signAvailability,
  splitProductAndPostGates,
  type CampaignOption,
  type CampaignStateKind,
  type RidCause,
} from "@/lib/systemsModel";
import type {
  CampaignStatus,
  DiscardedCampaign,
  Gate,
  GateCriterionStatus,
  Verdict,
  VerdictCampaign,
} from "@/lib/systemsTypes";
import { useAuth } from "@/components/auth/AuthContext";
import { FOCUS_RING, StatusChip, StatusGlyph, SysButton, TONES, type Tone } from "./ui";

export type VerdictState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; verdict: Verdict };

/** Lo que eligió el servidor en el último veredicto automático (`null` mientras no lo hay). */
export type AutoCampaign = { campana: VerdictCampaign | null; descartadas: DiscardedCampaign[] };

/** Los de la plantilla, sólo mientras no hay un veredicto que diga cuáles son los del sistema. */
const GATE_IDS = ["G1", "G2", "G3", "G4", "G5", "G6"] as const;

const GATE_LIST_STYLE: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 8 };

const MONO = "var(--quasar-font-mono)";

/** Selector nativo de 36 px en mono (versión y campaña evaluada). */
export const SYS_SELECT_STYLE: CSSProperties = {
  height: 36,
  padding: "0 8px",
  borderRadius: 8,
  border: "1px solid var(--sys-control-border)",
  background: "var(--surface-2)",
  color: "var(--ink-primary)",
  fontFamily: MONO,
  fontSize: 14,
  lineHeight: 1.5,
  maxWidth: 360,
};

const STATE_LABEL_KEY: Record<CampaignStateKind, string> = {
  en_curso: "inProgress",
  convergida: "converged",
  completada: "completed",
  tope_iteraciones: "iterationCap",
  tope_corridas: "runCap",
  estancada: "stalled",
  sin_candidato: "noCandidate",
  no_convergida: "notConverged",
  interrumpida: "interrupted",
  cancelada: "cancelled",
  error: "error",
};

type Translate = ReturnType<typeof useT>;

/** Etiqueta del estado de una campaña con el vocabulario de Campañas. */
export function campaignStateLabel(t: Translate, status: Pick<CampaignStatus, "estado" | "causas">): string {
  return t(`systems.camp.states.${STATE_LABEL_KEY[campaignStateKind(status)]}`);
}

function optionLabel(t: Translate, o: CampaignOption, stateText: string): string {
  const parts = [o.id, stateText];
  if (o.latestValid) parts.push(t("systems.gates.latestValid"));
  else if (o.eligibility === "diagnostico") parts.push(t("systems.gates.diagnostic"), t("systems.gates.notEligible"));
  else if (o.eligibility === "no_elegible") parts.push(t("systems.gates.notEligible"));
  return parts.join(" · ");
}

type GateView = {
  id: string;
  title: string;
  tone: Tone;
  icon: typeof Circle;
  spin: boolean;
  label: string;
  blocked: boolean;
  /** Criterios que sólo avisan y no se cumplen (D-537). */
  warnings: GateCriterionStatus[];
};

function gateView(t: Translate, g: Gate): GateView {
  const base = { id: g.gate, title: g.nombre, spin: false, blocked: false, warnings: gateCriterionWarnings(g) };
  const d = gateDisplay(g);
  if (d === "pasa") return { ...base, tone: "success", icon: CircleCheck, label: t("systems.gates.pass") };
  if (d === "bloqueado") return { ...base, tone: "error", icon: CircleX, label: t("systems.gates.blocked"), blocked: true };
  return { ...base, tone: "neutral", icon: Circle, label: t("systems.gates.pending") };
}

/** Los gates de la aprobación del producto y, aparte, los posteriores a G6 (D-538). */
function gateViews(t: Translate, state: VerdictState): { productGates: GateView[]; postGates: GateView[] } {
  if (state.status !== "ready") {
    const loading = state.status === "loading";
    const productGates = GATE_IDS.map(
      (id): GateView => ({
        id,
        title: id,
        tone: "neutral",
        icon: loading ? LoaderCircle : Circle,
        spin: loading,
        label: loading ? t("systems.gates.evaluating") : t("systems.common.none"),
        blocked: false,
        warnings: [],
      }),
    );
    return { productGates, postGates: [] };
  }
  const { productGates, postGates } = splitProductAndPostGates(state.verdict.gates ?? []);
  return { productGates: productGates.map((g) => gateView(t, g)), postGates: postGates.map((g) => gateView(t, g)) };
}

export function GateRail({
  verdictState,
  campaigns,
  auto,
  evaluatedCampaignId,
  onEvaluatedCampaignChange,
  onRetry,
  openGate,
  onOpenGate,
  onSign,
  onDownloadReport,
  downloadingReport = false,
  onOpenRid,
}: {
  verdictState: VerdictState;
  campaigns: CampaignStatus[] | null;
  auto: AutoCampaign | null;
  evaluatedCampaignId: string | null;
  onEvaluatedCampaignChange: (campaignId: string | null) => void;
  onRetry: () => void;
  /** Gate cuyo panel de causas está abierto (`null` si ninguno). */
  openGate: string | null;
  /** Pulsar un gate: abre (o cierra, si ya estaba abierto) su panel de causas. */
  onOpenGate: (gateId: string, button: HTMLButtonElement) => void;
  /** «Firmar baseline»: abre el diálogo de firma (sólo se ofrece si `signAvailability` lo permite). */
  onSign: () => void;
  /** «Descargar PDF» (D-304): el informe de la versión con la campaña evaluada. */
  onDownloadReport?: () => void;
  downloadingReport?: boolean;
  /** «Abrir en Seguimiento» de un RID que bloquea un gate (25-22, D-510). */
  onOpenRid?: (ridId: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { user } = useAuth();
  const uid = useId();
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const descartadas = auto?.descartadas ?? [];
  const autoCampaign = auto?.campana ?? null;
  const ctx = {
    autoCampaignId: autoCampaign?.campaign_id ?? null,
    autoRole: autoCampaign?.rol ?? null,
    descartadas,
  };

  // Opción automática: la campaña que eligió el servidor, «sin campaña elegible» o «Cargando…».
  let autoLabel: string;
  if (auto === null) autoLabel = t("systems.common.loading");
  else if (!autoCampaign) autoLabel = t("systems.gates.noneEligible");
  else {
    // Una campaña heredada de otra versión no está en `campaigns`: se compone su fila con lo que
    // trae el veredicto (sin causas de parada).
    const row: CampaignStatus = campaigns?.find((c) => c.campaign_id === autoCampaign.campaign_id) ?? {
      campaign_id: autoCampaign.campaign_id,
      baseline: autoCampaign.baseline,
      estado: autoCampaign.estado,
      causas: [],
      iteracion_cerrada: null,
      corridas_usadas: 0,
      creada_en: null,
      terminada_en: autoCampaign.terminada_en,
      lanzada_por: autoCampaign.lanzada_por,
      plan_hash: null,
      bundle_sha256: autoCampaign.bundle_sha256,
    };
    autoLabel = optionLabel(t, campaignOption(row, ctx), campaignStateLabel(t, row));
  }

  const explicit = (campaigns ?? [])
    .filter((c) => c.campaign_id !== autoCampaign?.campaign_id)
    .map((c) => ({ option: campaignOption(c, ctx), stateText: campaignStateLabel(t, c) }));

  // Si la elegida ya no está en la lista (p. ej. tras recargar campañas), se mantiene visible.
  const missingSelected =
    evaluatedCampaignId !== null &&
    evaluatedCampaignId !== autoCampaign?.campaign_id &&
    !explicit.some((e) => e.option.id === evaluatedCampaignId);

  const { productGates, postGates } = gateViews(t, verdictState);
  const postId = `${uid}-post-gates`;

  // D-510: RID bloqueantes abiertos por gate, y si el registro de hallazgos no se pudo leer (fallo cerrado).
  const readyVerdict = verdictState.status === "ready" ? verdictState.verdict : null;
  const ridLines: { gate: string; rid: RidCause }[] = readyVerdict
    ? (readyVerdict.gates ?? []).flatMap(({ gate }) => ridCausesForGate(readyVerdict, gate).map((rid) => ({ gate, rid })))
    : [];
  const findingsUnreadable = (readyVerdict?.gates ?? []).some((g) => (g.causas ?? []).some((c) => c.regla === "hallazgos_ilegibles"));

  // «Firmar baseline» (D-347): habilitado, deshabilitado con su motivo visible o, con la versión
  // aprobada, sustituido por el chip con la identidad y la fecha que devuelve el servidor.
  const errorId = `${uid}-verdict-error`;
  const reasonId = `${uid}-sign-reason`;
  const sign = signAvailability(verdictState.status === "ready" ? verdictState.verdict : null);
  const vigente = verdictState.status === "ready" ? (verdictState.verdict.aprobacion?.vigente ?? null) : null;
  let signArea;
  if (sign.reason?.kind === "approved" && vigente) {
    // Identidad (vetable, 17-13): el usuario actual por su nombre; otro, por su id «#{autor}».
    const autor = vigente.autor;
    const signer =
      autor == null
        ? t("systems.common.none")
        : user && String(autor) === String(user.id)
          ? user.username
          : `#${autor}`;
    const parsed = vigente.fecha ? new Date(vigente.fecha) : null;
    const date = parsed && !Number.isNaN(parsed.getTime()) ? dateFmt.format(parsed) : (vigente.fecha ?? t("systems.common.none"));
    signArea = (
      <StatusChip
        tone="success"
        icon={CircleCheck}
        label={t("systems.gates.approved", { signer, date })}
        title={vigente.veredicto_sha256 ? `sha256 ${vigente.veredicto_sha256}` : undefined}
      />
    );
  } else if (sign.canSign) {
    signArea = (
      <SysButton variant="primary" onClick={onSign}>
        {t("systems.gates.sign")}
      </SysButton>
    );
  } else {
    // El motivo siempre visible y enlazado (§Accesibilidad); con el veredicto fallido, el aviso
    // de error del rail ya es el motivo.
    let reason: string | null = null;
    if (verdictState.status === "loading") reason = t("systems.gates.evaluating");
    else if (verdictState.status === "ready") {
      if (sign.reason?.kind === "gate") reason = t("systems.gates.signBlocked", { gate: sign.reason.gate });
      else if (sign.reason?.kind === "noCampaign") reason = t("systems.gates.signNoCampaign");
      else reason = t("systems.gates.signNotApprovable");
    }
    signArea = (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <SysButton variant="primary" disabled aria-describedby={reason ? reasonId : errorId}>
          {t("systems.gates.sign")}
        </SysButton>
        {reason ? (
          <span id={reasonId} style={{ fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-muted)", maxWidth: 280 }}>
            {reason}
          </span>
        ) : null}
      </span>
    );
  }

  const gateItem = (g: GateView) => {
    const pressed = openGate === g.id;
    const border = pressed
      ? g.blocked
        ? "#F87171"
        : "#5CB4FF"
      : g.blocked
        ? "rgba(239,68,68,0.55)"
        : "var(--sys-line)";
    return (
      <li key={g.id}>
        <button
          type="button"
          title={g.title}
          aria-pressed={pressed}
          aria-controls="sys-causes-panel"
          // El elemento pulsado vuelve a recibir el foco al cerrar el panel (Esc o cerrar).
          onClick={(e) => onOpenGate(g.id, e.currentTarget)}
          className={FOCUS_RING}
          style={{
            height: 44,
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "0 12px",
            borderRadius: 12,
            border: `1px solid ${border}`,
            background: pressed && g.blocked ? "rgba(239,68,68,0.12)" : "var(--surface-1)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: 14,
            lineHeight: 1.5,
            whiteSpace: "nowrap",
            cursor: "pointer",
          }}
        >
          <StatusGlyph tone={g.tone} icon={g.icon} spin={g.spin} size={16} />
          <span style={{ fontWeight: 600, color: "var(--ink-primary)" }}>{g.id}</span>
          <span style={{ fontWeight: 400, color: TONES[g.tone].text }}>{g.label}</span>
          {g.warnings.length > 0 ? (
            <span
              role="img"
              aria-label={t("systems.gates.criterionWarnings", { n: g.warnings.length })}
              title={[
                t("systems.gates.criterionWarnings", { n: g.warnings.length }),
                ...g.warnings.map((c) => `${c.texto}: ${c.mensaje}`),
              ].join("\n")}
              style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, fontWeight: 600, color: TONES.warning.text }}
            >
              <CircleAlert size={14} strokeWidth={1.5} aria-hidden />
              {g.warnings.length}
            </span>
          ) : null}
        </button>
      </li>
    );
  };

  return (
    <div
      style={{
        background: "var(--sys-rail)",
        padding: "12px 24px",
        borderBottom: "1px solid var(--sys-divider)",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 12,
      }}
    >
      <ul style={GATE_LIST_STYLE}>{productGates.map(gateItem)}</ul>
      {postGates.length > 0 ? (
        // D-536, D-538: los gates posteriores a G6 van aparte; detienen el avance siguiente, no la aprobación.
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            paddingLeft: 12,
            borderLeft: "1px solid var(--sys-line)",
          }}
        >
          <span
            id={postId}
            title={t("systems.gates.postProductHint")}
            style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" }}
          >
            {t("systems.gates.postProductDivider")}
          </span>
          <ul aria-labelledby={postId} style={GATE_LIST_STYLE}>
            {postGates.map(gateItem)}
          </ul>
        </div>
      ) : null}

      {verdictState.status === "error" ? (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span id={errorId} role="alert" style={{ fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: TONES.error.text }}>
            {t("systems.gates.verdictFailed")}
            {verdictState.message ? ` ${verdictState.message}` : ""}
          </span>
          <SysButton variant="secondary" size="compact" onClick={onRetry}>
            {t("systems.common.retry")}
          </SysButton>
        </span>
      ) : null}

      <label style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" }}>
          {t("systems.gates.campaign")}
        </span>
        <select
          className={FOCUS_RING}
          style={SYS_SELECT_STYLE}
          value={evaluatedCampaignId ?? ""}
          onChange={(e) => onEvaluatedCampaignChange(e.target.value === "" ? null : e.target.value)}
        >
          <option value="">{autoLabel}</option>
          {missingSelected ? <option value={evaluatedCampaignId ?? ""}>{evaluatedCampaignId}</option> : null}
          {explicit.map(({ option, stateText }) => (
            <option
              key={option.id}
              value={option.id}
              disabled={option.disabled}
              title={option.reason ?? undefined}
            >
              {optionLabel(t, option, stateText)}
            </option>
          ))}
        </select>
      </label>

      {signArea}
      {onDownloadReport ? (
        <SysButton
          variant="secondary"
          icon={Download}
          loading={downloadingReport}
          title={t("systems.gates.reportHint")}
          onClick={onDownloadReport}
        >
          {t("systems.gates.report")}
        </SysButton>
      ) : null}

      {findingsUnreadable ? (
        <p role="alert" style={{ flexBasis: "100%", margin: 0, fontSize: 12, lineHeight: 1.4, color: TONES.error.text }}>
          {t("systems.tracking.gate.unreadable")}
        </p>
      ) : null}
      {ridLines.length > 0 ? (
        <ul
          aria-label={t("systems.tracking.gate.label")}
          style={{ flexBasis: "100%", listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}
        >
          {ridLines.map(({ gate, rid }) => (
            <li
              key={`${gate}-${rid.id}`}
              style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 12, lineHeight: 1.4 }}
            >
              <StatusGlyph tone="error" icon={CircleAlert} size={14} />
              <span style={{ fontFamily: MONO, fontWeight: 600, color: "var(--ink-primary)" }}>
                {t("systems.tracking.gate.line", { gate, id: rid.id })}
              </span>
              {rid.criterio ? (
                <span style={{ color: "var(--ink-muted)", overflowWrap: "anywhere" }}>
                  {t("systems.tracking.gate.criterion", { criterion: rid.criterio })}
                </span>
              ) : null}
              {rid.accion ? (
                <span style={{ color: "var(--ink-muted)", overflowWrap: "anywhere" }}>
                  {t("systems.tracking.gate.action", { action: rid.accion })}
                </span>
              ) : null}
              {onOpenRid ? (
                <button
                  type="button"
                  aria-label={t("systems.tracking.gate.openAria", { id: rid.id })}
                  onClick={() => onOpenRid(rid.id)}
                  className={`hover:underline ${FOCUS_RING}`}
                  style={{
                    padding: 0,
                    border: "none",
                    background: "transparent",
                    color: "var(--sys-link)",
                    fontSize: 12,
                    fontWeight: 600,
                    lineHeight: 1.4,
                    cursor: "pointer",
                  }}
                >
                  {t("systems.tracking.gate.open")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
