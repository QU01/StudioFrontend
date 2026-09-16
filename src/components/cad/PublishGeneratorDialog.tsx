"use client";

// PublishGeneratorDialog (09-16, 09-UI-SPEC §S2.8; D-149, CAD-18) — «Publicar como generador».
//
//   · `name` kebab-case (regex en cliente sólo como UX; la verdad es `_safe_component` en el
//     servidor, T-09-02) · `version` semver SUGERIDA: `draft.suggested_version` o, al escribir
//     `name`, `GET /{name}/versions.next_version` (siguiente MAJOR) y `1.0.0` si el nombre es
//     nuevo — nota «versionado por MAJOR, como el contrato» · `descripción`.
//   · Resumen NO editable de lo que se publica: `{m} parámetros ({k} requeridos)` + tabla mono
//     `nombre · unidad · rango · default`, `salidas`, `bindings sugeridos` con checkbox por fila
//     (desmarcar ⇒ se guardan los bindings del borrador ANTES de publicar: viajan como
//     `suggested_bindings`).
//   · `Notice info` de inmutabilidad; botón `Publicar {name}@{version}` SECUNDARIO (`--surface-3`,
//     nunca electric: un click reflejo no debe publicar una versión inmutable) · 409 ⇒
//     `Notice err` «ya existe en el registry. Sube la versión.» con el input `version` en foco ·
//     422 ⇒ errores estructurados · éxito ⇒ toast + `onPublished(ref)`; el borrador sigue abierto.
//   · Copy por `t` bajo `cad.publish.*` (D-162).

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import type { CadBinding, CadDraft, CadParamSpec } from "@/lib/cadGenerators";
import type { ValidationError } from "@/lib/designers";
import { listCadVersions, parseCadGeneratorRef, publishDraft, saveCadDraft } from "@/lib/cadGenerators";
import { Badge, Notice, SectionTitle, inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";

export interface PublishGeneratorDialogProps {
  open: boolean;
  draft: CadDraft;
  /** Parámetros que se publican (los promovidos del árbol o la cabecera del script). */
  derivedParams: CadParamSpec[];
  /** Salidas del generador (STEP, STL + declaradas). */
  outputs: string[];
  /** Bindings del borrador (si nació de una corrida) — se ofrecen como sugeridos. */
  suggestedBindings: CadBinding[];
  onPublished: (ref: string, draft?: CadDraft) => void;
  onClose: () => void;
}

const NAME_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const VERSION_LOOKUP_MS = 400;

const ghostButtonClass =
  "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};
/** Secundario `--surface-3` (UI-SPEC §Color: publicar NO es electric). */
const secondaryButtonStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
  border: "1px solid rgba(255,255,255,0.10)",
  cursor: "pointer",
};
const cell: CSSProperties = { ...monoStyle, fontSize: "12px", padding: "4px 8px", textAlign: "left" };
const errorText: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--error)" };

/** Nombre inicial: el del generador de origen (copia de un publicado) o el del borrador en kebab-case. */
function initialName(draft: CadDraft): string {
  const fromRef = typeof draft.published_as === "string" ? draft.published_as : typeof draft.origin?.ref === "string" ? (draft.origin.ref as string) : null;
  const parsed = fromRef ? parseCadGeneratorRef(fromRef) : null;
  if (parsed) return parsed.name;
  const kebab = draft.name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return kebab.length >= 2 ? kebab.slice(0, 64) : "";
}

function bindingOrigin(t: Translate, b: CadBinding): string {
  if (b.source === "theta") return t("cad.bindings.theta", { name: b.theta_name ?? "" });
  if (b.source === "const") return `${t("cad.bindings.const")} ${b.value ?? ""}${b.unit ? ` ${b.unit}` : ""}`;
  return `${t("cad.bindings.expr")} ${b.expr ?? ""}`;
}

function sameBindings(a: CadBinding[], b: CadBinding[]): boolean {
  if (a.length !== b.length) return false;
  const key = (x: CadBinding) => JSON.stringify([x.param, x.source, x.theta_name ?? null, x.value ?? null, x.expr ?? null, x.unit ?? null]);
  const sa = a.map(key).sort();
  const sb = b.map(key).sort();
  return sa.every((k, i) => k === sb[i]);
}

