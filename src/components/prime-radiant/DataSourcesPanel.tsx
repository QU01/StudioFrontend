"use client";
// Fuentes de datos estructurados de Prime Radiant (ADR 0015): credenciales y series por pregunta.
import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { prApi, type DataSource, type DataSourcesStatus, type EvidenceDoc, type SeriesRef } from "@/lib/primeRadiant";

const field =
  "mt-1.5 block h-10 w-full rounded-lg border border-[var(--surface-3)] bg-[var(--surface-1)] px-3 text-sm text-[var(--ink-primary)] [color-scheme:dark]";
const label = "block text-xs text-[var(--ink-muted)]";
const ghost =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[var(--surface-3)] px-3 text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-3)] disabled:cursor-not-allowed disabled:opacity-40";
const chip = "inline-flex items-center gap-1.5 rounded-full border border-[var(--surface-3)] px-2.5 py-0.5 text-[11.5px]";
const SOURCES: DataSource[] = ["fred", "worldbank", "imf", "acled"];
const ACLED_TYPES = ["all", "Battles", "Violence against civilians", "Explosions/Remote violence", "Riots", "Protests", "Strategic developments"];

export const seriesKey = (s: SeriesRef) => s.source + ":" + s.id + (s.country ? ":" + s.country : "");

export function DataSourcesPanel({ onChanged }: { onChanged?: (status: DataSourcesStatus) => void }) {
  const t = useT();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => t("primeRadiant.situations.data." + k, v), [t]);
  const { locale } = useLocale();
  const [status, setStatus] = useState<DataSourcesStatus | null>(null);
  const [fredKey, setFredKey] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);

  const apply = useCallback((s: DataSourcesStatus) => {
    setStatus(s);
    onChanged?.(s);
  }, [onChanged]);
  useEffect(() => {
    void prApi<DataSourcesStatus>("/data-sources").then(apply).catch((e) => setError(String(e.message ?? e)));
  }, [apply]);

  async function act(fn: () => Promise<DataSourcesStatus>) {
    setError("");
    setBusy(true);
    try {
      apply(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const day = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", { dateStyle: "medium" }).format(new Date(iso)) : "—";

  return (
    <details className="rounded-[14px] border border-[var(--border)] bg-[var(--surface-2)] px-5 py-4">
      <summary className="cursor-pointer text-[14px] font-semibold">
        {tr("title")}
        {status && (
          <span className="ml-2 text-[12px] font-normal text-[var(--ink-muted)]">
            {status.enabled.length ? tr("enabled", { sources: status.enabled.join(", ") }) : tr("none")}
          </span>
        )}
      </summary>
      <p className="mt-2 max-w-[80ch] text-[12.5px] text-[var(--ink-muted)]">{tr("intro")}</p>
      {error && <p role="alert" className="mt-2 text-[12.5px] text-[#FCA5A5]">{error}</p>}
      {status && (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div>
            {status.fred.configured ? (
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="text-[#86EFAC]">{tr("fredSet")}</span>
                {status.fred.from_env && <span className="text-[var(--ink-dim)]">{tr("fredEnv")}</span>}
                {!status.fred.from_env && (
                  <button type="button" className={ghost} disabled={busy} onClick={() => void act(() => prApi("/data-sources/fred", "DELETE"))}>
                    {tr("disconnect")}
                  </button>
                )}
              </div>
            ) : (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(async () => {
                    const s = await prApi<DataSourcesStatus>("/data-sources/fred", "PUT", { api_key: fredKey.trim() });
                    setFredKey("");
                    return s;
                  });
                }}
              >
                <label className={label + " min-w-0 flex-1"}>
                  {tr("fredKey")}
                  <input type="password" autoComplete="off" className={field} value={fredKey} onChange={(e) => setFredKey(e.target.value)} />
                </label>
                <button type="submit" className={ghost} disabled={busy || fredKey.trim().length !== 32}>{tr("fredSave")}</button>
              </form>
            )}
          </div>
          <div>
            {status.acled.configured ? (
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="text-[#86EFAC]">{tr("acledConnected", { email: status.acled.email ?? "", date: day(status.acled.expires_at) })}</span>
                <button type="button" className={ghost} disabled={busy} onClick={() => void act(() => prApi("/data-sources/acled", "DELETE"))}>
                  {tr("disconnect")}
                </button>
              </div>
            ) : (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(async () => {
                    const s = await prApi<DataSourcesStatus>("/data-sources/acled", "POST", { email: email.trim(), password });
                    setPassword("");
                    return s;
                  });
                }}
              >
                <div className="flex flex-wrap gap-2">
                  <label className={label + " min-w-0 flex-1"}>
                    {tr("acledEmail")}
                    <input type="email" autoComplete="username" className={field} value={email} onChange={(e) => setEmail(e.target.value)} />
                  </label>
                  <label className={label + " min-w-0 flex-1"}>
                    {tr("acledPassword")}
                    <input type="password" autoComplete="current-password" className={field} value={password} onChange={(e) => setPassword(e.target.value)} />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" className={ghost} disabled={busy || !email.trim() || !password}>{tr("acledConnect")}</button>
                  <span className="text-[11.5px] text-[var(--ink-dim)]">{tr("acledNote")}</span>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </details>
  );
}

/** Series of one question in the decomposition review: list, check, remove and add. */
export function SeriesEditor({
  value,
  enabled,
  onChange,
}: {
  value: SeriesRef[];
  enabled: DataSource[];
  onChange: (next: SeriesRef[]) => void;
}) {
  const t = useT();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => t("primeRadiant.situations.data." + k, v), [t]);
  const [source, setSource] = useState<DataSource>("fred"),
    [id, setId] = useState(""),
    [country, setCountry] = useState("");
  const [preview, setPreview] = useState<Record<string, string>>({});

  async function check(s: SeriesRef) {
    const key = seriesKey(s);
    try {
      const doc = await prApi<EvidenceDoc>("/data-sources/preview", "POST", { series: s });
      setPreview((p) => ({ ...p, [key]: doc.summary }));
    } catch (e) {
      setPreview((p) => ({ ...p, [key]: e instanceof Error ? e.message : String(e) }));
    }
  }

  const ready = !!id.trim() && (source === "fred" || !!country.trim()) && value.length < 4;
  return (
    <div className="mt-2.5">
      <div className="text-xs text-[var(--ink-muted)]">{tr("series")}</div>
      <ul className="mt-1.5 flex flex-col gap-1.5">
        {value.map((s, i) => {
          const key = seriesKey(s);
          return (
            <li key={key} className="flex flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className={chip + (enabled.includes(s.source) ? "" : " opacity-60")}>
                  <span className="font-mono">{key}</span>
                  {!enabled.includes(s.source) && <span className="text-[#FCD34D]">· {tr("sourceDisabled")}</span>}
                </span>
                {s.label && <span className="text-[11.5px] text-[var(--ink-dim)]">{s.label}</span>}
                <button type="button" className="text-[12px] text-[var(--accent)] hover:underline" onClick={() => void check(s)}>{tr("preview")}</button>
                <button type="button" className="text-[12px] text-[var(--ink-muted)] hover:underline" onClick={() => onChange(value.filter((_, k) => k !== i))}>
                  {t("primeRadiant.situations.review.remove")}
                </button>
              </span>
              {preview[key] && (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--surface-1)] p-2 text-[11.5px] text-[var(--ink-muted)]">{preview[key]}</pre>
              )}
            </li>
          );
        })}
      </ul>
      {value.length < 4 && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className={label}>
            {tr("source")}
            <select className={field + " h-9 w-32"} value={source} onChange={(e) => { setSource(e.target.value as DataSource); setId(""); setCountry(""); }}>
              {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className={label + " min-w-0 flex-[1_1_160px]"}>
            {tr("id")}
            {source === "acled" ? (
              <select className={field + " h-9"} value={id} onChange={(e) => setId(e.target.value)}>
                <option value="" disabled>—</option>
                {ACLED_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            ) : (
              <input className={field + " h-9 font-mono"} placeholder={tr("hints." + source)} value={id} onChange={(e) => setId(e.target.value)} />
            )}
          </label>
          {source !== "fred" && (
            <label className={label + " min-w-0 flex-[1_1_120px]"}>
              {tr("country")}
              <input className={field + " h-9"} placeholder={tr("countryHints." + source)} value={country} onChange={(e) => setCountry(e.target.value)} />
            </label>
          )}
          <button
            type="button"
            className={ghost}
            disabled={!ready}
            onClick={() => {
              const next: SeriesRef = { source, id: id.trim(), ...(source === "fred" ? {} : { country: source === "acled" ? country.trim() : country.trim().toUpperCase() }) };
              if (!value.some((v) => seriesKey(v) === seriesKey(next))) onChange([...value, next]);
              setId("");
              setCountry("");
            }}
          >
            {tr("add")}
          </button>
        </div>
      )}
    </div>
  );
}
