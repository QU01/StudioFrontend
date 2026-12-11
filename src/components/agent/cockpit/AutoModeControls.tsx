"use client";

// Modo auto EXPERIMENTAL de QUO (2026-12-11, backend `agents/auto_mode`).
//   - `AutoModeToggle`: interruptor y horizonte en horas del chat (cockpit, bajo auto_resume).
//   - `AutoModeBanner`: franja del chat mientras QUO trabaja solo, con «Detener».
//   - `AutoModeSwitch`: interruptor «Auto» del compositor, junto a «Mode». En un chat que aún no
//     existe queda pendiente (`autoModeDraft`) y se guarda al crearse, antes del primer mensaje.
// Los tres se sincronizan con `AUTO_MODE_SETTING_EVENT`.
// El estado vivo llega por el evento `auto_mode_state` (store `autoMode`); al montar se lee de
// `GET …/settings` (`auto_mode_status`) para no perderlo al cambiar de chat.

import { useCallback, useEffect, useState, type CSSProperties } from "react";

import { Notice } from "@/components/phy/ui";
import { SmallSwitch } from "@/components/design-workflows/builder/bits/controls";
import {
  AUTO_MODE_SETTING_EVENT,
  getSessionSettings,
  notifyAutoModeSetting,
  putSessionSettings,
  type SessionAgentSettings,
  type SessionAgentSettingsPatch,
} from "@/lib/agentTasks";
import { useT } from "@/lib/i18n";
import { useAgentStream } from "@/stores/agentStream";

const TEXT_14: CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  lineHeight: 1.5,
  color: "var(--ink-primary)",
};
const TEXT_12: CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  lineHeight: 1.5,
  color: "var(--ink-dim)",
};
const MONO_12: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: "12px" };

const REASONS = new Set(["done", "deadline", "idle", "cancelled", "disabled"]);

/** PUT de los ajustes del chat y, si cambió el modo auto, aviso a los demás controles. */
async function guardarAjustes(
  sessionId: string,
  patch: SessionAgentSettingsPatch,
): Promise<SessionAgentSettings | { error: string }> {
  const r = await putSessionSettings(sessionId, patch);
  if (!("error" in r) && patch.auto_mode !== undefined) notifyAutoModeSetting(sessionId, r.auto_mode);
  return r;
}

/** Llama a `fn(on)` cuando otro control cambia el modo auto de `sessionId`. */
function useAutoModeSetting(sessionId: string | null, fn: (on: boolean) => void): void {
  useEffect(() => {
    if (!sessionId) return;
    const oir = (e: Event) => {
      const d = (e as CustomEvent<{ sessionId: string; on: boolean }>).detail;
      if (d && d.sessionId === sessionId) fn(d.on);
    };
    window.addEventListener(AUTO_MODE_SETTING_EVENT, oir);
    return () => window.removeEventListener(AUTO_MODE_SETTING_EVENT, oir);
  }, [sessionId, fn]);
}

