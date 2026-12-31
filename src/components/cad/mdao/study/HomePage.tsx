"use client";

// Entrada del MDAO: la pregunta primero y, al lado, lo que está en marcha y lo ya calculado de todos los motores.

import { useMemo, useState } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { duration, num, percent, type StudyKind, type StudyList, type StudyRow } from "@/lib/mdaoStudies";
import { Button, Card, COLORS, Dot, Failure, FOCUS, LINE, Table, Title, body, figure, input, small, strong } from "./ui";

const WING = "M4 24c8-5 20-7 32-6-9 4-22 7-32 6z";
const ICONS: Record<StudyKind, React.ReactNode> = {
  aero: <><path d={WING} /><path d="M8 13c6-4 14-5 22-4" strokeDasharray="2 4" /></>,
  sens: <><path d="M6 32h28M6 32V8M10 28 32 12" /><circle cx="21" cy="20" r="3" /></>,
  shape: <><path d={WING} /><path d="M14 12V5M24 11V4M12 7l2-2 2 2M22 6l2-2 2 2" /></>,
  system: <><circle cx="9" cy="28" r="2.5" /><circle cx="17" cy="19" r="2.5" /><circle cx="26" cy="23" r="2.5" /><circle cx="31" cy="11" r="2.5" /><path d="M6 34h28" /></>,
  scenario: <><rect x="6" y="8" width="28" height="24" rx="3" /><path d="M6 16h28M14 8v24" /></>,
};
const ORDER: StudyKind[] = ["aero", "sens", "shape", "system", "scenario"];

export function HomePage({ list, onAsk, onOpen, onRetry }: { list: StudyList | null | "error"; onAsk: (kind: StudyKind) => void; onOpen: (row: StudyRow) => void; onRetry: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const [query, setQuery] = useState("");
  const rows = useMemo(() => (list && list !== "error" ? list.studies : []), [list]);
  const shown = rows.filter((r) => (r.title ?? "").toLowerCase().includes(query.trim().toLowerCase()));
  const running = rows.filter((r) => r.state === "running");

  const headline = (r: StudyRow): string => {
    const d = r.data;
    if (r.kind === "aero") return typeof d.max_displacement_m === "number" ? t("mdao.study.deflection", { v: num(d.max_displacement_m * 1e3, 2, locale) }) : "—";
    if (r.kind === "shape") return d.to == null ? "—" : `${t(`mdao.study.problem.${d.objective === "mass" ? "mass" : "cd"}`)}: ${percent(d.from, d.to, locale)}`;
    if (r.kind === "system") return d.to == null ? "—" : `${d.qoi}: ${num(d.from, 2, locale)} → ${num(d.to, 2, locale)}`;
    if (r.kind === "sens") return t("mdao.study.quantities", { f: Number(d.functions), p: Number(d.parameters) });
    return t("mdao.study.scenarioOf", { model: String(d.model ?? "—") });
  };
  const state = (r: StudyRow) => {
    const doubt = r.kind === "system" && r.state === "done" && r.data.confirmed === false;
    const color = doubt ? COLORS.warn : { running: COLORS.run, done: COLORS.ok, stopped: COLORS.idle, failed: COLORS.stop }[r.state];
    return <span className="inline-flex items-center gap-2 whitespace-nowrap"><Dot color={color} />{t(doubt ? "mdao.study.unconfirmed" : `mdao.study.state.${r.state}`)}</span>;
  };

  return (
    <div className="mx-auto flex w-full max-w-[1384px] flex-wrap items-start gap-8 px-2 py-4">
      <section className="flex min-w-0 flex-col gap-2" style={{ flex: "1 1 420px" }}>
        <Title hint={t("mdao.study.askHint")}>{t("mdao.study.ask")}</Title>
        <div className="mt-2 flex flex-col">
          {ORDER.map((kind, i) => (
            <button key={kind} type="button" data-testid={`ask-${kind}`} onClick={() => onAsk(kind)} className={`grid gap-x-3.5 gap-y-1 py-4 text-left hover:brightness-125 ${FOCUS}`} style={{ gridTemplateColumns: "40px minmax(0,1fr)", borderBottom: i < ORDER.length - 1 ? LINE : undefined }}>
              <svg aria-hidden="true" width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="var(--electric-bright)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="row-span-2">{ICONS[kind]}</svg>
              <span style={{ ...strong, fontSize: "16px", lineHeight: "24px" }}>{t(`mdao.study.q.${kind}.name`)}</span>
              <span style={body}>{t(`mdao.study.q.${kind}.what`)} <span style={{ color: small.color }}>{t("mdao.study.startsFrom", { what: t(`mdao.study.q.${kind}.from`) })}</span></span>
            </button>
          ))}
        </div>
      </section>
      <section className="flex min-w-0 flex-col gap-5" style={{ flex: "1.35 1 520px" }}>
        {running.map((r) => (
          <Card key={r.id} tone="active" title={r.title ?? t("mdao.study.untitled")} aside={<Button onClick={() => onOpen(r)}>{t("mdao.study.follow")}</Button>}>
            <p style={body}>{t(`mdao.study.kind.${r.kind}`)}{r.kind === "shape" ? ` · ${t("mdao.study.run.step", { k: Number(r.data.step), n: Number(r.data.steps) })}` : r.kind === "aero" ? ` · ${r.data.lap ? t("mdao.study.run.lap", { k: Number(r.data.lap) }) : t("mdao.study.run.rigid")}` : ""}</p>
          </Card>
        ))}
        <Card title={t("mdao.study.list")} aside={rows.length > 4 ? <input style={{ ...input, maxWidth: 260 }} aria-label={t("mdao.study.search")} placeholder={t("mdao.study.search")} value={query} onChange={(e) => setQuery(e.target.value)} /> : null}>
          {list === null ? <p style={body} aria-busy="true">{t("mdao.study.loading")}</p> : null}
          {list === "error" ? <Failure>{t("mdao.study.loadError")}{" "}<button type="button" className={FOCUS} style={{ textDecoration: "underline" }} onClick={onRetry}>{t("mdao.study.retry")}</button></Failure> : null}
          {list && list !== "error" && list.unread.length ? <Failure>{t("mdao.study.unread", { which: list.unread.map((k) => t(`mdao.study.kind.${k}`)).join(", ") })}</Failure> : null}
          {list && list !== "error" && rows.length === 0 ? <p style={body}>{t("mdao.study.none")}</p> : null}
          {rows.length && !shown.length ? <p style={body}>{t("mdao.study.noMatch")}</p> : null}
          {shown.length ? (
            <Table
              min={600}
              head={(["name", "kind", "state", "result", "time"] as const).map((c) => t(`mdao.study.col.${c}`))}
              rows={shown.map((r) => ({
                key: `${r.kind}-${r.id}`,
                cells: [
                  <button key="n" type="button" onClick={() => onOpen(r)} className={`text-left ${FOCUS}`} style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>{r.title ?? t("mdao.study.untitled")}</button>,
                  <span key="k" style={body}>{t(`mdao.study.kind.${r.kind}`)}</span>,
                  state(r),
                  <span key="h" style={{ ...figure, fontSize: "13px" }}>{headline(r)}</span>,
                  <span key="t" className="whitespace-nowrap" style={{ ...figure, fontSize: "13px" }}>{duration(r.seconds, locale)}</span>,
                ],
              }))}
            />
          ) : null}
        </Card>
      </section>
    </div>
  );
}
