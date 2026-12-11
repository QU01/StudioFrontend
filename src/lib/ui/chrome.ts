/** S0: existing Prime Radiant and QUO presentation tokens. */
export const chrome = {
  header: "#0D121A",
  aside: "#0E1319",
  composer: "#131922",
  composerLine: "#242D39",
  chip: "#1A212B",
  composerShadow: "0 10px 30px rgba(0,0,0,0.25)",
  pill: {
    ok: { bg: "#0F1F17", border: "#1F3B2C", text: "#86EFAC" },
    err: { bg: "#2A1515", border: "#4A1F1F", text: "#FCA5A5" },
    warn: { bg: "#1E1A12", border: "#3A2E14", text: "#FCD34D" },
    info: {
      bg: "color-mix(in oklch, var(--electric) 10%, var(--surface-0))",
      border: "color-mix(in oklch, var(--electric) 30%, transparent)",
      text: "var(--electric-bright)",
    },
  },
  card: "rounded-[14px] border border-[var(--border)] bg-[var(--surface-2)]",
} as const;
