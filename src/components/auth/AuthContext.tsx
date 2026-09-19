"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { fetchWithAuth, setTokens, clearTokens, logout, DJANGO_API_BASE } from "@/lib/auth";

/** Perfil público del usuario, tal como lo devuelve `auth/me/` y `profile/me/`. */
export interface UserProfile {
  username: string;
  display_name: string;
  bio: string;
  location: string;
  skills: string[];
  website: string;
  avatar_id: number | null;
  avatar_url: string | null;
}

export interface User {
  id: number;
  username: string;
  email: string;
  email_verified: boolean;
  is_active: boolean;
  profile: UserProfile;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  loginUser: (access: string, refresh: string) => Promise<void>;
  logoutUser: () => Promise<void>;
  /** Vuelve a pedir `auth/me/` (p. ej. tras guardar el perfil o subir avatar). */
  refreshUser: () => Promise<void>;
  isAuthModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  loginUser: async () => {},
  logoutUser: async () => {},
  refreshUser: async () => {},
  isAuthModalOpen: false,
  setAuthModalOpen: () => {},
});

// `auth/me/` puede devolver un perfil parcial (cuentas antiguas sin fila de
// perfil); normalizamos para que los consumidores nunca lean `undefined`.
function normalizeUser(data: Omit<Partial<User>, "profile"> & { profile?: Partial<UserProfile> | null }): User {
  const p: Partial<UserProfile> = data.profile ?? {};
  return {
    id: data.id ?? 0,
    username: data.username ?? "",
    email: data.email ?? "",
    email_verified: Boolean(data.email_verified),
    is_active: data.is_active ?? true,
    profile: {
      username: p.username ?? data.username ?? "",
      display_name: p.display_name ?? "",
      bio: p.bio ?? "",
      location: p.location ?? "",
      skills: Array.isArray(p.skills) ? p.skills : [],
      website: p.website ?? "",
      avatar_id: p.avatar_id ?? null,
      avatar_url: p.avatar_url ?? null,
    },
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);

  const checkAuth = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`${DJANGO_API_BASE}/auth/me/`);
      if (res.ok) {
        const data = await res.json();
        setUser(normalizeUser(data));
      } else {
        clearTokens();
        setUser(null);
      }
    } catch {
      clearTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loginUser = useCallback(
    async (access: string, refresh: string) => {
      setTokens(access, refresh);
      await checkAuth();
    },
    [checkAuth]
  );

  const logoutUser = useCallback(async () => {
    await logout();
    setUser(null);
  }, []);

  // A diferencia de `checkAuth`, un fallo aquí NO desloguea: si `auth/me/` falla
  // transitoriamente tras guardar el perfil, conservamos el usuario en memoria.
  const refreshUser = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`${DJANGO_API_BASE}/auth/me/`);
      if (res.ok) {
        const data = await res.json();
        setUser(normalizeUser(data));
      }
    } catch {
      /* transitorio: se reintenta en la próxima acción */
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, loginUser, logoutUser, refreshUser, isAuthModalOpen, setAuthModalOpen }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
