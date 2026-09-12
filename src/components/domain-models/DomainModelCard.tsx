"use client";

// DomainModelCard (02-UI-SPEC §Screens 1 "Populated"). Anatomía post-auditoría de
// DesignerCard: card --surface-2, borde hairline, hover translateY(-2px) +
// --shadow-elevated. Glyph tile Atom en magenta-12% bg (#E23EC0 SOLO en el tile —
// magenta estrechamente des-reservado por el UI-SPEC). Tipografía por tokens
// Tailwind (--text-*), NUNCA px inline (lección 2 de la auditoría de Fase 1).
//
// Copy vía useT() (D-i18n). El footer expone dos acciones: "Open" (outline que se
// rellena eléctrico en hover) y "Delete" (ghost) — el camino destructivo deja de
// esconderse únicamente tras el menú de overflow, que se conserva por paridad.
//
// Procedencia Phy (08-28, UI-SPEC §S4.2 / D-135, D-145): si la última versión
// declara `phy_adapter` (marcador que 08-29 escribe en `metadatos` y que el
// índice proyecta), la card lo dice — Badge dim "Modelo Phy · {nombre}", el
// texto "su física vive en el CLI portado — se invoca, no se edita" y el enlace
// ghost "Abrir en Phy Models" (D-111: dos entradas con roles distintos).

