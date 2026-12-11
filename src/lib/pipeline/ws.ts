import { getAccessToken } from "@/lib/auth";

const WS_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/^http/, "ws");

/** Resolve the current session at connection time; never retain or log the JWT. */
export function pipelineWsUrl(path: string): string {
  const token = typeof localStorage === "undefined" ? null : getAccessToken();
  if (!token) throw new Error("No hay sesión: vuelve a iniciar sesión.");
  return `${WS_BASE}${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
}
