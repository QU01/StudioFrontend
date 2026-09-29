// arnes-edit-card.mts (11-32; 11-UI-SPEC §S2, §S3, D-207, D-208, D-115, D-162; ARN-21..ARN-26) —
// harness DURADERO de las tarjetas de edición con diff: `EditHitlContent` (ramas
// `domain_model_edit` y `cad_script_edit`), `RegistrationFindings` y el despacho en `HitlCard`,
// renderizados en servidor (`react-dom/server.renderToStaticMarkup`) SIN DOM ni jsdom.
//
// Parte 1 — modelo de dominio (S2):
//   1. Intro con `toy@1.0.0 → toy@1.0.1`, registro de cambios íntegro y escapado, prueba previa
//      `passed · cases: 2` con sus filas, `No numeric value changed.`, requisitos y las seis
//      secciones del diff en orden, con la cambiada expandida y su contenido nuevo íntegro.
//   2. `non_finite` ⇒ `non-finite result (nan/inf)`; `check.passed=false` ⇒ aviso y motivo.
//   3. Hallazgos: datos personales ENMASCARADOS (el valor completo nunca aparece), números sin
//      fuente y supuestos (aviso, no bloqueo).
//   4. `blocking` ⇒ motivo `Cannot register: …`; sin hallazgos el bloque no se pinta.
//   5. `changelog` vacío ⇒ `No changelog provided.`
//   6. Despacho en `HitlCard`: aprobación NEUTRA `Register {ref}`, deshabilitada con `title` por
//      hallazgos o por diff ilegible; `fullContentKind: "python"` se mapea a `code`.
// Parte 2 — script CAD (S3): ver el bloque de la parte 2.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-edit-card.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX: `.mts`
// usa `createElement`. `LocaleProvider` arranca en `en`: las aserciones van sobre el copy inglés.

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// ── Stubs (ANTES de importar los módulos del proyecto) ──────────────────────────────────
const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────
const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}
const excerpt = (html: string, n = 600) => html.slice(0, n);
const count = (html: string, needle: string) => html.split(needle).length - 1;

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider, translate } = await import("@/lib/i18n");
const { EditHitlContent, EDIT_HITL_TOOLS, editHitlApproveLabel, editHitlBlockedReason, readEditSections } = await import(
  "@/components/agent/cockpit/EditHitlContent"
);
const { RegistrationFindings } = await import("@/components/agent/cockpit/RegistrationFindings");
const { HitlCard } = await import("@/components/agent/cockpit/HitlCard");

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const tEn = (path: string, vars?: Record<string, string | number>) => translate("en", path, vars);
const content = (tool: string, payload: unknown) => render(createElement(EditHitlContent, { tool, payload }));
const hitl = (tool: string, payload: Record<string, unknown>, status: "pending" | "approved" = "pending") =>
  render(
    createElement(HitlCard, {
      confirmId: "c1",
      tool,
      hint: "Registrar toy@1.0.1: revisa el diff por sección",
      status,
      verdicts: {},
      payload,
      onRespond: () => {},
    }),
  );

/** Texto visible (entidades decodificadas) para comparar contra el copy. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** Botones: etiqueta de apertura + texto visible. */
function buttons(html: string): { tag: string; label: string }[] {
  const out: { tag: string; label: string }[] = [];
  const re = /(<button\b[^>]*>)([\s\S]*?)<\/button>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push({ tag: m[1], label: text(m[2]).trim() });
  return out;
}
const buttonByLabel = (html: string, label: string) => buttons(html).find((b) => b.label === label);
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

// ── Fixture: propuesta de modelo de dominio (contrato de 11-26) ─────────────────────────
const FORWARD_DIFF = [
  "--- a/forward",
  "+++ b/forward",
  "@@ -1,3 +1,3 @@",
  " def forward(theta):",
  "-    k = 2.0  # SUPUESTO: orden de magnitud",
  "+    k = 2.5  # SUPUESTO: orden de magnitud",
  "     return {'y': k * theta['x']}",
].join("\n");
const FORWARD_FULL = "def forward(theta):\n    k = 2.5  # SUPUESTO: orden de magnitud\n    return {'y': k * theta['x']}";

