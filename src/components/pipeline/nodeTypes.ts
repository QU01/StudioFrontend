// @pipeline-ui-gate
import { STAGE_COLORS } from "./stages";

export type NodeKind =
  | "dataSource"
  | "filterRows"
  | "dropColumns"
  | "handleMissing"
  | "standardScaler"
  | "oneHotEncode"
  | "labelEncode"
  | "trainTestSplit"
  | "trainModel"
  | "clusterModel"
  | "trainNeuralNetwork"
  | "predictModel"
  | "inverseDesign"
  | "visualizeOutput"
  | "customPython"
  | "replayBuffer"
  | "trainingLoop"
  | "envStep"
  | "modelCheckpoint"
  | "tokenize"
  | "buildVocab"
  | "padSequences"
  | "loadEmbeddings"
  | "tfidfVectorizer"
  | "dataProfile"
  | "exportPDF"
  // ── Física (D-55, plan 02-08) — espejo de backend/app/services/io_contracts.py ──
  | "domainModel"
  | "pinnResidual"
  | "neuralOperatorSurrogate"
  // ── phycore (D-138 #3, PHYF-9, plan 08-32) — espejo de io_contracts.py (08-27) ──
  | "phycoreDesign"
  // ── CAD paramétrico (D-156, ADR 0004 §3, plan 09-13) — espejo de pipeline_service (09-10) ──
  | "cadGeometry";

export type IOPortType =
  | "DataFrame"
  | "NumpyArray"
  | "TorchModel"
  | "Dict"
  | "Scalar"
  | "Vocab"
  | "Any"
  // ── Puertos tipados de la categoría Física (D-53/D-55, UI-SPEC) ──
  | "DomainModel"
  | "Theta"
  | "QoIs";

export interface IOPort {
  name: string;
  type: IOPortType;
  description?: string;
}

export interface IOContract {
  inputs: IOPort[];
  outputs: IOPort[];
}

// Port type colours (11.5 UI-SPEC §Color R-7). They paint the handle and the type label as text, so every
// tone clears 4.5:1 on --surface-2, and none is the brand magenta (vetoed in product). Colour is never the
// only signal of a type: the label reads the type and the handle's aria-label says `port: Type`. A table's
// label is drawn in --ink-muted by the card so the most common type does not saturate it.
export const IO_PORT_COLORS: Record<IOPortType, string> = {
  DataFrame:   "#4DA3FF",
  Vocab:       "#5EEAD4",
  NumpyArray:  "#C4B5FD",   // shown to the user as "Tensor"
  TorchModel:  "#F472B6",
  Dict:        "#FBBF24",
  Scalar:      "#A5B4FC",
  Any:         "#9AA6B4",
  // Physics (D-55, plan 02-08)
  DomainModel: "#FDBA74",   // reference to the Domain Model artefact
  Theta:       "#F5C518",   // design vector theta
  QoIs:        "#5CC8E8",   // quantities of interest (dict)
};

