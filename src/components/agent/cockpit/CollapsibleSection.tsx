"use client";

import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

// ── Preferencia de colapso, recordada entre sesiones ────────────────────────────
//
// Se lee con `useSyncExternalStore` sobre un store de módulo, y NO con
// `useState(() => localStorage…)` ni con `useEffect` + setState. Las dos razones son
// concretas de este repo, no estilo:
//
//   1. AgentPage se renderiza en el SERVIDOR — `page.tsx` la importa estáticamente.
//      El único componente de la app con `ssr: false` es `NeuralNetView`, y lo lleva
//      precisamente porque lee localStorage al inicializarse (su comentario lo dice:
//      "skip SSR to avoid hydration mismatch"). Leer localStorage en el inicializador
//      de `useState` rompe el render de servidor (`window` no existe); leerlo en el
//      primer render de cliente da mismatch de hidratación, porque el servidor ya
//      pintó el default. `getServerSnapshot` cubre exactamente ese hueco: el servidor
//      pinta COLAPSADO (el mismo default que un localStorage limpio) y React
//      re-renderiza con la preferencia real tras hidratar.
//   2. React 19 rechaza el setState síncrono dentro de useEffect
//      (`react-hooks/set-state-in-effect`) — el muro con el que ya chocaron 05.1-07
//      (deviación 5) y 05.1-13 (deviación 5).
//
// D-124 prohíbe guardar SECRETOS en el cliente. Una preferencia de colapso no lo es.

const oyentes = new Set<() => void>();

/**
 * Caché del valor leído. `getSnapshot` de `useSyncExternalStore` debe devolver un
 * valor ESTABLE entre llamadas mientras no haya cambio: React la invoca en cada
 * render y compara con Object.is. Aquí el valor es un boolean, así que la caché no
 * es por corrección de identidad sino para no pegarle a localStorage en cada render.
 */
const cache = new Map<string, boolean>();

/** Default explícito y único: AMBAS secciones arrancan COLAPSADAS (D-127). */
const COLAPSADO_POR_DEFECTO = false;

function leerPreferencia(clave: string): boolean {
  const cacheado = cache.get(clave);
  if (cacheado !== undefined) return cacheado;
  let valor = COLAPSADO_POR_DEFECTO;
  try {
    // Sólo la cadena "true" expande. Con `Boolean(raw)` cualquier basura ("1", "no",
    // un valor de una versión anterior) expandiría la sección: el default deja de ser
    // el default en cuanto alguien escribe algo raro en esa clave.
    if (window.localStorage.getItem(clave) === "true") valor = true;
  } catch {
    // localStorage lanza en modo privado o con almacenamiento bloqueado. Una
    // preferencia de UI no puede tumbar el cockpit: se cae al default y no se recuerda.
  }
  cache.set(clave, valor);
  return valor;
}

function escribirPreferencia(clave: string, valor: boolean): void {
  cache.set(clave, valor);
  try {
    window.localStorage.setItem(clave, String(valor));
  } catch {
    // Ídem: si no se puede persistir, la sección sigue alternando en memoria.
  }
  for (const avisar of oyentes) avisar();
}

function suscribir(alCambiar: () => void): () => void {
  oyentes.add(alCambiar);
  return () => {
    oyentes.delete(alCambiar);
  };
}

/** SSR: el servidor no tiene localStorage — pinta el mismo default que un perfil limpio. */
function snapshotDeServidor(): boolean {
  return COLAPSADO_POR_DEFECTO;
}

interface CollapsibleSectionProps {
  /** Label mono uppercase de la cabecera ("Topología" / "Agentes"). */
  label: string;
  /**
   * Línea de resumen — lo que el usuario lee SIN expandir. No es decoración: con
   * ambas secciones colapsadas por defecto, es el único sitio donde sobreviven el
   * aislamiento del verificador (D-78) y una confirmación pendiente.
   */
  summary?: ReactNode;
  /** Clave de `localStorage` donde vive la preferencia de esta sección. */
  storageKey: string;
  children: ReactNode;
}

/**
 * Sección colapsable de la columna izquierda del cockpit (D-127, UI-SPEC §3).
 *
 * Cabecera de 36px con chevron + label + línea de resumen; contenido bajo demanda;
 * preferencia recordada entre sesiones.
 *
 * El contenido se monta por RENDER CONDICIONAL (opción que el UI-SPEC §3 admite
 * explícitamente junto a la transición de max-height) y no por altura animada. No es
 * por evitarme la animación: la sección de Topología envuelve un grafo `@xyflow` con
 * `fitView`, que MIDE su contenedor al montar. Dentro de una caja de altura 0 (o
 * animándose) mediría mal y el `fitView` quedaría calculado sobre un tamaño que no
 * es el final. Montándolo al expandir, el grafo mide la caja de verdad y encuadra
 * bien — y colapsado no cuesta nada, que es justo lo que D-127 persigue.
 */
export function CollapsibleSection({ label, summary, storageKey, children }: CollapsibleSectionProps) {
  const expanded = useSyncExternalStore(
    suscribir,
    () => leerPreferencia(storageKey),
    snapshotDeServidor,
  );

  const alternar = useCallback(() => {
    escribirPreferencia(storageKey, !leerPreferencia(storageKey));
  }, [storageKey]);

  return (
    <div
      style={{
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: "1px solid rgba(255,255,255,0.06)",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {/* Cabecera 36px: toda ella es el control (UI-SPEC §3). `.hitl-focusable` es el
          foco visible de la casa (E8) — el mismo que llevan HitlCard, SessionPicker y
          ProviderIndicator. */}
      <button
        type="button"
        onClick={alternar}
        aria-expanded={expanded}
        className="hitl-focusable"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          height: 36,
          padding: "0 12px",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          textAlign: "left",
          transition: "background 0.15s ease",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "var(--surface-3)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = "transparent";
        }}
      >
        {expanded ? (
          <ChevronDown size={14} style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
        ) : (
          <ChevronRight size={14} style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
        )}
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            lineHeight: 1.5,
            textTransform: "uppercase",
            letterSpacing: "0.12em",
            color: "var(--ink-dim)",
            flexShrink: 0,
          }}
        >
          {label}
        </span>
        <span style={{ flex: 1 }} />
        {/* Resumen alineado a la derecha, truncado antes que empujar al label fuera. */}
        {summary !== null && summary !== undefined && (
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              lineHeight: 1.5,
              color: "var(--ink-muted)",
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {summary}
          </span>
        )}
      </button>

      {expanded && <div style={{ padding: "0 12px 12px" }}>{children}</div>}
    </div>
  );
}

export default CollapsibleSection;
