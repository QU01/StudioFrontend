"use client";

import { useT } from "@/lib/i18n";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function number(value: unknown, unit: string): string {
  return typeof value === "number" && Number.isFinite(value) ? `${Number(value.toPrecision(6))} ${unit}` : "—";
}
function vector(value: unknown, unit: string): string {
  return Array.isArray(value) && value.length === 3 ? `[${value.map(v => number(v, "").trim()).join(", ")}] ${unit}` : "—";
}
function boundaryValues(value: unknown): string {
  const b = record(value);
  const out: string[] = [];
  for (const [k, unit] of [["p", "Pa"], ["p0", "Pa"], ["T", "K"], ["T0", "K"]]) {
    if (b[k] != null) out.push(`${k}: ${number(b[k], unit)}`);
  }
  if (b.velocity != null) out.push(`u: ${vector(b.velocity, "m/s")}`);
  if (b.direction != null) out.push(`direction: ${vector(b.direction, "(1)")}`);
  if (b.frame != null) out.push(String(b.frame));
  if (b.mass_flow != null) out.push(number(b.mass_flow, "kg/s"));
  if (b.equivalent_mass_flow != null) out.push(`× ${b.sectors} ≈ ${number(b.equivalent_mass_flow, "kg/s")}`);
  if (Array.isArray(b.state) && b.state.length === 5) {
    out.push(`p: ${number(b.state[0], "Pa")}`, `u: ${vector(b.state.slice(1,4), "m/s")}`, `T: ${number(b.state[4], "K")}`);
  }
  return out.join(" · ");
}

export function CfdNativeHitlContent({ payload }: { payload: Record<string, unknown> }) {
  const t = useT();
  const s = record(payload.summary), fluid = record(s.fluid), num = record(s.numerics);
  const conv = record(s.convergence), ref = record(s.reference);
  const warnings = Array.isArray(s.warnings) ? s.warnings.map(record) : [];
  const zones = Array.isArray(s.zones) ? s.zones.map(record) : [];
  const init = record(s.initialization), materials = record(s.system).materials;
  const frames = Object.entries(record(s.frame_rpm));
  const rows = [
    [t("cad.cfd.hitl.mesh"), `${String(s.mesh_run_id ?? "—")} · ${number(s.mesh_cells, t("cad.cfd.hitl.cells"))} · ${String(s.mode ?? "—")} · ${String(s.quality_verdict ?? "—")}`],
    [t("cad.cfd.hitl.physics"), `${String(s.physics ?? "—")} · Quasar ${String(s.solver_version ?? "—")}`],
    Array.isArray(materials)
      ? [t("cad.cfd.hitl.materials"), materials.map(record).map(m => `${m.id} (${m.catalog ?? m.model})`).join(", ")]
      : [t("cad.cfd.hitl.fluid"), `γ ${number(fluid.gamma, "(1)")} · R ${number(fluid.R, "J/(kg K)")} · ${String(fluid.viscosity_law ?? "—")} · μ ${number(fluid.mu, "Pa·s")} · Pr ${number(fluid.prandtl, "(1)")}`],
    ...frames.map(([id, rpm]) => [`MRF · ${id}`, number(rpm, "rpm")]),
    ...(init.kind === "rotor_ramp" && Array.isArray(init.stages_rpm) ? [
      [t("cad.cfd.hitl.ramp"), `${init.frame} · ${[...init.stages_rpm, init.target_rpm].join(" → ")} rpm`],
      [t("cad.cfd.hitl.preSteps"), `${init.stages_rpm.length} × ${number(init.iterations_per_stage, t("cad.cfd.hitl.iterations"))}`],
    ] : []),
    [t("cad.cfd.hitl.freestream"), `${number(s.velocity_m_s, "m/s")} · M ${number(s.mach, "(1)")} · ${number(s.pressure_Pa, "Pa")} · ${number(s.temperature_K, "K")} · ${vector(s.direction, "(1)")}`],
    [t("cad.cfd.hitl.numerics"), `${String(num.flux ?? "—")} · order ${number(num.order, "(1)")} · ${String(num.limiter ?? "—")} · CFL ${number(num.cfl_start, "(1)")} → ${number(num.cfl_max, "(1)")} · Mach low: ${String(num.preconditioning ?? "—")}`],
    [t("cad.cfd.hitl.convergence"), `${number(conv.max_iterations, t("cad.cfd.hitl.iterations"))} · ${number(conv.orders, t("cad.cfd.hitl.orders"))}${conv.force_tolerance != null ? ` · ${t("cad.cfd.hitl.forceTolerance")}: ${number(conv.force_tolerance, "(1)")}` : ""}`],
    [t("cad.cfd.hitl.reference"), `A: ${ref.area == null ? t("cad.cfd.hitl.autoArea") : number(ref.area, "m²")} · L: ${ref.length == null ? t("cad.cfd.hitl.autoLength") : number(ref.length, "m")} · O: ${vector(ref.moment_center, "m")} · lift: ${ref.lift_direction == null ? t("cad.cfd.hitl.defaultLift") : vector(ref.lift_direction, "(1)")}`],
    [t("cad.cfd.hitl.limits"), `${s.estimated_memory_bytes == null ? t("cad.cfd.hitl.unknown") : number(Number(s.estimated_memory_bytes) / 1024**2, "MiB")} ${t("cad.cfd.hitl.estimated")} · ${number(Number(s.memory_budget_bytes) / 1024**2, "MiB")} ${t("cad.cfd.hitl.budget")} · ${number(s.timeout_s, "s")}`],
  ];
  return <div data-testid="cfd-native-hitl" className="flex flex-col gap-2 text-xs">
    <p>{t("cad.cfd.hitl.body")}</p>
    {warnings.map((w,i) => <p key={i} role="note" className="rounded border-l-2 border-[var(--warning)] p-2">{String(w.message ?? w.code ?? "—")}</p>)}
    <dl className="rounded bg-[var(--surface-3)] p-3">{rows.map(([key,value]) => <div key={key} className="mb-2"><dt className="text-[var(--ink-dim)]">{key}</dt><dd className="break-words font-mono">{value}</dd></div>)}</dl>
    <strong>{t("cad.cfd.hitl.zones")}</strong>
    <ul>{zones.map((z,i) => <li key={i} className="mb-1 break-words"><span>{String(z.name ?? "—")} ({String(z.mesh_kind ?? "—")})</span> → {t(`cad.cfd.physics.bc.${String(z.condition)}`)}{boundaryValues(z.values) && ` · ${boundaryValues(z.values)}`}</li>)}</ul>
    <p role="note">{t("cad.cfd.hitl.warning")}</p>
  </div>;
}
