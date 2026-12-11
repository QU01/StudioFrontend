"use client";

// Landing — the screen the app opens on, every launch.
//
// It is a front door, not a splash: it says what the program is, offers the two ways in,
// and reports the ONE fact that decides whether anything here will work — whether the
// chain is installed. Those versions are read from `/binaries` at runtime, never written
// into the markup. A launch screen that claims the chain is ready while the binaries are
// missing would be lying at the worst possible moment.
//
// The three machines under the water are the real renders out of Phy-AT and Phy-CT. They
// are decoration in the sense that you can ignore them, and not decoration in the sense
// that they are this program's actual subject.

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Boxes } from "lucide-react";
import { api, ApiError, type BinariesReport, type ExampleRun } from "@/lib/turbo/api";
import { createTank, webglAvailable, type TankHandle, type TankPart } from "@/lib/turbo/tank";

// Five pieces, three families. The two at the back are there for depth — the water eats
// almost all of them, and that is what makes it read as a tank rather than three objects
// floating in the dark.
const PARTS: TankPart[] = [
  { src: "/machines/radial-rotor.png", x: -4.55, y: -1.05, z: 0.8, h: 4.05, rot: 0.06, bob: 0.9, dim: 1.0, tag: 0 },
  { src: "/machines/stator-ring.png", x: 4.7, y: -0.8, z: 0.4, h: 4.1, rot: -0.05, bob: 1.2, dim: 1.0, tag: 1 },
  { src: "/machines/axial-rotor.png", x: 0.2, y: -3.45, z: -3.2, h: 4.4, rot: 0.03, bob: 0.7, dim: 0.8, tag: 2 },
  { src: "/machines/stator-ring.png", x: -8.6, y: 2.4, z: -9.2, h: 3.5, rot: 0.1, bob: 1.5, dim: 0.5, tag: -1 },
  { src: "/machines/axial-rotor.png", x: 8.9, y: 2.6, z: -9.8, h: 3.3, rot: -0.09, bob: 1.1, dim: 0.46, tag: -1 },
];

const LABELS = [
  { name: "Radial rotor", from: "Phy-CT · MIX" },
  { name: "Stator ring", from: "Phy-AT · AXI" },
  { name: "Axial rotor", from: "Phy-AT · AXI" },
];

