"use client";

// Paso 13 «Trazabilidad» del formulario de autoría 2.0 (fase 24, 24-16; SYS-61; D-487, D-488): editor de
// los contratos de los hooks, segunda tarjeta del paso, debajo de las relaciones (24-15).
//
// - Análisis del BORRADOR: al entrar en el paso y con «Analizar de nuevo» se manda la spec que guardaría el
//   formulario (`specFromForm`, sin filtrar nada) a `postDraftHookIo` (propuesta, certezas, indeterminados) y,
//   en paralelo, a `postDraftTrace` con la auditoría (los hallazgos con su severidad: las reglas D-488 salen
//   como «bloquea»). Estados: cargando, error (el servidor no lee la forma; se listan las señales
//   incompletas), ilegible (`unreadableHookIo`) y listo; un aviso dice si el formulario cambió después de la
//   última respuesta. Nunca bloquea la edición y no se pide en cada tecla.
// - Una tarjeta por hook con código (`allocation_src`, `integration_src`; el código viaja en `specExtras`):
//   chip de estado con texto, el código en sólo lectura en un bloque preformateado con números de línea y
//   las líneas citadas marcadas (plegado por defecto), «Propuesto por Studio» (lecturas y escrituras con tipo,
//   ruta, nodo, certeza y líneas), «No se pudo determinar» (línea y motivo del servidor) y el «Contrato
//   declarado» editable fila a fila.
// - La propuesta nunca entra sola (A3, T-24-63): «Usar la propuesta» (`applyHookProposal`, con confirmación
//   si ya hay filas), «Añadir lo que falta» (`mergeHookProposal`) y «Declarar como comodín» por indeterminado
//   (A15) se llaman SÓLO desde sus manejadores de evento; ningún efecto ni memo los aplica.
// - Huecos de `hookContractGaps` (ayuda de lectura frente al último análisis) y hallazgos del servidor del
//   hook (campo `<hook>` o `hook_contracts[<hook>]…`) con la severidad como texto y el texto de la regla. La
//   banda de D-488: el borrador se guarda así, pero un contrato ausente o incompleto bloquea publicar.
// - El código del hook, las rutas y los motivos se pintan como texto de React (el código en un `<pre>`);
//   nada se evalúa en el cliente ni se inyecta como HTML (T-24-62).

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  Asterisk,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleX,
  Info,
  ListPlus,
  Minus,
  RefreshCw,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { Notice } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { postDraftHookIo, postDraftTrace } from "@/lib/systems";
