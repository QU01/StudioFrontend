"use client";

// Paso 13 «Trazabilidad» del formulario de autoría 2.0 (fase 24, 24-15; SYS-60, SYS-61; D-482, D-483,
// D-484, D-488): editor de las relaciones tipadas EXPLÍCITAS del borrador, con las que Studio deriva a la
// vista. El editor de los contratos de los hooks del mismo paso es de 24-16.
//
// - Vista derivada del borrador: al entrar en el paso y con «Actualizar» se manda a `postDraftTrace` la
//   spec que guardaría el formulario (`specFromForm`, sin filtrar nada) con la auditoría encendida. Estados:
//   cargando, error (una fila a medias o una sección sin terminar hace que el servidor rechace la forma; se
//   listan las relaciones incompletas), ilegible (`unreadableTraceView`) y lista. Si el formulario cambió
//   después de la última respuesta, un aviso dice que la vista está desfasada. Nunca bloquea la edición y
//   no se pide en cada tecla.
// - Arriba, la matriz en modo edición (`TraceMatrix` con `editable`): «Añadir» desde una celda abre una
//   fila nueva con el requisito y el tipo de la columna; «Quitar» en el chip de una explícita la borra del
//   formulario. Debajo, la lista de explícitas: id, tipo (`RELATION_TYPES`, los cinco de D-483 primero),
//   origen y destino con dos selectores cada uno (sección y elemento del borrador) y la justificación.
// - Una fila cuya terna (tipo, origen, destino) ya está en la vista derivada lo dice con el texto de la
//   regla de redundancia y puede quedarse para añadir su justificación (D-482). El cliente no deriva nada:
//   compara con las relaciones que devuelve el servidor (A1) y no juzga lo inusual (A14).
// - Hallazgos del servidor (`auditoria.hallazgos` cuyo campo es `relations[<id>]…`) bajo su fila, con la
//   severidad como texto (bloquea, aviso, información) y el texto de la regla; lo inusual añade que no
//   impide publicar (D-483). Los que no encajan con ninguna fila se listan aparte.
// - Las filas pueden quedar incompletas: nada de aquí impide guardar el borrador (D-488).
// - Todo texto del spec o del servidor se pinta como texto de React, nunca como HTML (T-24-61).

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CircleAlert, RefreshCw } from "lucide-react";
import { Notice } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { postDraftTrace } from "@/lib/systems";
import {
  blankRelationValues,
  fieldDomId,
  newRowKey,
  nextRelationId,
  specFromForm,
  type FormRow,
  type RelationValues,
  type SystemForm,
} from "@/lib/systemsForm";
import {
  RELATION_TYPES,
  ruleCopyKey,
  selectionFromCell,
  selectionFromNode,
  selectionHighlights,
  unreadableTraceView,
  type TraceHighlights,
  type TraceSelection,
} from "@/lib/systemsModel";
import type {
  AuditFinding,
  AuditSeverity,
  RelationType,
  SystemSpecJson,
  TraceMatrixColumn,
  TraceRelation,
  TraceView,
  TraceViewResponse,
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
  type SectionProps,
  type SelectOption,
} from "./FormFields";
import { TraceMatrix } from "./TraceMatrix";
import { SysButton, TONES } from "./ui";

/** Petición de la vista derivada: la spec que se mandó y su huella para saber si la vista está desfasada. */
interface DraftRequest {
  name: string;
  spec: SystemSpecJson;
  specKey: string;
  n: number;
}

type DraftView =
  | { status: "noName" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "unreadable"; path: string }
  | { status: "ready"; data: TraceViewResponse; specKey: string };

async function fetchDraftView(req: DraftRequest): Promise<DraftView> {
  const res = await postDraftTrace(req.name, req.spec, { auditoria: true });
  if (res === null) return { status: "error" };
  const bad = unreadableTraceView(res);
  if (bad !== null) return { status: "unreadable", path: bad };
  return { status: "ready", data: res, specKey: req.specKey };
}

