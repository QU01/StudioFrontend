"use client";

// AuthoringView (17-12; UI-SPEC §S2; D-333, D-334, D-335) — formulario de autoría por secciones.
//
//   · Dos puntos de partida (D-334): `{ kind: "new" }` abre el formulario vacío (versión «1.0.0») y
//     `{ kind: "copy", name, version }` lo precarga con esa versión publicada y guarda su referencia
//     exacta (versión, sha256 y fecha) para la revisión. La versión propuesta de una copia es la
//     patch + 1 de la versión más alta del sistema, retiradas incluidas; se cambia en la revisión.
//   · Toda publicación sale en 2.0 (D-394, D-411): la copia de una baseline 1.0 o 1.1 la convierte el
//     servidor en cadena (`POST /migrate` con `target_version: "2.0"`, que no inventa contenido) y un
//     aviso con el esquema de origen lo dice; la referencia de origen sigue siendo la copiada. Si la
//     conversión falla no hay formulario: error con «Reintentar», y el borrador guardado no se toca.
//   · Borrador local (T-17-44, T-17-46): se guarda con 500 ms de espera tras el último cambio bajo
//     `draftKey(null, null)` (sistema nuevo) o `draftKey(name, versiónOrigen)` (copia), igual que
//     `formDraftKey` de 17-11, que lo borra al publicar. Si al entrar hay un borrador válido se ofrece
//     continuarlo o empezar de nuevo. Si `localStorage` falla, el formulario sigue en memoria.
//   · Stepper único de 16 pasos (20-UI-SPEC §S2′, [C-8]; fases 21, 24, 25 y 26): 1 árbol y datos generales, 2 misión
//     e interesados (dos tarjetas), 3 necesidades, 4 MoE, 5 escenarios ConOps, 6 requisitos,
//     7 arquitectura funcional y lógica (diagrama y matriz editables), 8 interfaces, 9 presupuestos,
//     10 casos de verificación, 11 casos de validación, 12 decisiones, 13 trazabilidad (relaciones tipadas, fase 24),
//     14 gestión (paquetes de trabajo, medidas y origen de variante, fase 25, 25-20),
//     15 ciclo de vida y acuerdos (gates, as-built, operación y proveedores, fase 26, 26-13). «Guardar y revisar»
//     lleva al primer error de forma (y lo enfoca) o a la revisión. Paso 16 (`REVIEW_STEP`): `ReviewView` con el formulario.
//   · «Ir al campo»: cambia de paso, enfoca el control, lo desplaza a la vista y lo resalta 2 s con
//     el anillo electric (sin transición con `prefers-reduced-motion`). El efecto sólo toca el DOM.
//   · Salir con cambios pide confirmar el descarte.
//   · Borrador del servidor (fase 22, Plan 22-14; D-459, D-460, D-462, T-22-32b): en `copy` y en el
//     modo nuevo `{ kind: "draft-new", name }` (sistema con nombre y sin versión publicada, ruta `_new`)
//     se lee el borrador de `GET /{name}/{base_version}/draft`, p. ej. el que dejó QUO al aceptar una
//     tarjeta de `system_propose_draft`. `null` (404) es «no hay»; cualquier otro fallo es el estado de
//     error con `draftSync.loadFailed`, nunca un formulario abierto encima de un borrador no leído. Se
//     guarda SÓLO con el botón «Guardar borrador» y siempre con el `rev` esperado (0 si no había), así
//     que un 409 `borrador_conflicto` no pisa nada y las ediciones siguen en el borrador local. El
//     guardado local con espera no cambia y no hay sincronización automática con el servidor. Al
//     publicar se borra el borrador del servidor de la versión reemplazada.
//   · Revisión de partida (Plan 22-22; FE-CR-01, FE-WR-01, D-464, T-22-45, T-22-46): `baseRev` es la
//     revisión del borrador del servidor sobre la que está construido el formulario abierto (`null` en
//     `new`, `0` sin borrador del servidor) y es la que viaja como `expected_rev` en «Guardar borrador»,
//     también en el primer guardado. El borrador local guarda esa revisión (`server_rev` en el sobre de
//     `serializeLocalDraft`; la comprobación de cambios sigue comparando sólo `serializeDraft`). Si al
//     entrar el borrador local parte de otra revisión que la del servidor (o no la conoce y hay borrador
//     del servidor), no se ofrece un «Continuar» liso: un aviso con las dos revisiones ofrece abrir el
//     borrador del servidor descartando los cambios locales o seguir con ellos, y seguir conserva la
//     revisión antigua, así que guardar sólo puede dar el 409, nunca pisar el borrador más nuevo (p. ej.
//     una propuesta de QUO aceptada). Publicar borra el borrador del servidor sólo con `expected_rev =
//     baseRev` y «Descartar borrador del servidor» también sólo con `baseRev` (la revisión sobre la que
//     está el formulario, no la más nueva del servidor que la persona quizá no ha visto, GFE-WR-03); con
//     409 el borrador se conserva y se avisa.
//   · Copia de una 2.0 sin tipar (Plan 22-22; D-463, D-448): una baseline 2.0 publicada antes de la
//     fase 22 (`isUntyped20`: sin puertos ni interfaces cableadas) pasa por `POST /migrate`, que le pone
//     sus puertos implícitos sin tipo de flujo; un aviso pide elegir el flujo de cada uno antes de
//     publicar. Una 2.0 tipada se abre tal cual, sin ida y vuelta. Con borrador del servidor no se
//     materializa nada (GFE-WR-02): un borrador 2.0 de la fase 22 aún sin puertos tiene la misma forma
//     y su autor puede estar todavía cableando las interfaces.
//   · Importar ReqIF (fase 24, 24-17, D-490..D-492): en el paso 6, con destino de borrador del servidor,
//     «Importar ReqIF» abre `ReqifImportDialog`, que compara contra el borrador GUARDADO (con cambios sin
//     guardar, o sin borrador aún en `draft-new`, ofrece «Guardar borrador») y, tras aplicar, recarga el
//     borrador del servidor con `reload()`. Si quedaban cambios sin guardar, el borrador local parte de la
//     revisión anterior y sale el aviso de borrador desfasado de siempre.
//   · Borrador de la orden (fase 25, 25-18, D-515): el modo `{ kind: "order", name, version, crId }` edita el
//     carril propio de una orden aprobada (`/{name}/changes/{crId}/draft`) sobre su base efectiva `version`: se
//     lee con `getEcoDraft` (sin borrador, el formulario parte de la base), se guarda con `saveEcoDraft` y se
//     descarta con `deleteEcoDraft`, con el mismo `expected_rev` que el borrador de la base. Nunca se lee ni se
//     escribe el borrador de la base: «Importar ReqIF» (que escribe en él) no se ofrece y, al publicar, sólo se
//     descarta el carril de la orden. Un PUT con `contraste_obsoleto` avisa de que hay que volver a contrastar.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Notice } from "@/components/phy/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { compareSemver } from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import {
  SystemsApiError,
  deleteEcoDraft,
  deleteSystemDraft,
  getEcoDraft,
  getSystemDraft,
  getSystemVersion,
  getSystemsCatalog,
  migrateSpec,
  saveEcoDraft,
  saveSystemDraft,
} from "@/lib/systems";
import {
  FORM_STEPS,
  GENERAL_ROW,
  LIFECYCLE_STEP,
  MANAGEMENT_STEP,
  REVIEW_STEP,
  SECTION_STEP,
  authoringStorageKey,
  emptyForm,
  fieldDomId,
  formFromSpec,
  isUntyped20,
  parseLocalDraft,
  preservedFields,
  reconcileLocalDraft,
  draftContentChanged,
  serializeDraft,
  serializeLocalDraft,
  serverDraftTarget,
  shapeErrors,
  specFromForm,
  type AuthoringMode,
  type FieldLocation,
  type FormSection,
  type FormStep,
  type SystemForm,
} from "@/lib/systemsForm";
import { authoringOrderPublishBlock, isSpec20 } from "@/lib/systemsModel";
import type { EcoDraftRecord, PublishSuccess, SystemDraftRecord, SystemSpecJson } from "@/lib/systemsTypes";
import { AuthoringFrame, type AuthoringStep } from "./AuthoringFrame";
import { FormArchitectureSection } from "./FormArchitectureSection";
import { FormBudgetsSection } from "./FormBudgetsSection";
import { FormDecisionsSection } from "./FormDecisionsSection";
import { FormInterfacesSection } from "./FormInterfacesSection";
import { FormMissionSection } from "./FormMissionSection";
import { FormMoesSection } from "./FormMoesSection";
import { FormHookContractsSection } from "./FormHookContractsSection";
import { FormLifecycleSection } from "./FormLifecycleSection";
import { FormManagementSection } from "./FormManagementSection";
import { FormNeedsSection } from "./FormNeedsSection";
import { FormRelationsSection } from "./FormRelationsSection";
import { FormRequirementsSection } from "./FormRequirementsSection";
import { FormModesSection } from "./FormModesSection";
import { FormScenariosSection } from "./FormScenariosSection";
import { FormStakeholdersSection } from "./FormStakeholdersSection";
import { FormTreeSection } from "./FormTreeSection";
import { FormValidationsSection } from "./FormValidationsSection";
import { FormVerificationsSection } from "./FormVerificationsSection";
import type { FieldErrors } from "./FormFields";
import { ReqifImportDialog } from "./ReqifImportDialog";
import { ReviewView } from "./ReviewView";
import { SysButton, SysCard } from "./ui";

