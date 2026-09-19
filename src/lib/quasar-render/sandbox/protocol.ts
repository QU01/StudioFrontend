/**
 * Protocolo postMessage entre el renderer (padre) y `sandbox.html` (iframe con
 * `sandbox="allow-scripts"`, origen opaco). El padre envía el widget completo en `mount`;
 * el iframe nunca pide nada por red (CSP `connect-src 'none'`).
 *
 * Todo mensaje lleva `channel: "quasar-sandbox"` para descartar ruido de otros scripts.
 */
import type { ParamSpec, SnapshotSources } from "../types";

export const SANDBOX_CHANNEL = "quasar-sandbox" as const;

export interface SandboxTheme {
  electric: string;
  cyan: string;
  magenta: string;
  surface0: string;
  surface1: string;
  surface2: string;
  surface3: string;
  inkPrimary: string;
  inkMuted: string;
  inkDim: string;
  success: string;
  warning: string;
  error: string;
}

export interface SandboxSize {
  w: number;
  h: number;
}

export interface MountMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "mount";
  code: string;
  params: ParamSpec[];
  values: Record<string, unknown>;
  data: unknown;
  sources: SnapshotSources | null;
  theme: SandboxTheme;
  size: SandboxSize;
}

export interface ParamsMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "params";
  values: Record<string, unknown>;
}

export interface ResizeMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "resize";
  size: SandboxSize;
}

export interface DisposeMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "dispose";
}

/** Padre → iframe. */
export type ParentMessage = MountMessage | ParamsMessage | ResizeMessage | DisposeMessage;

export interface ReadyMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "ready";
}

export interface ErrorMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "error";
  message: string;
}

export type LogLevel = "log" | "warn" | "error";

export interface LogMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "log";
  level: LogLevel;
  args: unknown[];
}

export interface HeightMessage {
  channel: typeof SANDBOX_CHANNEL;
  type: "height";
  px: number;
}

/** Iframe → padre. */
export type ChildMessage = ReadyMessage | ErrorMessage | LogMessage | HeightMessage;

export function isParentMessage(v: unknown): v is ParentMessage {
  if (!v || typeof v !== "object") return false;
  const m = v as Record<string, unknown>;
  return m.channel === SANDBOX_CHANNEL && typeof m.type === "string" && ["mount", "params", "resize", "dispose"].includes(m.type);
}

export function isChildMessage(v: unknown): v is ChildMessage {
  if (!v || typeof v !== "object") return false;
  const m = v as Record<string, unknown>;
  return m.channel === SANDBOX_CHANNEL && typeof m.type === "string" && ["ready", "error", "log", "height"].includes(m.type);
}

/** Tema por defecto (tokens de marca del website / Studio). */
export const DEFAULT_THEME: SandboxTheme = {
  electric: "rgb(58,160,255)",
  cyan: "rgb(92,200,232)",
  magenta: "rgb(232,62,140)",
  surface0: "rgb(15,19,24)",
  surface1: "rgb(24,29,35)",
  surface2: "rgb(26,35,50)",
  surface3: "rgb(34,42,53)",
  inkPrimary: "rgb(226,228,231)",
  inkMuted: "rgb(176,190,197)",
  inkDim: "rgb(120,144,156)",
  success: "rgb(74,222,128)",
  warning: "rgb(245,158,11)",
  error: "rgb(248,113,113)",
};