export function PublishGeneratorDialog({ open, draft, derivedParams, outputs, suggestedBindings, onPublished, onClose }: PublishGeneratorDialogProps) {
  const t = useT();
  const [name, setName] = useState(() => initialName(draft));
  const [version, setVersion] = useState(() => draft.suggested_version ?? "1.0.0");
  const [versionTouched, setVersionTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [included, setIncluded] = useState<Set<string>>(() => new Set(suggestedBindings.map((b) => b.param)));
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<{ name: string; version: string } | null>(null);
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const versionRef = useRef<HTMLInputElement | null>(null);

  const nameOk = NAME_RE.test(name);
  const versionOk = SEMVER_RE.test(version);
  const required = derivedParams.filter((p) => p.requerido !== false).length;

  // Versión sugerida por el registry al escribir el nombre (siguiente MAJOR; 1.0.0 si es nuevo),
  // salvo que el usuario ya haya tocado `version` a mano.
  useEffect(() => {
    if (!open || versionTouched || !nameOk) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void listCadVersions(name).then((res) => {
        if (cancelled) return;
        setVersion(res && SEMVER_RE.test(res.next_version) ? res.next_version : "1.0.0");
      });
    }, VERSION_LOOKUP_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, name, nameOk, versionTouched]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, busy]);

  if (!open) return null;

  const publish = () => {
    if (!nameOk || !versionOk || busy) return;
    setBusy(true);
    setConflict(null);
    setErrors([]);
    setFailure(null);
    const chosen = suggestedBindings.filter((b) => included.has(b.param));
    const go = async () => {
      let current = draft;
      if (!sameBindings(chosen, draft.bindings ?? [])) {
        const saved = await saveCadDraft(draft.draft_id, { bindings: chosen }, draft.rev);
        if (!("ok" in saved)) {
          const message = "errors" in saved ? saved.errors.map((e) => e.mensaje).join(" · ") : saved.error;
          setFailure(t("cad.publish.bindingsSaveFailed", { error: message }));
          return;
        }
        current = saved.value;
      }
      const out = await publishDraft(current.draft_id, { name, version, description: description.trim() });
      if ("ok" in out) {
        const ref = typeof out.value.ref === "string" && out.value.ref ? out.value.ref : `${name}@${version}`;
        toast.success(t("cad.publish.toast", { ref }));
        onPublished(ref, current);
        return;
      }
      if ("conflict" in out) {
        setConflict({ name, version });
        // Foco en `version` tras el conflicto (acción del usuario, no auto-foco al abrir).
        versionRef.current?.focus();
        versionRef.current?.select();
        return;
      }
      if ("errors" in out) {
        setErrors(out.errors);
        return;
      }
      setFailure(t("cad.publish.failed", { error: out.error }));
    };
    void go().finally(() => setBusy(false));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.55)" }} onClick={busy ? undefined : onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("cad.publish.title")}
        className="flex w-full max-w-lg flex-col gap-4 rounded-xl p-6"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)", maxHeight: "90vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <SectionTitle>{t("cad.publish.title")}</SectionTitle>

        <div className="grid gap-4" style={{ gridTemplateColumns: "1fr 160px" }}>
          <div className="flex flex-col gap-1">
            <label htmlFor="cad-publish-name" style={labelStyle}>
              {t("cad.publish.name")}
            </label>
            <input
              id="cad-publish-name"
              type="text"
              value={name}
              spellCheck={false}
              onChange={(e) => {
                setName(e.target.value.trim());
                setConflict(null);
              }}
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              style={{ ...inputStyle, borderColor: name && !nameOk ? "var(--error)" : undefined }}
            />
            {name && !nameOk ? <span style={errorText}>{t("cad.publish.nameInvalid")}</span> : null}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cad-publish-version" style={labelStyle}>
              {t("cad.publish.version")}
            </label>
            <input
              id="cad-publish-version"
              ref={versionRef}
              type="text"
              value={version}
              spellCheck={false}
              onChange={(e) => {
                setVersion(e.target.value.trim());
                setVersionTouched(true);
                setConflict(null);
              }}
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              style={{ ...inputStyle, borderColor: version && !versionOk ? "var(--error)" : undefined }}
            />
            {version && !versionOk ? <span style={errorText}>{t("cad.publish.versionInvalid")}</span> : null}
            <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{t("cad.publish.majorNote")}</span>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="cad-publish-description" style={labelStyle}>
            {t("cad.publish.description")}
          </label>
          <textarea
            id="cad-publish-description"
            value={description}
            rows={2}
            onChange={(e) => setDescription(e.target.value)}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            style={{ ...inputStyle, fontFamily: "var(--quasar-font-sans)", fontSize: "14px", resize: "vertical" }}
          />
        </div>

        {/* Resumen NO editable de lo que se publica (§S2.8). */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span style={labelStyle}>{t("cad.publish.summary", { m: derivedParams.length, k: required })}</span>
          </div>
          {derivedParams.length === 0 ? (
            <Notice tone="info">{t("cad.publish.noParams")}</Notice>
          ) : (
            <table className="w-full" style={{ borderCollapse: "collapse", background: "var(--surface-3)", borderRadius: "8px" }}>
              <thead>
                <tr>
                  <th style={{ ...cell, ...labelStyle, padding: "6px 8px" }}>{t("cad.publish.colName")}</th>
                  <th style={{ ...cell, ...labelStyle, padding: "6px 8px" }}>{t("cad.publish.colUnit")}</th>
                  <th style={{ ...cell, ...labelStyle, padding: "6px 8px" }}>{t("cad.publish.colRange")}</th>
                  <th style={{ ...cell, ...labelStyle, padding: "6px 8px" }}>{t("cad.publish.colDefault")}</th>
                </tr>
              </thead>
              <tbody>
                {derivedParams.map((p) => (
                  <tr key={p.nombre}>
                    <td style={{ ...cell, color: "var(--ink-primary)" }}>{p.nombre}</td>
                    <td style={cell}>{p.unidad}</td>
                    <td style={cell}>{p.min == null && p.max == null ? <Badge tone="warn">{t("cad.publish.noRange")}</Badge> : `${p.min ?? "−∞"}–${p.max ?? "∞"}`}</td>
                    <td style={cell}>{`${p.default} ${p.unidad}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="flex items-center gap-2 flex-wrap">
            <span style={labelStyle}>{t("cad.publish.outputs")}</span>
            {outputs.map((o) => (
              <Badge key={o} tone="dim">
                {o.toUpperCase()}
              </Badge>
            ))}
          </div>
          {suggestedBindings.length > 0 ? (
            <div className="flex flex-col gap-1">
              <span style={labelStyle}>{t("cad.publish.bindings")}</span>
              {suggestedBindings.map((b) => (
                <label key={b.param} className="flex items-center gap-3" style={{ ...monoStyle, fontSize: "12px" }}>
                  <input
                    type="checkbox"
                    checked={included.has(b.param)}
                    aria-label={t("cad.publish.bindingInclude", { param: b.param })}
                    onChange={(e) =>
                      setIncluded((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(b.param);
                        else next.delete(b.param);
                        return next;
                      })
                    }
                  />
                  <span style={{ color: "var(--ink-primary)" }}>{t("cad.publish.bindingRow", { param: b.param, origin: bindingOrigin(t, b) })}</span>
                </label>
              ))}
            </div>
          ) : null}
        </div>

        <Notice tone="info">{t("cad.publish.immutableNotice", { name: name || "—", version: version || "—" })}</Notice>

        {conflict ? <Notice tone="err">{t("cad.publish.conflict", conflict)}</Notice> : null}
        {errors.length > 0 ? (
          <Notice tone="err">
            {errors.map((e, i) => (
              <div key={`${e.campo}-${i}`}>{`${e.campo ? `${e.campo}: ` : ""}${e.mensaje}`}</div>
            ))}
          </Notice>
        ) : null}
        {failure ? <Notice tone="err">{failure}</Notice> : null}

        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={ghostButtonClass} style={ghostButtonStyle}>
            {t("cad.common.cancel")}
          </button>
          <button type="button" onClick={publish} disabled={busy || !nameOk || !versionOk} className={`${ghostButtonClass} px-4`} style={secondaryButtonStyle}>
            {busy ? t("cad.publish.publishing") : t("cad.publish.cta", { name: name || "—", version: version || "—" })}
          </button>
        </div>
      </div>
    </div>
  );
}

export default PublishGeneratorDialog;
