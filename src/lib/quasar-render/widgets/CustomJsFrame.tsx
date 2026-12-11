import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_THEME,
  SANDBOX_CHANNEL,
  isChildMessage,
  type MountMessage,
  type ParentMessage,
  type SandboxTheme,
} from "../sandbox/protocol";
import { customJsConfigOf, paramValuesWithDefaults, type ParamSpec, type PublishedWidget } from "../types";
import { useRenderT } from "../lang";

/** Ruta del documento sandbox (segunda entrada de Vite en el website). */
export const DEFAULT_SANDBOX_URL = "/sandbox.html";

function fmtParam(v: unknown): string {
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function ParamLegend({ params, values }: { params: ParamSpec[]; values: Record<string, unknown> }) {
  if (params.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 border-t border-white/5 px-2 py-1 font-mono text-[10px] text-ink-dim">
      {params.map((p) => (
        <span key={p.name} title={p.description ?? p.name}>
          {p.label ?? p.name}
          {" = "}
          <span className="text-ink-muted">{fmtParam(values[p.name])}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * Widget CustomJS publicado: el código del autor corre en `sandbox.html` dentro de un
 * iframe `sandbox="allow-scripts"` (sin `allow-same-origin`: origen opaco, sin cookies,
 * sin storage, sin red por CSP). El padre sólo acepta mensajes cuyo `source` sea la
 * ventana de SU iframe y envía con targetOrigin "*" porque el origen es opaco.
 *
 * Los parámetros no son interactivos en la beta pública: se muestran como leyenda.
 */
export function CustomJsFrame({
  widget,
  sandboxUrl = DEFAULT_SANDBOX_URL,
  theme = DEFAULT_THEME,
  fitContent = false,
}: {
  widget: PublishedWidget;
  sandboxUrl?: string;
  theme?: SandboxTheme;
  /** Si es true, la altura del frame sigue al contenido (mensaje `height`). */
  fitContent?: boolean;
}) {
  const tx = useRenderT({
    es: { noCode: "Sin código.", loading: "Cargando widget…", error: "Error del widget" },
    en: { noCode: "No code.", loading: "Loading widget…", error: "Widget error" },
  });
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [contentHeight, setContentHeight] = useState<number | null>(null);

  const cfg = useMemo(() => customJsConfigOf(widget.config ?? {}), [widget.config]);
  const values = useMemo(() => paramValuesWithDefaults(cfg.params, cfg.values), [cfg]);

  const post = (msg: ParentMessage) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(msg, "*");
    } catch {
      /* iframe desmontado */
    }
  };

  const mountMessage = (): MountMessage => {
    const host = hostRef.current;
    return {
      channel: SANDBOX_CHANNEL,
      type: "mount",
      code: cfg.code,
      params: cfg.params,
      values,
      data: widget.data_snapshot?.value,
      sources: widget.data_snapshot?.sources ?? null,
      theme,
      size: { w: host?.clientWidth ?? 300, h: host?.clientHeight ?? 200 },
    };
  };

  // Mensajes del iframe: sólo los de NUESTRA ventana hija.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || event.source !== win) return;
      if (!isChildMessage(event.data)) return;
      const msg = event.data;
      switch (msg.type) {
        case "ready":
          setReady(true);
          break;
        case "error":
          setError(String(msg.message));
          break;
        case "height":
          if (typeof msg.px === "number" && Number.isFinite(msg.px)) setContentHeight(msg.px);
          break;
        case "log":
          // La consola del widget se descarta en la vista pública (sin ruido para el lector).
          break;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Re-montar si cambia el widget (nuevo código/valores/datos).
  useEffect(() => {
    if (!ready) return;
    setError(null);
    post(mountMessage());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, cfg, values, widget.data_snapshot, theme]);

  // Tamaño del contenedor → iframe.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return;
      post({ channel: SANDBOX_CHANNEL, type: "resize", size: { w: host.clientWidth, h: host.clientHeight } });
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => post({ channel: SANDBOX_CHANNEL, type: "dispose" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!cfg.code.trim()) {
    return <div className="flex h-full items-center justify-center px-4 text-center text-xs text-white/20">{tx.noCode}</div>;
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div
        ref={hostRef}
        className="relative min-h-0 flex-1"
        style={fitContent && contentHeight ? { height: contentHeight, flex: "none" } : undefined}
      >
        <iframe
          ref={iframeRef}
          src={sandboxUrl}
          sandbox="allow-scripts"
          title={typeof cfg.title === "string" && cfg.title ? cfg.title : `Widget ${widget.id}`}
          referrerPolicy="no-referrer"
          className="block h-full w-full border-0 bg-transparent"
          onLoad={() => {
            // El iframe emite `ready` al arrancar; si el load llega después del ready
            // (recarga), volvemos a montar.
            if (ready) post(mountMessage());
          }}
        />
        {!ready && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-ink-dim animate-pulse">
            {tx.loading}
          </div>
        )}
        {error && (
          <div className="absolute inset-x-0 bottom-0 max-h-[50%] overflow-auto border-t border-red-400/30 bg-quasar-deepest/90 px-2 py-1 font-mono text-[10px] text-red-300">
            {tx.error}: {error}
          </div>
        )}
      </div>
      <ParamLegend params={cfg.params} values={values} />
    </div>
  );
}
