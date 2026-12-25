"use client";

// useStickToBottom — autoscroll de chat que respeta al usuario.
//
// Antes el stream del agente hacía `scrollTop = scrollHeight` en CADA cambio de
// contenido: mientras QUO trabajaba (tokens, sondeos de get_design_run_status…), subir
// a releer algo era imposible — la siguiente actualización te devolvía abajo. Ahora el
// contenedor sólo sigue el final si el usuario ya estaba (casi) abajo; si subió, se
// queda donde está hasta que vuelva a bajar por sí mismo.
//
// `content` es lo que crece (entries/messages); cuando cambia y estamos anclados, se
// baja. `repinKey` fuerza el anclaje (p.ej. el usuario envió un mensaje, o cambió el
// filtro): es una intención explícita de ver el final.

import { useCallback, useEffect, useRef, type UIEvent } from "react";

/** Distancia al fondo (px) por debajo de la cual se considera que estás "abajo". */
const PIN_THRESHOLD_PX = 80;

export function useStickToBottom<T extends HTMLElement>(content: unknown, repinKey?: unknown) {
  const ref = useRef<T>(null);
  const pinned = useRef(true);

  // Se engancha como `onScroll` del contenedor (y no con addEventListener en un
  // efecto) porque algunos contenedores se montan después: p.ej. el stream vacío pinta
  // un placeholder y el scroller aparece con la primera entrada.
  const onScroll = useCallback((e: UIEvent<T>) => {
    const el = e.currentTarget;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight <= PIN_THRESHOLD_PX;
  }, []);

  useEffect(() => {
    pinned.current = true;
  }, [repinKey]);

  // Una vez por fotograma y no por cambio: leer `scrollHeight` obliga a maquetar el contenedor
  // entero en ese instante, y con varios eventos por fotograma se repetía para nada.
  useEffect(() => {
    if (!pinned.current) return;
    const frame = requestAnimationFrame(() => {
      const el = ref.current;
      if (el && pinned.current) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [content, repinKey]);

  return { ref, onScroll };
}