export type { AuthoringMode } from "@/lib/systemsForm";

const DRAFT_SAVE_MS = 500;
const HIGHLIGHT_MS = 2000;
const ALL_STEPS: FormStep[] = [...FORM_STEPS];
const VERSION_DOM_ID = fieldDomId("general", GENERAL_ROW, "version");

type Ready = {
  phase: "ready";
  /** Formulario de partida (vacío o la versión copiada), para saber si hay cambios. */
  initial: SystemForm;
  form: SystemForm;
  baseSpec: SystemSpecJson | null;
  /**
   * Versión copiada (`v`) que el servidor ha convertido a 2.0 desde el esquema `from` (1.0 o 1.1);
   * `null` si ya era 2.0.
   */
  migratedFrom: { v: string; from: string } | null;
  /**
   * Versión copiada que era una 2.0 anterior a los puertos tipados y a la que `POST /migrate` ha puesto
   * sus puertos implícitos sin tipo de flujo (D-463, D-448); `null` si no.
   */
  implicitPortsFrom: string | null;
  /**
   * Borrador local encontrado al entrar, pendiente de decisión, con la revisión del borrador del
   * servidor de la que parte (`null` si no se conoce: modo `new` o un borrador anterior a 22-22).
   */
  pendingDraft: { form: SystemForm; serverRev: number | null } | null;
  /**
   * Revisión del borrador del servidor sobre la que está construido `form` (FE-CR-01, D-464): viaja como
   * `expected_rev` al guardar y al borrar tras publicar. `null` en `new`, `0` sin borrador del servidor.
   */
  baseRev: number | null;
  /** Borrador del servidor abierto (`rev` actual y quién lo preparó); `null` si no hay. */
  serverDraft: ServerDraftInfo | null;
  /** `draft-new` sin borrador en el servidor (404): el formulario empieza vacío con ese nombre. */
  draftNotFound: boolean;
  /** Modo `order`: la orden, la base sobre la que se escribió su borrador y su base efectiva; `null` si no. */
  order: OrderInfo | null;
};
type ServerDraftInfo = { rev: number; preparadoPor: string[] };
/**
 * Contexto del carril de la orden (D-515): `draftBase` es la `base_version` del borrador guardado (`null` sin
 * borrador) y `effectiveBase` la base efectiva de la orden; si difieren, el borrador está por rebasar.
 */
type OrderInfo = { crId: string; draftBase: string | null; effectiveBase: string };
type State =
  | { phase: "loading" }
  /**
   * `migrateError`: el motivo de que no se pudiera convertir a 2.0; `null` si no se pudo abrir.
   * `draftLoadFailed`: el borrador del servidor no se pudo leer (cualquier fallo que no sea 404).
   */
  | { phase: "error"; migrateError: string | null; draftLoadFailed: boolean }
  | Ready;

type DraftRead = { ok: true; draft: SystemDraftRecord | null } | { ok: false };

/** Lectura del borrador del servidor sin perder qué falló: `ok: false` si no fue 200 ni 404. */
function readServerDraft(name: string, baseVersion: string | null): Promise<DraftRead> {
  return getSystemDraft(name, baseVersion).then(
    (draft) => ({ ok: true as const, draft }),
    () => ({ ok: false as const }),
  );
}

type OrderDraftRead = { ok: true; draft: EcoDraftRecord | null } | { ok: false };

/**
 * Lectura del borrador de la orden: `null` sólo con 404 `borrador_inexistente` (`getEcoDraft`); cualquier otro
 * fallo (también `solicitud_inexistente`) es `ok: false`, nunca un formulario abierto sobre una orden no leída.
 */
function readOrderDraft(name: string, crId: string): Promise<OrderDraftRead> {
  return getEcoDraft(name, crId).then(
    (draft) => ({ ok: true as const, draft }),
    () => ({ ok: false as const }),
  );
}

