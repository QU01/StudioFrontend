"use client";

import { useEffect, useState } from "react";
import { X, KeyRound, ShieldCheck, ShieldAlert, Loader2, Check } from "lucide-react";
import {
  setProvider,
  getQuasarBridge,
  fetchCodexStatus,
  fetchClaudeCodeStatus,
  fetchDevinStatus,
  fetchAgyStatus,
  setAgyAuthMode,
  PROVIDERS_SIN_CLAVE,
  type AgyAuthMode,
  type AgyStatus,
  type ClaudeCodeStatus,
  type CodexStatus,
  type DevinStatus,
  type ProviderId,
} from "@/lib/agent-api";
import { dispatchAgentEvent } from "@/lib/agent-events";
import { useLocale, useT, type Locale } from "@/lib/i18n";
import { McpServersPanel } from "./McpServersPanel";
import { PythonPackagesPanel } from "./PythonPackagesPanel";
import { ExternalAgentsPanel } from "./ExternalAgentsPanel";
import { PlatformHealthPanel, PYTHON_PACKAGES_ANCHOR } from "./PlatformHealthPanel";

// Model catalogs (RESEARCH, current 2026). NO gemini-2.0-* (discontinued 2026-06-01).
const GEMINI_MODELS = [
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash (rápido)" },
  { id: "gemini-3.1-pro", label: "Gemini 3.1 Pro (potente)" },
];

// Claude Code (ADR 0007) acepta alias (la suscripción decide a qué versión apunta cada uno) e IDs fijados.
const CLAUDE_CODE_MODELS = [
  { id: "default", label: "Por defecto de tu plan" },
  { id: "sonnet", label: "Sonnet (equilibrado)" },
  { id: "opus", label: "Opus (máxima capacidad)" },
  { id: "claude-opus-5-6", label: "Opus 5.6 (ID fijado)" },
  { id: "haiku", label: "Haiku (rápido)" },
];

const DEVIN_MODELS = [
  { id: "default", label: "Por defecto de tu cuenta" },
  { id: "adaptive", label: "Adaptive (enrutador inteligente)" },
  { id: "swe", label: "SWE (rápido y eficiente)" },
  { id: "sonnet", label: "Claude Sonnet" },
  { id: "opus", label: "Claude Opus" },
  { id: "gpt", label: "GPT (OpenAI)" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini" },
];

// Antigravity CLI: IDs de `agy models` (el sufijo es el nivel de pensamiento). El selector del
// cockpit lista el catálogo completo de tu cuenta vía /provider/models.
const AGY_MODELS = [
  { id: "default", label: "Por defecto de agy" },
  { id: "gemini-4-neon-high", label: "Gemini 4 Neon (High)" },
  { id: "gemini-4-argon-high", label: "Gemini 4 Argon (High)" },
  { id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" },
  { id: "gemini-3.8-flash-medium", label: "Gemini 3.8 Flash (Medium)" },
  { id: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)" },
  { id: "claude-sonnet-5-5-medium", label: "Claude Sonnet 5.5 (Medium)" },
  { id: "gpt-oss-120b-medium", label: "GPT-OSS 120B (Medium)" },
];

const OLLAMA_DEFAULT_BASE = "http://localhost:11434/v1";
const OPENROUTER_DEFAULT_BASE = "https://openrouter.ai/api/v1";

type SaveState = "idle" | "saving" | "saved" | "error";

// Estado del proveedor Claude Code (ADR 0007). Sin campo de clave: el usuario inicia
// sesión en SU Claude Code con el flujo de Anthropic; Quasar nunca ve la credencial.
function ClaudeCodeStatusBlock({ status }: { status: ClaudeCodeStatus | undefined }) {
  return (
    <div className="space-y-1.5">
      <label className="text-[11px] uppercase tracking-widest text-white/40">Suscripción</label>
      {status === undefined ? (
        <div className="flex items-center gap-2 text-[11px] text-white/40">
          <Loader2 size={12} className="animate-spin" /> Comprobando Claude Code…
        </div>
      ) : status.available ? (
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{
            backgroundColor: "color-mix(in oklch, var(--success) 10%, transparent)",
            color: "var(--success)",
          }}
        >
          <ShieldCheck size={13} className="mt-0.5 flex-shrink-0" />
          <span>
            Claude Code {status.version ?? ""} con sesión iniciada
            {status.plan ? ` (plan ${status.plan})` : ""}
            {status.account && status.account !== "claude.ai" ? ` — autenticación: ${status.account}` : ""}.
            Los turnos consumen tu propia suscripción.
          </span>
        </div>
      ) : (
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{
            backgroundColor: "color-mix(in oklch, var(--warning) 12%, transparent)",
            color: "var(--warning)",
          }}
        >
          <ShieldAlert size={13} className="mt-0.5 flex-shrink-0" />
          <span>
            {status.error || "Claude Code no está listo"}
            {status.installed === false ? (
              <>
                {" "}Instálalo desde <span className="font-mono">claude.com/claude-code</span> y después ejecuta{" "}
                <code>claude auth login</code> en una terminal.
              </>
            ) : null}
          </span>
        </div>
      )}
      <p className="text-[10px] text-white/30 leading-relaxed">
        Sin API key: QUO ejecuta tu Claude Code, sin modificar y aislado (sólo con las herramientas de
        Quasar), y la sesión la inicias tú en tu terminal con <code>claude auth login</code>. Quasar
        nunca lee ni guarda tus credenciales. El uso cuenta contra los límites de tu plan.
      </p>
    </div>
  );
}

