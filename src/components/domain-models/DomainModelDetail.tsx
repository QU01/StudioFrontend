"use client";

// Centro y columna derecha del registro (patrón Prime Radiant). El centro lee el spec de
// la última versión publicada: cabecera con su ref inmutable y cifras, la tabla de θ (sus
// límites SON el envelope), las QoIs y las restricciones graduadas. La columna derecha
// lleva el banco de pruebas, la línea de versiones, la escalera de fidelidad y las
// acciones (abrir en Phy Models, eliminar). Colores de etapa sólo en puntos (UI-SPEC R-6).

import { useState } from "react";
import { ExternalLink, FlaskConical, PencilLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  compareSemver,
  removeDomainModel,
  type DomainModelGroup,
  type DomainModelSpec,
} from "@/lib/domainModels";
import { DomainModelApiError } from "@/lib/domainModelErrors";
import { useLocale, useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { openPhyModel } from "@/stores/phyNavigation";
import { STAGE_COLORS } from "@/components/pipeline/stages";
import { Badge } from "@/components/phy/ui";
import { StatusPill } from "@/components/shell/StatusPill";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

const SECONDARY =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-3)] px-3.5 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)] disabled:opacity-50";

function Dot({ color }: { color: string }) {
  return <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;
}

function SectionTitle({ color, children, hint }: { color: string; children: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
      <h3 className="m-0 flex items-center gap-2 text-sm font-semibold">
        <Dot color={color} />
        {children}
      </h3>
      {hint ? <p className="m-0 text-xs text-[var(--ink-dim)]">{hint}</p> : null}
    </div>
  );
}

// ── Cabecera del modelo seleccionado ─────────────────────────────────────────────

