// Modelo puro del formulario de autoría de sistemas (fase 17, 17-11; D-333, D-334, D-335).
//
// Sólo `import type` de `./systemsTypes`: sin React, sin red y sin alias `@/`, para que
// `scripts/check-systems-form.sh` lo compile aislado junto a su arnés.
//
// Regla de preservación (D-334, T-17-39): cada fila guarda la fila original del spec copiado y
// `specFromForm` la reconstruye como `{...original, ...editados}`. Todo lo que el formulario no edita
// (owner, base_cfg y huella de la hoja, rationale, el resto de `source`, regla y unidades de las
// asignaciones, metadatos, QoIs de sistema, hooks, política de márgenes, riesgos…) viaja intacto. Un
// campo editado vacío no añade una clave que el original no tenía, de modo que copiar una baseline y
// volver a serializarla sin tocar nada da el mismo JSON canónico. Cambiar el tipo de hoja descarta
// `base_cfg` y `huella` (son del modelo anterior).
//
// Los valores de los controles son cadenas (también los números) y booleanos. Las cadenas numéricas
// opcionales vacías salen como `null`; los números obligatorios vacíos o no finitos salen como `null`
// para que el servidor los rechace con su propio hallazgo (la validación del cliente es sólo de forma).
//
// `campo` del servidor es texto opaco (docstring de `routers/systems.py`): `locateField` lo lleva a
// un control cuando encaja con los formatos conocidos (índices `requirements.1.source` o ids
// `requirements[REQ-A].parent_id`) y si no devuelve `null`.
//
// Esquema 1.1 (fase 19, SYS-40): necesidades, casos de verificación, decisiones y los campos de gestión
// de un requisito. Un formulario conserva la versión de la spec que carga; los campos y secciones 1.1
// sólo se escriben si no es 1.0.
//
// Esquema 2.0 (fase 20, SYS-44..47, D-411, D-412, D-415): misión (un bloque único, opcional),
// interesados, medidas de efectividad, escenarios ConOps y casos de validación, más `stakeholder_ids`
// y `owner` de una necesidad y `moe_ids` de un requisito. Sólo se escriben en un formulario 2.0: el
// esquema 1.1 rechaza cualquier clave 2.0. Toda publicación nueva sale en 2.0 (`PUBLISH_VERSION`), así
// que un sistema nuevo nace en 2.0 y un borrador guardado de una 1.0 se lee como 2.0. El stepper tiene
// 12 pasos (§S2′ de 20-UI-SPEC; 13 desde la fase 21). Las secciones de las fases 22–26 (`modes`,
// `relations`…) y los campos que no se editan (`mode_ids` de un escenario o de una función, `doi` o
// `pagina` de una fuente) viajan intactos por `specExtras` y por la fila original. Las listas de textos
// (objetivos, pasos…) descartan los ítems en blanco al serializar.
//
// Arquitectura funcional y lógica (fase 21, 21-10; SYS-48, SYS-49, SYS-50, D-434..D-438): el paso 7
// edita `functions` (con sus `entradas`/`salidas`, que se copian objeto a objeto), `logical_elements` y
// `allocations_arch`, y un requisito gana `function_ids`. El stepper pasa a 13 pasos (interfaces..
// decisiones en 8..12, revisión en 13) y el borrador a `schema: 4` (`draftV3toV4` saca las tres
// secciones de `specExtras`). `mode_ids` de una función (fase 23) no se edita: viaja en la fila original.
//
// Puertos, hojas sin modelo e integración (fase 22, 22-12; SYS-52..SYS-55, D-448): `ports` e
// `integration_steps` van con las interfaces en el paso 8 (una interfaz gana `from_port`, `to_port` y
// `flujo`; `flujo` `""` = sin declarar, sale `null` y nunca se inventa) y `external_components` con el
// árbol en el paso 1. El stepper sigue en 13 pasos y el borrador pasa a `schema: 5` (`draftV4toV5` saca
// las tres secciones de `specExtras`). `pagina` y `tabla` de una fuente salen siempre como entero o
// `null` (`qse_core.provenance.ParamSource`); `figura`, entero o texto.
//
// Comportamiento por modos y estados (fase 23, 23-07; SYS-56, D-465..D-472): `modes` y
// `mode_transitions` van con los escenarios en el paso 5 (el stepper sigue en 13 pasos) y un requisito,
// un escenario y una función ganan `mode_ids`. Los `mode_ids` de un escenario son hitos ORDENADOS que
// pueden repetirse (`[M-NOM, M-ESP, M-NOM]`): sólo se quitan los ítems en blanco, nunca se ordenan ni se
// deduplican (D-466, D-467). El punto de operación de un modo son pares `{clave, valor, numerico}` (un
// número vacío o no finito sale `null` para que el servidor lo rechace) y sus magnitudes, filas como las
// de una hoja sin modelo. El borrador pasa a `schema: 6` (`draftV5toV6` saca las dos secciones de
// `specExtras` y deja intactas las de las fases 24–26).
//
// Trazabilidad tipada (fase 24, 24-15; SYS-60, SYS-61, D-482..D-484, D-488): `relations` (las relaciones
// EXPLÍCITAS; las implícitas las deriva el servidor al leer y nunca se escriben) y `hook_contracts` (con
// sus señales `inputs`/`outputs` como subfilas) van en un paso propio, «Trazabilidad» (13), antes de la
// revisión, que pasa al 14. Una sección de extremo (`source_section`, `target_section`) o un `node_id` /
// `unidad` de una señal vacíos no salen como `""`: se omiten (o quedan `null` si el original traía
// `null`). Una fila sin id, tipo o extremo se conserva y sale tal cual: el borrador puede estar incompleto
// y el servidor la juzga (A14). El borrador pasa a `schema: 7` (`draftV6toV7` saca las dos secciones de
// `specExtras`); las secciones de las fases 25–26 (`variants`, `lifecycle`…) siguen viajando en
// `specExtras`.
//
// Gestión técnica (fase 25, 25-20; SYS-65..SYS-67, D-506..D-509, D-512, D-513, D-517): un paso propio,
// «Gestión» (14), antes de la revisión, que pasa al 15. Edita los paquetes de trabajo (`work_packages`,
// D-512: nombre, responsable, entrega, nodos del árbol y padre opcional; el `estado` NO se edita, viaja en
// la fila original y lo gobierna el registro humano), las medidas MoE/KPP/TPM (`measures`, D-513) y el
// origen de una variante (`variants`, D-517: una sola entrada con el `baseline_ref` «nombre@versión» de
// otro sistema; sin origen la baseline no es una variante). Una decisión 2.0 gana sus criterios con unidad
// y peso, sus alternativas con datos por criterio (valor, unidad, tipo medido/estimado/desconocido, nota) y
// elementos afectados, la elegida, el criterio determinante, el dato pendiente y la decisión sustituida
// (D-506..D-509; el editor es de 25-21). Las claves de quasar.6 vacías (`entrega`, `sustituye`,
// `criterio_determinante`, `dato_pendiente`, `datos`, `ref_ids` de una alternativa) nunca salen, tampoco en
// una fila nueva, para que la ida y vuelta dé los mismos bytes canónicos. El borrador pasa a `schema: 8`
// (`draftV7toV8` saca las tres secciones de `specExtras`); `review_items` y `change_requests` siguen
// viajando en `specExtras` tal cual.
//
// Ciclo de vida y acuerdos (fase 26, 26-13; SYS-69..SYS-73, D-536..D-544, D-550): un paso propio, el 15, antes
// de la revisión, que pasa al 16. Edita las etapas y los gates con sus criterios (`lifecycle`), la ficha
// as-built que se prepara (`as_built`), los puntos de entrega, las incidencias, las tareas de mantenimiento y
// de retiro y las especificaciones a proveedor; un paso de integración gana `evidencia_esperada`. Son
// plantillas: el `estado` de cada fila, las desviaciones, la matriz de cumplimiento, el hash de la baseline y
// los datos de una unidad (serie, lote, fecha) NO se editan, viajan en la fila original y los gobiernan los
// registros firmados. `lifecycle` y `as_built` son objetos: una fila única o `null`, como la misión. Un criterio
// sin control automático lleva `regla: null`, nunca `""`. `obligatorio: true`, `owner` sin valor y
// `evidencia_esperada` vacía no se escriben, igual que no los vuelca el servidor, salvo que el original los
// trajera: publicar bajo una orden compara byte a byte. El borrador pasa a `schema: 9` (`draftV8toV9`).

import type {
  DecisionJson,
  DiffSectionName,
  Finding,
  FunctionFlowJson,
  HookContractJson,
  HookIndeterminate,
  HookIoEntry,
  HookSignal,
  NeedJson,
  SystemDiff,
  SystemSpecJson,
  ValidationCaseJson,
  VerificationJson,
} from "./systemsTypes";

// ── Tipos ────────────────────────────────────────────────────────────────────

/**
 * Paso de la revisión: el último (16 en 2.0 desde la fase 26; 15 desde la fase 25; 14 desde la fase 24; 13
 * desde la fase 21; 12 en §S2′).
 */
export const REVIEW_STEP = 16 as const;

/** Paso «Trazabilidad» (fase 24): relaciones tipadas explícitas y contratos de los hooks. */
export const TRACEABILITY_STEP = 13 as const;

/** Paso «Gestión» (fase 25, 25-20; D-512, D-513, D-517): paquetes de trabajo, medidas y origen de variante. */
export const MANAGEMENT_STEP = 14 as const;

/** Paso «Ciclo de vida y acuerdos» (fase 26, 26-13; D-536..D-544): gates, as-built, operación y proveedores. */
export const LIFECYCLE_STEP = 15 as const;

/** Pasos de la vista 1.1 (fase 19); sólo se conserva el tipo. */
export type FormStep11 = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type FormStep20 = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16;
export const FORM_STEPS: readonly FormStep20[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
export type FormSection11 =
  | "general"
  | "tree"
  | "needs"
  | "requirements"
  | "interfaces"
  | "budgets"
  | "verifications"
  | "decisions";

export type FormSection20 =
  | FormSection11
  | "mission"
  | "stakeholders"
  | "moes"
  | "scenarios"
  | "validations"
  // Fase 21: arquitectura funcional y lógica (paso 7).
  | "functions"
  | "logical_elements"
  | "allocations_arch"
  // Fase 22: hojas sin modelo (paso 1), puertos e integración (paso 8).
  | "ports"
  | "external_components"
  | "integration_steps"
  // Fase 23: modos y transiciones (paso 5, con los escenarios).
  | "modes"
  | "mode_transitions"
  // Fase 24: relaciones tipadas explícitas y contratos de los hooks (paso 13, «Trazabilidad»).
  | "relations"
  | "hook_contracts"
  // Fase 25: paquetes de trabajo, medidas y origen de variante (paso 14, «Gestión»).
  | "work_packages"
  | "measures"
  | "variants"
  // Fase 26: ciclo de vida, as-built, operación y proveedores (paso 15).
  | "lifecycle"
  | "as_built"
  | "delivery_items"
  | "incidents"
  | "maintenance_tasks"
  | "disposal_tasks"
  | "supplier_specs";

export type FormStep = FormStep20;
export type FormSection = FormSection20;

/**
 * Paso del stepper de cada sección: General va con el árbol en el paso 1, la misión con los
 * interesados en el 2 (2a/2b) y las tres secciones de la arquitectura juntas en el 7.
 */
export const SECTION_STEP: Record<FormSection, FormStep> = {
  general: 1,
  tree: 1,
  external_components: 1,
  mission: 2,
  stakeholders: 2,
  needs: 3,
  moes: 4,
  scenarios: 5,
  modes: 5,
  mode_transitions: 5,
  requirements: 6,
  functions: 7,
  logical_elements: 7,
  allocations_arch: 7,
  interfaces: 8,
  ports: 8,
  integration_steps: 8,
  budgets: 9,
  verifications: 10,
  validations: 11,
  decisions: 12,
  relations: 13,
  hook_contracts: 13,
  work_packages: 14,
  measures: 14,
  variants: 14,
  lifecycle: 15,
  as_built: 15,
  delivery_items: 15,
  incidents: 15,
  maintenance_tasks: 15,
  disposal_tasks: 15,
  supplier_specs: 15,
};

export interface FormRow<T> {
  /** Clave estable de la fila (no es el id del spec, que el usuario puede cambiar). */
  key: string;
  /** Fila original del spec copiado; `null` en filas nuevas. */
  original: Record<string, unknown> | null;
  values: T;
}

export interface TreeValues {
  id: string;
  nombre: string;
  nivel: string;
  parent_id: string;
  trl: string;
  /** `""` sin hoja, `domain_model`, `phy_model` u otro `kind` opaco que se conserva tal cual. */
  leafKind: string;
  /** `ref` («nombre@versión») de un `domain_model` o `model_id` de un `phy_model`. */
  leafRef: string;
}

export interface NeedValues {
  id: string;
  texto: string;
  stakeholder: string;
  rationale: string;
  /** `""` sin estado (cuenta como propuesto). */
  estado: string;
  prioridad: string;
  cita: string;
  /** 2.0: ids de `stakeholders`. */
  stakeholder_ids: string[];
  /** 2.0: responsable; `""` sale como `null`. */
  owner: string;
}

export interface RequirementValues {
  id: string;
  texto: string;
  parent_id: string;
  allocated_to: string[];
  tipo: string;
  /** `""` sin método (sólo en 1.1). */
  metodo: string;
  hasQuantity: boolean;
  qoi: string;
  output_path: string;
  op: string;
  value: string;
  unit: string;
  tol: string;
  cita: string;
  kpp: boolean;
  threshold: string;
  objective: string;
  need_ids: string[];
  estado: string;
  prioridad: string;
  estabilidad: string;
  owner: string;
  /** 2.0: ids de `moes`. */
  moe_ids: string[];
  /** 2.0 (fase 21, D-434): ids de `functions`. */
  function_ids: string[];
  /** 2.0 (fase 23, D-469): ids de `modes`; vacío = aplica en todos los modos. */
  mode_ids: string[];
}

export interface VariableValues {
  nombre: string;
  from_output: string;
  to_input: string;
  unit: string;
  tol: string;
}

export interface InterfaceValues {
  id: string;
  nombre: string;
  descripcion: string;
  from_node: string;
  to_node: string;
  variables: FormRow<VariableValues>[];
  /** 2.0, fase 22: puertos de los dos extremos (`""` sale como `null`). */
  from_port: string;
  to_port: string;
  /** 2.0, fase 22: tipo de flujo; `""` = sin declarar (D-448), sale como `null`. */
  flujo: string;
}

/** Puerto de un nodo (2.0, fase 22). */
export interface PortValues {
  id: string;
  node_id: string;
  nombre: string;
  /** `entrada`, `salida` o `bidireccional`. */
  direccion: string;
  /** `""` = sin declarar (sale como `null`, D-448). */
  flujo: string;
  /** `""` sale como `null`. */
  unidad: string;
  descripcion: string;
}

/**
 * Campos de `ParamSource` que edita el formulario en una hoja sin modelo. Son cadenas de control:
 * `pagina` y `tabla` salen como entero o `null`; `figura`, como entero o texto.
 */
export interface ExternalSourceValues {
  cita: string;
  attachment_id: string;
  research_file: string;
  pagina: string;
  tabla: string;
  figura: string;
}

/** Magnitud con unidad de una hoja sin modelo (`NamedQuantity`), con su procedencia. */
export interface ExternalMagnitudeValues extends ExternalSourceValues {
  nombre: string;
  valor: string;
  unidad: string;
  descripcion: string;
}

/** Escalar sin unidad de una hoja sin modelo (una entrada de `parametros`). */
export interface ExternalParamEntry {
  clave: string;
  valor: string | number | boolean | null;
}

/** Hoja sin modelo: COTS, caja negra o actor externo (2.0, fase 22). Su `source` va aplanado. */
export interface ExternalComponentValues extends ExternalSourceValues {
  id: string;
  node_id: string;
  /** `cots`, `black_box` o `external_actor`. */
  kind: string;
  referencia: string;
  proveedor: string;
  parametros: ExternalParamEntry[];
  magnitudes: FormRow<ExternalMagnitudeValues>[];
  descripcion: string;
}

/** Paso de la secuencia de integración (2.0, fase 22). */
export interface IntegrationStepValues {
  id: string;
  nombre: string;
  node_ids: string[];
  interface_ids: string[];
  predecesor_ids: string[];
  descripcion: string;
  /** Sin él, `planificada`. */
  estado: string;
  /** Lo que hay que registrar al ejecutar el paso (fase 26, D-550); vacía no sale. */
  evidencia_esperada: string;
}

export type PortRow = FormRow<PortValues>;
export type ExternalMagnitudeRow = FormRow<ExternalMagnitudeValues>;
export type ExternalComponentRow = FormRow<ExternalComponentValues>;
export type IntegrationStepRow = FormRow<IntegrationStepValues>;

export interface AllocationValues {
  node_id: string;
  valor: string;
}

export interface BudgetValues {
  id: string;
  parametro: string;
  unit: string;
  total: string;
  contingencia_pct: string;
  asignaciones: FormRow<AllocationValues>[];
}

export interface VerificationValues {
  id: string;
  requirement_ids: string[];
  metodo: string;
  descripcion: string;
  estado: string;
  owner: string;
}

export interface DecisionValues {
  id: string;
  titulo: string;
  texto: string;
  rationale: string;
  estado: string;
  /** `AAAA-MM-DD` o `""`. */
  fecha: string;
  ref_ids: string[];
  // 2.0 (fases 20 y 25, quasar.6; D-506..D-509). Sólo se escriben en un formulario 2.0.
  /** Criterios con unidad y peso (D-506). */
  criterios: DecisionCriterionRow[];
  /** Alternativas con sus datos por criterio y los elementos a los que afectan (D-507, D-508). */
  alternativas: DecisionAlternativeRow[];
  /** Id de la alternativa elegida; `""` sin elegir. */
  elegida: string;
  /** Criterio que decidió (`criterio_determinante`); `""` no sale. */
  criterioDeterminante: string;
  /** Por qué se decide sin un dato que falta (`dato_pendiente`, D-507); `""` no sale. */
  datoPendiente: string;
  /** Decisión a la que ésta sustituye (`sustituye`, D-509); `""` no sale. */
  sustituye: string;
}

/** Criterio de una decisión (`DecisionCriterion`). `peso` es texto de control: número o vacío. */
export interface DecisionCriterionValues {
  id: string;
  nombre: string;
  descripcion: string;
  peso: string;
  /** `""` sale como `null` sólo si el original lo traía; si no, no aparece. */
  unidad: string;
}

/**
 * Dato de una alternativa para un criterio (`DecisionDatum`, D-507). `valor` es texto de control; con
 * `tipo` `desconocido` puede quedar vacío. La procedencia (`source`) viaja en la fila original.
 */
export interface DecisionDatumValues {
  criterio_id: string;
  valor: string;
  unidad: string;
  /** `medido`, `estimado` o `desconocido`. */
  tipo: string;
  nota: string;
}

/**
 * Alternativa de una decisión (`DecisionAlternative`). `valoraciones` (la forma heredada de quasar.5) y
 * `source` no se editan: viajan en la fila original.
 */
export interface DecisionAlternativeValues {
  id: string;
  nombre: string;
  descripcion: string;
  datos: DecisionDatumRow[];
  /** Elementos del spec a los que afecta (`ref_ids`, D-508). */
  refIds: string[];
}

export type DecisionCriterionRow = FormRow<DecisionCriterionValues>;
export type DecisionDatumRow = FormRow<DecisionDatumValues>;
export type DecisionAlternativeRow = FormRow<DecisionAlternativeValues>;

/**
 * Paquete de trabajo (`WorkPackage`, D-512). El `estado` no está: no se edita en el formulario (lo
 * gobierna el registro de eventos humano, 25-12/25-13) y viaja intacto en la fila original.
 */
export interface WorkPackageValues {
  id: string;
  nombre: string;
  /** `""` sale como `null` sólo si el original lo traía. */
  owner: string;
  /** Lo que el paquete entrega (quasar.6); `""` no sale. Un paquete activo sin entrega no se publica. */
  entrega: string;
  /** Nodos del árbol de producto que cubre (varios). */
  node_ids: string[];
  /** Paquete padre; `""` = raíz. */
  parent_id: string;
  descripcion: string;
}

/** Medida que se sigue entre baselines (`SystemMeasure`, D-513): MoE, KPP o TPM. */
export interface MeasureValues {
  id: string;
  nombre: string;
  /** `moe`, `kpp` o `tpm`. */
  clase: string;
  qoi: string;
  /** `>=`, `<=` o `==`; `""` sin operador. */
  op: string;
  unidad: string;
  umbral: string;
  objetivo: string;
  /** MoE (clase `moe`) o requisito/MoE (`kpp`, `tpm`) al que se refiere. */
  ref_id: string;
  descripcion: string;
}

/**
 * Entrada de `variants` (`SystemVariant`, D-517). La autoría declara UN origen: `baseline_ref`
 * «nombre@versión» de otro sistema. `base_variant_id`, `parametros`, `cambios` y `estado` no se editan:
 * viajan en la fila original. Un spec con varias entradas o sin `baseline_ref` se conserva tal cual y lo
 * juzga el servidor (`variante_origen_multiple`, `variante_origen_invalido`).
 */
export interface VariantOriginValues {
  id: string;
  nombre: string;
  descripcion: string;
  /** «nombre@versión»; `""` = sin origen. */
  baseline_ref: string;
}

export type WorkPackageRow = FormRow<WorkPackageValues>;
export type MeasureRow = FormRow<MeasureValues>;
export type VariantOriginRow = FormRow<VariantOriginValues>;

/** Criterio de un gate (`LifecycleCriterion`, D-537). */
export interface LifecycleCriterionValues {
  id: string;
  /** `entrada` o `salida` (por defecto). */
  momento: string;
  texto: string;
  /** Control automático que lo juzga; `""` = lo confirma una persona con evidencia (sale `null`). */
  regla: string;
  /** `bloquea` (por defecto) o `avisa`. */
  efecto: string;
}

/** Gate configurado (`LifecycleGateRule`, D-536). Los seis de la plantilla conservan su id y su orden. */
export interface LifecycleGateValues {
  id: string;
  nombre: string;
  /** Gate por defecto del que sale (`G1`–`G6`); `""` en uno añadido (sale `null`). */
  plantilla: string;
  /** Se guarda y se valida; ningún gate lo aplica todavía. */
  margen_pct: string;
  criterios: FormRow<LifecycleCriterionValues>[];
}

/** Etapa del ciclo de vida (`LifecycleStage`); el orden de la lista es el de las etapas. */
export interface LifecycleStageValues {
  id: string;
  nombre: string;
  descripcion: string;
  gate_ids: string[];
}

/** `lifecycle`: un bloque único. Sin gates declarados valen los seis por defecto. */
export interface LifecycleValues {
  etapas: FormRow<LifecycleStageValues>[];
  gates: FormRow<LifecycleGateValues>[];
}

/** Unidad prevista en la ficha as-built. Serie, lote y fecha no se editan: los da el registro de la unidad. */
export interface AsBuiltComponentValues {
  id: string;
  node_id: string;
  descripcion: string;
  /** Magnitudes previstas, con las que se comparará lo que se mida. */
  magnitudes: FormRow<ExternalMagnitudeValues>[];
}

/**
 * `as_built`: la ficha que se prepara, un bloque único. Las `desviaciones` y `baseline_sha256` no se editan y
 * viajan en la fila original; el hash se anula si cambia `baseline_ref`, porque era el de la otra baseline.
 */
export interface AsBuiltValues {
  /** «nombre@versión» de la baseline aprobada que autoriza la unidad. */
  baseline_ref: string;
  notas: string;
  componentes: FormRow<AsBuiltComponentValues>[];
}

/** Punto de la lista de entrega (`DeliveryCheckItem`, D-542), sin su `estado`. */
export interface DeliveryItemValues {
  id: string;
  titulo: string;
  /** `true` por defecto: sólo `false` se escribe en la spec. */
  obligatorio: boolean;
  /** Responsable; `""` = sin asignar, y la clave no sale (nunca `owner: ""`). */
  owner: string;
  ref_ids: string[];
  descripcion: string;
}

/** Incidencia de operación (`OperationalIncident`, D-543), sin su `fecha` ni su `estado`. */
export interface IncidentValues {
  id: string;
  titulo: string;
  descripcion: string;
  /** `""` = sin clasificar. */
  severidad: string;
  mode_ids: string[];
  requirement_ids: string[];
  ref_ids: string[];
}

/** Tarea de mantenimiento (`MaintenanceTask`, D-543), sin su `estado`. */
export interface MaintenanceTaskValues {
  id: string;
  nombre: string;
  node_ids: string[];
  intervalo: string;
  descripcion: string;
}

/** Tarea de retiro (`DisposalTask`, D-543), sin su `estado`. */
export interface DisposalTaskValues {
  id: string;
  nombre: string;
  node_ids: string[];
  normativa: string;
  descripcion: string;
}

/** Especificación a proveedor (`SupplierSpec`, D-544), sin su matriz (`cumplimiento`) ni su `estado`. */
export interface SupplierSpecValues {
  id: string;
  proveedor: string;
  node_ids: string[];
  requirement_ids: string[];
  interface_ids: string[];
  descripcion: string;
}

export type LifecycleCriterionRow = FormRow<LifecycleCriterionValues>;
export type LifecycleGateRow = FormRow<LifecycleGateValues>;
export type LifecycleStageRow = FormRow<LifecycleStageValues>;
export type AsBuiltComponentRow = FormRow<AsBuiltComponentValues>;
export type DeliveryItemRow = FormRow<DeliveryItemValues>;
export type IncidentRow = FormRow<IncidentValues>;
export type MaintenanceTaskRow = FormRow<MaintenanceTaskValues>;
export type DisposalTaskRow = FormRow<DisposalTaskValues>;
export type SupplierSpecRow = FormRow<SupplierSpecValues>;

/** Misión (2.0): un bloque único. Todo vacío = sin misión (se publica sin ella y G1 avisa). */
export interface MissionValues {
  problema: string;
  limites: string;
  objetivos: string[];
  supuestos: string[];
  restricciones: string[];
  /** `cita` de la fuente (obligatoria si la misión tiene contenido, salvo otra fuente preservada). */
  cita: string;
}

export interface StakeholderValues {
  id: string;
  nombre: string;
  rol: string;
  intereses: string[];
  prioridad: string;
  /** `activo` o `retirado`. */
  estado: string;
  cita: string;
}

export interface MoeValues {
  id: string;
  nombre: string;
  descripcion: string;
  /** QoI de sistema (`qois_sistema[].nombre`); `""` sale como `null`. */
  qoi: string;
  /** `>=`, `<=` o `==`. */
  op: string;
  unidad: string;
  umbral: string;
  objetivo: string;
  tol: string;
  need_ids: string[];
  estado: string;
  cita: string;
}

export interface ScenarioValues {
  id: string;
  nombre: string;
  descripcion: string;
  actor_ids: string[];
  /** Ordenados: el orden es contenido. */
  pasos: string[];
  need_ids: string[];
  /** Fase 23 (D-466, D-467): hitos ordenados; se conservan el orden y las repeticiones. */
  mode_ids: string[];
  estado: string;
  cita: string;
}

/** Entrada del punto de operación de un modo (escalar sin unidad). */
export interface ModePointValues {
  clave: string;
  /** Texto del control. */
  valor: string;
  /** `true`: número (vacío o no finito sale `null`); `false`: texto tal cual. */
  numerico: boolean;
}

/** Modo de operación (2.0, fase 23; `SystemMode`). */
export interface ModeValues {
  id: string;
  nombre: string;
  descripcion: string;
  /** Exactamente un modo activo debe ser inicial (D-465; lo juzga el servidor). */
  inicial: boolean;
  /** `""` sin estado (sale como `null`). */
  estado: string;
  punto_operacion: FormRow<ModePointValues>[];
  /** Condiciones con unidad (`NamedQuantity`), con su procedencia. */
  magnitudes: FormRow<ExternalMagnitudeValues>[];
}

/** Transición entre modos (2.0, fase 23; `ModeTransition`). */
export interface TransitionValues {
  id: string;
  from_mode: string;
  to_mode: string;
  /** Disparador; vacío en una transición activa da `transicion_sin_disparador` en el servidor. */
  trigger: string;
  /** Condición en texto; no se evalúa. */
  guard: string;
  descripcion: string;
}

export type ModeRow = FormRow<ModeValues>;
export type TransitionRow = FormRow<TransitionValues>;

/**
 * Relación tipada EXPLÍCITA (2.0, fase 24; `TypedRelation`). Las secciones de extremo `""` = sin
 * declarar (no salen). Ningún campo es obligatorio en el cliente: el servidor juzga la fila (A14, D-488).
 */
export interface RelationValues {
  id: string;
  /** Uno de `RELATION_TYPES` (los cinco de D-483 primero); otro texto llega tal cual al servidor. */
  tipo: string;
  source_id: string;
  source_section: string;
  target_id: string;
  target_section: string;
  rationale: string;
}

/** Señal que un hook lee o escribe (`HookSignal`). `node_id` y `unidad` `""` = sin declarar. */
export interface HookSignalValues {
  /** `parametro`, `qoi`, `salida` o `derivado`. */
  tipo: string;
  ref: string;
  node_id: string;
  unidad: string;
  descripcion: string;
}

/** Contrato de un hook (`HookContract`): lo que declara leer y escribir. */
export interface HookContractValues {
  /** `allocation_src` o `integration_src`. */
  hook: string;
  inputs: FormRow<HookSignalValues>[];
  outputs: FormRow<HookSignalValues>[];
  descripcion: string;
}

export type RelationRow = FormRow<RelationValues>;
export type HookContractRow = FormRow<HookContractValues>;

export interface ValidationCaseValues {
  id: string;
  need_ids: string[];
  moe_ids: string[];
  scenario_ids: string[];
  /** `T`, `A`, `I` o `D`. */
  metodo: string;
  criterio: string;
  descripcion: string;
  estado: string;
  owner: string;
}

/**
 * Función del árbol de funciones (2.0, fase 21). `entradas` y `salidas` son copias de los objetos del
 * spec (`FunctionFlowJson`, con sus claves propias); el diagrama los edita en los dos extremos (D-437).
 */
export interface FunctionValues {
  id: string;
  nombre: string;
  descripcion: string;
  /** `""` = raíz (sale como `null`). */
  parent_id: string;
  entradas: FunctionFlowJson[];
  salidas: FunctionFlowJson[];
  /** `""` sin estado (sale como `null`). */
  estado: string;
  /** Fase 23 (D-471, D-472): vacío = hereda los modos del antecesor más cercano que los declare. */
  mode_ids: string[];
}

/** Elemento de la arquitectura lógica (2.0, fase 21). */
export interface LogicalElementValues {
  id: string;
  nombre: string;
  descripcion: string;
  parent_id: string;
  /** `""` sale como `null`. */
  owner: string;
  estado: string;
}

/** Asignación de arquitectura (función → elemento lógico o elemento lógico → nodo de producto). */
export interface ArchAllocationValues {
  id: string;
  source_id: string;
  /** `function` o `logical_element`. */
  source_kind: string;
  target_id: string;
  /** `logical_element` (desde una función) o `product_node` (desde un elemento lógico). */
  target_kind: string;
  rationale: string;
}

export interface FormOrigin {
  version: string;
  sha256: string;
  publishedAt: string | null;
}

export interface SystemForm {
  /** `name` de la publicación (componente del registro). */
  registryName: string;
  /** `version` de la publicación (semver); editable en la revisión. */
  version: string;
  /** Versión exacta copiada (D-334); `null` en un sistema nuevo. */
  origin: FormOrigin | null;
  /** `sys_schema_version` de la spec; `""` si no la declara (es 1.0). */
  sysSchemaVersion: string;
  general: { nombre: string; descripcion: string };
  tree: FormRow<TreeValues>[];
  needs: FormRow<NeedValues>[];
  requirements: FormRow<RequirementValues>[];
  interfaces: FormRow<InterfaceValues>[];
  budgets: FormRow<BudgetValues>[];
  verifications: FormRow<VerificationValues>[];
  decisions: FormRow<DecisionValues>[];
  // 2.0
  /** Misión (fila `MISSION_ROW`); `null` sin misión. */
  mission: FormRow<MissionValues> | null;
  stakeholders: FormRow<StakeholderValues>[];
  moes: FormRow<MoeValues>[];
  scenarios: FormRow<ScenarioValues>[];
  validations: FormRow<ValidationCaseValues>[];
  // 2.0, fase 21
  functions: FormRow<FunctionValues>[];
  logical_elements: FormRow<LogicalElementValues>[];
  allocations_arch: FormRow<ArchAllocationValues>[];
  // 2.0, fase 22
  ports: FormRow<PortValues>[];
  external_components: FormRow<ExternalComponentValues>[];
  integration_steps: FormRow<IntegrationStepValues>[];
  // 2.0, fase 23
  modes: FormRow<ModeValues>[];
  mode_transitions: FormRow<TransitionValues>[];
  // 2.0, fase 24
  /** Relaciones tipadas explícitas (`relations`). */
  relations: FormRow<RelationValues>[];
  /** Contratos de los hooks (`hook_contracts`). */
  hookContracts: FormRow<HookContractValues>[];
  // 2.0, fase 25
  /** Paquetes de trabajo (`work_packages`, D-512). */
  work_packages: WorkPackageRow[];
  /** Medidas MoE/KPP/TPM (`measures`, D-513). */
  measures: MeasureRow[];
  /** Entradas de `variants`: el origen de la variante (D-517), cero o una en un spec válido. */
  variants: VariantOriginRow[];
  // 2.0, fase 26
  /** Etapas y gates (fila `LIFECYCLE_ROW`); `null` sin `lifecycle`. */
  lifecycle: FormRow<LifecycleValues> | null;
  /** Ficha as-built (fila `AS_BUILT_ROW`); `null` sin ella. */
  as_built: FormRow<AsBuiltValues> | null;
  /** Puntos de la lista de entrega (D-542). */
  delivery_items: DeliveryItemRow[];
  /** Incidencias de operación (D-543). */
  incidents: IncidentRow[];
  /** Tareas de mantenimiento (D-543). */
  maintenance_tasks: MaintenanceTaskRow[];
  /** Tareas de retiro (D-543). */
  disposal_tasks: DisposalTaskRow[];
  /** Especificaciones a proveedor (D-544). */
  supplier_specs: SupplierSpecRow[];
  /** Claves del spec que el formulario no edita, tal cual venían. */
  specExtras: Record<string, unknown>;
  /** Claves de primer nivel del spec copiado (vacío en un sistema nuevo). */
  specKeys: string[];
}

// ── Utilidades ───────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}

/** Cadena → número finito, `null` si está vacía o no es un número finito. */
function num(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function refOrNull(s: string): string | null {
  return s.trim() === "" ? null : s;
}

/** Versión en la que se publica desde la vista (D-394, D-411). */
export const PUBLISH_VERSION = "2.0";

function is11(version: string | null | undefined): boolean {
  return (version || "1.0") !== "1.0";
}

/** Una 2.0 también es 1.1: los campos 2.0 se deciden siempre con ésta. */
function is20(version: string | null | undefined): boolean {
  return (version || "1.0") === "2.0";
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.map(str) : [];
}

/** Lista de textos sin los ítems en blanco (los controles de lista dejan filas vacías). */
function cleanList(v: readonly string[]): string[] {
  return v.filter((x) => x.trim() !== "");
}

/** Campos de `ParamSource` que bastan como procedencia aunque falte la cita. */
const SOURCE_TEXT_KEYS = ["cita", "doi", "url", "attachment_id", "research_file"] as const;

/** ¿Hay procedencia? La cita escrita o una fuente original con `doi`, `url`, adjunto o fichero. */
function hasSource(cita: string, original: Obj | null): boolean {
  if (cita.trim() !== "") return true;
  const src = original && isObj(original.source) ? original.source : null;
  if (!src) return false;
  return SOURCE_TEXT_KEYS.some((k) => k !== "cita" && typeof src[k] === "string" && (src[k] as string).trim() !== "");
}

function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && v.length === 0);
}