export function Landing() {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<(HTMLDivElement | null)[]>([]);
  const hint = useRef<HTMLDivElement>(null);

  const [bin, setBin] = useState<BinariesReport | null>(null);
  const [binError, setBinError] = useState(false);
  const [example, setExample] = useState<ExampleRun | null>(null);
  const [busy, setBusy] = useState(false);
  // Una navegacion local tarda poco, pero no cero. Sin acuse de recibo, ese hueco se
  // lee como un boton que no responde, y desde fuera no hay forma de distinguir
  // "esta yendo" de "esta roto".
  const [leaving, startLeaving] = useTransition();

  useEffect(() => {
    let alive = true;
    api
      .binaries()
      .then((b) => alive && setBin(b))
      .catch(() => alive && setBinError(true));
    api
      .listExamples()
      .then((d) => alive && setExample(d.examples[0] ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // WebGL is probed HERE and never kept in state. It only decides whether to build the
  // tank, and there is no server to disagree with: putting it in state would mean a
  // render on the client that the prerendered HTML never had, which is the hydration
  // mismatch that makes React throw the whole tree away.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    if (!webglAvailable()) {
      el.style.display = "none";
      if (hint.current) hint.current.style.display = "none";
      return;
    }

    // Someone who asked their system for less motion gets a still tank: the machines are
    // still there, the water just doesn't move. Hiding the whole thing would take away
    // the only picture of what this program is about.
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let handle: TankHandle | null = null;
    try {
      handle = createTank(el, {
        parts: PARTS,
        still,
        // Called every frame per tagged part, so it writes to the DOM directly instead of
        // going through state: sixty re-renders a second to move a label would drop frames
        // on the one screen that has to feel effortless.
        onHover: (tag, at, amount) => {
          const node = tags.current[tag];
          if (!node || !at) return;
          node.style.left = `${(at.x * 100).toFixed(2)}%`;
          node.style.top = `${(at.y * 100 - 15).toFixed(2)}%`;
          node.style.opacity = amount.toFixed(3);
          node.style.transform = `translate(-50%, ${(-50 + (1 - amount) * 16).toFixed(1)}%)`;
          if (hint.current) hint.current.style.opacity = amount > 0.05 ? "0" : "1";
        },
      });
    } catch {
      // A tank that won't start is not a reason to show a black screen: everything else
      // on this page still works.
      el.style.display = "none";
    }
    return () => handle?.dispose();
  }, []);

  const openExample = useCallback(async () => {
    if (!example) return;
    setBusy(true);
    try {
      // Reuse the import if it is already here. Importing again would work, but the
      // landing is reachable from every screen through the wordmark, and a button that
      // quietly breeds a new copy of the same case each time it is pressed is how a
      // case list becomes useless.
      const already = (await api.listCases()).find(
        (c) => c.name === example.name && c.last_run?.run_id,
      );
      const runId = already?.last_run?.run_id ?? (await api.importExample(example.name)).run_id;
      startLeaving(() => router.push(`/turbo/campo/?run=${runId}`));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : String(e));
      setBusy(false);
    }
  }, [example, router]);

  const ready = bin?.ready === true;
  const chainState = binError
    ? { dot: "var(--ink-dim)", label: "ENGINE NOT ANSWERING" }
    : !bin
      ? { dot: "var(--ink-dim)", label: "CHECKING THE CHAIN" }
      : ready
        ? { dot: "var(--success)", label: "CHAIN READY" }
        : { dot: "var(--warning)", label: "CHAIN INCOMPLETE" };

  return (
    <div
      className="relative overflow-hidden"
      style={{ height: "100vh", background: "var(--surface-0)", color: "var(--ink-primary)" }}
    >
      <canvas
        ref={canvas}
        className="absolute inset-0 block h-full w-full"
        aria-hidden="true"
      />

      {/* Vignette and the surface band. Both are pure decoration and never take the
          pointer — the canvas underneath needs every move event. */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 72% 58% at 50% 44%, transparent 0%, color-mix(in srgb, var(--surface-0) 48%, transparent) 70%, color-mix(in srgb, var(--surface-0) 90%, transparent) 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(to bottom, color-mix(in srgb, var(--cyan) 10%, transparent) 0%, transparent 20%, transparent 74%, color-mix(in srgb, var(--surface-0) 72%, transparent) 100%)",
        }}
      />

      {LABELS.map((l, i) => (
        <div
          key={l.name}
          ref={(n) => {
            tags.current[i] = n;
          }}
          className="pointer-events-none absolute left-0 top-0"
          style={{ opacity: 0, transform: "translate(-50%, -50%)", transition: "opacity 240ms ease, transform 240ms ease" }}
        >
          <div
            className="flex items-center gap-3 whitespace-nowrap rounded-full px-3 py-2"
            style={{
              border: "1px solid color-mix(in srgb, var(--cyan) 34%, transparent)",
              background: "color-mix(in srgb, var(--surface-2) 78%, transparent)",
            }}
          >
            <span
              aria-hidden="true"
              style={{ width: 6, height: 6, borderRadius: 999, background: "var(--cyan)", flex: "0 0 auto" }}
            />
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-xs)",
                letterSpacing: "0.14em",
                textTransform: "uppercase",
              }}
            >
              {l.name}
            </span>
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "var(--text-xs)",
                color: "var(--ink-dim)",
              }}
            >
              {l.from}
            </span>
          </div>
        </div>
      ))}

      {/* ------------------------------------------------------------ the block */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-6 px-12 pb-16">
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute rounded-full"
            style={{
              width: 280,
              height: 280,
              background:
                "radial-gradient(circle, color-mix(in srgb, var(--electric) 24%, transparent) 0%, color-mix(in srgb, var(--cyan-glow) 8%, transparent) 45%, transparent 70%)",
            }}
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/quasar-logo.svg"
            alt="Quasar"
            width={136}
            height={136}
            className="relative block"
          />
        </div>

        <div className="flex flex-col items-center gap-3">
          <h1
            className="m-0"
            style={{
              fontFamily: "var(--quasar-font-display)",
              fontWeight: 600,
              fontSize: "clamp(2rem, 4.2vw, 3.5rem)",
              lineHeight: 1.1,
              letterSpacing: "0.05em",
              textShadow: "0 0 40px color-mix(in srgb, var(--electric) 35%, transparent)",
            }}
          >
            TURBO STUDIO
          </h1>
          <div
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "var(--text-xs)",
              letterSpacing: "0.34em",
              textTransform: "uppercase",
              color: "var(--cyan)",
            }}
          >
            MULTALL-open
          </div>
        </div>

        <p
          className="m-0 text-center"
          style={{
            maxWidth: "56ch",
            fontSize: "var(--text-base)",
            lineHeight: 1.6,
            color: "var(--ink-muted)",
            textWrap: "pretty",
          }}
        >
          Edit the deck while you watch it, run the chain and watch it converge, turn the
          field in three dimensions, and export data in the shape a model can train on.
        </p>

        <div className="pointer-events-auto mt-1 flex items-center gap-4">
          <button
            type="button"
            onClick={() => startLeaving(() => router.push("/turbo"))}
            disabled={leaving}
            className="inline-flex items-center gap-2 rounded-md px-6"
            style={{
              height: 44,
              border: "none",
              // The electric accent is reserved; the primary CTA is one of its places.
              background: "var(--electric)",
              color: "var(--surface-0)",
              fontSize: "var(--text-base)",
              fontWeight: 500,
              cursor: leaving ? "wait" : "pointer",
            }}
          >
            {leaving ? "Opening…" : "Open my cases"}
            <ArrowRight size={16} aria-hidden="true" />
          </button>

          {example && (
            <button
              type="button"
              onClick={openExample}
              disabled={busy || leaving}
              title={example.title ?? example.name}
              className="inline-flex items-center gap-2 rounded-md px-5"
              style={{
                height: 44,
                border: "1px solid var(--border)",
                background: "color-mix(in srgb, var(--surface-2) 55%, transparent)",
                color: busy || leaving ? "var(--ink-dim)" : "var(--ink-muted)",
                fontSize: "var(--text-base)",
                cursor: busy || leaving ? "wait" : "pointer",
              }}
            >
              <Boxes size={16} aria-hidden="true" />
              {busy ? "Importing…" : leaving ? "Opening…" : "Open the sample turbine"}
            </button>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------- the honest strip */}
      <div
        className="pointer-events-none absolute bottom-6 left-10 right-10 flex items-center justify-between gap-6"
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "var(--text-xs)",
          letterSpacing: "0.08em",
          color: "var(--ink-dim)",
        }}
      >
        <div className="flex items-center gap-6">
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              style={{ width: 7, height: 7, borderRadius: 999, background: chainState.dot, flex: "0 0 auto" }}
            />
            <span>{chainState.label}</span>
          </span>
          {/* The versions come from the engine. If a binary is missing it is simply not
              listed — an invented version number here would be the worst kind of lie. */}
          {bin &&
            Object.entries(bin.versions).map(([k, v]) => (
              <span key={k}>
                {k} {v}
              </span>
            ))}
        </div>
        <div ref={hint} style={{ transition: "opacity 400ms ease" }}>
          Move the pointer over the water
        </div>
      </div>
    </div>
  );
}

export default Landing;
