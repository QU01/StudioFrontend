"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, LogOut, Settings2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthContext";
import { publicProfileUrl } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { initialsFor } from "@/components/profile/AvatarUpload";

interface UserMenuProps {
  /** Navega a la vista de ajustes de perfil (la conoce el dueño del layout). */
  onOpenProfile?: () => void;
}

/**
 * Avatar del navbar con menú desplegable (10-06): perfil público, ajustes y
 * cierre de sesión. Panel propio (sin portal) para heredar el z-index del
 * navbar; se cierra con clic fuera o Escape.
 */
export function UserMenu({ onOpenProfile }: UserMenuProps) {
  const { user, logoutUser } = useAuth();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;

  const avatarUrl = user.profile.avatar_url;
  const label = user.profile.display_name || user.username;

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logoutUser();
    } finally {
      setLoggingOut(false);
      setOpen(false);
    }
  };

  const itemStyle: React.CSSProperties = {
    fontFamily: "var(--quasar-font-sans)",
    color: "var(--ink-muted)",
    background: "none",
    border: "none",
    cursor: "pointer",
  };

  return (
    <div ref={rootRef} className="relative h-full flex items-center pl-2">
      <button
        type="button"
        className="h-full flex items-center gap-2 cursor-pointer"
        title={label}
        aria-label={t("auth.menu.openMenu")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{ background: "none", border: "none" }}
      >
        <div
          className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center font-bold text-sm uppercase flex-shrink-0"
          style={{
            fontFamily: "var(--quasar-font-display)",
            background: "linear-gradient(135deg, var(--electric), var(--cyan-glow))",
            color: "#0A0E14",
            boxShadow: open ? "var(--glow-electric)" : "var(--glow-subtle)",
          }}
        >
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL remota del backend; next/image no aplica en export estático
            <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            initialsFor(user.profile.display_name, user.username)
          )}
        </div>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full w-[220px] rounded-lg py-1.5 z-50"
          style={{
            background: "var(--surface-2)",
            border: "1px solid var(--border)",
            boxShadow: "0 10px 30px rgba(0,0,0,0.5)",
          }}
        >
          <div className="px-4 py-2.5" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
            <div
              className="text-[13px] font-semibold truncate"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
            >
              {label}
            </div>
            <div
              className="text-[11px] truncate"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
            >
              @{user.username}
            </div>
          </div>

          <MenuItem
            style={itemStyle}
            icon={<ExternalLink size={13} />}
            label={t("auth.menu.publicProfile")}
            onClick={() => {
              setOpen(false);
              window.open(publicProfileUrl(user.username), "_blank", "noopener");
            }}
          />
          <MenuItem
            style={itemStyle}
            icon={<Settings2 size={13} />}
            label={t("auth.menu.profileSettings")}
            onClick={() => {
              setOpen(false);
              onOpenProfile?.();
            }}
          />
          <div style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", margin: "4px 0" }} />
          <MenuItem
            style={{ ...itemStyle, color: "var(--error)" }}
            hoverColor="var(--error)"
            icon={<LogOut size={13} />}
            label={t("auth.menu.logout")}
            disabled={loggingOut}
            onClick={() => void handleLogout()}
          />
        </div>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  style,
  hoverColor = "var(--ink-primary)",
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  style: React.CSSProperties;
  hoverColor?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="w-full text-left px-4 py-2 text-[13px] flex items-center gap-2.5 transition-colors disabled:opacity-60"
      style={style}
      onMouseEnter={(e) => {
        e.currentTarget.style.color = hoverColor;
        e.currentTarget.style.background = "var(--surface-3)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.color = String(style.color ?? "var(--ink-muted)");
        e.currentTarget.style.background = "transparent";
      }}
    >
      {icon} {label}
    </button>
  );
}
