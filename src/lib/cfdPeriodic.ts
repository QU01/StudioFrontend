import type { CfdCaseForm, MeshZone, Vec3 } from "./cfdNative";
import { unitAxis, type RotationNotice } from "./cfdRotation";

/** Wire format: signed right-hand rotation maps zones[0] (A) to zones[1] (B). */
export interface RotationalPeriodicSpec {
  id: string;
  zones: [string, string];
  axis: Vec3;
  origin: Vec3;
  angle_deg: number;
  tolerance?: number;
}

export const periodicZone = (form: CfdCaseForm, name: string) => form.periodic?.find(p => p.zones.includes(name));

export function periodicIssues(form: CfdCaseForm, zones: MeshZone[], engine: "quasar" | "fluent"): RotationNotice[] {
  const pairs = form.periodic ?? [];
  const out: RotationNotice[] = [];
  if (pairs.length && engine === "fluent") out.push({ key: "cad.cfd.periodic.issue.fluent" });
  const known = new Set(zones.map(z => z.name)), used = new Set<string>(), ids = new Set<string>();
  for (const p of pairs) {
    const fail = (key: string) => out.push({ key: `cad.cfd.periodic.issue.${key}`, vars: { id: p.id } });
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(p.id) || ids.has(p.id)) fail("id");
    ids.add(p.id);
    if (!unitAxis(p.axis)) fail("axis");
    if (p.origin.length !== 3 || !p.origin.every(Number.isFinite)) fail("origin");
    const n = 360 / Math.abs(p.angle_deg);
    if (!Number.isFinite(n) || n < 2 || n > 10000 || Math.abs(n - Math.round(n)) > 1e-8) fail("pitch");
    if (p.tolerance !== undefined && (!Number.isFinite(p.tolerance) || p.tolerance <= 0 || p.tolerance > .001)) fail("tolerance");
    if (p.zones[0] === p.zones[1] || p.zones.some(z => !known.has(z) || used.has(z))) fail("zones");
    p.zones.forEach(z => used.add(z));
    if (p.zones.some(z => form.boundaries[z] || form.reference?.zones?.includes(z) || form.rotation?.rotorZones.includes(z) || form.rotation?.walls[z])) fail("conflict");
  }
  if (zones.some(z => z.kind === "periodic" && !used.has(z.name))) out.push({ key: "cad.cfd.periodic.issue.undeclared" });
  return out;
}

/** Choosing a periodic pair makes these faces exclusively periodic. */
export function updatePeriodic(form: CfdCaseForm, pairs: RotationalPeriodicSpec[]): CfdCaseForm {
  const names = new Set(pairs.flatMap(p => p.zones));
  return { ...form, periodic: pairs,
    boundaries: Object.fromEntries(Object.entries(form.boundaries).filter(([name]) => !names.has(name))),
    reference: form.reference ? { ...form.reference, zones: form.reference.zones?.filter(z => !names.has(z)) } : undefined,
    rotation: form.rotation ? { ...form.rotation, rotorZones: form.rotation.rotorZones.filter(z => !names.has(z)),
      walls: Object.fromEntries(Object.entries(form.rotation.walls).filter(([name]) => !names.has(name))) } : form.rotation };
}
