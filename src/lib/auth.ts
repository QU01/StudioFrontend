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

export function setTokens(access: string, refresh: string) {
  localStorage.setItem("quasar_access_token", access);
  localStorage.setItem("quasar_refresh_token", refresh);
}

export function clearTokens() {
  localStorage.removeItem("quasar_access_token");
  localStorage.removeItem("quasar_refresh_token");
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = localStorage.getItem("quasar_refresh_token");
  if (!refresh) return null;
  try {
    const res = await fetch(`${DJANGO_API_BASE}/auth/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
    });
    if (!res.ok) return null;
    const data: { access?: string; refresh?: string } = await res.json();
    if (!data.access) return null;
    localStorage.setItem("quasar_access_token", data.access);
    // El refresh ROTA en el servidor (el anterior queda en lista negra): si no
    // guardamos el nuevo, el siguiente refresh falla y el usuario cae al login.
    if (data.refresh) localStorage.setItem("quasar_refresh_token", data.refresh);
    return data.access;
  } catch {
    return null;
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
    const newToken = await refreshAccessToken();
    if (newToken) {
      response = await fetch(url, { ...options, headers: buildHeaders(newToken) });
    } else {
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