function DevinStatusBlock({ status }: { status: DevinStatus | undefined }) {
  return (
    <div className="space-y-1.5">
      <label className="text-[11px] uppercase tracking-widest text-white/40">Suscripción</label>
      {status === undefined ? (
        <div className="flex items-center gap-2 text-[11px] text-white/40">
          <Loader2 size={12} className="animate-spin" /> Comprobando Devin CLI…
        </div>
      ) : status.available ? (
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{
            backgroundColor: "color-mix(in oklch, var(--success) 10%, transparent)",
            color: "var(--success)",
          }}
        >
          <ShieldCheck size={13} className="mt-0.5 flex-shrink-0" />
          <span>
            Devin CLI {status.version ?? ""} autenticado
            {status.account ? ` (${status.account})` : ""}. Los turnos usan tu cuenta de Devin.
          </span>
        </div>
      ) : (
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{
            backgroundColor: "color-mix(in oklch, var(--warning) 12%, transparent)",
            color: "var(--warning)",
          }}
        >
          <ShieldAlert size={13} className="mt-0.5 flex-shrink-0" />
          <span>
            {status.error || "Devin CLI no está listo"}
            {status.installed === false ? (
              <>
                {" "}Instálalo con <code>irm https://static.devin.ai/cli/setup.ps1 | iex</code> (PowerShell) y ejecuta{" "}
                <code>devin auth login</code>.
              </>
            ) : null}
          </span>
        </div>
      )}
      <p className="text-[10px] text-white/30 leading-relaxed">
        Sin API key: QUO lanza tu <code>devin acp</code> aislado (sólo con las herramientas MCP de
        Quasar Studio) y la sesión la inicias tú en tu terminal con <code>devin auth login</code>.
      </p>
    </div>
  );
}

interface AgyStatusBlockProps {
  status: AgyStatus | undefined;
  /** Cambio de modo en curso (deshabilita el selector). */
  switching: boolean;
  switchError: string;
  onModeChange: (mode: AgyAuthMode) => void;
  apiKey: string;
  onApiKeyChange: (value: string) => void;
}

const AGY_AUTH_OPTIONS: { id: AgyAuthMode; label: string; hint: string }[] = [
  { id: "account", label: "Cuenta de Google", hint: "La sesión que iniciaste en agy" },
  { id: "api_key", label: "Clave de Gemini", hint: "Clave de Google AI Studio" },
];

