"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { FileText, Image as ImageIcon, Loader2, Paperclip, Table2, X } from "lucide-react";
import {
  ATTACHMENT_MAX_MB,
  ATTACHMENT_MAX_PER_SESSION,
  uploadAttachment,
} from "@/lib/agent-api";
import { useAgentStream, type PendingAttachment } from "@/stores/agentStream";
import { useT, type Translate } from "@/lib/i18n";

// ── Adjuntos multimodales (UI-SPEC §6 · D-118/D-119/D-121) ──────────────────────
// La superficie donde el usuario suelta el fichero. El backend (05.1-06) ya ingiere,
// registra con hash+id citable y construye los Parts por MIME; el catálogo (05.1-05)
// ya dice qué modelos ven. Esto es lo único que faltaba.
//
// Envuelve el contenedor del input de CADA superficie (cockpit y drawer) para poder
// (a) recibir el drag & drop sobre toda la caja y (b) poner los chips encima del
// textarea. Es EL MISMO componente en las dos superficies leyendo EL MISMO store
// (AG-10): adjuntar en una se ve en la otra.
//
// SEGURIDAD — la validación de aquí es ERGONOMÍA, no defensa (T-05.1-34). Rechazar
// pronto le ahorra al usuario subir 40 MB para nada, pero la validación VINCULANTE es
// la del backend (413/415/409): el cliente jamás es la única puerta. Y los nombres de
// fichero son dato NO confiable: se renderizan como texto React escapado, nunca como
// markdown ni HTML (T-05.1-11).

// El copy vive en el diccionario (`cards.composer.attachments.*`); estas funciones
// reciben `t` porque no son componentes.
// Los límites se interpolan del MISMO módulo que traduce los códigos del backend
// (`agent-api.ts`), que a su vez espeja los caps reales de 05.1-06 (10 MB / 20). Si el
// backend cambia el cap, el copy lo refleja sin tocar esta prosa — que es justo lo que
// el plan pide.
const copyDemasiadoGrande = (t: Translate, nombre: string) =>
  t("cards.composer.attachments.tooLarge", { name: nombre, max: ATTACHMENT_MAX_MB });
const copyLimiteAdjuntos = (t: Translate) =>
  t("cards.composer.attachments.limitReached", { max: ATTACHMENT_MAX_PER_SESSION });
// El copy de fallo de subida ("No se pudo subir «{nombre}». Reintentar") NO se duplica
// aquí: lo construye `uploadAttachment` al traducir el código real del backend, y el
// chip lo muestra tal cual. Dos copias del mismo texto divergen.

const BORDE_DRAG = "color-mix(in oklch, var(--electric) 35%, transparent)";
const MAX_BYTES = ATTACHMENT_MAX_MB * 1024 * 1024;

/**
 * Whitelist EFECTIVA del backend (05.1-06 `ALLOWED_MIMES`/`EXT_TO_MIME`). El MIME se
 * resuelve por EXTENSIÓN igual que allí, y no por `file.type`: el navegador reporta
 * `file.type: ""` para un `.md` en la mayoría de sistemas, así que fiarse del type
 * declarado rechazaría markdown perfectamente válido antes de intentarlo siquiera.
 */
const EXT_A_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  md: "text/markdown",
  markdown: "text/markdown",
  pdf: "application/pdf",
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const MIME_PDF = "application/pdf";
/** Extensiones que dependen de la visión del modelo (imágenes). */
const ACCEPT_VISION = ".png,.jpg,.jpeg,.webp";
/**
 * D-121 / ADR 0005: markdown, CSV, DOCX y PDF se aceptan SIEMPRE. El DOCX llega al
 * modelo como texto extraído; el PDF va como bytes con visión y como texto sin ella
 * (`attachments_mode: "text"`), así que ya no depende de la capacidad del modelo.
 */
const ACCEPT_SIEMPRE = ".md,.markdown,.csv,.docx,.pdf";

function mimeEfectivo(file: File): string {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_A_MIME[ext] ?? file.type ?? "";
}

/** Toda cantidad con su unidad (D-85) — jamás un número desnudo. */
function tamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Bloqueo por capacidad (D-119). La capacidad viene del CATÁLOGO REAL del proxy vía
 * el store (`activeVision`, publicado por 05.1-05/05.1-07) — aquí no hay, ni puede
 * haber, una tabla de modelos a mano: el día que un proveedor saque un modelo nuevo,
 * esto dice la verdad sin que nadie toque código.
 *
 * Los TRES estados son ramas DISTINTAS y deliberadas:
 *   `true`  → el catálogo dice que ve            → adjuntar
 *   `null`  → el catálogo NO SABE (sin metadata) → adjuntar CON AVISO, nunca bloquear
 *   `false` → el catálogo dice que NO ve         → bloquear, con el motivo
 *
 * Colapsar `null` a `false` convertiría "no lo sé" en "no puede": exactamente el claim
 * deshonesto que RQ-G-3 prohíbe y que 05.1-05 blindó con tests. Son frases distintas.
 */
