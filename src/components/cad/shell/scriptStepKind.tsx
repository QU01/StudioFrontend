"use client";

// scriptStepKind (CV-2; CV-0-ESQUEMA-OPTREE-1.1 §2.7, lienzo Script/Main) — el paso `script` del
// documento mixto en el árbol y en el panel de operación:
//   · fila turquesa (`--script`) con la insignia de origen (QUO, Phy, migrado, generador);
//   · hijos de sólo lectura: las marcas `__step__` del bloque, cada una con su estado del worker y
//     su botón de retroceso (el marcador se para en `"<paso>:<marca>"`, `preview_until`);
//   · panel propio: los parámetros de la cabecera `# quasar-params` como campos (cambiar uno
//     reescribe SÓLO esa línea del bloque, dentro del ciclo Aceptar/Cancelar de la herramienta) y
//     el código del bloque en sólo lectura. Editar el código es otra vía (diálogo de código
//     íntegro + diff: QUO o la vista Código), nunca este panel.
// Se registra una vez al importarse (desde `useCadShell`).

import { useState } from "react";
import { paramValueProblem, scriptStepView, setScriptParamDefault, type ScriptParam, type ScriptStepView } from "@/lib/cadScript";
import { useT } from "@/lib/i18n";
import { CadIcon } from "./CadIcon";
import { MONO, focusRing } from "./shellUi";
import { registerStepKind, type StepPanelContext, type StepRowContext } from "./stepKinds";

const ORIGIN_KEYS: Record<string, string> = {
  quo: "cad.scriptStep.origin.quo",
  phy: "cad.scriptStep.origin.phy",
  migrated: "cad.scriptStep.origin.migrated",
  from_generator: "cad.scriptStep.origin.from_generator",
  user: "cad.scriptStep.origin.user",
};

function view(step: StepRowContext["step"]): ScriptStepView {
  return scriptStepView(step as unknown as Record<string, unknown>);
}

function OriginBadge({ ctx }: { ctx: StepRowContext }) {
  const t = useT();
  const v = view(ctx.step);
  return (
    <span
      className="shrink-0"
      title={t("cad.scriptStep.originTitle")}
      style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--script)", border: "1px solid var(--script-border)", background: "var(--script-bg)", borderRadius: "var(--radius-xs)", padding: "0 6px" }}
    >
      {t(ORIGIN_KEYS[v.origin] ?? ORIGIN_KEYS.user)}
    </span>
  );
}

