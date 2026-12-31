"use client";

// Seguimiento y resultados de un estudio lanzado: el lazo aeroelástico o la optimización de forma.

import { useLocale, useT } from "@/lib/i18n";
import { isActive as aeroActive, type AeroJob } from "@/lib/aeroelastic";
import { change, isActive as shapeActive, plot, type ShapeJob, type ShapePoint } from "@/lib/mdaoShape";
import { closing, duration, markdown, num, percent, type Locale } from "@/lib/mdaoStudies";
import { openInCad } from "@/stores/cadNavigation";
import { Button, Card, COLORS, Dot, Failure, Table, Title, Warning, body, figure, small, strong } from "./ui";

const mono = { ...figure, fontSize: "13px" };
const seconds = (job: { started_at?: string; finished_at?: string }) => (job.started_at && job.finished_at ? (Date.parse(job.finished_at) - Date.parse(job.started_at)) / 1000 : null);
type Timed = { started_at?: string; finished_at?: string };
const open = (runId: string | null | undefined, solveRunId: string | null | undefined) => { if (runId && solveRunId) openInCad({ kind: "mesh", runId, solveRunId }); };

function Head({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-end justify-between gap-4"><Title hint={hint}>{title}</Title><div className="flex flex-wrap gap-2.5">{children}</div></div>;
}

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${name.replace(/[\\/:*?"<>|]+/g, "-")}.md` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── gráfica del objetivo ────────────────────────────────────────────────────

const W = 560, H = 150;
function StepChart({ points, title, digits }: { points: ShapePoint[]; title: string; digits: number }) {
  const t = useT();
  const { locale } = useLocale();
  const drawn = plot(points, W, H);
  if (!drawn) return null;
  const color = (v: ShapePoint["verdict"]) => (v === "violates" ? "var(--warning)" : v === "start" || v === "best" || v === "valid" ? "var(--electric)" : "#94A6B1");
  const stepName = (k: number) => (k ? t("mdao.study.run.step", { k, n: points.at(-1)!.k }) : t("mdao.study.run.start"));
  return (
    <svg role="img" aria-label={`${title}: ${drawn.dots.map((d) => `${stepName(d.k)} ${num(d.value, digits, locale)}`).join(", ")}`} viewBox={`-78 -12 ${W + 96} ${H + 44}`} style={{ width: "100%", display: "block" }}>
      {(drawn.max === drawn.min ? [[H / 2, drawn.max]] : [[0, drawn.max], [H, drawn.min]]).map(([y, v]) => <g key={y}><line x1={0} x2={W} y1={y} y2={y} stroke="rgba(255,255,255,0.10)" /><text x={-10} y={y + 4} textAnchor="end" fill="#94A6B1" fontFamily="var(--quasar-font-mono)" fontSize="12">{num(v, digits, locale)}</text></g>)}
      <path d={drawn.best} fill="none" stroke="var(--electric)" strokeWidth={2} strokeLinejoin="round" />
      {drawn.dots.map((d) => (
        <g key={d.k}>
          <title>{`${stepName(d.k)} · ${num(d.value, digits, locale)} · ${t(`mdao.shape.verdict.${d.verdict}`)}`}</title>
          <circle cx={d.x} cy={d.y} r={5} fill={d.verdict === "rejected" || d.verdict === "violates" ? "var(--surface-1)" : color(d.verdict)} stroke={color(d.verdict)} strokeWidth={2} />
          <text x={d.x} y={H + 26} textAnchor="middle" fill="#94A6B1" fontFamily="var(--quasar-font-sans)" fontSize="12">{d.k}</text>
        </g>
      ))}
    </svg>
  );
}

const VERDICT = { start: COLORS.idle, checking: COLORS.run, best: COLORS.ok, valid: COLORS.ok, violates: COLORS.warn, rejected: COLORS.idle, failed: COLORS.stop } as const;

function StepTable({ job }: { job: ShapeJob }) {
  const t = useT();
  const { locale } = useLocale();
  const q = (k: string) => t(`mdao.study.result.q.${k}`);
  return (
    <Table
      min={560}
      head={[t("mdao.shape.stepCol"), t("mdao.shape.verdictCol"), q("cd"), q("cl"), q("stress")]}
      rows={job.points.map((p) => ({
        key: String(p.k),
        cells: [
          p.k ? t("mdao.shape.stepName", { k: p.k }) : t("mdao.study.run.start"),
          <span key="v" className="inline-flex items-center gap-2" title={p.error}><Dot color={VERDICT[p.verdict]} />{t(`mdao.shape.verdict.${p.verdict}`)}</span>,
          <span key="cd" style={mono}>{num(p.cd, 5, locale)}</span>, <span key="cl" style={mono}>{num(p.cl, 4, locale)}</span>,
          <span key="s" style={mono}>{num(p.max_von_mises === undefined ? undefined : p.max_von_mises / 1e6, 2, locale)}</span>,
        ],
      }))}
    />
  );
}

// ── seguimiento ─────────────────────────────────────────────────────────────

function Bars({ job }: { job: AeroJob }) {
  const t = useT();
  const { locale } = useLocale();
  const tol = job.request.tolerance;
  const lap = (k: number) => (k ? t("mdao.study.run.lap", { k }) : t("mdao.study.run.rigid"));
  const live = aeroActive(job.status) && job.current?.run_id.startsWith("cn-") ? job.current.lap : null;
  return (
    <Card title={t("mdao.study.run.closing")}>
      <div className="flex flex-col gap-3">
        {[...job.laps.map((l) => ({ k: l.k, w: l.k ? closing(l.residual, tol) : 0, text: l.k ? `${num(l.residual * 100, l.residual < 1e-3 ? 4 : 2, locale)} %` : "—" })), ...(live !== null ? [{ k: live, w: null, text: t("mdao.study.run.ongoing") }] : [])].map((r) => (
          <div key={r.k} className="grid items-center gap-3" style={{ gridTemplateColumns: "84px minmax(0,1fr) 90px" }}>
            <span style={{ ...body, color: "var(--ink-primary)" }}>{lap(r.k)}</span>
            <span aria-hidden="true" className="h-2 overflow-hidden rounded" style={{ background: "var(--surface-3)" }}><span className={`block h-2 rounded ${r.w === null ? "animate-pulse" : ""}`} style={{ width: `${r.w === null ? 100 : Math.max(2, r.w * 100)}%`, background: r.w === null ? "var(--electric-dim)" : "var(--electric)" }} /></span>
            <span className="text-right" style={mono}>{r.text}</span>
          </div>
        ))}
      </div>
      <p style={small}>{t("mdao.study.run.closingHint", { tol: num(tol * 100, Math.max(0, Math.round(-Math.log10(tol)) - 2), locale) })}</p>
    </Card>
  );
}

function airText(t: ReturnType<typeof useT>, now: { iteration?: number | null; drop_orders?: number | null }, locale: Locale) {
  return now.iteration ? t("mdao.study.run.air", { i: now.iteration, d: num(now.drop_orders, 1, locale) }) : t("mdao.study.run.preparing");
}

export function AeroRun({ job, busy, onStop, onResult }: { job: AeroJob; busy: boolean; onStop: () => void; onResult: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const live = aeroActive(job.status), now = job.current;
  return (
    <>
      <Head title={t("mdao.study.run.title")} hint={live ? t("mdao.study.run.hint") : undefined}>{live ? <Button danger disabled={busy} onClick={onStop}>{t("mdao.study.run.stop")}</Button> : <Button main onClick={onResult}>{t("mdao.study.run.seeResult")}</Button>}</Head>
      <Card tone={live ? "active" : undefined} title={live ? (!now ? t(job.laps.length ? "mdao.study.run.solid" : "mdao.study.run.preparing") : now.run_id.startsWith("f-") ? t("mdao.study.run.solid") : now.lap ? t("mdao.study.run.lap", { k: now.lap }) : t("mdao.study.run.rigid")) : t(`mdao.aero.status.${job.status}`)}>
        {live && now?.run_id.startsWith("cn-") ? <p aria-live="polite" style={{ ...figure, fontSize: "14px" }}>{airText(t, now, locale)}</p> : null}
        {job.error ? <Failure>{`${job.error.message}\n${t("mdao.study.result.resume")}`}</Failure> : null}
      </Card>
      {job.laps.length ? <Bars job={job} /> : null}
      {job.laps.length ? <Card title={t("mdao.study.result.compare")}><Laps job={job} /></Card> : null}
    </>
  );
}

function Laps({ job }: { job: AeroJob }) {
  const t = useT();
  const { locale } = useLocale();
  const q = (k: string) => t(`mdao.study.result.q.${k}`);
  return <Table head={[t("mdao.aero.lap"), q("defl"), q("cl"), q("cd")]} rows={job.laps.map((l) => ({ key: String(l.k), cells: [l.k ? l.k : t("mdao.study.run.rigid"), <span key="d" style={mono}>{num(l.max_displacement_m * 1e3, 2, locale)}</span>, <span key="l" style={mono}>{num(l.cl, 4, locale)}</span>, <span key="c" style={mono}>{num(l.cd, 5, locale)}</span>] }))} />;
}

export function ShapeRun({ job, busy, onStop, onResult }: { job: ShapeJob; busy: boolean; onStop: () => void; onResult: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const live = shapeActive(job.status), now = job.current;
  const drag = job.request.objective === "cd";
  const title = !live ? t(`mdao.shape.status.${job.status}`) : now?.step ? t("mdao.study.run.step", { k: now.step, n: job.request.steps }) : t("mdao.study.run.start");
  const phase = now?.phase ?? "preparing";
  return (
    <>
      <Head title={t("mdao.study.run.title")} hint={live ? t("mdao.study.run.hint") : undefined}>
        {job.points.length > 1 || !live ? <Button main={!live} onClick={onResult}>{t(live ? "mdao.study.run.seeSoFar" : "mdao.study.run.seeResult")}</Button> : null}
        {live ? <Button danger disabled={busy} onClick={onStop}>{t("mdao.study.run.stop")}</Button> : null}
      </Head>
      <Card tone={live ? "active" : undefined} title={title}>
        {live ? (
          <ol className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
            {(["preparing", "adjoint", "loop"] as const).map((p) => {
              const on = p === phase;
              return <li key={p} aria-current={on ? "step" : undefined} className="flex flex-col pt-2.5" style={{ borderTop: `4px solid ${on ? "var(--electric)" : "#3A4656"}` }}><span style={{ ...strong, color: on ? "var(--ink-primary)" : "#94A6B1" }}>{t(`mdao.study.run.phase.${p}`)}</span>{on ? <span aria-live="polite" style={small}>{p === "adjoint" && now?.function ? t(`mdao.shape.functions.${now.function}`) : p === "loop" && now ? `${now.lap ? t("mdao.study.run.lap", { k: now.lap }) : t("mdao.study.run.rigid")}: ${airText(t, now, locale)}` : ""}</span> : null}</li>;
            })}
          </ol>
        ) : null}
        {job.error && job.status !== "cancelled" ? <Failure>{`${job.error.message}\n${t("mdao.study.result.resume")}`}</Failure> : null}
      </Card>
      {job.points.length > 1 ? <Card title={t("mdao.study.result.perStep", { what: t(`mdao.study.result.q.${drag ? "cd" : "mass"}`) })}><StepChart points={job.points} title={t(`mdao.study.result.q.${drag ? "cd" : "mass"}`)} digits={drag ? 5 : 4} /></Card> : null}
      {job.points.length ? <Card><StepTable job={job} /></Card> : null}
    </>
  );
}

// ── resultados ──────────────────────────────────────────────────────────────

function Hero({ items }: { items: [string, string, string?][] }) {
  return <Card><div className="flex flex-wrap gap-x-10 gap-y-4">{items.map(([k, v, s], i) => <div key={k} className="flex flex-col"><span style={body}>{k}</span><span style={{ ...figure, fontSize: i ? "24px" : "40px", lineHeight: "50px", fontWeight: 600 }}>{v}</span>{s ? <span style={small}>{s}</span> : null}</div>)}</div></Card>;
}

function See({ items }: { items: [string, () => void][] }) {
  const t = useT();
  return <Card title={t("mdao.study.result.see")}><p style={body}>{t("mdao.study.result.seeHint")}</p><div className="flex flex-wrap gap-2.5">{items.map(([label, go]) => <Button key={label} onClick={go}>{label}</Button>)}</div></Card>;
}

function Doubt({ first }: { first: boolean }) {
  const t = useT();
  return <Warning title={t("mdao.study.result.notFigure")}>{first ? t("mdao.study.result.firstOrder") : ""} {t("mdao.study.result.notFine")}</Warning>;
}

export function AeroResult({ job, onAgain, onSens, onShape }: { job: AeroJob; onAgain: () => void; onSens: (loopId: string | null) => void; onShape: (jobId: string) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const f = job.final, r = (k: string) => t(`mdao.study.result.${k}`), q = (k: string) => t(`mdao.study.result.q.${k}`);
  if (!f) return <><Head title={r("title")}><Button onClick={onAgain}>{r("again")}</Button></Head><Failure>{`${t("mdao.study.result.notDone", { state: t(`mdao.aero.status.${job.status}`) })}${job.error ? `\n${job.error.message}` : ""}\n${r("resume")}`}</Failure></>;
  const rigid = job.laps[0], last = job.laps.at(-1), took = seconds(job as Timed);
  const rows: [string, unknown, unknown, number][] = [[q("cl"), rigid?.cl, f.cl, 4], [q("cd"), rigid?.cd, f.cd, 5], [q("defl"), 0, f.max_displacement_m * 1e3, 2]];
  const cells = rows.map(([k, a, b, d]) => [k, num(a, d, locale), num(b, d, locale), a === 0 ? "—" : percent(a, b, locale)]);
  const head = ["", r("rigid"), r("deformed"), r("change")];
  const report = () => save(job.title, markdown(job.title, [[r("deflection"), `${num(f.max_displacement_m * 1e3, 2, locale)} mm`], [r("stress"), f.max_von_mises === null ? "—" : `${num(f.max_von_mises / 1e6, 1, locale)} MPa`], [r("safety"), num(f.min_safety_factor, 1, locale)], [t("mdao.study.steps.coupling.name"), `${job.laps.length} · ${num((last?.residual ?? 0) * 100, 4, locale)} %`], ["CFD", f.cfd_run_id], ["FEM", f.fem_run_id]], { head, rows: cells }, [...(job.request.order === 1 ? [r("firstOrder")] : []), ...f.warnings]));
  return (
    <>
      <Head title={r("title")} hint={took ? t("mdao.study.result.took", { time: duration(took, locale) }) : undefined}><Button onClick={report}>{r("report")}</Button><Button onClick={onAgain}>{r("again")}</Button></Head>
      <Hero items={[[r("deflection"), `${num(f.max_displacement_m * 1e3, 1, locale)} mm`], [r("liftLoss"), percent(f.cl_rigid, f.cl, locale), `CL ${num(f.cl_rigid, 3, locale)} → ${num(f.cl, 3, locale)}`], [r("stress"), f.max_von_mises === null ? "—" : `${num(f.max_von_mises / 1e6, 1, locale)} MPa`], [r("safety"), num(f.min_safety_factor, 1, locale)]]} />
      {job.request.order === 1 ? <Doubt first /> : null}
      <div className="flex flex-wrap gap-5">
        <div className="min-w-0" style={{ flex: "1.2 1 380px" }}><Card title={r("compare")}><Table min={400} head={head} rows={cells.map((c) => ({ key: c[0], cells: [c[0], ...c.slice(1).map((x, i) => <span key={i} style={mono}>{x}</span>)] }))} />{f.warnings.map((w) => <p key={w} style={small}>{w}</p>)}</Card></div>
        <div className="min-w-0" style={{ flex: "1 1 320px" }}><Bars job={job} /></div>
      </div>
      <See items={[[r("air"), () => open(f.cfd_mesh_run_id, f.cfd_run_id)], [r("solid"), () => open(f.fem_mesh_run_id, f.fem_run_id)], ...(rigid ? [[r("rigidAir"), () => open(f.cfd_mesh_run_id, rigid.cfd_run_id)] as [string, () => void]] : [])]} />
      <Card title={r("then")}><div className="flex flex-wrap gap-2.5"><Button main onClick={() => onShape(job.job_id)}>{r("toShape")}</Button><Button onClick={() => onSens((job as AeroJob & { aeroelastic_id?: string }).aeroelastic_id ?? null)}>{r("toSens")}</Button></div></Card>
    </>
  );
}

export function ShapeResult({ job, first, onAgain }: { job: ShapeJob; first: boolean; onAgain: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const r = (k: string) => t(`mdao.study.result.${k}`), q = (k: string) => t(`mdao.study.result.q.${k}`);
  const start = job.points[0];
  const best = [...job.points].reverse().find((p) => p.verdict === "best") ?? null;
  const drag = job.request.objective === "cd", took = seconds(job as Timed);
  const again = <Button onClick={onAgain}>{r("more")}</Button>;
  if (!start?.q) return <><Head title={r("title")}>{again}</Head><Failure>{`${t("mdao.study.result.notDone", { state: t(`mdao.shape.status.${job.status}`) })}${job.error ? `\n${job.error.message}` : ""}\n${r("resume")}`}</Failure></>;
  const mpa = (p: ShapePoint | null) => (p?.max_von_mises === undefined ? undefined : p.max_von_mises / 1e6), mm = (p: ShapePoint | null) => (p?.max_displacement_m === undefined ? undefined : p.max_displacement_m * 1e3);
  const rows: [string, unknown, unknown, number][] = [[q("cd"), start.cd, best?.cd, 5], [q("cl"), start.cl, best?.cl, 4], [q("mass"), start.mass, best?.mass, 4], [q("stress"), mpa(start), mpa(best), 2], [q("defl"), mm(start), mm(best), 2]];
  const cells = rows.map(([k, a, b, d]) => [k, num(a, d, locale), num(b, d, locale), percent(a, b, locale)]);
  const head = ["", r("start"), r("best"), r("change")];
  const text = best ? t("mdao.shape.improved", { k: best.k }) : t(job.final?.outcome === "infeasible" ? "mdao.shape.infeasible" : "mdao.shape.noImprovement");
  const report = () => save(job.title, markdown(job.title, [[t("mdao.study.steps.problem.name"), t(`mdao.study.goal.${job.request.objective}`)], [r("title"), text], [t("mdao.study.method.steps"), String(job.request.steps)], [t("mdao.study.method.air"), String(job.runs)], ...(best ? [["CFD", best.cfd_run_id ?? "—"], ["FEM", best.fem_run_id ?? "—"]] as [string, string][] : [])], { head, rows: cells }, [...(first ? [r("firstOrder")] : []), r("notFine"), ...job.notes]));
  const gain = change(start.q, best?.q);
  return (
    <>
      <Head title={r("title")} hint={took ? t("mdao.study.result.took", { time: duration(took, locale) }) : undefined}><Button onClick={report}>{r("report")}</Button>{again}</Head>
      <Hero items={[[q(drag ? "cd" : "mass"), gain === null ? "—" : percent(start.q, best?.q, locale), text]]} />
      {best && drag ? <Doubt first={first} /> : null}
      <div className="flex flex-wrap gap-5">
        <div className="min-w-0" style={{ flex: "1.2 1 380px" }}><Card title={r("compareShape")}><Table min={400} head={head} rows={cells.map((c) => ({ key: c[0], cells: [c[0], ...c.slice(1).map((x, i) => <span key={i} style={mono}>{x}</span>)] }))} />{job.final?.stop ? <p style={small}>{t("mdao.shape.stopped", { why: job.final.stop })}</p> : null}</Card></div>
        <div className="min-w-0" style={{ flex: "1.1 1 360px" }}><Card title={t("mdao.study.result.perStep", { what: q(drag ? "cd" : "mass") })}><StepChart points={job.points} title={q(drag ? "cd" : "mass")} digits={drag ? 5 : 4} /></Card></div>
      </div>
      <Card><StepTable job={job} /></Card>
      <See items={[...(best ? [[r("air"), () => open(job.meshes?.cfd, best.cfd_run_id)], [r("solid"), () => open(job.meshes?.fem, best.fem_run_id)]] as [string, () => void][] : []), [r("startAir"), () => open(job.meshes?.cfd, start.cfd_run_id)]]} />
      {job.notes.length ? <Card>{job.notes.map((n) => <p key={n} style={small}>{n}</p>)}</Card> : null}
    </>
  );
}
