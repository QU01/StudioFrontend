// arnes-package-card.mts (11-28; 11-UI-SPEC §S5.1, D-197, D-198, D-201, D-211, D-162; ARN-13) —
// harness DURADERO de la tarjeta única de instalación de paquetes de Python (`PackageInstallCard`,
// variantes `hitl` y `settings`), del contenido de desinstalación pedida por QUO y de las
// utilidades puras de `lib/pythonPackages.ts`, renderizados en servidor
// (`react-dom/server.renderToStaticMarkup`) SIN DOM ni jsdom.
//
// Qué fija:
//   1. `hitl` con `reason`: «QUO's reason», el motivo íntegro (escapado) y «requested in …»;
//      `settings`: «Review installation» + «This is exactly what will be installed…».
//   2. Filas: pedidas primero y dependencias alfabéticas; versión, tamaño con unidad (MB/KB),
//      licencia, `imports …`, fechas, `withdrawn versions: …`; «license not declared» si falta.
//   3. Avisos por fila (`typosquat`, `young`, `no_wheel`) y el `Notice` `httpWarn` por cliente HTTP.
//   4. `rejected` no vacío ⇒ «Rejected: 1», motivo por `reason_kind` e `Install packages (3)`
//      deshabilitado (C-4: nunca instalaciones parciales).
//   5. `needs_build` ⇒ casilla «Allow compiling from source (1)» DESMARCADA y botón deshabilitado;
//      con la casilla marcada de partida (estado forzado aquí) se habilita (C-5).
//   6. `riskNote` siempre; `scopeNote` presente; ningún control de destino y ningún botón con «cad»
//      (D-211). Aprobación neutra y sin foco inicial.
//   7. Estados `resolving`, `resolve_failed` (stderr íntegro), `offline`, `installing` (barra 4 px),
//      `installed`, `install_failed`.
//   8. `isValidIndexUrl` (C-18), `formatBytes`, `packageInstallBlocked`, `PACKAGE_HITL_TOOLS` y el
//      contenido de `uninstall_python_package`.
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-package-card.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX: `.mts`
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

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const { LocaleProvider, translate } = await import("@/lib/i18n");
const {
  PackageInstallCard,
  PackageUninstallContent,
  PACKAGE_HITL_TOOLS,
  packageInstallBlocked,
} = await import("@/components/packages/PackageInstallCard");
const { isValidIndexUrl, formatBytes, parsePackagePlan, orderDistributions } = await import("@/lib/pythonPackages");
type Props = Parameters<typeof PackageInstallCard>[0];

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));
const card = (props: Props) => render(createElement(PackageInstallCard, props));
const tEn = (path: string, vars?: Record<string, string | number>) => translate("en", path, vars);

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

// ── Payload de ejemplo: pint + 2 dependencias (orden del backend deliberadamente NO alfabético) ──
function plan(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: "package_install",
    resolution_id: "0123456789abcdef0123456789abcdef",
    requested: ["pint>=0.24"],
    abi: "cp313-win_amd64",
    index_url: "https://pypi.org/simple",
    hosts: ["pypi.org", "files.pythonhosted.org"],
    allow_build: false,
    resolved_allow_build: false,
    distributions: [
      {
        name: "typing_extensions",
        version: "4.12.2",
        role: "dependency",
        status: "installed",
        installed_version: "4.12.2",
        size: 37_856,
        license: null,
        importables: ["typing_extensions"],
        importables_estimated: false,
        project_url: "https://pypi.org/project/typing-extensions/",
        first_release: "2016-11-14",
        last_release: "2024-06-07",
        yanked: [],
        warnings: [{ kind: "young", detail: "2026-08-01" }, { kind: "no_wheel" }],
      },
      {
        name: "pint",
        version: "0.24.4",
        role: "requested",
        status: "new",
        installed_version: null,
        size: 2_516_582,
        license: "BSD-3-Clause",
        importables: ["pint"],
        importables_estimated: false,
        project_url: "https://github.com/hgrecco/pint",
        first_release: "2012-07-05",
        last_release: "2024-11-07",
        yanked: ["0.24.0"],
        warnings: [{ kind: "http_client", detail: "requests" }],
      },
      {
        name: "flexcache",
        version: "0.3",
        role: "dependency",
        status: "replaces",
        installed_version: "0.2",
        size: 16_384,
        license: "BSD",
        importables: ["flexcache"],
        importables_estimated: true,
        project_url: "javascript:alert(1)",
        first_release: "2022-01-02",
        last_release: "2024-03-09",
        yanked: [],
        warnings: [{ kind: "typosquat", detail: "pint" }],
      },
    ],
    rejected: [],
    provided_by_build: [],
    totals: { n: 3, size_bytes: 2_570_822, new: 1 },
    needs_build: [],
    http_clients: [{ name: "pint", client: "requests" }],
    reason: "Necesito convertir unidades del modelo <b>x</b> sin errores.",
    origin: { session_id: "sess_1", turn_at: "2026-09-28T10:42:00+00:00" },
    ...over,
  };
}