/**
 * Secciones del spec que pueden ser extremo de una relación (`relations.SECCIONES_ELEMENTO`), en el orden
 * del esquema, con la clave de su etiqueta. Es sólo la lista del selector: el servidor juzga la sección.
 */
const ELEMENT_SECTIONS: readonly { section: string; label: string }[] = [
  { section: "product_tree", label: "systems.form.steps.tree" },
  { section: "requirements", label: "systems.form.steps.requirements" },
  { section: "interfaces", label: "systems.form.steps.interfaces" },
  { section: "budgets", label: "systems.form.steps.budgets" },
  { section: "risks", label: "systems.review.sectionRisks" },
  { section: "needs", label: "systems.form.steps.needs" },
  { section: "verifications", label: "systems.form.steps.verifications" },
  { section: "decisions", label: "systems.form.steps.decisions" },
  { section: "stakeholders", label: "systems.sections.stakeholders" },
  { section: "moes", label: "systems.sections.moes" },
  { section: "scenarios", label: "systems.sections.scenarios" },
  { section: "validations", label: "systems.sections.validations" },
  { section: "functions", label: "systems.sections.functions" },
  { section: "logical_elements", label: "systems.sections.logical_elements" },
  { section: "allocations_arch", label: "systems.sections.allocations_arch" },
  { section: "ports", label: "systems.sections.ports" },
  { section: "external_components", label: "systems.sections.external_components" },
  { section: "integration_steps", label: "systems.sections.integration_steps" },
  { section: "modes", label: "systems.sections.modes" },
  { section: "mode_transitions", label: "systems.sections.mode_transitions" },
];

interface DraftElement {
  id: string;
  name: string;
}

function el(id: string, name: string): DraftElement {
  return { id, name };
}

/** Elementos del borrador por sección del spec (id y un nombre legible), sin las filas sin id. */
function draftElements(form: SystemForm): Record<string, DraftElement[]> {
  const risks = Array.isArray(form.specExtras.risks) ? (form.specExtras.risks as unknown[]) : [];
  const out: Record<string, DraftElement[]> = {
    product_tree: form.tree.map((r) => el(r.values.id, r.values.nombre)),
    requirements: form.requirements.map((r) => el(r.values.id, r.values.texto)),
    interfaces: form.interfaces.map((r) => el(r.values.id, r.values.nombre)),
    budgets: form.budgets.map((r) => el(r.values.id, r.values.parametro)),
    risks: risks.flatMap((x) => {
      if (typeof x !== "object" || x === null) return [];
      const o = x as Record<string, unknown>;
      return typeof o.id === "string" ? [el(o.id, typeof o.descripcion === "string" ? o.descripcion : "")] : [];
    }),
    needs: form.needs.map((r) => el(r.values.id, r.values.texto)),
    verifications: form.verifications.map((r) => el(r.values.id, r.values.descripcion)),
    decisions: form.decisions.map((r) => el(r.values.id, r.values.titulo)),
    stakeholders: form.stakeholders.map((r) => el(r.values.id, r.values.nombre)),
    moes: form.moes.map((r) => el(r.values.id, r.values.nombre)),
    scenarios: form.scenarios.map((r) => el(r.values.id, r.values.nombre)),
    validations: form.validations.map((r) => el(r.values.id, r.values.criterio)),
    functions: form.functions.map((r) => el(r.values.id, r.values.nombre)),
    logical_elements: form.logical_elements.map((r) => el(r.values.id, r.values.nombre)),
    allocations_arch: form.allocations_arch.map((r) => el(r.values.id, `${r.values.source_id} → ${r.values.target_id}`)),
    ports: form.ports.map((r) => el(r.values.id, r.values.nombre)),
    external_components: form.external_components.map((r) => el(r.values.id, r.values.referencia)),
    integration_steps: form.integration_steps.map((r) => el(r.values.id, r.values.nombre)),
    modes: form.modes.map((r) => el(r.values.id, r.values.nombre)),
    mode_transitions: form.mode_transitions.map((r) => el(r.values.id, `${r.values.from_mode} → ${r.values.to_mode}`)),
  };
  for (const k of Object.keys(out)) out[k] = out[k].filter((e) => e.id.trim() !== "");
  return out;
}

