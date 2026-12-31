"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Terminal,
} from "lucide-react";
import {
  fetchClaudeCodeStatus,
  fetchCodexStatus,
  fetchDevinStatus,
  fetchAgyStatus,
  fetchProvidersCatalog,
  fetchProviderStatus,
  getQuasarBridge,
  setProvider,
  type ClaudeCodeStatus,
  type CodexStatus,
  type DevinStatus,
  type AgyStatus,
  type ProviderCatalogGroup,
  type ProviderId,
} from "@/lib/agent-api";
import { dispatchAgentEvent } from "@/lib/agent-events";
import { useLocale } from "@/lib/i18n";

type GuideTab = "codex" | "claude_code" | "devin" | "agy" | "adk";
type AdkProvider = "gemini" | "openrouter" | "anthropic" | "ollama" | "openai_compatible" | "opencode_go";

const CLAUDE_MODELS = [
  { id: "default", es: "Por defecto de tu plan", en: "Plan default" },
  { id: "sonnet", es: "Sonnet (equilibrado)", en: "Sonnet (balanced)" },
  { id: "opus", es: "Opus (máxima capacidad)", en: "Opus (max capability)" },
  { id: "claude-opus-5-6", es: "Opus 5.6 (ID fijado)", en: "Opus 5.6 (pinned ID)" },
  { id: "haiku", es: "Haiku (rápido)", en: "Haiku (fast)" },
];

const DEVIN_MODELS = [
  { id: "default", es: "Por defecto de tu cuenta", en: "Account default" },
  { id: "adaptive", es: "Adaptive (enrutador inteligente)", en: "Adaptive (smart router)" },
  { id: "swe", es: "SWE (rápido y eficiente)", en: "SWE (fast & efficient)" },
  { id: "sonnet", es: "Claude Sonnet", en: "Claude Sonnet" },
  { id: "opus", es: "Claude Opus", en: "Claude Opus" },
  { id: "gpt", es: "GPT (OpenAI)", en: "GPT (OpenAI)" },
  { id: "codex", es: "Codex", en: "Codex" },
  { id: "gemini", es: "Gemini", en: "Gemini" },
];

const AGY_MODELS = [
  { id: "default", es: "Por defecto de agy", en: "agy default" },
  { id: "gemini-4-neon-high", es: "Gemini 4 Neon (High)", en: "Gemini 4 Neon (High)" },
  { id: "gemini-4-argon-high", es: "Gemini 4 Argon (High)", en: "Gemini 4 Argon (High)" },
  { id: "gemini-3.8-flash-medium", es: "Gemini 3.8 Flash (Medium)", en: "Gemini 3.8 Flash (Medium)" },
  { id: "claude-opus-5-5-high", es: "Claude Opus 5.5 (High)", en: "Claude Opus 5.5 (High)" },
  { id: "claude-sonnet-5-5-medium", es: "Claude Sonnet 5.5 (Medium)", en: "Claude Sonnet 5.5 (Medium)" },
];

