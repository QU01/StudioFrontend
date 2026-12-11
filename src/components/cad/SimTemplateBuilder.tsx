"use client";

// SimTemplateBuilder — fase 30 del CFD: construir a mano, desde una corrida CFD/FEM que ya resuelve, la plantilla
// `sim-template/1.0` del nivel caro de un Modelo de Dominio. Se elige el modelo; cada θ se mapea a un parámetro
// del generador o a un campo del solver; los grupos de caras se fijan por plano o caja; cada QoI recibe un
// extractor; cada restricción, su regla. Comprobar valida contra el modelo y los contratos reales sin lanzar
// nada; Probar corre un punto real frente al nivel barato; Publicar crea una versión nueva del modelo.

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  compareSemver,
  getDomainModelVersion,
  listDomainModels,
  type DomainModelGroup,
  type DomainModelSpec,
} from "@/lib/domainModels";
import {
  attachTemplate,
  checkTemplate,
  getTemplateDraft,
  smokeTemplate,
  type CatalogEntry,
  type CheckResult,
  type ExtractorSpec,
  type FaceGroup,
  type FieldError,
  type SimEngine,
  type SimTemplateDoc,
  type SmokeResult,
  type TemplateDraft,
} from "@/lib/simTemplates";

const PLANES = ["xmin", "xmax", "ymin", "ymax", "zmin", "zmax"] as const;
const REPORT = "__report__";

const input: CSSProperties = {
  background: "var(--surface-1)", color: "var(--ink-primary)", border: "1px solid var(--surface-3)",
  borderRadius: 6, padding: "4px 6px", fontSize: 12, minWidth: 0,
};
const mono: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: 12 };
const th: CSSProperties = { textAlign: "left", fontSize: 11, color: "var(--ink-dim)", padding: "4px 8px 4px 0", fontWeight: 500 };
const td: CSSProperties = { padding: "4px 8px 4px 0", verticalAlign: "top", fontSize: 12, color: "var(--ink-muted)" };

function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-primary)" }}>{title}</span>
      {hint ? <span style={{ fontSize: 12, color: "var(--ink-dim)" }}>{hint}</span> : null}
      {children}
    </div>
  );
}

function Errors({ errors }: { errors: FieldError[] }) {
  if (!errors.length) return null;
  return (
    <ul className="flex flex-col gap-1" style={{ fontSize: 12, color: "var(--error)" }}>
      {errors.map((e, i) => (
        <li key={i}><span style={mono}>{e.campo}</span> · {e.mensaje}</li>
      ))}
    </ul>
  );
}

const num = (s: string): number | null => {
  const v = Number(s.replace(",", "."));
  return s.trim() !== "" && Number.isFinite(v) ? v : null;
};

function bumpMinor(v: string): string {
  const [a, b] = v.split(".").map((x) => Number.parseInt(x, 10));
  return Number.isFinite(a) && Number.isFinite(b) ? `${a}.${b + 1}.0` : `${v}-sim`;
}

interface ExtractorChoice {
  key: string; // etiqueta del catálogo o REPORT
  path: string;
  unit: string;
  point: string;
  index: string;
}

function toExtractor(name: string, c: ExtractorChoice, catalog: CatalogEntry[], engine: SimEngine): ExtractorSpec | null {
  if (c.key === REPORT) {
    return { name, kind: "report", engine, path: c.path || null, unit: c.unit || null };
  }
  const base = catalog.find((e) => e.label === c.key)?.extractor;
  if (!base) return null;
  const ex: ExtractorSpec = { ...base, name };
  if (base.point !== undefined && base.point !== null) {
    const p = c.point.split(/[;\s]+|,(?=\s)/).map((s) => num(s)).filter((v): v is number => v !== null);
    ex.point = p.length === 3 ? p : base.point;
  }
  if (base.kind === "fem_mode") ex.index = Math.max(1, Number.parseInt(c.index || "1", 10) || 1);
  return ex;
}

