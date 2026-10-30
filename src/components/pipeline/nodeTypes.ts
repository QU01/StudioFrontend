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
  | "cadGeometry"
  // ── Simulación (fase 32.6 del CFD) — espejo de pipeline/simulation_nodes.py ──
  | "femSimulation"
  | "cfdSimulation"
  | "simBatch"
  | "simDataset";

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
  // Simulación (fase 32.6 del CFD): corridas FEM/CFD, lotes y datasets como nodos del grafo.
  femSimulation:           { label: "FEM Simulation",            color: STAGE_COLORS.physics, iconName: "Box",       category: "Física" },
  cfdSimulation:           { label: "CFD Simulation",            color: STAGE_COLORS.physics, iconName: "Wind",      category: "Física" },
  simBatch:                { label: "Simulation Batch",          color: STAGE_COLORS.physics, iconName: "Layers",    category: "Física" },
  simDataset:              { label: "Simulation Dataset",        color: STAGE_COLORS.physics, iconName: "Table",     category: "Física" },
};

export interface DatasetInfo {
  filename: string;
  rows: number;
  col_count: number;
  columns: string[];
  numericColumns: string[];
}