/** Interruptor del modo auto del chat y su horizonte en horas. */
export function AutoModeToggle({ sessionId }: { sessionId: string }) {
  const t = useT();
  const [loaded, setLoaded] = useState<{ sid: string; data: SessionAgentSettings | null } | null>(null);
  const [hoursDraft, setHoursDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getSessionSettings(sessionId).then((r) => {
      if (alive) setLoaded({ sid: sessionId, data: r });
    });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  const alCambiarFuera = useCallback(
    (on: boolean) =>
      setLoaded((prev) => (prev && prev.sid === sessionId && prev.data ? { ...prev, data: { ...prev.data, auto_mode: on } } : prev)),
    [sessionId],
  );
  useAutoModeSetting(sessionId, alCambiarFuera);

  const data = loaded && loaded.sid === sessionId ? loaded.data : null;
  if (!data) return null;

  const guardar = (patch: SessionAgentSettingsPatch) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    void guardarAjustes(sessionId, patch).then((r) => {
      setSaving(false);
      if ("error" in r) {
        setSaveError(r.error);
        return;
      }
      setLoaded({ sid: sessionId, data: r });
      setHoursDraft(null);
    });
  };

  const confirmarHoras = () => {
    if (hoursDraft === null) return;
    const n = Number(hoursDraft.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) {
      setHoursDraft(null);
      return;
    }
    guardar({ auto_mode_hours: Math.min(n, data.auto_mode_max_hours) });
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingTop: 12,
        borderTop: "1px solid rgba(255,255,255,0.06)",
      }}
    >
      <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
        <span style={{ paddingTop: 2 }}>
          <SmallSwitch
            checked={data.auto_mode}
            onChange={(next) => {
              if (!data.auto_mode_available && next) return;
              guardar({ auto_mode: next });
            }}
          />
        </span>
        <span style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ ...TEXT_14, color: data.auto_mode ? "var(--warning)" : TEXT_14.color }}>
            {t("agent.tasks.autoMode")}
          </span>
          <span style={TEXT_12}>{t("agent.tasks.autoModeHelp")}</span>
        </span>
      </label>
      <label style={{ display: "flex", alignItems: "center", gap: 8, paddingLeft: 40 }}>
        <span style={TEXT_12}>{t("agent.tasks.autoModeHours", { max: data.auto_mode_max_hours })}</span>
        <input
          type="number"
          min={0.25}
          step={0.5}
          max={data.auto_mode_max_hours}
          value={hoursDraft ?? String(data.auto_mode_hours)}
          onChange={(e) => setHoursDraft(e.target.value)}
          onBlur={confirmarHoras}
          onKeyDown={(e) => {
            if (e.key === "Enter") confirmarHoras();
          }}
          style={{
            ...MONO_12,
            width: 72,
            padding: "2px 6px",
            borderRadius: "var(--radius-md)",
            background: "transparent",
            border: "1px solid rgba(255,255,255,0.10)",
            color: "var(--ink-primary)",
          }}
        />
      </label>
      {!data.auto_mode_available && <Notice tone="warn">{t("agent.tasks.autoModeUnavailable")}</Notice>}
      {saveError && <Notice tone="err">{t("agent.tasks.actionFailed", { message: saveError })}</Notice>}
    </div>
  );
}

/** Franja del chat con el modo auto en marcha (o recién cerrado), con «Detener». */
export function AutoModeBanner({ sessionId }: { sessionId: string | null }) {
  const t = useT();
  const vivo = useAgentStream((s) => s.autoMode);
  const [inicial, setInicial] = useState<{ sid: string; remainingS: number | null; turns: number; at: number } | null>(
    null,
  );
  const [now, setNow] = useState(() => Date.now());
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    void getSessionSettings(sessionId).then((r) => {
      if (!alive) return;
      const st = r?.auto_mode_status;
      setInicial(st?.active ? { sid: sessionId, remainingS: st.remaining_s, turns: st.turns, at: Date.now() } : null);
    });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  if (!sessionId) return null;
  const propio = vivo && vivo.sessionId === sessionId ? vivo : null;
  const usarVivo = propio && (!inicial || inicial.sid !== sessionId || propio.at >= inicial.at);
  const enMarcha = usarVivo ? propio.state === "running" : inicial?.sid === sessionId;
  const cerrado = usarVivo && propio.state === "finished" && now - propio.at < 120_000 ? propio : null;
  if (!enMarcha && !cerrado) return null;

  const restanteS = usarVivo ? propio.remainingS : inicial?.remainingS ?? null;
  const base = usarVivo ? propio.at : inicial?.at ?? now;
  const quedanH = restanteS === null ? null : Math.max(0, restanteS - (now - base) / 1000) / 3600;
  const turnos = usarVivo ? propio.turns : inicial?.turns ?? null;

  const detener = () => {
    if (stopping) return;
    setStopping(true);
    void guardarAjustes(sessionId, { auto_mode: false }).then(() => setStopping(false));
  };

  const motivo = cerrado?.reason && REASONS.has(cerrado.reason) ? t(`agent.tasks.autoModeReason_${cerrado.reason}`) : cerrado?.reason ?? "";

  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 32,
        padding: "0 16px",
        borderBottom: "1px solid rgba(255,255,255,0.06)",
        background: cerrado ? "transparent" : "rgba(255, 176, 32, 0.08)",
        ...MONO_12,
        color: cerrado ? "var(--ink-dim)" : "var(--warning)",
      }}
    >
      {cerrado ? (
        <span>{t("agent.tasks.autoModeFinished", { reason: motivo })}</span>
      ) : (
        <>
          <span>{t("agent.tasks.autoModeBanner")}</span>
          {quedanH !== null && (
            <span style={{ color: "var(--ink-dim)" }}>
              {t("agent.tasks.autoModeRemaining", { h: quedanH.toFixed(1) })}
            </span>
          )}
          {typeof turnos === "number" && turnos > 0 && (
            <span style={{ color: "var(--ink-dim)" }}>{t("agent.tasks.autoModeTurns", { n: turnos + 1 })}</span>
          )}
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="hitl-focusable"
            onClick={detener}
            disabled={stopping}
            style={{
              ...MONO_12,
              padding: "0 8px",
              borderRadius: "var(--radius-md)",
              background: "transparent",
              border: "1px solid rgba(255,255,255,0.10)",
              color: "var(--ink-muted)",
              cursor: stopping ? "default" : "pointer",
            }}
          >
            {t("agent.tasks.autoModeStop")}
          </button>
        </>
      )}
    </div>
  );
}