// ── 1 · intro por variante ───────────────────────────────────────────────────────────────
{
  const hitl = card({ variant: "hitl", payload: plan() });
  const h = text(hitl);
  check("1 hitl: fromQuo", h.includes("QUO wants to install Python packages in the sandbox."), excerpt(h));
  check("1 hitl: QUO's reason", h.includes("QUO's reason"), excerpt(h));
  check("1 hitl: motivo íntegro", h.includes("Necesito convertir unidades del modelo <b>x</b> sin errores."), excerpt(h, 1200));
  check("1 hitl: motivo escapado", !hitl.includes("<b>x</b>"));
  check("1 hitl: requested in …", h.includes("requested in the turn at"), excerpt(h, 1200));
  const withTurn = text(card({ variant: "hitl", payload: plan({ origin: { session_id: "s", turn_at: "2026-09-28T10:42:00Z", turn: 4 } }) }));
  check("1 hitl: requested in turn {n}", withTurn.includes("requested in turn 4 ·"), excerpt(withTurn, 1200));
  check("1 hitl: sin reviewTitle", !h.includes("Review installation"));
  check("1 hitl: sin botones propios", buttons(hitl).length === 0, buttons(hitl).map((b) => b.label).join(" | "));

  const settings = card({ variant: "settings", payload: plan({ reason: null, origin: null }) });
  const s = text(settings);
  check("1 settings: Review installation", s.includes("Review installation"), excerpt(s));
  check(
    "1 settings: fromUser",
    s.includes("This is exactly what will be installed. Nothing is downloaded until you confirm."),
    excerpt(s),
  );
  check("1 settings: sin motivo de QUO", !s.includes("QUO's reason"));
  check("1 target con abi", s.includes("Target: Python sandbox · cp313-win_amd64"), excerpt(s, 1500));
  check("1 network", s.includes("Downloads from pypi.org, files.pythonhosted.org"), excerpt(s, 1500));
  check("1 requested chips", s.includes("pint>=0.24"));
  check("1 totals", s.includes("distributions: 3 ·") && s.includes("new: 1"), excerpt(s, 1500));
}

