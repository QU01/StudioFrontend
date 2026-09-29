"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";

// ── Mascota de QUO (rediseño 2026-09-29) ──────────────────────────────────────────
// El logo de Quasar (anillo + dos chorros) gira por detrás a saltos de ángulo y
// duración aleatorios; delante, una cara con dos ojos de diamante que siguen al
// cursor y parpadean de vez en cuando.
//
// Rendimiento: los ojos NO pasan por el estado de React — un `mousemove` por frame
// re-renderizaría la mascota a 60 Hz. Se escribe el `transform` directamente en los
// nodos desde un rAF. Sólo el giro del anillo (un cambio cada 1–4 s) usa estado.
//
// Con `prefers-reduced-motion` el anillo se queda quieto y los ojos no parpadean;
// siguen mirando al cursor (es un desplazamiento de pocos píxeles, no una animación).

/** Geometría del logo en su viewBox original (2160 → recortado a 1750 × 1750). */
const RING_PATH =
  "M228 873 A645 645 0 1 0 1518 873 A645 645 0 1 0 228 873 Z M601 873 A272 272 0 1 0 1145 873 A272 272 0 1 0 601 873 Z";
const JET_A = "1188,310 1353,145 1600,393 1435,557";
const JET_B = "310,1188 145,1353 393,1598 558,1435";

/** Sólo el anillo del logo, estático — para la marca de la barra lateral. */
export function QuasarRing({ size = 22, glow = true }: { size?: number; glow?: boolean }) {
  return (
    <svg
      viewBox="0 0 1750 1750"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        filter: glow ? "drop-shadow(0 0 6px rgba(58,160,255,0.6))" : undefined,
      }}
    >
      <path fill="#EAF4FF" fillRule="evenodd" d={RING_PATH} />
      <polygon fill="#EAF4FF" points={JET_A} />
      <polygon fill="#EAF4FF" points={JET_B} />
    </svg>
  );
}

function EyeDiamond({ w, h, color, glow }: { w: number; h: number; color: string; glow: number }) {
  return (
    <svg
      viewBox="0 0 20 32"
      aria-hidden="true"
      style={{ width: w, height: h, overflow: "visible", filter: `drop-shadow(0 0 ${glow}px ${color})` }}
    >
      <polygon points="10,0 20,16 10,32 0,16" fill={color} />
      <polygon points="10,0 20,16 10,16" fill="#FFFFFF" fillOpacity={0.5} />
      <polygon points="0,16 10,32 10,16" fill="#06101C" fillOpacity={0.28} />
    </svg>
  );
}

interface QuoMascotProps {
  size?: number;
  eyeColor?: string;
  /** 0 = calma, 1 = inquieta. Con un turno en curso conviene subirlo. */
  restless?: number;
}

