"use client";

// HTML que produce una celda (tablas de pandas, mapas, gráficas). No es de confianza y esta ventana tiene la sesión
// iniciada, así que va en un iframe con origen opaco (`allow-scripts` SIN `allow-same-origin`): no ve el DOM, el
// almacenamiento ni el token de Studio, y sus peticiones al backend llevan `Origin: null`, que se rechaza.
//
// `live`: la celda se ha ejecutado en esta sesión del kernel. Si no —un notebook importado o reabierto—, la CSP sólo
// deja correr el medidor de altura y corta la red: abrir un fichero ajeno no ejecuta sus scripts ni avisa a nadie.
import { useEffect, useId, useMemo, useRef, useState } from "react";

const MAX_HEIGHT = 640;

// `color-scheme` igual que el del <iframe>: si difieren, el navegador pinta un lienzo opaco blanco detrás.
const STYLE = `:root{color-scheme:dark}
html,body{margin:0;background:transparent;color:#E2E4E7;font:13px/1.5 Inter,system-ui,sans-serif}
body{padding:2px 1px;overflow-x:auto}
table{border:0;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:12.5px}
th,td{padding:4px 10px;text-align:right;border:0;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
thead th{color:#B0BEC5;font-weight:600;border-bottom:1px solid #2E3948}
tbody th{color:#78909C;font-weight:400}
tbody tr:hover{background:rgba(255,255,255,.03)}
a{color:#69B9FF}`;

export function HtmlOutput({ html, live, title }: { html: string; live: boolean; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const channel = useId();
  const [height, setHeight] = useState(48);

  const doc = useMemo(() => {
    const nonce = crypto.randomUUID();
    const policy = live
      ? "default-src https: data: blob: 'unsafe-inline' 'unsafe-eval'"
      : `default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'`;
    const measure = `new ResizeObserver(()=>parent.postMessage({channel:${JSON.stringify(channel)},height:Math.ceil(document.documentElement.getBoundingClientRect().height)},'*')).observe(document.documentElement)`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><base target="_blank"><style>${STYLE}</style><script nonce="${nonce}">${measure}</script></head><body>${html}</body></html>`;
  }, [html, live, channel]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const data = e.data as { channel?: string; height?: number } | null;
      if (data?.channel === channel && typeof data.height === "number" && data.height > 0) {
        setHeight(Math.min(MAX_HEIGHT, data.height + 4));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [channel]);

  return <iframe ref={frame} title={title} sandbox="allow-scripts" srcDoc={doc} className="block w-full border-0" style={{ height, colorScheme: "dark" }} />;
}