import { useState } from "react";
import { MoreVertical, Atom, Trash2, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { removeDomainModel, type DomainModelGroup } from "@/lib/domainModels";
import { DomainModelApiError } from "@/lib/domainModelErrors";
import { useT } from "@/lib/i18n";
import { openPhyModel } from "@/stores/phyNavigation";
import { Badge } from "@/components/phy/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

interface DomainModelCardProps {
  model: DomainModelGroup;
  onOpen?: (model: DomainModelGroup) => void;
  /** Refresca la lista tras eliminar (el disco es la verdad, D-30). */
  onChanged?: () => void;
}

function latestEntry(m: DomainModelGroup) {
  const versions = m.versions ?? [];
  return versions.length > 0 ? versions[versions.length - 1] : undefined;
}

/** Hash truncado a 12 chars — el completo va en el `title`. */
function truncateHash(sha: string | undefined): string {
  if (!sha) return "—";
  return sha.length > 12 ? sha.slice(0, 12) : sha;
}

export function DomainModelCard({ model, onOpen, onChanged }: DomainModelCardProps) {
  const t = useT();
  const [hover, setHover] = useState(false);
  const [openHover, setOpenHover] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const versionCount = model.versions?.length ?? 0;
  const latest = latestEntry(model);
  const chip = `${model.name}@${latest?.version ?? "—"}`;
  // Procedencia Phy: el marcador viene del índice (proyectado desde metadatos).
  const phyAdapter = latest?.phy_adapter ?? null;
  const phyName = latest?.phy_model_name ?? phyAdapter;
  // Plural por claves separadas, nunca por concatenación de cadenas.
  const versionWord = t(
    versionCount === 1 ? "domainModels.card.versionOne" : "domainModels.card.versionOther",
  );

  async function handleDelete() {
    setDeleting(true);
    try {
      await removeDomainModel(model.name);
      toast.success(t("domainModels.card.deleted", { name: model.name }));
      setConfirmDelete(false);
      onChanged?.();
    } catch (err) {
      const code =
        err instanceof DomainModelApiError ? err.code : "deleteFailed";
      const detail = err instanceof DomainModelApiError ? err.detail : "";
      toast.error(t(`domainModels.errors.${code}`), {
        description: detail || undefined,
      });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="flex flex-col rounded-xl overflow-hidden transition-all duration-300"
      style={{
        background: "var(--surface-2)",
        border: `1px solid ${hover ? "rgba(226,62,192,0.30)" : "rgba(255,255,255,0.06)"}`,
        boxShadow: hover ? "var(--shadow-elevated)" : "0 1px 3px rgba(0,0,0,0.4)",
        transform: hover ? "translateY(-2px)" : "translateY(0)",
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div className="flex flex-col flex-1 p-6 gap-3">
        {/* Glyph tile Atom (magenta 12% — el ÚNICO uso de magenta de la pantalla) */}
        <div className="flex items-start gap-3">
          <div
            className="w-12 h-12 rounded-lg flex items-center justify-center shrink-0"
            style={{
              background: "color-mix(in srgb, #E23EC0 12%, var(--surface-3))",
              border: "1px solid rgba(226,62,192,0.25)",
              color: "#E23EC0",
            }}
            aria-hidden
          >
            <Atom size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              className="truncate text-[length:var(--text-lg)] font-semibold leading-tight"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
              title={model.name}
            >
              {model.name}
            </h2>
            <span
              className="inline-block mt-1.5 truncate max-w-full text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-muted)" }}
              title={chip}
            >
              {chip}
            </span>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex-shrink-0 rounded-md p-1 transition-colors"
              style={{ color: "var(--ink-dim)" }}
              aria-label={t("domainModels.card.actionsLabel")}
            >
              <MoreVertical size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onOpen?.(model)}>
                {t("domainModels.card.open")}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                // Diferir al siguiente tick: el menú devuelve el foco al trigger al
                // cerrarse y cerraría el Dialog en el mismo ciclo (race menú→diálogo).
                onClick={() => {
                  setTimeout(() => setConfirmDelete(true), 0);
                }}
              >
                {t("common.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Procedencia Phy (S4.2): se declara, no se esconde. */}
        {phyAdapter ? (
          <div className="flex flex-col items-start gap-1.5">
            <Badge tone="dim">{t("domainModels.phy.badge", { name: phyName ?? phyAdapter })}</Badge>
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("domainModels.phy.invoked")}
            </span>
          </div>
        ) : null}

        {/* Métrica destacada: nº de versiones como numeral mono grande + dominio. */}
        <div className="flex items-end justify-between gap-3 mt-auto pt-1">
          <div className="flex flex-col">
            <span
              className="text-[length:var(--text-xl)] font-semibold leading-none"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-primary)" }}
            >
              {versionCount}
            </span>
            <span
              className="mt-1 text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {versionWord}
            </span>
          </div>

          <div
            className="flex flex-col items-end gap-0.5 text-right text-[length:var(--text-xs)]"
            style={{ fontFamily: "var(--quasar-font-mono)" }}
          >
            <span style={{ color: "var(--ink-muted)" }}>{model.dominio}</span>
            <span style={{ color: "var(--ink-dim)" }}>{t("domainModels.card.domain")}</span>
          </div>
        </div>

        {/* Fila de metadatos de la última versión: hash truncado + dm_schema_version.
            Es lo que permite distinguir dos cards sin abrirlas. */}
        <div
          className="flex items-center justify-between gap-3 pt-2 text-[length:var(--text-xs)]"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            color: "var(--ink-dim)",
            borderTop: "1px solid rgba(255,255,255,0.05)",
          }}
        >
          <span className="truncate" title={latest?.sha256 ?? undefined}>
            {t("domainModels.card.hash")} {truncateHash(latest?.sha256)}
          </span>
          {latest?.dm_schema_version ? (
            <span className="shrink-0">
              {t("domainModels.card.schema")} {latest.dm_schema_version}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mx-6 h-px" style={{ background: "rgba(255,255,255,0.05)" }} />

      {/* Footer de dos acciones: "Open" outline que se rellena eléctrico en hover
          (60/30/10, sin glow a densidad de lista) + "Delete" ghost. */}
      <div className="p-6 pt-4 flex items-center gap-2">
        <button
          onClick={() => onOpen?.(model)}
          onMouseEnter={() => setOpenHover(true)}
          onMouseLeave={() => setOpenHover(false)}
          className="flex-1 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
          style={{
            background: openHover ? "var(--electric)" : "transparent",
            color: openHover ? "var(--surface-0)" : "var(--electric)",
            border: "1px solid rgba(58,160,255,0.45)",
          }}
        >
          {t("domainModels.card.open")}
        </button>
        <button
          onClick={() => setConfirmDelete(true)}
          aria-label={t("domainModels.card.deleteTitle")}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
          style={{
            background: "transparent",
            color: "var(--ink-dim)",
            border: "1px solid transparent",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = "var(--error)";
            e.currentTarget.style.background = "var(--surface-3)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = "var(--ink-dim)";
            e.currentTarget.style.background = "transparent";
          }}
        >
          <Trash2 size={14} />
          {t("common.delete")}
        </button>
        {phyAdapter ? (
          <button
            type="button"
            onClick={() => openPhyModel(phyAdapter)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
            style={{
              background: "transparent",
              color: "var(--ink-muted)",
              border: "1px solid var(--surface-3)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = "var(--ink-primary)";
              e.currentTarget.style.background = "var(--surface-3)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = "var(--ink-muted)";
              e.currentTarget.style.background = "transparent";
            }}
          >
            <ExternalLink size={14} />
            {t("domainModels.phy.open")}
          </button>
        ) : null}
      </div>

      {/* Diálogo destructivo — significado EXACTO del UI-SPEC + botón verbo+sustantivo. */}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent
          className="max-w-md"
          style={{ background: "var(--surface-2)", color: "var(--ink-primary)" }}
        >
          <DialogHeader>
            <DialogTitle
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
            >
              {t("domainModels.card.deleteTitle")}
            </DialogTitle>
            <DialogDescription
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t(
                versionCount === 1
                  ? "domainModels.card.deleteBodyOne"
                  : "domainModels.card.deleteBodyOther",
                { name: model.name, count: versionCount },
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-end gap-2 mt-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all disabled:opacity-50"
              style={{ background: "var(--error)", color: "var(--surface-0)" }}
            >
              {deleting
                ? t("domainModels.card.deleting")
                : t("domainModels.card.deleteConfirm")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
              style={{
                background: "transparent",
                color: "var(--ink-muted)",
                border: "1px solid var(--surface-3)",
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
