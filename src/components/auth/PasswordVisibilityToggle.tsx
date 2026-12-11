"use client";

import { Eye, EyeOff } from "lucide-react";

interface PasswordVisibilityToggleProps {
  visible: boolean;
  onToggle: () => void;
}

/**
 * Botón de ojo para mostrar/ocultar la contraseña de login y registro. Va dentro del
 * contenedor `relative` del input, pegado a la derecha; el input necesita `pr-12` para
 * que el texto no quede debajo del icono.
 */
export function PasswordVisibilityToggle({ visible, onToggle }: PasswordVisibilityToggleProps) {
  const label = visible ? "Ocultar contraseña" : "Mostrar contraseña";
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={visible}
      title={label}
      className="absolute inset-y-0 right-0 pr-3.5 pl-2 flex items-center text-white/30 hover:text-[#00f0ff] focus-visible:text-[#00f0ff] outline-none transition-colors"
    >
      {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
    </button>
  );
}
