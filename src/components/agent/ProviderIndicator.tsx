"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Settings2 } from "lucide-react";
import {
  fetchModelCatalog,
  fetchProviderStatus,
  getQuasarBridge,
  setProvider,
  type ModelCatalog,
  type ProviderId,
  type ProviderStatus,
} from "@/lib/agent-api";
import { useAgentStream } from "@/stores/agentStream";
import { SettingsPanel } from "@/components/settings/SettingsPanel";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/i18n";

// ── Indicador de proveedor/modelo (UI-SPEC §8 · D-119/D-125) ────────────────────
// Hoy el ingeniero no sabe con qué modelo habla y no puede cambiarlo sin salir de la
// vista. Este indicador lo dice y lo cambia desde el cockpit.
//
// La clave del proveedor NUNCA llega aquí (D-124): este componente sólo ve
// `configured: true/false` del GET /provider y el catálogo YA proxificado por el
// backend. No hay ni un campo de clave, ni nada que persistir en el navegador.

// El copy vive en el diccionario (`cards.composer.provider.*` y, para la visión
// desconocida, `cards.composer.attachments.visionUnknown`).
/**
 * Estado que el UI-SPEC no previó y que el backend hace real: `POST /provider`
 * REESCRIBE la config entera (`system.set_provider` → `apply_provider` →
 * `_ACTIVE_CONFIG["api_key"] = api_key` + `reset_runner()`). Omitir la clave la BORRA.
 * Como la clave no viaja al navegador (D-124), sólo el bridge de Electron puede
 * reponerla; en modo web con QUASAR_PROVIDER_API_KEY no hay nada que reponer y
 * aplicar el modelo dejaría al agente sin credencial. Se dice, no se rompe en silencio.
 * (Copy: `cards.composer.provider.keyNotRestorable`.)
 */

const MONO_12: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  lineHeight: 1.5,
};

interface ProviderIndicatorProps {
  /**
   * `header` (por defecto): el indicador de la cabecera del cockpit/drawer.
   * `composer` (rediseño 2026-09-29): compacto, dentro de la caja de texto, con el
   * catálogo abriéndose HACIA ARRIBA porque la caja vive al pie de la pantalla.
   */
  variant?: "header" | "composer";
}