const ADK_PROVIDERS: Array<{
  id: AdkProvider;
  label: string;
  defaultModel: string;
  needsKey: boolean;
  defaultBase?: string;
  keyUrl?: string;
}> = [
  { id: "gemini", label: "Google Gemini", defaultModel: "gemini-3.5-flash", needsKey: true, keyUrl: "https://aistudio.google.com/apikey" },
  { id: "openrouter", label: "OpenRouter", defaultModel: "anthropic/claude-3.5-sonnet", needsKey: true, defaultBase: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys" },
  { id: "anthropic", label: "Anthropic (API)", defaultModel: "claude-sonnet-4-5", needsKey: true, keyUrl: "https://console.anthropic.com/settings/keys" },
  { id: "ollama", label: "Ollama (Local)", defaultModel: "llama3.1", needsKey: false, defaultBase: "http://localhost:11434/v1" },
  { id: "opencode_go", label: "OpenCode Go", defaultModel: "glm-5.1", needsKey: true, keyUrl: "https://opencode.ai/auth" },
  { id: "openai_compatible", label: "OpenAI-compatible", defaultModel: "gpt-4o-mini", needsKey: false, defaultBase: "http://localhost:11434/v1" },
];

function CommandRow({ command, label }: { command: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="space-y-1">
      {label && <div className="text-[11px] text-white/45">{label}</div>}
      <div
        className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 font-mono text-xs"
        style={{
          backgroundColor: "#0B1016",
          border: "1px solid rgba(255,255,255,0.08)",
          color: "#E8EDF3",
        }}
      >
        <code className="overflow-x-auto whitespace-nowrap select-all">{command}</code>
        <button
          type="button"
          onClick={copy}
          className="flex-shrink-0 inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          title={command}
        >
          {copied ? <Check size={12} style={{ color: "var(--success)" }} /> : <Copy size={12} />}
          <span>{copied ? "OK" : "Copiar"}</span>
        </button>
      </div>
    </div>
  );
}

export interface AiSetupGuideViewProps {
  active?: boolean;
  onActivated?: () => void;
  onBack?: () => void;
}

export function AiSetupGuideView({ active = true, onActivated, onBack }: AiSetupGuideViewProps) {
  const { locale } = useLocale();
  const es = locale !== "en";

  const [tab, setTab] = useState<GuideTab>("codex");
  const [codex, setCodex] = useState<CodexStatus | null>(null);
  const [claudeCode, setClaudeCode] = useState<ClaudeCodeStatus | null>(null);
  const [devin, setDevin] = useState<DevinStatus | null>(null);
  const [agy, setAgy] = useState<AgyStatus | null>(null);
  const [catalog, setCatalog] = useState<ProviderCatalogGroup[]>([]);
  const [checking, setChecking] = useState(false);

  const [codexModel, setCodexModel] = useState("");
  const [claudeModel, setClaudeModel] = useState("default");
  const [devinModel, setDevinModel] = useState("default");
  const [agyModel, setAgyModel] = useState("default");

  const [adkProvider, setAdkProvider] = useState<AdkProvider>("gemini");
  const [adkModel, setAdkModel] = useState("gemini-3.5-flash");
  const [adkBase, setAdkBase] = useState("");
  const [adkKey, setAdkKey] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const refreshStatuses = useCallback(async () => {
    setChecking(true);
    try {
      const [cx, cc, dv, ag, cat, current] = await Promise.all([
        fetchCodexStatus(),
        fetchClaudeCodeStatus(),
        fetchDevinStatus(),
        fetchAgyStatus(),
        fetchProvidersCatalog().catch(() => [] as ProviderCatalogGroup[]),
        fetchProviderStatus(),
      ]);
      setCodex(cx);
      setClaudeCode(cc);
      setDevin(dv);
      setAgy(ag);
      setCatalog(cat);

      const codexGroup = cat.find((g) => g.provider === "codex");
      if (codexGroup?.models?.length) {
        setCodexModel((prev) => prev || codexGroup.models[0].id);
      }
      if (current?.provider === "codex" && current.model_id) {
        setCodexModel((prev) => prev || current.model_id || "");
      }
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void refreshStatuses();
  }, [active, refreshStatuses]);

  const codexModels = catalog.find((g) => g.provider === "codex")?.models ?? [];
  const selectedAdkMeta = ADK_PROVIDERS.find((p) => p.id === adkProvider)!;

  const activateProvider = async (
    provider: ProviderId,
    modelId: string,
    apiBase?: string,
    apiKey?: string,
  ) => {
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const cleanModel = modelId.trim();
      if (!cleanModel) {
        throw new Error(
          es ? "Indica o selecciona un modelo antes de activar." : "Select or enter a model before activating."
        );
      }
      const bridge = getQuasarBridge();
      const cleanKey = apiKey?.trim() || undefined;
      if (bridge && cleanKey) {
        const res = await bridge.keys.set(provider, cleanKey);
        if (!res.ok) {
          throw new Error(
            es
              ? "No se pudo guardar la clave cifrada en este equipo."
              : "Could not persist the encrypted API key on this machine."
          );
        }
      }
      const keyToSend =
        cleanKey || (bridge ? (await bridge.keys.get(provider)) ?? undefined : undefined);

      await setProvider({
        provider,
        model_id: cleanModel,
        api_base: apiBase?.trim() || undefined,
        api_key: keyToSend,
      });

      if (bridge) {
        await bridge.provider.set({
          provider,
          model_id: cleanModel,
          api_base: apiBase?.trim() || null,
        });
      }

      dispatchAgentEvent("provider:changed", { provider, model_id: cleanModel });
      setSuccessMsg(
        es
          ? `Servicio ${provider} activado correctamente.`
          : `${provider} service activated.`
      );
      setTimeout(() => {
        onActivated?.();
      }, 350);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : es
            ? "No se pudo activar el servicio."
            : "Could not activate service."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="min-h-full w-full px-6 py-8"
      style={{
        backgroundColor: "#0E1319",
        color: "#E8EDF3",
        fontFamily: "var(--quasar-font-sans)",
      }}
    >
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-white/70 hover:text-white hover:bg-white/8 transition-colors"
              style={{ border: "1px solid rgba(255,255,255,0.08)" }}
            >
              <ArrowLeft size={14} />
              <span>{es ? "Volver a Quasar Studio" : "Back to Quasar Studio"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void refreshStatuses()}
            disabled={checking}
            className="ml-auto inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-white/80 hover:text-white hover:bg-white/8 transition-colors disabled:opacity-50"
            style={{ border: "1px solid rgba(255,255,255,0.08)" }}
          >
            {checking ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            <span>{es ? "Comprobar servicios" : "Check services"}</span>
          </button>
        </div>

        {/* Hero */}
        <div
          className="rounded-2xl p-6 space-y-3"
          style={{
            background: "linear-gradient(135deg, rgba(58,160,255,0.10), rgba(18,24,32,0.95))",
            border: "1px solid rgba(58,160,255,0.22)",
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
              style={{
                backgroundColor: "rgba(58,160,255,0.14)",
                border: "1px solid rgba(58,160,255,0.35)",
              }}
            >
              <Bot size={20} style={{ color: "var(--electric)" }} />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                {es
                  ? "Activa un servicio de IA para usar el chat de QUO"
                  : "Activate an AI service to use QUO chat"}
              </h1>
              <p className="text-sm text-white/65">
                {es
                  ? "No hay ningún proveedor activo todavía. Elige e instala Codex (ChatGPT), Claude Code, Devin CLI, Antigravity CLI o Google ADK siguiendo esta guía."
                  : "No AI service is currently active. Follow this guide to install and activate Codex (ChatGPT), Claude Code, Devin CLI, Antigravity CLI, or Google ADK."}
              </p>
            </div>
          </div>
        </div>

        {/* Service selector tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            {
              id: "codex" as const,
              title: "Codex (ChatGPT)",
              sub: es ? "Usa tu suscripción ChatGPT" : "Use your ChatGPT subscription",
              ready: codex?.available === true,
              icon: <Terminal size={16} />,
            },
            {
              id: "claude_code" as const,
              title: "Claude Code",
              sub: es ? "Usa tu suscripción Claude" : "Use your Claude subscription",
              ready: claudeCode?.available === true,
              icon: <Sparkles size={16} />,
            },
            {
              id: "devin" as const,
              title: "Devin CLI",
              sub: es ? "Usa tu cuenta de Devin (ACP)" : "Use your Devin account (ACP)",
              ready: devin?.available === true,
              icon: <Bot size={16} />,
            },
            {
              id: "agy" as const,
              title: "Antigravity CLI",
              sub: es ? "Usa tu cuenta de Google (ACP)" : "Use your Google account (ACP)",
              ready: agy?.available === true,
              icon: <Bot size={16} />,
            },
            {
              id: "adk" as const,
              title: "Google ADK",
              sub: es ? "Gemini, OpenRouter, Anthropic u Ollama" : "Gemini, OpenRouter, Anthropic or Ollama",
              ready: false,
              icon: <KeyRound size={16} />,
            },
          ].map((item) => {
            const activeTab = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                  setSuccessMsg(null);
                }}
                className="text-left rounded-xl p-4 transition-all"
                style={{
                  backgroundColor: activeTab ? "#16202C" : "#121820",
                  border: activeTab
                    ? "1px solid rgba(58,160,255,0.55)"
                    : "1px solid rgba(255,255,255,0.07)",
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 font-semibold text-sm text-white">
                    <span style={{ color: activeTab ? "var(--electric)" : "#9AA6B4" }}>{item.icon}</span>
                    {item.title}
                  </div>
                  {item.ready && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: "rgba(34,197,94,0.14)",
                        color: "var(--success)",
                      }}
                    >
                      <CheckCircle2 size={11} />
                      {es ? "Listo" : "Ready"}
                    </span>
                  )}
                </div>
                <p className="text-xs text-white/55">{item.sub}</p>
              </button>
            );
          })}
        </div>

        {/* Content card */}
        <div
          className="rounded-2xl p-6 space-y-5"
          style={{
            backgroundColor: "#121820",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          {tab === "codex" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {es ? "Tutorial: Instalar y activar OpenAI Codex" : "Tutorial: Install and activate OpenAI Codex"}
                  </h2>
                  <p className="text-xs text-white/55 mt-0.5">
                    {es
                      ? "Conecta QUO con tu suscripción de ChatGPT Plus / Pro / Team sin API key."
                      : "Connect QUO with your ChatGPT Plus / Pro / Team subscription without an API key."}
                  </p>
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: codex?.available ? "rgba(34,197,94,0.14)" : "rgba(245,158,11,0.14)",
                    color: codex?.available ? "var(--success)" : "var(--warning)",
                  }}
                >
                  {codex?.available ? <CheckCircle2 size={13} /> : <ShieldAlert size={13} />}
                  {codex === null
                    ? es ? "Comprobando…" : "Checking…"
                    : codex.available
                      ? es
                        ? `Sesión activa${codex.plan ? ` (${codex.plan})` : ""}`
                        : `Session active${codex.plan ? ` (${codex.plan})` : ""}`
                      : codex.error || (es ? "No detectado o sin sesión" : "Not detected or logged out")}
                </span>
              </div>

              <ol className="space-y-4 text-sm text-white/80">
                <li className="space-y-1.5">
                  <div className="font-medium text-white">
                    1. {es ? "Instala Node.js (si no lo tienes)" : "Install Node.js (if not installed)"}
                  </div>
                  <p className="text-xs text-white/60">
                    {es
                      ? "Necesitas Node.js 18 o superior para instalar el CLI de Codex."
                      : "Node.js 18 or newer is required to install the Codex CLI."}
                    {" "}
                    <a
                      href="https://nodejs.org"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#3AA0FF] hover:underline"
                    >
                      nodejs.org <ExternalLink size={11} />
                    </a>
                  </p>
                </li>
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    2. {es ? "Instala el CLI oficial de Codex" : "Install the official Codex CLI"}
                  </div>
                  <CommandRow command="npm install -g @openai/codex" />
                </li>
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    3. {es ? "Inicia sesión con tu cuenta de ChatGPT" : "Sign in with your ChatGPT account"}
                  </div>
                  <CommandRow command="codex login" />
                  <p className="text-xs text-white/55">
                    {es
                      ? "Se abrirá tu navegador para iniciar sesión en ChatGPT. Al terminar, pulsa «Comprobar servicios» arriba."
                      : "Your browser will open to sign in to ChatGPT. Once done, click “Check services” above."}
                  </p>
                </li>
                <li className="space-y-2 pt-2 border-t border-white/10">
                  <div className="font-medium text-white">
                    4. {es ? "Elige un modelo y activa Codex en Quasar Studio" : "Pick a model and activate Codex in Quasar Studio"}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    {codexModels.length > 0 ? (
                      <select
                        value={codexModel || codexModels[0].id}
                        onChange={(e) => setCodexModel(e.target.value)}
                        className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                        style={{
                          backgroundColor: "#0B1016",
                          border: "1px solid rgba(255,255,255,0.12)",
                          color: "#fff",
                        }}
                      >
                        {codexModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({m.id})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={codexModel}
                        onChange={(e) => setCodexModel(e.target.value)}
                        placeholder={es ? "Ej: gpt-5.4 (pulsa Comprobar servicios si ya iniciaste sesión)" : "e.g. gpt-5.4"}
                        className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                        style={{
                          backgroundColor: "#0B1016",
                          border: "1px solid rgba(255,255,255,0.12)",
                          color: "#fff",
                        }}
                      />
                    )}
                    <button
                      type="button"
                      disabled={saving || !codex?.available}
                      onClick={() =>
                        void activateProvider("codex", codexModel || codexModels[0]?.id || "")
                      }
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{
                        background: "linear-gradient(135deg, var(--electric), var(--electric-dim))",
                        color: "#fff",
                      }}
                    >
                      {saving && <Loader2 size={14} className="animate-spin" />}
                      {es ? "Activar Codex e ir al chat" : "Activate Codex & open chat"}
                    </button>
                  </div>
                </li>
              </ol>
            </>
          )}

          {tab === "claude_code" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {es ? "Tutorial: Instalar y activar Claude Code" : "Tutorial: Install and activate Claude Code"}
                  </h2>
                  <p className="text-xs text-white/55 mt-0.5">
                    {es
                      ? "Usa tu suscripción de Claude Pro / Max / Team con el CLI oficial de Anthropic."
                      : "Use your Claude Pro / Max / Team subscription via the official Anthropic CLI."}
                  </p>
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: claudeCode?.available ? "rgba(34,197,94,0.14)" : "rgba(245,158,11,0.14)",
                    color: claudeCode?.available ? "var(--success)" : "var(--warning)",
                  }}
                >
                  {claudeCode?.available ? <CheckCircle2 size={13} /> : <ShieldAlert size={13} />}
                  {claudeCode === null
                    ? es ? "Comprobando…" : "Checking…"
                    : claudeCode.available
                      ? es
                        ? `Claude Code ${claudeCode.version ?? ""} listo`
                        : `Claude Code ${claudeCode.version ?? ""} ready`
                      : claudeCode.error || (es ? "No instalado o sin sesión" : "Not installed or logged out")}
                </span>
              </div>

              <ol className="space-y-4 text-sm text-white/80">
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    1. {es ? "Instala el CLI oficial de Claude Code" : "Install the official Claude Code CLI"}
                  </div>
                  <CommandRow
                    label={es ? "Windows (PowerShell):" : "Windows (PowerShell):"}
                    command="irm https://claude.ai/install.ps1 | iex"
                  />
                  <CommandRow
                    label={es ? "Alternativa con npm (Windows / macOS / Linux):" : "Alternative via npm (Windows / macOS / Linux):"}
                    command="npm install -g @anthropic-ai/claude-code"
                  />
                  <p className="text-xs text-white/55">
                    {es ? "Documentación oficial:" : "Official docs:"}{" "}
                    <a
                      href="https://claude.com/claude-code"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#3AA0FF] hover:underline"
                    >
                      claude.com/claude-code <ExternalLink size={11} />
                    </a>
                  </p>
                </li>
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    2. {es ? "Inicia sesión en Claude Code desde tu terminal" : "Sign in to Claude Code from your terminal"}
                  </div>
                  <CommandRow command="claude auth login" />
                  <p className="text-xs text-white/55">
                    {es
                      ? "Completa el acceso con tu cuenta de claude.ai y pulsa «Comprobar servicios» arriba."
                      : "Complete authentication with your claude.ai account and click “Check services” above."}
                  </p>
                </li>
                <li className="space-y-2 pt-2 border-t border-white/10">
                  <div className="font-medium text-white">
                    3. {es ? "Elige el modelo y activa Claude Code" : "Select model and activate Claude Code"}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={claudeModel}
                      onChange={(e) => setClaudeModel(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{
                        backgroundColor: "#0B1016",
                        border: "1px solid rgba(255,255,255,0.12)",
                        color: "#fff",
                      }}
                    >
                      {CLAUDE_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {es ? m.es : m.en}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={saving || !claudeCode?.available}
                      onClick={() => void activateProvider("claude_code", claudeModel)}
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{
                        background: "linear-gradient(135deg, var(--electric), var(--electric-dim))",
                        color: "#fff",
                      }}
                    >
                      {saving && <Loader2 size={14} className="animate-spin" />}
                      {es ? "Activar Claude Code e ir al chat" : "Activate Claude Code & open chat"}
                    </button>
                  </div>
                </li>
              </ol>
            </>
          )}

          {tab === "devin" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {es ? "Tutorial: Instalar y activar Devin CLI" : "Tutorial: Install and activate Devin CLI"}
                  </h2>
                  <p className="text-xs text-white/55 mt-0.5">
                    {es
                      ? "Conecta QUO con Devin CLI mediante Agent Client Protocol (ACP) usando tu cuenta de Devin."
                      : "Connect QUO with Devin CLI over Agent Client Protocol (ACP) using your Devin account."}
                  </p>
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: devin?.available ? "rgba(34,197,94,0.14)" : "rgba(245,158,11,0.14)",
                    color: devin?.available ? "var(--success)" : "var(--warning)",
                  }}
                >
                  {devin?.available ? <CheckCircle2 size={13} /> : <ShieldAlert size={13} />}
                  {devin === null
                    ? es ? "Comprobando…" : "Checking…"
                    : devin.available
                      ? es
                        ? `Devin CLI ${devin.version ?? ""} listo`
                        : `Devin CLI ${devin.version ?? ""} ready`
                      : devin.error || (es ? "No instalado o sin sesión" : "Not installed or logged out")}
                </span>
              </div>

              <ol className="space-y-4 text-sm text-white/80">
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    1. {es ? "Instala Devin CLI" : "Install Devin CLI"}
                  </div>
                  <CommandRow
                    label={es ? "Windows (PowerShell):" : "Windows (PowerShell):"}
                    command="irm https://static.devin.ai/cli/setup.ps1 | iex"
                  />
                  <CommandRow
                    label={es ? "macOS / Linux / WSL:" : "macOS / Linux / WSL:"}
                    command="curl -fsSL https://cli.devin.ai/install.sh | bash"
                  />
                  <p className="text-xs text-white/55">
                    {es
                      ? "También se detecta automáticamente si tienes Devin Desktop instalado. Guía oficial:"
                      : "Also detected automatically if Devin Desktop is installed. Official guide:"}{" "}
                    <a
                      href="https://docs.devin.ai/cli"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#3AA0FF] hover:underline"
                    >
                      docs.devin.ai/cli <ExternalLink size={11} />
                    </a>
                  </p>
                </li>
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    2. {es ? "Inicia sesión en Devin CLI desde tu terminal" : "Sign in to Devin CLI from your terminal"}
                  </div>
                  <CommandRow command="devin auth login" />
                  <p className="text-xs text-white/55">
                    {es
                      ? "Autentícate en el navegador con tu cuenta de Devin y luego pulsa «Comprobar servicios» arriba."
                      : "Authenticate in your browser with your Devin account and click “Check services” above."}
                  </p>
                </li>
                <li className="space-y-2 pt-2 border-t border-white/10">
                  <div className="font-medium text-white">
                    3. {es ? "Elige el modelo y activa Devin CLI" : "Select model and activate Devin CLI"}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={devinModel}
                      onChange={(e) => setDevinModel(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{
                        backgroundColor: "#0B1016",
                        border: "1px solid rgba(255,255,255,0.12)",
                        color: "#fff",
                      }}
                    >
                      {DEVIN_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {es ? m.es : m.en}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={saving || !devin?.available}
                      onClick={() => void activateProvider("devin", devinModel)}
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{
                        background: "linear-gradient(135deg, var(--electric), var(--electric-dim))",
                        color: "#fff",
                      }}
                    >
                      {saving && <Loader2 size={14} className="animate-spin" />}
                      {es ? "Activar Devin CLI e ir al chat" : "Activate Devin CLI & open chat"}
                    </button>
                  </div>
                </li>
              </ol>
            </>
          )}

          {tab === "agy" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {es ? "Tutorial: Instalar y activar Antigravity CLI" : "Tutorial: Install and activate Antigravity CLI"}
                  </h2>
                  <p className="text-xs text-white/55 mt-0.5">
                    {es
                      ? "Conecta QUO con el CLI de Google Antigravity (agy) mediante Agent Client Protocol (ACP)."
                      : "Connect QUO with Google's Antigravity CLI (agy) over Agent Client Protocol (ACP)."}
                  </p>
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: agy?.available ? "rgba(34,197,94,0.14)" : "rgba(245,158,11,0.14)",
                    color: agy?.available ? "var(--success)" : "var(--warning)",
                  }}
                >
                  {agy?.available ? <CheckCircle2 size={13} /> : <ShieldAlert size={13} />}
                  {agy === null
                    ? es ? "Comprobando…" : "Checking…"
                    : agy.available
                      ? es
                        ? `Antigravity CLI ${agy.version ?? ""} listo`
                        : `Antigravity CLI ${agy.version ?? ""} ready`
                      : agy.error || (es ? "No instalado o sin sesión" : "Not installed or logged out")}
                </span>
              </div>

              <ol className="space-y-4 text-sm text-white/80">
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    1. {es ? "Instala Antigravity CLI" : "Install Antigravity CLI"}
                  </div>
                  <CommandRow
                    label={es ? "Windows (winget):" : "Windows (winget):"}
                    command="winget install Google.AntigravityCLI"
                  />
                  <CommandRow
                    label={es ? "macOS / Linux / WSL:" : "macOS / Linux / WSL:"}
                    command="curl -fsSL https://antigravity.google/cli/install.sh | bash"
                  />
                  <p className="text-xs text-white/55">
                    {es ? "Guía oficial:" : "Official guide:"}{" "}
                    <a
                      href="https://antigravity.google/docs/cli"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#3AA0FF] hover:underline"
                    >
                      antigravity.google/docs/cli <ExternalLink size={11} />
                    </a>
                  </p>
                </li>
                <li className="space-y-2">
                  <div className="font-medium text-white">
                    2. {es ? "Inicia sesión en agy desde tu terminal" : "Sign in to agy from your terminal"}
                  </div>
                  <CommandRow command="agy" />
                  <p className="text-xs text-white/55">
                    {es
                      ? "Inicia sesión con tu cuenta de Google, cierra agy y pulsa «Comprobar servicios» arriba. Aviso: la FAQ de Antigravity no da soporte a envolver agy en otra aplicación con un plan de consumo; la vía documentada para terceros es una clave de Gemini: elige «Clave de Gemini» en Ajustes → Antigravity CLI."
                      : "Sign in with your Google account, close agy and click “Check services” above. Note: the Antigravity FAQ does not support wrapping agy in another application on consumer plans; the documented third-party path is a Gemini API key: choose “Gemini key” in Settings → Antigravity CLI."}
                  </p>
                </li>
                <li className="space-y-2 pt-2 border-t border-white/10">
                  <div className="font-medium text-white">
                    3. {es ? "Elige el modelo y activa Antigravity CLI" : "Select model and activate Antigravity CLI"}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={agyModel}
                      onChange={(e) => setAgyModel(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{
                        backgroundColor: "#0B1016",
                        border: "1px solid rgba(255,255,255,0.12)",
                        color: "#fff",
                      }}
                    >
                      {AGY_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {es ? m.es : m.en}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={saving || !agy?.available}
                      onClick={() => void activateProvider("agy", agyModel)}
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{
                        background: "linear-gradient(135deg, var(--electric), var(--electric-dim))",
                        color: "#fff",
                      }}
                    >
                      {saving && <Loader2 size={14} className="animate-spin" />}
                      {es ? "Activar Antigravity CLI e ir al chat" : "Activate Antigravity CLI & open chat"}
                    </button>
                  </div>
                </li>
              </ol>
            </>
          )}

          {tab === "adk" && (
            <>
              <div>
                <h2 className="text-base font-semibold text-white">
                  {es ? "Tutorial: Configurar Google ADK (Gemini / OpenRouter / Anthropic / Ollama)" : "Tutorial: Set up Google ADK (Gemini / OpenRouter / Anthropic / Ollama)"}
                </h2>
                <p className="text-xs text-white/55 mt-0.5">
                  {es
                    ? "Google ADK viene integrado dentro de Quasar Studio. Sólo conecta una API key (o Ollama en local) para activarlo."
                    : "Google ADK is built into Quasar Studio. Just connect an API key (or local Ollama) to activate it."}
                </p>
              </div>

              <ol className="space-y-4 text-sm text-white/80">
                <li className="space-y-1.5">
                  <div className="font-medium text-white">
                    1. {es ? "Obtén una API key o prepara Ollama local" : "Get an API key or set up local Ollama"}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-white/70">
                    <div className="rounded-lg p-3" style={{ backgroundColor: "#0B1016", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="font-semibold text-white">Google Gemini (ADK nativo)</div>
                      <p className="text-white/55 mt-0.5">
                        {es ? "Crea una clave gratuita en" : "Create a free key at"}{" "}
                        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-[#3AA0FF] hover:underline">
                          aistudio.google.com/apikey
                        </a>
                      </p>
                    </div>
                    <div className="rounded-lg p-3" style={{ backgroundColor: "#0B1016", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="font-semibold text-white">Ollama (100% local, sin clave)</div>
                      <p className="text-white/55 mt-0.5">
                        {es ? "Instala Ollama desde" : "Install Ollama from"}{" "}
                        <a href="https://ollama.com" target="_blank" rel="noreferrer" className="text-[#3AA0FF] hover:underline">
                          ollama.com
                        </a>{" "}
                        {es ? "y ejecuta" : "and run"} <code>ollama pull llama3.1</code>
                      </p>
                    </div>
                  </div>
                  <CommandRow
                    label={es ? "(Opcional) Instalar CLI de Google ADK si deseas usarlo por fuera:" : "(Optional) Install Google ADK CLI for standalone development:"}
                    command="pip install google-adk"
                  />
                </li>

                <li className="space-y-3 pt-2 border-t border-white/10">
                  <div className="font-medium text-white">
                    2. {es ? "Configura y activa el motor ADK ahora mismo" : "Configure and activate the ADK engine right now"}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] uppercase tracking-wider text-white/45">
                        {es ? "Proveedor ADK" : "ADK Provider"}
                      </label>
                      <select
                        value={adkProvider}
                        onChange={(e) => {
                          const next = e.target.value as AdkProvider;
                          setAdkProvider(next);
                          const meta = ADK_PROVIDERS.find((p) => p.id === next)!;
                          setAdkModel(meta.defaultModel);
                          setAdkBase(meta.defaultBase || "");
                        }}
                        className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                        style={{
                          backgroundColor: "#0B1016",
                          border: "1px solid rgba(255,255,255,0.12)",
                          color: "#fff",
                        }}
                      >
                        {ADK_PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] uppercase tracking-wider text-white/45">
                        {es ? "Modelo" : "Model"}
                      </label>
                      <input
                        type="text"
                        value={adkModel}
                        onChange={(e) => setAdkModel(e.target.value)}
                        className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
                        style={{
                          backgroundColor: "#0B1016",
                          border: "1px solid rgba(255,255,255,0.12)",
                          color: "#fff",
                        }}
                      />
                    </div>
                  </div>

                  {(adkProvider === "ollama" || adkProvider === "openai_compatible" || adkProvider === "openrouter") && (
                    <div className="space-y-1">
                      <label className="text-[11px] uppercase tracking-wider text-white/45">API Base</label>
                      <input
                        type="text"
                        value={adkBase}
                        onChange={(e) => setAdkBase(e.target.value)}
                        placeholder={selectedAdkMeta.defaultBase}
                        className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
                        style={{
                          backgroundColor: "#0B1016",
                          border: "1px solid rgba(255,255,255,0.12)",
                          color: "#fff",
                        }}
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] uppercase tracking-wider text-white/45">
                        API Key {!selectedAdkMeta.needsKey && (es ? "(opcional)" : "(optional)")}
                      </label>
                      {selectedAdkMeta.keyUrl && (
                        <a
                          href={selectedAdkMeta.keyUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#3AA0FF] hover:underline"
                        >
                          {es ? "Obtener clave" : "Get key"} <ExternalLink size={10} />
                        </a>
                      )}
                    </div>
                    <input
                      type="password"
                      value={adkKey}
                      onChange={(e) => setAdkKey(e.target.value)}
                      placeholder={es ? "Pega tu API key…" : "Paste your API key…"}
                      autoComplete="off"
                      className="w-full rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
                      style={{
                        backgroundColor: "#0B1016",
                        border: "1px solid rgba(255,255,255,0.12)",
                        color: "#fff",
                      }}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={saving || (selectedAdkMeta.needsKey && !adkKey.trim())}
                    onClick={() => void activateProvider(adkProvider, adkModel, adkBase, adkKey)}
                    className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{
                      background: "linear-gradient(135deg, var(--electric), var(--electric-dim))",
                      color: "#fff",
                    }}
                  >
                    {saving && <Loader2 size={14} className="animate-spin" />}
                    {es ? "Guardar y activar ADK e ir al chat" : "Save, activate ADK & open chat"}
                  </button>
                </li>
              </ol>
            </>
          )}

          {error && (
            <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: "rgba(239,68,68,0.12)", color: "#FCA5A5" }}>
              {error}
            </div>
          )}
          {successMsg && (
            <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: "rgba(34,197,94,0.12)", color: "var(--success)" }}>
              {successMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AiSetupGuideView;