function motivoBloqueo(t: Translate, mime: string, vision: boolean | null): string | null {
  if (vision === true) return null;
  if (vision === null) return null; // rama propia: degradación honesta, espeja /physics-capabilities
  // vision === false — el modelo activo NO ve. Sólo las imágenes se bloquean: el PDF
  // tiene camino de texto (ADR 0005) y se AVISA en vez de bloquear.
  if (mime.startsWith("image/")) return t("cards.composer.attachments.noVision");
  return null; // markdown, CSV, DOCX y PDF pasan siempre (D-121 / ADR 0005)
}

/** ¿Este MIME depende de la visión del modelo? Gobierna el aviso de capacidad desconocida. */
function dependeDeVision(mime: string): boolean {
  return mime.startsWith("image/");
}

/**
 * Icono por tipo de adjunto. Exportado porque el `OperationsStream` pinta los mismos
 * chips en sólo lectura tras enviar: UN solo mapa MIME→icono, que no puede divergir
 * entre lo que el usuario adjunta y lo que luego lee en el timeline.
 */
export function AttachmentTypeIcon({ mime, color }: { mime: string; color: string }) {
  const props = { size: 14, style: { color, flexShrink: 0 } };
  if (mime.startsWith("image/")) return <ImageIcon {...props} />;
  if (mime === "text/csv") return <Table2 {...props} />;
  return <FileText {...props} />;
}

/** Extensión por MIME de imagen para nombrar lo pegado desde el portapapeles. */
const EXT_DE_IMAGEN: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function sello(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * Ficheros de un pegado. Las imágenes del portapapeles (capturas) traen nombres genéricos
 * (`image.png`) o ninguno: se renombran `pegado-<fecha>-<n>.<ext>` para que no colisionen.
 * Exportado para los tests.
 */
export function ficherosDelPortapapeles(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const crudos: File[] = [];
  if (dt.files && dt.files.length > 0) {
    crudos.push(...Array.from(dt.files));
  } else if (dt.items) {
    for (const item of Array.from(dt.items)) {
      if (item.kind !== "file") continue;
      const f = item.getAsFile();
      if (f) crudos.push(f);
    }
  }
  const base = sello();
  return crudos.map((f, i) => {
    const generico = !f.name || /^image\.(png|jpe?g|webp)$/i.test(f.name);
    if (!generico) return f;
    const ext = EXT_DE_IMAGEN[f.type] ?? (f.name.split(".").pop() || "png");
    const sufijo = crudos.length > 1 ? `-${i + 1}` : "";
    return new File([f], `pegado-${base}${sufijo}.${ext}`, { type: f.type, lastModified: f.lastModified });
  });
}

/** Miniatura de una imagen adjunta (object URL local, liberada al desmontar). */
function Miniatura({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    let vivo = true;
    // Fuera del cuerpo del efecto (react-hooks/set-state-in-effect).
    queueMicrotask(() => {
      if (vivo) setUrl(u);
    });
    return () => {
      vivo = false;
      URL.revokeObjectURL(u);
    };
  }, [file]);
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- object URL local, sin optimizador
    <img
      src={url}
      alt=""
      style={{ width: 22, height: 22, objectFit: "cover", borderRadius: 4, flexShrink: 0 }}
    />
  );
}

const MONO_11: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "11px",
  lineHeight: 1.5,
};

interface AttachmentBarProps {
  /** El textarea + el botón de enviar de la superficie que envuelve. */
  children: ReactNode;
  /** Estilo del contenedor del input, que cada superficie ya tenía definido. */
  style?: CSSProperties;
  /**
   * Contenido ENCIMA de la fila del botón de adjuntar (rediseño 2026-09-29): la vista
   * Agente pone ahí la cola y el textarea, y deja en la fila sólo los controles.
   */
  above?: ReactNode;
}

