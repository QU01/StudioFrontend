"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/components/auth/AuthContext";
import { DJANGO_API_BASE } from "@/lib/auth";
import { useRouter } from "next/navigation";
import { Lock, User, ArrowRight, Loader2, Mail, Ticket, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { PasswordVisibilityToggle } from "@/components/auth/PasswordVisibilityToggle";

// Errores por campo tal como los devuelve DRF: {campo: ["mensaje", ...]}.
type FieldErrors = Partial<Record<"username" | "email" | "password" | "invite_code", string>>;

// Estado tras un registro exitoso que NO entrega tokens (beta cerrada, 10-02):
// la cuenta existe pero un admin (o el propio correo) debe activarla.
interface PendingState {
  status: string;
  email: string;
}

const INPUT_CLASS =
  "w-full bg-[#0d1117]/80 text-white border rounded-xl py-3.5 pl-11 pr-4 outline-none focus:bg-[#0d1117] focus:shadow-[0_0_15px_rgba(0,240,255,0.1)] transition-all placeholder:text-white/20";

// La contraseña deja hueco a la derecha para el botón de mostrar/ocultar.
const PASSWORD_INPUT_CLASS = INPUT_CLASS.replace("pr-4", "pr-12");

function inputBorder(hasError: boolean): string {
  return hasError
    ? "border-red-500/60 focus:border-red-400"
    : "border-white/10 focus:border-[#00f0ff]/50";
}

function firstMessage(value: unknown): string | undefined {
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : undefined;
  return typeof value === "string" ? value : undefined;
}

export default function RegisterPage() {
  const { loginUser, user } = useAuth();
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<PendingState | null>(null);
  const inviteRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user) {
      router.push("/");
    }
  }, [user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setFieldErrors({});
    setLoading(true);

    try {
      const body: Record<string, string> = { username, email, password };
      if (inviteCode.trim()) body.invite_code = inviteCode.trim();

      const res = await fetch(`${DJANGO_API_BASE}/auth/register/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      let data: Record<string, unknown> = {};
      try {
        data = await res.json();
      } catch {
        /* 429 u otros pueden venir sin cuerpo JSON */
      }

      if (res.status === 201 || res.ok) {
        const status = String(data.status ?? "active");
        if (status === "active" && typeof data.access === "string" && typeof data.refresh === "string") {
          await loginUser(data.access, data.refresh);
          router.push("/");
        } else {
          // Sin tokens: la cuenta queda pendiente. No se inicia sesión.
          setPending({ status, email });
        }
        return;
      }

      if (res.status === 429) {
        setError("Demasiados intentos, espera un momento.");
        return;
      }

      if (res.status === 400) {
        const next: FieldErrors = {};
        for (const key of ["username", "email", "password", "invite_code"] as const) {
          const msg = firstMessage(data[key]);
          if (msg) next[key] = msg;
        }
        if (data.code === "invite_required" && !next.invite_code) {
          next.invite_code = "Esta beta requiere un código de invitación.";
        }
        setFieldErrors(next);
        if (next.invite_code || data.code === "invite_required") {
          inviteRef.current?.focus();
        }
        if (Object.keys(next).length === 0) {
          setError(
            typeof data.detail === "string"
              ? data.detail
              : "No se pudo crear la cuenta. Revisa los datos."
          );
        }
        return;
      }

      setError(
        typeof data.detail === "string" ? data.detail : "No se pudo crear la cuenta. Inténtalo de nuevo."
      );
    } catch {
      setError("Error de red. Comprueba que el servidor esté en marcha.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0d1117] flex items-center justify-center relative overflow-hidden">
      {/* Fondo dinámico */}
      <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-[#00f0ff] rounded-full mix-blend-screen filter blur-[150px] opacity-20 animate-pulse" />
      <div className="absolute bottom-[-10%] right-[-10%] w-96 h-96 bg-[#0a58ca] rounded-full mix-blend-screen filter blur-[150px] opacity-20 animate-pulse" style={{ animationDelay: "2s" }} />

      <div className="fixed inset-0 bg-[url('/noise.png')] opacity-[0.03] pointer-events-none mix-blend-overlay" />

      <div className="w-full max-w-md p-8 relative z-10 mt-8 mb-8">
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

          {pending ? (
            <div className="text-center">
              <div className="mx-auto mb-5 w-14 h-14 rounded-full bg-[#00f0ff]/10 border border-[#00f0ff]/30 flex items-center justify-center text-[#00f0ff]">
                <CheckCircle2 size={28} />
              </div>
              <h2 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-white to-white/60 tracking-tight mb-3">
                Cuenta creada
              </h2>
              <p className="text-white/60 text-sm leading-relaxed">
                {pending.status === "pending_email_verification" ? (
                  <>
                    Te hemos enviado un correo a <span className="text-white">{pending.email}</span>. Verifica tu
                    dirección para poder entrar.
                  </>
                ) : (
                  <>
                    Un administrador debe activarla antes de que puedas entrar; te avisaremos por correo a{" "}
                    <span className="text-white">{pending.email}</span>.
                  </>
                )}
              </p>
              <Link
                href="/login"
                className="mt-8 inline-flex items-center justify-center gap-2 w-full bg-gradient-to-r from-[#00f0ff] to-[#0a58ca] text-white font-semibold py-3.5 rounded-xl shadow-[0_0_20px_rgba(0,240,255,0.2)] hover:shadow-[0_0_30px_rgba(0,240,255,0.4)] hover:brightness-110 active:scale-[0.98] transition-all"
              >
                Ir a iniciar sesión
                <ArrowRight size={18} />
              </Link>
            </div>
          ) : (
            <>
              <h2 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-white to-white/60 text-center tracking-tight mb-2">
                Crear cuenta
              </h2>
              <p className="text-white/40 text-sm text-center mb-8">
                Únete a Quasar Studio
              </p>

              {error && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm p-3 rounded-lg mb-6 flex items-start gap-2">
                  <span className="mt-0.5 text-xs">⚠️</span> <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
                <div>
                  <div className="relative group">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <User className="h-5 w-5 text-white/30 group-focus-within:text-[#00f0ff] transition-colors" />
                    </div>
                    <input
                      className={`${INPUT_CLASS} ${inputBorder(!!fieldErrors.username)}`}
                      type="text"
                      placeholder="Usuario"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase())}
                      aria-invalid={!!fieldErrors.username}
                      required
                    />
                  </div>
                  {fieldErrors.username ? (
                    <p className="text-red-400 text-xs mt-1.5 pl-1">{fieldErrors.username}</p>
                  ) : (
                    <p className="text-white/25 text-[11px] mt-1.5 pl-1">
                      Minúsculas, números y guiones · 3 a 30 caracteres
                    </p>
                  )}
                </div>

                <div>
                  <div className="relative group">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Mail className="h-5 w-5 text-white/30 group-focus-within:text-[#00f0ff] transition-colors" />
                    </div>
                    <input
                      className={`${INPUT_CLASS} ${inputBorder(!!fieldErrors.email)}`}
                      type="email"
                      placeholder="Correo electrónico"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={!!fieldErrors.email}
                      required
                    />
                  </div>
                  {fieldErrors.email && <p className="text-red-400 text-xs mt-1.5 pl-1">{fieldErrors.email}</p>}
                </div>

                <div>
                  <div className="relative group">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Lock className="h-5 w-5 text-white/30 group-focus-within:text-[#00f0ff] transition-colors" />
                    </div>
                    <input
                      className={`${PASSWORD_INPUT_CLASS} ${inputBorder(!!fieldErrors.password)}`}
                      type={showPassword ? "text" : "password"}
                      placeholder="Contraseña"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      aria-invalid={!!fieldErrors.password}
                      required
                    />
                    <PasswordVisibilityToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />
                  </div>
                  {fieldErrors.password && <p className="text-red-400 text-xs mt-1.5 pl-1">{fieldErrors.password}</p>}
                </div>

                <div>
                  <label className="block text-white/40 text-xs mb-1.5 pl-1" htmlFor="invite_code">
                    Código de invitación (beta) <span className="text-white/25">· opcional</span>
                  </label>
                  <div className="relative group">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Ticket className="h-5 w-5 text-white/30 group-focus-within:text-[#00f0ff] transition-colors" />
                    </div>
                    <input
                      id="invite_code"
                      ref={inviteRef}
                      className={`${INPUT_CLASS} ${inputBorder(!!fieldErrors.invite_code)}`}
                      type="text"
                      placeholder="Si tienes uno, pégalo aquí"
                      autoComplete="off"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      aria-invalid={!!fieldErrors.invite_code}
                    />
                  </div>
                  {fieldErrors.invite_code && (
                    <p className="text-red-400 text-xs mt-1.5 pl-1">{fieldErrors.invite_code}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="mt-4 w-full bg-gradient-to-r from-[#00f0ff] to-[#0a58ca] text-white font-semibold py-3.5 rounded-xl shadow-[0_0_20px_rgba(0,240,255,0.2)] hover:shadow-[0_0_30px_rgba(0,240,255,0.4)] hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-2 group disabled:opacity-70 disabled:pointer-events-none"
                >
                  {loading ? (
                    <>
                      <Loader2 className="animate-spin" size={20} />
                      Creando cuenta…
                    </>
                  ) : (
                    <>
                      Registrarme
                      <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                    </>
                  )}
                </button>
              </form>

              <p className="text-white/40 text-sm text-center mt-8">
                ¿Ya tienes cuenta?{" "}
                <Link href="/login" className="text-[#00f0ff] hover:text-white transition-colors font-medium">
                  Inicia sesión
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
