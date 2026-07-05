"use client";

// Vista "Modelos de Dominio" (D-45) con los 4 estados de 02-UI-SPEC §Screen 1:
//   loading → 3 skeleton cards con shimmer
//   empty   → estado centrado (icono Atom 48px, copy EXACTO del contrato + botones
//             "Ir a Plantillas" primary / "Crear desde cero" outline)
//   error   → alert inline + "Reintentar" (outline, NO slab eléctrico)
//   populated → grid de DomainModelCard
// Detalle DENTRO de la vista (export estático, sin router — D-21): header Orbitron
// 25px + tabs "Versiones" | "Editor". Tabla de versiones inmutable (versión mono,
// hash truncado 12 chars + tooltip, dominio). El Editor genera del schema del backend.
//
// Toda la tipografía va por tokens (--text-*), NUNCA px inline (lección 2 auditoría).

import { useCallback, useEffect, useState } from "react";
import { Atom } from "lucide-react";
import { toast } from "sonner";
import {
  listDomainModels,
  getDomainModelVersion,
  compareSemver,
  skeletonSpec,
  type DomainModelGroup,
  type DomainModelSpec,
} from "@/lib/domainModels";
import { Skeleton } from "@/components/ui/skeleton";
import { DomainModelCard } from "./DomainModelCard";
import { DomainModelEditor } from "./DomainModelEditor";

interface DomainModelsViewProps {
  onNavigate?: (view: string) => void;
}

type LoadState = "loading" | "error" | "ready";
type DetailTab = "versions" | "editor";

function truncateHash(sha: string | undefined): string {
  if (!sha) return "—";
  return sha.length > 12 ? sha.slice(0, 12) : sha;
}

function nextVersionSuggestion(model: DomainModelGroup): string {
  const versions = model.versions ?? [];
  if (versions.length === 0) return "0.1.0";
  const latest = versions[versions.length - 1]?.version ?? "0.1.0";
  const parts = latest.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return latest;
}