function AgyStatusBlock({
  status,
  switching,
  switchError,
  onModeChange,
  apiKey,
  onApiKeyChange,
}: AgyStatusBlockProps) {
  const modo: AgyAuthMode = status?.auth_mode ?? "account";
  const conClave = modo === "api_key";
  const bloqueado = status?.auth_mode_locked === true;
  return (
    <div className="space-y-1.5">
      <label className="text-[11px] uppercase tracking-widest text-white/40">Autenticación</label>
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Autenticación de Antigravity CLI">
        {AGY_AUTH_OPTIONS.map((o) => {
          const activo = modo === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={activo}
              disabled={status === undefined || switching || bloqueado || activo}
              onClick={() => onModeChange(o.id)}
              className="rounded-lg px-2 py-2 text-left transition-all disabled:cursor-default"
              style={{
                backgroundColor: activo
                  ? "color-mix(in oklch, var(--electric) 18%, var(--surface-3))"
                  : "var(--surface-3)",
                border: activo
                  ? "1px solid color-mix(in oklch, var(--electric) 50%, transparent)"
                  : "1px solid rgba(255,255,255,0.06)",
                color: activo ? "var(--electric)" : "rgba(255,255,255,0.7)",
                opacity: !activo && (bloqueado || switching) ? 0.5 : 1,
              }}
            >
              <div className="text-[11px] font-medium">{o.label}</div>
              <div className="text-[10px] opacity-70">{o.hint}</div>
            </button>
          );
        })}
      </div>
      {bloqueado && (
        <p className="text-[10px] text-white/40">
          Fijado por la variable de entorno <code>QUASAR_AGY_AUTH</code>.
        </p>
      )}
      {switchError && (
        <p className="text-[11px]" style={{ color: "var(--quasar-error, #EF4444)" }}>
          {switchError}
        </p>
      )}

      {conClave && (
        <div className="space-y-1 pt-1">
          <input
            type="password"
            value={apiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
            placeholder={
              status?.has_api_key
                ? "Ya hay una clave; pega otra para reemplazarla"
                : "Pega tu clave de Gemini (no se muestra tras guardar)"
            }
            autoComplete="off"
            aria-label="Clave de Gemini para Antigravity CLI"
            className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
            style={{
              backgroundColor: "var(--surface-3)",
              border: "1px solid rgba(255,255,255,0.08)",
              color: "#fff",
            }}
          />
          <p className="text-[10px] text-white/30 leading-relaxed">
            Se guarda cifrada como las demás claves y se usa al pulsar «Guardar». Si no pegas
            ninguna, se usa <code>GEMINI_API_KEY</code> o la del proveedor Gemini.
          </p>
        </div>
      )}

      {status === undefined || switching ? (
        <div className="flex items-center gap-2 text-[11px] text-white/40">
          <Loader2 size={12} className="animate-spin" /> Comprobando Antigravity CLI…
        </div>
      ) : status.available ? (
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{
            backgroundColor: "color-mix(in oklch, var(--success) 10%, transparent)",
            color: "var(--success)",
          }}
        >
          <ShieldCheck size={13} className="mt-0.5 flex-shrink-0" />
          <span>
            Antigravity CLI {status.version ?? ""} listo
            {conClave
              ? " con tu clave de Gemini."
              : ". Los turnos usan la sesión de tu cuenta de Google en agy."}
          </span>
        </div>
      ) : (
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{
            backgroundColor: "color-mix(in oklch, var(--warning) 12%, transparent)",
            color: "var(--warning)",
          }}
        >
          <ShieldAlert size={13} className="mt-0.5 flex-shrink-0" />
          <span>
            {status.error || "Antigravity CLI no está listo"}
            {status.installed === false ? (
              <>
                {" "}Instálalo con <code>winget install Google.AntigravityCLI</code> y ejecuta{" "}
                <code>agy</code> una vez para iniciar sesión.
              </>
            ) : null}
          </span>
        </div>
      )}
      <p className="text-[10px] text-white/30 leading-relaxed">
        QUO lanza tu <code>agy acp</code> aislado: sólo con las herramientas MCP de Quasar Studio
        (las nativas quedan bloqueadas). La FAQ de Antigravity no da soporte a envolver{" "}
        <code>agy</code> en otra aplicación con un plan de consumo; la clave de Gemini es la vía
        que documenta para terceros.
      </p>
    </div>
  );
}

interface SettingsPanelProps {
  onClose?: () => void;
}