function sections(): Record<string, unknown>[] {
  return [
    { id: "spec", status: "unchanged", diff: "", added: 0, removed: 0, fullContent: "", fullContentKind: "json" },
    { id: "forward", status: "changed", diff: FORWARD_DIFF, added: 1, removed: 1, fullContent: FORWARD_FULL, fullContentKind: "python" },
    { id: "features", status: "unchanged", diff: "", added: 0, removed: 0, fullContent: "", fullContentKind: "python" },
    { id: "suite", status: "unchanged", diff: "", added: 0, removed: 0, fullContent: "", fullContentKind: "python" },
    { id: "reference_cases", status: "unchanged", diff: "", added: 0, removed: 0, fullContent: "", fullContentKind: "json" },
    { id: "params", status: "unchanged", diff: "", added: 0, removed: 0, fullContent: "", fullContentKind: "json" },
  ];
}

function emptyFindings() {
  return { pii: [], unsourced: [], assumptions: [], metadata_errors: [], migrated_keys: [], dropped_keys: [] };
}

function model(over: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.assign(
    {
      kind: "domain_model_edit",
      proposal_id: "p1",
      name: "toy",
      base_ref: "toy@1.0.0",
      next_ref: "toy@1.0.1",
      changelog: "Sube k de 2.0 a 2.5 en forward.\nMotivo: <b>calibración</b> con el caso de referencia.",
      check: {
        passed: true,
        fidelity: "barato",
        errors: [],
        warnings: [],
        missing_requirements: [],
        cases: [
          { name: "nominal", qoi: "y", got: 2.5, unit: "m", expected: null, tol: null, ok: true, non_finite: false },
          { name: "caso_ref", qoi: "y", got: 3, unit: "m", expected: 3, tol: 0.01, ok: true, non_finite: false },
        ],
      },
      numeric_changes: [],
      findings: emptyFindings(),
      blocking: false,
      requirements: ["pint==0.24.4"],
      sections: sections(),
      spec_sha256: "abc123",
    },
    over,
  );
}

