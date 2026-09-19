"use client";

/**
 * Diálogo genérico de publicación (PUB-4/PUB-6). Es la frontera local-first hecha UI:
 * antes de que un solo byte salga del equipo, el autor ve QUÉ sale (widget por widget:
 * origen, fuentes congeladas, tamaño), elige slug/visibilidad/licencia y confirma
 * explícitamente. El servidor vuelve a validar todo (core/publishing.py).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Globe, Link2, Loader2, Lock, UploadCloud, X } from "lucide-react";
import { SLUG_RE, formatBytes, slugify, type SnapshotReport, type Visibility } from "@/lib/publishing";

export interface PublishFormValues {
  slug: string;
  title: string;
  summary: string;
  visibility: Exclude<Visibility, "private">;
  license: string;
}

export interface PublishDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Título del diálogo ("Publicar dashboard", "Publicar artículo"). */
  heading: string;
  initial: Partial<PublishFormValues> & { title: string };
  /** Reporte de lo que saldrá (null mientras se calcula). */
  report: SnapshotReport | null;
  computing?: boolean;
  /** Bloqueo previo (p.ej. correo sin verificar) con su mensaje. */
  blocked?: string | null;
  /** Controles extra encima del reporte (p.ej. fuentes opt-in de CustomJS). */
  children?: ReactNode;
  /** Vista previa de la URL pública para el slug actual. */
  urlPreview?: (slug: string) => string;
  onConfirm: (values: PublishFormValues) => Promise<void>;
  confirmLabel?: string;
}

/** Licencias que ofrece el selector (también el carril "Publicación" del editor, 10-14). */
export const LICENSES = ["", "CC-BY-4.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0", "MIT", "All rights reserved"];