// ── Catálogo IO_CONTRACTS (espejo 1:1 de backend/app/services/io_contracts.py) ──
// kind -> { inputs: [{ name, type }], outputs: [{ name, type }] }
//
// ESPEJO EXACTO del catálogo backend (plan 02-02, Task 2): mismos nombres y tipos
// de puerto para cada kind. Cualquier divergencia rompe `isValidConnection`
// (D-53, Pitfall 10 — antes sólo customPython declaraba puertos).
//
// Convenciones (calcadas de los handlers de pipeline_service._execute_node):
//   - nodos fuente (dataSource): inputs []
//   - transforms df→df: un puerto "df: DataFrame"
//   - trainTestSplit: salidas nombradas "train"/"test" (sourceHandle existente)
//   - predictModel/inverseDesign: inputs "model: TorchModel" + "data: DataFrame"
//   - padSequences/loadEmbeddings: inputs "vocab: Vocab" + "data: DataFrame"
//   - customPython: contrato DINÁMICO en params.io_contract; aquí el default espejo.
export const IO_CONTRACTS: Record<NodeKind, IOContract> = {
  // ── Input ──
  dataSource:         { inputs: [], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Transform / Clean / Feature Eng. / Encoding (df → df) ──
  filterRows:         { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  dropColumns:        { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  handleMissing:      { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  standardScaler:     { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  oneHotEncode:       { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  labelEncode:        { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Prepare ──
  trainTestSplit:     { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "train", type: "DataFrame" }, { name: "test", type: "DataFrame" }] },
  // ── ML ──
  trainModel:         { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "model", type: "TorchModel" }, { name: "df", type: "DataFrame" }] },
  clusterModel:       { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  trainNeuralNetwork: { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "model", type: "TorchModel" }, { name: "df", type: "DataFrame" }] },
  predictModel:       { inputs: [{ name: "model", type: "TorchModel" }, { name: "data", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Optimize ──
  inverseDesign:      { inputs: [{ name: "model", type: "TorchModel" }, { name: "data", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Viz ──
  visualizeOutput:    { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Custom (contrato dinámico; el default espeja defaultParams) ──
  customPython:       { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── RL ──
  replayBuffer:       { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  trainingLoop:       { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  envStep:            { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  modelCheckpoint:    { inputs: [{ name: "model", type: "TorchModel" }], outputs: [{ name: "model", type: "TorchModel" }] },
  // ── NLP ──
  tokenize:           { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  buildVocab:         { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "vocab", type: "Vocab" }, { name: "df", type: "DataFrame" }] },
  padSequences:       { inputs: [{ name: "vocab", type: "Vocab" }, { name: "data", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  loadEmbeddings:     { inputs: [{ name: "vocab", type: "Vocab" }, { name: "data", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  tfidfVectorizer:    { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Analyze ──
  dataProfile:        { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Export ──
  exportPDF:          { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] },
  // ── Física (D-55, plan 02-08) — ESPEJO 1:1 de backend/app/services/io_contracts.py ──
  // domainModel: nodo FUENTE que materializa un dataset evaluando un Modelo de
  //   Dominio referenciado por name@version (patrón dataSource: inputs []).
  domainModel:        { inputs: [], outputs: [{ name: "records", type: "Dict" }, { name: "dataset", type: "DataFrame" }] },
  // pinnResidual: entrena un modelo con residuales del ResidualSpec (CoreTorchBackend).
  pinnResidual:       { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "model", type: "TorchModel" }, { name: "metrics", type: "Dict" }] },
  // neuralOperatorSurrogate: operador neuronal (physicsnemo, opcional/degradable NFR-6).
  neuralOperatorSurrogate: { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "model", type: "TorchModel" }] },
  // phycoreDesign (D-138 #3, PHYF-9, plan 08-32): nodo FUENTE de Física que corre
  //   phycore.design de punta a punta sobre el Modelo de Dominio de params.ref
  //   (name@version), MISMO patrón que domainModel. Desviación declarada del
  //   UI-SPEC §S5 (08-27): ningún nodo del canvas emite el tipo DomainModel, así que
  //   un puerto de entrada de ese tipo sería inconectable; el modelo entra por
  //   params.ref y el copy sin modelo es «Selecciona un Modelo de Dominio en el
  //   panel del nodo». Salidas en el ORDEN del backend: theta (θ recomendado),
  //   qois (QoIs de ese θ), design (DesignResult + phy-trace/1.0), dataset (población).
  phycoreDesign:      { inputs: [], outputs: [{ name: "theta", type: "Theta" }, { name: "qois", type: "QoIs" }, { name: "design", type: "Dict" }, { name: "dataset", type: "DataFrame" }] },
  // cadGeometry (D-156, ADR 0004 §3, plan 09-13) — espejo de
  //   pipeline_service._execute_cad_geometry_node (09-10): ejecuta un generador CadQuery
  //   publicado (params.ref = name@version) con bindings theta/constante/expresión y deja
  //   geometría PARAMÉTRICA DE PIPELINE bajo geometry_runs/pipeline/<node_id>/<invocation_id>/
  //   (origin.kind = pipeline): sin badge de campaña, sin veredicto y fuera de todo bundle.
  //   Entradas: `theta` (Theta) — el backend la trata como OPCIONAL: lee theta_best del
  //   resultado del nodo previo por el edge sin handle o con targetHandle == "theta"; sin
  //   puerto conectado sólo valen constantes/expresiones (un binding theta ⇒ error explícito
  //   «el puerto theta no está conectado»). `dict` (Dict) — constantes/bindings del nodo previo,
  //   también opcional. `IOPort` no modela `optional`: se documenta aquí; el texto de cada puerto
  //   que ve la persona usuaria viene del catálogo (`description` L10n), no de este fallback.
  //   Salidas: `artifacts` (Dict = extras.artifacts: invocation_id, artifacts, fidelity, origin,
  //   generator_ref, outputs, output_dir, duration_s, params) y `dataset` (DataFrame:
  //   kind · path · sha256 · size_bytes · units, una fila por artefacto).
  cadGeometry:        { inputs: [{ name: "theta", type: "Theta" }, { name: "dict", type: "Dict" }], outputs: [{ name: "artifacts", type: "Dict" }, { name: "dataset", type: "DataFrame" }] },
};

// Contrato efectivo de un nodo: el dinámico de customPython (params.io_contract)
// o el estático del catálogo. Espeja `_contract_for` del backend.
export function contractFor(kind: NodeKind, params?: Record<string, unknown>): IOContract | undefined {
  if (kind === "customPython") {
    const dyn = params?.io_contract as IOContract | undefined;
    if (dyn && Array.isArray(dyn.inputs) && Array.isArray(dyn.outputs)) return dyn;
  }
  return IO_CONTRACTS[kind];
}

// Cierre descendente (BFS) — MISMA semántica que `downstream_closure` del backend.
// Devuelve `changed` ∪ todos los nodos alcanzables aguas abajo por los edges.
// Puro: no toca estado; se usa para marcar `dirty` y calcular `skip_nodes`.
export function downstreamClosure(
  edges: Array<{ source: string; target: string }>,
  changed: Iterable<string>,
): Set<string> {
  const changedSet = new Set(changed);
  if (changedSet.size === 0) return new Set();

  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source)!.push(e.target);
  }

  const dirty = new Set(changedSet);
  const queue = [...changedSet];
  while (queue.length > 0) {
    const node = queue.shift()!;
    for (const nxt of adj.get(node) ?? []) {
      if (!dirty.has(nxt)) {
        dirty.add(nxt);
        queue.push(nxt);
      }
    }
  }
  return dirty;
}

export interface NodeMeta {
  label: string;
  color: string;
  iconName: string;
  category: string;
}

export const NODE_META: Record<NodeKind, NodeMeta> = {
  dataSource:     { label: "Data Source",      color: "#007bff", iconName: "Database",    category: "Input" },
  filterRows:     { label: "Filter Rows",      color: "#17C2D7", iconName: "Filter",      category: "Transform" },
  dropColumns:    { label: "Drop Columns",     color: "#17C2D7", iconName: "Columns2",    category: "Transform" },
  handleMissing:  { label: "Handle Missing",   color: "#F39C12", iconName: "Eraser",      category: "Clean" },
  standardScaler: { label: "Standard Scaler",  color: "#9367B4", iconName: "BarChart2",   category: "Feature Eng." },
  oneHotEncode:   { label: "One-Hot Encode",   color: "#17C2D7", iconName: "Binary",      category: "Encoding" },
  labelEncode:    { label: "Label Encode",      color: "#17C2D7", iconName: "Hash",        category: "Encoding" },
  trainTestSplit:  { label: "Train/Test Split", color: "#28a745", iconName: "Scissors",    category: "Prepare" },
  trainModel:           { label: "Train Model",       color: "#E83E8C", iconName: "Brain",       category: "ML" },
  clusterModel:         { label: "Cluster Model",     color: "#9367B4", iconName: "Group",       category: "ML" },
  trainNeuralNetwork:   { label: "Train Neural Net",  color: "#22c55e", iconName: "Network",     category: "ML" },
  predictModel:         { label: "Predict Model",     color: "#E83E8C", iconName: "Database",    category: "ML" },
  inverseDesign:        { label: "Inverse Design",    color: "#F39C12", iconName: "BarChart2",   category: "Optimize" },
  visualizeOutput:   { label: "Visualize Output",  color: "#FF6B35", iconName: "LineChart",  category: "Viz" },
  customPython:      { label: "Custom Python",     color: "#a855f7", iconName: "Code2",      category: "Custom" },
  replayBuffer:      { label: "Replay Buffer",     color: "#06b6d4", iconName: "Database",   category: "RL" },
  trainingLoop:      { label: "Training Loop",     color: "#f97316", iconName: "RefreshCw",  category: "RL" },
  envStep:           { label: "Env Step",          color: "#84cc16", iconName: "Play",       category: "RL" },
  modelCheckpoint:   { label: "Checkpoint",        color: "#eab308", iconName: "Save",       category: "RL" },
  tokenize:          { label: "Tokenize Text",     color: "#0ea5e9", iconName: "Type",       category: "NLP" },
  buildVocab:        { label: "Build Vocabulary",  color: "#38bdf8", iconName: "Book",       category: "NLP" },
  padSequences:      { label: "Pad Sequences",     color: "#22d3ee", iconName: "AlignJustify", category: "NLP" },
  loadEmbeddings:    { label: "Load Embeddings",   color: "#0891b2", iconName: "Download",   category: "NLP" },
  tfidfVectorizer:   { label: "TF-IDF Vectorizer", color: "#67e8f9", iconName: "BarChart2",  category: "NLP" },
  dataProfile:       { label: "Data Profile",      color: "#a78bfa", iconName: "BarChart2",  category: "Analyze" },
  exportPDF:         { label: "Export PDF",         color: "#f472b6", iconName: "FileText",  category: "Export" },
  // ── Física (D-55, plan 02-08) — misma anatomía PipelineNode. Desde 11.5 (R-6/R-7) el color de la
  // categoría es el de la etapa «Física» de stages.ts: el magenta de marca está vetado en producto y
  // la tarjeta ya no usa este color (pinta la tesela con el color de la etapa del catálogo); sólo lo
  // leen el minimapa y los modales heredados.
  domainModel:             { label: "Modelo de Dominio",      color: STAGE_COLORS.physics, iconName: "Atom",      category: "Física" },
  pinnResidual:            { label: "PINN (residual-defined)", color: STAGE_COLORS.physics, iconName: "Sigma",     category: "Física" },
  neuralOperatorSurrogate: { label: "Neural Operator Surrogate", color: STAGE_COLORS.physics, iconName: "Waves", category: "Física" },
  // phycoreDesign (D-138 #3, plan 08-32): misma identidad de la categoría Física;
  // icono Compass (A5 del UI-SPEC: Atom ya lo usa domainModel).
  phycoreDesign:           { label: "Diseño phycore",           color: STAGE_COLORS.physics, iconName: "Compass",   category: "Física" },
  // cadGeometry (D-156, plan 09-13): misma identidad de la categoría Física; icono Cuboid
  // (verificado en lucide 1.7); label en inglés como el resto de la paleta (D-162: el label de
  // NODE_META es dato de respaldo).
  cadGeometry:             { label: "CAD Geometry",              color: STAGE_COLORS.physics, iconName: "Cuboid",    category: "Física" },
};

export const NODE_KIND_ORDER: NodeKind[] = [
  "dataSource",
  "filterRows",
  "dropColumns",
  "handleMissing",
  "standardScaler",
  "oneHotEncode",
  "labelEncode",
  "trainTestSplit",
  "trainModel",
  "clusterModel",
  "trainNeuralNetwork",
  "predictModel",
  "inverseDesign",
  "visualizeOutput",
  "customPython",
  "replayBuffer",
  "trainingLoop",
  "envStep",
  "modelCheckpoint",
  "tokenize",
  "buildVocab",
  "padSequences",
  "loadEmbeddings",
  "tfidfVectorizer",
  "dataProfile",
  "exportPDF",
  // ── Física (D-55, plan 02-08) — los 3 agrupados bajo la categoría "Física" ──
  "domainModel",
  "pinnResidual",
  "neuralOperatorSurrogate",
  "phycoreDesign",
  "cadGeometry",
];

export function defaultParams(kind: NodeKind): Record<string, unknown> {
  switch (kind) {
    case "dataSource":     return {};
    case "filterRows":     return { column: "", operator: ">", value: "" };
    case "dropColumns":    return { columns: [] as string[] };
    case "handleMissing":  return { strategy: "mean", columns: [] as string[] };
    case "standardScaler": return { columns: [] as string[] };
    case "oneHotEncode":   return { columns: [] as string[], drop_first: false };
    case "labelEncode":    return { columns: [] as string[] };
    case "trainTestSplit":  return { ratio: 0.2, seed: 42 };
    case "trainModel":      return { algorithm: "logistic_regression", target: "", features: [] as string[] };
    case "clusterModel":          return { algorithm: "kmeans", features: [] as string[], n_clusters: 3, eps: 0.5, min_samples: 5 };
    case "trainNeuralNetwork":    return { target: "", target_cols: [] as string[], task: "", epochs: 30, lr: 0.001, batch_size: 32, nn_graph: null };
    case "predictModel":          return {};
    case "inverseDesign":         return {
      desired_outputs: {} as Record<string, number>,
      n_steps: 200,
      lr: 0.05,
      n_starts: 3,
      optimizer: "adam",
      early_stopping: true,
      patience: 20,
      constraint_method: "augmented_lagrangian",
      bounds: {} as Record<string, [number, number]>,
      feature_lock: {} as Record<string, number>,
      constraints: [] as unknown[],
    };
    case "visualizeOutput":    return { chart_type: "scatter", x_col: "", y_col: "", color_col: "" };
    case "customPython":       return {
      code: "# inputs dict contains your declared input ports\n# assign outputs = {...} before the end\noutputs = {\"df\": inputs.get(\"df\")}",
      io_contract: { inputs: [{ name: "df", type: "DataFrame" }], outputs: [{ name: "df", type: "DataFrame" }] } as IOContract,
      timeout: 60,
    };
    case "replayBuffer":       return { capacity: 10000, prioritized: false, alpha: 0.6, beta: 0.4 };
    case "trainingLoop":       return { steps: 5000, eval_every: 500, log_every: 100, target_update_every: 200 };
    case "envStep":            return { ticks: 1 };
    case "modelCheckpoint":    return { checkpoint_name: "", mode: "save" };
    case "tokenize":           return {
      text_column: "",
      method: "whitespace",      // "whitespace" | "regex_word" | "char"
      lowercase: true,
      strip_punct: false,
      output_column: "",          // empty → defaults to `<text_column>_tokens`
    };
    case "buildVocab":         return {
      tokens_column: "",
      vocab_size: 10000,
      min_freq: 2,
      special_tokens: ["<pad>", "<unk>", "<bos>", "<eos>"] as string[],
    };
    case "padSequences":       return {
      tokens_column: "",
      max_length: 128,
      padding: "post",            // "pre" | "post"
      truncating: "post",         // "pre" | "post"
      output_column: "",
      add_bos: false,
      add_eos: false,
    };
    case "loadEmbeddings":     return {
      embedding_path: "",         // server-side absolute path or relative to backend/runs
      dim: 100,
    };
    case "tfidfVectorizer":    return {
      text_column: "",
      max_features: 1000,
      ngram_range_min: 1,
      ngram_range_max: 1,
      lowercase: true,
    };
    case "dataProfile":        return {
      columns: [] as string[],
    };
    case "exportPDF":          return {
      title: "Quasar Studio Report",
    };
    // ── Física (D-55, plan 02-08) — claves IDÉNTICAS a las que leen los handlers del
    //    plan 06 (backend/app/services/pipeline_service.py: _execute_pinn_residual_node,
    //    domainModel, neuralOperatorSurrogate). ──
    case "domainModel":        return {
      ref: "",                 // "nombre@versión" del registro; vacío → "no seleccionado"
      n_samples: 64,
      fidelity: null,          // nivel de la escalera de fidelidad de la versión elegida
      seed: 42,
    };
    case "pinnResidual":       return {
      feature_cols: [] as string[],
      target_cols: [] as string[],
      residual: { template: "turbomachinery_compressor.energy_balance" },
      backend: "core",
      ensemble_k: 1,
      epochs: 200,
      physics_weight: 1.0,
    };
    case "neuralOperatorSurrogate": return {
      backend: "physicsnemo",
      model_name: "FNO",
      model_config: {} as Record<string, unknown>,
    };
    // ── phycore (D-138 #3, plan 08-32) — claves IDÉNTICAS a las que lee
    //    _execute_phycore_design_node (08-27); defaults y topes del backend
    //    (_PHYCORE_NODE_DEFAULTS / _PHYCORE_NODE_CAPS); pop/generations/seed con los
    //    defaults del plan 08-32 (32 / 12 / 71). ──
    case "phycoreDesign":      return {
      ref: "",                 // "nombre@versión" del registro; vacío → aviso en el panel
      search: "nsga2",         // "nsga2" | "psl" (psl exige torch; el backend lo re-valida)
      fidelity: null,          // nombre del nivel de la escalera; null → 0 (más barato)
      n_init: 24,
      rounds: 2,
      batch_size: 8,
      pop: 32,                 // vaciar el campo en el panel → null → derivado por search_plan
      generations: 12,         // ídem
      seed: 71,
    };
    // ── cadGeometry (D-156, plan 09-13) — claves IDÉNTICAS a las que lee
    //    _execute_cad_geometry_node (09-10): ref, outputs (STEP+STL fijos, ≤ 4), bindings. ──
    case "cadGeometry":        return {
      ref: "",                 // "nombre@versión" del registry CAD; vacío → «Elige un generador publicado»
      outputs: ["step", "stl"] as string[],
      bindings: [] as unknown[],
    };
  }
}

export interface DatasetInfo {
  filename: string;
  rows: number;
  col_count: number;
  columns: string[];
  numericColumns: string[];
}
