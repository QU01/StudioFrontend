"use client";

// Prevuelo de campaña (fase 24, SYS-61, D-489) en el paso de revisión del asistente de un punto y del
// asistente multipunto.
//
// - Carga `getCampaignPreflight` (impact con `campana=true`, sin elemento) cuando la revisión está a la vista
//   (`active`) y lo lee con `unreadablePreflight`. Mientras carga, una línea de esqueleto; si no se puede cargar
//   o leer, un aviso neutro de que la explicación no está disponible, con «Reintentar». Nunca bloquea ni oculta
//   los controles de lanzamiento: el bloque sólo informa y no cambia nada de lo que se lanza (T-24-57).
// - Listo: tres listas con su cuenta, «Sigue vigente», «Hay que repetir» y «Necesita revisión humana», cada
//   entrada con lo que es y el motivo del servidor como texto. Con modos (D-477, D-478, D-480), una tabla por
//   modo con la decisión (heredar, reintentar, ejecutar), el motivo y una marca visible cuando se hereda un
//   incumplimiento confirmado. Debajo, los bloqueos de la herencia con el texto de su regla (`ruleCopyKey`) o
//   el mensaje del servidor, y las notas del servidor (p. ej. que el prevuelo no compara la petición).
// - Plegable y abierto por defecto. Todo texto del servidor se pinta como texto de React (T-24-58).

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, CircleAlert } from "lucide-react";
import { useT } from "@/lib/i18n";
import { getCampaignPreflight } from "@/lib/systems";
import { ruleCopyKey, unreadablePreflight } from "@/lib/systemsModel";
import type { ImpactPreflight } from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { FOCUS_RING, SysButton, TONES } from "./ui";

type Translate = ReturnType<typeof useT>;
type Entry = Record<string, unknown>;

const MONO = "var(--quasar-font-mono)";
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" };
const H4: CSSProperties = { margin: 0, fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };

export interface CampaignPreflightProps {
  name: string;
  version: string;
  /** Sólo carga cuando la revisión está a la vista. */
  active: boolean;
}

type PreflightLoad = { status: "loading" } | { status: "unavailable" } | { status: "ready"; data: ImpactPreflight };

async function fetchPreflight(name: string, version: string): Promise<Exclude<PreflightLoad, { status: "loading" }>> {
  try {
    const data = await getCampaignPreflight(name, version);
    if (!data || unreadablePreflight(data) !== null) return { status: "unavailable" };
    return { status: "ready", data };
  } catch {
    return { status: "unavailable" };
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

function rec(v: unknown): Entry | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Entry) : null;
}

function copyOr(t: Translate, key: string, raw: string): string {
  const text = t(key);
  return text === key ? raw : text;
}

/**
 * Motivo de una entrada. Un `motivo` que es un código de regla conocido sale con su texto; uno que es frase
 * del servidor sale tal cual; un código que el cliente no conoce cede al `mensaje` del servidor (los modos
 * traen los dos) y, si no hay, al texto de la `regla` o al propio código.
 */
function reasonOf(t: Translate, e: Entry): string {
  const motivo = str(e.motivo);
  const fromMotivo = ruleCopyKey(motivo);
  if (fromMotivo) return t(fromMotivo);
  if (motivo && !/^[a-z0-9_]+$/.test(motivo)) return motivo;
  const mensaje = str(e.mensaje);
  if (mensaje) return mensaje;
  const fromRegla = ruleCopyKey(str(e.regla));
  if (fromRegla) return t(fromRegla);
  return motivo ?? str(e.regla) ?? t("systems.common.none");
}