export function PublishDialog({
  isOpen, onClose, heading, initial, report, computing, blocked, children, urlPreview, onConfirm, confirmLabel = "Publicar",
}: PublishDialogProps) {
  const [title, setTitle] = useState(initial.title);
  const [slug, setSlug] = useState(initial.slug ?? slugify(initial.title));
  const [slugTouched, setSlugTouched] = useState(Boolean(initial.slug));
  const [summary, setSummary] = useState(initial.summary ?? "");
  const [visibility, setVisibility] = useState<Exclude<Visibility, "private">>(initial.visibility ?? "public");
  const [license, setLicense] = useState(initial.license ?? "");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverErrors, setServerErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(initial.title);
    setSlug(initial.slug ?? slugify(initial.title));
    setSlugTouched(Boolean(initial.slug));
    setSummary(initial.summary ?? "");
    setVisibility(initial.visibility ?? "public");
    setLicense(initial.license ?? "");
    setAccepted(false);
    setServerErrors([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!slugTouched) setSlug(slugify(title));
  }, [title, slugTouched]);

  const slugOk = SLUG_RE.test(slug);
  const reportErrors = report?.errors ?? [];
  const canSubmit = !busy && !computing && !blocked && slugOk && title.trim().length > 0 && accepted && reportErrors.length === 0 && !!report;

  const totalLabel = useMemo(() => (report ? formatBytes(report.total_bytes) : "…"), [report]);

  if (!isOpen) return null;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setServerErrors([]);
    try {
      await onConfirm({ slug, title: title.trim(), summary: summary.trim(), visibility, license });
    } catch (e) {
      const errs = (e as { errors?: string[] })?.errors ?? [(e as Error)?.message || "No se pudo publicar."];
      setServerErrors(errs);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#161b22] border border-white/10 rounded-xl shadow-2xl overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#00f0ff] to-transparent opacity-70" />
        <div className="flex items-center justify-between p-4 border-b border-white/5">
          <h3 className="text-lg font-semibold text-white/90 flex items-center gap-2"><UploadCloud size={18} className="text-[#00f0ff]" />{heading}</h3>
          <button onClick={onClose} className="text-white/40 hover:text-white transition-colors" aria-label="Cerrar"><X size={18} /></button>
        </div>

        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          {blocked && (
            <div className="flex items-start gap-2 text-sm text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" /><span>{blocked}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">Título</span>
              <input className="bg-[#0d1117]/80 text-white border border-white/10 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#00f0ff]/50" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">Slug (URL)</span>
              <input
                className={`bg-[#0d1117]/80 text-white border rounded-lg px-3 py-2 text-sm font-mono focus:outline-none ${slugOk ? "border-white/10 focus:border-[#00f0ff]/50" : "border-red-500/50"}`}
                value={slug}
                onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }}
                maxLength={80}
              />
              {urlPreview && slugOk && (
                <span className="text-[11px] text-white/40 flex items-center gap-1 truncate"><Link2 size={11} />{urlPreview(slug)}</span>
              )}
              {!slugOk && <span className="text-[11px] text-red-400">Minúsculas, dígitos y guiones (sin empezar ni terminar en guion).</span>}
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">Resumen (opcional)</span>
              <input className="bg-[#0d1117]/80 text-white border border-white/10 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#00f0ff]/50" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={300} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">Visibilidad</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setVisibility("public")} className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm ${visibility === "public" ? "border-[#00f0ff]/60 bg-[#00f0ff]/10 text-white" : "border-white/10 text-white/60 hover:text-white"}`}><Globe size={14} />Pública</button>
                <button type="button" onClick={() => setVisibility("unlisted")} className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm ${visibility === "unlisted" ? "border-[#00f0ff]/60 bg-[#00f0ff]/10 text-white" : "border-white/10 text-white/60 hover:text-white"}`}><Lock size={14} />Sólo con enlace</button>
              </div>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">Licencia</span>
              <select className="bg-[#0d1117]/80 text-white border border-white/10 rounded-lg px-3 py-2 text-sm focus:outline-none" value={license} onChange={(e) => setLicense(e.target.value)}>
                {LICENSES.map((l) => <option key={l} value={l}>{l || "Sin especificar"}</option>)}
              </select>
            </label>
          </div>

          {children}

          <div className="rounded-lg border border-white/10 overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 bg-[#1a2030] text-xs font-semibold text-white/60 uppercase tracking-wider">
              <span>Datos que saldrán de tu equipo</span>
              <span className="normal-case font-mono text-white/80">{computing ? <Loader2 size={12} className="animate-spin inline" /> : totalLabel}</span>
            </div>
            {computing || !report ? (
              <div className="p-4 text-sm text-white/40 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Resolviendo los datos de cada widget…</div>
            ) : report.rows.length === 0 ? (
              <div className="p-4 text-sm text-white/40">Nada que congelar (sin widgets con datos).</div>
            ) : (
              <table className="w-full text-[12px]">
                <thead className="text-white/40">
                  <tr className="border-b border-white/5">
                    <th className="text-left px-3 py-1.5 font-medium">Widget</th>
                    <th className="text-left px-3 py-1.5 font-medium">Origen</th>
                    <th className="text-left px-3 py-1.5 font-medium">Fuentes</th>
                    <th className="text-right px-3 py-1.5 font-medium">Tamaño</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.id} className={`border-b border-white/5 ${r.errors.length ? "bg-red-500/5" : ""}`}>
                      <td className="px-3 py-1.5 text-white/80"><div className="truncate max-w-[180px]">{r.title}</div><div className="text-white/30">{r.type}</div></td>
                      <td className="px-3 py-1.5 text-white/60 font-mono">{r.origin}</td>
                      <td className="px-3 py-1.5 text-white/60">
                        {r.sources_included.length ? r.sources_included.join(", ") : "—"}
                        {r.truncated.map((t) => <div key={t} className="text-amber-300/80">{t}</div>)}
                        {r.errors.map((e) => <div key={e} className="text-red-400">{e}</div>)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono text-white/70">{formatBytes(r.bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {report && report.errors.length > 0 && (
              <div className="px-3 py-2 text-[12px] text-red-400 border-t border-white/5">
                {Array.from(new Set(report.errors)).map((e) => <div key={e}>• {e}</div>)}
              </div>
            )}
          </div>

          {serverErrors.length > 0 && (
            <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg p-3">
              {serverErrors.map((e) => <div key={e}>• {e}</div>)}
            </div>
          )}

          <label className="flex items-start gap-2 text-sm text-white/70 cursor-pointer select-none">
            <input type="checkbox" className="mt-1" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            <span>Entiendo que estos datos se copiarán al servidor de Quasar Studio y serán visibles para cualquiera con el enlace{visibility === "public" ? " y aparecerán en mi perfil público" : ""}.</span>
          </label>
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-white/5">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-white/60 hover:text-white hover:bg-white/5 transition-colors">Cancelar</button>
          <button
            onClick={submit}
            disabled={!canSubmit}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gradient-to-r from-[#00f0ff] to-[#0a58ca] text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition-all"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