/**
 * Escribe `key` en `out` salvo que el valor esté vacío y la fila original exista sin esa clave:
 * así un campo editable que el original no traía no aparece al serializar sin cambios.
 */
function put(out: Obj, key: string, value: unknown, original: Obj | null): void {
  if (original && !(key in original) && isEmptyValue(value)) {
    delete out[key];
    return;
  }
  out[key] = value;
}

/**
 * `mode_ids` (fase 23): vacío no aparece salvo que el original ya traiga la clave, tampoco en una fila
 * nueva (vacío = valor por defecto del esquema: todos los modos o los heredados). Así copiar sin tocar
 * nada da el mismo JSON canónico (D-334) y una fila nueva no gana una clave sin contenido.
 */
function putModeIds(out: Obj, value: string[], original: Obj | null): void {
  if (value.length === 0 && !(original && "mode_ids" in original)) {
    delete out.mode_ids;
    return;
  }
  out.mode_ids = value;
}

/** Como `put`, para un campo con valor por defecto: si el original no lo traía y vale ese, no aparece. */
function putDefault(out: Obj, key: string, value: string, original: Obj | null, byDefault: string): void {
  if (original && !(key in original) && value === byDefault) {
    delete out[key];
    return;
  }
  out[key] = value;
}

function meaningful(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (isObj(v)) return Object.keys(v).length > 0;
  return true;
}

function extraKeys(o: Obj | null, edited: readonly string[]): string[] {
  if (!o) return [];
  return Object.keys(o).filter((k) => !edited.includes(k) && meaningful(o[k]));
}

let rowCounter = 0;

/** Clave nueva para una fila añadida en el formulario (apta para un id del DOM). */
export function newRowKey(prefix: string): string {
  rowCounter += 1;
  return `${prefix}n${Date.now().toString(36)}${rowCounter}`;
}

const EDITED_SPEC = [
  "sys_schema_version",
  "nombre",
  "descripcion",
  "product_tree",
  "needs",
  "requirements",
  "interfaces",
  "budgets",
  "verifications",
  "decisions",
  "mission",
  "stakeholders",
  "moes",
  "scenarios",
  "validations",
  "functions",
  "logical_elements",
  "allocations_arch",
  "ports",
  "external_components",
  "integration_steps",
  "modes",
  "mode_transitions",
  "relations",
  "hook_contracts",
  "work_packages",
  "measures",
  "variants",
  "lifecycle",
  "as_built",
  "delivery_items",
  "incidents",
  "maintenance_tasks",
  "disposal_tasks",
  "supplier_specs",
] as const;
// Fase 25: `estado` de un paquete NO se edita (T-25-2002); `base_variant_id`, `parametros`, `cambios` y
// `estado` de una variante, tampoco.
const EDITED_WORK_PACKAGE = ["id", "nombre", "owner", "entrega", "node_ids", "parent_id", "descripcion"] as const;
const EDITED_MEASURE = ["id", "nombre", "clase", "qoi", "op", "unidad", "umbral", "objetivo", "ref_id", "descripcion"] as const;
const EDITED_VARIANT = ["id", "nombre", "descripcion", "baseline_ref"] as const;
const EDITED_CRITERION = ["id", "nombre", "descripcion", "peso", "unidad"] as const;
const EDITED_DATUM = ["criterio_id", "valor", "unidad", "tipo", "nota"] as const;
/** Clases de una medida (`SystemMeasure.clase`). */
export const MEASURE_CLASSES: readonly string[] = ["moe", "kpp", "tpm"];
/** Tipos de un dato de una alternativa (`DecisionDatum.tipo`, D-507). */
export const DATUM_KINDS: readonly string[] = ["medido", "estimado", "desconocido"];
// Fase 26: `estado`, `cumplimiento`, `desviaciones`, `baseline_sha256`, la `fecha` de una incidencia y la serie,
// el lote y la fecha de una unidad NO se editan (T-26-52): los gobiernan los registros firmados por personas.
const EDITED_LIFECYCLE = ["etapas", "gates"] as const;
const EDITED_STAGE = ["id", "nombre", "descripcion", "gate_ids"] as const;
const EDITED_GATE = ["id", "nombre", "plantilla", "margen_pct", "criterios"] as const;
const EDITED_GATE_CRITERION = ["id", "momento", "texto", "regla", "efecto"] as const;
const EDITED_AS_BUILT = ["baseline_ref", "notas", "componentes"] as const;
const EDITED_BUILT_COMPONENT = ["id", "node_id", "descripcion", "magnitudes"] as const;
const EDITED_DELIVERY = ["id", "titulo", "obligatorio", "owner", "ref_ids", "descripcion"] as const;
const EDITED_INCIDENT = ["id", "titulo", "descripcion", "severidad", "mode_ids", "requirement_ids", "ref_ids"] as const;
const EDITED_MAINTENANCE = ["id", "nombre", "node_ids", "intervalo", "descripcion"] as const;
const EDITED_DISPOSAL = ["id", "nombre", "node_ids", "normativa", "descripcion"] as const;
const EDITED_SUPPLIER = ["id", "proveedor", "node_ids", "requirement_ids", "interface_ids", "descripcion"] as const;
/** Gates por defecto, en su orden (D-536): un ciclo de vida propio los conserva con su id. */
export const TEMPLATE_GATES: readonly string[] = ["G1", "G2", "G3", "G4", "G5", "G6"];
const EDITED_RELATION = ["id", "tipo", "source_id", "target_id", "source_section", "target_section", "rationale"] as const;
const EDITED_HOOK_CONTRACT = ["hook", "inputs", "outputs", "descripcion"] as const;
const EDITED_HOOK_SIGNAL = ["tipo", "ref", "node_id", "unidad", "descripcion"] as const;
const EDITED_NEED = [
  "id",
  "texto",
  "stakeholder",
  "rationale",
  "estado",
  "prioridad",
  "source",
  "stakeholder_ids",
  "owner",
] as const;
const EDITED_MISSION = ["problema", "limites", "objetivos", "supuestos", "restricciones", "source"] as const;
const EDITED_STAKEHOLDER = ["id", "nombre", "rol", "intereses", "prioridad", "estado", "source"] as const;
const EDITED_MOE = [
  "id",
  "nombre",
  "descripcion",
  "qoi",
  "op",
  "unidad",
  "umbral",
  "objetivo",
  "tol",
  "need_ids",
  "estado",
  "source",
] as const;
const EDITED_SCENARIO = [
  "id",
  "nombre",
  "descripcion",
  "actor_ids",
  "pasos",
  "need_ids",
  "mode_ids",
  "estado",
  "source",
] as const;
const EDITED_MODE = ["id", "nombre", "descripcion", "inicial", "punto_operacion", "magnitudes", "estado"] as const;
const EDITED_TRANSITION = ["id", "from_mode", "to_mode", "trigger", "guard", "descripcion"] as const;
const EDITED_VALIDATION = [
  "id",
  "need_ids",
  "moe_ids",
  "scenario_ids",
  "metodo",
  "criterio",
  "descripcion",
  "estado",
  "owner",
] as const;
const MOE_OPS: readonly string[] = [">=", "<=", "=="];
const METHODS: readonly string[] = ["T", "A", "I", "D"];
const PORT_DIRECTIONS: readonly string[] = ["entrada", "salida", "bidireccional"];
const EXTERNAL_KINDS: readonly string[] = ["cots", "black_box", "external_actor"];

/** Clave de la única fila de la misión. */
export const MISSION_ROW = "main";
/** Clave de fila de `lifecycle` y de `as_built` (bloques únicos; sus ids del DOM: `sys-f-lifecycle-main-{campo}`). */
export const LIFECYCLE_ROW = "main";
export const AS_BUILT_ROW = "main";
/** Las siete secciones de la fase 26, en el orden del esquema. */
const LIFECYCLE_SECTIONS = [
  "lifecycle",
  "as_built",
  "delivery_items",
  "incidents",
  "maintenance_tasks",
  "disposal_tasks",
  "supplier_specs",
] as const;
const EDITED_VERIFICATION = ["id", "requirement_ids", "metodo", "descripcion", "estado", "owner"] as const;
const EDITED_DECISION = [
  "id",
  "titulo",
  "texto",
  "rationale",
  "estado",
  "fecha",
  "ref_ids",
  // 2.0 (D-506..D-509)
  "criterios",
  "alternativas",
  "elegida",
  "criterio_determinante",
  "dato_pendiente",
  "sustituye",
] as const;
/** Campo del spec de una decisión → campo de `DecisionValues` (los de quasar.6 van en camelCase). */
const DECISION_FIELD: Record<string, keyof DecisionValues> = {
  id: "id",
  titulo: "titulo",
  texto: "texto",
  rationale: "rationale",
  estado: "estado",
  fecha: "fecha",
  ref_ids: "ref_ids",
  criterios: "criterios",
  alternativas: "alternativas",
  elegida: "elegida",
  criterio_determinante: "criterioDeterminante",
  dato_pendiente: "datoPendiente",
  sustituye: "sustituye",
};
const EDITED_TREE = ["id", "nombre", "nivel", "parent_id", "trl", "component"] as const;
const EDITED_LEAF = ["kind", "ref", "model_id"] as const;
const EDITED_REQ = [
  "id",
  "texto",
  "parent_id",
  "allocated_to",
  "tipo",
  "metodo",
  "quantity",
  "source",
  "kpp",
  "threshold",
  "objective",
  "need_ids",
  "estado",
  "prioridad",
  "estabilidad",
  "owner",
  "moe_ids",
  "function_ids",
  "mode_ids",
] as const;
const EDITED_FUNCTION = ["id", "nombre", "descripcion", "parent_id", "entradas", "salidas", "estado", "mode_ids"] as const;
const EDITED_LOGICAL = ["id", "nombre", "descripcion", "parent_id", "owner", "estado"] as const;
const EDITED_ARCH_ALLOC = ["id", "source_id", "source_kind", "target_id", "target_kind", "rationale"] as const;
/** Único `target_kind` válido para cada `source_kind` (`VALID_ALLOC_KIND_PAIRS` del servidor). */
const ARCH_TARGET_OF: Readonly<Record<string, string>> = { function: "logical_element", logical_element: "product_node" };
const EDITED_QTY = ["qoi", "output_path", "op", "value", "unit", "tol"] as const;
const EDITED_IF = ["id", "nombre", "descripcion", "from_node", "to_node", "variables", "from_port", "to_port", "flujo"] as const;
const EDITED_PORT = ["id", "node_id", "nombre", "direccion", "flujo", "unidad", "descripcion"] as const;
const EDITED_EXTERNAL = [
  "id",
  "node_id",
  "kind",
  "referencia",
  "proveedor",
  "parametros",
  "magnitudes",
  "descripcion",
  "source",
] as const;
const EDITED_MAGNITUDE = ["nombre", "valor", "unidad", "descripcion", "source"] as const;
/** Claves de `ParamSource` que edita el formulario (el resto, `doi`, `url`…, viaja intacto). */
const EDITED_SOURCE = ["cita", "attachment_id", "research_file", "pagina", "tabla", "figura"] as const;
const EDITED_INTEGRATION = [
  "id",
  "nombre",
  "node_ids",
  "interface_ids",
  "predecesor_ids",
  "descripcion",
  "estado",
  "evidencia_esperada",
] as const;
const EDITED_VAR = ["nombre", "from_output", "to_input", "unit", "tol"] as const;
const EDITED_BUDGET = ["id", "parametro", "unit", "total", "contingencia_pct", "asignaciones"] as const;
const EDITED_ALLOC = ["node_id", "valor"] as const;

// ── Valores en blanco (filas nuevas) ─────────────────────────────────────────

export function blankTreeValues(): TreeValues {
  return { id: "", nombre: "", nivel: "componente", parent_id: "", trl: "", leafKind: "", leafRef: "" };
}

export function blankNeedValues(): NeedValues {
  return {
    id: "",
    texto: "",
    stakeholder: "",
    rationale: "",
    estado: "propuesto",
    prioridad: "",
    cita: "",
    stakeholder_ids: [],
    owner: "",
  };
}

export function blankRequirementValues(): RequirementValues {
  return {
    id: "",
    texto: "",
    parent_id: "",
    allocated_to: [],
    tipo: "rendimiento",
    metodo: "A",
    hasQuantity: false,
    qoi: "",
    output_path: "",
    op: "<=",
    value: "",
    unit: "",
    tol: "",
    cita: "",
    kpp: false,
    threshold: "",
    objective: "",
    need_ids: [],
    estado: "",
    prioridad: "",
    estabilidad: "",
    owner: "",
    moe_ids: [],
    function_ids: [],
    mode_ids: [],
  };
}

export function blankFunctionValues(): FunctionValues {
  return { id: "", nombre: "", descripcion: "", parent_id: "", entradas: [], salidas: [], estado: "propuesto", mode_ids: [] };
}

export function blankModePointValues(): ModePointValues {
  return { clave: "", valor: "", numerico: true };
}

export function blankModeValues(): ModeValues {
  return {
    id: "",
    nombre: "",
    descripcion: "",
    inicial: false,
    estado: "propuesto",
    punto_operacion: [],
    magnitudes: [],
  };
}

export function blankTransitionValues(): TransitionValues {
  return { id: "", from_mode: "", to_mode: "", trigger: "", guard: "", descripcion: "" };
}

/** Relación nueva: `deriva`, el primero de los cinco tipos de D-483. */
export function blankRelationValues(): RelationValues {
  return { id: "", tipo: "deriva", source_id: "", source_section: "", target_id: "", target_section: "", rationale: "" };
}

export function blankHookSignalValues(): HookSignalValues {
  return { tipo: "parametro", ref: "", node_id: "", unidad: "", descripcion: "" };
}

export function blankHookContractValues(): HookContractValues {
  return { hook: "allocation_src", inputs: [], outputs: [], descripcion: "" };
}

// ── Propuesta del análisis de un hook → contrato declarado (fase 24, 24-16; D-487, D-488) ─────────────
//
// La propuesta (`HookIoEntry.propuesta`, `hook_io.propose_contract`) nunca entra sola en el borrador: el
// paso «Trazabilidad» llama a estas funciones sólo desde la acción del ingeniero (A3: un contrato presente
// es la confirmación). Son puras: sin DOM, sin red y sin reloj (salvo `newRowKey` para filas nuevas).

/** Comodín de un contenedor indeterminado (`hook_io.COMODIN`, A15). */
export const HOOK_WILDCARD = "*";

/** Lado del contrato: `inputs` (lo que lee el hook) u `outputs` (lo que escribe). */
export type HookContractSide = "inputs" | "outputs";

/** Id del DOM de la tarjeta de un hook en el paso 13 (destino de «Ir al campo» de `hook_sin_contrato`). */
export function hookCardDomId(hook: string): string {
  return fieldDomId("hook_contracts", `hook-${hook}`, "card");
}

/** Valores de formulario de una señal del servidor (`null` → `""`, que nunca sale como `""`). */
function signalValuesOf(s: HookSignal): HookSignalValues {
  const txt = (v: unknown) => (typeof v === "string" ? v : "");
  return { tipo: txt(s.tipo), ref: txt(s.ref), node_id: txt(s.node_id), unidad: txt(s.unidad), descripcion: txt(s.descripcion) };
}

/** Identidad de una señal para fusionar: tipo, ref y nodo (el sentido lo da la lista). */
function signalIdentity(v: { tipo: string; ref: string; node_id: string }): string {
  return JSON.stringify([v.tipo, v.ref.trim(), v.node_id.trim()]);
}

function newSignalRow(values: HookSignalValues): FormRow<HookSignalValues> {
  return { key: newRowKey("hs"), original: null, values };
}

/** Sustituye (o añade al final) el PRIMER contrato del hook, que es el que manda en el servidor. */
function withContract(form: SystemForm, hook: string, row: FormRow<HookContractValues>): SystemForm {
  const at = form.hookContracts.findIndex((r) => r.values.hook === hook);
  const hookContracts = at < 0 ? [...form.hookContracts, row] : form.hookContracts.map((r, i) => (i === at ? row : r));
  return { ...form, hookContracts };
}

/**
 * «Usar la propuesta»: el contrato de `hook` queda con exactamente las entradas y salidas de `proposal`.
 * Se conservan la clave de la fila del contrato, su original y la descripción que escribió el ingeniero
 * (si estaba vacía, la de la propuesta); una señal propuesta que ya estaba declarada reutiliza la clave y
 * el original de su fila, con los valores de la propuesta. Sin propuesta (hook sin código) devuelve `form`.
 */
export function applyHookProposal(form: SystemForm, hook: string, proposal: HookContractJson | null): SystemForm {
  if (!proposal) return form;
  const current = form.hookContracts.find((r) => r.values.hook === hook) ?? null;
  const side = (list: HookSignal[], existing: FormRow<HookSignalValues>[]): FormRow<HookSignalValues>[] => {
    const pool = [...existing];
    return (list ?? []).map((s) => {
      const values = signalValuesOf(s);
      const at = pool.findIndex((r) => signalIdentity(r.values) === signalIdentity(values));
      if (at < 0) return newSignalRow(values);
      const [reused] = pool.splice(at, 1);
      return { key: reused.key, original: reused.original, values };
    });
  };
  const values: HookContractValues = {
    hook,
    inputs: side(proposal.inputs, current?.values.inputs ?? []),
    outputs: side(proposal.outputs, current?.values.outputs ?? []),
    descripcion: current && current.values.descripcion.trim() !== "" ? current.values.descripcion : (proposal.descripcion ?? ""),
  };
  const row: FormRow<HookContractValues> = current
    ? { key: current.key, original: current.original, values }
    : { key: newRowKey("hc"), original: null, values };
  return withContract(form, hook, row);
}

/**
 * «Añadir lo que falta»: suma al contrato de `hook` las señales propuestas que no tiene (misma lista, tipo,
 * ref y nodo), al final y en el orden de la propuesta; nunca quita ni reescribe una fila. Si no añade nada
 * devuelve `form` tal cual (aplicarla dos veces no cambia nada la segunda). Sin contrato, crea uno con lo
 * propuesto y la descripción de la propuesta.
 */
export function mergeHookProposal(form: SystemForm, hook: string, proposal: HookContractJson | null): SystemForm {
  if (!proposal) return form;
  const current = form.hookContracts.find((r) => r.values.hook === hook) ?? null;
  const missing = (list: HookSignal[], existing: FormRow<HookSignalValues>[]): FormRow<HookSignalValues>[] => {
    const seen = new Set(existing.map((r) => signalIdentity(r.values)));
    const out: FormRow<HookSignalValues>[] = [];
    for (const s of list ?? []) {
      const values = signalValuesOf(s);
      const id = signalIdentity(values);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(newSignalRow(values));
    }
    return out;
  };
  const addIn = missing(proposal.inputs, current?.values.inputs ?? []);
  const addOut = missing(proposal.outputs, current?.values.outputs ?? []);
  if (addIn.length === 0 && addOut.length === 0) return form;
  if (!current) {
    return withContract(form, hook, {
      key: newRowKey("hc"),
      original: null,
      values: { hook, inputs: addIn, outputs: addOut, descripcion: proposal.descripcion ?? "" },
    });
  }
  return withContract(form, hook, {
    ...current,
    values: { ...current.values, inputs: [...current.values.inputs, ...addIn], outputs: [...current.values.outputs, ...addOut] },
  });
}

/** Huecos entre el contrato del formulario y el análisis del servidor de un hook. */
export interface HookContractGaps {
  /** Lecturas o escrituras determinadas que ninguna fila cubre (con `sentido`). */
  missingCertain: HookSignal[];
  /** Lecturas probables (coincidencia literal) que ninguna fila cubre. */
  missingProbable: HookSignal[];
  /** Accesos indeterminados sin comodín de su contenedor en el lado de su `sentido`. */
  uncovered: HookIndeterminate[];
  /** Filas declaradas que el análisis no encuentra en el código (ni por un acceso indeterminado). */
  notFound: { direction: HookContractSide; row: FormRow<HookSignalValues> }[];
}

