"use client";

import { useEffect, useState } from "react";
import { DJANGO_API_BASE } from "@/lib/auth";
import { ArrowRight, CheckCircle2, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import Image from "next/image";

type Phase =
  | { kind: "verifying" }
  | { kind: "success"; username: string }
  | { kind: "error"; message: string };

/**
 * Verificación de correo (10-06). Export estático: el token se lee de
 * `window.location.search` en un efecto — así el prerender no depende del
 * query string (no hay `useSearchParams` ni Suspense que mantener).
 */
export default function VerifyEmailPage() {
  const [phase, setPhase] = useState<Phase>({ kind: "verifying" });

  useEffect(() => {
    let alive = true;
    const token = new URLSearchParams(window.location.search).get("token")?.trim() ?? "";

    const run = async () => {
      if (!token) {
        return { kind: "error", message: "El enlace no contiene un token de verificación." } as Phase;
      }
      try {
        const res = await fetch(`${DJANGO_API_BASE}/auth/verify-email/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        let data: Record<string, unknown> = {};
        try {
          data = await res.json();
        } catch {
          /* sin cuerpo JSON */
        }
        if (res.ok && data.status === "verified") {
          return { kind: "success", username: String(data.username ?? "") } as Phase;
        }
        if (res.status === 429) {
          return { kind: "error", message: "Demasiados intentos, espera un momento." } as Phase;
        }
        const detail =
          typeof data.detail === "string"
            ? data.detail
            : Array.isArray(data.token) && typeof data.token[0] === "string"
              ? data.token[0]
              : "El enlace no es válido o ya caducó. Pide uno nuevo desde tu perfil.";
        return { kind: "error", message: detail } as Phase;
      } catch {
        return { kind: "error", message: "Error de red. Comprueba que el servidor esté en marcha." } as Phase;
      }
    };

    // Diferido a microtarea: el setState no corre síncrono en el cuerpo del efecto.
    void run().then((next) => {
      if (alive) setPhase(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#0d1117] flex items-center justify-center relative overflow-hidden">
      {/* Fondo dinámico */}
      <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-[#00f0ff] rounded-full mix-blend-screen filter blur-[150px] opacity-20 animate-pulse" />
      <div className="absolute bottom-[-10%] right-[-10%] w-96 h-96 bg-[#0a58ca] rounded-full mix-blend-screen filter blur-[150px] opacity-20 animate-pulse" style={{ animationDelay: "2s" }} />

      <div className="fixed inset-0 bg-[url('/noise.png')] opacity-[0.03] pointer-events-none mix-blend-overlay" />

      <div className="w-full max-w-md p-8 relative z-10">
        <div className="bg-[#161b22]/80 backdrop-blur-xl border border-white/10 p-10 rounded-2xl shadow-[0_20px_60px_-15px_rgba(0,0,0,0.8),inset_0_1px_0_0_rgba(255,255,255,0.1)] relative overflow-hidden">

          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#00f0ff] to-transparent opacity-70" />

          <div className="flex justify-center items-center gap-4 mb-8 group cursor-pointer">
            <Image
              src="/quasar-logo.svg"
              alt="Quasar Studio"
              width={54}
              height={54}
              className="object-cover drop-shadow-[0_0_8px_rgba(0,240,255,0.6)] transition-all duration-700 group-hover:animate-[spin_2s_linear_infinite] flex-shrink-0"
              priority
            />
            <div className="flex flex-col justify-center overflow-hidden">
              <span
                className="text-[28px] font-bold text-transparent bg-clip-text bg-gradient-to-r from-white to-[#00f0ff] drop-shadow-[0_0_5px_rgba(0,240,255,0.3)] leading-none mb-0.5 tracking-wide"
                style={{ fontFamily: "'Eurostile', 'Michroma', sans-serif" }}
              >
                QUASAR
              </span>
              <span
                className="text-[14px] font-bold text-white/50 tracking-[0.2em] leading-none uppercase"
                style={{ fontFamily: "'Eurostile', 'Michroma', sans-serif" }}
              >
                Studio
              </span>
            </div>
          </div>

          <div className="text-center">
            {phase.kind === "verifying" && (
              <>
                <div className="mx-auto mb-5 w-14 h-14 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-[#00f0ff]">
                  <Loader2 size={26} className="animate-spin" />
                </div>
                <h2 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-white to-white/60 tracking-tight mb-3">
                  Verificando tu correo…
                </h2>
                <p className="text-white/40 text-sm">Un momento.</p>
              </>
            )}

            {phase.kind === "success" && (
              <>
                <div className="mx-auto mb-5 w-14 h-14 rounded-full bg-[#00f0ff]/10 border border-[#00f0ff]/30 flex items-center justify-center text-[#00f0ff]">
                  <CheckCircle2 size={28} />
                </div>
                <h2 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-white to-white/60 tracking-tight mb-3">
                  Correo verificado
                </h2>
                <p className="text-white/60 text-sm leading-relaxed">
                  {phase.username ? (
                    <>
                      Gracias, <span className="text-white">@{phase.username}</span>. Ya puedes iniciar sesión.
                    </>
                  ) : (
                    "Ya puedes iniciar sesión."
                  )}
                </p>
                <Link
                  href="/login"
                  className="mt-8 inline-flex items-center justify-center gap-2 w-full bg-gradient-to-r from-[#00f0ff] to-[#0a58ca] text-white font-semibold py-3.5 rounded-xl shadow-[0_0_20px_rgba(0,240,255,0.2)] hover:shadow-[0_0_30px_rgba(0,240,255,0.4)] hover:brightness-110 active:scale-[0.98] transition-all"
                >
                  Iniciar sesión
                  <ArrowRight size={18} />
                </Link>
              </>
            )}

            {phase.kind === "error" && (
              <>
                <div className="mx-auto mb-5 w-14 h-14 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-400">
                  <XCircle size={28} />
                </div>
                <h2 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-white to-white/60 tracking-tight mb-3">
                  No se pudo verificar
                </h2>
                <p className="text-white/60 text-sm leading-relaxed">{phase.message}</p>
                <Link
                  href="/login"
                  className="mt-8 inline-flex items-center justify-center gap-2 w-full border border-white/15 text-white/80 hover:text-white hover:border-[#00f0ff]/50 font-semibold py-3.5 rounded-xl transition-all"
                >
                  Ir a iniciar sesión
                  <ArrowRight size={18} />
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