export function ModelHeaderCard({
  model,
  spec,
}: {
  model: DomainModelGroup;
  spec: DomainModelSpec | null;
}) {
  const t = useT();
  const latest = model.versions[model.versions.length - 1];
  const phyAdapter = latest?.phy_adapter ?? null;
  const origin = typeof spec?.metadatos?.origen === "string" ? spec.metadatos.origen : null;
  // Specs antiguos del registro pueden omitir campos (p. ej. ml_defaults): se resume lo que hay.
  const ml = spec?.ml_defaults;
  const stats = spec
    ? [
        { value: String(spec.theta_vars?.length ?? 0), label: t("domainModels.layout.statTheta"), color: STAGE_COLORS.data },
        { value: String(spec.qois?.length ?? 0), label: t("domainModels.layout.statQois"), color: STAGE_COLORS.results },
        { value: String(spec.constraints?.length ?? 0), label: t("domainModels.layout.statConstraints"), color: STAGE_COLORS.physics },
        {
          value: (spec.fidelity_ladder ?? []).map((l) => l.nombre).join(" → ") || "—",
          label: t("domainModels.layout.statFidelity"),
          color: STAGE_COLORS.model,
        },
        ...(ml
          ? [{ value: `k = ${ml.ensemble_k}`, label: ml.surrogate_family, color: STAGE_COLORS.prepare }]
          : []),
      ]
    : [];
  return (
    <section className={chrome.card + " px-6 py-5"}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-dim)]">
        <span className="font-mono">
          {model.name}@{latest?.version ?? "—"}
        </span>
        {latest?.sha256 ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono" title={latest.sha256}>
              sha256 {latest.sha256.slice(0, 8)}
            </span>
          </>
        ) : null}
        <span aria-hidden="true">·</span>
        <span>
          {t("domainModels.card.domain")} {model.dominio}
        </span>
        <span className="ml-auto">
          <StatusPill tone="ok">{t("domainModels.layout.latestPublished")}</StatusPill>
        </span>
      </div>
      <h2 className="mt-2 break-words text-2xl font-semibold leading-tight tracking-tight">{model.name}</h2>
      {phyAdapter ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Badge tone="dim">
            {t("domainModels.phy.badge", { name: latest?.phy_model_name ?? phyAdapter })}
          </Badge>
          <span className="text-xs text-[var(--ink-muted)]">{t("domainModels.phy.invoked")}</span>
        </div>
      ) : null}
      <p className="mt-2.5 max-w-[72ch] text-[13.5px] leading-relaxed text-[var(--ink-muted)]">
        {spec ? spec.descripcion?.trim() || t("domainModels.layout.noDescription") : t("domainModels.layout.loadingSpec")}
      </p>
      {origin ? (
        <p className="mt-2 text-[12.5px] text-[#C4B5FD]">{t("domainModels.layout.origin", { origin })}</p>
      ) : null}
      {stats.length > 0 ? (
        <ol className="mt-[18px] grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2.5">
          {stats.map((s) => (
            <li key={s.label} className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-1)] px-3.5 py-3">
              <span className="block truncate font-mono text-[22px] font-semibold" title={s.value}>
                {s.value}
              </span>
              <span className="mt-1 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                <Dot color={s.color} />
                {s.label}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

// ── Resumen del spec: θ, QoIs y restricciones ─────────────────────────────────────

export function ModelSummary({ spec }: { spec: DomainModelSpec }) {
  const t = useT();
  const thetaVars = spec.theta_vars ?? [];
  const qois = spec.qois ?? [];
  const constraints = spec.constraints ?? [];
  const { locale } = useLocale();
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const cell = "px-2.5 py-2 border-b border-[#1F2733]";
  return (
    <>
      <section className={chrome.card + " px-5 py-[18px]"}>
        <SectionTitle color={STAGE_COLORS.data} hint={t("domainModels.layout.thetaHint")}>
          {t("domainModels.layout.thetaTitle")}
        </SectionTitle>
        {thetaVars.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--ink-muted)]">{t("domainModels.layout.noneDeclared")}</p>
        ) : (
          <div className="mt-3.5 overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[11.5px] text-[var(--ink-dim)]">
                  <th className="border-b border-[var(--border)] px-2.5 py-2 font-medium">{t("domainModels.layout.colVariable")}</th>
                  <th className="border-b border-[var(--border)] px-2.5 py-2 font-medium">{t("domainModels.layout.colUnit")}</th>
                  <th className="border-b border-[var(--border)] px-2.5 py-2 text-right font-medium">{t("domainModels.layout.colMin")}</th>
                  <th className="border-b border-[var(--border)] px-2.5 py-2 text-right font-medium">{t("domainModels.layout.colMax")}</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {thetaVars.map((v, i) => (
                  <tr key={`${v.nombre}-${i}`}>
                    <td className={cell}>{v.nombre}</td>
                    <td className={cell + " text-[var(--ink-muted)]"}>{v.unidad}</td>
                    <td className={cell + " text-right"}>{num.format(v.min)}</td>
                    <td className={cell + " text-right"}>{num.format(v.max)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="flex flex-wrap gap-4">
        <section className={chrome.card + " min-w-0 flex-[1_1_260px] px-5 py-[18px]"}>
          <SectionTitle color={STAGE_COLORS.results}>{t("domainModels.layout.qoisTitle")}</SectionTitle>
          {qois.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--ink-muted)]">{t("domainModels.layout.noneDeclared")}</p>
          ) : (
            <ul className="mt-3.5 flex flex-col gap-2">
              {qois.map((q, i) => (
                <li key={`${q.nombre}-${i}`} className="flex items-center gap-2.5 text-[13px]">
                  <span className="min-w-0 truncate font-mono font-semibold">{q.nombre}</span>
                  <span className="text-[var(--ink-dim)]">{q.unidad || "—"}</span>
                  <span
                    className={
                      "ml-auto rounded-md bg-[var(--surface-3)] px-2 py-0.5 font-mono text-[11.5px] " +
                      (q.transform === "log" ? "text-[var(--ink-muted)]" : "text-[var(--ink-dim)]")
                    }
                  >
                    {q.transform}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={chrome.card + " min-w-0 flex-[2_1_380px] px-5 py-[18px]"}>
          <SectionTitle color={STAGE_COLORS.physics} hint={t("domainModels.layout.constraintsHint")}>
            {t("domainModels.layout.constraintsTitle")}
          </SectionTitle>
          {constraints.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--ink-muted)]">{t("domainModels.layout.noneDeclared")}</p>
          ) : (
            <ul className="mt-3.5 flex flex-col gap-2.5 text-[12.5px]">
              {constraints.map((c, i) => (
                <li key={`${c.nombre}-${i}`} className="flex flex-wrap gap-x-3 gap-y-0.5">
                  <span className="min-w-[140px] font-mono font-semibold">{c.nombre}</span>
                  <span className="min-w-0 flex-1 text-[var(--ink-muted)]">{c.descripcion || "—"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

// ── Columna derecha ──────────────────────────────────────────────────────────────

export function ModelAside({
  model,
  spec,
  onOpenTab,
  onDeleted,
}: {
  model: DomainModelGroup;
  spec: DomainModelSpec | null;
  onOpenTab: (tab: "editor" | "test") => void;
  onDeleted: () => void;
}) {
  const t = useT();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const versionsDesc = [...model.versions].sort((a, b) => compareSemver(b.version, a.version));
  const versionCount = model.versions.length;
  const phyAdapter = model.versions[versionCount - 1]?.phy_adapter ?? null;

  async function handleDelete() {
    setDeleting(true);
    try {
      await removeDomainModel(model.name);
      toast.success(t("domainModels.card.deleted", { name: model.name }));
      setConfirmDelete(false);
      onDeleted();
    } catch (err) {
      const code = err instanceof DomainModelApiError ? err.code : "deleteFailed";
      const detail = err instanceof DomainModelApiError ? err.detail : "";
      toast.error(t(`domainModels.errors.${code}`), { description: detail || undefined });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <aside aria-label={t("domainModels.layout.asideLabel")} className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
      <section className={chrome.card + " p-[18px]"}>
        <h2 className="text-sm font-semibold">{t("domainModels.layout.benchTitle")}</h2>
        <p className="mt-1.5 text-[12.5px] leading-normal text-[var(--ink-muted)]">{t("domainModels.layout.benchBody")}</p>
        <div className="mt-3.5 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!spec}
            onClick={() => onOpenTab("test")}
            className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] disabled:opacity-50"
            style={{ background: "var(--electric)", color: "var(--surface-0)" }}
          >
            <FlaskConical size={14} aria-hidden="true" />
            {t("domainModels.layout.benchOpen")}
          </button>
          <button type="button" disabled={!spec} onClick={() => onOpenTab("editor")} className={SECONDARY}>
            <PencilLine size={14} aria-hidden="true" />
            {t("domainModels.layout.openEditor")}
          </button>
        </div>
      </section>

      <section className={chrome.card + " p-[18px]"}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t("domainModels.layout.versionsTitle")}</h2>
          <span className="text-[11.5px] text-[var(--ink-dim)]">{t("domainModels.layout.versionsImmutable")}</span>
        </div>
        <ol className="mt-3.5 flex flex-col">
          {versionsDesc.map((v, i) => {
            const isLatest = i === 0;
            const isLast = i === versionsDesc.length - 1;
            return (
              <li key={v.version} className="flex gap-3">
                <span aria-hidden="true" className="flex flex-col items-center pt-1">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={isLatest ? { background: "var(--accent)" } : { border: "1.5px solid #5B6B7A" }}
                  />
                  {!isLast ? <span className="mt-1 w-px flex-1 bg-[#2E3846]" /> : null}
                </span>
                <span className={"flex min-w-0 flex-col gap-0.5 " + (isLast ? "" : "pb-3.5")}>
                  <span className={"font-mono text-[13px] font-semibold " + (isLatest ? "text-[var(--accent)]" : "")}>
                    {v.version}
                  </span>
                  <span className="truncate font-mono text-[11.5px] text-[var(--ink-dim)]" title={v.sha256}>
                    {isLatest
                      ? t("domainModels.layout.latestPublished")
                      : isLast
                        ? t("domainModels.layout.firstVersion")
                        : ""}{" "}
                    · {v.sha256 ? v.sha256.slice(0, 8) : "—"}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-xs text-[var(--ink-dim)]">{t("domainModels.detail.immutableNote")}</p>
      </section>

      {spec && (spec.fidelity_ladder ?? []).length > 0 ? (
        <section className={chrome.card + " p-[18px]"}>
          <h2 className="text-sm font-semibold">{t("domainModels.layout.ladderTitle")}</h2>
          <ol className="mt-3.5 flex flex-col gap-2">
            {spec.fidelity_ladder.map((level) => {
              const cheap = level.costo === "barato";
              return (
                <li
                  key={level.nombre}
                  className={
                    "rounded-[10px] border bg-[var(--surface-1)] p-3 " +
                    (cheap ? "border-[var(--border)]" : "border-dashed border-[#3A2E14]")
                  }
                >
                  <span className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{level.nombre}</span>
                    <StatusPill tone={cheap ? "ok" : "warn"}>
                      {cheap ? t("domainModels.layout.costCheap") : t("domainModels.layout.costExpensive")}
                    </StatusPill>
                  </span>
                  {level.descripcion ? (
                    <span className="mt-1.5 block text-xs leading-snug text-[var(--ink-muted)]">{level.descripcion}</span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      <section className={chrome.card + " p-[18px]"}>
        <h2 className="text-sm font-semibold">{t("domainModels.layout.actionsTitle")}</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {phyAdapter ? (
            <button type="button" onClick={() => openPhyModel(phyAdapter)} className={SECONDARY}>
              <ExternalLink size={14} aria-hidden="true" />
              {t("domainModels.phy.open")}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[rgba(239,68,68,0.45)] px-3.5 text-sm font-medium text-[var(--error)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
          >
            <Trash2 size={14} aria-hidden="true" />
            {t("domainModels.card.deleteTitle")}
          </button>
        </div>
      </section>

      {/* Diálogo destructivo — significado EXACTO del UI-SPEC + botón verbo+sustantivo. */}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="max-w-md" style={{ background: "var(--surface-2)", color: "var(--ink-primary)" }}>
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}>
              {t("domainModels.card.deleteTitle")}
            </DialogTitle>
            <DialogDescription style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}>
              {t(versionCount === 1 ? "domainModels.card.deleteBodyOne" : "domainModels.card.deleteBodyOther", {
                name: model.name,
                count: versionCount,
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="rounded-lg px-4 py-2 text-[length:var(--text-sm)] font-semibold transition-all disabled:opacity-50"
              style={{ background: "var(--error)", color: "var(--surface-0)" }}
            >
              {deleting ? t("domainModels.card.deleting") : t("domainModels.card.deleteConfirm")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-lg px-4 py-2 text-[length:var(--text-sm)] font-medium transition-all"
              style={{ background: "transparent", color: "var(--ink-muted)", border: "1px solid var(--surface-3)" }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