interface DeclaredSignal {
  tipo: string;
  ref: string;
  node: string | null;
}

/**
 * Ayuda de lectura del paso 13: lo que falta y lo que sobra en las filas del contrato frente a la fila del
 * servidor del hook (`HookIoEntry.analisis`). Usa la misma cobertura que `hook_io._cubre`,
 * `_cubre_contenedor` y `_usada`: un comodín (`*`) cubre su contenedor y una fila sin nodo vale para
 * cualquier nodo. No decide nada: la completitud y los hallazgos son del servidor (A2, T-24-64). Un hook
 * sin código no tiene nada que comparar. `contract` `null` = sin contrato.
 */
export function hookContractGaps(
  contract: Pick<HookContractValues, "inputs" | "outputs"> | null,
  entry: HookIoEntry,
): HookContractGaps {
  const gaps: HookContractGaps = { missingCertain: [], missingProbable: [], uncovered: [], notFound: [] };
  if (!entry.tiene_codigo) return gaps;
  const analysis = entry.analisis ?? {};
  const signals: Record<HookContractSide, HookSignal[]> = {
    inputs: Array.isArray(analysis.lecturas) ? analysis.lecturas : [],
    outputs: Array.isArray(analysis.escrituras) ? analysis.escrituras : [],
  };
  const indeterminate = Array.isArray(analysis.indeterminados) ? analysis.indeterminados : [];
  const declaredOf = (r: FormRow<HookSignalValues>): DeclaredSignal => ({
    tipo: r.values.tipo,
    ref: r.values.ref.trim(),
    node: r.values.node_id.trim() || null,
  });
  const covers = (d: DeclaredSignal, tipo: unknown, ref: unknown, node: string | null) =>
    d.tipo === tipo && (d.ref === HOOK_WILDCARD || d.ref === ref) && (d.node === null || d.node === node);
  const coversContainer = (d: DeclaredSignal, i: HookIndeterminate) =>
    d.tipo === i.contenedor.tipo && d.ref === HOOK_WILDCARD && (d.node === null || d.node === (i.contenedor.node_id ?? null));
  for (const side of ["inputs", "outputs"] as const) {
    const rows = contract ? contract[side] : [];
    const decl = rows.map(declaredOf);
    const sentido = side === "inputs" ? "entrada" : "salida";
    const indet = indeterminate.filter((i) => (i.sentido ?? "entrada") === sentido);
    for (const s of signals[side]) {
      const node = s.node_id ?? null;
      if (decl.some((d) => covers(d, s.tipo, s.ref, node))) continue;
      (s.certeza === "determinada" ? gaps.missingCertain : gaps.missingProbable).push({ ...s, sentido });
    }
    for (const i of indet) {
      if (!decl.some((d) => coversContainer(d, i))) gaps.uncovered.push(i);
    }
    rows.forEach((row, at) => {
      const d = decl[at];
      const used =
        signals[side].some((s) => covers(d, s.tipo, s.ref, s.node_id ?? null)) ||
        indet.some((i) => i.contenedor.tipo === d.tipo && (i.contenedor.node_id == null || d.node === null || d.node === i.contenedor.node_id));
      if (!used) gaps.notFound.push({ direction: side, row });
    });
  }
  return gaps;
}

export function blankLogicalElementValues(): LogicalElementValues {
  return { id: "", nombre: "", descripcion: "", parent_id: "", owner: "", estado: "propuesto" };
}

export function blankArchAllocationValues(): ArchAllocationValues {
  return {
    id: "",
    source_id: "",
    source_kind: "function",
    target_id: "",
    target_kind: "logical_element",
    rationale: "",
  };
}

export function blankVariableValues(): VariableValues {
  return { nombre: "", from_output: "", to_input: "", unit: "", tol: "" };
}

export function blankInterfaceValues(): InterfaceValues {
  return {
    id: "",
    nombre: "",
    descripcion: "",
    from_node: "",
    to_node: "",
    variables: [],
    from_port: "",
    to_port: "",
    flujo: "",
  };
}

export function blankPortValues(): PortValues {
  return { id: "", node_id: "", nombre: "", direccion: "salida", flujo: "", unidad: "", descripcion: "" };
}

function blankSourceValues(): ExternalSourceValues {
  return { cita: "", attachment_id: "", research_file: "", pagina: "", tabla: "", figura: "" };
}

export function blankExternalMagnitudeValues(): ExternalMagnitudeValues {
  return { nombre: "", valor: "", unidad: "", descripcion: "", ...blankSourceValues() };
}

export function blankExternalComponentValues(): ExternalComponentValues {
  return {
    id: "",
    node_id: "",
    kind: "cots",
    referencia: "",
    proveedor: "",
    parametros: [],
    magnitudes: [],
    descripcion: "",
    ...blankSourceValues(),
  };
}

export function blankIntegrationStepValues(): IntegrationStepValues {
  return {
    id: "",
    nombre: "",
    node_ids: [],
    interface_ids: [],
    predecesor_ids: [],
    descripcion: "",
    estado: "planificada",
    evidencia_esperada: "",
  };
}

/** Siguiente id `PREFIX-NNN` libre: uno más que el mayor sufijo numérico de ese prefijo (mínimo 001). */
function nextPrefixedId(prefix: string, ids: readonly string[]): string {
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const id of ids) {
    const m = re.exec(id.trim());
    if (m) max = Math.max(max, Number.parseInt(m[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

/** Id libre para un puerto nuevo (`PRT-NNN`). */
export function nextPortId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("PRT", rows.map((r) => r.values.id));
}

/** Id libre para una hoja sin modelo nueva (`EC-NNN`). */
export function nextExternalId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("EC", rows.map((r) => r.values.id));
}

/** Id libre para un paso de integración nuevo (`INT-NNN`). */
export function nextIntegrationStepId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("INT", rows.map((r) => r.values.id));
}

/** Id libre para un modo nuevo (`MOD-NNN`). */
export function nextModeId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("MOD", rows.map((r) => r.values.id));
}

/** Id libre para una transición nueva (`TRN-NNN`). */
export function nextTransitionId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("TRN", rows.map((r) => r.values.id));
}

/** Id libre para una relación nueva (`REL-NNN`). */
export function nextRelationId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("REL", rows.map((r) => r.values.id));
}

/** Id libre para un paquete de trabajo nuevo (`WP-NNN`). */
export function nextWorkPackageId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("WP", rows.map((r) => r.values.id));
}

/** Id libre para una medida nueva (`MED-NNN`). */
export function nextMeasureId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("MED", rows.map((r) => r.values.id));
}

/** Id libre para la entrada de origen de una variante (`VAR-NNN`). */
export function nextVariantId(rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId("VAR", rows.map((r) => r.values.id));
}

/** Id libre para una fila nueva de las listas del paso 15 (`ENT-NNN`, `INC-NNN`…, los prefijos de la pestaña). */
export function nextLifecycleId(prefix: string, rows: readonly FormRow<{ id: string }>[]): string {
  return nextPrefixedId(prefix, rows.map((r) => r.values.id));
}

/** Id libre para un gate añadido (`GN`, desde `G7`). */
export function nextGateId(rows: readonly FormRow<{ id: string }>[]): string {
  const used = rows.map((r) => /^G(\d+)$/.exec(r.values.id.trim())).map((m) => (m ? Number.parseInt(m[1], 10) : 0));
  return `G${Math.max(TEMPLATE_GATES.length, ...used) + 1}`;
}

/**
 * Partes de un `baseline_ref` «nombre@versión» (D-517) para los dos controles del origen. Sin una única
 * `@`, todo el texto va al nombre y la versión queda vacía: el control no inventa la separación.
 */
export function splitBaselineRef(ref: string): { name: string; version: string } {
  const parts = ref.split("@");
  if (parts.length !== 2) return { name: ref, version: "" };
  return { name: parts[0], version: parts[1] };
}

/** `baseline_ref` de los dos controles del origen: `""` si los dos están vacíos (sin origen). */
export function joinBaselineRef(name: string, version: string): string {
  if (name.trim() === "" && version.trim() === "") return "";
  return `${name.trim()}@${version.trim()}`;
}

/** ¿Es un `baseline_ref` legible («nombre@versión» con una sola `@` y las dos partes)? Gemela de forma de `parse_baseline_ref`. */
export function isBaselineRef(ref: string): boolean {
  const parts = ref.split("@");
  return parts.length === 2 && parts[0].trim() !== "" && parts[1].trim() !== "";
}

/**
 * `pagina` o `tabla` de una fuente: entero no negativo o `null`. Sólo dígitos (tras recortar espacios);
 * cualquier otra cosa («Tabla 2», «1.5», «-1») es `null`, nunca un texto (`ParamSource.pagina: int | None`).
 */
export function parseOptionalInt(raw: string): number | null {
  const s = raw.trim();
  if (!/^[0-9]+$/.test(s)) return null;
  const n = Number.parseInt(s, 10);
  return Number.isSafeInteger(n) ? n : null;
}

/** `figura` de una fuente: entero si son sólo dígitos, si no el texto recortado; vacía, `null`. */
function parseFigura(raw: string): number | string | null {
  const s = raw.trim();
  if (s === "") return null;
  return parseOptionalInt(s) ?? s;
}

export function blankAllocationValues(): AllocationValues {
  return { node_id: "", valor: "" };
}

export function blankBudgetValues(): BudgetValues {
  return { id: "", parametro: "", unit: "", total: "", contingencia_pct: "", asignaciones: [] };
}

export function blankVerificationValues(): VerificationValues {
  return { id: "", requirement_ids: [], metodo: "A", descripcion: "", estado: "planificada", owner: "" };
}

export function blankDecisionValues(): DecisionValues {
  return {
    id: "",
    titulo: "",
    texto: "",
    rationale: "",
    estado: "propuesta",
    fecha: "",
    ref_ids: [],
    criterios: [],
    alternativas: [],
    elegida: "",
    criterioDeterminante: "",
    datoPendiente: "",
    sustituye: "",
  };
}

export function blankDecisionCriterionValues(): DecisionCriterionValues {
  return { id: "", nombre: "", descripcion: "", peso: "", unidad: "" };
}

/** Dato nuevo: `desconocido` hasta que se diga otra cosa (no se inventa un valor). */
export function blankDecisionDatumValues(): DecisionDatumValues {
  return { criterio_id: "", valor: "", unidad: "", tipo: "desconocido", nota: "" };
}

export function blankDecisionAlternativeValues(): DecisionAlternativeValues {
  return { id: "", nombre: "", descripcion: "", datos: [], refIds: [] };
}

export function blankWorkPackageValues(): WorkPackageValues {
  return { id: "", nombre: "", owner: "", entrega: "", node_ids: [], parent_id: "", descripcion: "" };
}

export function blankMeasureValues(): MeasureValues {
  return {
    id: "",
    nombre: "",
    clase: "",
    qoi: "",
    op: "",
    unidad: "",
    umbral: "",
    objetivo: "",
    ref_id: "",
    descripcion: "",
  };
}

export function blankVariantOriginValues(): VariantOriginValues {
  return { id: "", nombre: "", descripcion: "", baseline_ref: "" };
}

export function blankLifecycleCriterionValues(): LifecycleCriterionValues {
  return { id: "", momento: "salida", texto: "", regla: "", efecto: "bloquea" };
}

export function blankLifecycleGateValues(): LifecycleGateValues {
  return { id: "", nombre: "", plantilla: "", margen_pct: "", criterios: [] };
}

export function blankLifecycleStageValues(): LifecycleStageValues {
  return { id: "", nombre: "", descripcion: "", gate_ids: [] };
}

export function blankLifecycleValues(): LifecycleValues {
  return { etapas: [], gates: [] };
}

export function blankAsBuiltComponentValues(): AsBuiltComponentValues {
  return { id: "", node_id: "", descripcion: "", magnitudes: [] };
}

export function blankAsBuiltValues(): AsBuiltValues {
  return { baseline_ref: "", notas: "", componentes: [] };
}

export function blankDeliveryItemValues(): DeliveryItemValues {
  return { id: "", titulo: "", obligatorio: true, owner: "", ref_ids: [], descripcion: "" };
}

export function blankIncidentValues(): IncidentValues {
  return { id: "", titulo: "", descripcion: "", severidad: "", mode_ids: [], requirement_ids: [], ref_ids: [] };
}

export function blankMaintenanceTaskValues(): MaintenanceTaskValues {
  return { id: "", nombre: "", node_ids: [], intervalo: "", descripcion: "" };
}

export function blankDisposalTaskValues(): DisposalTaskValues {
  return { id: "", nombre: "", node_ids: [], normativa: "", descripcion: "" };
}

export function blankSupplierSpecValues(): SupplierSpecValues {
  return { id: "", proveedor: "", node_ids: [], requirement_ids: [], interface_ids: [], descripcion: "" };
}

// ── Gates de la plantilla (D-536) ────────────────────────────────────────────
//
// Un ciclo de vida propio declara los seis gates por defecto, una vez cada uno, con su id y en orden; los
// añadidos van delante, entre medias o detrás. Estas funciones son el espejo de `_check_plantilla`
// (`app/systems/lifecycle.py`) y sólo sirven para que el paso 15 no deje romperlo: quien juzga es el servidor.

/**
 * ¿Es uno de los seis (su id, sin otra `plantilla`)? No se quita ni se mueve. Si dos filas llevan el mismo id
 * (p. ej. al escribir «G10» se pasa por «G1»), lo es la que declara su `plantilla` o, si ninguna, la primera.
 */
export function isTemplateGate(rows: readonly LifecycleGateRow[], row: LifecycleGateRow): boolean {
  const { id, plantilla } = row.values;
  if (!TEMPLATE_GATES.includes(id) || (plantilla !== "" && plantilla !== id)) return false;
  const same = rows.filter((r) => r.values.id === id);
  return (same.find((r) => r.values.plantilla === id) ?? same.find((r) => r.values.plantilla === "")) === row;
}

/** ¿Faltan gates de la plantilla, se repiten o están desordenados? Sin gates declarados no: valen los seis. */
export function templateGatesBroken(rows: readonly LifecycleGateRow[]): boolean {
  if (rows.length === 0) return false;
  const propios = rows.filter((r) => TEMPLATE_GATES.includes(r.values.id) || r.values.plantilla !== "");
  return (
    propios.length !== TEMPLATE_GATES.length ||
    propios.some((r, i) => r.values.id !== TEMPLATE_GATES[i] || !isTemplateGate(rows, r))
  );
}

/**
 * La misma lista con los seis gates de la plantilla en su sitio (sin gates, los seis): pone los que faltan,
 * ordena los que hay sin tocar lo que llevan y quita la `plantilla` de una fila que no es la suya, que pasa a
 * ser un gate añadido. Un id repetido no se borra: lo arregla quien edita. `nameOf` da el nombre de uno nuevo.
 */
export function restoreTemplateGates(rows: readonly LifecycleGateRow[], nameOf: (gateId: string) => string): LifecycleGateRow[] {
  const propios = rows.filter((r) => isTemplateGate(rows, r));
  const porId = new Map(propios.map((r) => [r.values.id, r]));
  const ordenados = TEMPLATE_GATES.flatMap((g) => porId.get(g) ?? []);
  let siguiente = 0;
  const out = rows.map((r) => {
    if (porId.get(r.values.id) === r) return ordenados[siguiente++];
    return r.values.plantilla === "" ? r : { ...r, values: { ...r.values, plantilla: "" } };
  });
  let desde = 0;
  for (const g of TEMPLATE_GATES) {
    const hay = porId.get(g);
    if (hay) {
      desde = out.indexOf(hay) + 1;
      continue;
    }
    const values = { ...blankLifecycleGateValues(), id: g, nombre: nameOf(g), plantilla: g };
    out.splice(desde, 0, { key: newRowKey(`lg${g}`), original: null, values });
    desde += 1;
  }
  return out;
}

/** ¿Se puede mover este gate una posición? Sólo los añadidos: G1–G6 no cambian de orden. */
export function canMoveGate(rows: readonly LifecycleGateRow[], key: string, delta: -1 | 1): boolean {
  const i = rows.findIndex((r) => r.key === key);
  const j = i + delta;
  return i >= 0 && j >= 0 && j < rows.length && !isTemplateGate(rows, rows[i]);
}

/** Intercambia el gate con su vecino; la misma lista si no se puede. */
export function moveGate(rows: LifecycleGateRow[], key: string, delta: -1 | 1): LifecycleGateRow[] {
  if (!canMoveGate(rows, key, delta)) return rows;
  const i = rows.findIndex((r) => r.key === key);
  const out = [...rows];
  [out[i], out[i + delta]] = [out[i + delta], out[i]];
  return out;
}

/** Los gates de una etapa en el orden de `gates` (`lifecycle_etapa_desordenada`); los que no existen, al final. */
export function orderGateIds(ids: readonly string[], gates: readonly LifecycleGateRow[]): string[] {
  const pos = (id: string) => {
    const i = gates.findIndex((g) => g.values.id === id);
    return i < 0 ? gates.length : i;
  };
  return [...ids].sort((a, b) => pos(a) - pos(b));
}

export function blankMissionValues(): MissionValues {
  return { problema: "", limites: "", objetivos: [], supuestos: [], restricciones: [], cita: "" };
}

export function blankStakeholderValues(): StakeholderValues {
  return { id: "", nombre: "", rol: "", intereses: [], prioridad: "", estado: "activo", cita: "" };
}

export function blankMoeValues(): MoeValues {
  return {
    id: "",
    nombre: "",
    descripcion: "",
    qoi: "",
    op: ">=",
    unidad: "",
    umbral: "",
    objetivo: "",
    tol: "",
    need_ids: [],
    estado: "propuesto",
    cita: "",
  };
}

export function blankScenarioValues(): ScenarioValues {
  return {
    id: "",
    nombre: "",
    descripcion: "",
    actor_ids: [],
    pasos: [],
    need_ids: [],
    mode_ids: [],
    estado: "propuesto",
    cita: "",
  };
}

export function blankValidationCaseValues(): ValidationCaseValues {
  return {
    id: "",
    need_ids: [],
    moe_ids: [],
    scenario_ids: [],
    metodo: "A",
    criterio: "",
    descripcion: "",
    estado: "planificada",
    owner: "",
  };
}

/** ¿La misión está vacía? Entonces no se publica (y no tiene errores de forma). */
export function isMissionEmpty(v: MissionValues): boolean {
  return (
    v.problema.trim() === "" &&
    v.limites.trim() === "" &&
    cleanList(v.objetivos).length === 0 &&
    cleanList(v.supuestos).length === 0 &&
    cleanList(v.restricciones).length === 0 &&
    v.cita.trim() === ""
  );
}

// ── Spec → formulario ────────────────────────────────────────────────────────

export function emptyForm(): SystemForm {
  return {
    registryName: "",
    version: "1.0.0",
    origin: null,
    sysSchemaVersion: PUBLISH_VERSION,
    general: { nombre: "", descripcion: "" },
    tree: [],
    needs: [],
    requirements: [],
    interfaces: [],
    budgets: [],
    verifications: [],
    decisions: [],
    mission: null,
    stakeholders: [],
    moes: [],
    scenarios: [],
    validations: [],
    functions: [],
    logical_elements: [],
    allocations_arch: [],
    ports: [],
    external_components: [],
    integration_steps: [],
    modes: [],
    mode_transitions: [],
    relations: [],
    hookContracts: [],
    work_packages: [],
    measures: [],
    variants: [],
    lifecycle: null,
    as_built: null,
    delivery_items: [],
    incidents: [],
    maintenance_tasks: [],
    disposal_tasks: [],
    supplier_specs: [],
    specExtras: {},
    specKeys: [],
  };
}

function treeValues(o: Obj): TreeValues {
  const leaf = isObj(o.component) ? o.component : null;
  const kind = leaf ? str(leaf.kind) : "";
  const ref = !leaf ? "" : kind === "domain_model" ? str(leaf.ref) : kind === "phy_model" ? str(leaf.model_id) : "";
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    nivel: str(o.nivel),
    parent_id: str(o.parent_id),
    trl: str(o.trl),
    leafKind: kind,
    leafRef: ref,
  };
}

function requirementValues(o: Obj): RequirementValues {
  const q = isObj(o.quantity) ? o.quantity : null;
  const src = isObj(o.source) ? o.source : null;
  return {
    id: str(o.id),
    texto: str(o.texto),
    parent_id: str(o.parent_id),
    allocated_to: strings(o.allocated_to),
    tipo: str(o.tipo),
    metodo: str(o.metodo),
    hasQuantity: q !== null,
    qoi: q ? str(q.qoi) : "",
    output_path: q ? str(q.output_path) : "",
    op: q ? str(q.op) : "<=",
    value: q ? str(q.value) : "",
    unit: q ? str(q.unit) : "",
    tol: q ? str(q.tol) : "",
    cita: src ? str(src.cita) : "",
    kpp: o.kpp === true,
    threshold: str(o.threshold),
    objective: str(o.objective),
    need_ids: strings(o.need_ids),
    estado: str(o.estado),
    prioridad: str(o.prioridad),
    estabilidad: str(o.estabilidad),
    owner: str(o.owner),
    moe_ids: strings(o.moe_ids),
    function_ids: strings(o.function_ids),
    mode_ids: strings(o.mode_ids),
  };
}

/** `cita` de la fuente de una fila, `""` si no hay fuente. */
function citaOf(o: Obj): string {
  return isObj(o.source) ? str(o.source.cita) : "";
}

function needValues(o: Obj): NeedValues {
  const n = o as Partial<NeedJson>;
  return {
    id: str(n.id),
    texto: str(n.texto),
    stakeholder: str(n.stakeholder),
    rationale: str(n.rationale),
    estado: str(n.estado),
    prioridad: str(n.prioridad),
    cita: isObj(n.source) ? str(n.source.cita) : "",
    stakeholder_ids: strings(n.stakeholder_ids),
    owner: str(n.owner),
  };
}

function missionValues(o: Obj): MissionValues {
  return {
    problema: str(o.problema),
    limites: str(o.limites),
    objetivos: strings(o.objetivos),
    supuestos: strings(o.supuestos),
    restricciones: strings(o.restricciones),
    cita: citaOf(o),
  };
}

function stakeholderValues(o: Obj): StakeholderValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    rol: str(o.rol),
    intereses: strings(o.intereses),
    prioridad: str(o.prioridad),
    estado: "estado" in o ? str(o.estado) : "activo",
    cita: citaOf(o),
  };
}

function moeValues(o: Obj): MoeValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    descripcion: str(o.descripcion),
    qoi: str(o.qoi),
    op: str(o.op),
    unidad: str(o.unidad),
    umbral: str(o.umbral),
    objetivo: str(o.objetivo),
    tol: str(o.tol),
    need_ids: strings(o.need_ids),
    estado: str(o.estado),
    cita: citaOf(o),
  };
}

function scenarioValues(o: Obj): ScenarioValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    descripcion: str(o.descripcion),
    actor_ids: strings(o.actor_ids),
    pasos: strings(o.pasos),
    need_ids: strings(o.need_ids),
    mode_ids: strings(o.mode_ids),
    estado: str(o.estado),
    cita: citaOf(o),
  };
}

function validationCaseValues(o: Obj): ValidationCaseValues {
  const v = o as Partial<ValidationCaseJson>;
  return {
    id: str(v.id),
    need_ids: strings(v.need_ids),
    moe_ids: strings(v.moe_ids),
    scenario_ids: strings(v.scenario_ids),
    metodo: str(v.metodo),
    criterio: str(v.criterio),
    descripcion: str(v.descripcion),
    estado: "estado" in o ? str(v.estado) : "planificada",
    owner: str(v.owner),
  };
}

function verificationValues(o: Obj): VerificationValues {
  const v = o as Partial<VerificationJson>;
  return {
    id: str(v.id),
    requirement_ids: strings(v.requirement_ids),
    metodo: str(v.metodo),
    descripcion: str(v.descripcion),
    estado: "estado" in o ? str(v.estado) : "planificada",
    owner: str(v.owner),
  };
}

/**
 * Valores de una decisión. `prefix` es la clave de su fila: las subfilas (`{prefix}c{j}` para un criterio,
 * `{prefix}a{j}` para una alternativa y `{prefix}a{j}x{k}` para un dato) son únicas en toda la sección,
 * porque el id del DOM de un control es `fieldDomId("decisions", subfila, campo)`.
 */
function decisionValues(o: Obj, prefix = "d"): DecisionValues {
  const d = o as Partial<DecisionJson>;
  return {
    id: str(d.id),
    titulo: str(d.titulo),
    texto: str(d.texto),
    rationale: str(d.rationale),
    estado: "estado" in o ? str(d.estado) : "propuesta",
    fecha: str(d.fecha),
    ref_ids: strings(d.ref_ids),
    criterios: rowsOf(o.criterios).map((c, j) => ({ key: `${prefix}c${j}`, original: c, values: decisionCriterionValues(c) })),
    alternativas: rowsOf(o.alternativas).map((a, j) => ({
      key: `${prefix}a${j}`,
      original: a,
      values: decisionAlternativeValues(a, `${prefix}a${j}`),
    })),
    elegida: str(o.elegida),
    criterioDeterminante: str(o.criterio_determinante),
    datoPendiente: str(o.dato_pendiente),
    sustituye: str(o.sustituye),
  };
}

function decisionCriterionValues(o: Obj): DecisionCriterionValues {
  return { id: str(o.id), nombre: str(o.nombre), descripcion: str(o.descripcion), peso: str(o.peso), unidad: str(o.unidad) };
}

function decisionDatumValues(o: Obj): DecisionDatumValues {
  return { criterio_id: str(o.criterio_id), valor: str(o.valor), unidad: str(o.unidad), tipo: str(o.tipo), nota: str(o.nota) };
}

function decisionAlternativeValues(o: Obj, prefix = "da"): DecisionAlternativeValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    descripcion: str(o.descripcion),
    datos: rowsOf(o.datos).map((x, k) => ({ key: `${prefix}x${k}`, original: x, values: decisionDatumValues(x) })),
    refIds: strings(o.ref_ids),
  };
}

function workPackageValues(o: Obj): WorkPackageValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    owner: str(o.owner),
    entrega: str(o.entrega),
    node_ids: strings(o.node_ids),
    parent_id: str(o.parent_id),
    descripcion: str(o.descripcion),
  };
}

function measureValues(o: Obj): MeasureValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    clase: str(o.clase),
    qoi: str(o.qoi),
    op: str(o.op),
    unidad: str(o.unidad),
    umbral: str(o.umbral),
    objetivo: str(o.objetivo),
    ref_id: str(o.ref_id),
    descripcion: str(o.descripcion),
  };
}

function variantOriginValues(o: Obj): VariantOriginValues {
  return { id: str(o.id), nombre: str(o.nombre), descripcion: str(o.descripcion), baseline_ref: str(o.baseline_ref) };
}

/** Copia de los flujos de una función: sólo los objetos, cada uno copiado (no se comparte con el spec). */
function copyFlows(list: unknown): FunctionFlowJson[] {
  return rowsOf(list).map((f) => ({ ...f }) as FunctionFlowJson);
}

function functionValues(o: Obj): FunctionValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    descripcion: str(o.descripcion),
    parent_id: str(o.parent_id),
    entradas: copyFlows(o.entradas),
    salidas: copyFlows(o.salidas),
    estado: str(o.estado),
    mode_ids: strings(o.mode_ids),
  };
}

function logicalElementValues(o: Obj): LogicalElementValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    descripcion: str(o.descripcion),
    parent_id: str(o.parent_id),
    owner: str(o.owner),
    estado: str(o.estado),
  };
}

function archAllocationValues(o: Obj): ArchAllocationValues {
  return {
    id: str(o.id),
    source_id: str(o.source_id),
    source_kind: str(o.source_kind),
    target_id: str(o.target_id),
    target_kind: str(o.target_kind),
    rationale: str(o.rationale),
  };
}

