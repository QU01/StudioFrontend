// Cliente del perfil del usuario y de las subidas de imágenes (Django, 10-06).
//
// Todas las funciones lanzan `Error` con un mensaje legible en español extraído
// del cuerpo JSON de error de DRF ({campo: [...]}, {detail}, {code}), para que la
// UI pueda mostrarlo tal cual en un toast.

import { fetchWithAuth, DJANGO_API_BASE } from "@/lib/auth";
import type { UserProfile } from "@/components/auth/AuthContext";

export type ProfilePatch = Partial<
  Pick<UserProfile, "display_name" | "bio" | "location" | "skills" | "website" | "avatar_id">
>;

export interface UploadedImage {
  id: number;
  url: string;
  width: number;
  height: number;
  mime: string;
  size_bytes: number;
}

/** Límites del contrato del backend (validación previa en el cliente). */
export const PROFILE_LIMITS = {
  bioMax: 2000,
  skillsMax: 30,
  skillMaxLen: 40,
  avatarMaxBytes: 5 * 1024 * 1024,
  avatarMimes: ["image/png", "image/jpeg", "image/webp"],
} as const;

const FIELD_LABELS: Record<string, string> = {
  display_name: "Nombre para mostrar",
  bio: "Bio",
  location: "Ubicación",
  skills: "Skills",
  website: "Sitio web",
  avatar_id: "Avatar",
  file: "Archivo",
  detail: "",
  non_field_errors: "",
};

/**
 * Convierte el cuerpo de error de DRF en una frase legible. Prioriza `detail`,
 * luego el primer error de campo con su etiqueta en español.
 */
export function errorMessageFromBody(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object") return fallback;
  const obj = body as Record<string, unknown>;
  if (typeof obj.detail === "string" && obj.detail) return obj.detail;
  for (const [key, value] of Object.entries(obj)) {
    if (key === "code") continue;
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first !== "string" || !first) continue;
    const label = FIELD_LABELS[key] ?? key;
    return label ? `${label}: ${first}` : first;
  }
  return fallback;
}

async function readError(res: Response, fallback: string): Promise<Error> {
  if (res.status === 429) return new Error("Demasiadas peticiones, espera un momento.");
  if (res.status === 401) return new Error("Tu sesión expiró. Vuelve a iniciar sesión.");
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* sin cuerpo JSON: usamos el fallback */
  }
  return new Error(errorMessageFromBody(body, fallback));
}

export async function getMyProfile(): Promise<UserProfile> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/profile/me/`);
  if (!res.ok) throw await readError(res, "No se pudo cargar el perfil.");
  return res.json();
}

export async function updateMyProfile(patch: ProfilePatch): Promise<UserProfile> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/profile/me/`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw await readError(res, "No se pudo guardar el perfil.");
  return res.json();
}

async function uploadTo(path: string, file: File, fallback: string): Promise<UploadedImage> {
  // Validación previa: evita una subida de 5 MB que el servidor va a rechazar.
  if (!(PROFILE_LIMITS.avatarMimes as readonly string[]).includes(file.type)) {
    throw new Error("Formato no admitido. Usa PNG, JPEG o WebP.");
  }
  if (file.size > PROFILE_LIMITS.avatarMaxBytes) {
    throw new Error("La imagen supera los 5 MB.");
  }
  const form = new FormData();
  form.append("file", file);
  // Sin Content-Type explícito: el navegador fija el boundary del multipart.
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/${path}`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw await readError(res, fallback);
  return res.json();
}

/** Sube el avatar; el servidor lo asigna al perfil automáticamente. */
export function uploadAvatar(file: File): Promise<UploadedImage> {
  return uploadTo("uploads/avatar/", file, "No se pudo subir el avatar.");
}

/** Sube una imagen genérica (artículos, dashboards publicados). */
export function uploadImage(file: File): Promise<UploadedImage> {
  return uploadTo("uploads/", file, "No se pudo subir la imagen.");
}

/** Reenvía el correo de verificación del usuario autenticado. */
export async function resendVerification(): Promise<{ status: string }> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/auth/resend-verification/`, {
    method: "POST",
    body: "{}",
  });
  if (!res.ok) throw await readError(res, "No se pudo reenviar la verificación.");
  return res.json();
}
