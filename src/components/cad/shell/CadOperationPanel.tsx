"use client";

// CadOperationPanel (CV-1; CV-0-CONTRATO-VISUAL §3.6/§3.7) — panel derecho acoplado.
//   · Con una herramienta activa: «Propiedades de <paso>» con cabecera (icono · nombre · cerrar
//     sin guardar), el cuerpo (el `ParamPanel` de siempre o el panel propio que registre el tipo
//     de paso en `stepKinds`) y el pie Cancelar / Aceptar. Cancelar deja el diseño como estaba;
//     Aceptar es una sola entrada de deshacer (`lib/cadTool`).
//   · Sin herramienta: «Selección» (la cara elegida en el visor, si la hay) y los parámetros.

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MONO, focusRing, iconButton, primaryButton, secondaryButton } from "./shellUi";

export interface CadOperationPanelProps {
  tool: { name: string; icon: string } | null;
  onAccept: () => void;
  onCancel: () => void;
  acceptDisabled?: boolean;
  /** Información de la cara elegida (sin herramienta). */
  selection?: { title: string; rows: Array<[string, string]> } | null;
  notice?: ReactNode;
  children?: ReactNode;
  overlay?: boolean;
}

export function CadOperationPanel({ tool, onAccept, onCancel, acceptDisabled, selection, notice, children, overlay }: CadOperationPanelProps) {
  const t = useT();
  return (
    <aside
      aria-label={tool ? t("cad.shell.panel.propertiesOf", { name: tool.name }) : t("cad.shell.panel.selection")}
      className="flex min-h-0 flex-col"
      style={{
        flex: "1 1 280px",
        maxWidth: 340,
        minWidth: 260,
        background: "var(--surface-1)",
        borderLeft: "1px solid var(--border)",
        ...(overlay ? { position: "absolute", right: 0, top: 0, bottom: 0, zIndex: 30, width: 320, boxShadow: "var(--cad-shadow-float)" } : {}),
      }}
    >
      <div className="flex shrink-0 items-center" style={{ height: 36, padding: tool ? "0 8px 0 14px" : "0 14px", gap: 8, borderBottom: "1px solid var(--border)" }}>
        {tool ? <CadIcon name={tool.icon} style={{ color: "var(--electric-bright)" }} /> : null}
        <span className="min-w-0 flex-1 truncate" style={{ fontSize: "12px", fontWeight: 600, color: "var(--ink-primary)" }}>
          {tool ? tool.name : t("cad.shell.panel.selection")}
        </span>
        {tool ? (
          <button type="button" onClick={onCancel} aria-label={t("cad.shell.panel.close")} title={t("cad.shell.panel.close")} className={`hover:bg-[var(--surface-3)] ${focusRing}`} style={{ ...iconButton, width: 26, height: 26 }}>
            <CadIcon name="cancel" />
          </button>
        ) : null}
      </div>
      {notice ? <div className="shrink-0" style={{ padding: "8px 14px 0" }}>{notice}</div> : null}
      {!tool && selection ? (
        <div className="flex shrink-0 flex-col" style={{ padding: 14, gap: 10, borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink-primary)" }}>{selection.title}</div>
          <dl className="grid" style={{ gridTemplateColumns: "96px 1fr", gap: "8px 10px", fontSize: "12px", margin: 0 }}>
            {selection.rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt style={{ color: "var(--ink-dim)" }}>{k}</dt>
                <dd className="truncate" style={{ margin: 0, fontFamily: MONO, color: "var(--ink-muted)" }}>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      {tool ? (
        <div className="flex shrink-0" style={{ padding: "12px 14px", gap: 8, borderTop: "1px solid var(--border)" }}>
          <button type="button" onClick={onCancel} className={focusRing} style={{ ...secondaryButton(), height: 34, flex: 1 }}>
            {t("cad.shell.panel.cancel")}
          </button>
          <button type="button" onClick={onAccept} disabled={acceptDisabled} className={focusRing} style={{ ...primaryButton(acceptDisabled), height: 34, flex: 1 }}>
            {t("cad.shell.panel.accept")}
          </button>
        </div>
      ) : null}
    </aside>
  );
}