function variableRows(list: unknown, prefix: string): FormRow<VariableValues>[] {
  return rowsOf(list).map((v, j) => ({
    key: `${prefix}v${j}`,
    original: v,
    values: {
      nombre: str(v.nombre),
      from_output: str(v.from_output),
      to_input: str(v.to_input),
      unit: str(v.unit),
      tol: str(v.tol),
    },
  }));
}

/** Valores de una interfaz; `prefix` da las claves de sus variables. */
function interfaceValues(o: Obj, prefix = "i"): InterfaceValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    descripcion: str(o.descripcion),
    from_node: str(o.from_node),
    to_node: str(o.to_node),
    variables: variableRows(o.variables, prefix),
    from_port: str(o.from_port),
    to_port: str(o.to_port),
    flujo: str(o.flujo),
  };
}

function portValues(o: Obj): PortValues {
  return {
    id: str(o.id),
    node_id: str(o.node_id),
    nombre: str(o.nombre),
    direccion: str(o.direccion),
    flujo: str(o.flujo),
    unidad: str(o.unidad),
    descripcion: str(o.descripcion),
  };
}

function sourceValues(src: unknown): ExternalSourceValues {
  const s = isObj(src) ? src : {};
  return {
    cita: str(s.cita),
    attachment_id: str(s.attachment_id),
    research_file: str(s.research_file),
    pagina: str(s.pagina),
    tabla: str(s.tabla),
    figura: str(s.figura),
  };
}

function magnitudeValues(o: Obj): ExternalMagnitudeValues {
  return {
    nombre: str(o.nombre),
    valor: str(o.valor),
    unidad: str(o.unidad),
    descripcion: str(o.descripcion),
    ...sourceValues(o.source),
  };
}

function isScalar(v: unknown): v is string | number | boolean | null {
  return v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
}

function paramEntries(v: unknown): ExternalParamEntry[] {
  if (!isObj(v)) return [];
  return Object.entries(v)
    .filter(([, x]) => isScalar(x))
    .map(([clave, valor]) => ({ clave, valor: valor as ExternalParamEntry["valor"] }));
}

function magnitudeRows(list: unknown, prefix: string): FormRow<ExternalMagnitudeValues>[] {
  return rowsOf(list).map((m, j) => ({ key: `${prefix}m${j}`, original: m, values: magnitudeValues(m) }));
}

function externalValues(o: Obj, prefix = "ec"): ExternalComponentValues {
  return {
    id: str(o.id),
    node_id: str(o.node_id),
    kind: str(o.kind),
    referencia: str(o.referencia),
    proveedor: str(o.proveedor),
    parametros: paramEntries(o.parametros),
    magnitudes: magnitudeRows(o.magnitudes, prefix),
    descripcion: str(o.descripcion),
    ...sourceValues(o.source),
  };
}

function integrationValues(o: Obj): IntegrationStepValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    node_ids: strings(o.node_ids),
    interface_ids: strings(o.interface_ids),
    predecesor_ids: strings(o.predecesor_ids),
    descripcion: str(o.descripcion),
    estado: "estado" in o ? str(o.estado) : "planificada",
    evidencia_esperada: str(o.evidencia_esperada),
  };
}

function portRows(list: unknown): FormRow<PortValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `pt${i}`, original: o, values: portValues(o) }));
}

function externalRows(list: unknown): FormRow<ExternalComponentValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `ec${i}`, original: o, values: externalValues(o, `ec${i}`) }));
}

function integrationRows(list: unknown): FormRow<IntegrationStepValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `is${i}`, original: o, values: integrationValues(o) }));
}

/**
 * Entradas del punto de operación de un modo en el orden del spec. La fila original es `{clave, valor}`
 * con el valor crudo, para devolverlo tal cual si el control no cambia (no se reescribe `0.10` como `0.1`).
 */
function modePointRows(v: unknown, prefix: string): FormRow<ModePointValues>[] {
  if (!isObj(v)) return [];
  return Object.entries(v)
    .filter(([, x]) => typeof x === "string" || typeof x === "number")
    .map(([clave, valor], j) => ({
      key: `${prefix}p${j}`,
      original: { clave, valor },
      values: { clave, valor: str(valor), numerico: typeof valor === "number" },
    }));
}

function modeValues(o: Obj, prefix = "md"): ModeValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    descripcion: str(o.descripcion),
    inicial: o.inicial === true,
    estado: str(o.estado),
    punto_operacion: modePointRows(o.punto_operacion, prefix),
    magnitudes: magnitudeRows(o.magnitudes, prefix),
  };
}

function transitionValues(o: Obj): TransitionValues {
  return {
    id: str(o.id),
    from_mode: str(o.from_mode),
    to_mode: str(o.to_mode),
    trigger: str(o.trigger),
    guard: str(o.guard),
    descripcion: str(o.descripcion),
  };
}

function modeRows(list: unknown): FormRow<ModeValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `md${i}`, original: o, values: modeValues(o, `md${i}`) }));
}

function transitionRows(list: unknown): FormRow<TransitionValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `tr${i}`, original: o, values: transitionValues(o) }));
}

function relationValues(o: Obj): RelationValues {
  return {
    id: str(o.id),
    tipo: str(o.tipo),
    source_id: str(o.source_id),
    source_section: str(o.source_section),
    target_id: str(o.target_id),
    target_section: str(o.target_section),
    rationale: str(o.rationale),
  };
}

function hookSignalValues(o: Obj): HookSignalValues {
  return {
    tipo: str(o.tipo),
    ref: str(o.ref),
    node_id: str(o.node_id),
    unidad: str(o.unidad),
    descripcion: str(o.descripcion),
  };
}

function hookSignalRows(list: unknown, prefix: string): FormRow<HookSignalValues>[] {
  return rowsOf(list).map((o, j) => ({ key: `${prefix}${j}`, original: o, values: hookSignalValues(o) }));
}

function hookContractValues(o: Obj, prefix = "hc"): HookContractValues {
  return {
    hook: str(o.hook),
    inputs: hookSignalRows(o.inputs, `${prefix}i`),
    outputs: hookSignalRows(o.outputs, `${prefix}o`),
    descripcion: str(o.descripcion),
  };
}

function relationRows(list: unknown): FormRow<RelationValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `rl${i}`, original: o, values: relationValues(o) }));
}

function hookContractRows(list: unknown): FormRow<HookContractValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `hc${i}`, original: o, values: hookContractValues(o, `hc${i}`) }));
}

function needRows(list: unknown): FormRow<NeedValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `n${i}`, original: o, values: needValues(o) }));
}

function verificationRows(list: unknown): FormRow<VerificationValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `v${i}`, original: o, values: verificationValues(o) }));
}

function decisionRows(list: unknown): FormRow<DecisionValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `d${i}`, original: o, values: decisionValues(o, `d${i}`) }));
}

function workPackageRows(list: unknown): WorkPackageRow[] {
  return rowsOf(list).map((o, i) => ({ key: `wp${i}`, original: o, values: workPackageValues(o) }));
}

function measureRows(list: unknown): MeasureRow[] {
  return rowsOf(list).map((o, i) => ({ key: `me${i}`, original: o, values: measureValues(o) }));
}

function variantRows(list: unknown): VariantOriginRow[] {
  return rowsOf(list).map((o, i) => ({ key: `vr${i}`, original: o, values: variantOriginValues(o) }));
}

function lifecycleCriterionValues(o: Obj): LifecycleCriterionValues {
  return {
    id: str(o.id),
    momento: "momento" in o ? str(o.momento) : "salida",
    texto: str(o.texto),
    regla: str(o.regla),
    efecto: "efecto" in o ? str(o.efecto) : "bloquea",
  };
}

function lifecycleGateValues(o: Obj, prefix = "lg"): LifecycleGateValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    plantilla: str(o.plantilla),
    margen_pct: str(o.margen_pct),
    criterios: rowsOf(o.criterios).map((c, j) => ({ key: `${prefix}c${j}`, original: c, values: lifecycleCriterionValues(c) })),
  };
}

function lifecycleStageValues(o: Obj): LifecycleStageValues {
  return { id: str(o.id), nombre: str(o.nombre), descripcion: str(o.descripcion), gate_ids: strings(o.gate_ids) };
}

function lifecycleValues(o: Obj): LifecycleValues {
  return {
    etapas: rowsOf(o.etapas).map((x, i) => ({ key: `ls${i}`, original: x, values: lifecycleStageValues(x) })),
    gates: rowsOf(o.gates).map((x, i) => ({ key: `lg${i}`, original: x, values: lifecycleGateValues(x, `lg${i}`) })),
  };
}

function lifecycleRow(value: unknown): FormRow<LifecycleValues> | null {
  return isObj(value) ? { key: LIFECYCLE_ROW, original: value, values: lifecycleValues(value) } : null;
}

function asBuiltComponentValues(o: Obj, prefix = "ac"): AsBuiltComponentValues {
  return { id: str(o.id), node_id: str(o.node_id), descripcion: str(o.descripcion), magnitudes: magnitudeRows(o.magnitudes, prefix) };
}

function asBuiltValues(o: Obj): AsBuiltValues {
  return {
    baseline_ref: str(o.baseline_ref),
    notas: str(o.notas),
    componentes: rowsOf(o.componentes).map((x, i) => ({ key: `ac${i}`, original: x, values: asBuiltComponentValues(x, `ac${i}`) })),
  };
}

function asBuiltRow(value: unknown): FormRow<AsBuiltValues> | null {
  return isObj(value) ? { key: AS_BUILT_ROW, original: value, values: asBuiltValues(value) } : null;
}

function deliveryItemValues(o: Obj): DeliveryItemValues {
  return {
    id: str(o.id),
    titulo: str(o.titulo),
    obligatorio: o.obligatorio !== false,
    owner: str(o.owner),
    ref_ids: strings(o.ref_ids),
    descripcion: str(o.descripcion),
  };
}

function incidentValues(o: Obj): IncidentValues {
  return {
    id: str(o.id),
    titulo: str(o.titulo),
    descripcion: str(o.descripcion),
    severidad: str(o.severidad),
    mode_ids: strings(o.mode_ids),
    requirement_ids: strings(o.requirement_ids),
    ref_ids: strings(o.ref_ids),
  };
}

function maintenanceTaskValues(o: Obj): MaintenanceTaskValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    node_ids: strings(o.node_ids),
    intervalo: str(o.intervalo),
    descripcion: str(o.descripcion),
  };
}

function disposalTaskValues(o: Obj): DisposalTaskValues {
  return {
    id: str(o.id),
    nombre: str(o.nombre),
    node_ids: strings(o.node_ids),
    normativa: str(o.normativa),
    descripcion: str(o.descripcion),
  };
}

function supplierSpecValues(o: Obj): SupplierSpecValues {
  return {
    id: str(o.id),
    proveedor: str(o.proveedor),
    node_ids: strings(o.node_ids),
    requirement_ids: strings(o.requirement_ids),
    interface_ids: strings(o.interface_ids),
    descripcion: str(o.descripcion),
  };
}

function deliveryRows(list: unknown): DeliveryItemRow[] {
  return rowsOf(list).map((o, i) => ({ key: `de${i}`, original: o, values: deliveryItemValues(o) }));
}

function incidentRows(list: unknown): IncidentRow[] {
  return rowsOf(list).map((o, i) => ({ key: `in${i}`, original: o, values: incidentValues(o) }));
}

function maintenanceRows(list: unknown): MaintenanceTaskRow[] {
  return rowsOf(list).map((o, i) => ({ key: `mt${i}`, original: o, values: maintenanceTaskValues(o) }));
}

function disposalRows(list: unknown): DisposalTaskRow[] {
  return rowsOf(list).map((o, i) => ({ key: `dt${i}`, original: o, values: disposalTaskValues(o) }));
}

function supplierRows(list: unknown): SupplierSpecRow[] {
  return rowsOf(list).map((o, i) => ({ key: `sp${i}`, original: o, values: supplierSpecValues(o) }));
}

/** Las siete secciones de la fase 26 de una spec (o del `specExtras` de un borrador anterior). */
function lifecycleSections(s: Obj): Pick<SystemForm, (typeof LIFECYCLE_SECTIONS)[number]> {
  return {
    lifecycle: lifecycleRow(s.lifecycle),
    as_built: asBuiltRow(s.as_built),
    delivery_items: deliveryRows(s.delivery_items),
    incidents: incidentRows(s.incidents),
    maintenance_tasks: maintenanceRows(s.maintenance_tasks),
    disposal_tasks: disposalRows(s.disposal_tasks),
    supplier_specs: supplierRows(s.supplier_specs),
  };
}

function rowsOf(list: unknown): Obj[] {
  return Array.isArray(list) ? list.filter(isObj) : [];
}

function missionRow(value: unknown): FormRow<MissionValues> | null {
  return isObj(value) ? { key: MISSION_ROW, original: value, values: missionValues(value) } : null;
}

function stakeholderRows(list: unknown): FormRow<StakeholderValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `sh${i}`, original: o, values: stakeholderValues(o) }));
}

function moeRows(list: unknown): FormRow<MoeValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `mo${i}`, original: o, values: moeValues(o) }));
}

function scenarioRows(list: unknown): FormRow<ScenarioValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `sc${i}`, original: o, values: scenarioValues(o) }));
}

function validationRows(list: unknown): FormRow<ValidationCaseValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `va${i}`, original: o, values: validationCaseValues(o) }));
}

function functionRows(list: unknown): FormRow<FunctionValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `fn${i}`, original: o, values: functionValues(o) }));
}

function logicalElementRows(list: unknown): FormRow<LogicalElementValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `le${i}`, original: o, values: logicalElementValues(o) }));
}

function archAllocationRows(list: unknown): FormRow<ArchAllocationValues>[] {
  return rowsOf(list).map((o, i) => ({ key: `aa${i}`, original: o, values: archAllocationValues(o) }));
}

/**
 * Formulario precargado con una versión publicada (D-334). `origin` guarda la referencia exacta
 * (versión, sha256 y fecha) contra la que la revisión pedirá el diff.
 */
export function formFromSpec(
  spec: SystemSpecJson,
  origin: FormOrigin | null,
  registryName: string,
  version: string,
): SystemForm {
  const s = spec as Obj;
  const specExtras: Obj = {};
  for (const k of Object.keys(s)) {
    if (!(EDITED_SPEC as readonly string[]).includes(k)) specExtras[k] = s[k];
  }
  return {
    registryName,
    version,
    origin,
    sysSchemaVersion: str(s.sys_schema_version),
    general: { nombre: str(s.nombre), descripcion: str(s.descripcion) },
    tree: rowsOf(s.product_tree).map((o, i) => ({ key: `t${i}`, original: o, values: treeValues(o) })),
    needs: needRows(s.needs),
    requirements: rowsOf(s.requirements).map((o, i) => ({ key: `r${i}`, original: o, values: requirementValues(o) })),
    interfaces: rowsOf(s.interfaces).map((o, i) => ({ key: `i${i}`, original: o, values: interfaceValues(o, `i${i}`) })),
    budgets: rowsOf(s.budgets).map((o, i) => ({
      key: `b${i}`,
      original: o,
      values: {
        id: str(o.id),
        parametro: str(o.parametro),
        unit: str(o.unit),
        total: str(o.total),
        contingencia_pct: str(o.contingencia_pct),
        asignaciones: rowsOf(o.asignaciones).map((a, j) => ({
          key: `b${i}a${j}`,
          original: a,
          values: { node_id: str(a.node_id), valor: str(a.valor) },
        })),
      },
    })),
    verifications: verificationRows(s.verifications),
    decisions: decisionRows(s.decisions),
    mission: missionRow(s.mission),
    stakeholders: stakeholderRows(s.stakeholders),
    moes: moeRows(s.moes),
    scenarios: scenarioRows(s.scenarios),
    validations: validationRows(s.validations),
    functions: functionRows(s.functions),
    logical_elements: logicalElementRows(s.logical_elements),
    allocations_arch: archAllocationRows(s.allocations_arch),
    ports: portRows(s.ports),
    external_components: externalRows(s.external_components),
    integration_steps: integrationRows(s.integration_steps),
    modes: modeRows(s.modes),
    mode_transitions: transitionRows(s.mode_transitions),
    relations: relationRows(s.relations),
    hookContracts: hookContractRows(s.hook_contracts),
    work_packages: workPackageRows(s.work_packages),
    measures: measureRows(s.measures),
    variants: variantRows(s.variants),
    ...lifecycleSections(s),
    specExtras,
    specKeys: Object.keys(s),
  };
}

// ── Formulario → spec ────────────────────────────────────────────────────────

/**
 * ¿La hoja original sigue siendo la misma que la del formulario (mismo tipo y misma referencia)?
 * Los campos que dependen del modelo (`base_cfg`, `huella`…) sólo valen para esa referencia: si
 * cambia `ref` o `model_id`, conservarlos haría correr el modelo nuevo con la configuración del
 * anterior (CR-01).
 */
function sameLeaf(prev: Obj, kind: string, leafRef: string): boolean {
  if (prev.kind !== kind) return false;
  if (kind === "domain_model") return prev.ref === leafRef;
  if (kind === "phy_model") return prev.model_id === leafRef;
  return true; // `kind` opaco: el formulario no edita su referencia.
}

/** Hoja según el tipo elegido; misma hoja que la original (tipo y referencia) → conserva sus otros campos. */
function leafOut(v: TreeValues, o: Obj | null): unknown {
  const kind = v.leafKind.trim();
  if (kind === "") return null;
  const prev = o && isObj(o.component) ? o.component : null;
  if (prev && sameLeaf(prev, kind, v.leafRef)) {
    return prev; // misma referencia (o `kind` opaco que este formulario no sabe editar): intacta.
  }
  if (kind === "domain_model") return { kind, ref: v.leafRef };
  if (kind === "phy_model") return { kind, model_id: v.leafRef };
  return { kind };
}

function treeOut(row: FormRow<TreeValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "nivel", v.nivel, o);
  put(out, "parent_id", refOrNull(v.parent_id), o);
  put(out, "trl", num(v.trl), o);
  put(out, "component", leafOut(v, o), o);
  return out;
}

/**
 * `source` opcional de una fila (`ParamSource`): si existe tiene que decir algo, así que una cita
 * borrada sin nada más la quita (nula); cambiar la cita conserva `doi`, `url`, `pagina`… (D-415).
 */
function sourceOut(out: Obj, o: Obj | null, cita: string): void {
  const srcBase = o && isObj(o.source) ? o.source : null;
  const s: Obj = { ...(srcBase ?? {}) };
  put(s, "cita", cita, srcBase);
  const keep = srcBase !== null && cita === str(srcBase.cita);
  put(out, "source", keep ? srcBase : Object.values(s).some(meaningful) ? s : null, o);
}

function needOut(row: FormRow<NeedValues>, schema20: boolean): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "texto", v.texto, o);
  put(out, "stakeholder", v.stakeholder, o);
  put(out, "rationale", v.rationale, o);
  put(out, "estado", refOrNull(v.estado), o);
  put(out, "prioridad", refOrNull(v.prioridad), o);
  sourceOut(out, o, v.cita);
  if (schema20) {
    put(out, "stakeholder_ids", [...v.stakeholder_ids], o);
    put(out, "owner", v.owner === "" ? null : v.owner, o);
  }
  return out;
}

/** Misión a publicar, o `null` si está vacía (entonces no se escribe, D-415). */
function missionOut(row: FormRow<MissionValues> | null): Obj | null {
  if (!row || isMissionEmpty(row.values)) return null;
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "problema", v.problema, o);
  put(out, "limites", v.limites, o);
  put(out, "objetivos", cleanList(v.objetivos), o);
  put(out, "supuestos", cleanList(v.supuestos), o);
  put(out, "restricciones", cleanList(v.restricciones), o);
  sourceOut(out, o, v.cita);
  return out;
}

function stakeholderOut(row: FormRow<StakeholderValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "rol", v.rol, o);
  put(out, "intereses", cleanList(v.intereses), o);
  put(out, "prioridad", refOrNull(v.prioridad), o);
  putDefault(out, "estado", v.estado, o, "activo");
  sourceOut(out, o, v.cita);
  return out;
}

function moeOut(row: FormRow<MoeValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "descripcion", v.descripcion, o);
  put(out, "qoi", refOrNull(v.qoi), o);
  put(out, "op", refOrNull(v.op), o);
  put(out, "unidad", refOrNull(v.unidad), o);
  put(out, "umbral", num(v.umbral), o);
  put(out, "objetivo", num(v.objetivo), o);
  put(out, "tol", num(v.tol), o);
  put(out, "need_ids", [...v.need_ids], o);
  put(out, "estado", refOrNull(v.estado), o);
  sourceOut(out, o, v.cita);
  return out;
}

function scenarioOut(row: FormRow<ScenarioValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "descripcion", v.descripcion, o);
  put(out, "actor_ids", [...v.actor_ids], o);
  put(out, "pasos", cleanList(v.pasos), o);
  put(out, "need_ids", [...v.need_ids], o);
  // Hitos ordenados (D-466, D-467): sólo se quitan los blancos; el orden y las repeticiones son contenido.
  putModeIds(out, cleanList(v.mode_ids), o);
  put(out, "estado", refOrNull(v.estado), o);
  sourceOut(out, o, v.cita);
  return out;
}

function validationCaseOut(row: FormRow<ValidationCaseValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "need_ids", [...v.need_ids], o);
  put(out, "moe_ids", [...v.moe_ids], o);
  put(out, "scenario_ids", [...v.scenario_ids], o);
  put(out, "metodo", v.metodo, o);
  put(out, "criterio", v.criterio, o);
  put(out, "descripcion", v.descripcion, o);
  putDefault(out, "estado", v.estado, o, "planificada");
  put(out, "owner", v.owner === "" ? null : v.owner, o);
  return out;
}

function requirementOut(row: FormRow<RequirementValues>, schema11: boolean, schema20: boolean): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "texto", v.texto, o);
  put(out, "parent_id", refOrNull(v.parent_id), o);
  put(out, "allocated_to", [...v.allocated_to], o);
  put(out, "tipo", v.tipo, o);
  put(out, "metodo", schema11 ? refOrNull(v.metodo) : v.metodo, o);
  if (v.hasQuantity) {
    const base = o && isObj(o.quantity) ? o.quantity : null;
    const q: Obj = { ...(base ?? {}) };
    put(q, "qoi", refOrNull(v.qoi), base);
    put(q, "output_path", refOrNull(v.output_path), base);
    q.op = v.op;
    q.value = num(v.value);
    q.unit = v.unit;
    put(q, "tol", num(v.tol), base);
    out.quantity = q;
  } else {
    put(out, "quantity", null, o);
  }
  const srcBase = o && isObj(o.source) ? o.source : null;
  if (!srcBase && o && "source" in o && v.cita === "") {
    // `source` original no era un objeto (p. ej. null) y no se ha escrito cita: se deja igual.
  } else {
    const s: Obj = { ...(srcBase ?? {}) };
    put(s, "cita", v.cita, srcBase);
    out.source = s;
  }
  put(out, "kpp", v.kpp, o);
  put(out, "threshold", num(v.threshold), o);
  put(out, "objective", num(v.objective), o);
  if (schema11) {
    put(out, "need_ids", [...v.need_ids], o);
    put(out, "estado", refOrNull(v.estado), o);
    put(out, "prioridad", refOrNull(v.prioridad), o);
    put(out, "estabilidad", refOrNull(v.estabilidad), o);
    put(out, "owner", v.owner === "" ? null : v.owner, o);
  }
  if (schema20) {
    put(out, "moe_ids", [...v.moe_ids], o);
    put(out, "function_ids", [...v.function_ids], o);
    putModeIds(out, cleanList(v.mode_ids), o);
  }
  return out;
}

function functionOut(row: FormRow<FunctionValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "descripcion", v.descripcion, o);
  put(out, "parent_id", refOrNull(v.parent_id), o);
  // Copias: el spec publicado no comparte objetos con el formulario.
  put(out, "entradas", v.entradas.map((f) => ({ ...f })), o);
  put(out, "salidas", v.salidas.map((f) => ({ ...f })), o);
  put(out, "estado", refOrNull(v.estado), o);
  putModeIds(out, cleanList(v.mode_ids), o);
  return out;
}

/**
 * Valor de una entrada del punto de operación: el crudo original si el control no cambió; si no, número
 * (`null` si está vacío o no es finito, para que el servidor lo rechace) o el texto tal cual.
 */
function modePointValue(row: FormRow<ModePointValues>): number | string | null {
  const o = row.original;
  const v = row.values;
  if (o && o.clave === v.clave && str(o.valor) === v.valor && (typeof o.valor === "number") === v.numerico) {
    return o.valor as number | string;
  }
  return v.numerico ? num(v.valor) : v.valor;
}

function modeOut(row: FormRow<ModeValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "descripcion", v.descripcion, o);
  put(out, "inicial", v.inicial, o);
  const point: Obj = {};
  for (const p of v.punto_operacion) if (p.values.clave.trim() !== "") point[p.values.clave] = modePointValue(p);
  // Sin entradas no aparece la clave si el original no la traía (como `parametros` de una hoja sin modelo).
  if (o && !("punto_operacion" in o) && Object.keys(point).length === 0) delete out.punto_operacion;
  else out.punto_operacion = point;
  put(out, "magnitudes", v.magnitudes.map(magnitudeOut), o);
  put(out, "estado", refOrNull(v.estado), o);
  return out;
}

function transitionOut(row: FormRow<TransitionValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "from_mode", v.from_mode, o);
  put(out, "to_mode", v.to_mode, o);
  put(out, "trigger", v.trigger, o);
  put(out, "guard", v.guard, o);
  put(out, "descripcion", v.descripcion, o);
  return out;
}

/**
 * Referencia opcional (fase 24: sección de un extremo, `node_id` o `unidad` de una señal). Con texto se
 * escribe; vacía nunca sale como `""`: queda `null` si el original traía `null` (ida y vuelta) y si no, la
 * clave no aparece (también en una fila nueva).
 */
function putOptionalRef(out: Obj, key: string, value: string, original: Obj | null): void {
  if (value.trim() !== "") {
    out[key] = value;
    return;
  }
  if (original && key in original && original[key] === null) {
    out[key] = null;
    return;
  }
  delete out[key];
}

/** Texto con valor por defecto `""` (`rationale`, `descripcion`): vacío sólo aparece si el original traía la clave. */
function putText(out: Obj, key: string, value: string, original: Obj | null): void {
  if (value === "" && !(original && key in original)) {
    delete out[key];
    return;
  }
  out[key] = value;
}

function relationOut(row: FormRow<RelationValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  // Id, tipo y extremos salen tal cual, también vacíos: una fila a medias la juzga el servidor (D-488).
  put(out, "id", v.id, o);
  put(out, "tipo", v.tipo, o);
  put(out, "source_id", v.source_id, o);
  put(out, "target_id", v.target_id, o);
  putOptionalRef(out, "source_section", v.source_section, o);
  putOptionalRef(out, "target_section", v.target_section, o);
  putText(out, "rationale", v.rationale, o);
  return out;
}

function hookSignalOut(row: FormRow<HookSignalValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "tipo", v.tipo, o);
  put(out, "ref", v.ref, o);
  putOptionalRef(out, "node_id", v.node_id, o);
  putOptionalRef(out, "unidad", v.unidad, o);
  putText(out, "descripcion", v.descripcion, o);
  return out;
}

function hookContractOut(row: FormRow<HookContractValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "hook", v.hook, o);
  put(out, "inputs", v.inputs.map(hookSignalOut), o);
  put(out, "outputs", v.outputs.map(hookSignalOut), o);
  putText(out, "descripcion", v.descripcion, o);
  return out;
}

