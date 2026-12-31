// Piezas visuales de la interfaz manual del MDAO (diseño aprobado 2026-12-23): tarjetas, botones, campos y avisos.

import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";

export const LINE = "1px solid rgba(255,255,255,0.09)";
export const SANS = "var(--quasar-font-sans)";
export const MONO = "var(--quasar-font-mono)";
export const body: CSSProperties = { fontFamily: SANS, fontSize: "14px", lineHeight: "21px", color: "var(--ink-muted)" };
export const small: CSSProperties = { fontFamily: SANS, fontSize: "13px", lineHeight: "19px", color: "#94A6B1" };
export const strong: CSSProperties = { fontFamily: SANS, fontSize: "14px", lineHeight: "21px", fontWeight: 600, color: "var(--ink-primary)" };
export const figure: CSSProperties = { fontFamily: MONO, fontVariantNumeric: "tabular-nums", color: "var(--ink-primary)" };
export const input: CSSProperties = { width: "100%", minHeight: 40, padding: "0 12px", borderRadius: 8, border: "1px solid #3A4656", background: "var(--surface-0)", color: "var(--ink-primary)", fontFamily: MONO, fontSize: "14px" };
export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";
export const COLORS = { ok: "var(--success)", warn: "var(--warning)", stop: "var(--error)", idle: "#94A6B1", run: "var(--electric)" } as const;

export function Title({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 style={{ fontFamily: "var(--quasar-font-display)", fontSize: "22px", lineHeight: "30px", fontWeight: 600, color: "var(--ink-primary)" }}>{children}</h1>
      {hint ? <p style={{ ...body, maxWidth: "72ch" }}>{hint}</p> : null}
    </div>
  );
}

export function Card({ title, aside, tone, className = "", children }: { title?: ReactNode; aside?: ReactNode; tone?: "active"; className?: string; children: ReactNode }) {
  return (
    <section className={`flex min-w-0 flex-col gap-4 rounded-xl p-5 ${className}`} style={{ background: "var(--surface-1)", border: tone === "active" ? "1px solid var(--electric-dim)" : LINE }}>
      {title || aside ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 style={{ ...strong, fontSize: "16px", lineHeight: "24px" }}>{title}</h2>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Button({ main, danger, style, className = "", type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { main?: boolean; danger?: boolean }) {
  const look: CSSProperties = main
    ? { background: "var(--electric)", borderColor: "var(--electric)", color: "var(--surface-0)" }
    : { background: "var(--surface-2)", borderColor: danger ? "var(--error)" : "#3A4656", color: danger ? "#FF9B9B" : "var(--ink-primary)" };
  return <button type={type} className={`inline-flex items-center justify-center gap-2 rounded-lg border px-4 transition-[filter] hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS} ${className}`} style={{ minHeight: 40, fontFamily: SANS, fontSize: "14px", fontWeight: 600, ...look, ...style }} {...rest} />;
}

export function Field({ id, label, hint, grow = "1 1 200px", children }: { id: string; label: ReactNode; hint?: ReactNode; grow?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5" style={{ flex: grow }}>
      <label htmlFor={id} style={{ ...strong, fontWeight: 500 }}>{label}</label>
      {children}
      {hint ? <p style={small}>{hint}</p> : null}
    </div>
  );
}

/** Punto de estado: el texto de al lado lo dice; el color sólo acompaña. */
export function Dot({ color }: { color: string }) {
  return <span aria-hidden="true" className="inline-block shrink-0 rounded-full" style={{ width: 8, height: 8, background: color }} />;
}

export function Mark({ level }: { level: "ok" | "warn" | "stop" }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-full" style={{ width: 20, height: 20, fontSize: 12, fontWeight: 600, fontFamily: SANS, background: level === "stop" ? "transparent" : COLORS[level], color: level === "stop" ? COLORS.stop : "var(--surface-0)", border: `1.5px solid ${COLORS[level]}` }}>
      {level === "ok" ? "✓" : "!"}
    </span>
  );
}

export function Warning({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-lg px-4 py-3" style={{ background: "var(--warning-bg)", border: "1px solid var(--warning-border)", color: "var(--warning-ink)", fontFamily: SANS, fontSize: "14px", lineHeight: "21px" }}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="var(--warning)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="mt-px shrink-0"><path d="M10 3 18 17H2Z" /><path d="M10 8v4M10 14.5v.1" /></svg>
      <div className="flex min-w-0 flex-col gap-1">{title ? <p style={{ fontWeight: 600 }}>{title}</p> : null}<div>{children}</div></div>
    </div>
  );
}

export function Failure({ children }: { children: ReactNode }) {
  return <div role="alert" className="rounded-lg px-4 py-3" style={{ background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.40)", color: "#FF9B9B", fontFamily: SANS, fontSize: "14px", lineHeight: "21px", whiteSpace: "pre-wrap" }}>{children}</div>;
}

export function Table({ head, rows, min = 480 }: { head: ReactNode[]; rows: { key: string; cells: ReactNode[] }[]; min?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left" style={{ minWidth: min, borderCollapse: "separate", borderSpacing: 0, fontFamily: SANS, fontSize: "14px", color: "var(--ink-primary)" }}>
        <thead><tr>{head.map((h, i) => <th key={i} scope="col" className="pb-2.5 pr-3" style={{ ...small, fontWeight: 500 }}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              {r.cells.map((c, i) => (i === 0 ? <th key={i} scope="row" className="py-2.5 pr-3 align-middle" style={{ borderTop: LINE, fontWeight: 500 }}>{c}</th> : <td key={i} className="py-2.5 pr-3 align-middle" style={{ borderTop: LINE }}>{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Texto con **negrita**: así la frase entera se traduce de una pieza. */
export function Rich({ text }: { text: string }) {
  return <>{text.split("**").map((part, i) => (i % 2 ? <b key={i} style={{ color: "#69B9FF", fontWeight: 600 }}>{part}</b> : part))}</>;
}

export function Choice({ on, onClick, title, children }: { on: boolean; onClick?: () => void; title: ReactNode; children?: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`flex flex-col gap-1 rounded-lg px-4 py-3 text-left ${FOCUS}`} style={{ background: on ? "rgba(58,160,255,0.14)" : "var(--surface-2)", border: `1.5px solid ${on ? "var(--electric)" : "#3A4656"}`, cursor: onClick ? "pointer" : "default" }}>
      <span style={{ ...strong, fontSize: "15px" }}>{title}</span>
      {children ? <span style={body}>{children}</span> : null}
    </button>
  );
}