/** ¿Le falta a la fila algo que el servidor exige para leer la forma (id, tipo de la lista, extremos)? */
function isIncomplete(v: RelationValues): boolean {
  return (
    v.id.trim() === "" ||
    !(RELATION_TYPES as readonly string[]).includes(v.tipo) ||
    v.source_id.trim() === "" ||
    v.target_id.trim() === ""
  );
}

/** Hallazgos de una relación: los de `relations[<id>]` y los de sus campos (`relations[<id>].target_id`). */
function findingsOf(findings: readonly AuditFinding[], id: string): AuditFinding[] {
  if (id.trim() === "") return [];
  const at = `relations[${id}]`;
  return findings.filter((f) => f.campo === at || f.campo.startsWith(`${at}.`));
}

/**
 * Relación derivada de la vista con la misma terna que la fila (D-482). Una sección sin indicar en la fila
 * vale para cualquiera. Sólo cuentan las que tienen procedencia de un campo de enlace (implícita o ambas).
 */
function derivedTwin(view: TraceView | null, v: RelationValues): TraceRelation | null {
  if (!view || v.source_id.trim() === "" || v.target_id.trim() === "") return null;
  const sameEnd = (end: { seccion: string; id: string }, id: string, section: string) =>
    end.id === id && (section.trim() === "" || end.seccion === section);
  return (
    view.relaciones.find(
      (r) =>
        r.origen !== "explicita" &&
        r.tipo === v.tipo &&
        sameEnd(r.source, v.source_id, v.source_section) &&
        sameEnd(r.target, v.target_id, v.target_section),
    ) ?? null
  );
}

const SEVERITY_TONE: Record<AuditSeverity, keyof typeof TONES> = {
  bloquea: "error",
  aviso: "warning",
  info: "info",
};

function FindingItem({ finding }: { finding: AuditFinding }) {
  const t = useT();
  const tone = TONES[SEVERITY_TONE[finding.severidad] ?? "neutral"];
  const copy = ruleCopyKey(finding.regla);
  return (
    <li style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 12, lineHeight: 1.45 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <span
          style={{
            padding: "0 6px",
            borderRadius: 999,
            fontWeight: 600,
            color: tone.text,
            background: tone.chipBg,
          }}
        >
          {t(`systems.form.relations.severity.${finding.severidad}`)}
        </span>
        <span style={{ color: "var(--ink-primary)" }}>{copy ? t(copy) : finding.regla}</span>
      </span>
      {finding.explicacion ? <span style={{ color: "var(--ink-muted)" }}>{finding.explicacion}</span> : null}
      {finding.regla === "relacion_inusual" ? (
        <span style={{ color: "var(--ink-muted)" }}>{t("systems.form.relations.doesNotBlock")}</span>
      ) : null}
    </li>
  );
}

function FindingList({ findings }: { findings: readonly AuditFinding[] }) {
  if (findings.length === 0) return null;
  return (
    <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
      {findings.map((f, i) => (
        <FindingItem key={`${f.campo}\u0000${f.regla}\u0000${i}`} finding={f} />
      ))}
    </ul>
  );
}

const EMPTY_HIGHLIGHTS: TraceHighlights = { nodes: new Set(), relations: new Set(), cells: new Set() };

