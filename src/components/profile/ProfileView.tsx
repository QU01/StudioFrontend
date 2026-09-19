"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CheckCircle2, ExternalLink, Loader2, MailCheck, MailWarning, Save, ShieldCheck, ShieldAlert } from "lucide-react";
import { useAuth, type UserProfile } from "@/components/auth/AuthContext";
import { useT } from "@/lib/i18n";
import { publicProfileUrl } from "@/lib/auth";
import { updateMyProfile, resendVerification, PROFILE_LIMITS, type ProfilePatch } from "@/lib/profile";
import { AvatarUpload } from "./AvatarUpload";
import { SkillsInput } from "./SkillsInput";

/**
 * Vista de ajustes de perfil (10-06): página completa dentro del shell (no
 * modal). Se monta oculta en page.tsx como el resto de vistas.
 *
 * El formulario se inicializa desde `user.profile` del AuthContext y se
 * remonta por `key` cuando cambia el usuario, así no hay setState en efectos.
 */
export function ProfileView() {
  const { user, loading } = useAuth();
  const t = useT();

  if (loading || !user) {
    return (
      <div className="flex items-center justify-center h-full" style={{ color: "var(--ink-dim)" }}>
        <Loader2 size={20} className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-8 py-10">
      <header className="flex items-start justify-between gap-6 mb-8">
        <div>
          <h1
            className="text-[22px] font-bold tracking-tight"
            style={{ fontFamily: "var(--quasar-font-display)", color: "var(--ink-primary)", letterSpacing: "0.04em" }}
          >
            {t("profile.title")}
          </h1>
          <p className="text-[13px] mt-1" style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}>
            {t("profile.subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.open(publicProfileUrl(user.username), "_blank", "noopener")}
          className="inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-[13px] font-medium transition-all whitespace-nowrap"
          style={{
            fontFamily: "var(--quasar-font-sans)",
            color: "var(--electric)",
            border: "1px solid var(--electric)",
            background: "transparent",
            boxShadow: "var(--glow-subtle)",
            cursor: "pointer",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "var(--electric)";
            e.currentTarget.style.color = "#0A0E14";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
            e.currentTarget.style.color = "var(--electric)";
          }}
        >
          <ExternalLink size={14} />
          {t("profile.viewPublic")}
        </button>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6 items-start">
        <ProfileForm key={user.id} initial={user.profile} username={user.username} />
        <AccountStatusCard />
      </div>
    </div>
  );
}

// ─── Formulario ───────────────────────────────────────────────────────────────

interface FormState {
  display_name: string;
  location: string;
  website: string;
  skills: string[];
  bio: string;
}

function fromProfile(p: UserProfile): FormState {
  return {
    display_name: p.display_name ?? "",
    location: p.location ?? "",
    website: p.website ?? "",
    skills: p.skills ?? [],
    bio: p.bio ?? "",
  };
}

function sameSkills(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((s, i) => s === b[i]);
}

function ProfileForm({ initial, username }: { initial: UserProfile; username: string }) {
  const t = useT();
  const { refreshUser } = useAuth();
  const [form, setForm] = useState<FormState>(() => fromProfile(initial));
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initial.avatar_url);
  const [saving, setSaving] = useState(false);

  const base = useMemo(() => fromProfile(initial), [initial]);
  const dirty =
    form.display_name !== base.display_name ||
    form.location !== base.location ||
    form.website !== base.website ||
    form.bio !== base.bio ||
    !sameSkills(form.skills, base.skills);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleAvatarUploaded = useCallback(
    (url: string) => {
      setAvatarUrl(url);
      // El servidor ya asignó el avatar al perfil; refrescamos para que el
      // navbar y el resto del shell lo vean sin recargar.
      void refreshUser();
    },
    [refreshUser]
  );

  const handleSave = async () => {
    if (!dirty) {
      toast.info(t("profile.noChanges"));
      return;
    }
    setSaving(true);
    try {
      // Sólo enviamos lo que cambió: el PATCH es parcial por contrato.
      const patch: ProfilePatch = {};
      if (form.display_name !== base.display_name) patch.display_name = form.display_name.trim();
      if (form.location !== base.location) patch.location = form.location.trim();
      if (form.website !== base.website) patch.website = form.website.trim();
      if (form.bio !== base.bio) patch.bio = form.bio;
      if (!sameSkills(form.skills, base.skills)) patch.skills = form.skills;
      await updateMyProfile(patch);
      await refreshUser();
      toast.success(t("profile.saved"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("profile.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-6"
      // La validación la hace el backend (y llega como toast); sin popups nativos.
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void handleSave();
      }}
    >
      <Card title={t("profile.sections.identity")}>
        <Field label={t("profile.avatar.label")} block>
          <AvatarUpload
            username={username}
            displayName={form.display_name}
            avatarUrl={avatarUrl}
            onUploaded={handleAvatarUploaded}
          />
        </Field>

        <Field label={t("profile.fields.displayName")}>
          <TextInput
            value={form.display_name}
            onChange={(v) => set("display_name", v)}
            placeholder={t("profile.fields.displayNamePlaceholder")}
            maxLength={80}
            disabled={saving}
          />
        </Field>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label={t("profile.fields.location")}>
            <TextInput
              value={form.location}
              onChange={(v) => set("location", v)}
              placeholder={t("profile.fields.locationPlaceholder")}
              maxLength={120}
              disabled={saving}
            />
          </Field>
          <Field label={t("profile.fields.website")}>
            <TextInput
              value={form.website}
              onChange={(v) => set("website", v)}
              placeholder={t("profile.fields.websitePlaceholder")}
              type="url"
              maxLength={200}
              disabled={saving}
            />
          </Field>
        </div>
      </Card>

      <Card title={t("profile.sections.about")}>
        <Field label={t("profile.fields.skills")} block>
          <SkillsInput value={form.skills} onChange={(v) => set("skills", v)} disabled={saving} />
        </Field>

        <Field
          label={t("profile.fields.bio")}
          trailing={
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                color: form.bio.length >= PROFILE_LIMITS.bioMax ? "var(--warning)" : "var(--ink-dim)",
              }}
            >
              {form.bio.length}/{PROFILE_LIMITS.bioMax}
            </span>
          }
        >
          <textarea
            value={form.bio}
            onChange={(e) => set("bio", e.target.value.slice(0, PROFILE_LIMITS.bioMax))}
            placeholder={t("profile.fields.bioPlaceholder")}
            maxLength={PROFILE_LIMITS.bioMax}
            rows={6}
            disabled={saving}
            className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none resize-y transition-colors focus:border-[var(--electric)] placeholder:text-[var(--ink-dim)] disabled:opacity-60"
            style={{
              fontFamily: "var(--quasar-font-sans)",
              color: "var(--ink-primary)",
              background: "var(--surface-0)",
              border: "1px solid var(--border)",
            }}
          />
        </Field>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <button
          type="submit"
          disabled={saving || !dirty}
          className="inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-[13px] font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            fontFamily: "var(--quasar-font-sans)",
            color: "#0A0E14",
            background: "linear-gradient(135deg, var(--electric), var(--cyan-glow))",
            border: "none",
            boxShadow: dirty && !saving ? "var(--glow-electric)" : "none",
            cursor: saving || !dirty ? "not-allowed" : "pointer",
          }}
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {saving ? t("profile.saving") : t("profile.save")}
        </button>
      </div>
    </form>
  );
}

