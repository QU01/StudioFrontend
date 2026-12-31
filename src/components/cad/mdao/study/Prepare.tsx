"use client";

// Pasos de preparación de un estudio: modelo, problema, acoplamiento, método y revisión.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { solidDefaults, solidsFor, type AeroOptions, type AeroRequest } from "@/lib/aeroelastic";
import type { LibraryMaterial } from "@/lib/fem";
import { estimate, startDefaults, variables, type ShapeAxis, type ShapeRequest, type ShapeStart } from "@/lib/mdaoShape";
import { num, POINT_PRESETS, type Check, type StepId } from "@/lib/mdaoStudies";
import { geometryLabel, getMeshPreview, type MeshPreview as MeshPreviewData } from "@/lib/meshing";
import { MeshPreview } from "../../mesh/MeshPreview";
import { Button, Card, Choice, Field, FOCUS, LINE, Mark, SANS, Title, Warning, body, figure, input, small, strong } from "./ui";

export interface AeroProps { req: AeroRequest; set: (patch: Partial<AeroRequest>) => void; options: AeroOptions; materials: LibraryMaterial[] }
export interface ShapeProps { req: ShapeRequest; set: (patch: Partial<ShapeRequest>) => void; starts: ShapeStart[]; from: AeroRequest | null }

const ROLE = { pushed: "#3AA0FF", fixed: "#F59E0B", other: "#6F8499" } as const;
type Role = keyof typeof ROLE;
const EMPTY: never[] = [];
const NONE = {};

