"use client";

// PhyModelsView (05-09, pedido del fundador) — contenedor "Phy Models" del panel lateral.
//
// Primero un SELECTOR de modelos Phy (índice registry-driven de GET /api/phy-models/;
// hoy solo Phy-CC) y, al seleccionar uno con flujo API, se muestra su flujo completo
// (Phy-CC: wizard → run → entregables → visor STL). Un modelo registrado SIN flujo API
// (api_base null) se lista honesto como "sin flujo en Studio todavía", deshabilitado.
// Tokens de marca, sin librerías nuevas.

import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { PhyModelInfo } from "@/lib/phycc";
import { listPhyModels } from "@/lib/phycc";
import { PhyccView } from "./PhyccView";
import { PhyrpView } from "../phyrp/PhyrpView";

interface PhyModelsViewProps {
  active: boolean;
}

export function PhyModelsView({ active }: PhyModelsViewProps) {
  const [models, setModels] = useState<PhyModelInfo[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // Carga del índice al activar la vista (una vez).
  const loadedRef = useRef(false);
  useEffect(() => {
    if (!active || loadedRef.current) return;
    let cancelled = false;
    (async () => {
      const list = await listPhyModels();
      if (cancelled) return;
      // Set el ref tras el fetch NO cancelado (no antes): evita el bug StrictMode
      // de doble-invocación al montar que dejaba la vista en blanco (ver PhyccView).
      loadedRef.current = true;
      setModels(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  // Vista del modelo seleccionado (phycc y phyrp tienen flujo en Studio).
  if (selected === "phycc" || selected === "phyrp") {
    return (
      <div className="flex flex-col">
        <div className="px-6 pt-4">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] transition-colors"
            style={{
              background: "transparent",
              color: "var(--ink-muted)",
              border: "1px solid var(--surface-3)",
              cursor: "pointer",
            }}
          >
            <ArrowLeft size={14} /> Phy Models
          </button>
        </div>
        {selected === "phycc" ? (
          <PhyccView active={active} />
        ) : (
          <PhyrpView active={active} />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center gap-3 flex-wrap">
        <h1
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "24px",
            fontWeight: 600,
            color: "var(--ink-primary)",
            letterSpacing: "0.04em",
          }}
        >
          Phy Models
        </h1>
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--ink-dim)",
          }}
        >
          modelos físicos de primera parte integrados directo a Studio (D-111)
        </span>
      </div>

      {models === null ? (
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "13px",
            color: "var(--ink-muted)",
          }}
        >
          Cargando modelos…
        </span>
      ) : models.length === 0 ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "var(--surface-1)",
            border: "1px solid rgba(255,255,255,0.06)",
            color: "var(--ink-muted)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
          }}
        >
          No hay modelos Phy registrados. Verifica que el backend esté activo y que
          Phy-Models/ exista en el repo.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {models.map((m) => (
            <ModelCard key={m.id} model={m} onSelect={() => setSelected(m.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function ModelCard({ model, onSelect }: { model: PhyModelInfo; onSelect: () => void }) {
  // Seleccionable solo si está disponible en disco Y tiene flujo API en Studio.
  const selectable = model.available && model.api_base != null;

  return (
    <button
      type="button"
      onClick={selectable ? onSelect : undefined}
      disabled={!selectable}
      className="flex flex-col items-start gap-3 rounded-lg p-5 text-left transition-all"
      style={{
        background: "var(--surface-1)",
        border: "1px solid rgba(255,255,255,0.06)",
        cursor: selectable ? "pointer" : "not-allowed",
        opacity: selectable ? 1 : 0.6,
      }}
      onMouseEnter={(e) => {
        if (selectable) e.currentTarget.style.borderColor = "var(--electric)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = "rgba(255,255,255,0.06)";
      }}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <span
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "17px",
            fontWeight: 600,
            color: "var(--ink-primary)",
            letterSpacing: "0.03em",
          }}
        >
          {model.nombre}
        </span>
        {!model.available ? (
          <StatusPill tone="err">fuente ausente</StatusPill>
        ) : model.api_base == null ? (
          <StatusPill tone="warn">sin flujo en Studio todavía</StatusPill>
        ) : (
          <StatusPill tone="ok">disponible</StatusPill>
        )}
      </div>

      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "11px",
          textTransform: "uppercase",
          letterSpacing: "0.12em",
          color: "var(--electric)",
        }}
      >
        {model.domain || "—"}
      </span>

      <p
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "13px",
          color: "var(--ink-muted)",
          lineHeight: 1.5,
        }}
      >
        {model.descripcion || "Sin descripción."}
      </p>

      {model.cli ? (
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            color: "var(--ink-dim)",
          }}
        >
          CLI: {model.cli}
        </span>
      ) : null}
    </button>
  );
}

function StatusPill({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "ok" | "warn" | "err";
}) {
  const palette = {
    ok: { color: "var(--success, #22c55e)", bg: "rgba(34,197,94,0.12)", border: "rgba(34,197,94,0.35)" },
    warn: { color: "var(--warning)", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.35)" },
    err: { color: "var(--error)", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.35)" },
  }[tone];
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "11px",
        color: palette.color,
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

export default PhyModelsView;