/** El borrador de la orden no lleva `preparado_por`: queda vacío. */
function draftInfo(draft: { rev: number; preparado_por?: unknown }): ServerDraftInfo {
  return { rev: draft.rev, preparadoPor: Array.isArray(draft.preparado_por) ? (draft.preparado_por as string[]) : [] };
}

function storageKey(mode: AuthoringMode): string {
  return authoringStorageKey(mode);
}

function readDraft(key: string): { form: SystemForm; serverRev: number | null } | null {
  try {
    const text = window.localStorage.getItem(key);
    return text ? parseLocalDraft(text) : null;
  } catch {
    return null;
  }
}

function removeDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Sin localStorage (modo privado o cuota): no hay borrador que borrar.
  }
}

function bumpPatch(v: string): string | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : null;
}

/** Patch + 1 de la versión más alta conocida del sistema (retiradas incluidas). */
function nextVersion(origin: string, known: string[]): string {
  const semver = [origin, ...known].filter((v) => /^\d+\.\d+\.\d+$/.test(v.trim()));
  const highest = semver.sort(compareSemver).at(-1) ?? origin;
  return bumpPatch(highest) ?? bumpPatch(origin) ?? origin;
}

/** `sys-f-{sección}-…` de cualquier sección del stepper (las 1.1 y mission|stakeholders|moes|scenarios|validations). */
const SECTION_DOM_ID = new RegExp(`^sys-f-(${Object.keys(SECTION_STEP).join("|")})-`);

function stepOfDomId(id: string): FormStep {
  if (id === VERSION_DOM_ID) return REVIEW_STEP;
  const m = SECTION_DOM_ID.exec(id);
  return m ? SECTION_STEP[m[1] as FormSection] : 1;
}

function initialState(mode: AuthoringMode): State {
  if (mode.kind !== "new") return { phase: "loading" };
  const initial = emptyForm();
  const pendingDraft = typeof window === "undefined" ? null : readDraft(storageKey(mode));
  return {
    phase: "ready",
    initial,
    form: initial,
    baseSpec: null,
    migratedFrom: null,
    implicitPortsFrom: null,
    pendingDraft,
    baseRev: null,
    serverDraft: null,
    draftNotFound: false,
    order: null,
  };
}

/**
 * Spec en 2.0: una 1.0 o 1.1, la conversión del servidor (o el motivo de que fallara). Una 2.0 sin tipar
 * con al menos una interfaz (`isUntyped20`, D-463) también pasa por `POST /migrate`, que le pone sus
 * puertos implícitos sin tipo de flujo (D-448), e `implicitPorts` lo dice; es la misma regla que aplica
 * el backend a la base de las propuestas de QUO (`_base_para_parche`, plan 22-20). Cualquier otra 2.0 se
 * devuelve tal cual, sin ida y vuelta.
 *
 * `materializeUntyped` es `false` con un borrador del servidor (GFE-WR-02): `isUntyped20` mira sólo el
 * contenido, y un borrador 2.0 de la fase 22 con interfaces y aún sin puertos (su autor todavía no ha
 * cableado nada) tiene la misma forma que una baseline publicada antes de la fase 22. Sólo la versión
 * publicada recibe los puertos implícitos; un borrador 2.0 sale tal cual (una 1.x se sigue convirtiendo).
 */
