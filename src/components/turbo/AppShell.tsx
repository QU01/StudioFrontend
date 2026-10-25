"use client";

// AppShell — the header and navigation for Turbo Studio.
//
// Tool density, not webpage density: 48px header, typography with four sizes and two
// weights, and `--electric` reserved for the active tab and the primary CTA. Everything
// else is surface and ink.

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export interface NavItem {
  href: string;
  label: string;
}

export const NAV: NavItem[] = [
  { href: "/turbo", label: "Cases" },
  { href: "/turbo/datos", label: "Data" },
  { href: "/turbo/diagnostico", label: "Diagnostics" },
];

function Wordmark() {
  return (
    // The wordmark goes home, and home is the landing: it is the only way back to it
    // once you are inside, and the gesture everyone tries first anyway.
    <Link href="/" className="flex items-center gap-3" aria-label="Turbo Studio home">
      {/* The logo is a 2160x2160 SVG with a PNG inside: it's used at a small, fixed
          size, which is where that raster still looks good. */}
      <img src="/quasar-logo.svg" alt="" aria-hidden="true" width={24} height={24} />
      <span
        style={{
          fontFamily: "var(--quasar-font-display)",
          fontSize: "var(--text-lg)",
          fontWeight: 600,
          letterSpacing: "0.02em",
        }}
      >
        Turbo Studio
      </span>
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "var(--text-xs)",
          letterSpacing: "0.15em",
          textTransform: "uppercase",
          color: "var(--ink-dim)",
        }}
      >
        MULTALL-open
      </span>
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  return (
    <div className="flex h-screen flex-col" style={{ background: "var(--surface-1)" }}>
      <header
        className="flex items-center justify-between px-5"
        style={{
          height: 48,
          flex: "0 0 auto",
          background: "var(--surface-0)",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        <Wordmark />
        <nav className="flex items-center gap-1" aria-label="Sections">
          {NAV.map((item) => {
            // `/` is the landing now, not Cases — it must not light a tab.
            const active =
              item.href === "/turbo"
                ? pathname === "/turbo" || pathname === "/turbo/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className="rounded-md px-3"
                style={{
                  // 36px tall: above the UI-SPEC's minimum touch target (34px).
                  lineHeight: "36px",
                  fontSize: "var(--text-sm)",
                  // The electric accent is reserved; the active tab is one of the few
                  // places it's allowed.
                  color: active ? "var(--electric)" : "var(--ink-muted)",
                  background: active ? "var(--surface-2)" : "transparent",
                }}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  );
}

/** Page header: technical eyebrow + title, the brand's structure. */
export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        <div
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "var(--text-xs)",
            letterSpacing: "0.15em",
            textTransform: "uppercase",
            color: "var(--ink-dim)",
          }}
        >
          {eyebrow}
        </div>
        <h1
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "var(--text-xl)",
            fontWeight: 600,
            marginTop: "var(--space-2)",
          }}
        >
          {title}
        </h1>
      </div>
      {children}
    </div>
  );
}

export default AppShell;
