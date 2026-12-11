// Servidor de login (Django SimpleJWT). Resuelto en tres escalones, del más
// específico al más general, porque cada uno cubre un despliegue distinto:
//
//   1. window.__quasar__.djangoApiBase — lo inyecta el preload de Electron desde
//      QUASAR_DJANGO_API_BASE. Permite apuntar la MISMA build instalada a otro
//      servidor sin recompilar el frontend.
//   2. NEXT_PUBLIC_DJANGO_API_BASE — se hornea en el build (export estático), para
//      builds dedicadas a un entorno.
//   3. localhost:8001 — el Django local de desarrollo.
function resolveDjangoApiBase(): string {
  if (typeof window !== "undefined") {
    const injected = (window as unknown as { __quasar__?: { djangoApiBase?: string } })
      .__quasar__?.djangoApiBase;
    if (injected) return injected.replace(/\/+$/, "");
  }
  const fromBuild = process.env.NEXT_PUBLIC_DJANGO_API_BASE;
  if (fromBuild) return fromBuild.replace(/\/+$/, "");
  return "http://localhost:8001/api";
}

export const DJANGO_API_BASE = resolveDjangoApiBase();

// Sitio público (website) donde vive el perfil público `/u/<username>`. Mismos
// tres escalones que DJANGO_API_BASE: inyección de Electron → build → local.
function resolvePublicSiteBase(): string {
  if (typeof window !== "undefined") {
    const injected = (window as unknown as { __quasar__?: { publicSiteBase?: string } })
      .__quasar__?.publicSiteBase;
    if (injected) return injected.replace(/\/+$/, "");
  }
  const fromBuild = process.env.NEXT_PUBLIC_QUASAR_SITE_BASE;
  if (fromBuild) return fromBuild.replace(/\/+$/, "");
  return "http://localhost:5173";
}

export const PUBLIC_SITE_BASE = resolvePublicSiteBase();

/** URL del perfil público de un usuario en el website. */
export function publicProfileUrl(username: string): string {
  return `${PUBLIC_SITE_BASE}/u/${encodeURIComponent(username)}`;
}

export function getAccessToken(): string | null {
  return localStorage.getItem("quasar_access_token");
}

// ── Generación de autenticación ────────────────────────────────────────────────
// Identifica "la sesión de login actual" sin guardar ni exponer ningún token: un epoch aleatorio
// local que rota en cada login/logout (setTokens/clearTokens) y NO en la renovación del access
// token de la misma cuenta. Sirve para invalidar lo que una identidad anterior dejó pendiente
// (cola de mensajes, socket, confirmaciones); no es la autoridad del owner — esa la deriva el
// backend del JWT del handshake.
const GENERATION_KEY = "quasar_auth_generation";
const generationListeners = new Set<(generation: string) => void>();
let storageListenerInstalled = false;