function MarkRows({ ctx }: { ctx: StepRowContext }) {
  const t = useT();
  const v = view(ctx.step);
  if (v.marks.length === 0) {
    return (
      <div style={{ padding: "0 10px 4px 46px", fontSize: "11px", color: "var(--ink-dim)" }}>
        {t("cad.scriptStep.noMarks")}
      </div>
    );
  }
  return (
    <div role="group" aria-label={t("cad.scriptStep.marks", { name: ctx.name })} style={{ margin: "0 10px 4px 38px", borderLeft: "1px solid var(--script-border)" }}>
      {v.marks.map((m) => {
        const state = ctx.stateOf?.(`${v.stepId}:${m.mark}`);
        const failed = ctx.failedMark === m.mark;
        const here = ctx.rollbackMark === m.mark;
        return (
          <div key={m.mark} role="treeitem" aria-level={3} aria-selected={here} className="flex items-center" style={{ minHeight: 22, gap: 6, padding: "0 6px 0 10px", fontSize: "11.5px", color: ctx.notEvaluated ? "var(--ink-dim)" : "var(--ink-muted)" }}>
            <CadIcon name="mark-step" style={{ color: failed ? "var(--error)" : "var(--script)" }} />
            <span className="min-w-0 flex-1 truncate" style={{ fontFamily: MONO }}>{m.mark}</span>
            <span className="shrink-0" style={{ fontSize: "10.5px", color: failed ? "var(--error)" : "var(--ink-dim)" }}>
              {failed ? t("cad.scriptStep.markFailed") : state ? t(`cad.scriptStep.markState.${state}`) : t("cad.scriptStep.markLine", { line: m.line })}
            </span>
            {ctx.onRollbackMark ? (
              <button
                type="button"
                aria-pressed={here}
                title={here ? t("cad.scriptStep.rollbackLeave") : t("cad.scriptStep.rollbackHere")}
                aria-label={here ? t("cad.scriptStep.rollbackLeave") : t("cad.scriptStep.rollbackHere")}
                onClick={(e) => {
                  e.stopPropagation();
                  ctx.onRollbackMark?.(here ? null : m.mark);
                }}
                className={focusRing}
                style={{ border: 0, background: here ? "var(--electric)" : "transparent", color: here ? "var(--surface-0)" : "var(--ink-dim)", borderRadius: "var(--radius-xs)", padding: "0 4px", cursor: "pointer" }}
              >
                <CadIcon name="rollback" />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function ParamField({ p, readOnly, onCommit }: { p: ScriptParam; readOnly: boolean; onCommit: (value: number) => boolean }) {
  const t = useT();
  const [text, setText] = useState(String(p.default));
  const value = Number(text.replace(",", "."));
  const problem = text.trim() === "" ? "nan" : paramValueProblem(p, value);
  const commit = () => {
    if (problem || value === p.default) return;
    onCommit(value);
  };
  const id = `script-param-${p.nombre}`;
  return (
    <div className="flex flex-col" style={{ gap: 4 }}>
      <label htmlFor={id} className="flex items-baseline" style={{ gap: 6, fontSize: "12px", color: "var(--ink-muted)" }}>
        <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{p.nombre}</span>
        {p.descripcion ? <span className="truncate" style={{ color: "var(--ink-dim)" }}>{p.descripcion}</span> : null}
      </label>
      <div className="flex items-center" style={{ gap: 6 }}>
        <input
          id={id}
          inputMode="decimal"
          value={text}
          disabled={readOnly}
          aria-invalid={problem !== null}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
          className={focusRing}
          style={{ height: 30, flex: 1, minWidth: 0, padding: "0 8px", fontFamily: MONO, fontSize: "12px", color: "var(--ink-primary)", background: "var(--surface-0)", border: `1px solid ${problem ? "var(--error)" : "var(--border)"}`, borderRadius: "var(--radius-sm)" }}
        />
        <span style={{ fontSize: "11px", color: "var(--ink-dim)", minWidth: 28 }}>{p.unidad}</span>
      </div>
      {problem ? (
        <span role="alert" style={{ fontSize: "11px", color: "var(--error)" }}>
          {problem === "nan" ? t("cad.scriptStep.paramNaN") : t(problem === "min" ? "cad.scriptStep.paramMin" : "cad.scriptStep.paramMax", { value: String(problem === "min" ? p.min : p.max) })}
        </span>
      ) : p.min !== null && p.min !== undefined && p.max !== null && p.max !== undefined ? (
        <span style={{ fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.scriptStep.paramRange", { min: String(p.min), max: String(p.max) })}</span>
      ) : null}
    </div>
  );
}

function ScriptPanel({ ctx }: { ctx: StepPanelContext }) {
  const t = useT();
  const v = view(ctx.step);
  return (
    <div className="flex flex-col" style={{ padding: 14, gap: 14 }}>
      <div className="flex flex-col" style={{ gap: 4, fontSize: "12px", color: "var(--ink-muted)" }}>
        <div className="flex items-center" style={{ gap: 6 }}>
          <CadIcon name="script" style={{ color: "var(--script)" }} />
          <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>{v.name}</span>
        </div>
        <span style={{ color: "var(--ink-dim)" }}>
          {t("cad.scriptStep.summary", { lines: v.lines, marks: v.marks.length, params: v.params.length })}
        </span>
        {v.topLevel ? <span style={{ color: "var(--ink-dim)" }}>{t("cad.scriptStep.topLevel")}</span> : null}
      </div>
      <section aria-label={t("cad.scriptStep.params")} className="flex flex-col" style={{ gap: 10 }}>
        <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--ink-primary)" }}>{t("cad.scriptStep.params")}</div>
        {v.params.length === 0 ? (
          <span style={{ fontSize: "12px", color: "var(--ink-dim)" }}>{t("cad.scriptStep.noParams")}</span>
        ) : (
          v.params.map((p) => (
            <ParamField
              key={`${p.nombre}:${p.default}`}
              p={p}
              readOnly={ctx.readOnly}
              onCommit={(value) => {
                const source = setScriptParamDefault(v, p.nombre, value);
                if (source === null) return false;
                ctx.onChange({ source });
                return true;
              }}
            />
          ))
        )}
        <span style={{ fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.scriptStep.paramsNote")}</span>
      </section>
      <details>
        <summary className={focusRing} style={{ cursor: "pointer", fontSize: "12px", color: "var(--ink-muted)" }}>{t("cad.scriptStep.code")}</summary>
        <pre style={{ marginTop: 8, maxHeight: 320, overflow: "auto", padding: 10, fontFamily: MONO, fontSize: "11px", lineHeight: 1.5, color: "var(--ink-muted)", background: "var(--surface-0)", border: "1px solid var(--script-border)", borderRadius: "var(--radius-sm)", whiteSpace: "pre" }}>
          {v.source}
        </pre>
        <span style={{ fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.scriptStep.codeNote")}</span>
      </details>
    </div>
  );
}

registerStepKind("script", {
  icon: "script",
  tone: "script",
  renderBadge: (ctx) => <OriginBadge ctx={ctx} />,
  renderChildren: (ctx) => <MarkRows ctx={ctx} />,
  renderPanel: (ctx) => <ScriptPanel ctx={ctx} />,
});

export const SCRIPT_STEP_KIND_REGISTERED = true;