async function as20(
  spec: SystemSpecJson,
  materializeUntyped: boolean,
): Promise<{ spec: SystemSpecJson; implicitPorts: boolean } | { error: string }> {
  const untyped =
    materializeUntyped && isUntyped20(spec) && Array.isArray(spec.interfaces) && spec.interfaces.length > 0;
  if (isSpec20(spec) && !untyped) return { spec, implicitPorts: false };
  let out: SystemSpecJson;
  try {
    out = (await migrateSpec(spec, "2.0")).spec;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  return isSpec20(out)
    ? { spec: out, implicitPorts: untyped }
    : { error: `sys_schema_version = ${out?.sys_schema_version ?? "null"}` };
}

/**
 * Formulario precargado con la versión copiada, siempre en 2.0 (D-394, D-411). Una 1.0 o una 1.1 la
 * convierte el servidor en cadena (1.0 → 1.1 → 2.0) sin inventar contenido; si no puede, el
 * resultado es un error y nunca un formulario de un esquema anterior.
 *
 * Con borrador del servidor sobre esa versión, el formulario de partida es el borrador (también como
 * `initial`: «cambios sin guardar» = no guardados aún en el borrador del servidor). Si el borrador no
 * se pudo leer (cualquier fallo que no sea 404), error con `draftLoadFailed` y sin formulario.
 */
async function loadCopy(name: string, version: string): Promise<State> {
  const [doc, catalog, draftRead] = await Promise.all([
    getSystemVersion(name, version),
    getSystemsCatalog(true).catch(() => null),
    readServerDraft(name, version),
  ]);
  if (!draftRead.ok) return { phase: "error", migrateError: null, draftLoadFailed: true };
  if (!doc) return { phase: "error", migrateError: null, draftLoadFailed: false };
  const draft = draftRead.draft;
  const source = draft ? draft.spec : doc.spec;
  const migrate = !isSpec20(source);
  const fromVersion = source.sys_schema_version || "1.0";
  // GFE-WR-02: sólo la versión publicada (sin borrador del servidor) recibe los puertos implícitos.
  const converted = await as20(source, !draft);
  if ("error" in converted) return { phase: "error", migrateError: converted.error, draftLoadFailed: false };
  const versions = catalog?.find((s) => s.name === name)?.versiones ?? [];
  const publishedAt = versions.find((v) => v.version === version)?.published_at ?? null;
  const initial = formFromSpec(
    converted.spec,
    { version, sha256: doc.sha256, publishedAt },
    name,
    nextVersion(version, versions.map((v) => v.version)),
  );
  return {
    phase: "ready",
    initial,
    form: initial,
    baseSpec: doc.spec,
    migratedFrom: migrate && !draft ? { v: version, from: fromVersion } : null,
    implicitPortsFrom: converted.implicitPorts ? version : null,
    pendingDraft: readDraft(authoringStorageKey({ kind: "copy", name, version })),
    baseRev: draft ? draft.rev : 0,
    serverDraft: draft ? draftInfo(draft) : null,
    draftNotFound: false,
    order: null,
  };
}

/**
 * Borrador propio de la orden `crId` sobre su base efectiva `version` (D-515). Como `loadCopy`, pero el
 * borrador sale del carril de la orden (`getEcoDraft`) y nunca del de la base: sin borrador (404
 * `borrador_inexistente`) el formulario parte de la versión publicada `version`; si no se pudo leer, error con
 * `draftLoadFailed`. La referencia de origen es siempre la base efectiva, que es la `base_version` que
 * publicar bajo la orden tiene que declarar.
 */
async function loadOrder(name: string, version: string, crId: string): Promise<State> {
  const [doc, catalog, draftRead] = await Promise.all([
    getSystemVersion(name, version),
    getSystemsCatalog(true).catch(() => null),
    readOrderDraft(name, crId),
  ]);
  if (!draftRead.ok) return { phase: "error", migrateError: null, draftLoadFailed: true };
  if (!doc) return { phase: "error", migrateError: null, draftLoadFailed: false };
  const draft = draftRead.draft;
  const source = draft ? draft.spec : doc.spec;
  const migrate = !isSpec20(source);
  const fromVersion = source.sys_schema_version || "1.0";
  // GFE-WR-02: el borrador de la orden tampoco recibe puertos implícitos por detrás.
  const converted = await as20(source, !draft);
  if ("error" in converted) return { phase: "error", migrateError: converted.error, draftLoadFailed: false };
  const versions = catalog?.find((s) => s.name === name)?.versiones ?? [];
  const publishedAt = versions.find((v) => v.version === version)?.published_at ?? null;
  const initial = formFromSpec(
    converted.spec,
    { version, sha256: doc.sha256, publishedAt },
    name,
    nextVersion(version, versions.map((v) => v.version)),
  );
  return {
    phase: "ready",
    initial,
    form: initial,
    baseSpec: doc.spec,
    migratedFrom: migrate && !draft ? { v: version, from: fromVersion } : null,
    implicitPortsFrom: converted.implicitPorts ? version : null,
    pendingDraft: readDraft(authoringStorageKey({ kind: "order", name, version, crId })),
    baseRev: draft ? draft.rev : 0,
    serverDraft: draft ? draftInfo(draft) : null,
    draftNotFound: false,
    order: {
      crId,
      draftBase: draft ? draft.base_version : null,
      effectiveBase: draft?.base_efectiva ?? version,
    },
  };
}

/**
 * Borrador del servidor de un sistema sin versión publicada (`GET /{name}/_new/draft`). Sin borrador
 * (404), el formulario vacío con ese nombre y el aviso `draftSync.notFound`; si no se pudo leer, error.
 */
async function loadDraftNew(name: string): Promise<State> {
  const draftRead = await readServerDraft(name, null);
  if (!draftRead.ok) return { phase: "error", migrateError: null, draftLoadFailed: true };
  const pendingDraft = readDraft(authoringStorageKey({ kind: "draft-new", name }));
  const draft = draftRead.draft;
  if (!draft) {
    const initial: SystemForm = { ...emptyForm(), registryName: name };
    return {
      phase: "ready",
      initial,
      form: initial,
      baseSpec: null,
      migratedFrom: null,
      implicitPortsFrom: null,
      pendingDraft,
      baseRev: 0,
      serverDraft: null,
      draftNotFound: true,
      order: null,
    };
  }
  // GFE-WR-02: el borrador del servidor nunca recibe puertos implícitos por detrás.
  const converted = await as20(draft.spec, false);
  if ("error" in converted) return { phase: "error", migrateError: converted.error, draftLoadFailed: false };
  const initial = formFromSpec(converted.spec, null, name, "1.0.0");
  return {
    phase: "ready",
    initial,
    form: initial,
    baseSpec: null,
    migratedFrom: null,
    implicitPortsFrom: null,
    pendingDraft,
    baseRev: draft.rev,
    serverDraft: draftInfo(draft),
    draftNotFound: false,
    order: null,
  };
}

export function AuthoringView({
  mode,
  onExit,
  onPublished,
  onOpenManagement,
}: {
  mode: AuthoringMode;
  onExit: () => void;
  onPublished: (data: PublishSuccess) => void;
  /**
   * Abre «Gestión técnica» de la versión `version` (la base del formulario): con `crId`, en esa orden; con
   * `null`, para registrar una solicitud (D-521). Lo usan las negativas de la puerta en la revisión.
   */
  onOpenManagement?: (version: string, crId: string | null) => void;
}) {
  const t = useT();
  const key = storageKey(mode);
  const target = serverDraftTarget(mode);
  const [state, setState] = useState<State>(() => initialState(mode));
  const [reloadTick, setReloadTick] = useState(0);
  const [step, setStep] = useState<FormStep>(1);
  const [showErrors, setShowErrors] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [focusReq, setFocusReq] = useState<{ domId: string; n: number } | null>(null);
  // Borrador del servidor: guardado explícito en curso, conflicto de `rev` y confirmación de descarte.
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftConflict, setDraftConflict] = useState(false);
  const [serverDiscardOpen, setServerDiscardOpen] = useState(false);
  // «Importar ReqIF» (24-17): el diálogo se monta sólo abierto, así cada apertura empieza de cero.
  const [reqifOpen, setReqifOpen] = useState(false);
  // Modo `order`: el último guardado del carril avisó de que el contraste de la orden ya no vale.
  const [contrastStale, setContrastStale] = useState(false);

  // Copia: versión de origen exacta + catálogo con retiradas (para la versión propuesta) + borrador
  // del servidor. `draft-new`: sólo el borrador del servidor del sistema sin versión publicada. `order`: la
  // base efectiva publicada + el borrador de la orden (nunca el de la base).
  const modeKind = mode.kind;
  const modeName = mode.kind === "new" ? null : mode.name;
  // Versión publicada de partida: la copiada en `copy` y la base efectiva de la orden en `order`.
  const copyVersion = mode.kind === "copy" || mode.kind === "order" ? mode.version : null;
  const orderCrId = mode.kind === "order" ? mode.crId : null;
  const isOrder = target !== null && target.crId !== undefined;
  useEffect(() => {
    if (modeName === null) return;
    if ((modeKind === "copy" || modeKind === "order") && copyVersion === null) return;
    let alive = true;
    const load =
      modeKind === "order" && copyVersion !== null && orderCrId !== null
        ? loadOrder(modeName, copyVersion, orderCrId)
        : modeKind === "copy" && copyVersion !== null
          ? loadCopy(modeName, copyVersion)
          : loadDraftNew(modeName);
    void load
      .then((next) => {
        if (alive) setState(next);
      })
      .catch(() => {
        if (alive) setState({ phase: "error", migrateError: null, draftLoadFailed: false });
      });
    return () => {
      alive = false;
    };
  }, [modeKind, modeName, copyVersion, orderCrId, reloadTick]);

  /** Vuelve a leer el modo (publicada / borrador del servidor) desde cero. */
  const reload = () => {
    setDraftConflict(false);
    setContrastStale(false);
    setState({ phase: "loading" });
    setReloadTick((n) => n + 1);
  };

  const ready = state.phase === "ready" ? state : null;
  const form = ready?.form ?? null;
  const initialForm = ready?.initial ?? null;
  const initialText = useMemo(() => (initialForm ? serializeDraft(initialForm) : ""), [initialForm]);
  const formText = useMemo(() => (form ? serializeDraft(form) : ""), [form]);
  const dirty = form !== null && formText !== initialText;
  const pending = ready?.pendingDraft != null;
  const baseRev = ready?.baseRev ?? null;
  // Sobre del borrador local: el formulario y la revisión del servidor de la que parte (FE-CR-01). La
  // comprobación de cambios de arriba sigue comparando sólo `serializeDraft`.
  const localText = useMemo(() => (form ? serializeLocalDraft(form, baseRev) : ""), [form, baseRev]);

  // Borrador: guardado con espera; sin `setState` (sólo `localStorage`).
  useEffect(() => {
    if (!form || pending) return;
    const id = window.setTimeout(() => {
      try {
        if (dirty) window.localStorage.setItem(key, localText);
        else window.localStorage.removeItem(key);
      } catch {
        // Cuota llena o sin almacenamiento: el formulario sigue en memoria (T-17-46).
      }
    }, DRAFT_SAVE_MS);
    return () => window.clearTimeout(id);
  }, [form, localText, dirty, pending, key]);

  // «Ir al campo» y primer error: foco, desplazamiento y anillo 2 s. Sólo toca el DOM.
  useEffect(() => {
    if (!focusReq) return;
    let timer: number | undefined;
    let restore: (() => void) | undefined;
    const raf = window.requestAnimationFrame(() => {
      const el = document.getElementById(focusReq.domId);
      if (!el) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      const prevShadow = el.style.boxShadow;
      const prevTransition = el.style.transition;
      el.style.transition = reduced ? "none" : "box-shadow 200ms ease-out";
      el.style.boxShadow = "0 0 0 3px var(--electric)";
      restore = () => {
        el.style.boxShadow = prevShadow;
        el.style.transition = prevTransition;
      };
      timer = window.setTimeout(() => {
        restore?.();
        restore = undefined;
      }, HIGHLIGHT_MS);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      if (timer !== undefined) window.clearTimeout(timer);
      restore?.();
    };
  }, [focusReq]);

  const errors = useMemo<FieldErrors>(() => (form ? shapeErrors(form) : {}), [form]);
  const preserved = useMemo(() => (form ? preservedFields(form) : null), [form]);

  const update = (fn: (f: SystemForm) => SystemForm) =>
    setState((s) => (s.phase === "ready" ? { ...s, form: fn(s.form) } : s));

  const focusField = (domId: string) => setFocusReq((prev) => ({ domId, n: (prev?.n ?? 0) + 1 }));

  const goToField = (loc: FieldLocation) => {
    setStep(loc.step);
    if (loc.domId) focusField(loc.domId);
  };

  const saveAndReview = () => {
    if (!form) return;
    const first = Object.keys(shapeErrors(form))[0];
    if (first) {
      setShowErrors(true);
      setStep(stepOfDomId(first));
      focusField(first);
      return;
    }
    setStep(REVIEW_STEP);
  };

  const requestExit = () => {
    if (dirty) setDiscardOpen(true);
    else onExit();
  };

  const confirmDiscard = () => {
    removeDraft(key);
    setDiscardOpen(false);
    onExit();
  };

  // «Guardar borrador»: único camino de escritura al borrador del servidor (sin temporizador). Siempre
  // con la revisión sobre la que está construido el formulario (`baseRev`, 0 si no partía de ningún
  // borrador del servidor): un borrador creado o cambiado entre medias (p. ej. al aceptar una tarjeta de
  // QUO) responde 409 en vez de quedar pisado (T-22-32b, FE-CR-01, D-464).
  const saveServerDraft = async () => {
    if (target === null || !form || draftSaving) return;
    const sent = form;
    const spec = specFromForm(sent);
    const expectedRev = ready?.baseRev ?? 0;
    setDraftSaving(true);
    try {
      // Modo `order`: SÓLO el carril de la orden (D-515); el borrador de la base no se toca.
      const saved: SystemDraftRecord | EcoDraftRecord =
        target.crId !== undefined
          ? await saveEcoDraft(target.name, target.crId, spec, expectedRev)
          : await saveSystemDraft(target.name, target.baseVersion, spec, expectedRev);
      const orderBase = "cr_id" in saved ? saved.base_version : null;
      // Lo enviado pasa a ser el punto de partida: el guardado local borra su clave solo si no queda
      // nada sin guardar (lo editado durante el guardado sigue contando como cambio) y, si queda, la
      // guarda con la nueva revisión de partida.
      setState((s) =>
        s.phase === "ready"
          ? {
              ...s,
              initial: sent,
              baseRev: saved.rev,
              serverDraft: draftInfo(saved),
              draftNotFound: false,
              order: s.order && orderBase !== null ? { ...s.order, draftBase: orderBase } : s.order,
            }
          : s,
      );
      setDraftConflict(false);
      toast.success(t("systems.form.draftSync.saved", { rev: saved.rev }));
      // PUT del carril sobre una orden contrastada: el contraste anterior ya no sirve para publicar.
      if ("cr_id" in saved && saved.contraste_obsoleto === true) {
        setContrastStale(true);
        toast.warning(t("systems.changes.orderDraft.contrastStale"));
      }
    } catch (err) {
      if (err instanceof SystemsApiError && err.status === 409 && err.code === "borrador_conflicto") {
        // El formulario no se toca; el borrador local ya guarda las ediciones y, tras recargar, se
        // ofrecen con el aviso de borrador pendiente.
        setDraftConflict(true);
      } else if (err instanceof SystemsApiError && err.status === 409 && err.code === "orden_no_editable") {
        toast.error(t("systems.changes.orderDraft.notEditable"));
      } else if (err instanceof SystemsApiError && err.status === 409 && err.code === "orden_de_otra_base") {
        toast.error(t("systems.changes.orderDraft.otherBaseSave"));
      } else {
        toast.error(t("systems.form.draftSync.saveFailed"));
      }
    } finally {
      setDraftSaving(false);
    }
  };

  // «Descartar borrador del servidor»: sólo la revisión sobre la que está construido el formulario
  // (`baseRev`, FE-WR-01, D-464). Tras «Seguir con mis cambios locales» el formulario parte de una
  // revisión antigua y `serverDraft.rev` es otra más nueva que la persona no ha visto (p. ej. una
  // propuesta de QUO aceptada): con `baseRev` el servidor responde 409 y no se borra (GFE-WR-03). Si en
  // el servidor ya hay otra, 409: no se borra nada, no se recarga y sale el aviso de conflicto.
  const confirmServerDiscard = async () => {
    if (target === null) return;
    setServerDiscardOpen(false);
    try {
      if (target.crId !== undefined) await deleteEcoDraft(target.name, target.crId, ready?.baseRev ?? 0);
      else await deleteSystemDraft(target.name, target.baseVersion, ready?.baseRev ?? 0);
      toast.success(t("systems.form.draftSync.discarded"));
      // Recarga: la versión publicada en `copy`, el formulario vacío con su nombre en `draft-new`.
      reload();
    } catch (err) {
      if (err instanceof SystemsApiError && err.status === 409 && err.code === "borrador_conflicto") {
        setDraftConflict(true);
      } else {
        toast.error(t("systems.form.draftSync.discardFailed"));
      }
    }
  };

  // Tras publicar, el borrador del servidor de la versión reemplazada sobra (sin esperarlo, como el
  // espejo de ReviewView), pero sólo si sigue en la revisión de la que parte lo publicado (`baseRev`,
  // FE-WR-01, D-464, T-22-46): si QUO u otra pestaña lo cambió después, 409 y se conserva con un aviso.
  // Modo `order`: se descarta SÓLO el carril de la orden ya publicada, con la misma regla de `expected_rev`;
  // nunca el borrador de la base, que puede ser de otra persona o de QUO.
  const handlePublished = (data: PublishSuccess) => {
    if (target !== null) {
      const discard =
        target.crId !== undefined
          ? deleteEcoDraft(target.name, target.crId, ready?.baseRev ?? 0)
          : deleteSystemDraft(target.name, target.baseVersion, ready?.baseRev ?? 0);
      void discard.catch((err: unknown) => {
        if (err instanceof SystemsApiError && err.status === 409 && err.code === "borrador_conflicto") {
          toast.warning(t("systems.form.draftSync.keptNewer"));
        } else {
          toast.error(t("systems.form.draftSync.discardFailed"));
        }
      });
    }
    onPublished(data);
  };

  const discardDialog = (
    <Dialog open={discardOpen} onOpenChange={(o) => setDiscardOpen(o)}>
      <DialogContent
        className="sm:max-w-[480px]"
        style={{ background: "var(--surface-2)", color: "var(--ink-primary)", borderRadius: 20, padding: 24 }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{t("systems.form.discardTitle")}</DialogTitle>
          <DialogDescription style={{ fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.form.discardBody")}
          </DialogDescription>
        </DialogHeader>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
          <SysButton variant="secondary" onClick={() => setDiscardOpen(false)}>
            {t("systems.form.discardKeep")}
          </SysButton>
          <SysButton variant="danger-outline" onClick={confirmDiscard}>
            {t("systems.form.discardConfirm")}
          </SysButton>
        </div>
      </DialogContent>
    </Dialog>
  );

  const serverDiscardDialog = (
    <Dialog open={serverDiscardOpen} onOpenChange={(o) => setServerDiscardOpen(o)}>
      <DialogContent
        className="sm:max-w-[480px]"
        style={{ background: "var(--surface-2)", color: "var(--ink-primary)", borderRadius: 20, padding: 24 }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{t("systems.form.draftSync.discard")}</DialogTitle>
          <DialogDescription style={{ fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.form.draftSync.discardConfirm")}
          </DialogDescription>
        </DialogHeader>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
          <SysButton variant="secondary" onClick={() => setServerDiscardOpen(false)}>
            {t("systems.common.cancel")}
          </SysButton>
          <SysButton variant="danger-outline" onClick={() => void confirmServerDiscard()}>
            {t("systems.form.draftSync.discard")}
          </SysButton>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (state.phase === "loading") {
    return (
      <div
        style={{ padding: "32px 40px 48px", maxWidth: 1320, margin: "0 auto", width: "100%" }}
        aria-busy="true"
        aria-label={t("systems.common.loading")}
      >
        <Skeleton style={{ height: 16, width: 280, marginBottom: 24 }} />
        <div className="flex items-start" style={{ gap: 24 }}>
          <div style={{ width: 260, flexShrink: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            {ALL_STEPS.map((s) => (
              <Skeleton key={s} style={{ height: 44, borderRadius: 12 }} />
            ))}
          </div>
          <Skeleton style={{ flex: 1, height: 360, borderRadius: 16 }} />
        </div>
      </div>
    );
  }

  if (state.phase === "error" || !form || !preserved) {
    const migrateError = state.phase === "error" ? state.migrateError : null;
    const draftLoadFailed = state.phase === "error" && state.draftLoadFailed;
    return (
      <div style={{ padding: "32px 40px 48px", maxWidth: 1320, margin: "0 auto", width: "100%" }}>
        <SysCard borderColor="rgba(239,68,68,0.5)">
          <div role="alert" className="flex flex-wrap items-center justify-between" style={{ gap: 12 }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#F87171" }}>
              {draftLoadFailed
                ? t("systems.form.draftSync.loadFailed")
                : migrateError !== null
                  ? t("systems.form.migrateFailed20", { v: copyVersion ?? "", message: migrateError })
                  : t("systems.form.loadFailed", { n: copyVersion ?? modeName ?? "" })}
            </p>
            <div className="flex items-center" style={{ gap: 8 }}>
              <SysButton variant="ghost" onClick={onExit}>
                {t("systems.form.back")}
              </SysButton>
              <SysButton
                variant="secondary"
                onClick={reload}
              >
                {t("systems.common.retry")}
              </SysButton>
            </div>
          </div>
        </SysCard>
      </div>
    );
  }

  if (step === REVIEW_STEP) {
    const originVersion = form.origin?.version ?? null;
    // D-531 (FE-WR-01): bajo una orden, «Publicar» sólo con el borrador de la orden guardado, en su base
    // y contrastado; fuera del modo `order` nunca bloquea.
    const publishBlock = authoringOrderPublishBlock({
      order: ready?.order ?? null,
      // La versión destino no es contenido del borrador: no cuenta como cambio sin guardar.
      dirty: initialForm !== null && draftContentChanged(form, initialForm),
      contrastStale,
      serverDraft: ready?.serverDraft ?? null,
    });
    return (
        <ReviewView
          form={form}
          baseSpec={ready?.baseSpec ?? null}
          onVersionChange={(version) => update((f) => ({ ...f, version }))}
          onSelectStep={setStep}
          onGoToField={goToField}
          onPublished={handlePublished}
          draftStorageKey={key}
          // Modo `order`: se publica bajo la orden y sobre su base efectiva (la de `form.origin`).
          changeOrderId={ready?.order?.crId ?? null}
          orderPublishBlock={publishBlock}
          onOpenManagement={
            onOpenManagement && originVersion !== null
              ? (crId) => onOpenManagement(originVersion, crId)
              : undefined
          }
        />
    );
  }

  const errorsByStep: Partial<Record<FormStep, number>> = {};
  if (showErrors) {
    for (const id of Object.keys(errors)) {
      const s = stepOfDomId(id);
      errorsByStep[s] = (errorsByStep[s] ?? 0) + 1;
    }
  }
  const steps: AuthoringStep[] = ALL_STEPS.map((s) => ({ step: s, errors: errorsByStep[s] }));
  const visibleErrors = showErrors ? errors : {};
  const sectionProps = { form, onChange: update, errors: visibleErrors, preserved };
  // Borrador local pendiente frente a la revisión actual del borrador del servidor (FE-CR-01, D-464);
  // `null` en el modo `new` (sin borrador del servidor: el aviso de siempre).
  const reconciled =
    target !== null && ready?.pendingDraft
      ? reconcileLocalDraft(ready.pendingDraft.serverRev, ready.serverDraft?.rev ?? 0)
      : null;

  const header = (
    <div>
      <h1 style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)", margin: 0 }}>
        {form.origin ? t("systems.form.crumbNext", { n: form.version }) : t("systems.form.crumbNew")}
      </h1>
      {form.origin ? (
        <p style={{ fontSize: 14, color: "var(--ink-muted)", margin: "4px 0 0" }}>
          {t("systems.form.copiedFrom", { v: form.origin.version, sha: form.origin.sha256.slice(0, 12) })}
        </p>
      ) : null}
      {ready?.order ? (
        // Modo `order` (D-515): de qué orden es el borrador y sobre qué base efectiva.
        <p style={{ fontSize: 13, lineHeight: 1.5, color: "var(--ink-primary)", margin: "8px 0 0", maxWidth: 820 }}>
          {t("systems.changes.orderDraft.banner", { id: ready.order.crId, v: ready.order.effectiveBase })}
        </p>
      ) : null}
    </div>
  );

  // Stepper de 16 pasos [C-8]: cada paso es una tarjeta, salvo el 2 (misión e interesados) y el 5
  // (modos y transiciones, más escenarios; fase 23), que apilan dos con 20 px de hueco. El paso 16 (revisión) ya ha salido arriba. El 7 (arquitectura
  // funcional y lógica) monta el diagrama y la matriz editables de `FormArchitectureSection`; el 13
  // (trazabilidad, fase 24) la matriz editable de `FormRelationsSection`; el 14 (gestión, fase 25) los
  // paquetes de trabajo, las medidas y el origen de variante de `FormManagementSection`; el 15 (ciclo de vida y
  // acuerdos, fase 26) las siete secciones de `FormLifecycleSection`.
  const card = (node: ReactNode) => <SysCard>{node}</SysCard>;
  let cards: ReactNode = null;
  switch (step) {
    case 1:
      // En `draft-new` el nombre de registro es fijo: el borrador del servidor se guarda con él.
      cards = card(<FormTreeSection {...sectionProps} isNew={form.origin === null && mode.kind !== "draft-new"} />);
      break;
    case 2:
      cards = (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {card(<FormMissionSection {...sectionProps} />)}
          {card(<FormStakeholdersSection {...sectionProps} />)}
        </div>
      );
      break;
    case 3:
      cards = card(<FormNeedsSection {...sectionProps} />);
      break;
    case 4:
      cards = card(<FormMoesSection {...sectionProps} />);
      break;
    case 5:
      // Fase 23: modos y transiciones encima de los escenarios, que los recorren como hitos.
      cards = (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {card(<FormModesSection {...sectionProps} />)}
          {card(<FormScenariosSection {...sectionProps} />)}
        </div>
      );
      break;
    case 6:
      // 24-17: «Importar ReqIF» encima de los requisitos, sólo con destino de borrador del servidor (la
      // importación compara contra él y escribe en él). No en `order`: escribiría el borrador de la base.
      cards =
        target !== null && !isOrder ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div className="flex flex-wrap items-center justify-between" style={{ gap: 12 }}>
              <p style={{ fontSize: 13, lineHeight: 1.5, color: "var(--ink-muted)", margin: 0, maxWidth: 720 }}>
                {t("systems.reqifImport.actionHelp")}
              </p>
              <SysButton variant="secondary" size="compact" disabled={draftSaving} onClick={() => setReqifOpen(true)}>
                {t("systems.reqifImport.action")}
              </SysButton>
            </div>
            {card(<FormRequirementsSection {...sectionProps} />)}
          </div>
        ) : (
          card(<FormRequirementsSection {...sectionProps} />)
        );
      break;
    case 7:
      cards = card(<FormArchitectureSection {...sectionProps} />);
      break;
    case 8:
      cards = card(<FormInterfacesSection {...sectionProps} />);
      break;
    case 9:
      cards = card(<FormBudgetsSection {...sectionProps} />);
      break;
    case 10:
      cards = card(<FormVerificationsSection {...sectionProps} />);
      break;
    case 11:
      cards = card(<FormValidationsSection {...sectionProps} />);
      break;
    case 12:
      cards = card(<FormDecisionsSection {...sectionProps} />);
      break;
    case 13:
      // Fase 24: «Trazabilidad», relaciones tipadas explícitas con la matriz editable (24-15) y, debajo, los
      // contratos de los hooks con la propuesta del análisis del servidor (24-16, D-487/D-488).
      cards = (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {card(<FormRelationsSection {...sectionProps} />)}
          {card(<FormHookContractsSection {...sectionProps} />)}
        </div>
      );
      break;
    case MANAGEMENT_STEP:
      // Fase 25 (25-20; D-512, D-513, D-517): «Gestión», las definiciones de paquetes, medidas y origen de
      // variante; sus estados y aprobaciones se registran en Gestión técnica.
      cards = card(<FormManagementSection {...sectionProps} />);
      break;
    case LIFECYCLE_STEP:
      // Fase 26 (26-13; D-536..D-544): «Ciclo de vida y acuerdos», las plantillas. Los hechos físicos, los cierres
      // y los dictámenes los registra una persona en la pestaña del mismo nombre de una baseline publicada.
      cards = card(<FormLifecycleSection {...sectionProps} />);
      break;
  }

  return (
    <>
      <AuthoringFrame
        crumb={{ system: form.origin ? form.general.nombre || form.registryName : null, version: form.version }}
        steps={steps}
        activeStep={step}
        onSelectStep={pending ? () => undefined : setStep}
        header={header}
      >
        {pending && ready?.pendingDraft && reconciled?.status === "stale" ? (
          // FE-CR-01, D-464: el borrador local parte de otra revisión que la del servidor. Nunca un
          // «Continuar» liso: abrir el del servidor o seguir con los cambios locales sobre su revisión
          // antigua (guardar sólo podrá dar el 409, nunca pisar el más nuevo).
          <div role="alert">
            <Notice tone="warn">
              <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
                <span>
                  {t("systems.form.draftSync.localStale", {
                    from: ready.pendingDraft.serverRev === null ? "—" : String(ready.pendingDraft.serverRev),
                    to: String(ready.serverDraft?.rev ?? 0),
                  })}
                </span>
                <SysButton
                  variant="primary"
                  size="compact"
                  onClick={() => {
                    removeDraft(key);
                    setState((s) => (s.phase === "ready" ? { ...s, pendingDraft: null } : s));
                  }}
                >
                  {t("systems.form.draftSync.openServer")}
                </SysButton>
                <SysButton
                  variant="secondary"
                  size="compact"
                  onClick={() => {
                    const keptRev = reconciled.baseRev;
                    setState((s) =>
                      s.phase === "ready" && s.pendingDraft
                        ? { ...s, form: s.pendingDraft.form, baseRev: keptRev, pendingDraft: null }
                        : s,
                    );
                  }}
                >
                  {t("systems.form.draftSync.keepLocal")}
                </SysButton>
              </span>
            </Notice>
          </div>
        ) : pending && ready?.pendingDraft ? (
          <Notice tone="info">
            <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
              <span>{t("systems.form.draftFound")}</span>
              <SysButton variant="ghost" size="compact" onClick={onExit}>
                {t("systems.form.back")}
              </SysButton>
              <SysButton
                variant="primary"
                size="compact"
                onClick={() => {
                  // Modo `new`: sin borrador del servidor, `baseRev` sigue en `null`. Con borrador del
                  // servidor (estado `same`), la revisión reconciliada.
                  const sameRev = reconciled ? reconciled.baseRev : null;
                  setState((s) =>
                    s.phase === "ready" && s.pendingDraft
                      ? { ...s, form: s.pendingDraft.form, baseRev: sameRev ?? s.baseRev, pendingDraft: null }
                      : s,
                  );
                }}
              >
                {t("systems.form.draftContinue")}
              </SysButton>
              <SysButton
                variant="secondary"
                size="compact"
                onClick={() => {
                  removeDraft(key);
                  setState((s) => (s.phase === "ready" ? { ...s, pendingDraft: null } : s));
                }}
              >
                {t("systems.form.draftRestart")}
              </SysButton>
            </span>
          </Notice>
        ) : (
          <>
            {ready?.migratedFrom ? (
              <Notice tone="info">
                {t("systems.form.migrated20", { v: ready.migratedFrom.v, from: ready.migratedFrom.from })}
              </Notice>
            ) : null}
            {ready?.implicitPortsFrom ? (
              <Notice tone="info">{t("systems.form.implicitPorts20", { v: ready.implicitPortsFrom })}</Notice>
            ) : null}
            {ready?.draftNotFound ? <Notice tone="info">{t("systems.form.draftSync.notFound")}</Notice> : null}
            {ready?.order ? (
              // Carril de la orden (D-515): avisos de borrador aún sin crear, de rebase pendiente y de contraste.
              <>
                {ready.serverDraft === null ? (
                  <Notice tone="info">
                    {t("systems.changes.orderDraft.notFound", { id: ready.order.crId, v: ready.order.effectiveBase })}
                  </Notice>
                ) : null}
                {ready.order.draftBase !== null && ready.order.draftBase !== ready.order.effectiveBase ? (
                  <div role="alert">
                    <Notice tone="warn">
                      {t("systems.changes.orderDraft.otherBase", {
                        from: ready.order.draftBase,
                        to: ready.order.effectiveBase,
                      })}
                    </Notice>
                  </div>
                ) : null}
                {contrastStale ? <Notice tone="warn">{t("systems.changes.orderDraft.contrastStale")}</Notice> : null}
              </>
            ) : null}
            {ready?.serverDraft && ready.serverDraft.preparadoPor.length > 0 ? (
              <Notice tone="info">
                {t("systems.form.draftSync.preparedBy", { autor: ready.serverDraft.preparadoPor.join(", ") })}
              </Notice>
            ) : null}
            {draftConflict ? (
              <div role="alert">
                <Notice tone="warn">
                  <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
                    <span>{t("systems.form.draftSync.conflict")}</span>
                    <SysButton variant="secondary" size="compact" onClick={reload}>
                      {t("systems.form.draftSync.reload")}
                    </SysButton>
                  </span>
                </Notice>
              </div>
            ) : null}
            {cards}
            <div
              className="flex items-center justify-between"
              style={{
                position: "sticky",
                bottom: 0,
                gap: 8,
                padding: "12px 0",
                background: "var(--surface-0)",
                borderTop: "1px solid var(--sys-divider)",
              }}
            >
              <SysButton variant="secondary" onClick={requestExit}>
                {t("systems.form.back")}
              </SysButton>
              <div className="flex flex-wrap items-center justify-end" style={{ gap: 8 }}>
                {target !== null && ready?.serverDraft ? (
                  <SysButton variant="ghost" disabled={draftSaving} onClick={() => setServerDiscardOpen(true)}>
                    {t("systems.form.draftSync.discard")}
                  </SysButton>
                ) : null}
                {target !== null ? (
                  <SysButton variant="secondary" loading={draftSaving} onClick={() => void saveServerDraft()}>
                    {draftSaving ? t("systems.form.draftSync.saving") : t("systems.form.draftSync.save")}
                  </SysButton>
                ) : null}
                <SysButton variant="primary" onClick={saveAndReview}>
                  {t("systems.form.saveReview")}
                </SysButton>
              </div>
            </div>
          </>
        )}
      </AuthoringFrame>
      {discardDialog}
      {serverDiscardDialog}
      {reqifOpen && target !== null && !isOrder ? (
        <ReqifImportDialog
          open
          name={target.name}
          baseVersion={target.baseVersion}
          // Sin borrador en `draft-new` el servidor responde 404 `borrador_inexistente`: hay que guardarlo antes.
          hasUnsavedChanges={dirty || (target.baseVersion === null && !ready?.serverDraft)}
          savingDraft={draftSaving}
          onSaveDraft={() => void saveServerDraft()}
          onApplied={() => {
            setReqifOpen(false);
            reload();
          }}
          onClose={() => setReqifOpen(false)}
          localRequirementText={(id) => form.requirements.find((r) => r.values.id === id)?.values.texto ?? null}
        />
      ) : null}
    </>
  );
}