function logicalElementOut(row: FormRow<LogicalElementValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "descripcion", v.descripcion, o);
  put(out, "parent_id", refOrNull(v.parent_id), o);
  put(out, "owner", v.owner === "" ? null : v.owner, o);
  put(out, "estado", refOrNull(v.estado), o);
  return out;
}

function archAllocationOut(row: FormRow<ArchAllocationValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "source_id", v.source_id, o);
  put(out, "source_kind", v.source_kind, o);
  put(out, "target_id", v.target_id, o);
  put(out, "target_kind", v.target_kind, o);
  put(out, "rationale", v.rationale, o);
  return out;
}

function verificationOut(row: FormRow<VerificationValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "requirement_ids", [...v.requirement_ids], o);
  put(out, "metodo", v.metodo, o);
  put(out, "descripcion", v.descripcion, o);
  putDefault(out, "estado", v.estado, o, "planificada");
  put(out, "owner", v.owner === "" ? null : v.owner, o);
  return out;
}

/**
 * Lista con valor por defecto `[]` (fase 25): vacía sólo aparece si el original traía la clave, tampoco en
 * una fila nueva. Así las claves de quasar.6 (`datos`, `ref_ids` de una alternativa) y las listas de una
 * fila nueva no ganan una clave sin contenido.
 */
function putList(out: Obj, key: string, value: unknown[], original: Obj | null): void {
  if (value.length === 0 && !(original && key in original)) {
    delete out[key];
    return;
  }
  out[key] = value;
}

/**
 * Clave de quasar.6 que el servidor no vuelca vacía (`entrega`, `sustituye`, `criterio_determinante`,
 * `dato_pendiente`, `datos` y `ref_ids` de una alternativa; 25-01): con contenido sale; vacía no sale, salvo
 * que el original traiga ya ese mismo vacío (ida y vuelta exacta). Vaciar un valor que el original traía
 * quita la clave en vez de dejar `""`.
 */
function putSparse(out: Obj, key: string, value: string | unknown[], original: Obj | null): void {
  const empty = Array.isArray(value) ? value.length === 0 : value.trim() === "";
  if (!empty) {
    out[key] = value;
    return;
  }
  const prev = original && key in original ? original[key] : undefined;
  if (prev === null || prev === "" || (Array.isArray(prev) && prev.length === 0)) out[key] = prev;
  else delete out[key];
}

/**
 * Número opcional (`peso`, `valor`, `umbral`, `objetivo`): el original tal cual si el control no cambió
 * (no se reescribe la huella); si no, el número, y vacío o no finito no sale (o queda `null` si el original
 * traía `null`).
 */
function putOptionalNumber(out: Obj, key: string, value: string, original: Obj | null): void {
  if (original && key in original && str(original[key]) === value) {
    out[key] = original[key];
    return;
  }
  const n = num(value);
  if (n !== null) {
    out[key] = n;
    return;
  }
  if (original && key in original && original[key] === null) out[key] = null;
  else delete out[key];
}

function decisionCriterionOut(row: DecisionCriterionRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  putText(out, "descripcion", v.descripcion, o);
  putOptionalNumber(out, "peso", v.peso, o);
  putOptionalRef(out, "unidad", v.unidad, o);
  return out;
}

function decisionDatumOut(row: DecisionDatumRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "criterio_id", v.criterio_id, o);
  putOptionalNumber(out, "valor", v.valor, o);
  putOptionalRef(out, "unidad", v.unidad, o);
  put(out, "tipo", v.tipo, o);
  putText(out, "nota", v.nota, o);
  return out;
}

function decisionAlternativeOut(row: DecisionAlternativeRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  putText(out, "descripcion", v.descripcion, o);
  putSparse(out, "datos", v.datos.map(decisionDatumOut), o);
  putSparse(out, "ref_ids", cleanList(v.refIds), o);
  return out;
}

function decisionOut(row: FormRow<DecisionValues>, schema20: boolean): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "titulo", v.titulo, o);
  put(out, "texto", v.texto, o);
  put(out, "rationale", v.rationale, o);
  putDefault(out, "estado", v.estado, o, "propuesta");
  put(out, "fecha", refOrNull(v.fecha), o);
  put(out, "ref_ids", [...v.ref_ids], o);
  if (schema20) {
    // Tabla de alternativas (D-506..D-509): la `Decision` de 1.1 es estricta, así que sólo en 2.0. Las claves
    // de quasar.6 vacías no salen (el servidor tampoco las vuelca).
    putList(out, "criterios", v.criterios.map(decisionCriterionOut), o);
    putList(out, "alternativas", v.alternativas.map(decisionAlternativeOut), o);
    putOptionalRef(out, "elegida", v.elegida, o);
    putSparse(out, "criterio_determinante", v.criterioDeterminante, o);
    putSparse(out, "dato_pendiente", v.datoPendiente, o);
    putSparse(out, "sustituye", v.sustituye, o);
  }
  return out;
}

function workPackageOut(row: WorkPackageRow): Obj {
  const o = row.original;
  const v = row.values;
  // `estado` no se edita (D-512, T-25-2002): sale el del original, o ninguno en un paquete nuevo.
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  putOptionalRef(out, "parent_id", v.parent_id, o);
  putList(out, "node_ids", cleanList(v.node_ids), o);
  putOptionalRef(out, "owner", v.owner, o);
  putText(out, "descripcion", v.descripcion, o);
  putSparse(out, "entrega", v.entrega, o);
  return out;
}

function measureOut(row: MeasureRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "clase", v.clase, o);
  putOptionalRef(out, "qoi", v.qoi, o);
  putOptionalRef(out, "op", v.op, o);
  putOptionalRef(out, "unidad", v.unidad, o);
  putOptionalNumber(out, "umbral", v.umbral, o);
  putOptionalNumber(out, "objetivo", v.objetivo, o);
  putOptionalRef(out, "ref_id", v.ref_id, o);
  putText(out, "descripcion", v.descripcion, o);
  return out;
}

function variantOut(row: VariantOriginRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  putText(out, "descripcion", v.descripcion, o);
  putOptionalRef(out, "baseline_ref", v.baseline_ref, o);
  return out;
}

/** El texto del original tal cual si el control no lo cambió, aunque sea vacío o sólo espacios (D-334). */
function keepText(out: Obj, key: string, value: string, original: Obj | null): boolean {
  if (!original || !(key in original) || original[key] !== value) return false;
  out[key] = value;
  return true;
}

function lifecycleCriterionOut(row: LifecycleCriterionRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  putDefault(out, "momento", v.momento, o, "salida");
  put(out, "texto", v.texto, o);
  // Sin control lo confirma una persona: `null`, nunca `""` (el servidor lo tomaría por un control inexistente).
  put(out, "regla", refOrNull(v.regla), o);
  putDefault(out, "efecto", v.efecto, o, "bloquea");
  return out;
}

function lifecycleGateOut(row: LifecycleGateRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "plantilla", refOrNull(v.plantilla), o);
  putList(out, "criterios", v.criterios.map(lifecycleCriterionOut), o);
  putOptionalNumber(out, "margen_pct", v.margen_pct, o);
  return out;
}

function lifecycleStageOut(row: LifecycleStageRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  putText(out, "descripcion", v.descripcion, o);
  putList(out, "gate_ids", cleanList(v.gate_ids), o);
  return out;
}

/** `lifecycle`, o `null` si la spec no lo traía y sigue sin etapas ni gates. */
function lifecycleOut(row: FormRow<LifecycleValues> | null): Obj | null {
  if (!row) return null;
  const o = row.original;
  const { etapas, gates } = row.values;
  if (!o && etapas.length === 0 && gates.length === 0) return null;
  const out: Obj = { ...(o ?? {}) };
  putList(out, "etapas", etapas.map(lifecycleStageOut), o);
  putList(out, "gates", gates.map(lifecycleGateOut), o);
  return out;
}

/** ¿Una ficha as-built nueva en la que todavía no hay nada escrito? No se publica ni pide campos. */
function isAsBuiltEmpty(row: FormRow<AsBuiltValues>): boolean {
  const v = row.values;
  return row.original === null && v.baseline_ref.trim() === "" && v.notas.trim() === "" && v.componentes.length === 0;
}

function asBuiltComponentOut(row: AsBuiltComponentRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "node_id", v.node_id, o);
  putList(out, "magnitudes", v.magnitudes.map(magnitudeOut), o);
  putText(out, "descripcion", v.descripcion, o);
  return out;
}

/** ¿La ficha sigue nombrando la baseline del original? Sólo entonces vale su `baseline_sha256`. */
function sameBaseline(row: FormRow<AsBuiltValues>): boolean {
  return str(row.original?.baseline_ref) === row.values.baseline_ref;
}

function asBuiltOut(row: FormRow<AsBuiltValues> | null): Obj | null {
  if (!row || isAsBuiltEmpty(row)) return null;
  const o = row.original;
  const v = row.values;
  // `desviaciones` no se edita (D-541): sale la del original, o ninguna en una ficha nueva.
  const out: Obj = { ...(o ?? {}) };
  put(out, "baseline_ref", v.baseline_ref, o);
  if (o && "baseline_sha256" in o && !sameBaseline(row)) out.baseline_sha256 = null;
  putList(out, "componentes", v.componentes.map(asBuiltComponentOut), o);
  putText(out, "notas", v.notas, o);
  return out;
}

function deliveryItemOut(row: DeliveryItemRow): Obj {
  const o = row.original;
  const v = row.values;
  // `estado` no se edita en ninguna de estas filas (T-26-52): sale el del original, o ninguno en una nueva.
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "titulo", v.titulo, o);
  putList(out, "ref_ids", cleanList(v.ref_ids), o);
  putText(out, "descripcion", v.descripcion, o);
  // Obligatorio es el valor por defecto y el servidor no lo vuelca: sólo se escribe `false`.
  if (!v.obligatorio) out.obligatorio = false;
  else if (o?.obligatorio === false) delete out.obligatorio;
  if (!keepText(out, "owner", v.owner, o)) putOptionalRef(out, "owner", v.owner, o);
  return out;
}

function incidentOut(row: IncidentRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "titulo", v.titulo, o);
  putText(out, "descripcion", v.descripcion, o);
  putOptionalRef(out, "severidad", v.severidad, o);
  putList(out, "mode_ids", cleanList(v.mode_ids), o);
  putList(out, "requirement_ids", cleanList(v.requirement_ids), o);
  putList(out, "ref_ids", cleanList(v.ref_ids), o);
  return out;
}

function maintenanceTaskOut(row: MaintenanceTaskRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  putList(out, "node_ids", cleanList(v.node_ids), o);
  putText(out, "intervalo", v.intervalo, o);
  putText(out, "descripcion", v.descripcion, o);
  return out;
}

function disposalTaskOut(row: DisposalTaskRow): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  putList(out, "node_ids", cleanList(v.node_ids), o);
  putText(out, "normativa", v.normativa, o);
  putText(out, "descripcion", v.descripcion, o);
  return out;
}

function supplierSpecOut(row: SupplierSpecRow): Obj {
  const o = row.original;
  const v = row.values;
  // `cumplimiento` (la matriz) y `estado` salen del original: los dictámenes son de una persona (D-545).
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  putText(out, "proveedor", v.proveedor, o);
  putList(out, "node_ids", cleanList(v.node_ids), o);
  putList(out, "requirement_ids", cleanList(v.requirement_ids), o);
  putList(out, "interface_ids", cleanList(v.interface_ids), o);
  putText(out, "descripcion", v.descripcion, o);
  return out;
}

function interfaceOut(row: FormRow<InterfaceValues>, schema20: boolean): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "descripcion", v.descripcion, o);
  put(out, "from_node", v.from_node, o);
  put(out, "to_node", v.to_node, o);
  if (schema20) {
    // Sin puerto o sin flujo sale `null`; un flujo sin declarar nunca se inventa (D-448).
    put(out, "from_port", refOrNull(v.from_port), o);
    put(out, "to_port", refOrNull(v.to_port), o);
    put(out, "flujo", refOrNull(v.flujo), o);
  }
  out.variables = v.variables.map((vr) => {
    const vo = vr.original;
    const x: Obj = { ...(vo ?? {}) };
    put(x, "nombre", vr.values.nombre, vo);
    put(x, "from_output", vr.values.from_output, vo);
    put(x, "to_input", vr.values.to_input, vo);
    put(x, "unit", vr.values.unit, vo);
    put(x, "tol", num(vr.values.tol), vo);
    return x;
  });
  return out;
}

function portOut(row: FormRow<PortValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "node_id", v.node_id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "direccion", v.direccion, o);
  put(out, "flujo", refOrNull(v.flujo), o);
  put(out, "unidad", refOrNull(v.unidad), o);
  put(out, "descripcion", v.descripcion, o);
  return out;
}

/**
 * Valor de un localizador: el original si el control no cambió (no se reescribe `"3"` como `3`, que
 * cambiaría la huella de un grupo firmado), si no el valor convertido.
 */
function locatorValue(srcBase: Obj | null, key: string, raw: string, parsed: unknown): unknown {
  if (srcBase && key in srcBase && str(srcBase[key]) === raw) {
    const prev = srcBase[key];
    // `pagina` y `tabla` sólo se conservan si ya eran enteros: nunca se arrastra un texto.
    if (key === "pagina" || key === "tabla") return Number.isSafeInteger(prev) ? prev : parsed;
    return prev;
  }
  return parsed;
}

/**
 * `source` (`ParamSource`) de una hoja sin modelo o de una de sus magnitudes, con `{...original.source}`
 * (así `doi`, `url` y lo que no se edita viajan intactos). `pagina`/`tabla` salen entero o `null`,
 * `figura` entero o texto, `attachment_id` recortado. Una fuente sin `cita`, `doi`, `url`, adjunto ni
 * fichero no es válida (sólo página o tabla no bastan): sale `null`.
 */
function paramSourceOut(out: Obj, o: Obj | null, v: ExternalSourceValues): void {
  const srcBase = o && isObj(o.source) ? o.source : null;
  const s: Obj = { ...(srcBase ?? {}) };
  put(s, "cita", locatorValue(srcBase, "cita", v.cita, v.cita), srcBase);
  put(s, "attachment_id", locatorValue(srcBase, "attachment_id", v.attachment_id, refOrNull(v.attachment_id.trim())), srcBase);
  put(s, "research_file", locatorValue(srcBase, "research_file", v.research_file, refOrNull(v.research_file.trim())), srcBase);
  put(s, "pagina", locatorValue(srcBase, "pagina", v.pagina, parseOptionalInt(v.pagina)), srcBase);
  put(s, "tabla", locatorValue(srcBase, "tabla", v.tabla, parseOptionalInt(v.tabla)), srcBase);
  put(s, "figura", locatorValue(srcBase, "figura", v.figura, parseFigura(v.figura)), srcBase);
  const valid = SOURCE_TEXT_KEYS.some((k) => typeof s[k] === "string" && (s[k] as string).trim() !== "");
  put(out, "source", valid ? s : null, o);
}

function magnitudeOut(row: FormRow<ExternalMagnitudeValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "nombre", v.nombre, o);
  // Valor sin cambios: el float original tal cual (la huella del grupo usa el valor crudo).
  out.valor = o && str(o.valor) === v.valor ? o.valor : num(v.valor);
  put(out, "unidad", v.unidad, o);
  put(out, "descripcion", v.descripcion, o);
  paramSourceOut(out, o, v);
  return out;
}

function externalOut(row: FormRow<ExternalComponentValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "node_id", v.node_id, o);
  put(out, "kind", v.kind, o);
  put(out, "referencia", v.referencia, o);
  put(out, "proveedor", v.proveedor, o);
  const params: Obj = {};
  for (const p of v.parametros) if (p.clave.trim() !== "") params[p.clave] = p.valor;
  // Sin parámetros no aparece la clave si el original no la traía (como `put` con un vacío).
  if (o && !("parametros" in o) && Object.keys(params).length === 0) delete out.parametros;
  else out.parametros = params;
  put(out, "magnitudes", v.magnitudes.map(magnitudeOut), o);
  put(out, "descripcion", v.descripcion, o);
  paramSourceOut(out, o, v);
  return out;
}

function integrationOut(row: FormRow<IntegrationStepValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "nombre", v.nombre, o);
  put(out, "node_ids", cleanList(v.node_ids), o);
  put(out, "interface_ids", cleanList(v.interface_ids), o);
  put(out, "predecesor_ids", cleanList(v.predecesor_ids), o);
  put(out, "descripcion", v.descripcion, o);
  putDefault(out, "estado", v.estado, o, "planificada");
  if (!keepText(out, "evidencia_esperada", v.evidencia_esperada, o)) putSparse(out, "evidencia_esperada", v.evidencia_esperada, o);
  return out;
}

function budgetOut(row: FormRow<BudgetValues>): Obj {
  const o = row.original;
  const v = row.values;
  const out: Obj = { ...(o ?? {}) };
  put(out, "id", v.id, o);
  put(out, "parametro", v.parametro, o);
  put(out, "unit", v.unit, o);
  out.total = num(v.total);
  // `contingencia_pct` no admite null en el esquema (por defecto 0): vacía se omite.
  if (v.contingencia_pct.trim() === "") delete out.contingencia_pct;
  else out.contingencia_pct = num(v.contingencia_pct);
  out.asignaciones = v.asignaciones.map((ar) => {
    const ao = ar.original;
    const x: Obj = { ...(ao ?? {}) };
    put(x, "node_id", ar.values.node_id, ao);
    x.valor = num(ar.values.valor);
    return x;
  });
  return out;
}

/** Spec para `/validate` y `/publish`: filas originales + campos editados (regla de preservación). */
export function specFromForm(form: SystemForm): SystemSpecJson {
  const keys: Obj | null = form.specKeys.length > 0 ? Object.fromEntries(form.specKeys.map((k) => [k, true])) : null;
  const schema11 = is11(form.sysSchemaVersion);
  const schema20 = is20(form.sysSchemaVersion);
  const out: Obj = { ...form.specExtras };
  put(out, "sys_schema_version", form.sysSchemaVersion, keys);
  put(out, "nombre", form.general.nombre, keys);
  put(out, "descripcion", form.general.descripcion, keys);
  put(out, "product_tree", form.tree.map(treeOut), keys);
  put(out, "needs", form.needs.map((r) => needOut(r, schema20)), keys);
  put(out, "requirements", form.requirements.map((r) => requirementOut(r, schema11, schema20)), keys);
  put(out, "interfaces", form.interfaces.map((r) => interfaceOut(r, schema20)), keys);
  put(out, "budgets", form.budgets.map(budgetOut), keys);
  put(out, "verifications", form.verifications.map(verificationOut), keys);
  put(out, "decisions", form.decisions.map((r) => decisionOut(r, schema20)), keys);
  if (schema20) {
    // La misión es opcional: sin contenido sólo se escribe (nula) si la spec copiada traía la clave.
    const mission = missionOut(form.mission);
    if (mission !== null || (keys && "mission" in keys)) out.mission = mission;
    put(out, "stakeholders", form.stakeholders.map(stakeholderOut), keys);
    put(out, "moes", form.moes.map(moeOut), keys);
    put(out, "scenarios", form.scenarios.map(scenarioOut), keys);
    put(out, "validations", form.validations.map(validationCaseOut), keys);
    put(out, "functions", form.functions.map(functionOut), keys);
    put(out, "logical_elements", form.logical_elements.map(logicalElementOut), keys);
    put(out, "allocations_arch", form.allocations_arch.map(archAllocationOut), keys);
    put(out, "ports", form.ports.map(portOut), keys);
    put(out, "external_components", form.external_components.map(externalOut), keys);
    put(out, "integration_steps", form.integration_steps.map(integrationOut), keys);
    put(out, "modes", form.modes.map(modeOut), keys);
    put(out, "mode_transitions", form.mode_transitions.map(transitionOut), keys);
    // Fase 24: sólo las relaciones EXPLÍCITAS; las implícitas las deriva el servidor al leer (D-482).
    put(out, "relations", form.relations.map(relationOut), keys);
    put(out, "hook_contracts", form.hookContracts.map(hookContractOut), keys);
    // Fase 25 (D-512, D-513, D-517): las definiciones; estados y aprobaciones viven en los registros. Vacías
    // sólo salen si la spec copiada traía la clave (un sistema nuevo no gana tres listas vacías).
    putList(out, "work_packages", form.work_packages.map(workPackageOut), keys);
    putList(out, "measures", form.measures.map(measureOut), keys);
    putList(out, "variants", form.variants.map(variantOut), keys);
    // Fase 26: `lifecycle` y `as_built` son objetos opcionales, como la misión: sin contenido sólo se escriben
    // (nulos) si la spec copiada traía la clave. Las cinco listas, igual que las de la fase 25.
    const lifecycle = lifecycleOut(form.lifecycle);
    if (lifecycle !== null || (keys && "lifecycle" in keys)) out.lifecycle = lifecycle;
    const asBuilt = asBuiltOut(form.as_built);
    if (asBuilt !== null || (keys && "as_built" in keys)) out.as_built = asBuilt;
    putList(out, "delivery_items", form.delivery_items.map(deliveryItemOut), keys);
    putList(out, "incidents", form.incidents.map(incidentOut), keys);
    putList(out, "maintenance_tasks", form.maintenance_tasks.map(maintenanceTaskOut), keys);
    putList(out, "disposal_tasks", form.disposal_tasks.map(disposalTaskOut), keys);
    putList(out, "supplier_specs", form.supplier_specs.map(supplierSpecOut), keys);
  }
  return out as SystemSpecJson;
}

// ── Campos que se conservan sin editar ───────────────────────────────────────

export interface PreservedFields {
  spec: string[];
  tree: Record<string, string[]>;
  needs: Record<string, string[]>;
  requirements: Record<string, string[]>;
  interfaces: Record<string, string[]>;
  budgets: Record<string, string[]>;
  verifications: Record<string, string[]>;
  decisions: Record<string, string[]>;
  // 2.0
  mission: string[];
  stakeholders: Record<string, string[]>;
  moes: Record<string, string[]>;
  scenarios: Record<string, string[]>;
  validations: Record<string, string[]>;
  // 2.0, fase 21
  functions: Record<string, string[]>;
  logical_elements: Record<string, string[]>;
  allocations_arch: Record<string, string[]>;
  // 2.0, fase 22
  ports: Record<string, string[]>;
  external_components: Record<string, string[]>;
  integration_steps: Record<string, string[]>;
  // 2.0, fase 23
  modes: Record<string, string[]>;
  mode_transitions: Record<string, string[]>;
  // 2.0, fase 24
  relations: Record<string, string[]>;
  hook_contracts: Record<string, string[]>;
  // 2.0, fase 25 (el `estado` de un paquete sale aquí: no se edita)
  work_packages: Record<string, string[]>;
  measures: Record<string, string[]>;
  variants: Record<string, string[]>;
  // 2.0, fase 26: estados, desviaciones, matriz de cumplimiento y datos de una unidad. Por clave de fila; los de
  // un criterio van en la de su gate.
  lifecycle: Record<string, string[]>;
  as_built: Record<string, string[]>;
  delivery_items: Record<string, string[]>;
  incidents: Record<string, string[]>;
  maintenance_tasks: Record<string, string[]>;
  disposal_tasks: Record<string, string[]>;
  supplier_specs: Record<string, string[]>;
}

/** Claves no editadas de una fila con fuente, más las de su `source` que no son la cita. */
function extraKeysWithSource(o: Obj | null, edited: readonly string[]): string[] {
  const list = extraKeys(o, edited);
  if (o && isObj(o.source)) list.push(...extraKeys(o.source, ["cita"]).map((k) => `source.${k}`));
  return list;
}

/**
 * Claves con contenido del original que el formulario no edita (rutas con punto), para el bloque
 * plegado «Campos que se conservan sin editar (N)». Sólo filas con lista no vacía.
 */