export function AttachmentBar({ children, style, above }: AttachmentBarProps) {
  const t = useT();
  // Una sola fuente para la capacidad: el catálogo del proxy, vía el store.
  const vision = useAgentStream((s) => s.activeVision);
  const ensureSession = useAgentStream((s) => s.ensureSession);
  const adjuntos = useAgentStream((s) => s.pendingAttachments);
  const addPendingAttachment = useAgentStream((s) => s.addPendingAttachment);
  const updatePendingAttachment = useAgentStream((s) => s.updatePendingAttachment);
  const removePendingAttachment = useAgentStream((s) => s.removePendingAttachment);

  const [arrastrando, setArrastrando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // dragenter/dragleave burbujean desde CADA hijo (el textarea, el botón…): sin contar
  // la profundidad, el borde parpadearía al cruzar el cursor sobre ellos.
  const profundidad = useRef(0);

  const accept = vision === false ? ACCEPT_SIEMPRE : `${ACCEPT_VISION},${ACCEPT_SIEMPRE}`;

  const subir = useCallback(
    async (localId: string, file: File) => {
      // El adjunto vive en el workspace de SU chat: se garantiza uno REAL antes de subir
      // (D-163). Sin chat no hay a dónde subirlo.
      const sessionId = await ensureSession();
      if (!sessionId) {
        updatePendingAttachment(localId, {
          status: "error",
          error: t("cards.composer.attachments.uploadFailed", { name: file.name }),
        });
        return;
      }
      const res = await uploadAttachment(sessionId, file);
      if ("error" in res) {
        // El motivo REAL del backend (413/415/409 ya traducidos al copy del UI-SPEC),
        // no un "error" genérico.
        updatePendingAttachment(localId, { status: "error", error: res.error });
        return;
      }
      updatePendingAttachment(localId, { status: "ready", ref: res, error: null, mime: res.mime });
    },
    [ensureSession, updatePendingAttachment, t],
  );

  const aceptar = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      let motivo: string | null = null;
      for (const file of files) {
        const mime = mimeEfectivo(file);

        // (1) Capacidad ANTES de subir (D-119): un MIME que el modelo no puede leer
        //     reventaría al ENVIAR el turno — el peor momento para enterarse.
        const bloqueo = motivoBloqueo(t, mime, vision);
        if (bloqueo) {
          motivo = bloqueo;
          continue;
        }

        // (2) Tamaño con el valor REAL, antes de subir: rechazar después de aterrizar
        //     el fichero sería el DoS que el límite dice evitar (T-05.1-04).
        if (file.size > MAX_BYTES) {
          motivo = copyDemasiadoGrande(t, file.name);
          continue;
        }

        // (3) Cap por chat. Lectura FRESCA del store: `adjuntos` es el snapshot del
        //     render y se quedaría atrás al soltar varios ficheros de golpe.
        //     Nota honesta: aquí sólo se ven los chips de ESTE turno, mientras que el
        //     cap del backend cuenta el workspace ENTERO de la sesión. Por eso el 409
        //     traducido sigue siendo la verdad vinculante — esto es ergonomía.
        if (useAgentStream.getState().pendingAttachments.length >= ATTACHMENT_MAX_PER_SESSION) {
          motivo = copyLimiteAdjuntos(t);
          break;
        }

        const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        addPendingAttachment({
          localId,
          filename: file.name,
          size: file.size,
          mime,
          status: "uploading",
          ref: null,
          error: null,
          file,
        });
        void subir(localId, file);
      }
      setAviso(motivo);
    },
    [vision, addPendingAttachment, subir, t],
  );

  const reintentar = useCallback(
    (a: PendingAttachment) => {
      updatePendingAttachment(a.localId, { status: "uploading", error: null });
      void subir(a.localId, a.file);
    },
    [subir, updatePendingAttachment],
  );

  // ── Drag & drop con eventos NATIVOS ─────────────────────────────────────────
  // Sin librería de dropzone: la §Registry Safety del UI-SPEC lo prohíbe y estas 4
  // funciones son todo lo que hace falta.
  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    profundidad.current += 1;
    setArrastrando(true);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault(); // sin esto el navegador ABRE el fichero en vez de soltarlo aquí
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    profundidad.current = Math.max(0, profundidad.current - 1);
    if (profundidad.current === 0) setArrastrando(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    profundidad.current = 0;
    setArrastrando(false);
    aceptar(Array.from(e.dataTransfer.files));
  };

  // ── Pegar (Ctrl+V) ficheros e imágenes ──────────────────────────────────────
  // Una captura de pantalla llega del portapapeles como `image.png` (o sin nombre): todas se
  // llamarían igual y el workspace las pisaría o el backend las rechazaría por duplicadas, así
  // que se renombran con la hora. Sólo se intercepta el pegado si TRAE ficheros: pegar texto
  // sigue yendo al textarea como siempre.
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const ficheros = ficherosDelPortapapeles(e.clipboardData);
    if (ficheros.length === 0) return;
    e.preventDefault();
    aceptar(ficheros);
  };

  const copyAdjuntar = t("cards.composer.attachments.attach");
  const copyVisionDesconocida = t("cards.composer.attachments.visionUnknown");
  const copyReintentar = t("cards.composer.attachments.retry");

  const tooltipBoton =
    vision === false
      ? t("cards.composer.attachments.noVision")
      : vision === null
        ? t("cards.composer.attachments.attachTooltipUnknown", {
            attach: copyAdjuntar,
            unknown: copyVisionDesconocida,
          })
        : copyAdjuntar;

  // El aviso de capacidad desconocida se muestra cuando de verdad importa: hay un
  // fichero que depende de la visión y el catálogo no sabe si el modelo la tiene.
  // Sin visión y con un PDF adjunto se avisa del camino de texto (ADR 0005).
  const avisoCapacidad =
    vision === null && adjuntos.some((a) => dependeDeVision(a.mime))
      ? copyVisionDesconocida
      : vision === false && adjuntos.some((a) => a.mime === MIME_PDF)
        ? t("cards.composer.attachments.pdfAsText")
        : null;

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onPaste={onPaste}
      style={{
        ...style,
        ...(arrastrando ? { border: `1px solid ${BORDE_DRAG}` } : {}),
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      {/* ── Chips del turno: subiendo · listo · error ── */}
      {adjuntos.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {adjuntos.map((a) => {
            const fallo = a.status === "error";
            const colorTexto = fallo ? "var(--error)" : "var(--ink-primary)";
            return (
              <span
                key={a.localId}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "4px 8px",
                  borderRadius: "var(--radius-md)",
                  background: "var(--surface-3)",
                  border: fallo ? "1px solid var(--error)" : "1px solid rgba(255,255,255,0.06)",
                }}
              >
                {a.status === "uploading" ? (
                  <Loader2
                    size={12}
                    className="animate-spin"
                    style={{ color: "var(--electric)", flexShrink: 0 }}
                  />
                ) : a.mime.startsWith("image/") && !fallo ? (
                  <Miniatura file={a.file} />
                ) : (
                  <AttachmentTypeIcon mime={a.mime} color={fallo ? "var(--error)" : "var(--ink-muted)"} />
                )}

                {/* Nombre de fichero: dato NO confiable → texto React escapado, truncado
                    a ~20ch. El tooltip da el nombre íntegro sin romper la fila. */}
                <span
                  title={fallo && a.error ? a.error : a.filename}
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    lineHeight: 1.5,
                    color: colorTexto,
                    maxWidth: "20ch",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {a.filename}
                </span>

                <span style={{ ...MONO_11, color: "var(--ink-dim)", flexShrink: 0 }}>
                  {tamano(a.size)}
                </span>

                {fallo && (
                  <button
                    type="button"
                    onClick={() => reintentar(a)}
                    title={a.error ?? copyReintentar}
                    aria-label={t("cards.composer.attachments.retryUpload", { name: a.filename })}
                    className="hitl-focusable"
                    style={{
                      ...MONO_11,
                      background: "transparent",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                      color: "var(--error)",
                      textDecoration: "underline",
                      flexShrink: 0,
                    }}
                  >
                    {copyReintentar}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => removePendingAttachment(a.localId)}
                  aria-label={t("cards.composer.attachments.remove", { name: a.filename })}
                  title={t("cards.composer.attachments.remove", { name: a.filename })}
                  className="hitl-focusable"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    background: "transparent",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                    color: "var(--ink-dim)",
                    flexShrink: 0,
                  }}
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* ── Avisos: límite/capacidad. aria-live porque aparecen sin que el foco viaje ── */}
      {(aviso || avisoCapacidad) && (
        <p
          aria-live="polite"
          style={{
            margin: 0,
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "12px",
            lineHeight: 1.5,
            color: "var(--warning)",
          }}
        >
          {aviso ?? avisoCapacidad}
        </p>
      )}

      {above}

      {/* ── Fila del input: adjuntar + lo que ponga cada superficie ── */}
      <div style={{ display: "flex", alignItems: above ? "center" : "flex-end", gap: above ? "6px" : "8px" }}>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label={copyAdjuntar}
          title={tooltipBoton}
          className="hitl-focusable"
          style={{
            // 36×36: múltiplo de 4 y alineado con la cuadrícula del navbar. El UI-SPEC
            // decía 34×34 (§Spacing), fuera de la escala base-4 que él mismo fija.
            width: "36px",
            height: "36px",
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "var(--radius-md)",
            background: "transparent",
            border: "none",
            cursor: "pointer",
            color: "var(--ink-dim)",
            transition: "color 0.15s ease",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--ink-primary)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-dim)")}
        >
          <Paperclip size={15} />
        </button>

        {children}
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        style={{ display: "none" }}
        onChange={(e) => {
          aceptar(Array.from(e.target.files ?? []));
          // Sin esto, volver a elegir EL MISMO fichero no dispara `change`.
          e.target.value = "";
        }}
      />
    </div>
  );
}

export default AttachmentBar;
