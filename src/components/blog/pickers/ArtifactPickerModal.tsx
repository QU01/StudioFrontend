"use client";

// Selector de artefacto (10-10): pestañas datasets / pipelines / checkpoints /
// diseñadores con las listas del propio usuario (Django). Al elegir uno se busca su
// `PublishedArtifact` (`?kind=&object_id=`) y, si no existe, se crea público con el
// slug del nombre (reintentos "-2", "-3"… si el slug ya está en uso). La tarjeta
// del artículo apunta a ese `published_artifact_id` (el servidor exige que sea
// propio y no privado) y pinta `meta` (sólo campos inocuos que devuelve el servidor).

import { useEffect, useState } from "react";
import { Boxes, Database, GitBranch, Loader2, Package, Search, Sparkles } from "lucide-react";
import { DJANGO_API_BASE, fetchWithAuth } from "@/lib/auth";
import {
  PublishError,
  createPublishedArtifact,
  listPublishedArtifacts,
  slugify,
  type PublishedArtifact,
  type PublishedArtifactKind,
} from "@/lib/publishing";
import { ARTIFACT_KIND_LABELS, type ArtifactKind } from "../extensions";
import { PickerShell, pickerBtnGhost, pickerBtnPrimary } from "./PickerShell";

export interface ArtifactPickerValue {
  kind: ArtifactKind;
  id: number;
  published_artifact_id: number;
  title: string;
  summary: string;
  meta: Record<string, unknown>;
}

export interface ArtifactPickerModalProps {
  isOpen: boolean;
  initial?: { kind: ArtifactKind | ""; id: number | null } | null;
  onClose: () => void;
  onConfirm: (value: ArtifactPickerValue) => void;
}

type TabKind = Extract<PublishedArtifactKind, "dataset" | "pipeline" | "checkpoint" | "designer">;

interface OwnerItem {
  id: number;
  name: string;
  description: string;
  detail: string;
}

const TABS: Array<{ kind: TabKind; label: string; path: string; icon: typeof Database }> = [
  { kind: "dataset", label: "Datasets", path: "datasets", icon: Database },
  { kind: "pipeline", label: "Pipelines", path: "pipelines", icon: GitBranch },
  { kind: "checkpoint", label: "Checkpoints", path: "checkpoints", icon: Boxes },
  { kind: "designer", label: "Diseñadores", path: "designers", icon: Sparkles },
];

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
}

