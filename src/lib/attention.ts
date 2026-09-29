// Avisos de atención de las confirmaciones pendientes (11-25 · 11-UI-SPEC §S6.4 y §S7.4, D-187,
// C-13, C-14, D-162; ARN-41).
//
// Una confirmación pendiente nunca es invisible:
//   - dentro de la app, la sección «Tareas y pendientes», la franja del drawer y la pill del
//     mini-panel la cuentan, y `Ir a la tarjeta` lleva a ella (`goToCard`, resaltado de la regla 6);
//   - fuera de la app, en Electron, una notificación del sistema operativo y el parpadeo de la
//     ventana (`notifyAttention` → `window.__quasar__.attention`, que el proceso main valida y sólo
//     muestra si la ventana NO tiene el foco);
//   - sin Electron (web/dev) NO se piden permisos del navegador: el título del documento se
//     prefija con «({n}) » mientras haya pendientes (C-14, `usePendingTitle`).
//
// Los textos llegan YA LOCALIZADOS desde el renderer (D-162): el proceso main no tiene copy. Al
// puente sólo salen `{title, body, confirmationId}` — nunca argumentos, rutas ni código
// (T-11-25-01) — y como mucho una vez por confirmación y minuto (T-11-25-03).

import { useEffect } from "react";
import { getQuasarBridge } from "./agent-api";

// ── Puente de Electron ───────────────────────────────────────────────────────────────────

export interface AttentionPayload {
  title: string;
  body: string;
  confirmationId: string;
}

/** Espacio `attention` de `window.__quasar__` (electron/preload.js). */
export interface AttentionBridge {
  notify: (payload: AttentionPayload) => Promise<unknown>;
  clear: (confirmationId: string) => Promise<unknown>;
  /** Clic en la notificación; devuelve la función que retira el oyente. */
  onClick: (cb: (data: { confirmationId?: unknown }) => void) => (() => void) | void;
}

function attentionBridge(): AttentionBridge | undefined {
  const bridge = getQuasarBridge() as { attention?: AttentionBridge } | undefined;
  return bridge?.attention;
}

// ── Tope de avisos (1 por confirmación y minuto) ─────────────────────────────────────────

export const NOTIFY_MIN_INTERVAL_MS = 60_000;
/** Recordatorio único cuando queda una hora (C-13). */
export const REMINDER_BEFORE_MS = 60 * 60_000;
/** Mismo patrón que valida el proceso main: el id viaja al SO sólo como clave del clic. */
const CONFIRMATION_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** Longitud máxima de título y cuerpo (el main rechaza lo que la supere). */
const MAX_TEXT = 200;

const lastNotified = new Map<string, number>();
const reminders = new Map<string, ReturnType<typeof setTimeout>>();
const origins = new Map<string, string>();

/**
 * `true` si se puede avisar de `id` ahora (y lo apunta); `false` si ya se avisó de ese id hace
 * menos de `NOTIFY_MIN_INTERVAL_MS`.
 */
export function shouldNotify(id: string, now: number = Date.now()): boolean {
  const last = lastNotified.get(id);
  if (last !== undefined && now - last < NOTIFY_MIN_INTERVAL_MS) return false;
  lastNotified.set(id, now);
  return true;
}

export function isValidConfirmationId(id: unknown): id is string {
  return typeof id === "string" && CONFIRMATION_ID_RE.test(id);
}

function clip(s: string): string {
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s;
}

/**
 * Pide al proceso main una notificación del SO + parpadeo. Sin puente (web/dev) no hace nada.
 * Devuelve si el aviso salió hacia el puente (el main aún puede descartarlo si la ventana tiene
 * el foco). `sessionId` recuerda el chat de origen para el clic.
 */
export function notifyAttention(opts: {
  title: string;
  body: string;
  confirmationId: string;
  sessionId?: string | null;
  now?: number;
}): boolean {
  const bridge = attentionBridge();
  if (!bridge) return false;
  if (!isValidConfirmationId(opts.confirmationId)) return false;
  if (!shouldNotify(opts.confirmationId, opts.now)) return false;
  if (opts.sessionId) origins.set(opts.confirmationId, opts.sessionId);
  const payload: AttentionPayload = {
    title: clip(opts.title),
    body: clip(opts.body),
    confirmationId: opts.confirmationId,
  };
  void Promise.resolve(bridge.notify(payload)).catch(() => {});
  return true;
}

/**
 * La confirmación se resolvió (o caducó): se cancela su recordatorio, se olvida el tope y se
 * retira la notificación del SO si sigue en la bandeja.
 */
export function clearAttention(id: string): void {
  const timer = reminders.get(id);
  if (timer !== undefined) clearTimeout(timer);
  reminders.delete(id);
  lastNotified.delete(id);
  const bridge = attentionBridge();
  if (bridge && isValidConfirmationId(id)) void Promise.resolve(bridge.clear(id)).catch(() => {});
}

