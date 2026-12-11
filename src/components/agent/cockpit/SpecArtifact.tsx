"use client";

// SpecArtifact — el resultado de `compile_spec` / `propose_domain_model` pintado como el
// ARTEFACTO que es, no como el volcado de un dict.
//
// Estas tools devuelven `{candidate_spec, validation, requires_confirmation, …}`: un spec
// INERTE que el humano tiene que leer antes de confirmar nada (L1-2/NFR-16). Hasta ahora
// llegaba al cockpit como una sola línea de miles de caracteres dentro del <pre> de
// auditoría — legalmente "visible" y humanamente ilegible, que para una puerta de
// confirmación es lo mismo que no enseñarlo.
//
// Se pinta FUERA del colapsable de args/resultado, como ya hacen el gráfico de
// `create_visualization` y el grafo de `run_pipeline_graph`: es lo que el ingeniero pidió
// ver, no un detalle de auditoría que haya que desplegar.
//
// Todo el contenido lo escribió un modelo → texto React escapado, nunca markdown/HTML.

import { FileCode2, ShieldAlert, Archive, AlertTriangle } from "lucide-react";
import { ValidationPanel } from "@/components/designers/ValidationPanel";
import type { ValidationError } from "@/lib/designers";
import { useT } from "@/lib/i18n";
import {
  CampoEstructurado,
  Etiqueta,
  JsonPlegable,
  estaVacio,
  humanizarClave,
  parsearResultado,
} from "./StructuredValue";

/** Tools cuyo resultado ES un spec candidato (mismo contrato de retorno). */
const TOOLS_DE_SPEC = new Set(["compile_spec", "propose_domain_model"]);

/** Alta en el registro de Modelos de Dominio, tal como la devuelve la tool. */
export interface SpecRegistro {
  /** Referencia usable en `design_run`/`get_envelope` (`nombre@version`). */
  ref?: string;
  sha256?: string;
  /** "published" = alta nueva · "duplicate" = ya estaba con el MISMO contenido. */
  status?: string;
  /** Motivo por el que NO se registró. Excluyente con `ref`. */
  error?: string;
}

export interface SpecResult {
  tool: string;
  candidate: Record<string, unknown> | null;
  validation: ValidationError[];
  sandboxErrors: ValidationError[];
  requiresConfirmation: boolean;
  /** Procedencia sellada server-side (D-90) — se muestra, jamás se infiere. */
  origin?: string;
  verificationStatus?: string;
  /** Presente sólo en las tools que registran (hoy `propose_domain_model`). */
  registro: SpecRegistro | null;
  /** Motivo por el que se retiró el residual (PINN) del artefacto, si se retiró. */
  residualRetirado?: string;
  raw: Record<string, unknown>;
}

function comoTexto(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

function comoErrores(v: unknown): ValidationError[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (e): e is ValidationError =>
      Boolean(e) && typeof e === "object" && typeof (e as ValidationError).mensaje === "string",
  );
}

/**
 * Extrae el spec candidato del `output` de un `tool_end`, o `null` si esa tool no
 * devuelve uno (o si el chat es viejo y trae el `str(dict)` de Python, que no parsea).
 */
export function parsearSpecResult(tool: string, output: string): SpecResult | null {
  if (!TOOLS_DE_SPEC.has(tool)) return null;
  const datos = parsearResultado(output);
  if (!datos || Array.isArray(datos)) return null;
  if (!("candidate_spec" in datos)) return null;

  const candidato = datos.candidate_spec;
  const reg = datos.registered;
  const registro: SpecRegistro | null =
    reg && typeof reg === "object" && !Array.isArray(reg)
      ? {
          ref: comoTexto((reg as Record<string, unknown>).domain_model_ref),
          sha256: comoTexto((reg as Record<string, unknown>).sha256),
          status: comoTexto((reg as Record<string, unknown>).status),
          error: comoTexto((reg as Record<string, unknown>).error),
        }
      : null;
  return {
    tool,
    candidate:
      candidato && typeof candidato === "object" && !Array.isArray(candidato)
        ? (candidato as Record<string, unknown>)
        : null,
    validation: comoErrores(datos.validation),
    sandboxErrors: comoErrores(datos.sandbox_errors),
    requiresConfirmation: datos.requires_confirmation !== false,
    origin: comoTexto(datos.origin),
    verificationStatus: comoTexto(datos.verification_status),
    registro,
    // `residual_pending` (2026-10-08): el residual no entra en la versión registrada pero se
    // pasa por el gate físico y queda listo para sellar. `residual_removed` es el campo
    // antiguo (sesiones anteriores): se sigue leyendo para no perder el aviso.
    residualRetirado:
      datos.residual_pending && typeof datos.residual_pending === "object"
        ? comoTexto((datos.residual_pending as Record<string, unknown>).message)
        : datos.residual_removed && typeof datos.residual_removed === "object"
          ? comoTexto((datos.residual_removed as Record<string, unknown>).reason)
          : undefined,
    raw: datos,
  };
}