/** La malla del sólido, con cada cara del color de su papel; pulsar una lo cambia. */
function Part({ meshId, wet, fixed, onRole }: { meshId: string; wet: string; fixed: string[]; onRole?: (group: string, role: Role) => void }) {
  const t = useT();
  const [loaded, setLoaded] = useState<{ id: string; data: MeshPreviewData | null } | null>(null);
  useEffect(() => {
    let live = true;
    if (meshId) void getMeshPreview(meshId).then((data) => live && setLoaded({ id: meshId, data }));
    return () => { live = false; };
  }, [meshId]);
  const data = loaded?.id === meshId ? loaded.data : null;
  const role = useMemo(() => (g: string): Role => (g === wet ? "pushed" : fixed.includes(g) ? "fixed" : "other"), [wet, fixed]);
  const names = useMemo(() => [...new Set((data?.groups ?? []).map((g) => g.selection ?? g.name))], [data]);
  const colors = useMemo(() => Object.fromEntries(names.map((g) => [g, ROLE[role(g)]])), [names, role]);
  if (loaded?.id === meshId && !data) return <p style={body}>{t("mdao.study.model.noPreview")}</p>;
  const pick = (face: string) => {
    const group = data?.groups.find((g) => g.name === face)?.selection ?? face;
    onRole?.(group, role(group) === "pushed" ? "fixed" : role(group) === "fixed" ? "other" : "pushed");
  };
  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="min-w-0 overflow-hidden rounded-lg" style={{ flex: "1.5 1 340px", height: 320, background: "var(--surface-0)" }}>
        <MeshPreview active preview={data} section={null} showSection={false} hidden={NONE} colors={colors} worst={EMPTY} showWorst={false} onPick={onRole ? pick : undefined} />
      </div>
      <ul className="flex min-w-0 flex-col gap-3" style={{ flex: "1 1 220px" }}>
        {names.map((g) => (
          <li key={g} className="flex items-start gap-2.5">
            <span aria-hidden="true" className="mt-1 shrink-0 rounded" style={{ width: 14, height: 14, background: ROLE[role(g)] }} />
            <span className="flex min-w-0 flex-col gap-1">
              <span style={strong}>{g}</span>
              {onRole ? (
                <select aria-label={g} style={{ ...input, minHeight: 34, fontFamily: SANS, fontSize: "13px" }} value={role(g)} onChange={(e) => onRole(g, e.target.value as Role)}>
                  {(["pushed", "fixed", "other"] as const).map((r) => <option key={r} value={r}>{t(`mdao.study.model.${r}`)}</option>)}
                </select>
              ) : <span style={body}>{t(`mdao.study.model.${role(g)}`)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const FirstOrder = () => { const t = useT(); return <Warning>{t("mdao.aero.firstOrderNote")}</Warning>; };

export function AeroModel({ req, set, options, materials }: AeroProps) {
  const t = useT();
  const { locale } = useLocale();
  const fluid = options.fluids.find((f) => f.run_id === req.cfd_run_id);
  const pairs = solidsFor(fluid, options.solids);
  const pair = pairs.find((p) => p.solid.run_id === req.fem_mesh_run_id);
  const setRole = (group: string, role: Role) => {
    const fixed = req.fixed_groups.filter((g) => g !== group);
    if (role === "pushed") set({ wet_group: group, fixed_groups: fixed });
    else set({ wet_group: req.wet_group === group ? "" : req.wet_group, fixed_groups: role === "fixed" ? [...fixed, group] : fixed });
  };
  return (
    <>
      <Title hint={t("mdao.study.model.hintAero")}>{t("mdao.study.model.title")}</Title>
      {options.fluids.length === 0 ? <Warning>{t("mdao.aero.noFluids")}</Warning> : null}
      {options.solids.length === 0 ? <Warning>{t("mdao.aero.noSolids")}</Warning> : null}
      {req.fem_mesh_run_id ? <Card title={geometryLabel(pair?.solid.geometry ?? "")}><Part meshId={req.fem_mesh_run_id} wet={req.wet_group} fixed={req.fixed_groups} onRole={setRole} /></Card> : null}
      <Card title={t("mdao.study.model.air")}>
        <div className="flex flex-wrap gap-4">
          <Field id="study-fluid" label={t("mdao.aero.source")} hint={t("mdao.aero.sourceHint")} grow="1.7 1 300px">
            <select id="study-fluid" style={input} value={req.cfd_run_id} onChange={(e) => {
              const next = options.fluids.find((f) => f.run_id === e.target.value);
              set({ cfd_run_id: e.target.value, alpha_deg: next?.alpha_deg ?? null, order: next?.order ?? 1, ...solidDefaults(solidsFor(next, options.solids)[0]?.solid) });
            }}>
              {options.fluids.map((f) => <option key={f.run_id} value={f.run_id}>{`${f.title ?? geometryLabel(f.geometry ?? "")} · M ${num(f.mach, 2, locale)} · ${num(f.alpha_deg, 1, locale)}°`}</option>)}
            </select>
          </Field>
          <Field id="study-alpha" label={t("mdao.aero.alpha")} hint={fluid && !fluid.alpha_free ? t("mdao.aero.alphaLocked") : undefined} grow="1 1 150px">
            <input id="study-alpha" type="number" step="0.5" min={-30} max={30} style={input} disabled={!fluid?.alpha_free} value={req.alpha_deg ?? ""} onChange={(e) => set({ alpha_deg: e.target.value === "" ? null : Number(e.target.value) })} />
          </Field>
          <Field id="study-order" label={t("mdao.aero.order")} grow="1 1 200px">
            <select id="study-order" style={input} value={req.order ?? 1} onChange={(e) => set({ order: e.target.value === "2" ? 2 : 1 })}>
              <option value={1}>{t("mdao.aero.order1")}</option><option value={2}>{t("mdao.aero.order2")}</option>
            </select>
          </Field>
        </div>
        {req.order === 1 ? <FirstOrder /> : null}
      </Card>
      <Card title={t("mdao.study.model.solid")}>
        <div className="flex flex-wrap gap-4">
          <Field id="study-solid" label={t("mdao.aero.solid")}>
            <select id="study-solid" style={input} value={req.fem_mesh_run_id} onChange={(e) => set(solidDefaults(options.solids.find((s) => s.run_id === e.target.value)))}>
              {pairs.map(({ solid, same }) => <option key={solid.run_id} value={solid.run_id}>{`${geometryLabel(solid.geometry ?? "")} · ${t(same ? "mdao.aero.samePart" : "mdao.aero.otherPart")} · ${solid.run_id}`}</option>)}
            </select>
          </Field>
          <Field id="study-material" label={t("mdao.aero.material")}>
            <select id="study-material" style={input} value={req.material} onChange={(e) => set({ material: e.target.value })}>
              {materials.map((m) => <option key={m.id} value={m.id}>{`${m.name} · ${num((m.E ?? 0) / 1e9, 1, locale)} GPa`}</option>)}
            </select>
          </Field>
        </div>
        {pair && !pair.same ? <Warning>{t("mdao.aero.otherPartWarn")}</Warning> : null}
      </Card>
    </>
  );
}

export function ShapeModel({ req, set, starts, from, onAero }: ShapeProps & { onAero: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const start = starts.find((s) => s.job_id === req.start_job_id);
  return (
    <>
      <Title hint={t("mdao.study.model.hintShape")}>{t("mdao.study.model.title")}</Title>
      {starts.length === 0 ? <Warning><p>{t("mdao.study.model.noStarts")}</p><Button className="mt-3" onClick={onAero}>{t("mdao.study.model.goAero")}</Button></Warning> : (
        <Card>
          <Field id="study-start" label={t("mdao.study.model.start")} hint={t("mdao.study.model.hardened")} grow="none">
            <select id="study-start" style={input} value={req.start_job_id} onChange={(e) => set(startDefaults(starts.find((s) => s.job_id === e.target.value), req.stress))}>
              {starts.map((s) => <option key={s.job_id} value={s.job_id}>{`${s.title} · CL ${num(s.cl, 3, locale)} · Cd ${num(s.cd, 4, locale)} · ${new Date(s.created_at).toLocaleString()}`}</option>)}
            </select>
          </Field>
          {from ? <Part meshId={from.fem_mesh_run_id} wet={from.wet_group} fixed={from.fixed_groups} /> : null}
          {start?.order === 1 ? <FirstOrder /> : null}
        </Card>
      )}
    </>
  );
}

const AXES: ShapeAxis[] = ["x", "y", "z"];

export function ShapeProblem({ req, set, starts }: ShapeProps) {
  const t = useT();
  const { locale } = useLocale();
  const start = starts.find((s) => s.job_id === req.start_job_id);
  const reach = start ? Math.max(1, Number((start.size_m * 1000 * 0.015).toPrecision(1))) : 10;
  return (
    <>
      <Title hint={t("mdao.study.problem.hint")}>{t("mdao.study.problem.title")}</Title>
      <Card title={t("mdao.study.problem.goal")}>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="study-goal" style={{ ...strong, fontSize: "16px", fontWeight: 500 }}>{t("mdao.study.problem.want")}</label>
          <select id="study-goal" style={{ ...input, width: "auto", minWidth: 200 }} value={req.objective} onChange={(e) => set({ objective: e.target.value as ShapeRequest["objective"] })}>
            <option value="cd">{t("mdao.study.problem.cd")}</option><option value="mass">{t("mdao.study.problem.mass")}</option>
          </select>
          {req.objective === "cd" && start ? <><span style={body}>{t("mdao.study.problem.now")}</span><b style={{ ...figure, fontSize: "16px" }}>{num(start.cd, 5, locale)}</b></> : null}
        </div>
      </Card>
      <Card title={t("mdao.study.problem.vars")} aside={<span style={small}>{t("mdao.study.problem.active", { n: variables(req) })}</span>}>
        <div className="flex flex-col gap-1"><h3 style={strong}>{t("mdao.study.problem.box")}</h3><p style={{ ...body, maxWidth: "70ch" }}>{t("mdao.study.problem.boxHint")}</p></div>
        <div className="flex flex-wrap gap-6">
          <fieldset className="flex min-w-0 flex-col gap-1.5" style={{ flex: "1 1 220px" }}>
            <legend style={{ ...strong, fontWeight: 500, paddingBottom: 6 }}>{t("mdao.study.problem.points")}</legend>
            <div className="flex gap-2">
              {POINT_PRESETS.map((p) => {
                const n = p[0] * p[1] * p[2], on = n === variables(req);
                return <Button key={n} aria-pressed={on} onClick={() => set({ points: p })} style={{ flex: 1, ...(on ? { background: "rgba(58,160,255,0.20)", borderColor: "var(--electric)" } : {}) }}>{n}</Button>;
              })}
            </div>
          </fieldset>
          <Field id="study-move" label={<span className="flex justify-between"><span>{t("mdao.study.problem.move")}</span><span style={figure}>± {num(req.max_move_mm, req.max_move_mm < 10 ? 1 : 0, locale)}</span></span>} hint={t("mdao.study.problem.moveHint")} grow="1.4 1 240px">
            <input id="study-move" type="range" min={reach / 50} max={reach} step={reach / 50} value={Math.min(req.max_move_mm, reach)} onChange={(e) => set({ max_move_mm: Number(Number(e.target.value).toPrecision(3)) })} style={{ width: "100%", minHeight: 32, accentColor: "var(--electric)" }} />
          </Field>
          <Field id="study-direction" label={t("mdao.study.problem.direction")} grow="0 1 110px">
            <select id="study-direction" style={input} value={req.direction} onChange={(e) => set({ direction: e.target.value as ShapeAxis })}>{AXES.map((a) => <option key={a}>{a}</option>)}</select>
          </Field>
        </div>
      </Card>
      <Card title={t("mdao.study.problem.limits")}>
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="flex min-w-0 flex-col gap-1.5" style={{ flex: "1 1 220px" }}><span style={{ ...strong, fontWeight: 500 }}>{t("mdao.study.problem.lift")}</span><span style={{ ...body, minHeight: 40, display: "flex", alignItems: "center" }}>{t("mdao.study.problem.liftRule", { v: num(start?.cl, 4, locale) })}</span></div>
          <Field id="study-stress" label={t("mdao.study.problem.stress")} hint={start?.min_safety_factor == null ? t("mdao.study.problem.noYield") : t("mdao.study.problem.safety", { v: num(start.min_safety_factor, 1, locale) })} grow="1.4 1 260px">
            <select id="study-stress" style={input} value={req.stress} onChange={(e) => set({ stress: e.target.value as ShapeRequest["stress"] })}>
              <option value="yield" disabled={start?.min_safety_factor == null}>{t("mdao.study.problem.yield")}</option><option value="keep">{t("mdao.study.problem.keep")}</option>
            </select>
          </Field>
        </div>
      </Card>
    </>
  );
}

// ── acoplamiento ────────────────────────────────────────────────────────────

const BLUE = "var(--electric-bright)", GOLD = "var(--warning)";
function Box({ x, y, title, sub, edge = "#3A4656" }: { x: number; y: number; title: string; sub: string; edge?: string }) {
  return (
    <g>
      <rect x={x} y={y} width="180" height="76" rx="10" fill="var(--surface-2)" stroke={edge} strokeWidth="1.5" />
      <text x={x + 90} y={y + 34} textAnchor="middle" fill="var(--ink-primary)" fontFamily={SANS} fontSize="15" fontWeight="600">{title}</text>
      <text x={x + 90} y={y + 55} textAnchor="middle" fill="var(--ink-muted)" fontFamily={SANS} fontSize="13">{sub}</text>
    </g>
  );
}
function Arrow({ d, color, text, x, y }: { d: string; color: string; text: string; x: number; y: number }) {
  const id = color === BLUE ? "study-head-loop" : "study-head-opt";
  return <g><path d={d} fill="none" stroke={color} strokeWidth="2" markerEnd={`url(#${id})`} /><text x={x} y={y} textAnchor="middle" fill="var(--ink-muted)" fontFamily={SANS} fontSize="13">{text}</text></g>;
}

export function Coupling({ points, tolerance, laps, onTolerance, onLaps }: { points: number | null; tolerance: number; laps: number; onTolerance?: (v: number) => void; onLaps?: (v: number) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const c = (k: string, v?: Record<string, number>) => t(`mdao.study.coupling.${k}`, v);
  const legend = (color: string, text: string) => <span className="inline-flex items-center gap-2" style={small}><span aria-hidden="true" style={{ width: 22, height: 2, background: color }} />{text}</span>;
  const alone = points === null;
  return (
    <>
      <Title hint={c("hint")}>{c("title")}</Title>
      <Card title={c(alone ? "pathAero" : "path")} aside={alone ? null : <span className="flex flex-wrap gap-4">{legend(BLUE, c("legendLoop"))}{legend(GOLD, c("legendOpt"))}</span>}>
        <svg role="img" aria-label={[c("air"), c("l.loads"), c("solid"), c("l.bend"), c("repeats")].join(", ")} viewBox={alone ? "540 10 220 350" : "10 10 750 350"} style={{ width: "100%", maxWidth: alone ? 260 : 780, margin: "0 auto", display: "block" }}>
          <defs>{([["study-head-loop", BLUE], ["study-head-opt", GOLD]] as const).map(([id, color]) => <marker key={id} id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8Z" fill={color} /></marker>)}</defs>
          {alone ? null : (
            <>
              <Arrow d="M200 68H288" color={GOLD} text={c("l.points")} x={245} y={92} /><Arrow d="M470 68H558" color={GOLD} text={c("l.surface")} x={515} y={92} />
              <Arrow d="M560 278H472" color={GOLD} text={c("l.balance")} x={515} y={302} /><Arrow d="M290 278H110V108" color={GOLD} text={c("l.gradients")} x={205} y={302} />
              <Box x={20} y={30} title={c("optimizer")} sub={c("optimizerSub")} edge={GOLD} /><Box x={290} y={30} title={c("shape")} sub={c("shapeSub", { n: points })} /><Box x={290} y={240} title={c("grads")} sub={c("gradsSub")} />
            </>
          )}
          <Arrow d="M620 106V238" color={BLUE} text={c("l.loads")} x={590} y={176} /><Arrow d="M680 240V108" color={BLUE} text={c("l.bend")} x={708} y={176} />
          <Box x={560} y={30} title={c("air")} sub={c("airSub")} edge="var(--electric)" /><Box x={560} y={240} title={c("solid")} sub={c("solidSub")} edge="var(--electric)" />
          <text x="650" y="344" textAnchor="middle" fill="var(--ink-muted)" fontFamily={SANS} fontSize="13">{c("repeats")}</text>
        </svg>
        <p style={small}>{c("kindNote")}</p>
      </Card>
      <Card title={c("close")}>
        {onTolerance && onLaps ? (
          <div className="flex flex-wrap gap-4">
            <Field id="study-tol" label={c("tolerance")}>
              <select id="study-tol" style={input} value={tolerance} onChange={(e) => onTolerance(Number(e.target.value))}>{[1e-2, 1e-3, 1e-4, 1e-5].map((v) => <option key={v} value={v}>{num(v * 100, Math.max(0, Math.round(-Math.log10(v)) - 2), locale)} %</option>)}</select>
            </Field>
            <Field id="study-laps" label={c("maxLaps")}><input id="study-laps" type="number" min={2} max={60} style={input} value={laps || ""} onChange={(e) => onLaps(Number(e.target.value))} /></Field>
          </div>
        ) : <p style={{ ...body, maxWidth: "72ch" }}>{c("fixedShape")}</p>}
      </Card>
    </>
  );
}

// ── método ──────────────────────────────────────────────────────────────────

export function ShapeMethod({ req, set, starts, time, onScenario }: ShapeProps & { time: string; onScenario: () => void }) {
  const t = useT();
  const cost = estimate(starts.find((s) => s.job_id === req.start_job_id), req);
  return (
    <>
      <Title hint={t("mdao.study.method.hint")}>{t("mdao.study.method.title")}</Title>
      <Card title={t("mdao.study.method.how")}>
        <Choice on title={t("mdao.study.method.gradient")}>{t("mdao.study.method.gradientHint")}</Choice>
        <p style={body}>{t("mdao.study.method.others")}{" "}<button type="button" onClick={onScenario} className={FOCUS} style={{ color: "#69B9FF", textDecoration: "underline" }}>{t("mdao.study.method.goScenario")}</button></p>
      </Card>
      <Card>
        <Field id="study-steps" label={<span className="flex justify-between"><span>{t("mdao.study.method.steps")}</span><span style={figure}>{req.steps}</span></span>} hint={t("mdao.study.method.stepsHint")} grow="none">
          <input id="study-steps" type="range" min={1} max={12} value={req.steps} onChange={(e) => set({ steps: Number(e.target.value) })} style={{ width: "100%", minHeight: 32, accentColor: "var(--electric)" }} />
        </Field>
        {cost ? (
          <div className="grid gap-4 pt-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", borderTop: LINE }}>
            {([[time, "time"], [String(cost.cfd), "air"], [String(cost.fem), "solid"], [String(cost.adjoints), "grads"]] as const).map(([v, k]) => <div key={k}><p style={{ ...figure, fontSize: "24px", lineHeight: "32px", fontWeight: 600 }}>{v}</p><p style={small}>{t(`mdao.study.method.${k}`)}</p></div>)}
          </div>
        ) : null}
      </Card>
      <Card title={t("mdao.study.method.trust")}>
        {(["verified", "fine"] as const).map((k) => <div key={k} className="flex items-start gap-3"><Mark level={k === "verified" ? "ok" : "warn"} /><p style={{ ...body, maxWidth: "70ch" }}>{t(`mdao.study.method.${k}`)}</p></div>)}
      </Card>
    </>
  );
}

// ── revisión ────────────────────────────────────────────────────────────────

export interface PlanRow { id: string; text: string; step: StepId }

export function Review({ rows, checks, name, onName, cpu, onCpu, costNote, busy, startable, error, onGo, onLaunch }: { rows: PlanRow[]; checks: Check[]; name: string; onName: (v: string) => void; cpu?: boolean; onCpu?: (v: boolean) => void; costNote: ReactNode; busy: boolean; startable: boolean; error: ReactNode; onGo: (s: StepId) => void; onLaunch: () => void }) {
  const t = useT();
  const [accepted, setAccepted] = useState(false);
  return (
    <>
      <Title hint={t("mdao.study.review.hint")}>{t("mdao.study.review.title")}</Title>
      <Card title={t("mdao.study.review.plan")}>
        <div className="flex flex-col">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap gap-x-5 gap-y-1 py-3" style={{ borderTop: LINE, fontFamily: SANS, fontSize: "14px", lineHeight: "21px" }}>
              <span style={{ flex: "0 0 130px", color: small.color }}>{t(`mdao.study.review.rows.${r.id}`)}</span>
              <span className="min-w-0" style={{ flex: "1 1 240px", color: "var(--ink-primary)" }}>{r.text}</span>
              <button type="button" onClick={() => onGo(r.step)} className={FOCUS} style={{ color: "#69B9FF", textDecoration: "underline", textUnderlineOffset: 3 }}>{t("mdao.study.review.change")}</button>
            </div>
          ))}
        </div>
      </Card>
      <Card title={t("mdao.study.review.checks")}>
        {checks.map((c) => <div key={c.id} className="flex items-start gap-3"><Mark level={c.level} /><span style={{ ...body, color: "var(--ink-primary)" }}>{t(`mdao.study.check.${c.id}.${c.level}`)}</span></div>)}
      </Card>
      <Card tone="active">
        <div className="flex flex-wrap items-end gap-4">
          <Field id="study-name" label={t("mdao.study.review.name")} grow="1 1 260px"><input id="study-name" maxLength={80} style={input} value={name} onChange={(e) => onName(e.target.value)} /></Field>
          <p className="min-w-0" style={{ ...body, flex: "1 1 220px" }}>{costNote}</p>
        </div>
        {onCpu ? <label className="flex items-start gap-3" style={body}><input type="checkbox" checked={!!cpu} onChange={(e) => onCpu(e.target.checked)} style={{ width: 20, height: 20, accentColor: "var(--electric)" }} />{t("mdao.study.review.cpu")}</label> : null}
        <label className="flex items-start gap-3" style={{ ...body, fontSize: "15px", color: "var(--ink-primary)" }}><input type="checkbox" data-testid="study-accept" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} style={{ width: 20, height: 20, accentColor: "var(--electric)" }} />{t("mdao.study.review.accept")}</label>
        {error}
        <div className="flex flex-wrap items-center gap-3">
          <Button main data-testid="study-launch" disabled={!accepted || !startable || busy} onClick={onLaunch}>{t("mdao.study.review.launch")}</Button>
          {!accepted ? <span style={small}>{t("mdao.study.review.needAccept")}</span> : null}
        </div>
      </Card>
    </>
  );
}
