// Marco de un estudio: los pasos a la izquierda y, mientras se prepara, la ficha con lo que se va a hacer a la derecha.

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { STEPS, type Check, type StepId } from "@/lib/mdaoStudies";
import { FOCUS, LINE, Mark, MONO, Rich, SANS, body, figure, small, strong } from "./ui";

export function Rail({ kind, step, reachable, onGo }: { kind: "aero" | "shape"; step: StepId; reachable: (s: StepId) => boolean; onGo: (s: StepId) => void }) {
  const t = useT();
  const all = STEPS[kind];
  const now = all.indexOf(step);
  return (
    <nav aria-label={t("mdao.study.home")} className="flex flex-col gap-1">
      {all.map((id, i) => {
        const here = i === now, past = i < now;
        return (
          <button key={id} type="button" disabled={!reachable(id)} aria-current={here ? "step" : undefined} onClick={() => onGo(id)} className={`grid items-center gap-x-3 rounded-lg px-3 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`} style={{ gridTemplateColumns: "28px minmax(0,1fr)", minHeight: 52, background: here ? "var(--surface-2)" : "transparent" }}>
            <span className="flex items-center justify-center rounded-full" style={{ width: 28, height: 28, border: `1.5px solid ${here || past ? "var(--electric)" : "#4A586A"}`, background: here ? "var(--electric)" : "transparent", color: here ? "var(--surface-0)" : past ? "#69B9FF" : "var(--ink-muted)", fontFamily: MONO, fontSize: 12, fontWeight: 600 }}>{past ? "✓" : i + 1}</span>
            <span className="flex flex-col">
              <span style={{ ...strong, lineHeight: "20px", fontWeight: here ? 600 : 500, color: here || past ? "var(--ink-primary)" : "var(--ink-muted)" }}>{t(`mdao.study.steps.${id}.name`)}</span>
              <span style={{ ...small, fontSize: "12px", lineHeight: "16px" }}>{t(`mdao.study.steps.${id}.sub`)}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

export function StudyCard({ sentence, facts, checks, cost, costNote }: { sentence: string; facts: [string, string][]; checks: Check[]; cost: string; costNote: string }) {
  const t = useT();
  const part = { borderTop: LINE, paddingTop: 16 };
  return (
    <aside aria-label={t("mdao.study.card.what")} className="flex flex-col gap-5 rounded-xl p-5" style={{ background: "var(--surface-1)", border: LINE }}>
      <div className="flex flex-col gap-2">
        <h2 style={{ ...small, fontWeight: 500 }}>{t("mdao.study.card.what")}</h2>
        <p style={{ fontFamily: SANS, fontSize: "16px", lineHeight: "25px", color: "var(--ink-primary)" }}><Rich text={sentence} /></p>
      </div>
      <dl className="flex flex-col gap-2" style={part}>
        {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt style={small}>{k}</dt><dd className="min-w-0 text-right" style={{ ...figure, fontSize: "13px", overflowWrap: "anywhere" }}>{v}</dd></div>)}
      </dl>
      <div className="flex flex-col gap-2.5" style={part}>
        <h2 style={{ ...small, fontWeight: 500 }}>{t("mdao.study.card.before")}</h2>
        {checks.map((c) => <div key={c.id} className="flex items-start gap-2.5"><Mark level={c.level} /><span style={{ ...body, color: "var(--ink-primary)" }}>{t(`mdao.study.check.${c.id}.${c.level}`)}</span></div>)}
      </div>
      <div className="flex flex-col gap-1" style={part}>
        <h2 style={{ ...small, fontWeight: 500 }}>{t("mdao.study.card.cost")}</h2>
        <p style={{ ...figure, fontSize: "24px", lineHeight: "32px", fontWeight: 600 }}>{cost}</p>
        <p style={body}>{costNote}</p>
      </div>
    </aside>
  );
}

export function Frame({ rail, card, children }: { rail: ReactNode; card?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-6 px-2 py-2">
      <div className="min-w-0" style={{ flex: "1 1 200px", maxWidth: 232 }}>{rail}</div>
      <div className="flex min-w-0 flex-col gap-5" style={{ flex: "999 1 440px" }}>{children}</div>
      {card ? <div className="min-w-0" style={{ flex: "1 1 280px", maxWidth: 340 }}>{card}</div> : null}
    </div>
  );
}