/** Interruptor «Auto» del compositor, junto a «Mode». */
export function AutoModeSwitch({ sessionId }: { sessionId: string | null }) {
  const t = useT();
  const draft = useAgentStream((s) => s.autoModeDraft);
  const setDraft = useAgentStream((s) => s.setAutoModeDraft);
  const [loaded, setLoaded] = useState<{ sid: string; on: boolean; available: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    void getSessionSettings(sessionId).then((r) => {
      if (alive && r) setLoaded({ sid: sessionId, on: r.auto_mode, available: r.auto_mode_available });
    });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  const alCambiarFuera = useCallback(
    (on: boolean) => setLoaded((prev) => (prev && prev.sid === sessionId ? { ...prev, on } : prev)),
    [sessionId],
  );
  useAutoModeSetting(sessionId, alCambiarFuera);

  const actual = sessionId ? (loaded && loaded.sid === sessionId ? loaded : null) : null;
  // Chat que aún no existe: el estado es el pendiente del store.
  const on = sessionId ? actual?.on === true : draft;
  const disponible = sessionId ? actual?.available !== false : true;

  const alternar = () => {
    if (saving) return;
    setError(null);
    if (!sessionId) {
      setDraft(!draft);
      return;
    }
    if (!actual || (!actual.available && !on)) return;
    setSaving(true);
    void guardarAjustes(sessionId, { auto_mode: !on }).then((r) => {
      setSaving(false);
      if ("error" in r) setError(r.error);
      else setLoaded({ sid: sessionId, on: r.auto_mode, available: r.auto_mode_available });
    });
  };

  const titulo = error
    ? t("agent.tasks.actionFailed", { message: error })
    : !disponible
      ? t("agent.tasks.autoModeUnavailable")
      : t("agent.tasks.autoModeComposerTitle");

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={t("agent.tasks.autoMode")}
      title={titulo}
      onClick={alternar}
      disabled={saving || !disponible}
      className="hitl-focusable disabled:opacity-40 disabled:cursor-not-allowed"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        height: 28,
        padding: "0 8px",
        borderRadius: 7,
        background: on ? "rgba(255, 176, 32, 0.10)" : "transparent",
        border: `1px solid ${on ? "rgba(255, 176, 32, 0.45)" : "transparent"}`,
        color: error ? "var(--danger, #ff6b6b)" : on ? "var(--warning)" : "var(--ink-muted)",
        fontSize: 12.5,
        whiteSpace: "nowrap",
        cursor: "pointer",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: "relative",
          width: 22,
          height: 12,
          borderRadius: 6,
          background: on ? "var(--warning)" : "#2A3441",
          transition: "background 120ms",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 2,
            left: on ? 12 : 2,
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: on ? "#1A1300" : "#8A96A6",
            transition: "left 120ms",
          }}
        />
      </span>
      {t("agent.tasks.autoModeShort")}
    </button>
  );
}
