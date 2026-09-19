"use client";

import { useCallback, useEffect, useState } from "react";
import { useDropzone } from "react-dropzone";
import { Camera, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { uploadAvatar, PROFILE_LIMITS } from "@/lib/profile";

interface AvatarUploadProps {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  /** Se invoca con la URL nueva cuando la subida termina bien. */
  onUploaded: (url: string, id: number) => void;
}

/** Iniciales para el avatar de respaldo: 1–2 letras del nombre o del usuario. */
export function initialsFor(displayName: string, username: string): string {
  const source = (displayName || username || "?").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 1).toUpperCase();
}

/**
 * Zona de avatar: clic o arrastre para elegir una imagen, previsualización
 * inmediata (object URL) y estado de subida. El servidor asigna el avatar al
 * perfil, así que aquí sólo notificamos la URL resultante al padre.
 */
export function AvatarUpload({ username, displayName, avatarUrl, onUploaded }: AvatarUploadProps) {
  const t = useT();
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  // Libera el object URL de la previsualización al reemplazarla o desmontar.
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const onDrop = useCallback(
    async (accepted: File[]) => {
      const file = accepted[0];
      if (!file) return;
      const localUrl = URL.createObjectURL(file);
      setPreview(localUrl);
      setUploading(true);
      try {
        const result = await uploadAvatar(file);
        onUploaded(result.url, result.id);
        toast.success(t("profile.avatar.uploaded"));
      } catch (err) {
        setPreview(null);
        toast.error(err instanceof Error ? err.message : t("profile.avatar.failed"));
      } finally {
        setUploading(false);
      }
    },
    [onUploaded, t]
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: { "image/png": [".png"], "image/jpeg": [".jpg", ".jpeg"], "image/webp": [".webp"] },
    maxFiles: 1,
    multiple: false,
    maxSize: PROFILE_LIMITS.avatarMaxBytes,
    disabled: uploading,
    noClick: true,
    onDropRejected: () => toast.error(t("profile.avatar.formats")),
  });

  const shown = preview ?? avatarUrl;

  return (
    <div className="flex items-center gap-5">
      <div
        {...getRootProps()}
        onClick={open}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        }}
        aria-label={t("profile.avatar.label")}
        className="relative w-24 h-24 rounded-full flex-shrink-0 overflow-hidden cursor-pointer group outline-none focus-visible:ring-2"
        style={{
          boxShadow: isDragActive ? "0 0 0 3px var(--electric), var(--glow-electric)" : "var(--glow-subtle)",
          background: "linear-gradient(135deg, var(--electric), var(--cyan-glow))",
        }}
      >
        <input {...getInputProps()} />
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- URL remota del backend; next/image no aplica en export estático
          <img src={shown} alt="" className="w-full h-full object-cover" />
        ) : (
          <div
            className="w-full h-full flex items-center justify-center text-3xl font-bold"
            style={{ fontFamily: "var(--quasar-font-display)", color: "#0A0E14" }}
          >
            {initialsFor(displayName, username)}
          </div>
        )}
        <div
          className={`absolute inset-0 flex items-center justify-center transition-opacity ${
            uploading || isDragActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
          style={{ background: "rgba(10,14,20,0.62)", color: "var(--ink-primary)" }}
        >
          {uploading ? <Loader2 size={22} className="animate-spin" /> : <Camera size={22} />}
        </div>
      </div>

      <div className="min-w-0">
        <div
          className="text-[13px] font-medium"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
        >
          {isDragActive ? t("profile.avatar.dropActive") : t("profile.avatar.dropHint")}
        </div>
        <div
          className="text-[11px] mt-1"
          style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
        >
          {t("profile.avatar.formats")}
        </div>
        <button
          type="button"
          onClick={open}
          disabled={uploading}
          className="mt-3 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors disabled:opacity-60"
          style={{
            fontFamily: "var(--quasar-font-sans)",
            color: "var(--electric)",
            border: "1px solid color-mix(in srgb, var(--electric) 40%, transparent)",
            background: "transparent",
            cursor: uploading ? "default" : "pointer",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = "color-mix(in srgb, var(--electric) 10%, transparent)")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        >
          {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
          {uploading ? t("profile.avatar.uploading") : t("profile.avatar.change")}
        </button>
      </div>
    </div>
  );
}
