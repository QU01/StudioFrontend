/** Three staggered dots that show QUO is mid-turn; static under prefers-reduced-motion. */
export function QuoTypingDots({ color = "var(--cyan)" }: { color?: string }) {
  return (
    <span aria-hidden="true" data-quo-dots="" className="quo-dots inline-flex shrink-0 items-center" style={{ gap: 4, color }}>
      <style>{`
        .quo-dots > span { width: 4px; height: 4px; border-radius: 999px; background: currentColor; }
        @media (prefers-reduced-motion: no-preference) {
          .quo-dots > span { animation: quoDotsWave 1.2s ease-in-out infinite; }
          .quo-dots > span:nth-child(2) { animation-delay: 0.15s; }
          .quo-dots > span:nth-child(3) { animation-delay: 0.3s; }
          @keyframes quoDotsWave {
            0%, 60%, 100% { opacity: 0.35; transform: translateY(0); }
            30% { opacity: 1; transform: translateY(-3px); }
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .quo-dots > span { animation: none; }
        }
      `}</style>
      <span data-quo-dot="1" />
      <span data-quo-dot="2" />
      <span data-quo-dot="3" />
    </span>
  );
}