// Orden de lectura: lo que identifica el spec primero, el detalle después. Las claves que
// NO estén aquí se pintan igual, detrás y en el orden en que las mandó el modelo — un
// spec con un campo nuevo se ve entero, no recortado a lo que este fichero conocía.
const ORDEN_PREFERIDO = [
  "dominio",
  "descripcion",
  "objetivos",
  "punto_operacion",
  "entradas",
  "limites_duros",
  "envelope",
  "restricciones_y_limites_fisicos",
  "contrato_salida",
];

// Claves que ya tienen su propio tratamiento arriba (no se repiten en el cuerpo).
const CLAVES_APARTE = new Set(["spec_schema_version", "metadatos_validacion"]);

function ordenarClaves(spec: Record<string, unknown>): string[] {
  const presentes = Object.keys(spec).filter((k) => !CLAVES_APARTE.has(k) && !estaVacio(spec[k]));
  const preferidas = ORDEN_PREFERIDO.filter((k) => presentes.includes(k));
  const resto = presentes.filter((k) => !preferidas.includes(k));
  return [...preferidas, ...resto];
}

/**
 * Alta en el registro: la referencia con la que se puede lanzar una corrida.
 *
 * Se pinta como CITA (mono electric, el tratamiento de `run {id}`) porque eso es: el
 * identificador con el que el ingeniero —o el agente— va a pedir la corrida. Cuando el
 * registro FALLA se dice por qué en vez de callar: un `domain_model_ref` que no existe
 * reaparece diez minutos después como "no está en el índice" a mitad de un `design_run`.
 */
function RegistroBadge({ registro }: { registro: SpecRegistro }) {
  const t = useT();
  const ok = Boolean(registro.ref) && !registro.error;
  const color = ok ? "var(--success)" : "var(--warning)";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 8,
        flexWrap: "wrap",
        padding: "10px 12px",
        borderRadius: "var(--radius-md)",
        background: `color-mix(in oklch, ${color} 8%, transparent)`,
        border: `1px solid color-mix(in oklch, ${color} 30%, transparent)`,
      }}
    >
      {ok ? (
        <Archive size={14} style={{ color, flexShrink: 0 }} />
      ) : (
        <AlertTriangle size={14} style={{ color, flexShrink: 0 }} />
      )}
      <span
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
          lineHeight: 1.5,
          color: "var(--ink-primary)",
        }}
      >
        {ok
          ? registro.status === "duplicate"
            ? t("cards.artifacts.spec.registryDuplicate")
            : t("cards.artifacts.spec.registrySaved")
          : registro.error || t("cards.artifacts.spec.registryFailed")}
      </span>
      {ok && registro.ref && (
        <span
          title={registro.sha256 ? `sha256 ${registro.sha256}` : undefined}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            lineHeight: 1.5,
            color: "var(--electric)",
            borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
          }}
        >
          {registro.ref}
        </span>
      )}
    </div>
  );
}