export function preservedFields(form: SystemForm): PreservedFields {
  const res: PreservedFields = {
    spec: [],
    tree: {},
    needs: {},
    requirements: {},
    interfaces: {},
    budgets: {},
    verifications: {},
    decisions: {},
    mission: [],
    stakeholders: {},
    moes: {},
    scenarios: {},
    validations: {},
    functions: {},
    logical_elements: {},
    allocations_arch: {},
    ports: {},
    external_components: {},
    integration_steps: {},
    modes: {},
    mode_transitions: {},
    relations: {},
    hook_contracts: {},
    work_packages: {},
    measures: {},
    variants: {},
    lifecycle: {},
    as_built: {},
    delivery_items: {},
    incidents: {},
    maintenance_tasks: {},
    disposal_tasks: {},
    supplier_specs: {},
  };
  const setRow =(bucket: Record<string, string[]>, key: string, list: string[]) => {
    if (list.length > 0) bucket[key] = list;
  };
  if (form.specKeys.length > 0) {
    res.spec = Object.keys(form.specExtras).filter((k) => form.specKeys.includes(k) && meaningful(form.specExtras[k]));
  }
  for (const row of form.tree) {
    const o = row.original;
    const list = extraKeys(o, EDITED_TREE);
    const leaf = o && isObj(o.component) ? o.component : null;
    if (leaf && sameLeaf(leaf, row.values.leafKind.trim(), row.values.leafRef)) {
      list.push(...extraKeys(leaf, EDITED_LEAF).map((k) => `component.${k}`));
    }
    setRow(res.tree, row.key, list);
  }
  for (const row of form.needs) {
    const o = row.original;
    const list = extraKeys(o, EDITED_NEED);
    if (o && isObj(o.source)) list.push(...extraKeys(o.source, ["cita"]).map((k) => `source.${k}`));
    setRow(res.needs, row.key, list);
  }
  for (const row of form.requirements) {
    const o = row.original;
    const list = extraKeys(o, EDITED_REQ);
    if (o && isObj(o.source)) list.push(...extraKeys(o.source, ["cita"]).map((k) => `source.${k}`));
    if (row.values.hasQuantity && o && isObj(o.quantity)) {
      list.push(...extraKeys(o.quantity, EDITED_QTY).map((k) => `quantity.${k}`));
    }
    setRow(res.requirements, row.key, list);
  }
  for (const row of form.interfaces) {
    const list = extraKeys(row.original, EDITED_IF);
    for (const vr of row.values.variables) {
      list.push(...extraKeys(vr.original, EDITED_VAR).map((k) => `variables[${vr.values.nombre}].${k}`));
    }
    setRow(res.interfaces, row.key, list);
  }
  for (const row of form.budgets) {
    const list = extraKeys(row.original, EDITED_BUDGET);
    for (const ar of row.values.asignaciones) {
      list.push(...extraKeys(ar.original, EDITED_ALLOC).map((k) => `asignaciones[${ar.values.node_id}].${k}`));
    }
    setRow(res.budgets, row.key, list);
  }
  for (const row of form.verifications) setRow(res.verifications, row.key, extraKeys(row.original, EDITED_VERIFICATION));
  // Fase 25: criterios, alternativas y los campos de quasar.6 ya son campos editados de la decisión (su
  // editor es de 25-21); lo que no se edita dentro de ellos (`valoraciones`, `source`) viaja en su original.
  for (const row of form.decisions) setRow(res.decisions, row.key, extraKeys(row.original, EDITED_DECISION));
  if (form.mission) res.mission = extraKeysWithSource(form.mission.original, EDITED_MISSION);
  for (const row of form.stakeholders) setRow(res.stakeholders, row.key, extraKeysWithSource(row.original, EDITED_STAKEHOLDER));
  for (const row of form.moes) setRow(res.moes, row.key, extraKeysWithSource(row.original, EDITED_MOE));
  for (const row of form.scenarios) setRow(res.scenarios, row.key, extraKeysWithSource(row.original, EDITED_SCENARIO));
  for (const row of form.validations) setRow(res.validations, row.key, extraKeys(row.original, EDITED_VALIDATION));
  for (const row of form.functions) setRow(res.functions, row.key, extraKeys(row.original, EDITED_FUNCTION));
  for (const row of form.logical_elements) setRow(res.logical_elements, row.key, extraKeys(row.original, EDITED_LOGICAL));
  for (const row of form.allocations_arch) setRow(res.allocations_arch, row.key, extraKeys(row.original, EDITED_ARCH_ALLOC));
  for (const row of form.ports) setRow(res.ports, row.key, extraKeys(row.original, EDITED_PORT));
  for (const row of form.external_components) {
    const o = row.original;
    const list = extraKeys(o, EDITED_EXTERNAL);
    if (o && isObj(o.source)) list.push(...extraKeys(o.source, EDITED_SOURCE).map((k) => `source.${k}`));
    for (const mr of row.values.magnitudes) {
      const mo = mr.original;
      const at = `magnitudes[${mr.values.nombre}]`;
      list.push(...extraKeys(mo, EDITED_MAGNITUDE).map((k) => `${at}.${k}`));
      if (mo && isObj(mo.source)) list.push(...extraKeys(mo.source, EDITED_SOURCE).map((k) => `${at}.source.${k}`));
    }
    setRow(res.external_components, row.key, list);
  }
  for (const row of form.integration_steps) setRow(res.integration_steps, row.key, extraKeys(row.original, EDITED_INTEGRATION));
  for (const row of form.modes) {
    const list = extraKeys(row.original, EDITED_MODE);
    for (const mr of row.values.magnitudes) {
      const mo = mr.original;
      const at = `magnitudes[${mr.values.nombre}]`;
      list.push(...extraKeys(mo, EDITED_MAGNITUDE).map((k) => `${at}.${k}`));
      if (mo && isObj(mo.source)) list.push(...extraKeys(mo.source, EDITED_SOURCE).map((k) => `${at}.source.${k}`));
    }
    setRow(res.modes, row.key, list);
  }
  for (const row of form.mode_transitions) setRow(res.mode_transitions, row.key, extraKeys(row.original, EDITED_TRANSITION));
  for (const row of form.relations) setRow(res.relations, row.key, extraKeys(row.original, EDITED_RELATION));
  for (const row of form.hookContracts) {
    const list = extraKeys(row.original, EDITED_HOOK_CONTRACT);
    for (const [side, rows] of [["inputs", row.values.inputs], ["outputs", row.values.outputs]] as const) {
      for (const sr of rows) list.push(...extraKeys(sr.original, EDITED_HOOK_SIGNAL).map((k) => `${side}[${sr.values.ref}].${k}`));
    }
    setRow(res.hook_contracts, row.key, list);
  }
  for (const row of form.work_packages) setRow(res.work_packages, row.key, extraKeys(row.original, EDITED_WORK_PACKAGE));
  for (const row of form.measures) setRow(res.measures, row.key, extraKeys(row.original, EDITED_MEASURE));
  for (const row of form.variants) setRow(res.variants, row.key, extraKeys(row.original, EDITED_VARIANT));
  if (form.lifecycle) {
    setRow(res.lifecycle, form.lifecycle.key, extraKeys(form.lifecycle.original, EDITED_LIFECYCLE));
    for (const row of form.lifecycle.values.etapas) setRow(res.lifecycle, row.key, extraKeys(row.original, EDITED_STAGE));
    for (const row of form.lifecycle.values.gates) {
      const list = extraKeys(row.original, EDITED_GATE);
      for (const cr of row.values.criterios) {
        list.push(...extraKeys(cr.original, EDITED_GATE_CRITERION).map((k) => `criterios[${cr.values.id}].${k}`));
      }
      setRow(res.lifecycle, row.key, list);
    }
  }
  if (form.as_built) {
    const ficha = form.as_built;
    // El hash de otra baseline no se conserva (`asBuiltOut`), así que tampoco se anuncia.
    const list = extraKeys(ficha.original, EDITED_AS_BUILT).filter((k) => k !== "baseline_sha256" || sameBaseline(ficha));
    setRow(res.as_built, ficha.key, list);
    for (const row of ficha.values.componentes) {
      const own = extraKeys(row.original, EDITED_BUILT_COMPONENT);
      for (const mr of row.values.magnitudes) {
        const mo = mr.original;
        const at = `magnitudes[${mr.values.nombre}]`;
        own.push(...extraKeys(mo, EDITED_MAGNITUDE).map((k) => `${at}.${k}`));
        if (mo && isObj(mo.source)) own.push(...extraKeys(mo.source, EDITED_SOURCE).map((k) => `${at}.source.${k}`));
      }
      setRow(res.as_built, row.key, own);
    }
  }
  for (const row of form.delivery_items) setRow(res.delivery_items, row.key, extraKeys(row.original, EDITED_DELIVERY));
  for (const row of form.incidents) setRow(res.incidents, row.key, extraKeys(row.original, EDITED_INCIDENT));
  for (const row of form.maintenance_tasks) setRow(res.maintenance_tasks, row.key, extraKeys(row.original, EDITED_MAINTENANCE));
  for (const row of form.disposal_tasks) setRow(res.disposal_tasks, row.key, extraKeys(row.original, EDITED_DISPOSAL));
  for (const row of form.supplier_specs) setRow(res.supplier_specs, row.key, extraKeys(row.original, EDITED_SUPPLIER));
  return res;
}

// ── Errores de forma en el cliente ───────────────────────────────────────────

export type ShapeError = "required" | "number" | "date";

/** Fecha de una decisión, como la pide el esquema (`fecha` de `Decision`). */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Id del DOM de un control del formulario: `sys-f-{section}-{rowKey}-{field}`. */
export function fieldDomId(section: FormSection, rowKey: string, field: string): string {
  return `sys-f-${section}-${rowKey}-${field}`;
}

/** Clave de fila de los campos generales (nombre de registro, nombre, descripción y versión). */
export const GENERAL_ROW = "main";

/**
 * Obligatorios vacíos, números no finitos y fechas sin formato (§S2: la validación del cliente se
 * limita a la forma). Indexado por `fieldDomId`, en el orden de los pasos. La cantidad de un requisito sólo se mira si `hasQuantity`.
 *
 * 2.0 (D-415, D-420): una misión con contenido exige problema y fuente; un interesado, una MoE o un
 * escenario vigente (no retirado) exigen fuente, y una MoE vigente además QoI, operador (`>=`, `<=`,
 * `==`), umbral y unidad; objetivo y tolerancia son opcionales (tolerancia ≥ 0). Una fuente vale con
 * la cita o con un `doi`, `url`, adjunto o fichero preservado del original. Un operador o un método
 * fuera de su lista cuenta como «obligatorio»; una tolerancia negativa, como «número».
 */
export function shapeErrors(form: SystemForm): Record<string, ShapeError> {
  const errs: Record<string, ShapeError> = {};
  const req = (section: FormSection, rowKey: string, field: string, value: string) => {
    if (value.trim() === "") errs[fieldDomId(section, rowKey, field)] = "required";
  };
  const numeric = (section: FormSection, rowKey: string, field: string, value: string, required: boolean) => {
    const id = fieldDomId(section, rowKey, field);
    if (value.trim() === "") {
      if (required) errs[id] = "required";
    } else if (num(value) === null) {
      errs[id] = "number";
    }
  };
  req("general", GENERAL_ROW, "registryName", form.registryName);
  req("general", GENERAL_ROW, "nombre", form.general.nombre);
  req("general", GENERAL_ROW, "version", form.version);
  for (const { key, values: v } of form.tree) {
    req("tree", key, "id", v.id);
    req("tree", key, "nombre", v.nombre);
    req("tree", key, "nivel", v.nivel);
    numeric("tree", key, "trl", v.trl, false);
    if (v.leafKind === "domain_model" || v.leafKind === "phy_model") req("tree", key, "leafRef", v.leafRef);
  }
  const source = (section: FormSection, rowKey: string, cita: string, original: Obj | null) => {
    if (!hasSource(cita, original)) errs[fieldDomId(section, rowKey, "cita")] = "required";
  };
  const oneOf = (section: FormSection, rowKey: string, field: string, value: string, allowed: readonly string[]) => {
    if (!allowed.includes(value.trim())) errs[fieldDomId(section, rowKey, field)] = "required";
  };
  // Paso 2: misión e interesados.
  if (form.mission && !isMissionEmpty(form.mission.values)) {
    req("mission", form.mission.key, "problema", form.mission.values.problema);
    source("mission", form.mission.key, form.mission.values.cita, form.mission.original);
  }
  for (const { key, values: v, original } of form.stakeholders) {
    req("stakeholders", key, "id", v.id);
    req("stakeholders", key, "nombre", v.nombre);
    if (v.estado !== "retirado") source("stakeholders", key, v.cita, original);
  }
  for (const { key, values: v } of form.needs) {
    req("needs", key, "id", v.id);
    req("needs", key, "texto", v.texto);
    req("needs", key, "stakeholder", v.stakeholder);
  }
  // Paso 4: medidas de efectividad.
  for (const { key, values: v, original } of form.moes) {
    req("moes", key, "id", v.id);
    req("moes", key, "nombre", v.nombre);
    const vigente = v.estado !== "retirado";
    if (vigente) {
      req("moes", key, "qoi", v.qoi);
      oneOf("moes", key, "op", v.op, MOE_OPS);
      req("moes", key, "unidad", v.unidad);
    }
    numeric("moes", key, "umbral", v.umbral, vigente);
    numeric("moes", key, "objetivo", v.objetivo, false);
    numeric("moes", key, "tol", v.tol, false);
    const tol = num(v.tol);
    if (tol !== null && tol < 0) errs[fieldDomId("moes", key, "tol")] = "number";
    if (vigente) source("moes", key, v.cita, original);
  }
  // Paso 5: escenarios.
  for (const { key, values: v, original } of form.scenarios) {
    req("scenarios", key, "id", v.id);
    req("scenarios", key, "nombre", v.nombre);
    if (v.estado !== "retirado") source("scenarios", key, v.cita, original);
  }
  // Paso 5 (fase 23): modos y transiciones. Que haya un único inicial, que cada modo se alcance o que una
  // transición activa tenga disparador lo juzga el servidor (P2); aquí sólo la forma.
  for (const { key, values: v } of form.modes) {
    req("modes", key, "id", v.id);
    req("modes", key, "nombre", v.nombre);
    for (const { key: pk, values: p } of v.punto_operacion) {
      req("modes", pk, "clave", p.clave);
      if (p.numerico) numeric("modes", pk, "valor", p.valor, true);
    }
    for (const { key: mk, values: m } of v.magnitudes) {
      req("modes", mk, "nombre", m.nombre);
      numeric("modes", mk, "valor", m.valor, true);
      req("modes", mk, "unidad", m.unidad);
      if (m.pagina.trim() !== "" && parseOptionalInt(m.pagina) === null) errs[fieldDomId("modes", mk, "pagina")] = "number";
      if (m.tabla.trim() !== "" && parseOptionalInt(m.tabla) === null) errs[fieldDomId("modes", mk, "tabla")] = "number";
    }
  }
  for (const { key, values: v } of form.mode_transitions) {
    req("mode_transitions", key, "id", v.id);
    req("mode_transitions", key, "from_mode", v.from_mode);
    req("mode_transitions", key, "to_mode", v.to_mode);
  }
  for (const { key, values: v } of form.requirements) {
    req("requirements", key, "id", v.id);
    req("requirements", key, "texto", v.texto);
    req("requirements", key, "tipo", v.tipo);
    req("requirements", key, "cita", v.cita);
    numeric("requirements", key, "threshold", v.threshold, false);
    numeric("requirements", key, "objective", v.objective, false);
    if (v.hasQuantity) {
      if (v.qoi.trim() === "" && v.output_path.trim() === "") req("requirements", key, "qoi", "");
      req("requirements", key, "op", v.op);
      numeric("requirements", key, "value", v.value, true);
      req("requirements", key, "unit", v.unit);
      numeric("requirements", key, "tol", v.tol, false);
    }
  }
  // Paso 7: arquitectura funcional y lógica. Una asignación sólo admite los dos pares de `kind`
  // (función → elemento lógico, elemento lógico → nodo de producto); fuera de ellos cuenta como «obligatorio».
  for (const { key, values: v } of form.functions) {
    req("functions", key, "id", v.id);
    req("functions", key, "nombre", v.nombre);
  }
  for (const { key, values: v } of form.logical_elements) {
    req("logical_elements", key, "id", v.id);
    req("logical_elements", key, "nombre", v.nombre);
  }
  for (const { key, values: v } of form.allocations_arch) {
    req("allocations_arch", key, "id", v.id);
    req("allocations_arch", key, "source_id", v.source_id);
    req("allocations_arch", key, "target_id", v.target_id);
    const target = Object.hasOwn(ARCH_TARGET_OF, v.source_kind) ? ARCH_TARGET_OF[v.source_kind] : undefined;
    if (target === undefined) errs[fieldDomId("allocations_arch", key, "source_kind")] = "required";
    else if (v.target_kind !== target) errs[fieldDomId("allocations_arch", key, "target_kind")] = "required";
  }
  for (const { key, values: v } of form.interfaces) {
    req("interfaces", key, "id", v.id);
    req("interfaces", key, "from_node", v.from_node);
    req("interfaces", key, "to_node", v.to_node);
    // El esquema exige al menos una variable por interfaz (17-12): se marca en el botón «Añadir variable».
    if (v.variables.length === 0) errs[fieldDomId("interfaces", key, "variables")] = "required";
    for (const { key: vk, values: x } of v.variables) {
      req("interfaces", vk, "nombre", x.nombre);
      req("interfaces", vk, "from_output", x.from_output);
      req("interfaces", vk, "to_input", x.to_input);
      req("interfaces", vk, "unit", x.unit);
      numeric("interfaces", vk, "tol", x.tol, false);
    }
  }
  // Fase 22: puertos e integración (paso 8) y hojas sin modelo (paso 1). `pagina` y `tabla` escritas
  // tienen que ser enteros (si no, «número»); el resto de reglas (flujos, firmas…) son del servidor.
  const intField = (section: FormSection, rowKey: string, field: string, value: string) => {
    if (value.trim() !== "" && parseOptionalInt(value) === null) errs[fieldDomId(section, rowKey, field)] = "number";
  };
  for (const { key, values: v } of form.ports) {
    req("ports", key, "id", v.id);
    req("ports", key, "node_id", v.node_id);
    req("ports", key, "nombre", v.nombre);
    oneOf("ports", key, "direccion", v.direccion, PORT_DIRECTIONS);
  }
  for (const { key, values: v } of form.external_components) {
    req("external_components", key, "id", v.id);
    req("external_components", key, "node_id", v.node_id);
    oneOf("external_components", key, "kind", v.kind, EXTERNAL_KINDS);
    intField("external_components", key, "pagina", v.pagina);
    intField("external_components", key, "tabla", v.tabla);
    for (const { key: mk, values: m } of v.magnitudes) {
      req("external_components", mk, "nombre", m.nombre);
      numeric("external_components", mk, "valor", m.valor, true);
      req("external_components", mk, "unidad", m.unidad);
      intField("external_components", mk, "pagina", m.pagina);
      intField("external_components", mk, "tabla", m.tabla);
    }
  }
  for (const { key, values: v } of form.integration_steps) {
    req("integration_steps", key, "id", v.id);
    req("integration_steps", key, "nombre", v.nombre);
  }
  for (const { key, values: v } of form.budgets) {
    req("budgets", key, "id", v.id);
    req("budgets", key, "parametro", v.parametro);
    req("budgets", key, "unit", v.unit);
    numeric("budgets", key, "total", v.total, true);
    numeric("budgets", key, "contingencia_pct", v.contingencia_pct, false);
    for (const { key: ak, values: a } of v.asignaciones) {
      req("budgets", ak, "node_id", a.node_id);
      numeric("budgets", ak, "valor", a.valor, true);
    }
  }
  for (const { key, values: v } of form.verifications) {
    req("verifications", key, "id", v.id);
    req("verifications", key, "metodo", v.metodo);
  }
  // Paso 11: casos de validación.
  for (const { key, values: v } of form.validations) {
    req("validations", key, "id", v.id);
    oneOf("validations", key, "metodo", v.metodo, METHODS);
  }
  for (const { key, values: v } of form.decisions) {
    req("decisions", key, "id", v.id);
    req("decisions", key, "titulo", v.titulo);
    req("decisions", key, "texto", v.texto);
    if (v.fecha.trim() !== "" && !DATE_RE.test(v.fecha)) errs[fieldDomId("decisions", key, "fecha")] = "date";
    // Fase 25 (D-506, D-507): la forma de la tabla; la coherencia (criterio existente, elegida…) es del servidor.
    for (const { key: ck, values: c } of v.criterios) {
      req("decisions", ck, "id", c.id);
      req("decisions", ck, "nombre", c.nombre);
      numeric("decisions", ck, "peso", c.peso, false);
      const peso = num(c.peso);
      if (peso !== null && peso < 0) errs[fieldDomId("decisions", ck, "peso")] = "number";
    }
    for (const { key: ak, values: a } of v.alternativas) {
      req("decisions", ak, "id", a.id);
      req("decisions", ak, "nombre", a.nombre);
      for (const { key: xk, values: x } of a.datos) {
        req("decisions", xk, "criterio_id", x.criterio_id);
        oneOf("decisions", xk, "tipo", x.tipo, DATUM_KINDS);
        numeric("decisions", xk, "valor", x.valor, false);
      }
    }
  }
  // Paso 14 (fase 25): paquetes, medidas y origen de variante.
  for (const { key, values: v, original } of form.work_packages) {
    req("work_packages", key, "id", v.id);
    req("work_packages", key, "nombre", v.nombre);
    // `paquete_sin_entrega` (25-12): un paquete activo sin entrega no se publica; uno retirado está exento.
    if (str(original?.estado) !== "retirado") req("work_packages", key, "entrega", v.entrega);
  }
  for (const { key, values: v } of form.measures) {
    req("measures", key, "id", v.id);
    req("measures", key, "nombre", v.nombre);
    oneOf("measures", key, "clase", v.clase, MEASURE_CLASSES);
    if (v.op.trim() !== "") oneOf("measures", key, "op", v.op, MOE_OPS);
    numeric("measures", key, "umbral", v.umbral, false);
    numeric("measures", key, "objetivo", v.objetivo, false);
  }
  for (const { key, values: v } of form.variants) {
    req("variants", key, "id", v.id);
    req("variants", key, "nombre", v.nombre);
    if (v.baseline_ref.trim() !== "" && !isBaselineRef(v.baseline_ref)) errs[fieldDomId("variants", key, "baseline_ref")] = "required";
  }
  // Paso 15 (fase 26): la plantilla de gates, los ids repetidos, los enlaces y las hojas los juzga el servidor.
  const someNode = (section: FormSection, rowKey: string, ids: string[]) => {
    if (cleanList(ids).length === 0) errs[fieldDomId(section, rowKey, "node_ids")] = "required";
  };
  for (const { key, values: v } of form.lifecycle?.values.etapas ?? []) {
    req("lifecycle", key, "id", v.id);
    req("lifecycle", key, "nombre", v.nombre);
  }
  for (const { key, values: v } of form.lifecycle?.values.gates ?? []) {
    req("lifecycle", key, "id", v.id);
    req("lifecycle", key, "nombre", v.nombre);
    numeric("lifecycle", key, "margen_pct", v.margen_pct, false);
    const margen = num(v.margen_pct);
    if (margen !== null && (margen < 0 || margen > 100)) errs[fieldDomId("lifecycle", key, "margen_pct")] = "number";
    for (const { key: ck, values: c } of v.criterios) {
      req("lifecycle", ck, "id", c.id);
      req("lifecycle", ck, "texto", c.texto);
    }
  }
  if (form.as_built && !isAsBuiltEmpty(form.as_built)) {
    req("as_built", form.as_built.key, "baseline_ref", form.as_built.values.baseline_ref);
    for (const { key, values: v } of form.as_built.values.componentes) {
      req("as_built", key, "id", v.id);
      req("as_built", key, "node_id", v.node_id);
      for (const { key: mk, values: m } of v.magnitudes) {
        req("as_built", mk, "nombre", m.nombre);
        numeric("as_built", mk, "valor", m.valor, true);
        req("as_built", mk, "unidad", m.unidad);
        intField("as_built", mk, "pagina", m.pagina);
        intField("as_built", mk, "tabla", m.tabla);
      }
    }
  }
  for (const { key, values: v } of form.delivery_items) {
    req("delivery_items", key, "id", v.id);
    req("delivery_items", key, "titulo", v.titulo);
  }
  for (const { key, values: v } of form.incidents) {
    req("incidents", key, "id", v.id);
    req("incidents", key, "titulo", v.titulo);
  }
  for (const section of ["maintenance_tasks", "disposal_tasks"] as const) {
    for (const { key, values: v } of form[section]) {
      req(section, key, "id", v.id);
      req(section, key, "nombre", v.nombre);
      someNode(section, key, v.node_ids);
    }
  }
  for (const { key, values: v } of form.supplier_specs) {
    req("supplier_specs", key, "id", v.id);
    someNode("supplier_specs", key, v.node_ids);
  }
  return errs;
}

// ── Localizar un hallazgo del servidor ───────────────────────────────────────

export interface FieldLocation {
  step: FormStep;
  section: FormSection;
  /** Fila de la sección (interfaz o presupuesto si el campo es de una variable o asignación). */
  rowKey: string | null;
  /** Variable de interfaz o asignación de presupuesto, si el campo es de una de ellas. */
  subRowKey: string | null;
  /** Campo del formulario (nombre de `*Values`), `null` si sólo se localiza la fila. */
  field: string | null;
  /** Control al que llevar el foco. */
  domId: string | null;
  /** Ruta legible sin la sección («REQ-A › parent_id»); la UI antepone el nombre de la sección. */
  label: string;
}

const SECTION_OF: Record<string, Exclude<FormSection, "general">> = {
  product_tree: "tree",
  needs: "needs",
  requirements: "requirements",
  interfaces: "interfaces",
  budgets: "budgets",
  verifications: "verifications",
  decisions: "decisions",
  mission: "mission",
  stakeholders: "stakeholders",
  moes: "moes",
  scenarios: "scenarios",
  validations: "validations",
  functions: "functions",
  logical_elements: "logical_elements",
  allocations_arch: "allocations_arch",
  ports: "ports",
  external_components: "external_components",
  integration_steps: "integration_steps",
  modes: "modes",
  mode_transitions: "mode_transitions",
  relations: "relations",
  hook_contracts: "hook_contracts",
};

/** Campo de una hoja sin modelo o de una magnitud: `source.pagina` → `pagina`, `source` → `cita`. */
function mapSourcedField(tail: string, edited: readonly string[]): string | null {
  const [head, sub] = tail.split(".");
  if (head === "source") return sub && (EDITED_SOURCE as readonly string[]).includes(sub) ? sub : "cita";
  return head !== "magnitudes" && edited.includes(head) ? head : null;
}

/** Campo editado de una fila (`head` de `tail`); `source` lleva a la cita si la fila tiene fuente. */
function mapRowField(tail: string, edited: readonly string[], withSource: boolean): string | null {
  const head = tail.split(".")[0];
  if (withSource && head === "source") return "cita";
  return head !== "source" && edited.includes(head) ? head : null;
}

/** `.N` o `[ID]` al principio de `rest`, y lo que queda detrás. */
function takeSelector(rest: string): { index: number | null; id: string | null; tail: string } | null {
  const m = /^(?:\.(\d+)|\[([^\]]+)\])(?:\.(.*))?$/.exec(rest);
  if (!m) return null;
  return { index: m[1] !== undefined ? Number(m[1]) : null, id: m[2] ?? null, tail: m[3] ?? "" };
}

function pick<T extends { values: object }>(
  rows: T[],
  sel: { index: number | null; id: string | null },
  idOf: (r: T) => string,
): T | null {
  if (sel.index !== null) return rows[sel.index] ?? null;
  return rows.find((r) => idOf(r) === sel.id) ?? null;
}

function mapTreeField(tail: string): string | null {
  if (tail === "component.ref" || tail === "component.model_id") return "leafRef";
  if (tail === "component" || tail.startsWith("component.")) return "leafKind";
  const head = tail.split(".")[0];
  return ["id", "nombre", "nivel", "parent_id", "trl"].includes(head) ? head : null;
}

function mapRequirementField(tail: string): string | null {
  const [head, sub] = tail.split(".");
  if (head === "source") return "cita";
  if (head === "allocated_to") return "allocated_to";
  if (head === "quantity") {
    if (sub && (EDITED_QTY as readonly string[]).includes(sub)) return sub;
    return "hasQuantity";
  }
  return (EDITED_REQ as readonly string[]).includes(head) ? head : null;
}

function mapNeedField(tail: string): string | null {
  const head = tail.split(".")[0];
  if (head === "source") return "cita";
  return (EDITED_NEED as readonly string[]).includes(head) ? head : null;
}

/**
 * Campo de una decisión (fase 25, D-506..D-509): los de la fila (`criterio_determinante` →
 * `criterioDeterminante`…), un criterio (`criterios[C1].peso`), una alternativa (`alternativas[A2].ref_ids` →
 * `refIds`) o un dato de una alternativa por su criterio (`alternativas[A2].datos[C1].tipo`). La subfila es
 * la del criterio, la alternativa o el dato; un criterio, alternativa o dato que ya no está lleva a su lista.
 */
