"use client";

// BudgetField (02-UI-SPEC Screen 5, D-57) — presupuesto de la corrida.
//   n_evals: primario (evaluaciones físicas — decide el plan, mínimo 16).
//   tope de tiempo: red de seguridad OPCIONAL en minutos (solo corta).
// Resumen mono con el copy EXACTO del contrato:
//   "Presupuesto: {n} evaluaciones · tope {t} min"
// Números SIEMPRE JetBrains Mono. Colores solo vía variables CSS.

interface BudgetFieldProps {
  nEvals: number;
  timeCapMin: number | null;
  onNEvals: (v: number) => void;
  onTimeCap: (v: number | null) => void;
}

const MIN_EVALS = 16; // espejo de budget.py (_MIN_EVALS).

export function BudgetField({ nEvals, timeCapMin, onNEvals, onTimeCap }: BudgetFieldProps) {
  const belowMin = nEvals < MIN_EVALS;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4">
        {/* Evaluaciones (primario) */}
        <div className="flex flex-col gap-1.5">
          <label
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              fontWeight: 600,
              color: "var(--ink-primary)",
            }}
          >
            Evaluaciones
          </label>
          <input
            type="number"
            min={MIN_EVALS}
            value={Number.isFinite(nEvals) ? nEvals : ""}
            onChange={(ev) => onNEvals(Math.max(0, Math.round(Number(ev.target.value) || 0)))}
            className="rounded-lg px-3 py-2 outline-none"
            style={{
              background: "var(--surface-3)",
              border: belowMin
                ? "1px solid rgba(239,68,68,0.5)"
                : "1px solid var(--surface-3)",
              color: "var(--ink-primary)",
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
            }}
          />
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: belowMin ? "var(--error)" : "var(--ink-dim)",
            }}
          >
            {belowMin ? `mínimo ${MIN_EVALS}` : "decide el plan de corrida"}
          </span>
        </div>

        {/* Tope de tiempo (opcional) */}
        <div className="flex flex-col gap-1.5">
          <label
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              fontWeight: 600,
              color: "var(--ink-primary)",
            }}
          >
            Tope de tiempo{" "}
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: "var(--ink-muted)",
                fontWeight: 400,
              }}
            >
              min
            </span>
          </label>
          <input
            type="number"
            min={0}
            step="any"
            placeholder="sin tope"
            value={timeCapMin ?? ""}
            onChange={(ev) => {
              const raw = ev.target.value.trim();
              onTimeCap(raw === "" ? null : Math.max(0, Number(raw) || 0));
            }}
            className="rounded-lg px-3 py-2 outline-none"
            style={{
              background: "var(--surface-3)",
              border: "1px solid var(--surface-3)",
              color: "var(--ink-primary)",
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
            }}
          />
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-dim)",
            }}
          >
            red de seguridad · solo corta
          </span>
        </div>
      </div>

      {/* Resumen — copy EXACTO del contrato. */}
      <div
        className="rounded-md px-4 py-2.5"
        style={{
          background: "var(--surface-3)",
          border: "1px solid rgba(255,255,255,0.06)",
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color: "var(--ink-muted)",
        }}
      >
        {timeCapMin != null && timeCapMin > 0
          ? `Presupuesto: ${nEvals} evaluaciones · tope ${timeCapMin} min`
          : `Presupuesto: ${nEvals} evaluaciones · sin tope de tiempo`}
      </div>
    </div>
  );
}
