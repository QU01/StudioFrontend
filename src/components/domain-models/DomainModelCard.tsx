"use client";

// DomainModelCard (02-UI-SPEC §Screens 1 "Populated"). Anatomía post-auditoría de
// DesignerCard: card --surface-2, borde hairline, hover translateY(-2px) +
// --shadow-elevated. Glyph tile Atom en magenta-12% bg (#E23EC0 SOLO en el tile —
// magenta estrechamente des-reservado por el UI-SPEC). Tipografía por tokens
// Tailwind (--text-*), NUNCA px inline (lección 2 de la auditoría de Fase 1).

import { useState } from "react";
import { MoreVertical, Atom } from "lucide-react";
import { toast } from "sonner";
import { removeDomainModel, type DomainModelGroup } from "@/lib/domainModels";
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

function latestVersion(m: DomainModelGroup): string {
  const versions = m.versions ?? [];
  if (versions.length === 0) return "—";
  return versions[versions.length - 1]?.version ?? "—";
}

export function DomainModelCard({ model, onOpen, onChanged }: DomainModelCardProps) {
  const [hover, setHover] = useState(false);
  const [openHover, setOpenHover] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const versionCount = model.versions?.length ?? 0;
  const chip = `${model.name}@${latestVersion(model)}`;

  async function handleDelete() {
    setDeleting(true);
    try {
      await removeDomainModel(model.name);
      toast.success(`Modelo de Dominio eliminado: ${model.name}`);
      setConfirmDelete(false);
      onChanged?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo eliminar el Modelo de Dominio.",
      );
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
              aria-label="Acciones del Modelo de Dominio"
            >
              <MoreVertical size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onOpen?.(model)}>Abrir</DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                // Diferir al siguiente tick: el menú devuelve el foco al trigger al
                // cerrarse y cerraría el Dialog en el mismo ciclo (race menú→diálogo).
                onClick={() => {
                  setTimeout(() => setConfirmDelete(true), 0);
                }}
              >
                Eliminar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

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
              {versionCount === 1 ? "versión" : "versiones"}
            </span>
          </div>

          <div
            className="flex flex-col items-end gap-0.5 text-right text-[length:var(--text-xs)]"
            style={{ fontFamily: "var(--quasar-font-mono)" }}
          >
            <span style={{ color: "var(--ink-muted)" }}>{model.dominio}</span>
            <span style={{ color: "var(--ink-dim)" }}>dominio</span>
          </div>
        </div>
      </div>

      <div className="mx-6 h-px" style={{ background: "rgba(255,255,255,0.05)" }} />

      {/* Acción de lista: outline que se rellena eléctrico en hover (60/30/10, sin
          glow a densidad de lista). "Abrir" lleva al detalle (versiones + editor). */}
      <div className="p-6 pt-4">
        <button
          onClick={() => onOpen?.(model)}
          onMouseEnter={() => setOpenHover(true)}
          onMouseLeave={() => setOpenHover(false)}
          className="w-full py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
          style={{
            background: openHover ? "var(--electric)" : "transparent",
            color: openHover ? "var(--surface-0)" : "var(--electric)",
            border: "1px solid rgba(58,160,255,0.45)",
          }}
        >
          Abrir
        </button>
      </div>

      {/* Diálogo destructivo — copy EXACTO del UI-SPEC + botón verbo+sustantivo. */}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent
          className="max-w-md"
          style={{ background: "var(--surface-2)", color: "var(--ink-primary)" }}
        >
          <DialogHeader>
            <DialogTitle
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
            >
              Eliminar Modelo de Dominio
            </DialogTitle>
            <DialogDescription
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              Esto elimina &apos;{model.name}&apos; y sus {versionCount}{" "}
              {versionCount === 1 ? "versión" : "versiones"} del registro local. Los
              Diseñadores que lo referencian por nombre@versión dejarán de resolverlo y
              sus corridas fallarán con error explícito. Esta acción no se puede deshacer.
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
              {deleting ? "Eliminando…" : "Eliminar Modelo de Dominio"}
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
              Cancelar
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