/** Lo que es una entrada: su tipo y el id que traiga (campaña, modo u objetivo). */
function whatOf(t: Translate, e: Entry): string {
  const tipo = str(e.tipo) ?? "";
  const kind = tipo ? copyOr(t, `systems.preflight.kind.${tipo}`, tipo) : "";
  const id = str(e.campaign_id) ?? str(e.mode_id) ?? str(e.objetivo_id) ?? str(e.group_id);
  if (!id && tipo === "campana" && Array.isArray(e.calculos)) return t("systems.preflight.fullCampaign", { n: e.calculos.length });
  const parts = [kind, id].filter(Boolean).join(" ");
  const extras: string[] = [];
  const origen = str(e.version_origen);
  if (origen && e.heredada !== false) extras.push(t("systems.preflight.inheritedFrom", { version: origen }));
  const veredicto = str(e.veredicto);
  if (veredicto) extras.push(t("systems.preflight.verdict", { verdict: copyOr(t, `systems.multipoint.verdict.${veredicto}`, veredicto) }));
  return extras.length ? `${parts} · ${extras.join(" · ")}` : parts;
}

function originText(v: unknown): string | null {
  const s = str(v);
  if (s) return s;
  const o = rec(v);
  if (!o) return null;
  const cid = str(o.campaign_id) ?? str(o.multipoint_id);
  const baseline = rec(o.baseline);
  const version = str(o.version) ?? str(o.version_origen) ?? (baseline ? str(baseline.version) : null);
  return [cid, version].filter(Boolean).join(" · ") || null;
}

