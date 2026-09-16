"use client";

// CadArtifactDownload (hotfix 09) — descarga autenticada de artefactos CAD y blob URL para
// visores. Las rutas `/api/cad-generators/*` y `/api/designers/*` exigen Bearer (`verify_token`
// a nivel de `include_router`): un `<a href>` directo o un `STLLoader.load(url)` viajan sin
// cabecera y el backend responde 422 en vez del fichero. Molde: `ArtifactLink` en
// `phy/stages/common.tsx` (Fase 8) y `fetchPhyArtifactBlobUrl`.
//
//   · `CadDownloadButton`: botón (NO enlace) que hace el GET autenticado → blob → `<a download>`
//     → click. `title` = la URL fuente (como en `common.tsx`); en fallo, «vuelve a iniciar
//     sesión» y NUNCA navega a la URL cruda. Estilo lo pone el llamador (className/style) para
//     que cada sitio conserve su aspecto (enlace punteado, ghost con icono, ghost 13px).
//   · `useCadBlobUrl(url)`: resuelve la URL fuente a una `blob:` URL para `StlViewer` (Fase 5,
//     intacto): re-fetch al cambiar la URL, resultados obsoletos ignorados, revoke en cleanup.
//     El estado se DERIVA (sin setState síncrono en efectos, regla del React Compiler).
// Copy vía `t` bajo `cad.common.*` (D-162). Cero hex (RQ-G-5).

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { downloadCadArtifact, fetchCadBlobUrl } from "@/lib/cadGenerators";
import { useT } from "@/lib/i18n";

export interface CadDownloadButtonProps {
  /** URL fuente del artefacto (con guard server-side). Se muestra como `title`. */
  url: string;
  /** Nombre con el que se guarda el fichero (`<a download>`). */
  filename: string;
  /** Etiqueta en reposo; en `busy`/`failed` se sustituye por el copy de estado. */
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function CadDownloadButton({ url, filename, children, className, style }: CadDownloadButtonProps) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const handleClick = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    const ok = await downloadCadArtifact(url, filename);
    setBusy(false);
    if (!ok) setFailed(true);
  }, [url, filename]);

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      title={failed ? t("cad.common.downloadFailedTitle") : url}
      data-artifact-url={url}
      data-state={busy ? "busy" : failed ? "failed" : "idle"}
      className={className}
      style={{
        ...style,
        ...(failed ? { color: "var(--error)" } : null),
        cursor: busy ? "wait" : "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {busy ? t("cad.common.downloading") : failed ? t("cad.common.downloadFailed") : children}
    </button>
  );
}

export interface CadBlobUrlState {
  /** `blob:` URL vigente para `url`, o null mientras carga / si falló / sin `url`. */
  blobUrl: string | null;
  /** El GET autenticado de `url` falló (sin token, !ok o red). */
  failed: boolean;
  /** Hay `url` y todavía no se resolvió. */
  loading: boolean;
}

/** Resuelve la URL fuente de un artefacto a una `blob:` URL autenticada (visores). */
export function useCadBlobUrl(url: string | null): CadBlobUrlState {
  const [resolved, setResolved] = useState<{ source: string; blobUrl: string | null } | null>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let created: string | null = null;
    void fetchCadBlobUrl(url).then((blobUrl) => {
      if (cancelled) {
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        return;
      }
      created = blobUrl;
      setResolved({ source: url, blobUrl });
    });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [url]);

  const current = url !== null && resolved?.source === url ? resolved : null;
  return {
    blobUrl: current?.blobUrl ?? null,
    failed: current !== null && current.blobUrl === null,
    loading: url !== null && current === null,
  };
}
