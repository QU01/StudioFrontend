"use client";

// Selector de dashboard publicado (10-10): lista `GET published-dashboards/` del
// propio autor (sólo los no privados: el servidor rechaza el resto al publicar) y
// devuelve los attrs del nodo `dashboardEmbed`. Sin dashboards publicados, manda
// al Dashboard Builder vía `agentSwitchView("dashboard-builder")` (el mismo evento
// que usa QUO; page.tsx lo escucha).

import { useEffect, useState } from "react";
import { ExternalLink, LayoutDashboard, Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthContext";
import { agentSwitchView } from "@/lib/agent-events";
import { PUBLIC_SITE_BASE } from "@/lib/auth";
import { listPublishedDashboards, publicDashboardUrl, type PublishedDashboardSummary } from "@/lib/publishing";
import type { DashboardEmbedDisplay } from "../extensions";
import { PickerShell, pickerBtnGhost, pickerBtnPrimary } from "./PickerShell";

export interface DashboardPickerValue {
  published_dashboard_id: number;
  slug: string;
  username: string;
  title: string;
  display: DashboardEmbedDisplay;
}

export interface DashboardPickerModalProps {
  isOpen: boolean;
  /** Modo edición: id y modo de presentación actuales. */
  initial?: { published_dashboard_id: number | null; display: DashboardEmbedDisplay } | null;
  onClose: () => void;
  onConfirm: (value: DashboardPickerValue) => void;
}

export function DashboardPickerModal({ isOpen, initial, onClose, onConfirm }: DashboardPickerModalProps) {
  if (!isOpen) return null;
  return <DashboardPickerBody initial={initial ?? null} onClose={onClose} onConfirm={onConfirm} />;
}

function DashboardPickerBody({
  initial,
  onClose,
  onConfirm,
}: {
  initial: DashboardPickerModalProps["initial"];
  onClose: () => void;
  onConfirm: (v: DashboardPickerValue) => void;
}) {
  const { user } = useAuth();
  const [items, setItems] = useState<PublishedDashboardSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(initial?.published_dashboard_id ?? null);
  const [display, setDisplay] = useState<DashboardEmbedDisplay>(initial?.display ?? "full");

  useEffect(() => {
    let cancelled = false;
    listPublishedDashboards()
      .then((list) => {
        if (!cancelled) setItems(list.filter((d) => d.visibility !== "private"));
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = items?.find((d) => d.id === selectedId) ?? null;
  const username = user?.username ?? "";

  const confirm = () => {
    if (!selected) return;
    onConfirm({ published_dashboard_id: selected.id, slug: selected.slug, username, title: selected.title, display });
  };

  const goToBuilder = () => {
    onClose();
    agentSwitchView("dashboard-builder");
  };

  return (
    <PickerShell
      isOpen
      onClose={onClose}
      icon={<LayoutDashboard size={18} />}
      heading={initial ? "Elegir dashboard" : "Insertar dashboard"}
      hint="Sólo tus dashboards publicados (públicos o con enlace). El artículo los incrusta ya congelados."
      footer={
        <>
          <div className="flex items-center gap-1 mr-auto text-[12px] text-white/60">
            <span className="mr-1">Presentación</span>
            {(["full", "compact"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDisplay(d)}
                className={`px-2.5 py-1 rounded-md border text-[12px] ${display === d ? "border-[#00f0ff]/60 bg-[#00f0ff]/10 text-white" : "border-white/10 text-white/50 hover:text-white"}`}
              >
                {d === "full" ? "Completa" : "Compacta"}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} className={pickerBtnGhost}>
            Cancelar
          </button>
          <button type="button" onClick={confirm} disabled={!selected} className={pickerBtnPrimary}>
            {initial ? "Aplicar" : "Insertar"}
          </button>
        </>
      }
    >
      <div className="p-4">
        {items === null ? (
          <div className="flex items-center justify-center py-10 text-white/30 text-sm gap-2">
            <Loader2 size={14} className="animate-spin" />
            Cargando dashboards publicados…
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <LayoutDashboard size={28} className="text-white/20" />
            <div className="text-sm text-white/70">Aún no tienes dashboards publicados.</div>
            <div className="text-[12px] text-white/40">Publica un dashboard desde el Dashboard Builder y vuelve aquí para incrustarlo.</div>
            <button type="button" onClick={goToBuilder} className={pickerBtnPrimary}>
              Ir al Dashboard Builder
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-2" role="listbox" aria-label="Dashboards publicados">
            {items.map((d) => {
              const active = d.id === selectedId;
              const url = username ? publicDashboardUrl(PUBLIC_SITE_BASE, username, d.slug) : null;
              return (
                <li key={d.id}>
                  <div
                    role="option"
                    aria-selected={active}
                    tabIndex={0}
                    onClick={() => setSelectedId(d.id)}
                    onDoubleClick={() => {
                      setSelectedId(d.id);
                      onConfirm({ published_dashboard_id: d.id, slug: d.slug, username, title: d.title, display });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(d.id);
                      }
                    }}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
                      active ? "border-[#00f0ff]/60 bg-[#00f0ff]/10" : "border-white/10 hover:border-white/25 hover:bg-white/[0.03]"
                    }`}
                  >
                    <LayoutDashboard size={16} className={active ? "text-[#00f0ff]" : "text-white/40"} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white/90 truncate">{d.title}</div>
                      <div className="text-[11px] font-mono text-white/40 truncate">
                        /{d.slug} · v{d.version} · {d.visibility === "unlisted" ? "con enlace" : "pública"}
                        {d.summary ? ` · ${d.summary}` : ""}
                      </div>
                    </div>
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-white/40 hover:text-white shrink-0"
                        title="Abrir el dashboard publicado"
                        aria-label="Abrir el dashboard publicado"
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PickerShell>
  );
}