import {
  HOOK_WILDCARD,
  applyHookProposal,
  fieldDomId,
  hookCardDomId,
  hookContractGaps,
  mergeHookProposal,
  newRowKey,
  specFromForm,
  type FormRow,
  type HookContractSide,
  type HookContractValues,
  type HookSignalValues,
  type SystemForm,
} from "@/lib/systemsForm";
import { ruleCopyKey, unreadableHookIo, unreadableTraceView } from "@/lib/systemsModel";
import type {
  AuditFinding,
  AuditSeverity,
  HookIndeterminate,
  HookIoEntry,
  HookIoResponse,
  HookSignal,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import {
  FieldGrid,
  FormHint,
  PreservedBlock,
  RowTable,
  SECTION_STACK,
  SelectField,
  TextField,
  patchRow,
  preservedEntries,
  type FieldErrors,
  type SectionProps,
  type SelectOption,
} from "./FormFields";
import { StatusChip, SysButton, TONES, type Tone } from "./ui";

/** Los hooks del esquema (`hook_io.HOOKS`), en su orden. */
const HOOKS = ["allocation_src", "integration_src"] as const;
type HookName = (typeof HOOKS)[number];

/** Los cuatro tipos de señal del esquema (`HookSignal.tipo`). */
const SIGNAL_KINDS = ["parametro", "qoi", "salida", "derivado"] as const;

const MONO = "var(--quasar-font-mono)";

interface DraftRequest {
  name: string;
  spec: SystemSpecJson;
  specKey: string;
  n: number;
}

type Analysis =
  | { status: "noName" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "unreadable"; path: string }
  | { status: "ready"; data: HookIoResponse; findings: AuditFinding[] | null; specKey: string };

async function fetchAnalysis(req: DraftRequest): Promise<Analysis> {
  const [io, trace] = await Promise.all([
    postDraftHookIo(req.name, req.spec),
    postDraftTrace(req.name, req.spec, { auditoria: true }),
  ]);
  if (io === null) return { status: "error" };
  const bad = unreadableHookIo(io);
  if (bad !== null) return { status: "unreadable", path: bad };
  const findings = trace !== null && unreadableTraceView(trace) === null ? (trace.auditoria?.hallazgos ?? []) : null;
  return { status: "ready", data: io, findings, specKey: req.specKey };
}

/** Código del hook (viaja en `specExtras`: el formulario no lo edita). */
function hookCode(form: SystemForm, hook: HookName): string {
  const v = form.specExtras[hook];
  return typeof v === "string" ? v : "";
}

/** Hallazgos de un hook: `hook_sin_contrato` nombra el hook a secas; el resto, `hook_contracts[<hook>]…`. */
function findingsOfHook(findings: readonly AuditFinding[], hook: string): AuditFinding[] {
  const at = `hook_contracts[${hook}]`;
  return findings.filter((f) => f.campo === hook || f.campo === at || f.campo.startsWith(`${at}.`));
}

function isHookFinding(f: AuditFinding): boolean {
  return (HOOKS as readonly string[]).includes(f.campo) || f.campo === "hook_contracts" || f.campo.startsWith("hook_contracts");
}

/** ¿Le falta a la señal algo que el servidor exige para leer la forma (tipo de la lista, ruta)? */
function isIncompleteSignal(v: HookSignalValues): boolean {
  return !(SIGNAL_KINDS as readonly string[]).includes(v.tipo) || v.ref.trim() === "";
}

function linesText(lines: readonly (number | null)[] | undefined): string {
  return (lines ?? []).filter((n): n is number => typeof n === "number").join(", ");
}

/** Líneas que cita el análisis (lecturas, escrituras, indeterminados y lecturas estructurales). */
function citedLines(entry: HookIoEntry | null): Set<number> {
  const out = new Set<number>();
  if (!entry) return out;
  const a = entry.analisis ?? {};
  for (const s of [...(a.lecturas ?? []), ...(a.escrituras ?? [])]) for (const n of s.lineas ?? []) out.add(n);
  for (const i of a.indeterminados ?? []) if (typeof i.linea === "number") out.add(i.linea);
  for (const e of a.estructurales ?? []) for (const n of e.lineas ?? []) out.add(n);
  return out;
}

const STATUS_VISUAL: Record<string, { tone: Tone; icon: LucideIcon }> = {
  completo: { tone: "success", icon: CircleCheck },
  incompleto: { tone: "error", icon: CircleX },
  sin_contrato: { tone: "warning", icon: CircleAlert },
  sin_codigo: { tone: "neutral", icon: Minus },
  no_aplica: { tone: "neutral", icon: Info },
  pending: { tone: "neutral", icon: CircleDashed },
};

const SEVERITY_TONE: Record<AuditSeverity, Tone> = { bloquea: "error", aviso: "warning", info: "info" };

/** Contrato vacío nuevo de un hook (aún sin señales). */
function emptyContract(hook: string): FormRow<HookContractValues> {
  return { key: newRowKey("hc"), original: null, values: { hook, inputs: [], outputs: [], descripcion: "" } };
}

/** Añade una señal al PRIMER contrato del hook (lo crea si no hay); una igual ya declarada no se repite. */
function withSignal(form: SystemForm, hook: string, side: HookContractSide, values: HookSignalValues): SystemForm {
  const at = form.hookContracts.findIndex((r) => r.values.hook === hook);
  const row = at < 0 ? emptyContract(hook) : form.hookContracts[at];
  const same = (v: HookSignalValues) => v.tipo === values.tipo && v.ref.trim() === values.ref && v.node_id.trim() === values.node_id;
  if (values.ref !== "" && row.values[side].some((r) => same(r.values))) return form;
  const next = { ...row, values: { ...row.values, [side]: [...row.values[side], { key: newRowKey("hs"), original: null, values }] } };
  return {
    ...form,
    hookContracts: at < 0 ? [...form.hookContracts, next] : form.hookContracts.map((r, i) => (i === at ? next : r)),
  };
}

const H3: CSSProperties = { margin: 0, fontSize: 15, fontWeight: 600, color: "var(--ink-primary)" };
const H4: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 600, color: "var(--ink-primary)" };
const CELL: CSSProperties = {
  padding: "4px 8px",
  fontSize: 12,
  lineHeight: 1.45,
  textAlign: "left",
  borderTop: "1px solid var(--sys-divider)",
  verticalAlign: "top",
};