// ── 2 · filas ────────────────────────────────────────────────────────────────────────────
{
  const html = card({ variant: "settings", payload: plan() });
  const s = text(html);
  const iPint = s.indexOf("pint 0.24.4");
  const iFlex = s.indexOf("flexcache 0.3");
  const iTyping = s.indexOf("typing_extensions 4.12.2");
  check("2 las tres filas", iPint >= 0 && iFlex >= 0 && iTyping >= 0, `${iPint} ${iFlex} ${iTyping} ${excerpt(s, 2500)}`);
  check("2 pedidas primero, luego alfabéticas", iPint < iFlex && iFlex < iTyping, `${iPint} ${iFlex} ${iTyping}`);
  check("2 Resolved distributions: 3", s.includes("Resolved distributions: 3"));
  check("2 tamaño MB", /2(\.\d)? MB/.test(s), excerpt(s, 2500));
  check("2 tamaño KB", /37(\.\d)? KB/.test(s) && /16 KB/.test(s), excerpt(s, 2500));
  check("2 licencia", s.includes("BSD-3-Clause"));
  check("2 license not declared", s.includes("license not declared"));
  check("2 imports", s.includes("imports pint"));
  check("2 imports estimados", s.includes("imports flexcache (estimated)"), excerpt(s, 3000));
  check("2 fechas", s.includes("first release 2012-07-05 · latest 2024-11-07"), excerpt(s, 3000));
  check("2 withdrawn versions", s.includes("withdrawn versions: 0.24.0"));
  check("2 badges rol", s.includes("requested") && s.includes("dependency"));
  check("2 badge new", s.includes(" new "));
  check("2 badge already installed", s.includes("already installed"));
  check("2 badge replaces", s.includes("replaces 0.2"));
  check("2 enlace externo", html.includes('href="https://github.com/hgrecco/pint"'), excerpt(html, 200));
  check(
    "2 enlace al navegador del sistema",
    /<a [^>]*href="https:\/\/github.com\/hgrecco\/pint"[^>]*target="_blank"[^>]*rel="noopener noreferrer"|<a [^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*href="https:\/\/github.com\/hgrecco\/pint"/.test(
      html,
    ),
  );
  check("2 sin href javascript:", !html.includes('href="javascript:'));
  check("2 url no http como texto", s.includes("javascript:alert(1)"));
  check("2 lista con scroll interno 45vh", html.includes("max-height:45vh") && html.includes("overflow-y:auto"));
}

// ── 3 · avisos ───────────────────────────────────────────────────────────────────────────
{
  const s = text(card({ variant: "settings", payload: plan() }));
  check("3 typosquat", s.includes("name very close to pint — possible impersonation"), excerpt(s, 3000));
  check("3 young", s.includes("project less than 90 days old (2026-08-01)"));
  check("3 no_wheel", s.includes("no prebuilt package: installing requires compiling from source"));
  check(
    "3 httpWarn",
    s.includes(
      "pint includes an HTTP client (requests): code QUO runs in the sandbox will be able to reach the network through it.",
    ),
    excerpt(s, 3000),
  );
}

// ── 4 · rechazadas ───────────────────────────────────────────────────────────────────────
{
  const p = plan({ rejected: [{ name: "evil-os", version: "1.0", role: "requested", reason_kind: "blocked", module: "os" }] });
  const html = card({ variant: "settings", payload: p });
  const s = text(html);
  check("4 Rejected: 1", s.includes("Rejected: 1"), excerpt(s, 3000));
  check("4 motivo blocked", s.includes("evil-os") && s.includes("provides os, which the sandbox blocks"));
  check("4 rejectedNotice", s.includes("Nothing can be installed while the list has rejected packages."));
  const btn = buttonByLabel(html, "Install packages (3)");
  check("4 botón existe", !!btn, buttons(html).map((b) => b.label).join(" | "));
  check("4 botón deshabilitado", !!btn && /\bdisabled=""/.test(btn.tag), btn?.tag);
  check("4 title con el motivo", !!btn && btn.tag.includes("Nothing can be installed"), btn?.tag);
  const stdlib = text(
    card({
      variant: "settings",
      payload: plan({ rejected: [{ name: "enum34", version: "1.1", role: "dependency", reason_kind: "stdlib", module: "enum" }] }),
    }),
  );
  check("4 motivo stdlib", stdlib.includes("shadows the standard library module enum"));
  const build = text(
    card({
      variant: "settings",
      payload: plan({ rejected: [{ name: "numpy", version: "1.0", role: "dependency", reason_kind: "build", module: "numpy" }] }),
    }),
  );
  check("4 motivo build", build.includes("would replace numpy, which Studio ships"));
  check(
    "4 packageInstallBlocked rechazadas",
    packageInstallBlocked(p, true, tEn) === tEn("packages.rejectedNotice"),
    String(packageInstallBlocked(p, true, tEn)),
  );
}

// ── 5 · compilar desde fuente ────────────────────────────────────────────────────────────
{
  const p = plan({ needs_build: ["typing_extensions"] });
  const off = card({ variant: "settings", payload: p });
  const s = text(off);
  check("5 checkbox label", s.includes("Allow compiling from source (1)"), excerpt(s, 3000));
  check("5 nota", s.includes("Compiling runs the package's own build code on this machine."));
  const box = off.match(/<input[^>]*type="checkbox"[^>]*>/);
  check("5 hay checkbox", !!box);
  check("5 desmarcado por defecto", !!box && !/\bchecked=""/.test(box[0]), box?.[0]);
  const btnOff = buttonByLabel(off, "Install packages (3)");
  check("5 deshabilitado sin marcar", !!btnOff && /\bdisabled=""/.test(btnOff.tag), btnOff?.tag);
  check("5 title = allowBuildNote", !!btnOff && btnOff.tag.includes("Compiling runs the package"), btnOff?.tag);

  const on = card({ variant: "settings", payload: p, defaultAllowBuild: true });
  const boxOn = on.match(/<input[^>]*type="checkbox"[^>]*>/);
  check("5 marcado forzado", !!boxOn && /\bchecked=""/.test(boxOn[0]), boxOn?.[0]);
  const btnOn = buttonByLabel(on, "Install packages (3)");
  check("5 habilitado al marcar", !!btnOn && !/\bdisabled=""/.test(btnOn.tag), btnOn?.tag);

  check("5 blocked sin marcar", packageInstallBlocked(p, false, tEn) === tEn("packages.allowBuildNote"));
  check("5 no blocked al marcar", packageInstallBlocked(p, true, tEn) === null);
  check("5 no blocked sin needs_build", packageInstallBlocked(plan(), false, tEn) === null);
  check("5 blocked ilegible", packageInstallBlocked({ foo: 1 }, true, tEn) === tEn("packages.unreadable"));
  check("5 sin casilla sin needs_build", !/type="checkbox"/.test(card({ variant: "settings", payload: plan() })));
}

// ── 6 · riesgo residual, alcance y D-211 ─────────────────────────────────────────────────
{
  const variants = [
    card({ variant: "hitl", payload: plan() }),
    card({ variant: "settings", payload: plan() }),
    card({ variant: "settings", payload: plan({ rejected: [{ name: "x", version: "1", reason_kind: "blocked", module: "os" }] }) }),
  ];
  for (const [i, html] of variants.entries()) {
    const s = text(html);
    check(`6 riskNote (${i})`, s.includes(tEn("packages.riskNote")), excerpt(s, 200));
    check(`6 scopeNote (${i})`, s.includes("Installs into the Python sandbox only; the CAD interpreter is not modified."));
    check(`6 sin select de destino (${i})`, !/<select\b|type="radio"/.test(html));
    check(`6 ningún botón con cad (${i})`, !buttons(html).some((b) => /cad/i.test(b.label)), buttons(html).map((b) => b.label).join(" | "));
    check(`6 sin foco inicial (${i})`, !/autofocus/i.test(html));
  }
  // El riesgo residual va justo encima de los botones (settings).
  const html = variants[1];
  const iRisk = html.indexOf("Install only what you recognize.");
  const iBtn = html.indexOf("Install packages (3)");
  check("6 riskNote encima de los botones", iRisk >= 0 && iBtn > iRisk, `${iRisk} ${iBtn}`);
  const btn = buttonByLabel(html, "Install packages (3)");
  check("6 aprobación NEUTRA", !!btn && btn.tag.includes("var(--surface-3)") && !btn.tag.includes("var(--electric)"), btn?.tag);
  check("6 Cancel ghost", !!buttonByLabel(html, "Cancel"));
  check("6 botón habilitado sin bloqueos", !!btn && !/\bdisabled=""/.test(btn.tag), btn?.tag);
}

// ── 7 · ciclo de vida ────────────────────────────────────────────────────────────────────
{
  const resolving = card({ variant: "settings", state: { kind: "resolving" } });
  check("7 resolving", text(resolving).includes("Resolving dependencies…"), excerpt(resolving));
  check("7 resolving electric", resolving.includes("var(--electric)"));

  const stderr = "ERROR: Could not find a version that satisfies the requirement pnit\n  line 2 <tag>\nERROR: No matching distribution";
  const failed = card({ variant: "settings", state: { kind: "resolve_failed", message: "pip could not resolve", stderr } });
  const f = text(failed);
  check("7 resolve_failed copy", f.includes("Dependencies could not be resolved: pip could not resolve. Check the names and version constraints."), excerpt(f));
  check("7 stderr íntegro", failed.includes("line 2 &lt;tag&gt;") && f.includes("ERROR: No matching distribution"), excerpt(failed, 1200));

  const offline = text(card({ variant: "settings", state: { kind: "offline" } }));
  check("7 offline", offline.includes("PyPI is not reachable. Check your connection or the package index in Settings."), excerpt(offline));

  const installing = card({ variant: "settings", payload: plan(), state: { kind: "installing" } });
  check("7 installing copy", text(installing).includes("Installing packages (3)…"), excerpt(text(installing), 3000));
  check("7 barra 4 px", installing.includes("height:4px"), excerpt(installing, 300));
  check("7 installing sin botón de instalar", !buttonByLabel(installing, "Install packages (3)"));
  const restarting = text(card({ variant: "settings", payload: plan(), state: { kind: "installing", restarting: true } }));
  check("7 restarting", restarting.includes("Restarting the sandbox…"));

  const installed = card({ variant: "settings", payload: plan(), state: { kind: "installed", installed: ["pint==0.24.4", "flexcache==0.3"] } });
  const i = text(installed);
  check("7 installed badge", i.includes("Installed — importable from the next run"), excerpt(i, 3000));
  check("7 installed lista", i.includes("pint==0.24.4") && i.includes("flexcache==0.3"));

  const instFailed = card({ variant: "settings", payload: plan(), state: { kind: "install_failed", message: "hash mismatch", stderr: "THESE PACKAGES DO NOT MATCH THE HASHES" } });
  const x = text(instFailed);
  check("7 install_failed copy", x.includes("Installation failed: hash mismatch. The registry did not change."), excerpt(x, 3000));
  check("7 install_failed stderr", x.includes("THESE PACKAGES DO NOT MATCH THE HASHES"));

  const unreadable = text(card({ variant: "hitl", payload: { kind: "package_install" } }));
  check("7 payload ilegible", unreadable.includes(tEn("packages.unreadable")), excerpt(unreadable));
}

// ── 8 · utilidades puras, despacho y desinstalación ──────────────────────────────────────
{
  check("8 https pypi válido", isValidIndexUrl("https://pypi.org/simple") === true);
  check("8 http rechazado", isValidIndexUrl("http://pypi.org/simple") === false);
  check("8 credenciales rechazadas", isValidIndexUrl("https://u:p@pypi.example.com/simple") === false);
  check("8 usuario rechazado", isValidIndexUrl("https://token@pypi.example.com/simple") === false);
  check("8 vacío rechazado", isValidIndexUrl("") === false);
  check("8 formatBytes KB", formatBytes(38_400) === "37.5 KB", String(formatBytes(38_400)));
  check("8 formatBytes MB", formatBytes(2_516_582) === "2.4 MB", String(formatBytes(2_516_582)));
  check("8 formatBytes null", formatBytes(null) === null);
  check("8 PACKAGE_HITL_TOOLS", PACKAGE_HITL_TOOLS.has("install_python_package") && PACKAGE_HITL_TOOLS.has("uninstall_python_package"));
  check("8 PACKAGE_HITL_TOOLS sin CAD", PACKAGE_HITL_TOOLS.size === 2);
  const parsed = parsePackagePlan(plan());
  check("8 parse", !!parsed && parsed.distributions.length === 3 && parsed.reason !== null);
  check(
    "8 orden",
    !!parsed && orderDistributions(parsed.distributions).map((d) => d.name).join(",") === "pint,flexcache,typing_extensions",
  );

  const un = text(
    render(
      createElement(PackageUninstallContent, {
        payload: { kind: "package_uninstall", name: "pint", version: "0.24.4", dependents: ["gridded-ion-thruster@1.1.0"] },
      }),
    ),
  );
  check("8 quoUninstall", un.includes("QUO wants to uninstall pint 0.24.4."), excerpt(un));
  check("8 uninstallBody", un.includes("will not evaluate until you reinstall it. The sandbox restarts."));
  check("8 dependientes", un.includes("Also used by: gridded-ion-thruster@1.1.0"));
  const unNone = text(
    render(createElement(PackageUninstallContent, { payload: { kind: "package_uninstall", name: "pint", version: "0.24.4", dependents: [] } })),
  );
  check("8 sin dependientes no pinta la línea", !unNone.includes("Also used by"));
  const unBad = text(render(createElement(PackageUninstallContent, { payload: undefined })));
  check("8 desinstalación ilegible", unBad.includes(tEn("packages.unreadable")));
}

// ── 9 · cero hex y cero HTML crudo ───────────────────────────────────────────────────────
{
  const all = [
    card({ variant: "hitl", payload: plan() }),
    card({ variant: "settings", payload: plan({ needs_build: ["x"], rejected: [{ name: "x", version: "1", reason_kind: "blocked", module: "os" }] }) }),
    card({ variant: "settings", state: { kind: "resolve_failed", message: "m", stderr: "s" } }),
    card({ variant: "settings", payload: plan(), state: { kind: "installing" } }),
  ].join("\n");
  const styles = all.match(/style="[^"]*"/g) ?? [];
  const hex = styles.filter((s) => /#[0-9a-fA-F]{3,8}/.test(s));
  check("9 cero hex en estilos", hex.length === 0, hex.slice(0, 3).join(" | "));
  check("9 sin HTML crudo del motivo", !all.includes("<b>x</b>"));
  check("9 tamaños de fuente del contrato", !/font-size:(10|13|15|17|18)px/.test(all), (all.match(/font-size:(10|13|15|17|18)px/) ?? [""])[0]);
}

// ── 10 · despacho en HitlCard y primer render del panel de Ajustes ─────────────────────────
{
  const { HitlCard } = await import("@/components/agent/cockpit/HitlCard");
  const { PythonPackagesPanel } = await import("@/components/settings/PythonPackagesPanel");
  const hitl = (tool: string, payload: Record<string, unknown>, hint = "") =>
    render(
      createElement(HitlCard, {
        confirmId: "c1",
        tool,
        hint,
        status: "pending",
        verdicts: {},
        payload,
        onRespond: () => {},
      }),
    );

  const ok = hitl("install_python_package", plan(), "Instalar paquetes de Python en el sandbox: revisa la lista completa antes de aprobar.");
  const okText = text(ok);
  check("10 hitl: cuerpo de la tarjeta", okText.includes("QUO's reason") && okText.includes("Resolved distributions: 3"), excerpt(okText, 800));
  const approve = buttonByLabel(ok, "Install packages (3)");
  check("10 hitl: aprobación con el copy de paquetes", !!approve, buttons(ok).map((b) => b.label).join(" | "));
  check("10 hitl: aprobación NEUTRA", !!approve && approve.tag.includes("var(--surface-3)") && !approve.tag.includes("var(--electric)"), approve?.tag);
  check("10 hitl: habilitada sin bloqueos", !!approve && !/\bdisabled=""/.test(approve.tag), approve?.tag);
  check("10 hitl: riskNote antes de los botones", ok.indexOf("Install only what you recognize.") < ok.indexOf("<button"));
  check("10 hitl: sin foco inicial", !/autofocus/i.test(ok));

  const rej = hitl("install_python_package", plan({ rejected: [{ name: "evil", version: "1", reason_kind: "blocked", module: "os" }] }));
  const rejBtn = buttonByLabel(rej, "Install packages (3)");
  check("10 hitl: rechazadas deshabilitan", !!rejBtn && /\bdisabled=""/.test(rejBtn.tag), rejBtn?.tag);
  check("10 hitl: title con el motivo", !!rejBtn && rejBtn.tag.includes("Nothing can be installed"), rejBtn?.tag);

  const build = hitl("install_python_package", plan({ needs_build: ["typing_extensions"] }));
  const buildBtn = buttonByLabel(build, "Install packages (3)");
  check("10 hitl: compilar sin marcar deshabilita", !!buildBtn && /\bdisabled=""/.test(buildBtn.tag), buildBtn?.tag);
  const box = build.match(/<input[^>]*type="checkbox"[^>]*>/);
  check("10 hitl: casilla desmarcada", !!box && !/\bchecked=""/.test(box[0]), box?.[0]);

  const un = hitl("uninstall_python_package", { kind: "package_uninstall", name: "pint", version: "0.24.4", dependents: [] }, "Desinstalar pint 0.24.4 del sandbox de Python.");
  const unBtn = buttonByLabel(un, "Uninstall");
  check("10 hitl: desinstalar con su copy", text(un).includes("QUO wants to uninstall pint 0.24.4."), excerpt(text(un), 600));
  check("10 hitl: desinstalar destructive (--error)", !!unBtn && unBtn.tag.includes("var(--error)"), unBtn?.tag);

  const panel = render(createElement(PythonPackagesPanel));
  const p = text(panel);
  check("10 panel: sección", p.includes("Python packages"), excerpt(p));
  check("10 panel: intro", p.includes("PyPI libraries for QUO's Python sandbox and your domain models."));
  check("10 panel: skeleton al cargar", panel.includes('aria-busy="true"'));
  check("10 panel: requisitos", p.includes("Requirements (pip format)") && panel.includes('placeholder="pint&gt;=0.24, CoolProp"'));
  const resolveBtn = buttonByLabel(panel, "Resolve dependencies");
  check("10 panel: resolver deshabilitado vacío", !!resolveBtn && /\bdisabled=""/.test(resolveBtn.tag), resolveBtn?.tag);
  check("10 panel: índice", p.includes("Package index") && p.includes("Default: pypi.org. https only and no credentials in the URL."));
  check("10 panel: sin CAD", !buttons(panel).some((b) => /cad/i.test(b.label)) && !/<select\b/.test(panel));
  const styles = (ok + un + panel).match(/style="[^"]*"/g) ?? [];
  const hex = styles.filter((s) => /#[0-9a-fA-F]{3,8}/.test(s) && !s.includes("color:#fff"));
  check("10 cero hex nuevos", hex.length === 0, hex.slice(0, 3).join(" | "));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-package-card: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-package-card: OK");