// ── Parte 1 · 1 · anatomía completa ─────────────────────────────────────────────────────
{
  check("1 EDIT_HITL_TOOLS", EDIT_HITL_TOOLS.has("domain_model_edit") && EDIT_HITL_TOOLS.has("cad_script_edit") && EDIT_HITL_TOOLS.size === 2);
  const html = content("domain_model_edit", model());
  const tx = text(html);
  check("1 intro", tx.includes("QUO proposes version 1.0.1 of toy, built from toy@1.0.0. Everything not shown as changed is inherited unchanged."), excerpt(tx));
  check("1 badges base → next", html.includes(">toy@1.0.0<") && html.includes(">toy@1.0.1<"), excerpt(html));
  check("1 changelog íntegro", tx.includes("Sube k de 2.0 a 2.5 en forward.") && tx.includes("Motivo: <b>calibración</b> con el caso de referencia."), excerpt(tx));
  check("1 changelog escapado", html.includes("&lt;b&gt;calibración&lt;/b&gt;") && !html.includes("<b>calibración</b>"));
  check("1 prueba superada", tx.includes("passed · cases: 2"), excerpt(tx, 1200));
  check("1 fila nominal", tx.includes("nominal θ: y = 2.5 m"), excerpt(tx, 1200));
  check("1 fila de caso", tx.includes("caso_ref: y = 3 m (expected 3 ± 0.01)"), excerpt(tx, 1200));
  check("1 ningún número cambió", tx.includes("No numeric value changed."));
  check("1 requisitos", tx.includes("Required packages") && tx.includes("pint==0.24.4"));
  const ids = ["spec", "forward", "features", "suite", "reference_cases", "params"];
  const pos = ids.map((id) => html.indexOf(`data-diff-section="${id}"`));
  check("1 seis secciones", pos.every((p) => p >= 0), JSON.stringify(pos));
  check("1 orden del backend", pos.every((p, i) => i === 0 || p > pos[i - 1]), JSON.stringify(pos));
  check("1 forward expandida", html.includes('data-diff-block="forward"') && tx.includes("forward — full new version"));
  check("1 label por versión", tx.includes("Changes by section — toy@1.0.0 → toy@1.0.1"));
  check("1 sin hallazgos ⇒ sin bloque", !tx.includes("registration blocked") && !tx.includes("Declared assumptions"));
  check("1 sin motivo de bloqueo", editHitlBlockedReason(model(), tEn) === null, String(editHitlBlockedReason(model(), tEn)));
  check("1 etiqueta de aprobación", editHitlApproveLabel("domain_model_edit", model(), tEn) === "Register toy@1.0.1");
  const numeric = content(
    "domain_model_edit",
    model({ numeric_changes: [{ path: "/theta_vars/0/max", before: 1, after: 2.5, unit: "m" }, { path: "forward_src:L2", before: 2, after: 2.5, unit: null }] }),
  );
  const ntx = text(numeric);
  check("1 números cambiados", ntx.includes("Numeric values changed (2)") && ntx.includes("/theta_vars/0/max") && ntx.includes("1 → 2.5 m"), excerpt(ntx, 1500));
  check("1 número sin unidad", ntx.includes("forward_src:L2") && ntx.includes("2 → 2.5"));
  const noKey = model();
  delete noKey.numeric_changes;
  check("1 sin la clave ⇒ bloque oculto", !text(content("domain_model_edit", noKey)).includes("No numeric value changed."));
  // python → code (11-21/11-26/11-29): el UI-SPEC espera `code`.
  const read = readEditSections(model().sections);
  check("1 python→code", !!read && read[1].fullContentKind === "code" && read[0].fullContentKind === "json", JSON.stringify(read?.map((s) => s.fullContentKind)));
  check("1 cero hex en estilos", !(html.match(/style="[^"]*"/g) ?? []).some((s) => /#[0-9a-fA-F]{3,8}/.test(s)));
}

// ── 2 · resultado no finito y prueba fallida ────────────────────────────────────────────
{
  const bad = model({
    check: {
      passed: false,
      errors: ["forward devolvió nan en y"],
      cases: [{ name: "caso_ref", qoi: "y", got: null, unit: "m", expected: 3, tol: 0.01, ok: false, non_finite: true }],
    },
  });
  const tx = text(content("domain_model_edit", bad));
  check("2 no finito", tx.includes("non-finite result (nan/inf)"), excerpt(tx, 1500));
  check("2 badge fallida", tx.includes("failed"));
  check("2 aviso de prueba fallida", tx.includes("The check did not pass: this version cannot be registered. QUO received the error."));
  check("2 error del smoke íntegro", tx.includes("forward devolvió nan en y"));
  check("2 motivo de bloqueo", editHitlBlockedReason(bad, tEn) === tEn("agent.edit.checkBlocked"), String(editHitlBlockedReason(bad, tEn)));
}

// ── 3 · hallazgos ───────────────────────────────────────────────────────────────────────
{
  const findings = {
    pii: [{ path: "/metadatos/descripcion", kind: "email", masked: "l•••@gmail.com", value: "lucia.gomez@gmail.com" }],
    unsourced: [{ path: "forward_src:L7", value: 0.37, unit: null }],
    assumptions: [{ path: "/params/0", value: 1.2, unit: "kg", text: "densidad típica del PLA" }],
    metadata_errors: [],
    migrated_keys: [],
    dropped_keys: [],
  };
  const html = content("domain_model_edit", model({ findings, blocking: true }));
  const tx = text(html);
  check("3 título de datos personales", tx.includes("Personal data detected — registration blocked"), excerpt(tx, 2000));
  check("3 cuerpo de datos personales", tx.includes("The registry never stores personal data."));
  check("3 fila enmascarada", tx.includes("/metadatos/descripcion · email · l•••@gmail.com"), excerpt(tx, 2000));
  check("3 el valor completo nunca aparece", !html.includes("lucia.gomez") && !html.includes("gomez@"));
  check("3 números sin fuente", tx.includes("Numbers without a source (1) — registration blocked") && tx.includes("forward_src:L7 = 0.37"));
  check("3 supuestos", tx.includes("Declared assumptions (1)") && tx.includes("/params/0 = 1.2 kg · densidad típica del PLA"));
  const own = render(createElement(RegistrationFindings, { findings }));
  const iErr = own.indexOf("Personal data detected");
  const iWarn = own.indexOf("Declared assumptions");
  // La caja del `Notice` (kit phy/ui) más cercana antes de cada título.
  const errBox = own.lastIndexOf('class="rounded-lg px-4 py-3"', iErr);
  const warnBox = own.lastIndexOf('class="rounded-lg px-4 py-3"', iWarn);
  check("3 datos personales en tono error", errBox >= 0 && own.slice(errBox, iErr).includes("var(--error)"), own.slice(errBox, iErr));
  check("3 supuestos en tono aviso", warnBox >= 0 && own.slice(warnBox, iWarn).includes("var(--warning)"), own.slice(warnBox, iWarn));
  const onlyAssumptions = render(createElement(RegistrationFindings, { findings: Object.assign(emptyFindings(), { assumptions: findings.assumptions }) }));
  check("3 sólo supuestos no bloquea", !text(onlyAssumptions).includes("registration blocked") && text(onlyAssumptions).includes("Declared assumptions (1)"));
  const meta = render(createElement(RegistrationFindings, { findings: Object.assign(emptyFindings(), { metadata_errors: ["clave no permitida en metadatos: propelente"] }) }));
  check("3 metadatos inválidos bloquean a la vista", text(meta).includes("clave no permitida en metadatos: propelente") && text(meta).includes("registration blocked"), excerpt(text(meta)));
}

// ── 4 · bloqueo y ausencia de hallazgos ─────────────────────────────────────────────────
{
  const blocked = model({ blocking: true, findings: Object.assign(emptyFindings(), { unsourced: [{ path: "/params/1", value: 9.81, unit: "m/s2" }] }) });
  check("4 motivo de hallazgos", editHitlBlockedReason(blocked, tEn) === "Cannot register: fix the findings above first.", String(editHitlBlockedReason(blocked, tEn)));
  check("4 sin hallazgos no pinta el bloque", render(createElement(RegistrationFindings, { findings: emptyFindings() })) === "");
  check("4 hallazgos ilegibles no pintan nada", render(createElement(RegistrationFindings, { findings: "x" })) === "");
}

// ── 5 · changelog vacío ─────────────────────────────────────────────────────────────────
{
  const tx = text(content("domain_model_edit", model({ changelog: "" })));
  check("5 sin changelog", tx.includes("No changelog provided."), excerpt(tx));
}

// ── 6 · despacho en HitlCard ────────────────────────────────────────────────────────────
{
  const ok = hitl("domain_model_edit", model());
  const approve = buttonByLabel(ok, "Register toy@1.0.1");
  check("6 cuerpo de la tarjeta", text(ok).includes("QUO proposes version 1.0.1 of toy"), excerpt(text(ok)));
  check("6 hint no repetido", !text(ok).includes("revisa el diff por sección"));
  check("6 aprobación con ref", !!approve, buttons(ok).map((b) => b.label).join(" | "));
  check("6 aprobación NEUTRA", !!approve && approve.tag.includes("var(--surface-3)") && !approve.tag.includes("var(--electric)"), approve?.tag);
  check("6 habilitada sin bloqueos", !!approve && !/\bdisabled=""/.test(approve.tag), approve?.tag);
  check("6 rechazo", !!buttonByLabel(ok, "Reject"), buttons(ok).map((b) => b.label).join(" | "));
  check("6 sin foco inicial", !/autofocus/i.test(ok));

  const blocked = hitl("domain_model_edit", model({ blocking: true, findings: Object.assign(emptyFindings(), { unsourced: [{ path: "/params/1", value: 9.81, unit: "m/s2" }] }) }));
  const b = buttonByLabel(blocked, "Register toy@1.0.1");
  check("6 bloqueada deshabilitada", !!b && /\bdisabled=""/.test(b.tag), b?.tag);
  check("6 title exacto", !!b && b.tag.includes(`title="${attr("Cannot register: fix the findings above first.")}"`), b?.tag);

  const unreadable = hitl("domain_model_edit", model({ sections: "roto" }));
  const u = buttonByLabel(unreadable, "Register toy@1.0.1");
  check("6 diff ilegible ⇒ aviso", text(unreadable).includes(tEn("agent.diff.unreadable")));
  check("6 diff ilegible ⇒ deshabilitada", !!u && /\bdisabled=""/.test(u.tag) && u.tag.includes(`title="${attr(tEn("agent.diff.unreadable"))}"`), u?.tag);

  const done = hitl("domain_model_edit", model(), "approved");
  check("6 resuelta conserva la ref", done.includes("toy@1.0.1") && text(done).includes("Approved"), excerpt(done));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-edit-card: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-edit-card: OK");