function ExtractorPicker({ value, onChange, catalog, t }: {
  value: ExtractorChoice; onChange: (v: ExtractorChoice) => void; catalog: CatalogEntry[];
  t: (k: string, v?: Record<string, string | number>) => string;
}) {
  const base = catalog.find((e) => e.label === value.key)?.extractor;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <select style={input} value={value.key} onChange={(e) => onChange({ ...value, key: e.target.value })}>
        {catalog.map((c) => <option key={c.label} value={c.label}>{c.label}</option>)}
        <option value={REPORT}>{t("designWorkflows.sim.builder.reportPath")}</option>
      </select>
      {value.key === REPORT ? (
        <>
          <input style={{ ...input, width: 210 }} placeholder={`${t("designWorkflows.sim.builder.path")} · results.body_groups.0.mass`}
                 value={value.path} onChange={(e) => onChange({ ...value, path: e.target.value })} />
          <input style={{ ...input, width: 64 }} placeholder={t("designWorkflows.sim.builder.unit")}
                 value={value.unit} onChange={(e) => onChange({ ...value, unit: e.target.value })} />
        </>
      ) : null}
      {base && base.point ? (
        <input style={{ ...input, width: 140 }} placeholder={`${t("designWorkflows.sim.builder.point")} x y z`}
               value={value.point} onChange={(e) => onChange({ ...value, point: e.target.value })} />
      ) : null}
      {base && base.kind === "fem_mode" ? (
        <input style={{ ...input, width: 52 }} placeholder={t("designWorkflows.sim.builder.index")}
               value={value.index} onChange={(e) => onChange({ ...value, index: e.target.value })} />
      ) : null}
    </div>
  );
}