export function SpecArtifact({ result }: { result: SpecResult }) {
  const t = useT();
  const { candidate, validation, sandboxErrors, requiresConfirmation, registro } = result;
  const { residualRetirado } = result;
  const version = candidate && typeof candidate.spec_schema_version === "string"
    ? candidate.spec_schema_version
    : null;
  const meta =
    candidate && candidate.metadatos_validacion && typeof candidate.metadatos_validacion === "object"
      ? (candidate.metadatos_validacion as Record<string, unknown>)
      : null;

  return (
    <div
      style={{
        marginTop: 12,
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: "1px solid rgba(255,255,255,0.06)",
        overflow: "hidden",
      }}
    >
      {/* Cabecera: qué es y en qué estado está. "Inerte" no es decoración: es el estado
          real del artefacto (no se ha ejecutado nada) y el motivo de que haya una
          confirmación después. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          padding: "12px 14px",
          background: "var(--surface-3)",
        }}
      >
        <FileCode2 size={15} style={{ color: "var(--electric)", flexShrink: 0 }} />
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "16px",
            fontWeight: 600,
            lineHeight: 1.15,
            color: "var(--ink-primary)",
          }}
        >
          {t("cards.artifacts.spec.candidateSpec")}
        </span>
        <span style={{ flex: 1 }} />
        {version && <Etiqueta>{`schema ${version}`}</Etiqueta>}
        {requiresConfirmation && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              lineHeight: 1.5,
              textTransform: "uppercase",
              letterSpacing: "0.12em",
              color: "var(--warning)",
            }}
          >
            <ShieldAlert size={12} /> {t("cards.artifacts.spec.inertRequiresConfirmation")}
          </span>
        )}
      </div>

      <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Los errores de validación van ARRIBA y con el panel compartido de siempre
            (D-40): el mismo shape {campo, regla, mensaje} que el 422 del backend. */}
        {validation.length > 0 && <ValidationPanel errors={validation} />}
        {sandboxErrors.length > 0 && <ValidationPanel errors={sandboxErrors} />}

        {/* Lo primero que hay que saber de un modelo propuesto: si quedó registrado y con
            qué referencia. Sin esto había que ir al JSON a buscarlo. */}
        {registro && <RegistroBadge registro={registro} />}

        {/* Lo que se le quitó al artefacto se DICE. Un modelo que el ingeniero pidió con
            término PINN y se registró sin él, sin avisar, es una diferencia que sólo se
            descubre leyendo el JSON — o peor, no se descubre. */}
        {residualRetirado && (
          <span
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "13px",
              lineHeight: 1.5,
              color: "var(--ink-muted)",
            }}
          >
            {residualRetirado}
          </span>
        )}

        {candidate === null ? (
          <p
            style={{
              margin: 0,
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "var(--ink-muted)",
            }}
          >
            {t("cards.artifacts.spec.noStructuredSpec")}
          </p>
        ) : (
          <>
            {ordenarClaves(candidate).map((k) => (
              <CampoEstructurado key={k} etiqueta={humanizarClave(k)} value={candidate[k]} />
            ))}

            {/* Lo que el spec declara SIN resolver —ambigüedades y preguntas abiertas— se
                saca a su propio bloque en vez de perderse entre los metadatos: es la lista
                de lo que aún hay que decidir, y es lo que el agente debería preguntarte. */}
            {meta && !estaVacio(meta) && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  padding: "12px",
                  borderRadius: "var(--radius-md)",
                  background: "color-mix(in oklch, var(--warning) 8%, transparent)",
                  border: "1px solid color-mix(in oklch, var(--warning) 30%, transparent)",
                }}
              >
                <span
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "14px",
                    fontWeight: 600,
                    color: "var(--ink-primary)",
                  }}
                >
                  {t("cards.artifacts.spec.pendingBeforeRun")}
                </span>
                {Object.entries(meta)
                  .filter(([, v]) => !estaVacio(v))
                  .map(([k, v]) => (
                    <CampoEstructurado key={k} etiqueta={humanizarClave(k)} value={v} />
                  ))}
              </div>
            )}
          </>
        )}

        {/* El JSON íntegro sigue a un clic: lo legible no sustituye a lo auditable. */}
        <JsonPlegable value={result.raw} label={t("cards.artifacts.spec.viewFullSpec")} />
      </div>
    </div>
  );
}

export default SpecArtifact;