function locateDecisionField(row: FormRow<DecisionValues>, tail: string, step: FormStep): FieldLocation {
  const at = (subRowKey: string | null, field: string | null, parts: string[]): FieldLocation => ({
    step,
    section: "decisions",
    rowKey: row.key,
    subRowKey,
    field,
    domId: fieldDomId("decisions", subRowKey ?? row.key, field ?? "id"),
    label: [row.values.id, ...parts, field].filter((p): p is string => !!p).join(" › "),
  });
  const head = tail.split(".")[0].replace(/\[.*$/, "");
  if (head === "criterios") {
    const cs = takeSelector(tail.slice(head.length));
    const cr = cs ? pick(row.values.criterios, cs, (r) => r.values.id) : null;
    if (!cs || !cr) return at(null, "criterios", []);
    return at(cr.key, mapRowField(cs.tail, EDITED_CRITERION, false), [cr.values.id]);
  }
  if (head === "alternativas") {
    const as = takeSelector(tail.slice(head.length));
    const ar = as ? pick(row.values.alternativas, as, (r) => r.values.id) : null;
    if (!as || !ar) return at(null, "alternativas", []);
    const sub = as.tail.split(".")[0].replace(/\[.*$/, "");
    if (sub === "datos") {
      const xs = takeSelector(as.tail.slice(sub.length));
      const xr = xs ? pick(ar.values.datos, xs, (r) => r.values.criterio_id) : null;
      if (!xs || !xr) return at(ar.key, "datos", [ar.values.id]);
      // Un dato no tiene `id`: sin campo (o con uno que no se edita) cae en su criterio, que sí es un control.
      return at(xr.key, mapRowField(xs.tail, EDITED_DATUM, false) ?? "criterio_id", [ar.values.id, xr.values.criterio_id]);
    }
    if (sub === "ref_ids") return at(ar.key, "refIds", [ar.values.id]);
    return at(ar.key, ["id", "nombre", "descripcion"].includes(sub) ? sub : null, [ar.values.id]);
  }
  return at(null, Object.hasOwn(DECISION_FIELD, head) ? DECISION_FIELD[head] : null, []);
}

/**
 * Campo de una sección de la fase 26 (paso 15), con los formatos de `app/systems/lifecycle.py`:
 * `lifecycle.gates` (la plantilla entera), `lifecycle.gates[G7].criterios[C1].regla`,
 * `lifecycle.etapas[E1].gate_ids`, `as_built.componentes[AB-1].node_id`, `delivery_items[ENT-1].ref_ids`… Lo que
 * no se edita (una desviación, la matriz de cumplimiento) o una fila que ya no está se queda en su sección,
 * que sigue siendo del paso 15. `null` si `rest` no empieza como una ruta.
 */
function locateLifecycleField(section: (typeof LIFECYCLE_SECTIONS)[number], rest: string, form: SystemForm): FieldLocation | null {
  const step = SECTION_STEP[section];
  const at = (rowKey: string | null, subRowKey: string | null, field: string | null, domField: string, parts: string[]): FieldLocation => {
    const target = subRowKey ?? rowKey;
    return {
      step,
      section,
      rowKey,
      subRowKey,
      field,
      domId: target === null ? null : fieldDomId(section, target, field ?? domField),
      label: [...parts, field].filter((p): p is string => !!p).join(" › "),
    };
  };

  if (section === "lifecycle" || section === "as_built") {
    const main = section === "lifecycle" ? LIFECYCLE_ROW : AS_BUILT_ROW;
    const mainField = section === "lifecycle" ? "gates" : "baseline_ref";
    if (rest === "") return at(main, null, null, mainField, []);
    const m = /^\.(\w+)(.*)$/.exec(rest);
    if (!m) return null;
    const [, list, tail] = m;
    const block = at(main, null, null, mainField, [rest.slice(1)]);
    const sel = takeSelector(tail);
    if (section === "lifecycle") {
      if (list !== "gates" && list !== "etapas") return block;
      if (!sel) return at(main, null, list, mainField, []);
      if (list === "etapas") {
        const row = pick(form.lifecycle?.values.etapas ?? [], sel, (r) => r.values.id);
        return row ? at(row.key, null, mapRowField(sel.tail, EDITED_STAGE, false), "id", [row.values.id]) : block;
      }
      const row = pick(form.lifecycle?.values.gates ?? [], sel, (r) => r.values.id);
      if (!row) return block;
      if (!sel.tail.startsWith("criterios")) return at(row.key, null, mapRowField(sel.tail, EDITED_GATE, false), "id", [row.values.id]);
      const cs = takeSelector(sel.tail.slice("criterios".length));
      const cr = cs ? pick(row.values.criterios, cs, (r) => r.values.id) : null;
      if (!cs || !cr) return at(row.key, null, "criterios", "criterios", [row.values.id]);
      return at(row.key, cr.key, mapRowField(cs.tail, EDITED_GATE_CRITERION, false), "id", [row.values.id, cr.values.id]);
    }
    if (list === "baseline_ref" || list === "notas") return at(main, null, list, list, []);
    if (list !== "componentes") return block;
    const row = sel ? pick(form.as_built?.values.componentes ?? [], sel, (r) => r.values.id) : null;
    if (!sel || !row) return block;
    if (sel.tail.startsWith("magnitudes")) {
      const ms = takeSelector(sel.tail.slice("magnitudes".length));
      const mr = ms ? pick(row.values.magnitudes, ms, (r) => r.values.nombre) : null;
      if (!ms || !mr) return at(row.key, null, "magnitudes", "magnitudes", [row.values.id]);
      return at(row.key, mr.key, mapSourcedField(ms.tail, EDITED_MAGNITUDE), "nombre", [row.values.id, mr.values.nombre]);
    }
    return at(row.key, null, mapRowField(sel.tail, EDITED_BUILT_COMPONENT, false), "id", [row.values.id]);
  }

  if (rest === "") return at(null, null, null, "id", []);
  const sel = takeSelector(rest);
  if (!sel) return null;
  const edited: Record<typeof section, readonly string[]> = {
    delivery_items: EDITED_DELIVERY,
    incidents: EDITED_INCIDENT,
    maintenance_tasks: EDITED_MAINTENANCE,
    disposal_tasks: EDITED_DISPOSAL,
    supplier_specs: EDITED_SUPPLIER,
  };
  const row = pick(form[section] as FormRow<{ id: string }>[], sel, (r) => r.values.id);
  if (!row) return at(null, null, null, "id", [sel.id ?? ""]);
  return at(row.key, null, mapRowField(sel.tail, edited[section], false), "id", [row.values.id]);
}

/**
 * Lleva un `campo` del servidor a su control (D-335): `name`/`nombre`/`descripcion` → paso 1,
 * `version` → revisión, filas por índice (orden del formulario) o por id actual, y variables o
 * asignaciones por índice o por nombre/nodo. Lo que no encaja devuelve `null`.
 */
export function locateField(campo: string, form: SystemForm): FieldLocation | null {
  let c = campo.trim();
  if (c.startsWith("spec.")) c = c.slice(5);
  const general = (field: string, step: FormStep = 1): FieldLocation => ({
    step,
    section: "general",
    rowKey: GENERAL_ROW,
    subRowKey: null,
    field,
    domId: fieldDomId("general", GENERAL_ROW, field),
    label: field === "registryName" ? "name" : field,
  });
  if (c === "name") return general("registryName");
  if (c === "nombre") return general("nombre");
  if (c === "descripcion") return general("descripcion");
  if (c === "version") return general("version", REVIEW_STEP);

  // La misión es un bloque único: `mission`, `mission.source`, `mission.objetivos.1`… (sin fila no hay
  // controles todavía, pero el hallazgo sigue siendo del paso 2).
  const mm = /^mission(?:\.(.*))?$/.exec(c);
  if (mm) {
    const field = mm[1] === undefined ? null : mapRowField(mm[1], EDITED_MISSION, true);
    return {
      step: SECTION_STEP.mission,
      section: "mission",
      rowKey: MISSION_ROW,
      subRowKey: null,
      field,
      domId: fieldDomId("mission", MISSION_ROW, field ?? "problema"),
      label: field ?? "",
    };
  }

  // Fase 23: un hallazgo de la sección entera (`modes` de `modo_inicial_faltante`, `mode_transitions`)
  // es del paso 5 aunque no tenga fila.
  if (c === "modes" || c === "mode_transitions") {
    return { step: SECTION_STEP[c], section: c, rowKey: null, subRowKey: null, field: null, domId: null, label: "" };
  }

  // Fase 24: `relations[REL-1].target_id`, `relations.0` (forma), `hook_contracts[allocation_src]`, una señal
  // (`hook_contracts[allocation_src].inputs.1.unidad`) y la sección entera. El servidor nombra la fila por su
  // id o su hook entre corchetes; un id que el formulario ya no tiene sigue siendo del paso 13, sin fila.
  // 24-16: `hook_sin_contrato` nombra el hook a secas (`allocation_src`); lleva a la tarjeta del hook en el
  // paso 13 (exista o no ya su contrato), que es donde se confirma (D-488).
  if (c === "allocation_src" || c === "integration_src") {
    const row = form.hookContracts.find((r) => r.values.hook === c) ?? null;
    return {
      step: SECTION_STEP.hook_contracts,
      section: "hook_contracts",
      rowKey: row?.key ?? null,
      subRowKey: null,
      field: null,
      domId: hookCardDomId(c),
      label: c,
    };
  }

  const tm = /^(relations|hook_contracts)(.*)$/.exec(c);
  if (tm) {
    const section: "relations" | "hook_contracts" = tm[1] === "relations" ? "relations" : "hook_contracts";
    const step = SECTION_STEP[section];
    const bare = (label: string): FieldLocation => ({ step, section, rowKey: null, subRowKey: null, field: null, domId: null, label });
    if (tm[2] === "") return bare("");
    const sel = takeSelector(tm[2]);
    if (!sel) return null;
    const at = (rowKey: string, subRowKey: string | null, field: string | null, domField: string, parts: string[]): FieldLocation => ({
      step,
      section,
      rowKey,
      subRowKey,
      field,
      domId: fieldDomId(section, subRowKey ?? rowKey, field ?? domField),
      label: [...parts, field].filter((p): p is string => !!p).join(" › "),
    });
    if (section === "relations") {
      const row = pick(form.relations, sel, (r) => r.values.id);
      if (!row) return bare(sel.id ?? "");
      return at(row.key, null, mapRowField(sel.tail, EDITED_RELATION, false), "id", [row.values.id]);
    }
    const row = pick(form.hookContracts, sel, (r) => r.values.hook);
    if (!row) return bare(sel.id ?? "");
    const head = sel.tail.split(".")[0];
    if (head === "inputs" || head === "outputs") {
      const ss = takeSelector(sel.tail.slice(head.length));
      const sr = ss ? pick(row.values[head], ss, (r) => r.values.ref) : null;
      if (ss && sr) {
        return at(row.key, sr.key, mapRowField(ss.tail, EDITED_HOOK_SIGNAL, false), "ref", [row.values.hook, sr.values.ref]);
      }
      return at(row.key, null, head, head, [row.values.hook]);
    }
    return at(row.key, null, mapRowField(sel.tail, EDITED_HOOK_CONTRACT, false), "hook", [row.values.hook]);
  }

  // Fase 25 (paso 14): `work_packages[WP-001].entrega`, `measures[MED-1].ref_id`, `variants[VAR-1].baseline_ref`,
  // por índice (`variants.0`) o la sección entera (`variants` de `variante_origen_multiple`). Un id que el
  // formulario ya no tiene sigue siendo del paso 14, sin fila.
  const gm = /^(work_packages|measures|variants)(.*)$/.exec(c);
  if (gm) {
    const section = gm[1] as "work_packages" | "measures" | "variants";
    const step = SECTION_STEP[section];
    const bare = (label: string): FieldLocation => ({ step, section, rowKey: null, subRowKey: null, field: null, domId: null, label });
    if (gm[2] === "") return bare("");
    const sel = takeSelector(gm[2]);
    if (!sel) return null;
    const [rows, edited] =
      section === "work_packages"
        ? [form.work_packages as FormRow<{ id: string }>[], EDITED_WORK_PACKAGE as readonly string[]]
        : section === "measures"
          ? [form.measures as FormRow<{ id: string }>[], EDITED_MEASURE as readonly string[]]
          : [form.variants as FormRow<{ id: string }>[], EDITED_VARIANT as readonly string[]];
    const row = pick(rows, sel, (r) => r.values.id);
    if (!row) return bare(sel.id ?? "");
    const field = mapRowField(sel.tail, edited, false);
    return {
      step,
      section,
      rowKey: row.key,
      subRowKey: null,
      field,
      domId: fieldDomId(section, row.key, field ?? "id"),
      label: [row.values.id, field].filter((p): p is string => !!p).join(" › "),
    };
  }

  // Fase 26 (paso 15).
  const lm = /^(lifecycle|as_built|delivery_items|incidents|maintenance_tasks|disposal_tasks|supplier_specs)(.*)$/.exec(c);
  if (lm) return locateLifecycleField(lm[1] as (typeof LIFECYCLE_SECTIONS)[number], lm[2], form);

  const m =
    /^(product_tree|needs|requirements|interfaces|budgets|verifications|decisions|stakeholders|moes|scenarios|validations|functions|logical_elements|allocations_arch|ports|external_components|integration_steps|modes|mode_transitions)(.*)$/.exec(
      c,
    );
  if (!m) return null;
  const section = SECTION_OF[m[1]];
  const sel = takeSelector(m[2]);
  if (!sel) return null;
  const step = SECTION_STEP[section];
  const loc = (rowKey: string, rowId: string, field: string | null, sub?: { key: string; id: string }): FieldLocation => {
    const target = sub ? sub.key : rowKey;
    const named = section === "interfaces" || section === "external_components" || section === "modes";
    const domField = field ?? (sub ? (named ? "nombre" : "node_id") : "id");
    return {
      step,
      section,
      rowKey,
      subRowKey: sub ? sub.key : null,
      field,
      domId: fieldDomId(section, target, domField),
      label: [rowId, sub?.id, field].filter((p): p is string => !!p).join(" › "),
    };
  };

  if (section === "tree") {
    const row = pick(form.tree, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapTreeField(sel.tail)) : null;
  }
  if (section === "needs") {
    const row = pick(form.needs, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapNeedField(sel.tail)) : null;
  }
  if (section === "requirements") {
    const row = pick(form.requirements, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRequirementField(sel.tail)) : null;
  }
  if (section === "stakeholders") {
    const row = pick(form.stakeholders, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_STAKEHOLDER, true)) : null;
  }
  if (section === "moes") {
    const row = pick(form.moes, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_MOE, true)) : null;
  }
  if (section === "scenarios") {
    const row = pick(form.scenarios, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_SCENARIO, true)) : null;
  }
  if (section === "validations") {
    const row = pick(form.validations, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_VALIDATION, false)) : null;
  }
  // Fase 23: `modes[MOD-1].inicial`, `modes[MOD-1].punto_operacion.mach`, una magnitud
  // (`modes[MOD-1].magnitudes[T].valor`) y `mode_transitions[TRN-1].trigger`.
  if (section === "modes") {
    const row = pick(form.modes, sel, (r) => r.values.id);
    if (!row) return null;
    if (sel.tail.startsWith("magnitudes")) {
      const ms = takeSelector(sel.tail.slice("magnitudes".length));
      if (!ms) return loc(row.key, row.values.id, "magnitudes");
      const mr = pick(row.values.magnitudes, ms, (r) => r.values.nombre);
      if (!mr) return loc(row.key, row.values.id, "magnitudes");
      return loc(row.key, row.values.id, mapSourcedField(ms.tail, EDITED_MAGNITUDE), { key: mr.key, id: mr.values.nombre });
    }
    return loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_MODE, false));
  }
  if (section === "mode_transitions") {
    const row = pick(form.mode_transitions, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_TRANSITION, false)) : null;
  }
  // Paso 7: un flujo (`entradas.N.function_id`…) lleva al campo de la lista; `mode_ids`, a su control.
  if (section === "functions") {
    const row = pick(form.functions, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_FUNCTION, false)) : null;
  }
  if (section === "logical_elements") {
    const row = pick(form.logical_elements, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_LOGICAL, false)) : null;
  }
  if (section === "allocations_arch") {
    const row = pick(form.allocations_arch, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_ARCH_ALLOC, false)) : null;
  }
  // Fase 22: `ports[PRT-1]`, `integration_steps[INT-1].predecesor_ids` y una hoja sin modelo con sus
  // magnitudes (`external_components[EC-1].magnitudes[m].source.pagina`).
  if (section === "ports") {
    const row = pick(form.ports, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_PORT, false)) : null;
  }
  if (section === "integration_steps") {
    const row = pick(form.integration_steps, sel, (r) => r.values.id);
    return row ? loc(row.key, row.values.id, mapRowField(sel.tail, EDITED_INTEGRATION, false)) : null;
  }
  if (section === "external_components") {
    const row = pick(form.external_components, sel, (r) => r.values.id);
    if (!row) return null;
    if (sel.tail.startsWith("magnitudes")) {
      const ms = takeSelector(sel.tail.slice("magnitudes".length));
      if (!ms) return loc(row.key, row.values.id, null);
      const mr = pick(row.values.magnitudes, ms, (r) => r.values.nombre);
      if (!mr) return null;
      return loc(row.key, row.values.id, mapSourcedField(ms.tail, EDITED_MAGNITUDE), { key: mr.key, id: mr.values.nombre });
    }
    return loc(row.key, row.values.id, mapSourcedField(sel.tail, EDITED_EXTERNAL));
  }
  if (section === "verifications") {
    const row = pick(form.verifications, sel, (r) => r.values.id);
    const head = sel.tail.split(".")[0];
    return row ? loc(row.key, row.values.id, (EDITED_VERIFICATION as readonly string[]).includes(head) ? head : null) : null;
  }
  if (section === "decisions") {
    const row = pick(form.decisions, sel, (r) => r.values.id);
    return row ? locateDecisionField(row, sel.tail, step) : null;
  }
  if (section === "interfaces") {
    const row = pick(form.interfaces, sel, (r) => r.values.id);
    if (!row) return null;
    if (sel.tail.startsWith("variables")) {
      const vs = takeSelector(sel.tail.slice("variables".length));
      if (!vs) return loc(row.key, row.values.id, null);
      const vr = pick(row.values.variables, vs, (r) => r.values.nombre);
      if (!vr) return null;
      const head = vs.tail.split(".")[0];
      const field = (EDITED_VAR as readonly string[]).includes(head) ? head : null;
      return loc(row.key, row.values.id, field, { key: vr.key, id: vr.values.nombre });
    }
    const head = sel.tail.split(".")[0];
    const fields = ["id", "nombre", "descripcion", "from_node", "to_node", "from_port", "to_port", "flujo"];
    return loc(row.key, row.values.id, fields.includes(head) ? head : null);
  }
  const row = pick(form.budgets, sel, (r) => r.values.id);
  if (!row) return null;
  if (sel.tail.startsWith("asignaciones")) {
    const as = takeSelector(sel.tail.slice("asignaciones".length));
    if (!as) return loc(row.key, row.values.id, null);
    const ar = pick(row.values.asignaciones, as, (r) => r.values.node_id);
    if (!ar) return null;
    const head = as.tail.split(".")[0];
    const field = (EDITED_ALLOC as readonly string[]).includes(head) ? head : null;
    return loc(row.key, row.values.id, field, { key: ar.key, id: ar.values.node_id });
  }
  const head = sel.tail.split(".")[0];
  return loc(row.key, row.values.id, ["id", "parametro", "unit", "total", "contingencia_pct"].includes(head) ? head : null);
}

// ── Borrador en curso (localStorage, sin secretos; T-17-41) ──────────────────

const DRAFT_PREFIX = "quasar.systems.draft.v1";

/** Clave del borrador por sistema y versión de origen (`__new__` / `scratch` si no hay). */
export function draftKey(registryName: string | null, originVersion: string | null): string {
  return `${DRAFT_PREFIX}:${registryName || "__new__"}:${originVersion || "scratch"}`;
}

/**
 * Clave del borrador de un formulario: un sistema nuevo se guarda como `__new__:scratch` (su nombre
 * de registro todavía puede cambiar); una copia, por nombre y versión de origen.
 */
export function formDraftKey(form: SystemForm): string {
  return form.origin ? draftKey(form.registryName, form.origin.version) : draftKey(null, null);
}

/**
 * Punto de partida del formulario de autoría (D-334, D-459, D-462): un sistema nuevo sin nombre, una
 * copia de `name@version`, o el borrador del servidor de un sistema con nombre y sin versión publicada
 * (`draft-new`, ruta `/{name}/_new/draft`), p. ej. el que propuso QUO con `system_propose_draft`.
 *
 * Fase 25 (25-18, D-515): `order` edita el borrador propio de una orden de cambio aprobada (`crId`) sobre su
 * base efectiva `version` (ruta `/{name}/changes/{crId}/draft`); nunca el borrador de la base ni el de otra
 * orden.
 */
export type AuthoringMode =
  | { kind: "new" }
  | { kind: "copy"; name: string; version: string }
  | { kind: "draft-new"; name: string }
  | { kind: "order"; name: string; version: string; crId: string };

/**
 * Clave del borrador local (`localStorage`) de cada modo: `new` → `draftKey(null, null)`, `copy` →
 * `draftKey(name, version)` y `draft-new` → `draftKey(name, null)`, distinta de las otras dos. `order` añade
 * a la clave de su base `#order:<crId>`: no pisa la copia de esa base, ni otra orden, ni la misma orden
 * reevaluada sobre otra base.
 */
export function authoringStorageKey(mode: AuthoringMode): string {
  if (mode.kind === "new") return draftKey(null, null);
  if (mode.kind === "copy") return draftKey(mode.name, mode.version);
  if (mode.kind === "order") return `${draftKey(mode.name, mode.version)}#order:${mode.crId}`;
  return draftKey(mode.name, null);
}

/** Destino del borrador del servidor: el de la base (`crId` ausente) o el carril de la orden `crId`. */
export type ServerDraftTarget = { name: string; baseVersion: string | null; crId?: string };

/**
 * Borrador del servidor de cada modo: ninguno en `new` (el nombre de registro aún es texto libre y el
 * borrador se guarda por nombre), `{name, baseVersion: version}` en `copy`, `{name, baseVersion: null}`
 * (segmento `_new`) en `draft-new` y `{name, baseVersion: version, crId}` (carril de la orden) en `order`.
 * Sólo `order` lleva la clave `crId`.
 */
export function serverDraftTarget(mode: AuthoringMode): ServerDraftTarget | null {
  if (mode.kind === "new") return null;
  if (mode.kind === "copy") return { name: mode.name, baseVersion: mode.version };
  if (mode.kind === "order") return { name: mode.name, baseVersion: mode.version, crId: mode.crId };
  return { name: mode.name, baseVersion: null };
}

/**
 * Versión del sobre del borrador local (9 desde la fase 26: ciclo de vida, as-built, operación y proveedores;
 * 8 desde la fase 25: paquetes, medidas, origen de variante y la tabla de alternativas de una decisión).
 */
export const DRAFT_SCHEMA = 9 as const;

export function serializeDraft(form: SystemForm): string {
  return JSON.stringify({ schema: DRAFT_SCHEMA, form });
}

/**
 * `true` si el contenido del formulario cambió, sin contar la versión con la que se va a publicar. Bajo una orden
 * de cambio la versión destino se escribe en la revisión y no está en el borrador del servidor: contarla como
 * cambio sin guardar impedía publicar con cualquier versión que no fuera la propuesta (D-531). Al publicar,
 * el servidor exige el contenido contrastado, pero no que la versión sea la que se puso en el contraste.
 */
export function draftContentChanged(form: SystemForm, initial: SystemForm): boolean {
  return serializeDraft({ ...form, version: initial.version }) !== serializeDraft(initial);
}

/**
 * Sobre del borrador local (`localStorage`) con la revisión del borrador del servidor de la que parte
 * el formulario (FE-CR-01, D-464): `{schema: 9, form, server_rev}`. `serverRev` es `null` en el modo
 * `new` (no hay borrador del servidor) y `0` cuando el formulario no parte de ningún borrador del
 * servidor. La comprobación de cambios sin guardar sigue comparando sólo `serializeDraft(form)`, así que
 * añadir `server_rev` no marca como sucio un formulario sin cambios.
 */
export function serializeLocalDraft(form: SystemForm, serverRev: number | null): string {
  return JSON.stringify({ schema: DRAFT_SCHEMA, form, server_rev: serverRev });
}

/**
 * Lee un sobre de `serializeLocalDraft` (FE-CR-01, D-464). El formulario sale de `parseDraft` (mismas
 * migraciones y comprobaciones); `null` si `parseDraft` lo rechaza. `serverRev` es el `server_rev`
 * guardado si es un entero no negativo, y `null` en cualquier otro caso (un borrador anterior a este
 * cambio, escrito con `serializeDraft`, o un valor alterado).
 */
export function parseLocalDraft(text: string): { form: SystemForm; serverRev: number | null } | null {
  const form = parseDraft(text);
  if (!form) return null;
  let serverRev: number | null = null;
  try {
    const data: unknown = JSON.parse(text);
    const raw = isObj(data) ? data.server_rev : undefined;
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) serverRev = raw;
  } catch {
    serverRev = null;
  }
  return { form, serverRev };
}

/**
 * Reconciliación del borrador local con la revisión actual del borrador del servidor (FE-CR-01, D-464).
 * `serverRev` es el `rev` del borrador del servidor, o `0` si no hay ninguno.
 *
 * - Sin borrador del servidor (`serverRev === 0`) no hay nada que pisar: `same` con `baseRev: 0` (si
 *   alguien crea uno entre medias, el guardado con `expected_rev = 0` da 409).
 * - Si el borrador local parte justo de esa revisión, `same` con esa revisión.
 * - En cualquier otro caso (otra revisión, o un borrador local sin `server_rev` mientras hay borrador
 *   del servidor), `stale`: `baseRev` es la revisión local, o `0` si se desconoce, de modo que un
 *   guardado con esos cambios sólo puede acabar en el 409 `borrador_conflicto`, nunca encima del
 *   borrador más nuevo.
 */
export function reconcileLocalDraft(
  localRev: number | null,
  serverRev: number,
): { status: "same" | "stale"; baseRev: number } {
  if (serverRev === 0) return { status: "same", baseRev: 0 };
  if (localRev === serverRev) return { status: "same", baseRev: serverRev };
  return { status: "stale", baseRev: localRev ?? 0 };
}

/**
 * `true` si `spec` es una 2.0 «sin tipar», publicada antes de la fase 22 (D-463): `sys_schema_version`
 * 2.0, `ports` ausente o vacío y ninguna interfaz con `from_port` o `to_port`. El `flujo` de una
 * interfaz no cuenta. Gemela de `spec.is_untyped_2_0` del backend; una copia así pasa por
 * `POST /migrate`, que crea los puertos implícitos sin tipo de flujo (D-448).
 */
export function isUntyped20(spec: SystemSpecJson): boolean {
  if (spec.sys_schema_version !== "2.0") return false;
  if (Array.isArray(spec.ports) ? spec.ports.length > 0 : Boolean(spec.ports)) return false;
  const interfaces: unknown = spec.interfaces;
  if (!Array.isArray(interfaces)) return true;
  return !interfaces.some((i) => isObj(i) && (Boolean(i.from_port) || Boolean(i.to_port)));
}

/**
 * Formulario de un borrador `schema: 1` (anterior a la 1.1) con la forma del 2. Nada se pierde: en una
 * copia de una baseline 1.1 las tres secciones y la versión iban en `specExtras`, y de ahí salen las
 * filas; los campos 1.1 de un requisito los pone `draftRows` desde su fila original.
 */
function draftV1toV2(f: Obj): Obj {
  if (!isObj(f.specExtras)) return f;
  const { sys_schema_version, needs, verifications, decisions, ...specExtras } = f.specExtras;
  return {
    ...f,
    specExtras,
    sysSchemaVersion: str(sys_schema_version),
    needs: needRows(needs),
    verifications: verificationRows(verifications),
    decisions: decisionRows(decisions),
  };
}

/**
 * Formulario de un borrador `schema: 2` (anterior a la 2.0) con la forma del 3. Nada se pierde: en una
 * copia de una baseline 2.0 hecha con la vista 1.1 las cinco secciones 2.0 iban en `specExtras`, y de
 * ahí salen las filas (como en `formFromSpec`); los campos 2.0 de una necesidad o de un requisito los
 * pone `draftRows` desde su fila original. Un borrador es de una versión por publicar: sube a 2.0.
 */
function draftV2toV3(f: Obj): Obj {
  const extras: Obj = isObj(f.specExtras) ? f.specExtras : {};
  const { mission, stakeholders, moes, scenarios, validations, ...specExtras } = extras;
  return {
    ...f,
    specExtras: isObj(f.specExtras) ? specExtras : f.specExtras,
    sysSchemaVersion: PUBLISH_VERSION,
    mission: missionRow(mission),
    stakeholders: stakeholderRows(stakeholders),
    moes: moeRows(moes),
    scenarios: scenarioRows(scenarios),
    validations: validationRows(validations),
  };
}

/**
 * Formulario de un borrador `schema: 3` (anterior a la fase 21) con la forma del 4. Nada se pierde: en
 * una copia de una baseline con arquitectura las tres secciones iban en `specExtras`, y de ahí salen las
 * filas (como en `formFromSpec`, con `mode_ids` en la fila original); `function_ids` de un requisito lo
 * pone `draftRows` desde su fila original. Las secciones de las fases 22–26 siguen en `specExtras`.
 */
function draftV3toV4(f: Obj): Obj {
  const extras: Obj = isObj(f.specExtras) ? f.specExtras : {};
  const { functions, logical_elements, allocations_arch, ...specExtras } = extras;
  return {
    ...f,
    specExtras: isObj(f.specExtras) ? specExtras : f.specExtras,
    functions: functionRows(functions),
    logical_elements: logicalElementRows(logical_elements),
    allocations_arch: archAllocationRows(allocations_arch),
  };
}

/**
 * Formulario de un borrador `schema: 4` (anterior a la fase 22) con la forma del 5. Nada se pierde: en
 * una copia de una baseline con puertos, hojas sin modelo o integración las tres secciones iban en
 * `specExtras`, y de ahí salen las filas (como en `formFromSpec`). Los puertos y el flujo de una interfaz
 * los pone `parseDraft` desde su fila original. No es idempotente una vez editadas las filas: un borrador
 * que ya es `schema: 5` no pasa por aquí.
 */