/** Normaliza cada lista del servidor a `{id, name, description, detail}`. */
function toOwnerItem(kind: TabKind, raw: Record<string, unknown>): OwnerItem | null {
  const id = typeof raw.id === "number" ? raw.id : Number(raw.id);
  if (!Number.isInteger(id)) return null;
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name : `${ARTIFACT_KIND_LABELS[kind]} #${id}`;
  const description = typeof raw.description === "string" ? raw.description : "";
  let detail = "";
  if (kind === "dataset") {
    detail = [raw.rows != null ? `${raw.rows} filas` : null, raw.columns != null ? `${raw.columns} columnas` : null].filter(Boolean).join(" · ");
  } else if (kind === "pipeline") {
    const nodes = Array.isArray(raw.nodes) ? raw.nodes.length : null;
    const edges = Array.isArray(raw.edges) ? raw.edges.length : null;
    detail = [nodes != null ? `${nodes} nodos` : null, edges != null ? `${edges} aristas` : null].filter(Boolean).join(" · ");
  } else if (kind === "checkpoint") {
    detail = [
      typeof raw.val_acc === "number" ? `val_acc ${(raw.val_acc * (raw.val_acc <= 1 ? 100 : 1)).toFixed(1)}%` : null,
      raw.n_features != null ? `${raw.n_features} features` : null,
      raw.n_classes != null ? `${raw.n_classes} clases` : null,
      typeof raw.size_bytes === "number" ? fmtBytes(raw.size_bytes) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (kind === "designer") {
    const versions = Array.isArray(raw.versions) ? raw.versions.length : null;
    detail = versions != null ? `${versions} ${versions === 1 ? "versión" : "versiones"}` : "";
  }
  return { id, name, description, detail };
}

async function fetchOwnerList(tab: (typeof TABS)[number]): Promise<OwnerItem[]> {
  const res = await fetchWithAuth(`${DJANGO_API_BASE}/${tab.path}/`);
  if (!res.ok) throw new Error(`No se pudo cargar la lista (${res.status}).`);
  const data = (await res.json()) as unknown;
  const list = Array.isArray(data) ? data : Array.isArray((data as { results?: unknown })?.results) ? ((data as { results: unknown[] }).results) : [];
  return list
    .map((raw) => (raw && typeof raw === "object" ? toOwnerItem(tab.kind, raw as Record<string, unknown>) : null))
    .filter((x): x is OwnerItem => x !== null);
}

function isSlugConflict(err: unknown): boolean {
  return err instanceof PublishError && err.status === 400 && err.errors.some((e) => /^slug\b/i.test(e));
}

/** Busca el PublishedArtifact del objeto o lo crea (público) con slug desduplicado. */
async function ensurePublishedArtifact(kind: TabKind, item: OwnerItem): Promise<PublishedArtifact> {
  const existing = await listPublishedArtifacts({ kind, object_id: item.id });
  const found = existing.find((p) => p.kind === kind && p.object_id === item.id);
  if (found) return found;
  const base = slugify(item.name) || `${kind}-${item.id}`;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const slug = attempt === 1 ? base : `${base.slice(0, 80 - String(attempt).length - 1)}-${attempt}`;
    try {
      return await createPublishedArtifact({
        kind,
        object_id: item.id,
        slug,
        title: item.name.slice(0, 200),
        summary: (item.description ?? "").slice(0, 300),
        visibility: "public",
      });
    } catch (err) {
      lastErr = err;
      if (!isSlugConflict(err)) throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("No se pudo publicar el artefacto.");
}

export function ArtifactPickerModal({ isOpen, initial, onClose, onConfirm }: ArtifactPickerModalProps) {
  if (!isOpen) return null;
  return <ArtifactPickerBody initial={initial ?? null} onClose={onClose} onConfirm={onConfirm} />;
}

function ArtifactPickerBody({
  initial,
  onClose,
  onConfirm,
}: {
  initial: ArtifactPickerModalProps["initial"];
  onClose: () => void;
  onConfirm: (v: ArtifactPickerValue) => void;
}) {
  const initialTab = TABS.find((t) => t.kind === initial?.kind)?.kind ?? "dataset";
  const [tab, setTab] = useState<TabKind>(initialTab);
  const [lists, setLists] = useState<Partial<Record<TabKind, OwnerItem[] | Error>>>({});
  const [selected, setSelected] = useState<{ kind: TabKind; id: number } | null>(
    initial && initial.id != null && TABS.some((t) => t.kind === initial.kind) ? { kind: initial.kind as TabKind, id: initial.id } : null,
  );
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cada pestaña se pide una vez, al activarla.
  useEffect(() => {
    if (lists[tab] !== undefined) return;
    let cancelled = false;
    const def = TABS.find((t) => t.kind === tab)!;
    fetchOwnerList(def)
      .then((items) => {
        if (!cancelled) setLists((l) => ({ ...l, [tab]: items }));
      })
      .catch((err: unknown) => {
        if (!cancelled) setLists((l) => ({ ...l, [tab]: err instanceof Error ? err : new Error("No se pudo cargar la lista.") }));
      });
    return () => {
      cancelled = true;
    };
  }, [tab, lists]);

  const current = lists[tab];
  const q = query.trim().toLowerCase();
  const visible = Array.isArray(current) ? current.filter((i) => !q || i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)) : [];
  const selectedItem = selected && Array.isArray(lists[selected.kind]) ? (lists[selected.kind] as OwnerItem[]).find((i) => i.id === selected.id) ?? null : null;

  const confirm = async () => {
    if (!selected || !selectedItem || busy) return;
    setBusy(true);
    setError(null);
    try {
      const pub = await ensurePublishedArtifact(selected.kind, selectedItem);
      onConfirm({
        kind: selected.kind,
        id: selected.id,
        published_artifact_id: pub.id,
        title: pub.title || selectedItem.name,
        summary: pub.summary || selectedItem.description || "",
        meta: pub.meta && typeof pub.meta === "object" ? pub.meta : {},
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo publicar el artefacto.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PickerShell
      isOpen
      onClose={onClose}
      icon={<Package size={18} />}
      heading={initial ? "Elegir artefacto" : "Insertar artefacto"}
      hint="Al elegirlo, el artefacto se publica en tu perfil (sólo metadatos inocuos: nunca ficheros ni datos crudos)."
      footer={
        <>
          {error && <span className="text-[12px] text-red-400 mr-auto">{error}</span>}
          <button type="button" onClick={onClose} className={pickerBtnGhost}>
            Cancelar
          </button>
          <button type="button" onClick={() => void confirm()} disabled={!selectedItem || busy} className={pickerBtnPrimary}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Package size={14} />}
            {initial ? "Aplicar" : "Insertar"}
          </button>
        </>
      }
    >
      <div className="flex flex-col">
        <div className="flex items-center gap-1 px-4 pt-3 border-b border-white/5">
          {TABS.map(({ kind, label, icon: Icon }) => (
            <button
              key={kind}
              type="button"
              onClick={() => setTab(kind)}
              className={`flex items-center gap-1.5 px-3 py-2 text-[12px] border-b-2 -mb-px transition-colors ${
                tab === kind ? "border-[#00f0ff] text-white" : "border-transparent text-white/50 hover:text-white"
              }`}
              role="tab"
              aria-selected={tab === kind}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
          <div className="flex-1" />
          <label className="flex items-center gap-1.5 text-white/40 pb-1">
            <Search size={13} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar…"
              className="bg-transparent text-[12px] text-white/80 focus:outline-none w-32 placeholder:text-white/25"
            />
          </label>
        </div>
        <div className="p-4 min-h-[240px]">
          {current === undefined ? (
            <div className="flex items-center justify-center py-10 text-white/30 text-sm gap-2">
              <Loader2 size={14} className="animate-spin" />
              Cargando…
            </div>
          ) : current instanceof Error ? (
            <div className="text-sm text-red-400 py-6 text-center">{current.message}</div>
          ) : visible.length === 0 ? (
            <div className="text-sm text-white/40 py-10 text-center">{q ? "Nada coincide con el filtro." : `No tienes ${TABS.find((t) => t.kind === tab)?.label.toLowerCase()} todavía.`}</div>
          ) : (
            <ul className="flex flex-col gap-1.5" role="listbox" aria-label={TABS.find((t) => t.kind === tab)?.label}>
              {visible.map((item) => {
                const active = selected?.kind === tab && selected.id === item.id;
                return (
                  <li key={item.id}>
                    <div
                      role="option"
                      aria-selected={active}
                      tabIndex={0}
                      onClick={() => setSelected({ kind: tab, id: item.id })}
                      onDoubleClick={() => {
                        setSelected({ kind: tab, id: item.id });
                        void confirm();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected({ kind: tab, id: item.id });
                        }
                      }}
                      className={`flex items-center gap-3 rounded-lg border px-3 py-2 cursor-pointer transition-colors ${
                        active ? "border-[#00f0ff]/60 bg-[#00f0ff]/10" : "border-white/10 hover:border-white/25 hover:bg-white/[0.03]"
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-white/90 truncate">{item.name}</div>
                        <div className="text-[11px] text-white/40 truncate">
                          {[item.detail, item.description].filter(Boolean).join(" · ") || `#${item.id}`}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-white/25 shrink-0">#{item.id}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </PickerShell>
  );
}