// ─── Estado de la cuenta ──────────────────────────────────────────────────────

function AccountStatusCard() {
  const t = useT();
  const { user, refreshUser } = useAuth();
  const [resending, setResending] = useState(false);
  if (!user) return null;

  const handleResend = async () => {
    setResending(true);
    try {
      await resendVerification();
      toast.success(t("auth.status.resent"));
      void refreshUser();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("auth.status.resendFailed"));
    } finally {
      setResending(false);
    }
  };

  return (
    <Card title={t("auth.status.title")}>
      <dl className="flex flex-col gap-3 text-[13px]" style={{ fontFamily: "var(--quasar-font-sans)" }}>
        <StatusRow label={t("auth.status.username")}>
          <span style={{ fontFamily: "var(--quasar-font-mono)" }}>@{user.username}</span>
        </StatusRow>
        <StatusRow label={t("auth.status.email")}>
          <span className="break-all">{user.email || "—"}</span>
        </StatusRow>
        <StatusRow label={t("auth.status.emailVerified")}>
          <span
            className="inline-flex items-center gap-1.5"
            style={{ color: user.email_verified ? "var(--success)" : "var(--warning)" }}
          >
            {user.email_verified ? <MailCheck size={14} /> : <MailWarning size={14} />}
            {user.email_verified ? t("auth.status.yes") : t("auth.status.no")}
          </span>
        </StatusRow>
        <StatusRow label="">
          <span
            className="inline-flex items-center gap-1.5"
            style={{ color: user.is_active ? "var(--success)" : "var(--warning)" }}
          >
            {user.is_active ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
            {user.is_active ? t("auth.status.active") : t("auth.status.pending")}
          </span>
        </StatusRow>
      </dl>

      {!user.email_verified && (
        <button
          type="button"
          onClick={() => void handleResend()}
          disabled={resending}
          className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-[12px] font-medium transition-colors disabled:opacity-60"
          style={{
            fontFamily: "var(--quasar-font-sans)",
            color: "var(--electric)",
            border: "1px solid color-mix(in srgb, var(--electric) 40%, transparent)",
            background: "transparent",
            cursor: resending ? "default" : "pointer",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = "color-mix(in srgb, var(--electric) 10%, transparent)")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        >
          {resending ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
          {resending ? t("auth.status.resending") : t("auth.status.resend")}
        </button>
      )}
    </Card>
  );
}

// ─── Primitivas de layout ─────────────────────────────────────────────────────

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      className="rounded-xl p-6 flex flex-col gap-5"
      style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}
    >
      <h2
        className="text-[10px] uppercase"
        style={{ fontFamily: "var(--quasar-font-mono)", letterSpacing: "0.18em", color: "var(--ink-dim)" }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * `block`: renderiza un <div> en vez de <label>. Necesario cuando el contenido
 * tiene varios controles (dropzone del avatar, chips de skills): un <label>
 * activaría el primer descendiente etiquetable al hacer clic en el texto.
 */
function Field({
  label,
  trailing,
  block,
  children,
}: {
  label: string;
  trailing?: ReactNode;
  block?: boolean;
  children: ReactNode;
}) {
  const Tag = block ? "div" : "label";
  return (
    <Tag className="flex flex-col gap-2">
      <span className="flex items-center justify-between text-[12px]">
        <span style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)", fontWeight: 500 }}>
          {label}
        </span>
        {trailing && <span className="text-[11px]">{trailing}</span>}
      </span>
      {children}
    </Tag>
  );
}

function StatusRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt style={{ color: "var(--ink-dim)" }}>{label}</dt>
      <dd className="text-right min-w-0" style={{ color: "var(--ink-primary)" }}>
        {children}
      </dd>
    </div>
  );
}

function TextInput({
  value,
  onChange,
  placeholder,
  type = "text",
  maxLength,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  maxLength?: number;
  disabled?: boolean;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      maxLength={maxLength}
      disabled={disabled}
      className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none transition-colors focus:border-[var(--electric)] placeholder:text-[var(--ink-dim)] disabled:opacity-60"
      style={{
        fontFamily: "var(--quasar-font-sans)",
        color: "var(--ink-primary)",
        background: "var(--surface-0)",
        border: "1px solid var(--border)",
      }}
    />
  );
}