function EntryList({ title, entries }: { title: string; entries: Entry[] }) {
  const t = useT();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <h4 style={H4}>{title}</h4>
      {entries.length === 0 ? (
        <p style={HINT}>{t("systems.preflight.emptyList")}</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
          {entries.map((e, i) => (
            <li key={i} style={{ fontSize: 12, lineHeight: 1.45, color: "var(--ink-primary)", wordBreak: "break-word" }}>
              <span style={{ fontWeight: 600 }}>{whatOf(t, e)}</span>
              <span style={{ color: "var(--ink-muted)" }}>{` — ${reasonOf(t, e)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ModesTable({ modes }: { modes: Entry[] }) {
  const t = useT();
  const cell: CSSProperties = { padding: "6px 8px", textAlign: "left", verticalAlign: "top", borderTop: "1px solid var(--sys-line, #2A3442)" };
  if (modes.length === 0) return <p style={HINT}>{t("systems.preflight.modesEmpty")}</p>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, lineHeight: 1.45, color: "var(--ink-primary)" }}>
        <caption className="sr-only">{t("systems.preflight.modesCaption")}</caption>
        <thead>
          <tr style={{ color: "var(--ink-muted)" }}>
            <th scope="col" style={{ ...cell, borderTop: "none" }}>{t("systems.preflight.cols.mode")}</th>
            <th scope="col" style={{ ...cell, borderTop: "none" }}>{t("systems.preflight.cols.decision")}</th>
            <th scope="col" style={{ ...cell, borderTop: "none" }}>{t("systems.preflight.cols.reason")}</th>
          </tr>
        </thead>
        <tbody>
          {modes.map((m, i) => {
            const id = str(m.mode_id) ?? "";
            const nombre = str(m.nombre);
            const decision = str(m.decision) ?? "";
            const failed = Array.isArray(m.requisitos_incumplidos) ? m.requisitos_incumplidos.filter((x): x is string => typeof x === "string") : [];
            const origin = originText(m.origen);
            return (
              <tr key={`${id}\u0000${i}`}>
                <th scope="row" style={{ ...cell, fontWeight: 600 }}>
                  <span style={{ fontFamily: MONO }}>{id}</span>
                  {nombre ? <span style={{ fontWeight: 400, color: "var(--ink-muted)" }}>{` · ${nombre}`}</span> : null}
                </th>
                <td style={cell}>{decision ? copyOr(t, `systems.multipoint.actions.${decision}`, decision) : t("systems.common.none")}</td>
                <td style={{ ...cell, wordBreak: "break-word" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span>{reasonOf(t, m)}</span>
                    {origin ? <span style={{ color: "var(--ink-muted)" }}>{t("systems.preflight.origin", { origin })}</span> : null}
                    {m.hereda_no_cumple === true ? (
                      <span
                        style={{
                          alignSelf: "flex-start",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "0 8px",
                          borderRadius: 999,
                          fontWeight: 600,
                          color: TONES.error.text,
                          background: TONES.error.chipBg,
                        }}
                      >
                        <CircleAlert size={12} aria-hidden />
                        {t("systems.preflight.inheritsNonCompliance")}
                      </span>
                    ) : null}
                    {failed.length ? (
                      <span style={{ color: TONES.error.text }}>{t("systems.preflight.failedRequirements", { list: failed.join(", ") })}</span>
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function blockerSource(t: Translate, b: Entry): string {
  const origen = str(b.origen) ?? "";
  const id = str(b.mode_id) ?? str(b.campaign_id) ?? str(b.multipoint_id) ?? "";
  const version = str(b.version_origen) ?? "";
  if (origen === "herencia") return t("systems.preflight.blockerSource.herencia", { id, version });
  if (origen === "modo") return t("systems.preflight.blockerSource.modo", { id });
  return t("systems.preflight.blockerSource.eleccion", { id });
}

function blockerReason(t: Translate, b: Entry): string {
  const key = ruleCopyKey(str(b.regla));
  if (key) return t(key);
  return str(b.mensaje) ?? str(b.regla) ?? t("systems.common.none");
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <section
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: 12,
        borderRadius: 12,
        border: "1px solid var(--sys-line, #2A3442)",
        background: "var(--surface-1, #0D1219)",
      }}
    >
      {children}
    </section>
  );
}

/** Bloque del prevuelo para los dos asistentes de lanzamiento. Sólo informa. */
export function CampaignPreflight({ name, version, active }: CampaignPreflightProps) {
  const t = useT();
  const [load, setLoad] = useState<PreflightLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState(true);

  // El «loading» lo ponen el montaje y «Reintentar», no el efecto.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      const next = await fetchPreflight(name, version);
      if (!cancelled) setLoad(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, active, tick]);

  if (!active) return null;

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };

  const heading = (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
      className={FOCUS_RING}
      title={open ? t("systems.preflight.hide") : t("systems.preflight.show")}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        alignSelf: "flex-start",
        padding: 0,
        border: "none",
        background: "transparent",
        color: "var(--ink-primary)",
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1.4,
        cursor: "pointer",
        borderRadius: 6,
      }}
    >
      {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
      {t("systems.preflight.title")}
    </button>
  );

  if (!open) return <Frame>{heading}</Frame>;

  if (load.status === "loading") {
    return (
      <Frame>
        {heading}
        <div aria-busy>
          <span className="sr-only">{t("systems.preflight.loading")}</span>
          <Skeleton style={{ height: 16, borderRadius: 6 }} />
        </div>
      </Frame>
    );
  }

  if (load.status === "unavailable") {
    return (
      <Frame>
        {heading}
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={HINT}>{t("systems.preflight.unavailable")}</span>
          <SysButton variant="ghost" size="compact" onClick={retry}>
            {t("systems.common.retry")}
          </SysButton>
        </div>
      </Frame>
    );
  }

  const p = load.data;
  return (
    <Frame>
      {heading}
      <p style={HINT}>{t("systems.preflight.intro")}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
        <EntryList title={t("systems.preflight.stillValid", { n: p.vigentes.length })} entries={p.vigentes} />
        <EntryList title={t("systems.preflight.toRepeat", { n: p.repetir.length })} entries={p.repetir} />
        <EntryList title={t("systems.preflight.humanReview", { n: p.revision_humana.length })} entries={p.revision_humana} />
      </div>
      {p.modos !== null ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h4 style={H4}>{t("systems.preflight.modesTitle")}</h4>
          <ModesTable modes={p.modos} />
        </div>
      ) : null}
      {p.bloqueos.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h4 style={H4}>{t("systems.preflight.blockersTitle", { n: p.bloqueos.length })}</h4>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.45, color: "var(--ink-primary)" }}>
            {p.bloqueos.map((b, i) => (
              <li key={i} style={{ wordBreak: "break-word" }}>
                {t("systems.preflight.blockerItem", { source: blockerSource(t, b), reason: blockerReason(t, b) })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {p.notas.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h4 style={H4}>{t("systems.preflight.notesTitle")}</h4>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" }}>
            {p.notas.map((n, i) => (
              <li key={i} style={{ wordBreak: "break-word" }}>
                {n}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Frame>
  );
}