function draftV4toV5(f: Obj): Obj {
  const extras: Obj = isObj(f.specExtras) ? f.specExtras : {};
  const { ports, external_components, integration_steps, ...specExtras } = extras;
  return {
    ...f,
    specExtras: isObj(f.specExtras) ? specExtras : f.specExtras,
    ports: portRows(ports),
    external_components: externalRows(external_components),
    integration_steps: integrationRows(integration_steps),
  };
}

/** `mode_ids` de cada fila de una lista del borrador: los suyos si ya los trae, si no los de su original. */
function withModeIds(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((row) => {
    if (!isObj(row) || !isObj(row.values) || "mode_ids" in row.values) return row;
    const original = isObj(row.original) ? row.original : null;
    return { ...row, values: { ...row.values, mode_ids: original ? strings(original.mode_ids) : [] } };
  });
}

/**
 * Formulario de un borrador `schema: 5` (anterior a la fase 23) con la forma del 6. Nada se pierde: en
 * una copia de una baseline con modos las dos secciones iban en `specExtras`, y de ahí salen las filas
 * (como en `formFromSpec`); las secciones de las fases 24–26 (`relations`, `variants`, `lifecycle`…) siguen
 * en `specExtras` tal cual. Los `mode_ids` de un escenario, un requisito o una función sólo estaban en su
 * fila original: se copian a los valores conservando el orden y las repeticiones de los hitos (D-466). No
 * es idempotente una vez editadas las filas: un borrador que ya es `schema: 6` no pasa por aquí.
 */
export function draftV5toV6(f: Record<string, unknown>): Record<string, unknown> {
  const extras: Obj = isObj(f.specExtras) ? f.specExtras : {};
  const { modes, mode_transitions, ...specExtras } = extras;
  return {
    ...f,
    specExtras: isObj(f.specExtras) ? specExtras : f.specExtras,
    modes: modeRows(modes),
    mode_transitions: transitionRows(mode_transitions),
    scenarios: withModeIds(f.scenarios),
    requirements: withModeIds(f.requirements),
    functions: withModeIds(f.functions),
  };
}

/**
 * Formulario de un borrador `schema: 6` (anterior a la fase 24) con la forma del 7. Nada se pierde: las
 * relaciones explícitas y los contratos de los hooks iban en `specExtras` tal cual y de ahí salen las filas
 * (como en `formFromSpec`); sin ellos, las dos listas quedan vacías. Las secciones de las fases 25–26
 * (`variants`, `lifecycle`…) siguen en `specExtras`. No es idempotente una vez editadas las filas: un
 * borrador que ya es `schema: 7` no pasa por aquí.
 */
export function draftV6toV7(f: Record<string, unknown>): Record<string, unknown> {
  const extras: Obj = isObj(f.specExtras) ? f.specExtras : {};
  const { relations, hook_contracts, ...specExtras } = extras;
  return {
    ...f,
    specExtras: isObj(f.specExtras) ? specExtras : f.specExtras,
    relations: relationRows(relations),
    hookContracts: hookContractRows(hook_contracts),
  };
}

/** Campos de una decisión que añade la fase 25 (D-506..D-509). */
const DECISION_FIELDS_V8 = ["criterios", "alternativas", "elegida", "criterioDeterminante", "datoPendiente", "sustituye"] as const;

/**
 * Campos nuevos de cada decisión de un borrador `schema: 7`: los suyos si ya los trae; si no, los de su
 * fila original (con las subfilas con clave propia de la fila), o vacíos en una fila nueva. Nunca se
 * inventa un valor: sin original, listas vacías y textos vacíos.
 */
function withDecisionFields(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((row) => {
    if (!isObj(row) || !isObj(row.values) || typeof row.key !== "string") return row;
    const original = isObj(row.original) ? row.original : null;
    const from: Obj = (original ? decisionValues(original, row.key) : blankDecisionValues()) as unknown as Obj;
    const values: Obj = { ...row.values };
    for (const k of DECISION_FIELDS_V8) if (!(k in values)) values[k] = from[k];
    return { ...row, values };
  });
}

/**
 * Formulario de un borrador `schema: 7` (anterior a la fase 25) con la forma del 8. Nada se pierde: en una
 * copia de una baseline con gestión, `work_packages`, `measures` y `variants` iban en `specExtras` tal cual y
 * de ahí salen las filas (como en `formFromSpec`); sin ellas, las tres listas quedan vacías. Los criterios,
 * alternativas y campos de quasar.6 de una decisión sólo estaban en su fila original: se copian a los valores
 * (`withDecisionFields`). `review_items`, `change_requests` y el resto de secciones de gestión siguen en
 * `specExtras`. No es idempotente una vez editadas las filas: un borrador que ya es `schema: 8` no pasa por
 * aquí (D-512, D-513, D-517; 25-20).
 */
export function draftV7toV8(f: Record<string, unknown>): Record<string, unknown> {
  const extras: Obj = isObj(f.specExtras) ? f.specExtras : {};
  const { work_packages, measures, variants, ...specExtras } = extras;
  return {
    ...f,
    specExtras: isObj(f.specExtras) ? specExtras : f.specExtras,
    work_packages: workPackageRows(work_packages),
    measures: measureRows(measures),
    variants: variantRows(variants),
    decisions: withDecisionFields(f.decisions),
  };
}

/**
 * Formulario de un borrador `schema: 8` (anterior a la fase 26) con la forma del 9. Nada se pierde: en una copia
 * de una baseline con ciclo de vida, as-built, operación o proveedores, las siete secciones iban en `specExtras`
 * tal cual y de ahí salen las filas (como en `formFromSpec`); sin ellas, `null` o listas vacías. El resto de
 * `specExtras` no se toca. La `evidencia_esperada` de un paso de integración sólo estaba en su fila original:
 * la pone `draftRows`. No es idempotente una vez editadas las filas: un borrador que ya es `schema: 9` no pasa
 * por aquí (26-13).
 */
export function draftV8toV9(f: Record<string, unknown>): Record<string, unknown> {
  const extras: Obj = isObj(f.specExtras) ? f.specExtras : {};
  const specExtras = Object.fromEntries(
    Object.entries(extras).filter(([k]) => !(LIFECYCLE_SECTIONS as readonly string[]).includes(k)),
  );
  return { ...f, specExtras: isObj(f.specExtras) ? specExtras : f.specExtras, ...lifecycleSections(extras) };
}

/** Parámetros de una hoja del borrador: lista de `{clave: texto, valor: escalar}`, o `null`. */
function draftParams(list: unknown): ExternalParamEntry[] | null {
  if (!Array.isArray(list)) return null;
  const out: ExternalParamEntry[] = [];
  for (const p of list) {
    if (!isObj(p) || typeof p.clave !== "string" || !isScalar(p.valor)) return null;
    out.push({ clave: p.clave, valor: p.valor });
  }
  return out;
}

function isStrings(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

/**
 * Flujos de una función del borrador (copiados), o `null` si alguno no es un objeto con `nombre` de
 * texto: el diagrama normaliza `nombre` y un borrador manipulado no puede romperlo (T-21-18).
 */
function draftFlows(list: unknown): FunctionFlowJson[] | null {
  if (!Array.isArray(list)) return null;
  const out: FunctionFlowJson[] = [];
  for (const f of list) {
    if (!isObj(f) || typeof f.nombre !== "string") return null;
    out.push({ ...f } as FunctionFlowJson);
  }
  return out;
}

/**
 * Filas de una lista del borrador, o `null` si alguna no tiene forma de fila. Los valores que falten
 * salen de la fila original (o en blanco si es nueva); uno de otro tipo descarta el borrador.
 * `nested` lee las subfilas de los campos que las tienen.
 */
function draftRows<T extends object>(
  list: unknown,
  blank: () => T,
  fromOriginal?: (o: Obj) => T,
  nested: Record<string, (list: unknown) => unknown[] | null> = {},
): FormRow<T>[] | null {
  if (!Array.isArray(list)) return null;
  const out: FormRow<T>[] = [];
  for (const row of list) {
    if (!isObj(row) || typeof row.key !== "string" || !isObj(row.values)) return null;
    const original = row.original;
    if (original !== null && !isObj(original)) return null;
    const base = (original && fromOriginal ? fromOriginal(original) : blank()) as Obj;
    const values: Obj = { ...base, ...row.values };
    for (const k of Object.keys(base)) {
      if (k in nested) {
        const sub = nested[k](values[k]);
        if (!sub) return null;
        values[k] = sub;
      } else if (Array.isArray(base[k]) ? !isStrings(values[k]) : typeof values[k] !== typeof base[k]) {
        return null;
      }
    }
    out.push({ key: row.key, original, values: values as T });
  }
  return out;
}

/**
 * Borrador guardado, o `null` si no es JSON, es de otro `schema` o no tiene forma de formulario
 * (T-19-16, T-20-20, T-21-18, T-23-18, T-24-59, T-25-2001, T-26-52). Un `schema: 1` a `8` se migra en cadena
 * al leerlo (1 → 2 → … → 8 → 9); uno que ya es 9 se valida tal cual, sin volver a migrarlo. Un
 * `schema` posterior (de una vista más nueva) se descarta. Un borrador es siempre
 * de una versión por publicar, así que uno 1.0 (o uno anterior a la 2.0) sale en 2.0: la conversión no
 * inventa contenido (D-394, D-411), tampoco un tipo de flujo (D-448).
 */
export function parseDraft(text: string): SystemForm | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(data) || !isObj(data.form)) return null;
  const schema = data.schema;
  if (typeof schema !== "number" || !Number.isInteger(schema) || schema < 1 || schema > DRAFT_SCHEMA) return null;
  let f: Obj = data.form;
  if (schema === 1) f = draftV1toV2(f);
  if (schema <= 2) f = draftV2toV3(f);
  if (schema <= 3) f = draftV3toV4(f);
  if (schema <= 4) f = draftV4toV5(f);
  if (schema <= 5) f = draftV5toV6(f);
  if (schema <= 6) f = draftV6toV7(f);
  if (schema <= 7) f = draftV7toV8(f);
  if (schema <= 8) f = draftV8toV9(f);
  const { registryName, version, sysSchemaVersion, general, origin, specExtras, specKeys } = f;
  if (typeof registryName !== "string" || typeof version !== "string" || typeof sysSchemaVersion !== "string") return null;
  if (!isObj(general) || typeof general.nombre !== "string" || typeof general.descripcion !== "string") return null;
  if (!isObj(specExtras) || !isStrings(specKeys)) return null;
  if (origin !== null) {
    if (!isObj(origin) || typeof origin.version !== "string" || typeof origin.sha256 !== "string") return null;
    if (origin.publishedAt !== null && typeof origin.publishedAt !== "string") return null;
  }
  const tree = draftRows(f.tree, blankTreeValues);
  const needs = draftRows(f.needs, blankNeedValues, needValues);
  const requirements = draftRows(f.requirements, blankRequirementValues, requirementValues);
  // `fromOriginal`: en un borrador anterior a la fase 22 los puertos y el flujo de una interfaz sólo
  // están en su fila original; sin ella saldrían vacíos y `specFromForm` los pisaría con `null`.
  const interfaces = draftRows(f.interfaces, blankInterfaceValues, (o) => interfaceValues(o), {
    variables: (l) => draftRows(l, blankVariableValues),
  });
  const budgets = draftRows(f.budgets, blankBudgetValues, undefined, {
    asignaciones: (l) => draftRows(l, blankAllocationValues),
  });
  const verifications = draftRows(f.verifications, blankVerificationValues, verificationValues);
  // Fase 25: los criterios y las alternativas de una decisión son subfilas, y los datos de una alternativa,
  // subfilas de ésta.
  const decisions = draftRows(f.decisions, blankDecisionValues, (o) => decisionValues(o), {
    criterios: (l) => draftRows(l, blankDecisionCriterionValues, decisionCriterionValues),
    alternativas: (l) =>
      draftRows(l, blankDecisionAlternativeValues, (o) => decisionAlternativeValues(o), {
        datos: (x) => draftRows(x, blankDecisionDatumValues, decisionDatumValues),
      }),
  });
  if (!tree || !needs || !requirements || !interfaces || !budgets || !verifications || !decisions) return null;
  // 2.0: la misión es una fila o `null` (la clave tiene que estar); el resto, listas de filas.
  if (!("mission" in f)) return null;
  const missionList = f.mission === null ? [] : draftRows([f.mission], blankMissionValues, missionValues);
  const stakeholders = draftRows(f.stakeholders, blankStakeholderValues, stakeholderValues);
  const moes = draftRows(f.moes, blankMoeValues, moeValues);
  const scenarios = draftRows(f.scenarios, blankScenarioValues, scenarioValues);
  const validations = draftRows(f.validations, blankValidationCaseValues, validationCaseValues);
  if (!missionList || !stakeholders || !moes || !scenarios || !validations) return null;
  // Fase 21: listas de filas; los flujos de una función son objetos, no textos.
  const functions = draftRows(f.functions, blankFunctionValues, functionValues, { entradas: draftFlows, salidas: draftFlows });
  const logical_elements = draftRows(f.logical_elements, blankLogicalElementValues, logicalElementValues);
  const allocations_arch = draftRows(f.allocations_arch, blankArchAllocationValues, archAllocationValues);
  if (!functions || !logical_elements || !allocations_arch) return null;
  // Fase 22: los parámetros son pares `{clave, valor}` y las magnitudes subfilas con su original.
  const ports = draftRows(f.ports, blankPortValues, portValues);
  const external_components = draftRows(f.external_components, blankExternalComponentValues, (o) => externalValues(o), {
    parametros: draftParams,
    magnitudes: (l) => draftRows(l, blankExternalMagnitudeValues, magnitudeValues),
  });
  const integration_steps = draftRows(f.integration_steps, blankIntegrationStepValues, integrationValues);
  if (!ports || !external_components || !integration_steps) return null;
  // Fase 23: el punto de operación son subfilas `{clave, valor, numerico}` y las magnitudes, como las de
  // una hoja sin modelo.
  const modes = draftRows(f.modes, blankModeValues, (o) => modeValues(o), {
    punto_operacion: (l) => draftRows(l, blankModePointValues),
    magnitudes: (l) => draftRows(l, blankExternalMagnitudeValues, magnitudeValues),
  });
  const mode_transitions = draftRows(f.mode_transitions, blankTransitionValues, transitionValues);
  if (!modes || !mode_transitions) return null;
  // Fase 24: las señales de un contrato son subfilas con su original (objetos, no textos).
  const relations = draftRows(f.relations, blankRelationValues, relationValues);
  const signals = (l: unknown) => draftRows(l, blankHookSignalValues, hookSignalValues);
  const hookContracts = draftRows(f.hookContracts, blankHookContractValues, (o) => hookContractValues(o), {
    inputs: signals,
    outputs: signals,
  });
  if (!relations || !hookContracts) return null;
  // Fase 25: paquetes, medidas y origen de variante.
  const work_packages = draftRows(f.work_packages, blankWorkPackageValues, workPackageValues);
  const measures = draftRows(f.measures, blankMeasureValues, measureValues);
  const variants = draftRows(f.variants, blankVariantOriginValues, variantOriginValues);
  if (!work_packages || !measures || !variants) return null;
  // Fase 26: `lifecycle` y `as_built` son una fila o `null` (la clave tiene que estar); sus etapas, gates,
  // criterios, unidades y magnitudes, subfilas con su original.
  if (!("lifecycle" in f) || !("as_built" in f)) return null;
  const lifecycleList = f.lifecycle === null ? [] : draftRows([f.lifecycle], blankLifecycleValues, lifecycleValues, {
    etapas: (l) => draftRows(l, blankLifecycleStageValues, lifecycleStageValues),
    gates: (l) =>
      draftRows(l, blankLifecycleGateValues, (o) => lifecycleGateValues(o), {
        criterios: (x) => draftRows(x, blankLifecycleCriterionValues, lifecycleCriterionValues),
      }),
  });
  const asBuiltList = f.as_built === null ? [] : draftRows([f.as_built], blankAsBuiltValues, asBuiltValues, {
    componentes: (l) =>
      draftRows(l, blankAsBuiltComponentValues, (o) => asBuiltComponentValues(o), {
        magnitudes: (x) => draftRows(x, blankExternalMagnitudeValues, magnitudeValues),
      }),
  });
  const delivery_items = draftRows(f.delivery_items, blankDeliveryItemValues, deliveryItemValues);
  const incidents = draftRows(f.incidents, blankIncidentValues, incidentValues);
  const maintenance_tasks = draftRows(f.maintenance_tasks, blankMaintenanceTaskValues, maintenanceTaskValues);
  const disposal_tasks = draftRows(f.disposal_tasks, blankDisposalTaskValues, disposalTaskValues);
  const supplier_specs = draftRows(f.supplier_specs, blankSupplierSpecValues, supplierSpecValues);
  if (!lifecycleList || !asBuiltList || !delivery_items || !incidents) return null;
  if (!maintenance_tasks || !disposal_tasks || !supplier_specs) return null;
  return {
    registryName,
    version,
    origin: origin as FormOrigin | null,
    sysSchemaVersion: is11(sysSchemaVersion) ? sysSchemaVersion : PUBLISH_VERSION,
    general: { nombre: general.nombre, descripcion: general.descripcion },
    tree,
    needs,
    requirements,
    interfaces,
    budgets,
    verifications,
    decisions,
    mission: missionList[0] ?? null,
    stakeholders,
    moes,
    scenarios,
    validations,
    functions,
    logical_elements,
    allocations_arch,
    ports,
    external_components,
    integration_steps,
    modes,
    mode_transitions,
    relations,
    hookContracts,
    work_packages,
    measures,
    variants,
    lifecycle: lifecycleList[0] ?? null,
    as_built: asBuiltList[0] ?? null,
    delivery_items,
    incidents,
    maintenance_tasks,
    disposal_tasks,
    supplier_specs,
    specExtras,
    specKeys,
  };
}

// ── Hallazgos por paso ───────────────────────────────────────────────────────

export type StepCounts = Record<FormStep, { errors: number; warnings: number }>;

/** Recuento de errores y avisos por paso; lo que no se localiza cuenta en la revisión. */
export function findingsByStep(findings: { errors: Finding[]; warnings: Finding[] }, form: SystemForm): StepCounts {
  const res = Object.fromEntries(FORM_STEPS.map((s) => [s, { errors: 0, warnings: 0 }])) as StepCounts;
  for (const f of findings.errors) res[locateField(f.campo, form)?.step ?? REVIEW_STEP].errors += 1;
  for (const f of findings.warnings) res[locateField(f.campo, form)?.step ?? REVIEW_STEP].warnings += 1;
  return res;
}

// ── Diff por sección ─────────────────────────────────────────────────────────

export type DiffRowSection11 = FormSection11 | "risks" | "qois_sistema";
export type DiffRowSection = FormSection | "risks" | "qois_sistema";

export interface DiffChangeRow {
  campo: string;
  antes: unknown;
  despues: unknown;
  unidad: string | null;
}

export interface DiffSectionRows {
  section: DiffRowSection;
  added: { id: string; text: string }[];
  modified: { id: string; text: string; changes: DiffChangeRow[] }[];
  removed: { id: string; text: string }[];
}

/** Secciones que sólo existen en 1.1: con las dos specs en 1.0 salen si traen cambios. */
const SECTIONS_11: readonly string[] = ["needs", "verifications", "decisions"];
/** Secciones que sólo existen en 2.0: sin ninguna spec 2.0 salen sólo si traen cambios. */
const SECTIONS_20: readonly string[] = [
  "mission",
  "stakeholders",
  "moes",
  "scenarios",
  "validations",
  "functions",
  "logical_elements",
  "allocations_arch",
  "ports",
  "external_components",
  "integration_steps",
  "modes",
  "mode_transitions",
  "relations",
  "hook_contracts",
  "work_packages",
  "measures",
  "variants",
  ...LIFECYCLE_SECTIONS,
];

/**
 * Secciones del diff en el orden de los pasos. `mission`, `lifecycle` y `as_built` son objetos:
 * `qse_core.diff` lleva sus cambios a `general` (`/mission/...`), y aquí se separan en su propia fila.
 */
const DIFF_SECTIONS: { section: DiffRowSection; key: DiffSectionName }[] = [
  { section: "tree", key: "product_tree" },
  { section: "external_components", key: "external_components" },
  { section: "mission", key: "mission" },
  { section: "stakeholders", key: "stakeholders" },
  { section: "needs", key: "needs" },
  { section: "moes", key: "moes" },
  { section: "scenarios", key: "scenarios" },
  { section: "modes", key: "modes" },
  { section: "mode_transitions", key: "mode_transitions" },
  { section: "requirements", key: "requirements" },
  { section: "functions", key: "functions" },
  { section: "logical_elements", key: "logical_elements" },
  { section: "allocations_arch", key: "allocations_arch" },
  { section: "ports", key: "ports" },
  { section: "interfaces", key: "interfaces" },
  { section: "integration_steps", key: "integration_steps" },
  { section: "budgets", key: "budgets" },
  { section: "verifications", key: "verifications" },
  { section: "validations", key: "validations" },
  { section: "decisions", key: "decisions" },
  { section: "relations", key: "relations" },
  { section: "hook_contracts", key: "hook_contracts" },
  // Paso 14 (fase 25): gestión.
  { section: "work_packages", key: "work_packages" },
  { section: "measures", key: "measures" },
  { section: "variants", key: "variants" },
  // Paso 15 (fase 26): ciclo de vida y acuerdos.
  { section: "lifecycle", key: "lifecycle" },
  { section: "as_built", key: "as_built" },
  { section: "delivery_items", key: "delivery_items" },
  { section: "incidents", key: "incidents" },
  { section: "maintenance_tasks", key: "maintenance_tasks" },
  { section: "disposal_tasks", key: "disposal_tasks" },
  { section: "supplier_specs", key: "supplier_specs" },
  { section: "risks", key: "risks" },
  { section: "qois_sistema", key: "qois_sistema" },
];

/** Secciones que son un objeto (`qse_core.diff.OBJECT_SECTIONS_2_0`) y el campo que las nombra en el diff. */
const OBJECT_SECTIONS: Readonly<Record<string, string | null>> = { mission: "problema", lifecycle: null, as_built: "baseline_ref" };

/** Sección objeto a la que pertenece un cambio de `general` (`/mission`, `/lifecycle/...`), o `null`. */
function objectSectionOf(campo: string): string | null {
  return Object.keys(OBJECT_SECTIONS).find((s) => campo === `/${s}` || campo.startsWith(`/${s}/`)) ?? null;
}

function rowText(spec: SystemSpecJson | null, key: string, id: string): string {
  const rows = rowsOf(spec ? (spec as Obj)[key] : null);
  // Un contrato de hook se empareja por `hook` (`qse_core.diff`) y se nombra por su descripción.
  if (key === "hook_contracts") {
    const contract = rows.find((r) => r.hook === id);
    return contract ? str(contract.descripcion) : "";
  }
  const row = rows.find((r) => r.id === id) ?? rows.find((r) => r.nombre === id);
  if (!row) return "";
  // Una relación tampoco tiene nombre: se nombra por sus extremos y su tipo.
  if (key === "relations") return `${str(row.source_id)} → ${str(row.target_id)} · ${str(row.tipo)}`;
  // Una asignación de arquitectura no tiene nombre: se nombra por sus extremos.
  if (key === "allocations_arch") return `${str(row.source_id)} → ${str(row.target_id)}`;
  // Una especificación a proveedor, por su proveedor y lo que compra.
  if (key === "supplier_specs") return [str(row.proveedor), strings(row.node_ids).join(", ")].filter((x) => x !== "").join(" · ");
  // Una transición tampoco: se nombra por sus modos y su disparador.
  if (key === "mode_transitions") {
    const trigger = str(row.trigger);
    return `${str(row.from_mode)} → ${str(row.to_mode)}${trigger ? ` · ${trigger}` : ""}`;
  }
  // `titulo` va antes que `texto`: una decisión tiene los dos. Un caso de validación no tiene nombre:
  // se nombra por su criterio.
  for (const k of ["nombre", "titulo", "texto", "parametro", "criterio", "referencia", "descripcion"]) {
    if (typeof row[k] === "string" && row[k] !== "") return row[k] as string;
  }
  return "";
}

/**
 * Filas del diff del servidor por sección con el texto de cada fila (`nombre`, `titulo`, `texto` o
 * `parametro`): añadidas y modificadas desde el borrador, eliminadas desde la base. Siempre las
 * secciones editables en el orden de los pasos (General con los cambios de nombre, descripción o
 * versión de esquema), las de la 1.1 si alguna de las dos specs lo es y las de la 2.0 si alguna lo es
 * (la misión, las etapas y gates y la ficha as-built, con sus cambios de `general`); riesgos y QoIs de sistema sólo si el
 * servidor trae cambios en ellos.
 */
export function diffRowsBySection(
  diff: SystemDiff,
  baseSpec: SystemSpecJson | null,
  draftSpec: SystemSpecJson,
): DiffSectionRows[] {
  const generalChanges = diff.secciones.general?.cambios ?? [];
  const toRow = (ch: { campo: string; antes: unknown; despues: unknown; unidad?: string | null }): DiffChangeRow => ({
    campo: ch.campo,
    antes: ch.antes,
    despues: ch.despues,
    unidad: ch.unidad ?? null,
  });
  const out: DiffSectionRows[] = [
    {
      section: "general",
      added: [],
      removed: [],
      modified: generalChanges
        .filter((ch) => objectSectionOf(ch.campo) === null)
        .map((ch) => ({ id: ch.campo, text: "", changes: [toRow(ch)] })),
    },
  ];
  const schema11 = is11(draftSpec.sys_schema_version) || is11(baseSpec?.sys_schema_version);
  const schema20 = is20(draftSpec.sys_schema_version) || is20(baseSpec?.sys_schema_version);
  for (const { section, key } of DIFF_SECTIONS) {
    if (Object.hasOwn(OBJECT_SECTIONS, section)) {
      const named = OBJECT_SECTIONS[section];
      const textOf = (spec: SystemSpecJson | null) => {
        const o = spec && named !== null ? (spec as Obj)[section] : null;
        return isObj(o) && named !== null ? str(o[named]) : "";
      };
      const changes = generalChanges.filter((ch) => objectSectionOf(ch.campo) === section).map(toRow);
      const rows: DiffSectionRows = {
        section,
        added: [],
        removed: [],
        modified: changes.length > 0 ? [{ id: section, text: textOf(draftSpec) || textOf(baseSpec), changes }] : [],
      };
      if (schema20 || rows.modified.length > 0) out.push(rows);
      continue;
    }
    const sec = diff.secciones[key];
    const rows: DiffSectionRows = {
      section,
      added: (sec?.added ?? []).map((id) => ({ id, text: rowText(draftSpec, key, id) })),
      removed: (sec?.removed ?? []).map((id) => ({ id, text: rowText(baseSpec, key, id) })),
      modified: (sec?.modified ?? []).map((m) => ({
        id: m.id,
        text: rowText(draftSpec, key, m.id),
        changes: m.cambios.map((ch) => ({ campo: ch.campo, antes: ch.antes, despues: ch.despues, unidad: ch.unidad ?? null })),
      })),
    };
    const editable =
      section !== "risks" &&
      section !== "qois_sistema" &&
      (schema11 || !SECTIONS_11.includes(section)) &&
      (schema20 || !SECTIONS_20.includes(section));
    if (editable || rows.added.length + rows.removed.length + rows.modified.length > 0) out.push(rows);
  }
  return out;
}

/** Número de cambios (añadidos + modificados + eliminados) por paso, para los chips del stepper. */
export function changesByStep(rows: DiffSectionRows[]): Partial<Record<FormStep, number>> {
  const res: Partial<Record<FormStep, number>> = {};
  for (const r of rows) {
    // Riesgos y QoIs de sistema no tienen paso propio: cuentan en la revisión.
    const step = r.section === "risks" || r.section === "qois_sistema" ? REVIEW_STEP : SECTION_STEP[r.section];
    const n = r.added.length + r.modified.length + r.removed.length;
    if (n > 0) res[step] = (res[step] ?? 0) + n;
  }
  return res;
}