/**
 * Programa el recordatorio ÚNICO de `id` para `atMs` (epoch). Si ya pasó, no se programa. `fire`
 * decide si sigue pendiente y avisa; un segundo `schedule` del mismo id sustituye al primero.
 */
export function scheduleAttentionReminder(
  id: string,
  atMs: number,
  fire: () => void,
  now: number = Date.now(),
): boolean {
  const prev = reminders.get(id);
  if (prev !== undefined) clearTimeout(prev);
  reminders.delete(id);
  const delay = atMs - now;
  if (!Number.isFinite(delay) || delay <= 0) return false;
  reminders.set(
    id,
    setTimeout(() => {
      reminders.delete(id);
      // El tope por minuto no debe tragarse el recordatorio: es otro aviso, no una repetición.
      lastNotified.delete(id);
      fire();
    }, delay),
  );
  return true;
}

/** Chat del que salió la confirmación avisada (para abrirlo al pulsar la notificación). */
export function attentionOrigin(id: string): string | undefined {
  return origins.get(id);
}

/**
 * Suscribe `cb` al clic en una notificación del SO. Sin puente devuelve un no-op. Sólo se entregan
 * ids con la forma válida.
 */
export function onAttentionClick(cb: (confirmationId: string) => void): () => void {
  const bridge = attentionBridge();
  if (!bridge || typeof bridge.onClick !== "function") return () => {};
  const off = bridge.onClick((data) => {
    const id = data?.confirmationId;
    if (isValidConfirmationId(id)) cb(id);
  });
  return typeof off === "function" ? off : () => {};
}

// ── Título del documento (C-14) ──────────────────────────────────────────────────────────

const PREFIX_RE = /^\(\d+\) /;

/** «({n}) {base}» con n > 0; sin prefijo con 0. Idempotente: quita un prefijo previo. */
export function titleWithPending(base: string, n: number): string {
  const clean = base.replace(PREFIX_RE, "");
  return n > 0 ? `(${n}) ${clean}` : clean;
}

/** Mantiene `document.title` con el prefijo de pendientes mientras `n > 0`. */
export function usePendingTitle(n: number): void {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const next = titleWithPending(document.title, n);
    if (next !== document.title) document.title = next;
  }, [n]);
}

// ── Ir a la tarjeta (regla 6 del acento) ─────────────────────────────────────────────────

export type CardTarget = { confirmId: string; taskId?: undefined } | { taskId: string; confirmId?: undefined };

/** Resaltado temporal de la tarjeta destino: borde electric 45 % durante 1,2 s, transición 240 ms. */
export const HIGHLIGHT_MS = 1200;
const HIGHLIGHT_TRANSITION = "box-shadow 240ms ease";
const HIGHLIGHT_SHADOW = "0 0 0 1px color-mix(in oklch, var(--electric) 45%, transparent)";

function cssString(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

function selectorFor(target: CardTarget): string {
  return target.confirmId !== undefined
    ? `[data-confirm-id="${cssString(target.confirmId)}"]`
    : `[data-task-card="${cssString(target.taskId)}"]`;
}

interface HighlightableElement {
  style: { transition: string; boxShadow: string; borderRadius: string };
  dataset: Record<string, string | undefined>;
  scrollIntoView: (arg?: ScrollIntoViewOptions) => void;
}

/**
 * Busca la tarjeta del stream bajo `root` (`data-confirm-id` de `PendingConfirmCard` o
 * `data-task-card` de `TaskCard`), hace scroll hasta ella y la resalta. `false` si no está.
 */
export function goToCard(root: ParentNode | null | undefined, target: CardTarget): boolean {
  if (!root) return false;
  const el = root.querySelector(selectorFor(target)) as unknown as HighlightableElement | null;
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  if (el.dataset.attentionHighlight === "on") return true;
  const prev = { transition: el.style.transition, boxShadow: el.style.boxShadow, borderRadius: el.style.borderRadius };
  el.dataset.attentionHighlight = "on";
  el.style.transition = HIGHLIGHT_TRANSITION;
  el.style.boxShadow = HIGHLIGHT_SHADOW;
  if (!prev.borderRadius) el.style.borderRadius = "var(--radius-lg)";
  setTimeout(() => {
    el.style.boxShadow = prev.boxShadow;
    setTimeout(() => {
      el.style.transition = prev.transition;
      el.style.borderRadius = prev.borderRadius;
      delete el.dataset.attentionHighlight;
    }, 300);
  }, HIGHLIGHT_MS);
  return true;
}

/**
 * `goToCard` sobre todo el documento, reintentando mientras la vista Agente monta y la
 * reconciliación del chat pinta la tarjeta (tras el clic en una notificación).
 */
export function goToCardWhenReady(target: CardTarget, tries = 16, intervalMs = 250): void {
  if (typeof document === "undefined") return;
  const attempt = (left: number) => {
    if (goToCard(document, target) || left <= 1) return;
    setTimeout(() => attempt(left - 1), intervalMs);
  };
  attempt(tries);
}