function randomEpoch(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getAuthGeneration(): string {
  let current = localStorage.getItem(GENERATION_KEY);
  if (!current) {
    current = randomEpoch();
    localStorage.setItem(GENERATION_KEY, current);
  }
  return current;
}

function rotateAuthGeneration(): void {
  const next = randomEpoch();
  localStorage.setItem(GENERATION_KEY, next);
  notifyGeneration(next);
}

function notifyGeneration(generation: string): void {
  for (const listener of [...generationListeners]) listener(generation);
}

/**
 * Avisa de un login/logout del mismo proceso y, por el evento `storage`, de los de otra ventana.
 * Devuelve la función que da de baja el oyente.
 */
export function subscribeAuthGeneration(listener: (generation: string) => void): () => void {
  generationListeners.add(listener);
  if (!storageListenerInstalled && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    storageListenerInstalled = true;
    window.addEventListener("storage", (e) => {
      if ((e as StorageEvent).key !== GENERATION_KEY) return;
      const generation = localStorage.getItem(GENERATION_KEY);
      if (generation) notifyGeneration(generation);
    });
  }
  return () => {
    generationListeners.delete(listener);
  };
}

export function setTokens(access: string, refresh: string) {
  localStorage.setItem("quasar_access_token", access);
  localStorage.setItem("quasar_refresh_token", refresh);
  rotateAuthGeneration();
}

export function clearTokens() {
  localStorage.removeItem("quasar_access_token");
  localStorage.removeItem("quasar_refresh_token");
  rotateAuthGeneration();
}

/**
 * Resultado de renovar el access token:
 * - `ok`: hay token nuevo.
 * - `rejected`: el servidor dijo que el refresh no vale (caducado, revocado) → la
 *   sesión terminó de verdad.
 * - `unavailable`: no se pudo renovar AHORA (429 por límite, 5xx, red caída). La
 *   sesión NO se da por perdida: cerrarla aquí echaba al usuario al login por un
 *   fallo transitorio, y el reintento de login chocaba con el mismo límite.
 */
type RefreshResult = { kind: "ok"; access: string } | { kind: "rejected" } | { kind: "unavailable" };

/**
 * Renovación en vuelo compartida (single-flight). Varias pantallas sondean a la vez;
 * con un 401 cada petición lanzaba SU propio refresh: la ráfaga agotaba el cupo del
 * servidor y, como el refresh ROTA, las renovaciones paralelas se invalidaban entre
 * sí. Ahora todas esperan a la misma.
 */
let refreshEnVuelo: Promise<RefreshResult> | null = null;

/**
 * Enfriamiento tras una renovación correcta. Si un servicio rechaza (401) un token
 * RECIÉN emitido, el problema no es la caducidad (p. ej. una clave pública distinta
 * en el backend) y renovar otra vez no lo arregla: sin esto, cada sondeo de 5 s
 * volvía a renovar y agotaba el cupo del servidor.
 */
const ENFRIAMIENTO_MS = 60_000;
let ultimaRenovacion: { access: string; en: number } | null = null;

function refreshAccessToken(): Promise<RefreshResult> {
  const actual = getAccessToken();
  if (ultimaRenovacion && ultimaRenovacion.access === actual && Date.now() - ultimaRenovacion.en < ENFRIAMIENTO_MS) {
    return Promise.resolve({ kind: "unavailable" });
  }
  if (!refreshEnVuelo) {
    refreshEnVuelo = renovar()
      .then((r) => {
        if (r.kind === "ok") ultimaRenovacion = { access: r.access, en: Date.now() };
        return r;
      })
      .finally(() => {
        refreshEnVuelo = null;
      });
  }
  return refreshEnVuelo;
}

/**
 * Renueva el access token de la MISMA cuenta (misma generación) para reconectar el socket del
 * agente tras un 4401. `true` sólo si hay token nuevo; nunca expone el token.
 */
export async function renewAccessToken(): Promise<boolean> {
  return (await refreshAccessToken()).kind === "ok";
}

async function renovar(): Promise<RefreshResult> {
  const refresh = localStorage.getItem("quasar_refresh_token");
  if (!refresh) return { kind: "rejected" };
  try {
    const res = await fetch(`${DJANGO_API_BASE}/auth/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
    });
    if (res.status === 400 || res.status === 401) return { kind: "rejected" };
    if (!res.ok) return { kind: "unavailable" };
    const data: { access?: string; refresh?: string } = await res.json();
    if (!data.access) return { kind: "unavailable" };
    localStorage.setItem("quasar_access_token", data.access);
    // El refresh ROTA en el servidor (el anterior queda en lista negra): si no
    // guardamos el nuevo, el siguiente refresh falla y el usuario cae al login.
    if (data.refresh) localStorage.setItem("quasar_refresh_token", data.refresh);
    return { kind: "ok", access: data.access };
  } catch {
    return { kind: "unavailable" };
  }
}

/**
 * Cierra la sesión: revoca el refresh en el servidor (mejor esfuerzo — si el
 * backend no responde igual limpiamos el estado local) y borra los tokens.
 */
export async function logout(): Promise<void> {
  const refresh = localStorage.getItem("quasar_refresh_token");
  const access = getAccessToken();
  if (refresh && access) {
    try {
      await fetch(`${DJANGO_API_BASE}/auth/logout/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${access}`,
        },
        body: JSON.stringify({ refresh }),
      });
    } catch {
      /* sin red: el token caduca solo; lo importante es limpiar el cliente */
    }
  }
  clearTokens();
}

export async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  const token = getAccessToken();
  const buildHeaders = (t: string | null) => {
    const headers = new Headers(options.headers || {});
    if (t) headers.set("Authorization", `Bearer ${t}`);
    if (
      !(options.body instanceof FormData) &&
      !headers.has("Content-Type") &&
      options.method &&
      options.method !== "GET"
    ) {
      headers.set("Content-Type", "application/json");
    }
    return headers;
  };

  let response = await fetch(url, { ...options, headers: buildHeaders(token) });

  if (response.status === 401) {
    // Otra petición pudo renovar mientras ésta volaba: si el token ya cambió, basta
    // con reintentar con el nuevo, sin gastar otra renovación.
    const actual = getAccessToken();
    const renovado =
      actual && actual !== token ? ({ kind: "ok", access: actual } as const) : await refreshAccessToken();
    if (renovado.kind === "ok") {
      response = await fetch(url, { ...options, headers: buildHeaders(renovado.access) });
    } else if (renovado.kind === "rejected") {
      clearTokens();
      if (
        typeof window !== "undefined" &&
        !window.location.pathname.includes("/login") &&
        !window.location.pathname.includes("/register")
      ) {
        window.location.href = "/login";
      }
    }
  }

  return response;
}
