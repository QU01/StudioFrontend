"use client";

// Árbol de producto del espacio de trabajo (fase 17, UI-SPEC §S4, §Estados, §Accesibilidad; D-336).
//
// - Todo expandido, sin plegado en esta fase [C-4]; sangría 8 + 16 px por nivel.
// - Cada nodo muestra el estado `shown` de `nodeStatuses` (precedencia Bloqueado > Fuera de
//   tolerancia > En curso > Verificado > Sin evidencia sobre él y sus descendientes) y su TRL.
// - Sin veredicto (`statuses === null`) no se inventa estado (T-17-18): se pinta «—».
// - Teclado: ↑/↓, Inicio/Fin mueven el foco (roving `tabIndex`); Enter/Espacio seleccionan.
// - La leyenda de los cinco estados queda fija al pie.

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { formatNumber, STATUS_PRECEDENCE, type NodeStatus } from "@/lib/systemsModel";
import type { ProductNodeJson, SystemSpecJson } from "@/lib/systemsTypes";
import { FOCUS_RING, StatusGlyph } from "./ui";

const MONO = "var(--quasar-font-mono)";

/** Etiqueta completa de cada estado (la leyenda usa la corta para fuera de tolerancia). */
export const NODE_STATUS_LABEL_KEY: Record<NodeStatus, string> = {
  bloqueado: "systems.status.blocked",
  fuera_tol: "systems.status.outOfTol",
  en_curso: "systems.status.inProgress",
  verificado: "systems.status.verified",
  sin_evidencia: "systems.status.noEvidence",
};

const LEGEND_LABEL_KEY: Record<NodeStatus, string> = {
  ...NODE_STATUS_LABEL_KEY,
  fuera_tol: "systems.status.outOfTolShort",
};

type FlatNode = { node: ProductNodeJson; level: number; hasChildren: boolean };

/** Recorrido en profundidad desde las raíces (nodos sin padre o con padre inexistente), a prueba de ciclos. */
function flatten(spec: SystemSpecJson): FlatNode[] {
  const nodes = spec.product_tree ?? [];
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string, ProductNodeJson[]>();
  const roots: ProductNodeJson[] = [];
  for (const n of nodes) {
    if (n.parent_id && ids.has(n.parent_id) && n.parent_id !== n.id) {
      const list = children.get(n.parent_id) ?? [];
      list.push(n);
      children.set(n.parent_id, list);
    } else {
      roots.push(n);
    }
  }
  const out: FlatNode[] = [];
  const seen = new Set<string>();
  const walk = (n: ProductNodeJson, level: number) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    const kids = children.get(n.id) ?? [];
    out.push({ node: n, level, hasChildren: kids.length > 0 });
    for (const k of kids) walk(k, level + 1);
  };
  for (const r of roots) walk(r, 1);
  return out;
}

export function ProductTree({
  spec,
  statuses,
  selectedNodeId,
  onSelect,
}: {
  spec: SystemSpecJson;
  statuses: Record<string, { own: NodeStatus; shown: NodeStatus }> | null;
  selectedNodeId: string | null;
  onSelect: (nodeId: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const items = useMemo(() => flatten(spec), [spec]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const itemRefs = useRef(new Map<string, HTMLLIElement>());

  const tabStop =
    (focusId && items.some((x) => x.node.id === focusId) ? focusId : null) ??
    (selectedNodeId && items.some((x) => x.node.id === selectedNodeId) ? selectedNodeId : null) ??
    items[0]?.node.id ??
    null;

  const moveFocus = (index: number) => {
    const target = items[index];
    if (!target) return;
    setFocusId(target.node.id);
    itemRefs.current.get(target.node.id)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>, index: number, id: string) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        moveFocus(Math.min(index + 1, items.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        moveFocus(Math.max(index - 1, 0));
        break;
      case "Home":
        e.preventDefault();
        moveFocus(0);
        break;
      case "End":
        e.preventDefault();
        moveFocus(items.length - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        onSelect(id);
        break;
      default:
        break;
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div style={{ padding: "16px 16px 8px", display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span
          style={{
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1.4,
            textTransform: "uppercase",
            letterSpacing: "0.06em",
            color: "var(--ink-muted)",
          }}
        >
          {t("systems.tree.title")}
        </span>
        <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-dim)" }}>{t("systems.tree.hint")}</span>
      </div>

      <ul
        role="tree"
        aria-label={t("systems.tree.title")}
        style={{ listStyle: "none", margin: 0, padding: "0 8px 8px", flex: 1, minHeight: 0, overflowY: "auto" }}
      >
        {items.map(({ node, level, hasChildren }, index) => {
          const selected = node.id === selectedNodeId;
          const status = statuses?.[node.id]?.shown ?? null;
          const trl = typeof node.trl === "number" && Number.isFinite(node.trl) ? node.trl : null;
          const label = node.nombre || node.id;
          return (
            <li
              key={node.id}
              ref={(el) => {
                if (el) itemRefs.current.set(node.id, el);
                else itemRefs.current.delete(node.id);
              }}
              role="treeitem"
              aria-level={level}
              aria-selected={selected}
              aria-expanded={hasChildren ? true : undefined}
              tabIndex={node.id === tabStop ? 0 : -1}
              onClick={() => {
                setFocusId(node.id);
                onSelect(node.id);
              }}
              onKeyDown={(e) => onKeyDown(e, index, node.id)}
              onFocus={() => setFocusId(node.id)}
              className={FOCUS_RING}
              style={{
                height: 36,
                display: "flex",
                alignItems: "center",
                gap: 8,
                paddingLeft: 8 + 16 * (level - 1),
                paddingRight: 8,
                borderRadius: 8,
                background: selected ? "rgba(58,160,255,0.16)" : "transparent",
                cursor: "pointer",
                fontSize: 14,
                lineHeight: 1.5,
                color: "var(--ink-primary)",
              }}
            >
              {status ? (
                <>
                  <StatusGlyph kind={status} size={16} />
                  <span className="sr-only">{t(NODE_STATUS_LABEL_KEY[status])}</span>
                </>
              ) : (
                <span aria-hidden style={{ width: 16, flexShrink: 0, textAlign: "center", color: "var(--ink-dim)" }}>
                  {t("systems.common.none")}
                </span>
              )}
              <span
                title={label}
                style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              >
                {label}
              </span>
              <span
                style={{
                  flexShrink: 0,
                  fontFamily: MONO,
                  fontSize: 12,
                  lineHeight: 1.4,
                  padding: "0 4px",
                  border: "1px solid var(--sys-control-border)",
                  borderRadius: 4,
                  color: "var(--ink-muted)",
                }}
              >
                {trl === null ? t("systems.tree.trlNone") : t("systems.tree.trl", { n: formatNumber(trl, locale, 0) })}
              </span>
            </li>
          );
        })}
      </ul>

      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: "12px 16px",
          borderTop: "1px solid var(--sys-divider)",
          display: "flex",
          flexWrap: "wrap",
          gap: "8px 12px",
          flexShrink: 0,
        }}
      >
        {STATUS_PRECEDENCE.map((s) => (
          <li
            key={s}
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}
          >
            <StatusGlyph kind={s} size={14} />
            <span>{t(LEGEND_LABEL_KEY[s])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