export function DomainModelsView({ onNavigate }: DomainModelsViewProps) {
  const [models, setModels] = useState<DomainModelGroup[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [selected, setSelected] = useState<DomainModelGroup | null>(null);
  const [tab, setTab] = useState<DetailTab>("versions");
  // Spec cargado para el editor del detalle (versión más reciente o esqueleto).
  const [editorSpec, setEditorSpec] = useState<DomainModelSpec | null>(null);
  const [editorVersion, setEditorVersion] = useState("0.1.0");
  // Flujo "Crear desde cero" del empty state: nombre nuevo + spec esqueleto.
  const [creating, setCreating] = useState<{ name: string } | null>(null);
  const [newName, setNewName] = useState("");

  const load = useCallback(async () => {
    setState("loading");
    try {
      const list = await listDomainModels();
      setModels(list);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  // Carga inicial: el fetch async encierra el setState en su callback (no un setState
  // síncrono en el cuerpo del efecto → satisface react-hooks/set-state-in-effect).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await listDomainModels();
        if (!alive) return;
        setModels(list);
        setState("ready");
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Abrir un modelo: carga el spec de la versión más reciente para el tab Editor.
  const openModel = useCallback(async (model: DomainModelGroup) => {
    setSelected(model);
    setTab("versions");
    setEditorSpec(null);
    const latest = model.versions[model.versions.length - 1];
    setEditorVersion(nextVersionSuggestion(model));
    if (latest) {
      const detail = await getDomainModelVersion(model.name, latest.version);
      if (detail) setEditorSpec(detail.spec);
    }
  }, []);

  function startCreate() {
    const name = newName.trim();
    if (!name) {
      toast.error("Escribe un nombre para el Modelo de Dominio.");
      return;
    }
    setCreating({ name });
    setEditorSpec(skeletonSpec());
    setEditorVersion("0.1.0");
  }

  // ── Vista "Crear desde cero" (editor con spec esqueleto) ──
  if (creating && editorSpec) {
    return (
      <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
        <div className="max-w-7xl mx-auto px-8 pt-10 pb-12">
          <button
            onClick={() => {
              setCreating(null);
              setEditorSpec(null);
            }}
            className="mb-4 text-[length:var(--text-sm)] transition-colors"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
          >
            ← Volver
          </button>
          <h1
            className="mb-6 text-[length:var(--text-xl)] font-semibold leading-tight"
            style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)" }}
          >
            {creating.name}
          </h1>
          <DomainModelEditor
            name={creating.name}
            initialSpec={editorSpec}
            initialVersion={editorVersion}
            onPublished={() => {
              setCreating(null);
              setEditorSpec(null);
              load();
            }}
          />
        </div>
      </div>
    );
  }

  // ── Vista de detalle (tabs Versiones | Editor) ──
  if (selected) {
    const versionsDesc = [...selected.versions].sort((a, b) =>
      compareSemver(b.version, a.version),
    );
    return (
      <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
        <div className="max-w-7xl mx-auto px-8 pt-10 pb-12">
          <button
            onClick={() => setSelected(null)}
            className="mb-4 text-[length:var(--text-sm)] transition-colors"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
          >
            ← Volver a Modelos de Dominio
          </button>

          <div className="flex items-baseline gap-3 mb-6">
            <h1
              className="text-[length:var(--text-xl)] font-semibold leading-tight"
              style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)" }}
            >
              {selected.name}
            </h1>
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
            >
              {selected.dominio}
            </span>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 mb-6" style={{ borderBottom: "1px solid var(--border)" }}>
            {([
              ["versions", "Versiones"],
              ["editor", "Editor"],
            ] as const).map(([id, label]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className="px-4 py-2 text-[length:var(--text-sm)] font-medium transition-colors"
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    color: active ? "var(--ink-primary)" : "var(--ink-dim)",
                    borderBottom: active ? "2px solid var(--electric)" : "2px solid transparent",
                    marginBottom: "-1px",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {tab === "versions" && (
            <div
              className="rounded-xl overflow-hidden"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            >
              <div
                className="grid grid-cols-[1fr_2fr_1.5fr] px-4 py-2.5 text-[length:var(--text-xs)] uppercase"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  letterSpacing: "0.20em",
                  color: "var(--ink-dim)",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <span>versión</span>
                <span>hash</span>
                <span>dominio</span>
              </div>
              {versionsDesc.map((v) => (
                <div
                  key={v.version}
                  className="grid grid-cols-[1fr_2fr_1.5fr] px-4 py-2.5 text-[length:var(--text-sm)] items-center"
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    color: "var(--ink-muted)",
                    borderTop: "1px solid rgba(255,255,255,0.04)",
                  }}
                >
                  <span style={{ color: "var(--ink-primary)" }}>{v.version}</span>
                  <span title={v.sha256} style={{ color: "var(--ink-muted)" }}>
                    {truncateHash(v.sha256)}
                  </span>
                  <span style={{ color: "var(--ink-dim)" }}>{v.dominio ?? selected.dominio}</span>
                </div>
              ))}
              <div
                className="px-4 py-2.5 text-[length:var(--text-xs)]"
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  color: "var(--ink-dim)",
                  borderTop: "1px solid var(--border)",
                }}
              >
                Cada versión publicada es inmutable — no se edita por versión.
              </div>
            </div>
          )}

          {tab === "editor" &&
            (editorSpec ? (
              <DomainModelEditor
                name={selected.name}
                initialSpec={editorSpec}
                initialVersion={editorVersion}
                onPublished={() => {
                  load();
                  void openModel(selected);
                }}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ))}
        </div>
      </div>
    );
  }

  // ── Vista de registro (lista) ──
  return (
    <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
      <div className="max-w-6xl mx-auto px-8 pt-10 pb-8">
        <div className="mb-8">
          <h1
            className="text-[length:var(--text-xl)] font-semibold leading-tight"
            style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)" }}
          >
            Modelos de Dominio
          </h1>
          <p
            className="mt-2 max-w-xl text-[length:var(--text-sm)]"
            style={{
              fontFamily: "var(--quasar-font-sans)",
              color: "var(--ink-muted)",
              lineHeight: 1.5,
            }}
          >
            Codifica tu física como un artefacto pluggable: θ, QoIs, restricciones
            graduadas, envelope y hooks. Cada versión publicada es inmutable.
          </p>
        </div>

        {/* ── Loading: 3 skeleton cards con shimmer ── */}
        {state === "loading" && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="rounded-xl p-6 flex flex-col gap-4"
                style={{
                  background: "var(--surface-2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-9 w-full mt-2" />
              </div>
            ))}
          </div>
        )}

        {/* ── Error: alert inline + Reintentar (outline) ── */}
        {state === "error" && (
          <div
            className="rounded-xl p-5 flex flex-col gap-3"
            style={{
              background: "var(--surface-2)",
              border: "1px solid rgba(239,68,68,0.35)",
            }}
          >
            <p
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
            >
              No se pudo cargar el registro de Modelos de Dominio. Verifica que el backend
              esté activo y reintenta.
            </p>
            <div>
              <button
                onClick={load}
                className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                style={{
                  background: "transparent",
                  color: "var(--ink-muted)",
                  border: "1px solid var(--surface-3)",
                }}
              >
                Reintentar
              </button>
            </div>
          </div>
        )}

        {/* ── Empty: estado centrado con copy EXACTO ── */}
        {state === "ready" && models.length === 0 && (
          <div
            className="flex flex-col items-center justify-center text-center"
            style={{ paddingTop: "48px", paddingBottom: "48px" }}
          >
            <Atom size={48} style={{ color: "var(--ink-dim)" }} />
            <h2
              className="mt-6 text-[length:var(--text-lg)] font-semibold"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
            >
              Aún no tienes Modelos de Dominio
            </h2>
            <p
              className="mt-2 max-w-md text-[length:var(--text-sm)]"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                color: "var(--ink-muted)",
                lineHeight: 1.5,
              }}
            >
              Instala la plantilla de turbomáquinas desde Plantillas, o crea uno desde cero
              declarando θ, QoIs, restricciones y envelope.
            </p>
            <div className="mt-6 flex flex-col items-center gap-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => onNavigate?.("templates")}
                  className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-semibold transition-all"
                  style={{ background: "var(--electric)", color: "var(--surface-0)" }}
                >
                  Ir a Plantillas
                </button>
                <button
                  onClick={() => {
                    const el = document.getElementById("dm-create-name");
                    el?.focus();
                  }}
                  className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                  style={{
                    background: "transparent",
                    color: "var(--ink-muted)",
                    border: "1px solid var(--surface-3)",
                  }}
                >
                  Crear desde cero
                </button>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <input
                  id="dm-create-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") startCreate();
                  }}
                  placeholder="nombre del modelo"
                  className="w-56 rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                  style={{
                    background: "var(--surface-3)",
                    border: "1px solid var(--border)",
                    color: "var(--ink-primary)",
                    fontFamily: "var(--quasar-font-mono)",
                  }}
                />
                <button
                  onClick={startCreate}
                  className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                  style={{
                    background: "transparent",
                    color: "var(--electric)",
                    border: "1px solid rgba(58,160,255,0.45)",
                  }}
                >
                  Abrir editor
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Populated: grid de DomainModelCard ── */}
        {state === "ready" && models.length > 0 && (
          <>
            <div className="mb-5 flex items-center gap-2">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") startCreate();
                }}
                placeholder="nombre del modelo nuevo"
                className="w-56 rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none"
                style={{
                  background: "var(--surface-3)",
                  border: "1px solid var(--border)",
                  color: "var(--ink-primary)",
                  fontFamily: "var(--quasar-font-mono)",
                }}
              />
              <button
                onClick={startCreate}
                className="px-3 py-1.5 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
                style={{
                  background: "transparent",
                  color: "var(--electric)",
                  border: "1px solid rgba(58,160,255,0.45)",
                }}
              >
                Crear desde cero
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {models.map((m) => (
                <DomainModelCard
                  key={m.name}
                  model={m}
                  onOpen={openModel}
                  onChanged={load}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