export function ProviderIndicator({ variant = "header" }: ProviderIndicatorProps = {}) {
  const t = useT();
  const compacto = variant === "composer";
  const setActiveModel = useAgentStream((s) => s.setActiveModel);

  const [estado, setEstado] = useState<ProviderStatus | null>(null);
  /** `undefined` = aún cargando · `null` = el catálogo no respondió · objeto = catálogo real. */
  const [catalogo, setCatalogo] = useState<ModelCatalog | null | undefined>(undefined);
  const [abierto, setAbierto] = useState(false);
  const [ajustes, setAjustes] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [manual, setManual] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [refresco, setRefresco] = useState(0);

  // Un solo viaje por refresco: estado del proveedor + catálogo real. El catálogo que
  // llena el selector es EL MISMO que publica la capacidad de visión en el store — no
  // hay una segunda fuente que pueda contradecir a la primera (D-119).
  useEffect(() => {
    let cancelado = false;
    void Promise.all([fetchProviderStatus(), fetchModelCatalog()]).then(([st, cat]) => {
      if (cancelado) return;
      setEstado(st);
      setCatalogo(cat);
      const modelo = st?.model_id ?? null;
      const entrada = cat?.models.find((m) => m.id === modelo);
      // `entrada.vision` se propaga TAL CUAL: si el catálogo dice `null`, el store dice
      // `null`. Un `?? false` aquí convertiría "no lo sé" en "no puede" (RQ-G-3).
      setActiveModel(st?.provider ?? null, modelo, entrada ? entrada.vision : null);
    });
    return () => {
      cancelado = true;
    };
  }, [refresco, setActiveModel]);

  // Conexión REAL con el proveedor: que el catálogo del proxy traiga modelos prueba que
  // el backend habló de verdad con él. Sin proveedor activo el backend responde 200 con
  // `models: []` (contrato de 05.1-05) — no es un error, pero tampoco es una conexión.
  const conectado = Boolean(catalogo && catalogo.models.length > 0);
  const sinCatalogo = catalogo === null || (catalogo !== undefined && catalogo.models.length === 0);
  const cargando = catalogo === undefined;

  const idCompleto =
    estado?.provider && estado?.model_id
      ? `${estado.provider} · ${estado.model_id}`
      : t("cards.composer.provider.notConfigured");
  const estadoConexion = conectado
    ? t("cards.composer.provider.connected")
    : t("cards.composer.provider.noConnection");

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const modelos = catalogo?.models ?? [];
    return q ? modelos.filter((m) => m.id.toLowerCase().includes(q)) : modelos;
  }, [catalogo, busqueda]);

  const aplicarModelo = useCallback(
    async (modelId: string) => {
      const id = modelId.trim();
      if (!id) return;
      const proveedor = estado?.provider;
      if (!proveedor) {
        setAviso(t("cards.composer.provider.keyNotRestorable"));
        return;
      }
      // La clave sólo puede venir del bridge de Electron, su dueño (D-25). Aquí NO se
      // lee de ningún almacén del navegador: no existe tal almacén (D-124).
      const bridge = getQuasarBridge();
      let clave: string | null = null;
      if (bridge) {
        try {
          clave = await bridge.keys.get(proveedor);
        } catch {
          clave = null;
        }
      }
      // Antes se bloqueaba aquí cuando no había clave reponible (modo web): aplicar el
      // modelo la habría borrado en el backend. Ya NO: `POST /provider` conserva la key
      // viva cuando el proveedor no cambia y el request no la reenvía (fix del checkpoint
      // en vivo del plan 16, D-124). Un cambio de modelo dentro del mismo proveedor ya no
      // exige reintroducir la clave — se envía `api_key: undefined` y el backend la
      // mantiene. En Electron `clave` llega del bridge y viaja como antes.
      try {
        await setProvider({
          provider: proveedor as ProviderId,
          model_id: id,
          api_base: estado?.api_base ?? undefined,
          api_key: clave ?? undefined,
        });
        setAviso(null);
        setAbierto(false);
        setBusqueda("");
        setManual("");
        setRefresco((n) => n + 1); // releer proveedor + catálogo: la verdad es del backend
      } catch {
        setAviso(t("cards.composer.provider.applyFailed"));
      }
    },
    [estado, t],
  );

  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: "8px" }}>
      {/* ── Indicador: dot de conexión + provider · model ── */}
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-haspopup="menu"
        aria-label={t("cards.composer.provider.activeModelAria", { id: idCompleto, status: estadoConexion })}
        title={idCompleto}
        className="hitl-focusable"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: compacto ? "0 10px" : "4px 8px",
          height: compacto ? 28 : undefined,
          borderRadius: compacto ? 7 : "var(--radius-md)",
          background: abierto ? "var(--surface-3)" : "transparent",
          border: "none",
          cursor: "pointer",
          maxWidth: compacto ? "300px" : "260px",
        }}
      >
        {/* El estado NUNCA se comunica sólo por color (E8): el dot lleva su label
            textual en el tooltip y en el aria-label del control. */}
        <span
          title={estadoConexion}
          aria-label={estadoConexion}
          style={{
            width: compacto ? "6px" : "8px",
            height: compacto ? "6px" : "8px",
            borderRadius: "50%",
            flexShrink: 0,
            background: conectado ? "var(--success)" : "var(--error)",
          }}
        />
        <span
          style={{
            ...(compacto
              ? { fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", lineHeight: 1.5, color: "#C9D2DC" }
              : MONO_12),
            ...(compacto ? {} : { color: "var(--ink-muted)" }),
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {idCompleto}
        </span>
        {compacto && <ChevronDown size={12} style={{ color: "#9AA6B4", flexShrink: 0 }} />}
      </button>

      {/* ── Ajustes: abre el SettingsPanel EXISTENTE (reuso, no reimplementación) ── */}
      <button
        type="button"
        onClick={() => setAjustes(true)}
        aria-label={t("cards.composer.provider.settingsAria")}
        title={t("cards.composer.provider.settingsTitle")}
        className="hitl-focusable"
        style={{
          // 36×36: múltiplo de 4 y misma medida que los icon-buttons del navbar.
          width: compacto ? "28px" : "36px",
          height: compacto ? "28px" : "36px",
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: compacto ? 7 : "var(--radius-md)",
          background: "transparent",
          border: compacto ? "none" : "1px solid rgba(255,255,255,0.06)",
          cursor: "pointer",
          color: "var(--ink-dim)",
        }}
      >
        <Settings2 size={15} />
      </button>

      {/* ── Selector de modelos: catálogo REAL con búsqueda ── */}
      {abierto && (
        <div
          className="icon-menu-dropdown animate-fade-in-up"
          role="menu"
          style={
            compacto
              ? { width: "320px", top: "auto", bottom: "calc(100% + 6px)", left: "auto", right: 0 }
              : { width: "320px", marginTop: "4px", left: "auto", right: 0 }
          }
        >
          <div style={{ padding: "8px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder={t("cards.composer.provider.searchPlaceholder")}
              aria-label={t("cards.composer.provider.searchAria")}
              className="hitl-focusable"
              style={{
                ...MONO_12,
                width: "100%",
                padding: "4px 8px",
                borderRadius: "var(--radius-sm)",
                background: "var(--surface-3)",
                border: "1px solid rgba(255,255,255,0.08)",
                outline: "none",
                color: "var(--ink-primary)",
              }}
            />
          </div>

          <div style={{ maxHeight: "320px", overflowY: "auto" }}>
            {cargando ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "12px" }}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} style={{ height: "16px", width: i === 1 ? "60%" : "85%" }} />
                ))}
              </div>
            ) : sinCatalogo ? (
              // Degradación HONESTA (T-05.1-23): jamás una lista de modelos inventada.
              // Si el proveedor no contesta, se dice y se deja escribir el id a mano.
              <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                <p
                  style={{
                    margin: 0,
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "12px",
                    lineHeight: 1.5,
                    color: "var(--warning)",
                  }}
                >
                  {t("cards.composer.provider.catalogDown")}
                </p>
                <input
                  value={manual}
                  onChange={(e) => setManual(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    void aplicarModelo(manual);
                  }}
                  placeholder={t("cards.composer.provider.manualPlaceholder")}
                  aria-label={t("cards.composer.provider.manualAria")}
                  className="hitl-focusable"
                  style={{
                    ...MONO_12,
                    width: "100%",
                    padding: "4px 8px",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--surface-3)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    outline: "none",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>
            ) : filtrados.length === 0 ? (
              <div
                style={{
                  padding: "12px",
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "14px",
                  color: "var(--ink-muted)",
                }}
              >
                {t("cards.composer.provider.noMatch", { query: busqueda.trim() })}
              </div>
            ) : (
              filtrados.map((m) => {
                const activo = m.id === estado?.model_id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="menuitem"
                    onClick={() => void aplicarModelo(m.id)}
                    aria-current={activo ? "true" : undefined}
                    // `vision: null` = metadata desconocida, NO "no soporta": se dice.
                    title={m.vision === null ? t("cards.composer.attachments.visionUnknown") : m.id}
                    className="hitl-focusable"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      width: "100%",
                      padding: "8px 12px",
                      background: activo ? "var(--surface-3)" : "transparent",
                      border: "none",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span
                      style={{
                        ...MONO_12,
                        flex: 1,
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--ink-primary)",
                        fontWeight: activo ? 600 : 400,
                      }}
                    >
                      {m.id}
                    </span>
                    {m.vision === true && (
                      <span
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "11px",
                          padding: "0 4px",
                          borderRadius: "var(--radius-sm)",
                          border: "1px solid rgba(255,255,255,0.10)",
                          color: "var(--ink-muted)",
                          flexShrink: 0,
                        }}
                      >
                        {t("cards.composer.provider.vision")}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {aviso && (
            <p
              style={{
                margin: 0,
                padding: "8px 12px",
                borderTop: "1px solid rgba(255,255,255,0.06)",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "12px",
                lineHeight: 1.5,
                color: "var(--warning)",
              }}
            >
              {aviso}
            </p>
          )}
        </div>
      )}

      {/* ── SettingsPanel REUSADO tal cual: mismas props que en su punto de uso
             original (el drawer), así que su comportamiento allí no cambia. ── */}
      {ajustes && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("cards.composer.provider.settingsAria")}
          onClick={() => setAjustes(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            display: "flex",
            justifyContent: "flex-end",
            background: "color-mix(in oklch, var(--surface-0) 70%, transparent)",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: "420px", maxWidth: "100%", height: "100%" }}
          >
            <SettingsPanel
              onClose={() => {
                setAjustes(false);
                setRefresco((n) => n + 1); // el panel pudo cambiar proveedor/modelo/clave
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default ProviderIndicator;