export function FormRelationsSection({ form, onChange, errors, preserved }: SectionProps) {
  const t = useT();
  const r = (k: string, vars?: Record<string, string | number>) => t(`systems.form.relations.${k}`, vars);

  const name = form.registryName.trim();
  const currentSpec = useMemo(() => specFromForm(form), [form]);
  const currentKey = useMemo(() => JSON.stringify(currentSpec), [currentSpec]);
  // La vista se pide al entrar (montaje) y con «Actualizar»; el «cargando» lo ponen el montaje y el
  // manejador, nunca el efecto, que sólo escribe tras el await.
  const [request, setRequest] = useState<DraftRequest | null>(() =>
    name ? { name, spec: currentSpec, specKey: currentKey, n: 0 } : null,
  );
  const [view, setView] = useState<DraftView>(() => (name ? { status: "loading" } : { status: "noName" }));
  const [selection, setSelection] = useState<TraceSelection | null>(null);

  useEffect(() => {
    if (request === null) return;
    let cancelled = false;
    (async () => {
      const next = await fetchDraftView(request);
      if (!cancelled) setView(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [request]);

  const refresh = () => {
    if (!name) {
      setView({ status: "noName" });
      return;
    }
    setView({ status: "loading" });
    setRequest((prev) => ({ name, spec: currentSpec, specKey: currentKey, n: (prev?.n ?? 0) + 1 }));
  };

  const ready = view.status === "ready" ? view.data : null;
  const traza = ready?.traza ?? null;
  const outOfDate = view.status === "ready" && view.specKey !== currentKey;
  const findings = useMemo(
    () => (ready?.auditoria?.hallazgos ?? []).filter((f) => f.campo === "relations" || f.campo.startsWith("relations[") || f.campo.startsWith("relations.")),
    [ready],
  );
  const formIds = useMemo(() => new Set(form.relations.map((x) => x.values.id).filter((id) => id.trim() !== "")), [form.relations]);
  const looseFindings = findings.filter((f) => {
    const m = /^relations\[([^\]]+)\]/.exec(f.campo);
    return !m || !formIds.has(m[1]);
  });
  const highlights = useMemo(() => (traza ? selectionHighlights(traza, selection) : EMPTY_HIGHLIGHTS), [traza, selection]);
  const retiredIds = useMemo(
    () => new Set((traza?.nodos ?? []).filter((n) => n.seccion === "requirements" && n.retirado).map((n) => n.id)),
    [traza],
  );
  const elements = useMemo(() => draftElements(form), [form]);
  const incomplete = form.relations.filter((x) => isIncomplete(x.values));

  const sectionOptions: SelectOption[] = [
    { value: "", label: r("anySection") },
    ...ELEMENT_SECTIONS.map((s) => ({ value: s.section, label: t(s.label) })),
  ];
  const typeOptions: SelectOption[] = RELATION_TYPES.map((tipo) => ({
    value: tipo,
    label: `${tipo} · ${t(`systems.trace.relationType.${tipo}`)}`,
  }));
  const elementOptions = (section: string, current: string): SelectOption[] => {
    const list = elements[section] ?? [];
    const opts: SelectOption[] = [
      { value: "", label: r("chooseElement") },
      ...list.map((e) => ({ value: e.id, label: e.name ? `${e.id} · ${e.name}` : e.id })),
    ];
    if (current.trim() !== "" && !list.some((e) => e.id === current)) opts.push({ value: current, label: r("notInDraft", { id: current }) });
    return opts;
  };

  const setRelation = (key: string, patch: Partial<RelationValues>) =>
    onChange((prev) => ({ ...prev, relations: patchRow(prev.relations, key, patch) }));
  const addRelation = (values: RelationValues, focusField: keyof RelationValues) => {
    const key = newRowKey("rl");
    onChange((prev) => ({
      ...prev,
      relations: [...prev.relations, { key, original: null, values: { ...values, id: nextRelationId(prev.relations) } }],
    }));
    // El foco va al primer campo por completar de la fila nueva cuando ya está en el DOM.
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => document.getElementById(fieldDomId("relations", key, focusField))?.focus());
    }
  };
  const removeRelation = (key: string) => onChange((prev) => ({ ...prev, relations: prev.relations.filter((x) => x.key !== key) }));
  const removeRelationById = (id: string) =>
    onChange((prev) => {
      const at = prev.relations.findIndex((x) => x.values.id === id);
      return at < 0 ? prev : { ...prev, relations: prev.relations.filter((_, i) => i !== at) };
    });

  /**
   * Fila nueva desde una celda (D-484): el requisito de la fila va en el extremo que el servidor espera para
   * el tipo de la columna (`relations.EXPECTED_ENDPOINTS`): deriva sale del requisito; satisface y verifica
   * llegan a él; valida llega a la necesidad de origen del requisito (la que lee la columna «Validado por»),
   * prellenada si la celda «Origen» tiene una sola.
   */
  const addFromCell = (requisito: string, tipo: RelationType, columna: TraceMatrixColumn) => {
    const base = { ...blankRelationValues(), tipo };
    if (columna === "origen") {
      addRelation({ ...base, source_section: "requirements", source_id: requisito, target_section: "needs" }, "target_id");
      return;
    }
    if (columna === "valida") {
      const row = traza?.matriz.filas.find((f) => f.id === requisito);
      const needs = [...new Set((row?.celdas.origen ?? []).filter((e) => e.seccion === "needs").map((e) => e.id))];
      const target = needs.length === 1 ? needs[0] : "";
      addRelation({ ...base, source_section: "validations", target_section: "needs", target_id: target }, "source_id");
      return;
    }
    const source = columna === "satisface" ? "functions" : "verifications";
    addRelation({ ...base, source_section: source, target_section: "requirements", target_id: requisito }, "source_id");
  };

  const endpoint = (row: FormRow<RelationValues>, side: "source" | "target"): ReactNode => {
    const v = row.values;
    const base = { section: "relations" as const, rowKey: row.key, errors };
    const sectionField = side === "source" ? "source_section" : "target_section";
    const idField = side === "source" ? "source_id" : "target_id";
    const section = v[sectionField];
    const id = v[idField];
    return (
      <>
        <SelectField
          {...base}
          field={sectionField}
          label={r(side === "source" ? "cols.sourceSection" : "cols.targetSection")}
          value={section}
          options={sectionOptions}
          onChange={(x) => setRelation(row.key, { [sectionField]: x })}
          mono
        />
        {section === "" ? (
          <TextField
            {...base}
            field={idField}
            label={r(side === "source" ? "cols.sourceId" : "cols.targetId")}
            value={id}
            onChange={(x) => setRelation(row.key, { [idField]: x })}
            mono
          />
        ) : (
          <SelectField
            {...base}
            field={idField}
            label={r(side === "source" ? "cols.sourceId" : "cols.targetId")}
            value={id}
            options={elementOptions(section, id)}
            onChange={(x) => setRelation(row.key, { [idField]: x })}
            mono
          />
        )}
      </>
    );
  };

  const renderRelation = (row: FormRow<RelationValues>) => {
    const v = row.values;
    const base = { section: "relations" as const, rowKey: row.key, errors };
    const rowFindings = findingsOf(findings, v.id);
    // Si el servidor ya lo dice (`relacion_redundante` de la fila guardada en la vista), no se repite.
    const twin = rowFindings.some((f) => f.regla === "relacion_redundante") ? null : derivedTwin(traza, v);
    const twinFields = twin
      ? twin.procedencia.map((p) => (typeof p.campo === "string" ? p.campo : null)).filter((x): x is string => x !== null)
      : [];
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <FieldGrid min={170}>
          <TextField {...base} field="id" label={r("cols.id")} value={v.id} onChange={(x) => setRelation(row.key, { id: x })} mono />
          <SelectField
            {...base}
            field="tipo"
            label={r("cols.tipo")}
            value={v.tipo}
            options={typeOptions}
            onChange={(x) => setRelation(row.key, { tipo: x })}
            mono
          />
          {endpoint(row, "source")}
          {endpoint(row, "target")}
          <TextField
            {...base}
            field="rationale"
            label={r("cols.rationale")}
            value={v.rationale}
            onChange={(x) => setRelation(row.key, { rationale: x })}
            multiline
            rows={2}
            wide
          />
        </FieldGrid>
        {twin ? (
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: TONES.warning.text }}>
            <span style={{ fontWeight: 600 }}>{t("systems.rules.relacion_redundante")}</span>{" "}
            <span style={{ color: "var(--ink-muted)" }}>
              {twinFields.length > 0 ? r("redundant", { fields: twinFields.join(", ") }) : r("redundantNoField")}
            </span>
          </p>
        ) : null}
        <FindingList findings={rowFindings} />
        <PreservedBlock fields={preservedEntries(preserved.relations[row.key], row.original)} />
      </div>
    );
  };

  let viewBlock: ReactNode = null;
  if (view.status === "noName") {
    viewBlock = <Notice tone="info">{r("noName")}</Notice>;
  } else if (view.status === "loading") {
    viewBlock = (
      <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--ink-muted)" }}>
        {r("loading")}
      </p>
    );
  } else if (view.status === "error") {
    viewBlock = (
      <div role="alert" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <Notice tone="warn">{r("error")}</Notice>
        {incomplete.length > 0 ? (
          <p style={{ margin: 0, fontSize: 12, color: "var(--ink-muted)" }}>
            {r("incompleteRows", { ids: incomplete.map((x) => x.values.id.trim() || `#${form.relations.indexOf(x) + 1}`).join(", ") })}
          </p>
        ) : null}
      </div>
    );
  } else if (view.status === "unreadable") {
    viewBlock = (
      <div role="alert">
        <Notice tone="warn">{r("unreadable", { path: view.path })}</Notice>
      </div>
    );
  } else if (traza === null) {
    viewBlock = <Notice tone="info">{r("noTrace", { message: ready?.mensaje ?? "" })}</Notice>;
  } else {
    viewBlock = (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {traza.truncado.relaciones || traza.truncado.nodos ? <Notice tone="info">{r("truncated")}</Notice> : null}
        <TraceMatrix
          matrix={traza.matriz}
          coverage={traza.cobertura}
          highlights={highlights}
          selection={selection}
          retiredIds={retiredIds}
          onSelectCell={(requisito, columna) => setSelection((cur) => selectionFromCell(cur, requisito, columna))}
          onSelectRow={(requisito) => setSelection((cur) => selectionFromNode(cur, "requirements", requisito))}
          editable
          onAddRelation={addFromCell}
          onRemoveRelation={removeRelationById}
          removableIds={formIds}
        />
      </div>
    );
  }

  return (
    <div style={SECTION_STACK}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink-primary)" }}>{r("title")}</h2>
        <FormHint>{r("intro")}</FormHint>
      </div>

      <section aria-label={r("matrixTitle")} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--ink-primary)" }}>{r("matrixTitle")}</h3>
          <SysButton
            variant="secondary"
            size="compact"
            icon={RefreshCw}
            loading={view.status === "loading"}
            onClick={refresh}
            style={{ marginLeft: "auto" }}
          >
            {r("refresh")}
          </SysButton>
        </div>
        <FormHint>{r("matrixHint")}</FormHint>
        {outOfDate ? (
          <p role="status" style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: TONES.warning.text }}>
            <CircleAlert size={13} aria-hidden="true" />
            {r("outOfDate")}
          </p>
        ) : null}
        {viewBlock}
        {looseFindings.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--ink-primary)" }}>{r("otherFindings")}</h4>
            <FindingList findings={looseFindings} />
          </div>
        ) : null}
      </section>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <FormHint>{r("endpointsHint")}</FormHint>
        <RowTable
          title={r("listTitle")}
          itemLabel={r("relation")}
          itemsLabel={r("relationsPlural")}
          rows={form.relations}
          rowLabel={(row) => row.values.id}
          renderRow={renderRelation}
          onAdd={() => addRelation(blankRelationValues(), "source_id")}
          onRemove={removeRelation}
        />
      </div>
    </div>
  );
}