function prefiereMenosMovimiento(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

export function QuoMascot({ size = 236, eyeColor = "#7FE9FF", restless = 0.6 }: QuoMascotProps) {
  const t = useT();
  const [giro, setGiro] = useState({ deg: 0, dur: 1.8 });
  const caraRef = useRef<HTMLDivElement>(null);
  const ojosRef = useRef<HTMLDivElement>(null);
  const parpadoRef = useRef<HTMLDivElement>(null);
  const inquietudRef = useRef(restless);

  useEffect(() => {
    inquietudRef.current = restless;
  }, [restless]);

  // Giro del anillo: saltos de ángulo, sentido y duración al azar.
  useEffect(() => {
    if (prefiereMenosMovimiento()) return;
    let timer: ReturnType<typeof setTimeout>;
    let deg = 0;
    const paso = () => {
      const r = inquietudRef.current;
      const dir = Math.random() < 0.5 ? -1 : 1;
      deg += dir * (25 + Math.random() * 210) * (0.4 + r);
      const dur = 1.1 + Math.random() * 2.6 * (1.3 - r * 0.6);
      setGiro({ deg, dur });
      timer = setTimeout(paso, dur * 1000 + 250 + Math.random() * 1600 * (1.3 - r));
    };
    timer = setTimeout(paso, 400);
    return () => clearTimeout(timer);
  }, []);

  // Ojos que siguen al cursor (rAF + escritura directa en el DOM).
  useEffect(() => {
    let frame = 0;
    let mx = 0;
    let my = 0;
    const aplicar = () => {
      frame = 0;
      const cara = caraRef.current;
      const ojos = ojosRef.current;
      if (!cara || !ojos) return;
      const r = cara.getBoundingClientRect();
      const dx = mx - (r.left + r.width / 2);
      const dy = my - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / (size * 1.1));
      const m = size * 0.045;
      const ex = (dx / d) * m * k;
      const ey = (dy / d) * m * k;
      ojos.style.transform = `translate(${ex}px, ${ey}px)`;
      cara.style.transform = `translate(${ex * 0.35}px, ${ey * 0.35}px)`;
    };
    const mover = (e: MouseEvent) => {
      mx = e.clientX;
      my = e.clientY;
      if (!frame) frame = requestAnimationFrame(aplicar);
    };
    window.addEventListener("mousemove", mover);
    return () => {
      window.removeEventListener("mousemove", mover);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [size]);

  // Parpadeo ocasional.
  useEffect(() => {
    if (prefiereMenosMovimiento()) return;
    let t1: ReturnType<typeof setTimeout>;
    let t2: ReturnType<typeof setTimeout>;
    const ciclo = () => {
      t1 = setTimeout(() => {
        if (parpadoRef.current) parpadoRef.current.style.transform = "scaleY(0.08)";
        t2 = setTimeout(() => {
          if (parpadoRef.current) parpadoRef.current.style.transform = "scaleY(1)";
          ciclo();
        }, 130);
      }, 2400 + Math.random() * 3400);
    };
    ciclo();
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  const caraD = size * 0.4;
  const ojoW = size * 0.062;
  const ojoH = size * 0.1;

  return (
    <div
      role="img"
      aria-label={t("shell.home.mascotAria")}
      style={{ position: "relative", width: size, height: size, flexShrink: 0 }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(58,160,255,0.14) 0%, rgba(58,160,255,0) 66%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `rotate(${giro.deg}deg)`,
          transition: `transform ${giro.dur}s cubic-bezier(0.45, 0.05, 0.2, 1)`,
        }}
      >
        <svg
          viewBox="0 0 1750 1750"
          aria-hidden="true"
          style={{
            width: "100%",
            height: "100%",
            display: "block",
            filter: `drop-shadow(0 0 ${Math.max(4, size * 0.045)}px rgba(58,160,255,0.55))`,
          }}
        >
          <path fill="#EAF4FF" fillRule="evenodd" d={RING_PATH} />
          <polygon fill="#EAF4FF" points={JET_A} />
          <polygon fill="#EAF4FF" points={JET_B} />
        </svg>
      </div>
      <div
        ref={caraRef}
        style={{
          position: "absolute",
          left: size * 0.3,
          top: size * 0.3,
          width: caraD,
          height: caraD,
          boxSizing: "border-box",
          borderRadius: "50%",
          background: "radial-gradient(circle at 50% 36%, #16243A 0%, #070B11 72%)",
          border: `${Math.max(1, size * 0.006)}px solid rgba(105,185,255,0.6)`,
          boxShadow: `0 0 0 ${Math.max(2, size * 0.018)}px #0A0E14, inset 0 0 ${size * 0.1}px rgba(58,160,255,0.3)`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "transform 0.2s ease-out",
        }}
      >
        <div
          ref={ojosRef}
          style={{ display: "flex", alignItems: "center", gap: size * 0.075, transition: "transform 0.12s ease-out" }}
        >
          <div ref={parpadoRef} style={{ display: "flex", gap: size * 0.075, transition: "transform 0.07s ease-in" }}>
            <EyeDiamond w={ojoW} h={ojoH} color={eyeColor} glow={Math.max(2, size * 0.018)} />
            <EyeDiamond w={ojoW} h={ojoH} color={eyeColor} glow={Math.max(2, size * 0.018)} />
          </div>
        </div>
      </div>
    </div>
  );
}