export function SimTemplateBuilder({ engine, runId }: { engine: SimEngine; runId: string }) {
  const t = useT();
  const [started, setStarted] = useState(false);
  const [draft, setDraft] = useState<TemplateDraft | null | undefined>(undefined);
  const [models, setModels] = useState<DomainModelGroup[]>([]);
  const [modelRef, setModelRef] = useState("");
  const [spec, setSpec] = useState<DomainModelSpec | null>(null);
  const [level, setLevel] = useState(engine === "fem" ? "FEM" : "CFD");
  const [descripcion, setDescripcion] = useState("");
  const [thetaMap, setThetaMap] = useState<Record<string, { path: string; unit: string; custom: boolean }>>({});
  const [groups, setGroups] = useState<FaceGroup[]>([]);
  const [qoiEx, setQoiEx] = useState<Record<string, ExtractorChoice>>({});
  const [extras, setExtras] = useState<{ name: string; choice: ExtractorChoice }[]>([]);
  const [rules, setRules] = useState<Record<string, { quantity: string; op: "<=" | ">="; limit: string; scale: string }>>({});
  const [costPrior, setCostPrior] = useState("");
  const [verify, setVerify] = useState(true);
  const [maxCand, setMaxCand] = useState("2");
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState<"check" | "smoke" | "publish" | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [smoke, setSmoke] = useState<SmokeResult | null>(null);
  const [published, setPublished] = useState<{ ref?: string; errors?: FieldError[] } | null>(null);

  // Borrador y modelos al empezar (el panel no hace nada hasta que se pide).
  useEffect(() => {
    if (!started) return;
    let cancelled = false;
    void Promise.all([getTemplateDraft(engine, runId), listDomainModels()]).then(([d, ms]) => {
      if (cancelled) return;
      setDraft(d);
      setModels(ms);
      if (d) {
        setGroups(d.face_groups.map((g) => ({ ...g, selector: { ...g.selector } })));
        if (d.estimate_s_per_point) setCostPrior(String(Math.max(1, Math.round(d.estimate_s_per_point))));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [started, engine, runId]);

  const catalog = useMemo(() => draft?.catalog ?? [], [draft]);
  const defaultChoice = (): ExtractorChoice => ({ key: catalog[0]?.label ?? REPORT, path: "", unit: "", point: "0 0 0", index: "1" });

  // Al elegir el modelo: su spec y propuestas iniciales (θ → parámetro del generador con el mismo nombre).
  async function pickModel(ref: string) {
    setModelRef(ref);
    setCheck(null);
    setSmoke(null);
    setPublished(null);
    const [name, ver] = ref.split("@");
    const detail = ref ? await getDomainModelVersion(name, ver) : null;
    const s = detail?.spec ?? null;
    setSpec(s);
    if (!s || !draft) return;
    setVersion(bumpMinor(ver));
    const tm: Record<string, { path: string; unit: string; custom: boolean }> = {};
    for (const v of s.theta_vars) {
      const hit = draft.paths.find((p) => p.path.split(".").pop()?.toLowerCase() === v.nombre.toLowerCase());
      tm[v.nombre] = { path: hit?.path ?? "", unit: v.unidad || hit?.unit || "1", custom: false };
    }
    setThetaMap(tm);
    setQoiEx(Object.fromEntries(s.qois.map((q) => [q.nombre, defaultChoice()])));
    setRules(Object.fromEntries(s.constraints.map((c) => [c.nombre, { quantity: s.qois[0]?.nombre ?? "", op: "<=" as const, limit: "", scale: "1" }])));
    setExtras([]);
  }

  const doc: SimTemplateDoc | null = useMemo(() => {
    if (!draft || !spec) return null;
    const mesh = draft.template.mesh ? { ...draft.template.mesh, face_groups: groups.map((g) => ({ name: g.name, type: g.type, selector: g.selector })) } : null;
    const extractors: ExtractorSpec[] = [];
    for (const q of spec.qois) {
      const ex = toExtractor(q.nombre, qoiEx[q.nombre] ?? defaultChoice(), catalog, engine);
      if (ex) extractors.push(ex);
    }
    for (const x of extras) {
      const ex = x.name ? toExtractor(x.name, x.choice, catalog, engine) : null;
      if (ex) extractors.push(ex);
    }
    return {
      schema: "sim-template/1.0",
      engine,
      template: { ...draft.template, mesh },
      theta_map: spec.theta_vars.map((v) => ({ theta: v.nombre, path: thetaMap[v.nombre]?.path ?? "", unit: thetaMap[v.nombre]?.unit || null })),
      extractors,
      constraints: spec.constraints.map((c) => {
        const r = rules[c.nombre];
        return { constraint: c.nombre, quantity: r?.quantity ?? "", op: r?.op ?? "<=", limit: num(r?.limit ?? "") ?? Number.NaN,
                 scale: num(r?.scale ?? "") ?? 1 };
      }),
      cost_prior_s: num(costPrior),
      verification: { recommended: verify, max_candidates: Math.max(1, Number.parseInt(maxCand, 10) || 1) },
    };
    // defaultChoice depende sólo del catálogo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, spec, groups, qoiEx, extras, thetaMap, rules, costPrior, verify, maxCand, catalog, engine]);

  const body = () => ({ model_ref: modelRef, level, descripcion, sim_template: doc as SimTemplateDoc });

  async function run(kind: "check" | "smoke" | "publish") {
    if (!doc) return;
    setBusy(kind);
    if (kind === "check") setCheck(await checkTemplate(body()));
    if (kind === "smoke") setSmoke(await smokeTemplate(body()));
    if (kind === "publish") {
      const r = await attachTemplate({ ...body(), version });
      setPublished("model_ref" in r ? { ref: r.model_ref } : { errors: r.errors });
    }
    setBusy(null);
  }

  if (!started) {
    return (
      <div className="flex flex-col gap-2" data-testid="sim-template-builder">
        <p style={{ fontSize: 12, color: "var(--ink-muted)", lineHeight: 1.45 }}>{t("designWorkflows.sim.builder.intro")}</p>
        <button onClick={() => setStarted(true)} className="self-start rounded-md px-3 py-1.5"
                style={{ fontSize: 12, border: "1px solid var(--electric)", color: "var(--electric)", background: "transparent" }}>
          {t("designWorkflows.sim.builder.start")}
        </button>
      </div>
    );
  }
  if (draft === undefined) {
    return <p style={{ fontSize: 12, color: "var(--ink-dim)" }}><Loader2 size={12} className="inline animate-spin" /> {t("designWorkflows.sim.builder.loading")}</p>;
  }
  if (draft === null) return <p style={{ fontSize: 12, color: "var(--error)" }}>{t("designWorkflows.sim.builder.noDraft")}</p>;

  const cad = draft.template.cad as { generator_ref?: string } | null;
  const quantities = [...(spec?.qois.map((q) => q.nombre) ?? []), ...extras.map((x) => x.name).filter(Boolean)];
  const levelExists = !!spec?.fidelity_ladder.some((l) => l.nombre === level);
  const smokeTheta = smoke?.theta ? Object.entries(smoke.theta).map(([k, v]) => `${k}=${Number(v.toPrecision(4))}`).join(", ") : "";

  return (
    <div className="flex flex-col gap-4" data-testid="sim-template-builder">
      {draft.warnings.length ? (
        <ul style={{ fontSize: 12, color: "var(--warning)" }}>{draft.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
      ) : null}
      <p style={{ ...mono, color: "var(--ink-muted)" }}>
        {cad?.generator_ref ? t("designWorkflows.sim.builder.geometryCad", { ref: cad.generator_ref }) : t("designWorkflows.sim.builder.geometryFixed")}
      </p>

      <Block title={t("designWorkflows.sim.builder.model")} hint={t("designWorkflows.sim.builder.modelHint")}>
        <div className="flex flex-wrap items-center gap-2">
          <select style={input} value={modelRef} onChange={(e) => void pickModel(e.target.value)}>
            <option value="">{t("designWorkflows.sim.builder.pickModel")}</option>
            {models.flatMap((g) => [...g.versions].sort((a, b) => compareSemver(b.version, a.version)).map((v) => (
              <option key={`${v.name}@${v.version}`} value={`${v.name}@${v.version}`}>{v.name}@{v.version}</option>
            )))}
          </select>
          <label style={{ fontSize: 12, color: "var(--ink-dim)" }}>{t("designWorkflows.sim.builder.level")}</label>
          <input style={{ ...input, width: 80 }} value={level} onChange={(e) => setLevel(e.target.value)} />
          <input style={{ ...input, flex: 1, minWidth: 160 }} placeholder={t("designWorkflows.sim.builder.description")}
                 value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
        </div>
        {levelExists ? <span style={{ fontSize: 12, color: "var(--warning)" }}>{t("designWorkflows.sim.builder.levelReplace")}</span> : null}
      </Block>

      {spec ? (
        <>
          <Block title={t("designWorkflows.sim.builder.thetaTitle")} hint={t("designWorkflows.sim.builder.thetaHint")}>
            <table style={{ borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={th}>{t("designWorkflows.sim.builder.colTheta")}</th>
                <th style={th}>{t("designWorkflows.sim.builder.colPath")}</th>
                <th style={th}>{t("designWorkflows.sim.builder.colUnit")}</th>
              </tr></thead>
              <tbody>
                {spec.theta_vars.map((v) => {
                  const m = thetaMap[v.nombre] ?? { path: "", unit: v.unidad, custom: false };
                  const set = (p: Partial<typeof m>) => setThetaMap({ ...thetaMap, [v.nombre]: { ...m, ...p } });
                  const known = draft.paths.some((p) => p.path === m.path);
                  return (
                    <tr key={v.nombre}>
                      <td style={{ ...td, ...mono, color: "var(--ink-primary)" }}>{v.nombre}<br /><span style={{ color: "var(--ink-dim)" }}>[{v.min}, {v.max}] {v.unidad}</span></td>
                      <td style={td}>
                        <select style={{ ...input, maxWidth: 300 }} value={m.custom || (!known && m.path) ? "__custom__" : m.path}
                                onChange={(e) => e.target.value === "__custom__" ? set({ custom: true }) : set({ path: e.target.value, custom: false })}>
                          <option value="">{t("designWorkflows.sim.builder.unmapped")}</option>
                          {draft.paths.map((p) => (
                            <option key={p.path} value={p.path}>
                              {p.path}{p.unit ? ` · ${p.unit}` : ""}{p.min != null && p.max != null ? ` · [${p.min}, ${p.max}]` : ""}
                            </option>
                          ))}
                          <option value="__custom__">{t("designWorkflows.sim.builder.custom")}</option>
                        </select>
                        {m.custom || (!known && m.path) ? (
                          <input style={{ ...input, ...mono, marginLeft: 6, width: 200 }} placeholder={t("designWorkflows.sim.builder.pathPlaceholder")}
                                 value={m.path} onChange={(e) => set({ path: e.target.value })} />
                        ) : null}
                      </td>
                      <td style={td}><input style={{ ...input, width: 70 }} value={m.unit} onChange={(e) => set({ unit: e.target.value })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Block>

          {groups.length ? (
            <Block title={t("designWorkflows.sim.builder.groupsTitle")} hint={t("designWorkflows.sim.builder.groupsHint")}>
              {groups.map((g, gi) => {
                const kind = g.selector.plane ? "plane" : g.selector.bbox ? "bbox" : "faces";
                const set = (sel: FaceGroup["selector"]) => setGroups(groups.map((x, i) => (i === gi ? { ...x, selector: sel, by_face_ids: !!sel.faces } : x)));
                return (
                  <div key={g.name} className="flex flex-wrap items-center gap-1.5">
                    <span style={{ ...mono, color: "var(--ink-primary)", minWidth: 70 }}>{g.name}</span>
                    <select style={input} value={kind} onChange={(e) => set(e.target.value === "plane" ? { plane: "zmin" }
                      : e.target.value === "bbox" ? { bbox: [0, 0, 0, 0, 0, 0] } : { faces: g.selector.faces ?? [] })}>
                      <option value="plane">{t("designWorkflows.sim.builder.plane")}</option>
                      <option value="bbox">{t("designWorkflows.sim.builder.bbox")}</option>
                      <option value="faces">{t("designWorkflows.sim.builder.faces")}</option>
                    </select>
                    {kind === "plane" ? (
                      <select style={input} value={g.selector.plane ?? "zmin"} onChange={(e) => set({ plane: e.target.value as (typeof PLANES)[number] })}>
                        {PLANES.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    ) : kind === "bbox" ? (
                      (g.selector.bbox ?? [0, 0, 0, 0, 0, 0]).map((v, k) => (
                        <input key={k} style={{ ...input, width: 58 }} defaultValue={String(v)}
                               onBlur={(e) => {
                                 const b = [...(g.selector.bbox ?? [0, 0, 0, 0, 0, 0])];
                                 b[k] = num(e.target.value) ?? 0;
                                 set({ bbox: b });
                               }} />
                      ))
                    ) : (
                      <span style={{ fontSize: 12, color: "var(--warning)" }}>{(g.selector.faces ?? []).join(", ")} · {t("designWorkflows.sim.builder.facesWarn")}</span>
                    )}
                  </div>
                );
              })}
            </Block>
          ) : null}

          <Block title={t("designWorkflows.sim.builder.extractorsTitle")}>
            {spec.qois.map((q) => (
              <div key={q.nombre} className="flex flex-wrap items-center gap-2">
                <span style={{ ...mono, color: "var(--ink-primary)", minWidth: 70 }}>{q.nombre}{q.unidad ? ` (${q.unidad})` : ""}</span>
                <ExtractorPicker t={t} catalog={catalog} value={qoiEx[q.nombre] ?? defaultChoice()}
                                 onChange={(v) => setQoiEx({ ...qoiEx, [q.nombre]: v })} />
              </div>
            ))}
          </Block>

          <Block title={t("designWorkflows.sim.builder.extraTitle")}>
            {extras.map((x, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input style={{ ...input, ...mono, width: 110 }} placeholder={t("designWorkflows.sim.builder.name")} value={x.name}
                       onChange={(e) => setExtras(extras.map((y, k) => (k === i ? { ...y, name: e.target.value.replace(/[^A-Za-z0-9_]/g, "_") } : y)))} />
                <ExtractorPicker t={t} catalog={catalog} value={x.choice}
                                 onChange={(v) => setExtras(extras.map((y, k) => (k === i ? { ...y, choice: v } : y)))} />
                <button style={{ fontSize: 12, color: "var(--ink-dim)" }} onClick={() => setExtras(extras.filter((_, k) => k !== i))}>
                  {t("designWorkflows.sim.builder.remove")}
                </button>
              </div>
            ))}
            <button className="self-start" style={{ fontSize: 12, color: "var(--electric)" }}
                    onClick={() => setExtras([...extras, { name: "", choice: defaultChoice() }])}>
              + {t("designWorkflows.sim.builder.addExtra")}
            </button>
          </Block>

          {spec.constraints.length ? (
            <Block title={t("designWorkflows.sim.builder.constraintsTitle")} hint={t("designWorkflows.sim.builder.constraintsHint")}>
              <table style={{ borderCollapse: "collapse" }}>
                <thead><tr>
                  {(["colConstraint", "colQuantity", "colOp", "colLimit", "colScale"] as const).map((k) => (
                    <th key={k} style={th}>{t(`designWorkflows.sim.builder.${k}`)}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {spec.constraints.map((c) => {
                    const r = rules[c.nombre] ?? { quantity: "", op: "<=" as const, limit: "", scale: "1" };
                    const set = (p: Partial<typeof r>) => setRules({ ...rules, [c.nombre]: { ...r, ...p } });
                    return (
                      <tr key={c.nombre}>
                        <td style={{ ...td, ...mono, color: "var(--ink-primary)" }} title={c.descripcion}>{c.nombre}</td>
                        <td style={td}>
                          <select style={input} value={r.quantity} onChange={(e) => set({ quantity: e.target.value })}>
                            {quantities.map((q) => <option key={q} value={q}>{q}</option>)}
                          </select>
                        </td>
                        <td style={td}>
                          <select style={input} value={r.op} onChange={(e) => set({ op: e.target.value as "<=" | ">=" })}>
                            <option value="<=">≤</option><option value=">=">≥</option>
                          </select>
                        </td>
                        <td style={td}><input style={{ ...input, width: 90 }} value={r.limit} onChange={(e) => set({ limit: e.target.value })} /></td>
                        <td style={td}><input style={{ ...input, width: 70 }} value={r.scale} onChange={(e) => set({ scale: e.target.value })} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Block>
          ) : null}

          <Block title={t("designWorkflows.sim.builder.optionsTitle")}>
            <div className="flex flex-wrap items-center gap-3" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              <label className="flex items-center gap-1.5">{t("designWorkflows.sim.builder.costPrior")}
                <input style={{ ...input, width: 70 }} value={costPrior} onChange={(e) => setCostPrior(e.target.value)} /></label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} />
                {t("designWorkflows.sim.builder.verify")}
              </label>
              <label className="flex items-center gap-1.5">{t("designWorkflows.sim.builder.maxCandidates")}
                <input style={{ ...input, width: 44 }} value={maxCand} onChange={(e) => setMaxCand(e.target.value)} /></label>
            </div>
          </Block>

          <div className="flex flex-wrap items-center gap-2">
            {(["check", "smoke"] as const).map((k) => (
              <button key={k} disabled={!!busy} onClick={() => void run(k)} className="rounded-md px-3 py-1.5"
                      style={{ fontSize: 12, border: "1px solid var(--surface-3)", color: "var(--ink-primary)", opacity: busy ? 0.6 : 1 }}>
                {busy === k ? <Loader2 size={12} className="inline animate-spin" /> : null}{" "}
                {busy === k ? t(`designWorkflows.sim.builder.${k === "check" ? "checking" : "smoking"}`) : t(`designWorkflows.sim.builder.${k}`)}
              </button>
            ))}
            <span style={{ fontSize: 12, color: "var(--ink-dim)", marginLeft: 8 }}>{t("designWorkflows.sim.builder.newVersion")}</span>
            <input style={{ ...input, width: 80 }} value={version} onChange={(e) => setVersion(e.target.value)} />
            <button disabled={!!busy || !version} onClick={() => void run("publish")} className="rounded-md px-3 py-1.5"
                    style={{ fontSize: 12, border: "1px solid var(--electric)", color: "var(--electric)", opacity: busy ? 0.6 : 1 }}>
              {busy === "publish" ? t("designWorkflows.sim.builder.publishing") : t("designWorkflows.sim.builder.publish")}
            </button>
          </div>

          {check ? (check.ok
            ? <p style={{ fontSize: 12, color: "var(--success)" }}>{t("designWorkflows.sim.builder.checkOk")}</p>
            : <Errors errors={check.errors} />) : null}

          {smoke ? (
            !smoke.ok ? <Errors errors={smoke.errors} /> : (
              <div className="flex flex-col gap-1">
                <span style={{ fontSize: 12, color: "var(--ink-primary)" }}>{t("designWorkflows.sim.builder.smokeTitle", { theta: smokeTheta })}</span>
                {smoke.sim?.run_id ? (
                  <span style={{ ...mono, color: "var(--ink-dim)" }}>
                    {t("designWorkflows.sim.builder.smokeRun", { id: smoke.sim.run_id, s: Number((smoke.sim.cost_s ?? 0).toFixed(1)) })}
                  </span>
                ) : null}
                {smoke.no_data ? (
                  <span style={{ fontSize: 12, color: "var(--warning)" }}>
                    {t("designWorkflows.sim.builder.smokeNoData", { code: smoke.no_data.code, message: smoke.no_data.message })}
                  </span>
                ) : (
                  <table style={{ borderCollapse: "collapse" }}>
                    <thead><tr>
                      <th style={th}>{t("designWorkflows.sim.colQoi")}</th>
                      <th style={th}>{t("designWorkflows.sim.colExpensive")}</th>
                      <th style={th}>{t("designWorkflows.sim.colCheap")}</th>
                    </tr></thead>
                    <tbody>
                      {(smoke.rows ?? []).map((r) => (
                        <tr key={r.qoi}>
                          <td style={{ ...td, ...mono }}>{r.qoi}</td>
                          <td style={{ ...td, ...mono }}>{Number(r.expensive.toPrecision(4))}</td>
                          <td style={{ ...td, ...mono }}>{r.cheap == null ? "—" : Number(r.cheap.toPrecision(4))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )
          ) : null}

          {published ? (published.ref
            ? <p style={{ fontSize: 12, color: "var(--success)" }}>{t("designWorkflows.sim.builder.published", { ref: published.ref })}</p>
            : <Errors errors={published.errors ?? []} />) : null}

          <details>
            <summary style={{ fontSize: 12, color: "var(--ink-dim)", cursor: "pointer" }}>{t("designWorkflows.sim.builder.json")}</summary>
            <pre style={{ ...mono, fontSize: 11, color: "var(--ink-muted)", whiteSpace: "pre-wrap", maxHeight: 320, overflow: "auto" }}>
              {JSON.stringify(doc, null, 2)}
            </pre>
          </details>
        </>
      ) : null}
    </div>
  );
}