export function SettingsPanel({ onClose }: SettingsPanelProps) {
  const bridge = getQuasarBridge();
  const hasBridge = Boolean(bridge);
  const { locale, setLocale } = useLocale();
  const t = useT();

  const [provider, setProviderId] = useState<ProviderId>("gemini");
  const [modelId, setModelId] = useState<string>(GEMINI_MODELS[0].id);
  const [apiBase, setApiBase] = useState<string>(OLLAMA_DEFAULT_BASE);
  const [apiKey, setApiKey] = useState<string>("");
  const [encryptionAvailable, setEncryptionAvailable] = useState<boolean | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [errorMsg, setErrorMsg] = useState<string>("");
  /** `undefined` = aún sin consultar (sólo se consulta al elegir Codex). */
  const [codex, setCodex] = useState<CodexStatus | undefined>(undefined);
  /** Igual para Claude Code (ADR 0007): sólo al elegir ese proveedor. */
  const [claudeCode, setClaudeCode] = useState<ClaudeCodeStatus | undefined>(undefined);
  const [devin, setDevin] = useState<DevinStatus | undefined>(undefined);
  const [agy, setAgy] = useState<AgyStatus | undefined>(undefined);
  const [agySwitching, setAgySwitching] = useState(false);
  const [agySwitchError, setAgySwitchError] = useState("");

  // Antigravity en modo clave API sí lleva clave: entra por el mismo flujo cifrado que el resto.
  const sinClave =
    PROVIDERS_SIN_CLAVE.includes(provider) && !(provider === "agy" && agy?.auth_mode === "api_key");

  async function handleAgyMode(mode: AgyAuthMode) {
    setAgySwitching(true);
    setAgySwitchError("");
    try {
      setAgy(await setAgyAuthMode(mode));
    } catch (err) {
      setAgySwitchError(err instanceof Error ? err.message : "No se pudo cambiar el modo.");
    } finally {
      setAgySwitching(false);
    }
  }

  // Estado de la suscripción, sólo cuando el proveedor elegido es Codex: levantar el
  // app-server cuesta ~1 s y no tiene sentido pagarlo si el usuario no va a usarlo.
  useEffect(() => {
    if (provider !== "codex") return;
    let cancelled = false;
    setCodex(undefined);
    void fetchCodexStatus().then((st) => {
      if (!cancelled) setCodex(st);
    });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  // Estado de Claude Code (instalado, versión, sesión), sólo con ese proveedor elegido.
  useEffect(() => {
    if (provider !== "claude_code") return;
    let cancelled = false;
    setClaudeCode(undefined);
    void fetchClaudeCodeStatus().then((st) => {
      if (!cancelled) setClaudeCode(st);
    });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  useEffect(() => {
    if (provider !== "devin") return;
    let cancelled = false;
    setDevin(undefined);
    void fetchDevinStatus().then((st) => {
      if (!cancelled) setDevin(st);
    });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  useEffect(() => {
    if (provider !== "agy") return;
    let cancelled = false;
    setAgy(undefined);
    void fetchAgyStatus().then((st) => {
      if (!cancelled) setAgy(st);
    });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  // Load saved provider selection + encryption availability from the Electron bridge.
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    (async () => {
      try {
        const avail = await bridge.keys.available();
        if (!cancelled) setEncryptionAvailable(avail);
      } catch {
        if (!cancelled) setEncryptionAvailable(false);
      }
      try {
        const cfg = await bridge.provider.get();
        if (cfg && !cancelled) {
          setProviderId((cfg.provider as ProviderId) ?? "gemini");
          if (cfg.model_id) setModelId(cfg.model_id);
          if (cfg.api_base) setApiBase(cfg.api_base);
        }
      } catch {
        /* no saved config yet */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // Keep model selection consistent with the chosen provider.
  useEffect(() => {
    if (provider === "gemini" && !GEMINI_MODELS.some((m) => m.id === modelId)) {
      setModelId(GEMINI_MODELS[0].id);
    }
    // Un id de Gemini arrastrado a Codex haría fallar el thread al abrirlo. Se limpia para
    // que la suscripción aplique su modelo por defecto (el selector del cockpit lista los
    // reales vía /provider/models).
    if (provider === "codex" && GEMINI_MODELS.some((m) => m.id === modelId)) {
      setModelId("");
    }
    // Un id que no está en la lista de Claude Code se normaliza al de tu plan.
    if (provider === "claude_code" && !CLAUDE_CODE_MODELS.some((m) => m.id === modelId)) {
      setModelId("default");
    }
    if (provider === "devin" && !DEVIN_MODELS.some((m) => m.id === modelId)) {
      setModelId("default");
    }
    if (provider === "agy" && !AGY_MODELS.some((m) => m.id === modelId)) {
      setModelId("default");
    }
  }, [provider, modelId]);

  async function handleSave() {
    setSaveState("saving");
    setErrorMsg("");
    try {
      const effectiveApiBase =
        provider === "ollama" || provider === "openai_compatible" || provider === "openrouter"
          ? apiBase
          : undefined;
      // Defensa en la frontera del cliente: un pegado con espacio inicial/final producía un
      // token Authorization malformado (401 "Missing Authentication header" en OpenRouter). El
      // backend vuelve a sanear, pero así el valor corrupto no sale ni del navegador.
      // Codex no lleva clave: la credencial es la del CLI. Mandar una vacía sería ruido, y
      // guardarla en el store cifrado, una entrada muerta.
      const cleanKey = sinClave ? undefined : apiKey.trim() || undefined;

      if (hasBridge && bridge) {
        // (1) Encrypt + persist the key (D-25). Skip if the user left it blank
        //     (e.g. re-saving provider/model without changing the key).
        if (cleanKey) {
          const res = await bridge.keys.set(provider, cleanKey);
          if (!res.ok) {
            if (res.reason === "no-encryption") {
              setEncryptionAvailable(false);
              throw new Error(
                "El cifrado del sistema no está disponible — la clave no se guardó en disco."
              );
            }
            throw new Error("No se pudo guardar la clave cifrada.");
          }
        }
        // (2) Persist the non-secret provider selection.
        await bridge.provider.set({ provider, model_id: modelId, api_base: effectiveApiBase });
        // (3) Apply to the backend: decrypt the key (or use the just-entered one) and POST.
        const keyToSend = sinClave
          ? undefined
          : cleanKey || (await bridge.keys.get(provider)) || undefined;
        await setProvider({
          provider,
          model_id: modelId,
          api_base: effectiveApiBase,
          api_key: keyToSend,
        });
      } else {
        // Web / dev: no Electron bridge. Send whatever the user typed (memory only);
        // persistence + encryption require the desktop shell (D-24 env override for devs).
        await setProvider({
          provider,
          model_id: modelId,
          api_base: effectiveApiBase,
          api_key: cleanKey,
        });
      }
      dispatchAgentEvent("provider:changed", { provider, model_id: modelId });
      if (provider === "agy") void fetchAgyStatus().then(setAgy);
      setApiKey("");
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 2500);
    } catch (err) {
      setSaveState("error");
      setErrorMsg(err instanceof Error ? err.message : "Error al guardar la configuración.");
    }
  }

  const showEncWarning = hasBridge && encryptionAvailable === false;
  const showDevNotice = !hasBridge;

  return (
    <div
      className="flex flex-col h-full"
      style={{ backgroundColor: "var(--surface-1)", color: "var(--ink-primary, #F5F7FA)" }}
    >
      {/* Header */}
      <div
        className="flex-shrink-0 flex items-center justify-between px-4 py-3 border-b"
        style={{ backgroundColor: "var(--surface-2)", borderColor: "rgba(255,255,255,0.06)" }}
      >
        <div className="flex items-center gap-2.5">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
            style={{
              background: "color-mix(in oklch, var(--electric) 12%, var(--surface-2))",
              border: "1px solid color-mix(in oklch, var(--electric) 25%, transparent)",
            }}
          >
            <KeyRound size={14} style={{ color: "var(--electric)" }} />
          </div>
          <div className="text-[13px] font-bold text-white leading-none">Proveedor de IA</div>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Cerrar ajustes"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-white/40 hover:text-white hover:bg-white/8 transition-all"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 custom-scrollbar">
        {/* Language (i18n, D-i18n). Same visual language as the provider selector below. */}
        <div className="space-y-1.5">
          <label className="text-[11px] uppercase tracking-widest text-white/40">
            {t("settings.language.label")}
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: "en", labelKey: "settings.language.english" },
                { id: "es", labelKey: "settings.language.spanish" },
              ] as { id: Locale; labelKey: string }[]
            ).map((l) => {
              const active = locale === l.id;
              return (
                <button
                  key={l.id}
                  onClick={() => setLocale(l.id)}
                  aria-pressed={active}
                  className="rounded-lg px-2 py-2 text-[11px] font-medium transition-all"
                  style={{
                    backgroundColor: active
                      ? "color-mix(in oklch, var(--electric) 18%, var(--surface-3))"
                      : "var(--surface-3)",
                    border: active
                      ? "1px solid color-mix(in oklch, var(--electric) 50%, transparent)"
                      : "1px solid rgba(255,255,255,0.06)",
                    color: active ? "var(--electric)" : "rgba(255,255,255,0.7)",
                  }}
                >
                  {t(l.labelKey)}
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-white/30 leading-relaxed">
            {t("settings.language.helper")}
          </p>
        </div>

        {/* Encryption status */}
        {hasBridge && encryptionAvailable === true && (
          <div
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-[11px]"
            style={{
              backgroundColor: "color-mix(in oklch, var(--quasar-success, #22C55E) 10%, transparent)",
              color: "var(--quasar-success, #22C55E)",
            }}
          >
            <ShieldCheck size={13} />
            Tu clave se cifra con el sistema (DPAPI) antes de guardarse.
          </div>
        )}
        {showEncWarning && (
          <div
            className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
            style={{
              backgroundColor: "color-mix(in oklch, var(--quasar-warning, #F59E0B) 12%, transparent)",
              color: "var(--quasar-warning, #F59E0B)",
            }}
          >
            <ShieldAlert size={13} className="mt-0.5 flex-shrink-0" />
            <span>
              El cifrado del sistema no está disponible en esta máquina. Por seguridad, la
              clave <strong>no se guardará en disco</strong>. Puedes usarla solo en esta
              sesión o configurar <code>GOOGLE_API_KEY</code> por variable de entorno.
            </span>
          </div>
        )}
        {showDevNotice && (
          <div
            className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
            style={{
              backgroundColor: "color-mix(in oklch, var(--electric) 10%, transparent)",
              color: "var(--electric)",
            }}
          >
            <ShieldAlert size={13} className="mt-0.5 flex-shrink-0" />
            <span>
              Modo web/dev: sin el escritorio de Quasar la clave no se cifra ni persiste.
              Se aplicará solo en memoria; para desarrollo usa <code>GOOGLE_API_KEY</code>.
            </span>
          </div>
        )}

        {/* Provider selector */}
        <div className="space-y-1.5">
          <label className="text-[11px] uppercase tracking-widest text-white/40">Proveedor</label>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: "gemini", label: "Gemini" },
                { id: "openrouter", label: "OpenRouter" },
                { id: "ollama", label: "Ollama" },
                { id: "openai_compatible", label: "OpenAI-compat" },
                { id: "opencode_go", label: "OpenCode Go" },
                { id: "codex", label: "Codex (ChatGPT)" },
                { id: "claude_code", label: "Claude (tu suscripción)" },
                { id: "devin", label: "Devin CLI" },
                { id: "agy", label: "Antigravity CLI" },
                { id: "anthropic", label: "Anthropic (API)" },
              ] as { id: ProviderId; label: string }[]
            ).map((p) => {
              const active = provider === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setProviderId(p.id);
                    // Pre-carga la base de OpenRouter al elegirlo (si no hay una propia).
                    if (
                      p.id === "openrouter" &&
                      (apiBase === "" || apiBase === OLLAMA_DEFAULT_BASE)
                    ) {
                      setApiBase(OPENROUTER_DEFAULT_BASE);
                    }
                  }}
                  className="rounded-lg px-2 py-2 text-[11px] font-medium transition-all"
                  style={{
                    backgroundColor: active
                      ? "color-mix(in oklch, var(--electric) 18%, var(--surface-3))"
                      : "var(--surface-3)",
                    border: active
                      ? "1px solid color-mix(in oklch, var(--electric) 50%, transparent)"
                      : "1px solid rgba(255,255,255,0.06)",
                    color: active ? "var(--electric)" : "rgba(255,255,255,0.7)",
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Model selector */}
        <div className="space-y-1.5">
          <label className="text-[11px] uppercase tracking-widest text-white/40">Modelo</label>
          {provider === "claude_code" ? (
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "#fff",
              }}
            >
              {CLAUDE_CODE_MODELS.map((m) => (
                <option key={m.id} value={m.id} style={{ backgroundColor: "#1A2332" }}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : provider === "devin" ? (
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "#fff",
              }}
            >
              {DEVIN_MODELS.map((m) => (
                <option key={m.id} value={m.id} style={{ backgroundColor: "#1A2332" }}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : provider === "agy" ? (
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "#fff",
              }}
            >
              {AGY_MODELS.map((m) => (
                <option key={m.id} value={m.id} style={{ backgroundColor: "#1A2332" }}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : provider === "gemini" ? (
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "#fff",
              }}
            >
              {GEMINI_MODELS.map((m) => (
                <option key={m.id} value={m.id} style={{ backgroundColor: "#1A2332" }}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              placeholder={
                provider === "ollama"
                  ? "llama3.1"
                  : provider === "openrouter"
                  ? "anthropic/claude-3.5-sonnet"
                  : provider === "codex"
                  ? "gpt-6-astra (vacío = el de tu plan)"
                  : provider === "anthropic"
                  ? "claude-sonnet-5"
                  : provider === "opencode_go"
                  ? "glm-5.1 (el selector del cockpit lista los del plan)"
                  : "gpt-4o-mini"
              }
              className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "#fff",
              }}
            />
          )}
        </div>

        {/* API base (ollama / openai-compat / openrouter) */}
        {(provider === "ollama" ||
          provider === "openai_compatible" ||
          provider === "openrouter") && (
          <div className="space-y-1.5">
            <label className="text-[11px] uppercase tracking-widest text-white/40">API base</label>
            <input
              type="text"
              value={apiBase}
              onChange={(e) => setApiBase(e.target.value)}
              placeholder={OLLAMA_DEFAULT_BASE}
              className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
              style={{
                backgroundColor: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "#fff",
              }}
            />
          </div>
        )}

        {/* OpenCode Go (ADR 0005): base fija (opencode.ai/zen/go/v1), key de opencode.ai/auth.
            Aviso honesto: no todos los modelos del plan usan tools con la misma fiabilidad y
            QUO depende de ellas. */}
        {provider === "opencode_go" && (
          <p className="text-[10px] text-white/40 leading-relaxed">
            Suscripción OpenCode Go: la clave <code>sk-…</code> se crea en{" "}
            <span className="font-mono text-white/60">opencode.ai/auth</span>. La API base es fija
            (<span className="font-mono">opencode.ai/zen/go/v1</span>). Elige un modelo con buen
            soporte de <em>function calling</em>: QUO depende de las herramientas.
          </p>
        )}

        {/* Estado de la suscripción (Codex) — sustituye al campo de clave, que en este
            proveedor no existe: la credencial es la del CLI de Codex. */}
        {provider === "claude_code" ? (
          <ClaudeCodeStatusBlock status={claudeCode} />
        ) : provider === "devin" ? (
          <DevinStatusBlock status={devin} />
        ) : provider === "agy" ? (
          <AgyStatusBlock
            status={agy}
            switching={agySwitching}
            switchError={agySwitchError}
            onModeChange={(m) => void handleAgyMode(m)}
            apiKey={apiKey}
            onApiKeyChange={setApiKey}
          />
        ) : sinClave ? (
          <div className="space-y-1.5">
            <label className="text-[11px] uppercase tracking-widest text-white/40">
              Suscripción
            </label>
            {codex === undefined ? (
              <div className="flex items-center gap-2 text-[11px] text-white/40">
                <Loader2 size={12} className="animate-spin" /> Comprobando sesión de Codex…
              </div>
            ) : codex.available ? (
              <div
                className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
                style={{
                  backgroundColor: "color-mix(in oklch, var(--success) 10%, transparent)",
                  color: "var(--success)",
                }}
              >
                <ShieldCheck size={13} className="mt-0.5 flex-shrink-0" />
                <span>
                  Sesión de ChatGPT activa
                  {codex.plan ? ` (plan ${codex.plan})` : ""}. Los turnos consumen tu
                  suscripción, no una API de pago.
                </span>
              </div>
            ) : (
              <div
                className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
                style={{
                  backgroundColor: "color-mix(in oklch, var(--warning) 12%, transparent)",
                  color: "var(--warning)",
                }}
              >
                <ShieldAlert size={13} className="mt-0.5 flex-shrink-0" />
                <span>
                  {/* `||`, no `??`: un error vacío debe caer al texto por defecto igual
                      que uno ausente — si no, el aviso sale en blanco. */}
                  {codex.error || "Sin sesión de Codex"}. Instala el CLI con{" "}
                  <code>npm i -g @openai/codex</code> y ejecuta <code>codex login</code>.
                </span>
              </div>
            )}
            <p className="text-[10px] text-white/30 leading-relaxed">
              Este proveedor no usa API key: la credencial es la de tu propio Codex. Los
              límites son por sesión y semanales, no por token. El historial del chat vive
              mientras el backend siga en marcha.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="text-[11px] uppercase tracking-widest text-white/40">
              API key {provider === "ollama" && <span className="text-white/25">(opcional)</span>}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Pega tu clave (no se muestra tras guardar)"
              autoComplete="off"
              className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
              style={{
                backgroundColor: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "#fff",
              }}
            />
            <p className="text-[10px] text-white/30 leading-relaxed">
              La clave viaja solo en memoria al backend local (127.0.0.1). El backend nunca la
              guarda en disco ni la registra en logs.
            </p>
          </div>
        )}

        {saveState === "error" && (
          <div className="text-[11px]" style={{ color: "var(--quasar-error, #EF4444)" }}>
            {errorMsg}
          </div>
        )}

        {/* Servidores MCP externos (ADR 0005): fuera del bloque del proveedor porque son
            independientes de él — sus secretos entran por aquí, nunca por el chat. */}
        <div className="pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          <McpServersPanel />
        </div>

        {/* Paquetes de Python del sandbox (11-28 · UI-SPEC §S5.2, D-197/D-198): lista, alta con la
            misma tarjeta que el chat, desinstalación en línea e índice de paquetes. */}
        <div id={PYTHON_PACKAGES_ANCHOR} className="pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          <PythonPackagesPanel />
        </div>

        {/* Studio como servidor MCP local para agentes externos (ADR 0006). */}
        <div className="pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          <ExternalAgentsPanel />
        </div>

        {/* Diagnóstico de la plataforma (11-34 · UI-SPEC §S9.2, D-189): al final del cuerpo, sólo
            bajo demanda; funciona aunque QUO no responda. */}
        <div className="pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          <PlatformHealthPanel />
        </div>
      </div>

      {/* Footer / save */}
      <div
        className="flex-shrink-0 border-t px-4 py-3"
        style={{ borderColor: "rgba(255,255,255,0.06)", backgroundColor: "var(--surface-2)" }}
      >
        <button
          onClick={handleSave}
          disabled={saveState === "saving"}
          className="w-full flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold transition-all disabled:opacity-50"
          style={{
            background: "linear-gradient(135deg, var(--electric), var(--electric-dim))",
            color: "#fff",
            boxShadow: "0 0 12px color-mix(in oklch, var(--electric) 25%, transparent)",
          }}
        >
          {saveState === "saving" ? (
            <>
              <Loader2 size={14} className="animate-spin" /> Guardando…
            </>
          ) : saveState === "saved" ? (
            <>
              <Check size={14} /> Guardado
            </>
          ) : (
            "Guardar"
          )}
        </button>
      </div>
    </div>
  );
}

export default SettingsPanel;
