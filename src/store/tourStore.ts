// Estado de los tours guiados (quick task 260807-gvq, TB-1).
//
// Mismo patrón que `demoStore.ts` (zustand, sin middleware de persistencia). La
// lista de tours completados se persiste a mano en localStorage: `hydrate()` se
// llama desde un useEffect, NUNCA durante el render — leer storage en render
// rompería la hidratación del export estático (D-21).

import { create } from "zustand";

export const TOURS_COMPLETED_STORAGE_KEY = "quasar.tours.completed";

interface TourState {
  activeTour: string | null;
  stepIndex: number;
  completed: string[];
  start: (id: string) => void;
  next: () => void;
  prev: () => void;
  stop: () => void;
  markCompleted: (id: string) => void;
  hydrate: () => void;
}

function persist(completed: string[]) {
  try {
    window.localStorage.setItem(TOURS_COMPLETED_STORAGE_KEY, JSON.stringify(completed));
  } catch {
    /* non-fatal: la invitación reaparecerá en la próxima sesión */
  }
}

export const useTourStore = create<TourState>((set, get) => ({
  activeTour: null,
  stepIndex: 0,
  completed: [],

  start: (id) => set({ activeTour: id, stepIndex: 0 }),
  next: () => set((s) => ({ stepIndex: s.stepIndex + 1 })),
  prev: () => set((s) => ({ stepIndex: Math.max(0, s.stepIndex - 1) })),
  stop: () => set({ activeTour: null, stepIndex: 0 }),

  markCompleted: (id) => {
    const completed = get().completed.includes(id)
      ? get().completed
      : [...get().completed, id];
    persist(completed);
    set({ completed, activeTour: null, stepIndex: 0 });
  },

  hydrate: () => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(TOURS_COMPLETED_STORAGE_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        set({ completed: parsed.filter((v): v is string => typeof v === "string") });
      }
    } catch {
      /* valor corrupto → se ignora y se reescribirá al completar un tour */
    }
  },
}));