function FindingList({ findings }: { findings: readonly AuditFinding[] }) {
  const t = useT();
  if (findings.length === 0) return null;
  return (
    <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
      {findings.map((f, i) => {
        const tone = TONES[SEVERITY_TONE[f.severidad] ?? "neutral"];
        const copy = ruleCopyKey(f.regla);
        return (
          <li key={`${f.campo}\u0000${f.regla}\u0000${i}`} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 12, lineHeight: 1.45 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span style={{ padding: "0 6px", borderRadius: 999, fontWeight: 600, color: tone.text, background: tone.chipBg }}>
                {t(`systems.form.relations.severity.${f.severidad}`)}
              </span>
              <span style={{ color: "var(--ink-primary)" }}>{copy ? t(copy) : f.regla}</span>
            </span>
            {f.explicacion ? <span style={{ color: "var(--ink-muted)" }}>{f.explicacion}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Código del hook en sólo lectura con números de línea y las líneas citadas marcadas (texto plano). */
function SourceBlock({ code, cited }: { code: string; cited: Set<number> }) {
  const t = useT();
  const k = (key: string, vars?: Record<string, string | number>) => t(`systems.form.hookContracts.source.${key}`, vars);
  const [open, setOpen] = useState(false);
  const lines = code.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const width = String(lines.length).length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <SysButton
        variant="ghost"
        size="compact"
        icon={open ? ChevronDown : ChevronRight}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ alignSelf: "flex-start" }}
      >
        {open ? k("hide") : k("show", { n: lines.length })}
      </SysButton>
      {open ? (
        <>
          <FormHint>{k("caption")}</FormHint>
          <pre
            style={{
              margin: 0,
              maxHeight: 360,
              overflow: "auto",
              padding: "8px 0",
              borderRadius: 8,
              background: "var(--surface-1)",
              border: "1px solid var(--sys-divider)",
              fontFamily: MONO,
              fontSize: 12,
              lineHeight: 1.5,
              color: "var(--ink-primary)",
            }}
          >
            {lines.map((line, i) => {
              const n = i + 1;
              const mark = cited.has(n);
              return (
                <span
                  key={n}
                  title={mark ? k("cited") : undefined}
                  style={{
                    display: "block",
                    padding: "0 10px",
                    background: mark ? TONES.warning.chipBg : undefined,
                    borderLeft: `3px solid ${mark ? TONES.warning.text : "transparent"}`,
                  }}
                >
                  <span aria-hidden style={{ display: "inline-block", minWidth: `${width + 1}ch`, color: "var(--ink-muted)", userSelect: "none" }}>
                    {n}
                  </span>
                  {mark ? <span className="sr-only">{`(${k("cited")}) `}</span> : null}
                  {line}
                </span>
              );
            })}
          </pre>
        </>
      ) : null}
    </div>
  );
}

/** Tabla de lecturas o escrituras propuestas: tipo, ruta, nodo, certeza y líneas. */
function SignalTable({ title, signals }: { title: string; signals: readonly HookSignal[] }) {
  const t = useT();
  const p = (key: string) => t(`systems.form.hookContracts.proposal.${key}`);
  const kindText = (tipo: string) => ((SIGNAL_KINDS as readonly string[]).includes(tipo) ? t(`systems.form.hookContracts.kind.${tipo}`) : tipo);
  const certaintyText = (c: string | undefined) =>
    c === "determinada" || c === "probable" ? t(`systems.form.hookContracts.certainty.${c}`) : (c ?? "");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <h5 style={{ ...H4, fontSize: 12, color: "var(--ink-muted)" }}>{title}</h5>
      {signals.length === 0 ? (
        <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)" }}>{p("empty")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {(["kind", "path", "node", "certainty", "lines"] as const).map((c) => (
                  <th key={c} scope="col" style={{ ...CELL, borderTop: "none", fontWeight: 600, color: "var(--ink-muted)" }}>
                    {p(`cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {signals.map((s, i) => (
                <tr key={`${s.tipo}\u0000${s.ref}\u0000${s.node_id ?? ""}\u0000${i}`}>
                  <td style={CELL}>{kindText(String(s.tipo))}</td>
                  <td style={{ ...CELL, fontFamily: MONO }}>{s.ref}</td>
                  <td style={{ ...CELL, fontFamily: MONO, color: s.node_id ? undefined : "var(--ink-muted)" }}>{s.node_id ?? p("anyNode")}</td>
                  <td style={{ ...CELL, color: s.certeza === "probable" ? TONES.warning.text : undefined }}>{certaintyText(s.certeza)}</td>
                  <td style={{ ...CELL, fontFamily: MONO }}>{linesText(s.lineas)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

interface HookCardProps {
  hook: HookName;
  code: string;
  entry: HookIoEntry | null;
  /** Todos los contratos del hook en el formulario (el primero es el que manda). */
  contracts: FormRow<HookContractValues>[];
  findings: AuditFinding[] | null;
  nodeOptions: (current: string) => SelectOption[];
  errors: FieldErrors;
  preserved: SectionProps["preserved"];
  onChange: SectionProps["onChange"];
}

function HookCard({ hook, code, entry, contracts, findings, nodeOptions, errors, preserved, onChange }: HookCardProps) {
  const t = useT();
  const h = (key: string, vars?: Record<string, string | number>) => t(`systems.form.hookContracts.${key}`, vars);
  const [confirming, setConfirming] = useState(false);

  const contract = contracts[0] ?? null;
  const hasCode = code.trim() !== "";
  const analysis = entry?.analisis ?? {};
  const reads = analysis.lecturas ?? [];
  const writes = analysis.escrituras ?? [];
  const undetermined = analysis.indeterminados ?? [];
  const proposal = entry?.propuesta ?? null;
  const gaps = useMemo(() => (entry ? hookContractGaps(contract?.values ?? null, entry) : null), [entry, contract]);
  const uncovered = new Set<HookIndeterminate>(gaps?.uncovered ?? []);
  const cited = useMemo(() => citedLines(entry), [entry]);
  const status = entry?.estado ?? "pending";
  const visual = STATUS_VISUAL[status] ?? STATUS_VISUAL.pending;
  const kindText = (tipo: string) => ((SIGNAL_KINDS as readonly string[]).includes(tipo) ? h(`kind.${tipo}`) : tipo);
  const rowCount = contract ? contract.values.inputs.length + contract.values.outputs.length : 0;

  // ── Acciones explícitas del ingeniero (las únicas que escriben la propuesta en el borrador) ──
  const applyProposal = () => {
    if (!proposal) return;
    if (rowCount > 0 && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    onChange((prev) => applyHookProposal(prev, hook, proposal));
  };
  const addMissing = () => {
    if (!proposal) return;
    setConfirming(false);
    onChange((prev) => mergeHookProposal(prev, hook, proposal));
  };
  const declareWildcard = (i: HookIndeterminate) => {
    const side: HookContractSide = i.sentido === "salida" ? "outputs" : "inputs";
    onChange((prev) =>
      withSignal(prev, hook, side, {
        tipo: i.contenedor.tipo,
        ref: HOOK_WILDCARD,
        node_id: i.contenedor.node_id ?? "",
        unidad: "",
        descripcion: "",
      }),
    );
  };
  const patchContract = (key: string, update: (v: HookContractValues) => HookContractValues) =>
    onChange((prev) => ({ ...prev, hookContracts: prev.hookContracts.map((r) => (r.key === key ? { ...r, values: update(r.values) } : r)) }));
  const setSignal = (side: HookContractSide, signalKey: string, patch: Partial<HookSignalValues>) => {
    if (!contract) return;
    patchContract(contract.key, (v) => ({ ...v, [side]: patchRow(v[side], signalKey, patch) }));
  };
  const removeSignal = (side: HookContractSide, signalKey: string) => {
    if (!contract) return;
    patchContract(contract.key, (v) => ({ ...v, [side]: v[side].filter((r) => r.key !== signalKey) }));
  };
  const addSignal = (side: HookContractSide) => {
    const key = newRowKey("hs");
    onChange((prev) => {
      const at = prev.hookContracts.findIndex((r) => r.values.hook === hook);
      const row = at < 0 ? emptyContract(hook) : prev.hookContracts[at];
      const signal = { key, original: null, values: { tipo: "parametro", ref: "", node_id: "", unidad: "", descripcion: "" } };
      const next = { ...row, values: { ...row.values, [side]: [...row.values[side], signal] } };
      return { ...prev, hookContracts: at < 0 ? [...prev.hookContracts, next] : prev.hookContracts.map((r, i) => (i === at ? next : r)) };
    });
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => document.getElementById(fieldDomId("hook_contracts", key, "ref"))?.focus());
    }
  };
  const removeContract = (key: string) => onChange((prev) => ({ ...prev, hookContracts: prev.hookContracts.filter((r) => r.key !== key) }));

  const kindOptions: SelectOption[] = SIGNAL_KINDS.map((k) => ({ value: k, label: `${k} · ${h(`kind.${k}`)}` }));

  const renderSignal = (side: HookContractSide, row: FormRow<HookSignalValues>): ReactNode => {
    const v = row.values;
    const base = { section: "hook_contracts" as const, rowKey: row.key, errors };
    const c = (key: string) => h(`contract.cols.${key}`);
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <FieldGrid min={150}>
          <SelectField {...base} field="tipo" label={c("tipo")} value={v.tipo} options={kindOptions} onChange={(x) => setSignal(side, row.key, { tipo: x })} mono />
          <TextField {...base} field="ref" label={c("ref")} value={v.ref} onChange={(x) => setSignal(side, row.key, { ref: x })} mono />
          <SelectField
            {...base}
            field="node_id"
            label={c("node")}
            value={v.node_id}
            options={nodeOptions(v.node_id)}
            onChange={(x) => setSignal(side, row.key, { node_id: x })}
            mono
          />
          <TextField {...base} field="unidad" label={c("unidad")} value={v.unidad} onChange={(x) => setSignal(side, row.key, { unidad: x })} mono />
          <TextField
            {...base}
            field="descripcion"
            label={c("descripcion")}
            value={v.descripcion}
            onChange={(x) => setSignal(side, row.key, { descripcion: x })}
            wide
          />
        </FieldGrid>
        {v.ref.trim() === HOOK_WILDCARD ? (
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" }}>{h("undetermined.wildcardExplain")}</p>
        ) : null}
      </div>
    );
  };

  const hookFindings = findings ? findingsOfHook(findings, hook) : [];
  const gapBlocks: { key: string; items: ReactNode[] }[] = gaps
    ? [
        { key: "missingCertain", items: gaps.missingCertain.map((s) => `${kindText(String(s.tipo))} ${s.node_id ? `${s.node_id}.` : ""}${s.ref} · ${h(`sentido.${s.sentido ?? "entrada"}`)} (${linesText(s.lineas)})`) },
        { key: "missingProbable", items: gaps.missingProbable.map((s) => `${kindText(String(s.tipo))} ${s.node_id ? `${s.node_id}.` : ""}${s.ref} (${linesText(s.lineas)})`) },
        {
          key: "uncovered",
          items: gaps.uncovered.map(
            (i) =>
              `${i.linea === null ? h("undetermined.noLine") : h("undetermined.line", { n: i.linea })} · ${h(`sentido.${i.sentido}`)} · ${
                i.contenedor.node_id
                  ? h("undetermined.container", { kind: kindText(i.contenedor.tipo), node: i.contenedor.node_id })
                  : h("undetermined.containerAny", { kind: kindText(i.contenedor.tipo) })
              }`,
          ),
        },
        {
          key: "notFound",
          items: gaps.notFound.map((n) => `${kindText(n.row.values.tipo)} ${n.row.values.node_id ? `${n.row.values.node_id}.` : ""}${n.row.values.ref || "—"} · ${h(`sentido.${n.direction === "inputs" ? "entrada" : "salida"}`)}`),
        },
      ].filter((b) => b.items.length > 0)
    : [];

  return (
    <section
      id={hookCardDomId(hook)}
      tabIndex={-1}
      aria-label={`${h(`hooks.${hook}`)} (${hook})`}
      style={{ display: "flex", flexDirection: "column", gap: 14, padding: 16, borderRadius: 12, border: "1px solid var(--sys-divider)" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h3 style={H3}>
          {h(`hooks.${hook}`)} <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 400, color: "var(--ink-muted)" }}>{hook}</span>
        </h3>
        <StatusChip tone={visual.tone} icon={visual.icon} label={h(`status.${status in STATUS_VISUAL ? status : "pending"}`)} />
      </div>
      {entry?.mensaje ? <Notice tone="info">{entry.mensaje}</Notice> : null}

      {!hasCode ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Notice tone="warn">{h("contractWithoutCode")}</Notice>
          <FindingList findings={hookFindings} />
          {contracts.map((c) => (
            <SysButton key={c.key} variant="danger-outline" size="compact" icon={Trash2} onClick={() => removeContract(c.key)} style={{ alignSelf: "flex-start" }}>
              {h("contract.remove")}
            </SysButton>
          ))}
        </div>
      ) : (
        <>
          <SourceBlock code={code} cited={cited} />

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h4 style={H4}>{h("proposal.title")}</h4>
            <FormHint>{h("proposal.lead")}</FormHint>
            {entry ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12 }}>
                <SignalTable title={h("proposal.reads")} signals={reads} />
                <SignalTable title={h("proposal.writes")} signals={writes} />
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)" }}>{h("proposal.noProposal")}</p>
            )}
          </div>

          {entry ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <h4 style={H4}>{h("undetermined.title")}</h4>
              <FormHint>{h("undetermined.lead")}</FormHint>
              {undetermined.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)" }}>{h("undetermined.none")}</p>
              ) : (
                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                  {undetermined.map((i, at) => (
                    <li key={`${i.linea ?? "-"}\u0000${i.contenedor.tipo}\u0000${i.contenedor.node_id ?? ""}\u0000${at}`} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, lineHeight: 1.45 }}>
                      <span style={{ color: "var(--ink-primary)" }}>
                        <span style={{ fontFamily: MONO }}>{i.linea === null ? h("undetermined.noLine") : h("undetermined.line", { n: i.linea })}</span>
                        {" · "}
                        {h(`sentido.${i.sentido}`)}
                        {" · "}
                        {i.contenedor.node_id
                          ? h("undetermined.container", { kind: kindText(i.contenedor.tipo), node: i.contenedor.node_id })
                          : h("undetermined.containerAny", { kind: kindText(i.contenedor.tipo) })}
                      </span>
                      <span style={{ color: "var(--ink-muted)" }}>{i.motivo}</span>
                      {uncovered.has(i) ? (
                        <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <SysButton variant="secondary" size="compact" icon={Asterisk} onClick={() => declareWildcard(i)}>
                            {h("undetermined.declareWildcard")}
                          </SysButton>
                          <span style={{ color: "var(--ink-muted)" }}>{h("undetermined.wildcardExplain")}</span>
                        </span>
                      ) : (
                        <span style={{ color: TONES.success.text }}>{h("undetermined.acknowledged")}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <SysButton variant="secondary" size="compact" icon={ListPlus} disabled={!proposal} onClick={applyProposal} title={h("actions.useProposalHint")}>
                {h("actions.useProposal")}
              </SysButton>
              <SysButton variant="secondary" size="compact" icon={ListPlus} disabled={!proposal} onClick={addMissing} title={h("actions.addMissingHint")}>
                {h("actions.addMissing")}
              </SysButton>
            </div>
            {confirming ? (
              <div role="group" aria-label={h("actions.useProposal")} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, color: TONES.warning.text }}>{h("actions.confirmReplace", { hook, n: rowCount })}</span>
                <SysButton variant="danger-outline" size="compact" onClick={applyProposal}>
                  {h("actions.confirmYes")}
                </SysButton>
                <SysButton variant="ghost" size="compact" onClick={() => setConfirming(false)}>
                  {h("actions.confirmNo")}
                </SysButton>
              </div>
            ) : null}
          </div>

          <div
            id={contract ? fieldDomId("hook_contracts", contract.key, "hook") : undefined}
            tabIndex={contract ? -1 : undefined}
            style={{ display: "flex", flexDirection: "column", gap: 10 }}
          >
            <h4 style={H4}>{h("contract.title")}</h4>
            <FormHint>{contract ? h("contract.lead") : h("contract.none")}</FormHint>
            {contracts.length > 1 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <Notice tone="warn">{h("contract.duplicate", { n: contracts.length })}</Notice>
                {contracts.slice(1).map((c, i) => (
                  <SysButton key={c.key} variant="danger-outline" size="compact" icon={Trash2} onClick={() => removeContract(c.key)} style={{ alignSelf: "flex-start" }}>
                    {h("contract.removeDuplicate", { n: i + 2 })}
                  </SysButton>
                ))}
              </div>
            ) : null}
            {(["inputs", "outputs"] as const).map((side) => (
              <RowTable
                key={side}
                nested
                title={h(`contract.${side}`)}
                itemLabel={h("contract.signal")}
                itemsLabel={h("contract.signalsPlural")}
                rows={contract?.values[side] ?? []}
                rowLabel={(row) => row.values.ref}
                renderRow={(row) => renderSignal(side, row)}
                onAdd={() => addSignal(side)}
                onRemove={(key) => removeSignal(side, key)}
                addId={contract ? fieldDomId("hook_contracts", contract.key, side) : undefined}
              />
            ))}
            {contract ? (
              <>
                <TextField
                  section="hook_contracts"
                  rowKey={contract.key}
                  field="descripcion"
                  label={h("contract.description")}
                  value={contract.values.descripcion}
                  onChange={(x) => patchContract(contract.key, (v) => ({ ...v, descripcion: x }))}
                  errors={errors}
                  multiline
                  rows={2}
                  wide
                />
                <PreservedBlock fields={preservedEntries(preserved.hook_contracts[contract.key], contract.original)} />
              </>
            ) : null}
          </div>

          {gaps ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <h4 style={H4}>{h("gaps.title")}</h4>
              <FormHint>{h("gaps.lead")}</FormHint>
              {gapBlocks.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: TONES.success.text }}>{h("gaps.none")}</p>
              ) : (
                gapBlocks.map((b) => (
                  <div key={b.key} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: b.key === "notFound" || b.key === "missingProbable" ? TONES.warning.text : TONES.error.text }}>
                      {h(`gaps.${b.key}`)}
                    </span>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.45, color: "var(--ink-primary)" }}>
                      {b.items.map((item, i) => (
                        <li key={i} style={{ fontFamily: MONO }}>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {findings !== null ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <h4 style={H4}>{h("findings.title")}</h4>
              {hookFindings.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)" }}>{h("findings.none")}</p>
              ) : (
                <FindingList findings={hookFindings} />
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

export function FormHookContractsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const h = (key: string, vars?: Record<string, string | number>) => t(`systems.form.hookContracts.${key}`, vars);

  const name = form.registryName.trim();
  const currentSpec = useMemo(() => specFromForm(form), [form]);
  const currentKey = useMemo(() => JSON.stringify(currentSpec), [currentSpec]);
  // El análisis se pide al entrar (montaje) y con «Analizar de nuevo»; el «cargando» lo ponen el montaje y el
  // manejador, nunca el efecto, que sólo escribe tras el await.
  const [request, setRequest] = useState<DraftRequest | null>(() =>
    name ? { name, spec: currentSpec, specKey: currentKey, n: 0 } : null,
  );
  const [analysis, setAnalysis] = useState<Analysis>(() => (name ? { status: "loading" } : { status: "noName" }));

  useEffect(() => {
    if (request === null) return;
    let cancelled = false;
    (async () => {
      const next = await fetchAnalysis(request);
      if (!cancelled) setAnalysis(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [request]);

  const refresh = () => {
    if (!name) {
      setAnalysis({ status: "noName" });
      return;
    }
    setAnalysis({ status: "loading" });
    setRequest((prev) => ({ name, spec: currentSpec, specKey: currentKey, n: (prev?.n ?? 0) + 1 }));
  };

  const ready = analysis.status === "ready" ? analysis : null;
  const outOfDate = ready !== null && ready.specKey !== currentKey;
  const entries = useMemo(() => new Map((ready?.data.hooks ?? []).map((e) => [e.hook, e])), [ready]);
  const findings = ready?.findings ?? null;

  const tree = form.tree;
  const nodeOptions = (current: string): SelectOption[] => {
    const known = tree.filter((r) => r.values.id.trim() !== "");
    const opts: SelectOption[] = [
      { value: "", label: h("contract.anyNode") },
      ...known.map((r) => ({ value: r.values.id, label: r.values.nombre ? `${r.values.id} · ${r.values.nombre}` : r.values.id })),
    ];
    if (current.trim() !== "" && !known.some((r) => r.values.id === current)) opts.push({ value: current, label: h("contract.notInTree", { id: current }) });
    return opts;
  };

  const shown = HOOKS.filter((hook) => hookCode(form, hook).trim() !== "" || form.hookContracts.some((r) => r.values.hook === hook));
  const withoutCode = HOOKS.filter((hook) => !shown.includes(hook));
  const looseFindings = (findings ?? []).filter((f) => isHookFinding(f) && !shown.some((hook) => findingsOfHook([f], hook).length > 0));
  const incomplete = form.hookContracts.flatMap((c) =>
    (["inputs", "outputs"] as const).flatMap((side) =>
      c.values[side]
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => isIncompleteSignal(s.values))
        .map(({ i }) => `${c.values.hook} › ${side} #${i + 1}`),
    ),
  );

  let statusBlock: ReactNode = null;
  if (analysis.status === "noName") {
    statusBlock = <Notice tone="info">{h("noName")}</Notice>;
  } else if (analysis.status === "loading") {
    statusBlock = (
      <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--ink-muted)" }}>
        {h("loading")}
      </p>
    );
  } else if (analysis.status === "error") {
    statusBlock = (
      <div role="alert" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <Notice tone="warn">{h("error")}</Notice>
        {incomplete.length > 0 ? (
          <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)", fontFamily: MONO }}>{h("incompleteRows", { rows: incomplete.join(", ") })}</p>
        ) : null}
      </div>
    );
  } else if (analysis.status === "unreadable") {
    statusBlock = (
      <div role="alert">
        <Notice tone="warn">{h("unreadable", { path: analysis.path })}</Notice>
      </div>
    );
  } else if (analysis.findings === null) {
    statusBlock = <Notice tone="info">{h("findingsUnavailable")}</Notice>;
  }

  return (
    <div style={SECTION_STACK}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink-primary)" }}>{h("title")}</h2>
          <SysButton
            variant="secondary"
            size="compact"
            icon={RefreshCw}
            loading={analysis.status === "loading"}
            onClick={refresh}
            style={{ marginLeft: "auto" }}
          >
            {h("refresh")}
          </SysButton>
        </div>
        <FormHint>{h("intro")}</FormHint>
      </div>

      <div
        role="note"
        style={{
          padding: "10px 12px",
          borderRadius: 10,
          fontSize: 13,
          lineHeight: 1.5,
          color: TONES.warning.emphasis?.text ?? TONES.warning.text,
          background: TONES.warning.emphasis?.bg,
          border: `1px solid ${TONES.warning.emphasis?.border ?? "transparent"}`,
        }}
      >
        {h("band")}
      </div>

      {outOfDate ? (
        <p role="status" style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: TONES.warning.text }}>
          <CircleAlert size={13} aria-hidden="true" />
          {h("outOfDate")}
        </p>
      ) : null}
      {statusBlock}

      {shown.length === 0 ? <Notice tone="info">{h("noHooks")}</Notice> : null}
      {shown.map((hook) => (
        <HookCard
          key={hook}
          hook={hook}
          code={hookCode(form, hook)}
          entry={entries.get(hook) ?? null}
          contracts={form.hookContracts.filter((r) => r.values.hook === hook)}
          findings={findings}
          nodeOptions={nodeOptions}
          errors={errors}
          preserved={preserved}
          onChange={onChange}
        />
      ))}
      {shown.length > 0 && withoutCode.length > 0 ? (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "var(--ink-muted)" }}>
          {withoutCode.map((hook) => (
            <li key={hook}>
              {h(`hooks.${hook}`)} <span style={{ fontFamily: MONO }}>({hook})</span>: {h("noCode")}
            </li>
          ))}
        </ul>
      ) : null}

      {looseFindings.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h4 style={H4}>{h("otherFindings")}</h4>
          <FindingList findings={looseFindings} />
        </div>
      ) : null}
    </div>
  );
}
