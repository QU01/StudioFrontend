"use client";

// Estado de los contratos de entrada y salida de cada hook en la pestaña «Trazabilidad» (fase 24, SYS-61,
// D-487, D-488). De sólo lectura: los contratos se editan y se confirman en la autoría (24-15) y uno incompleto
// impide publicar una versión nueva. Cada hook enseña su estado como chip con texto (completo, incompleto,
// sin contrato, sin código) y, como listas de rutas de señal en texto, lo que el código usa y no se declara, lo
// que no se pudo determinar, lo declarado sin uso, lo declarado que no existe, las unidades incompatibles y las
// lecturas de una sección entera. Todo texto del servidor se pinta como texto de React (T-24-58).

import type { CSSProperties } from "react";
import { Circle, CircleAlert, CircleCheck, CircleMinus, CircleX, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { HookContractStatus, HookIndeterminate, HookIoEntry, HookSignal } from "@/lib/systemsTypes";
import { StatusChip, SysCard, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" };
const H4: CSSProperties = { margin: 0, fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };

const STATE_VISUAL: Record<HookContractStatus, { tone: Tone; icon: LucideIcon }> = {
  completo: { tone: "success", icon: CircleCheck },
  incompleto: { tone: "warning", icon: CircleAlert },
  sin_contrato: { tone: "error", icon: CircleX },
  sin_codigo: { tone: "neutral", icon: CircleMinus },
  no_aplica: { tone: "neutral", icon: Circle },
};

export interface HookContractsStatusProps {
  /** Lista `hooks` de la vista de traza cargada (una fila de `contract_status` por hook). */
  hooks: HookIoEntry[];
}

/** Ruta de una señal como texto: `nodo.ref (tipo)`. */
function signalPath(s: HookSignal): string {
  const base = typeof s.node_id === "string" && s.node_id ? `${s.node_id}.${s.ref}` : String(s.ref ?? "");
  return typeof s.tipo === "string" && s.tipo ? `${base} (${s.tipo})` : base;
}

function SignalList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <h4 style={H4}>{title}</h4>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5, color: "var(--ink-primary)" }}>
        {items.map((text, i) => (
          <li key={`${i}\u0000${text}`} style={{ fontFamily: MONO, wordBreak: "break-word" }}>
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function HookCard({ entry }: { entry: HookIoEntry }) {
  const t = useT();
  const visual = STATE_VISUAL[entry.estado] ?? STATE_VISUAL.no_aplica;
  const stateKey = `systems.hooks.state.${entry.estado}`;
  const stateText = t(stateKey);
  const label = stateText === stateKey ? entry.estado : stateText;

  const indeterminate = (i: HookIndeterminate) =>
    t("systems.hooks.undeterminedItem", {
      line: i.linea === null ? t("systems.common.none") : i.linea,
      reason: i.motivo,
      direction: t(`systems.hooks.direction.${i.sentido}`),
    });

  const missing = entry.faltan.map(signalPath);
  const probable = entry.probables_no_declaradas.map(signalPath);
  const undetermined = entry.indeterminados_sin_comodin.map(indeterminate);
  const unused = entry.sin_uso.map(signalPath);
  const nonexistent = entry.inexistentes.map(signalPath);
  const units = entry.unidades_incompatibles.map(signalPath);
  const structural = entry.estructurales.map((s) =>
    t("systems.hooks.structuralItem", { key: s.clave, lines: s.lineas.length ? s.lineas.join(", ") : t("systems.common.none") }),
  );
  const everythingCovered =
    missing.length + probable.length + undetermined.length + unused.length + nonexistent.length + units.length + structural.length === 0;

  return (
    <li
      style={{
        listStyle: "none",
        padding: 12,
        borderRadius: 12,
        border: "1px solid var(--sys-line, #2A3442)",
        background: "var(--surface-2)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        minWidth: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600, color: "var(--ink-primary)" }}>{entry.hook}</span>
        <StatusChip tone={visual.tone} icon={visual.icon} label={label} />
      </div>
      {entry.mensaje ? <p style={HINT}>{entry.mensaje}</p> : null}
      <SignalList title={t("systems.hooks.missing", { n: missing.length + probable.length })} items={[...missing, ...probable]} />
      <SignalList title={t("systems.hooks.undetermined", { n: undetermined.length })} items={undetermined} />
      <SignalList title={t("systems.hooks.structural", { n: structural.length })} items={structural} />
      <SignalList title={t("systems.hooks.unused", { n: unused.length })} items={unused} />
      <SignalList title={t("systems.hooks.nonexistent", { n: nonexistent.length })} items={nonexistent} />
      <SignalList title={t("systems.hooks.units", { n: units.length })} items={units} />
      {everythingCovered && (entry.estado === "completo" || entry.estado === "incompleto") ? (
        <p style={HINT}>{t("systems.hooks.nothingMissing")}</p>
      ) : null}
    </li>
  );
}

/** Estado de los contratos de los hooks, de sólo lectura. */
export function HookContractsStatus({ hooks }: HookContractsStatusProps) {
  const t = useT();
  return (
    <SysCard>
      <section aria-label={t("systems.hooks.title")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" }}>
          {t("systems.hooks.title")}
        </h3>
        <p style={HINT}>{t("systems.hooks.intro")}</p>
        {hooks.length === 0 ? (
          <p style={HINT}>{t("systems.hooks.empty")}</p>
        ) : (
          <ul
            style={{
              margin: 0,
              padding: 0,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
              gap: 12,
            }}
          >
            {hooks.map((h) => (
              <HookCard key={h.hook} entry={h} />
            ))}
          </ul>
        )}
      </section>
    </SysCard>
  );
}
