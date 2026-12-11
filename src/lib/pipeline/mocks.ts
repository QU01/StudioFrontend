/** Typed, deterministic D-231 scenarios, seeded from the canonical backend fixtures. */
import type { CatalogResponse, RunEvent, RunManifest, VersionEntry, ConflictPayload, TemplateSpec, PipelineListItem, SchemaResponse, OpenDocument } from "./contracts";

export const mockCatalog: CatalogResponse = {
  "catalogVersion": "11.5.1",
  "nodes": [
    {
      "kind": "dataSource",
      "stage": "data",
      "category": "data",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Fuente de datos",
        "en": "Data source"
      },
      "summary": {
        "es": "Paso de fuente de datos",
        "en": "Data source step"
      },
      "why": {
        "es": "Úsalo para fuente de datos.",
        "en": "Use it for data source."
      },
      "description": {
        "es": "Procesa sus entradas con los parámetros configurados.",
        "en": "Processes inputs with the configured parameters."
      },
      "inputs": [],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [],
      "howTo": {
        "steps": [
          {
            "es": "Configura las entradas antes de ejecutar.",
            "en": "Configure inputs before running."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [
        {
          "kind": "tokenize",
          "viaOutput": "df",
          "why": {
            "es": "Continúa con Dividir texto en tokens.",
            "en": "Continue with Tokenize text."
          }
        }
      ],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1"
    },
    {
      "kind": "buildVocab",
      "stage": "prepare",
      "category": "prepare",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Construir vocabulario",
        "en": "Build vocabulary"
      },
      "summary": {
        "es": "Paso de construir vocabulario",
        "en": "Build vocabulary step"
      },
      "why": {
        "es": "Úsalo para construir vocabulario.",
        "en": "Use it for build vocabulary."
      },
      "description": {
        "es": "Procesa sus entradas con los parámetros configurados.",
        "en": "Processes inputs with the configured parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "outputs": [
        {
          "name": "vocab",
          "type": "Vocab",
          "required": true,
          "description": {
            "es": "Puerto vocab",
            "en": "vocab port"
          }
        },
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "column",
          "label": {
            "es": "Columna de texto",
            "en": "Text column"
          },
          "type": "column",
          "required": true,
          "default": "texto",
          "help": {
            "es": "Elige la columna con frases.",
            "en": "Choose the sentence column."
          },
          "columnSource": "input:df"
        },
        {
          "name": "min_freq",
          "label": {
            "es": "Frecuencia mínima",
            "en": "Minimum frequency"
          },
          "type": "integer",
          "required": true,
          "default": 2,
          "min": 1.0,
          "max": 100.0
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Selecciona {column} y fija la frecuencia mínima en {min_freq}.",
            "en": "Select {column} and set minimum frequency to {min_freq}."
          },
          {
            "es": "Conserva palabras con frecuencia mínima {min_freq}.",
            "en": "Keep words with minimum frequency {min_freq}."
          }
        ],
        "after": [
          "dataSource"
        ],
        "before": [
          "padSequences",
          "trainNeuralNetwork"
        ],
        "commonErrors": [
          {
            "symptom": {
              "es": "No hay texto.",
              "en": "No text found."
            },
            "fix": {
              "es": "Elige una columna de texto.",
              "en": "Choose a text column."
            }
          }
        ],
        "template": "text_classification_nn"
      },
      "suggestedNext": [
        {
          "kind": "padSequences",
          "viaOutput": "vocab",
          "why": {
            "es": "Continúa con Ajustar longitud de secuencias.",
            "en": "Continue with Pad sequences."
          }
        }
      ],
      "compat": [
        {
          "port": "df",
          "why": {
            "es": "Necesita una tabla con texto.",
            "en": "Needs a table with text."
          }
        }
      ],
      "example": {
        "before": {
          "es": "Dos frases de ejemplo.",
          "en": "Two example sentences."
        },
        "after": {
          "es": "Vocabulario con tokens especiales.",
          "en": "Vocabulary with special tokens."
        }
      },
      "cacheable": true,
      "handlerVersion": "1"
    },
    {
      "kind": "trainingLoop",
      "stage": "model",
      "category": "model",
      "icon": "Workflow",
      "maturity": "beta",
      "label": {
        "es": "Bucle de entrenamiento",
        "en": "Training loop"
      },
      "summary": {
        "es": "Paso de bucle de entrenamiento",
        "en": "Training loop step"
      },
      "why": {
        "es": "Úsalo para bucle de entrenamiento.",
        "en": "Use it for training loop."
      },
      "description": {
        "es": "Procesa sus entradas con los parámetros configurados.",
        "en": "Processes inputs with the configured parameters."
      },
      "inputs": [
        {
          "name": "model",
          "type": "Any",
          "required": true,
          "description": {
            "es": "Puerto model",
            "en": "model port"
          }
        },
        {
          "name": "data",
          "type": "DataFrame",
          "required": false,
          "description": {
            "es": "Puerto data",
            "en": "data port"
          }
        }
      ],
      "outputs": [
        {
          "name": "model",
          "type": "Any",
          "required": true,
          "description": {
            "es": "Puerto model",
            "en": "model port"
          }
        },
        {
          "name": "metrics",
          "type": "Dict",
          "required": true,
          "description": {
            "es": "Puerto metrics",
            "en": "metrics port"
          }
        },
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "epochs",
          "label": {
            "es": "Épocas",
            "en": "Epochs"
          },
          "type": "integer",
          "required": true,
          "default": 3,
          "min": 1.0
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta un modelo con train_step(batch).",
            "en": "Connect a model with train_step(batch)."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": false,
      "handlerVersion": "1"
    },
    {
      "kind": "replayBuffer",
      "stage": "model",
      "category": "model",
      "icon": "Workflow",
      "maturity": "demo",
      "label": {
        "es": "Memoria de repetición",
        "en": "Replay buffer"
      },
      "summary": {
        "es": "Paso de memoria de repetición",
        "en": "Replay buffer step"
      },
      "why": {
        "es": "Úsalo para memoria de repetición.",
        "en": "Use it for replay buffer."
      },
      "description": {
        "es": "Procesa sus entradas con los parámetros configurados.",
        "en": "Processes inputs with the configured parameters."
      },
      "inputs": [
        {
          "name": "transitions",
          "type": "DataFrame",
          "required": false,
          "description": {
            "es": "Puerto transitions",
            "en": "transitions port"
          }
        }
      ],
      "outputs": [
        {
          "name": "buffer",
          "type": "Any",
          "required": true,
          "description": {
            "es": "Puerto buffer",
            "en": "buffer port"
          }
        }
      ],
      "params": [],
      "howTo": {
        "steps": [
          {
            "es": "Configura las entradas antes de ejecutar.",
            "en": "Configure inputs before running."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": [],
        "missing": {
          "es": "PER sin SumTree; nodo ilustrativo.",
          "en": "PER without SumTree; illustrative node."
        }
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": false,
      "handlerVersion": "1"
    },
    {
      "kind": "filterRows",
      "stage": "data",
      "category": "data",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Filtrar filas",
        "en": "Filter rows"
      },
      "summary": {
        "es": "Filtrar filas en el pipeline.",
        "en": "Filter rows in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Filtrar filas usando los parámetros elegidos.",
        "en": "Filter rows using the selected parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "condition",
          "label": {
            "es": "Parámetro condition",
            "en": "Parameter condition"
          },
          "type": "string",
          "required": true,
          "default": null
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "tokenize",
      "stage": "prepare",
      "category": "prepare",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Dividir texto en tokens",
        "en": "Tokenize text"
      },
      "summary": {
        "es": "Dividir texto en tokens en el pipeline.",
        "en": "Tokenize text in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Dividir texto en tokens usando los parámetros elegidos.",
        "en": "Tokenize text using the selected parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "column",
          "label": {
            "es": "Parámetro column",
            "en": "Parameter column"
          },
          "type": "string",
          "required": true,
          "default": null
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [
        {
          "kind": "buildVocab",
          "viaOutput": "df",
          "why": {
            "es": "Continúa con Construir vocabulario.",
            "en": "Continue with Build vocabulary."
          }
        }
      ],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "padSequences",
      "stage": "prepare",
      "category": "prepare",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Ajustar longitud de secuencias",
        "en": "Pad sequences"
      },
      "summary": {
        "es": "Ajustar longitud de secuencias en el pipeline.",
        "en": "Pad sequences in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Ajustar longitud de secuencias usando los parámetros elegidos.",
        "en": "Pad sequences using the selected parameters."
      },
      "inputs": [
        {
          "name": "vocab",
          "type": "Vocab",
          "required": true,
          "description": {
            "es": "Puerto vocab",
            "en": "vocab port"
          }
        },
        {
          "name": "data",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto data",
            "en": "data port"
          }
        }
      ],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "max_length",
          "label": {
            "es": "Parámetro max_length",
            "en": "Parameter max_length"
          },
          "type": "string",
          "required": true,
          "default": null
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [
        {
          "kind": "trainNeuralNetwork",
          "viaOutput": "df",
          "why": {
            "es": "Continúa con Entrenar red neuronal.",
            "en": "Continue with Train neural network."
          }
        }
      ],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "loadEmbeddings",
      "stage": "model",
      "category": "model",
      "icon": "Workflow",
      "maturity": "beta",
      "label": {
        "es": "Cargar embeddings",
        "en": "Load embeddings"
      },
      "summary": {
        "es": "Cargar embeddings en el pipeline.",
        "en": "Load embeddings in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Cargar embeddings usando los parámetros elegidos.",
        "en": "Load embeddings using the selected parameters."
      },
      "inputs": [
        {
          "name": "vocab",
          "type": "Vocab",
          "required": true,
          "description": {
            "es": "Puerto vocab",
            "en": "vocab port"
          }
        },
        {
          "name": "data",
          "type": "DataFrame",
          "required": false,
          "description": {
            "es": "Puerto data",
            "en": "data port"
          }
        }
      ],
      "outputs": [
        {
          "name": "embeddings",
          "type": "NumpyArray",
          "required": true,
          "description": {
            "es": "Puerto embeddings",
            "en": "embeddings port"
          }
        },
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "embedding_id",
          "label": {
            "es": "Parámetro embedding_id",
            "en": "Parameter embedding_id"
          },
          "type": "string",
          "required": true,
          "default": null
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "trainNeuralNetwork",
      "stage": "model",
      "category": "model",
      "icon": "Workflow",
      "maturity": "beta",
      "label": {
        "es": "Entrenar red neuronal",
        "en": "Train neural network"
      },
      "summary": {
        "es": "Entrenar red neuronal en el pipeline.",
        "en": "Train neural network in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Entrenar red neuronal usando los parámetros elegidos.",
        "en": "Train neural network using the selected parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        },
        {
          "name": "vocab",
          "type": "Vocab",
          "required": false,
          "description": {
            "es": "Puerto vocab",
            "en": "vocab port"
          }
        },
        {
          "name": "embeddings",
          "type": "NumpyArray",
          "required": false,
          "description": {
            "es": "Puerto embeddings",
            "en": "embeddings port"
          }
        }
      ],
      "outputs": [
        {
          "name": "model",
          "type": "TorchModel",
          "required": true,
          "description": {
            "es": "Puerto model",
            "en": "model port"
          }
        },
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "epochs",
          "label": {
            "es": "Épocas",
            "en": "Epochs"
          },
          "type": "integer",
          "required": true,
          "default": 3,
          "min": 1
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [
        {
          "kind": "predictModel",
          "viaOutput": "model",
          "why": {
            "es": "Continúa con Predecir con el modelo.",
            "en": "Continue with Predict with model."
          }
        }
      ],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "predictModel",
      "stage": "model",
      "category": "model",
      "icon": "Workflow",
      "maturity": "beta",
      "label": {
        "es": "Predecir con el modelo",
        "en": "Predict with model"
      },
      "summary": {
        "es": "Predecir con el modelo en el pipeline.",
        "en": "Predict with model in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Predecir con el modelo usando los parámetros elegidos.",
        "en": "Predict with model using the selected parameters."
      },
      "inputs": [
        {
          "name": "model",
          "type": "TorchModel",
          "required": true,
          "description": {
            "es": "Puerto model",
            "en": "model port"
          }
        },
        {
          "name": "data",
          "type": "DataFrame",
          "required": false,
          "description": {
            "es": "Puerto data",
            "en": "data port"
          }
        }
      ],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "trainModel",
      "stage": "model",
      "category": "model",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Entrenar modelo",
        "en": "Train model"
      },
      "summary": {
        "es": "Entrenar modelo en el pipeline.",
        "en": "Train model in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Entrenar modelo usando los parámetros elegidos.",
        "en": "Train model using the selected parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "outputs": [
        {
          "name": "model",
          "type": "TorchModel",
          "required": true,
          "description": {
            "es": "Puerto model",
            "en": "model port"
          }
        },
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "target",
          "label": {
            "es": "Parámetro target",
            "en": "Parameter target"
          },
          "type": "string",
          "required": true,
          "default": null
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "dataProfile",
      "stage": "results",
      "category": "results",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Analizar datos",
        "en": "Profile data"
      },
      "summary": {
        "es": "Analizar datos en el pipeline.",
        "en": "Profile data in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Analizar datos usando los parámetros elegidos.",
        "en": "Profile data using the selected parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [
        {
          "kind": "exportPDF",
          "viaOutput": "profile",
          "why": {
            "es": "Continúa con Exportar informe PDF.",
            "en": "Continue with Export PDF report."
          }
        }
      ],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "exportPDF",
      "stage": "results",
      "category": "results",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Exportar informe PDF",
        "en": "Export PDF report"
      },
      "summary": {
        "es": "Exportar informe PDF en el pipeline.",
        "en": "Export PDF report in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Exportar informe PDF usando los parámetros elegidos.",
        "en": "Export PDF report using the selected parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "domainModel",
      "stage": "physics",
      "category": "physics",
      "icon": "Workflow",
      "maturity": "stable",
      "label": {
        "es": "Modelo de dominio",
        "en": "Domain model"
      },
      "summary": {
        "es": "Modelo de dominio en el pipeline.",
        "en": "Domain model in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Modelo de dominio usando los parámetros elegidos.",
        "en": "Domain model using the selected parameters."
      },
      "inputs": [],
      "outputs": [
        {
          "name": "records",
          "type": "Dict",
          "required": true,
          "description": {
            "es": "Puerto records",
            "en": "records port"
          }
        },
        {
          "name": "dataset",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto dataset",
            "en": "dataset port"
          }
        }
      ],
      "params": [
        {
          "name": "ref",
          "label": {
            "es": "Parámetro ref",
            "en": "Parameter ref"
          },
          "type": "string",
          "required": true,
          "default": null
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": true,
      "handlerVersion": "1.0.0"
    },
    {
      "kind": "customPython",
      "stage": "advanced",
      "category": "advanced",
      "icon": "Code",
      "maturity": "stable",
      "label": {
        "es": "Código Python",
        "en": "Python code"
      },
      "summary": {
        "es": "Código Python en el pipeline.",
        "en": "Python code in the pipeline."
      },
      "why": {
        "es": "Conecta esta etapa para transformar tus datos.",
        "en": "Connect this stage to transform your data."
      },
      "description": {
        "es": "Código Python usando los parámetros elegidos.",
        "en": "Python code using the selected parameters."
      },
      "inputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "outputs": [
        {
          "name": "df",
          "type": "DataFrame",
          "required": true,
          "description": {
            "es": "Puerto df",
            "en": "df port"
          }
        }
      ],
      "params": [
        {
          "name": "code",
          "label": {
            "es": "Parámetro code",
            "en": "Parameter code"
          },
          "type": "string",
          "required": true,
          "default": null
        }
      ],
      "howTo": {
        "steps": [
          {
            "es": "Conecta la entrada y configura los parámetros.",
            "en": "Connect the input and configure parameters."
          }
        ],
        "after": [],
        "before": [],
        "commonErrors": []
      },
      "suggestedNext": [],
      "compat": [],
      "cacheable": false,
      "handlerVersion": "1.0.0"
    }
  ]
};

export const mockRunScenario: RunEvent[] = [
  {
    "seq": 0,
    "run_id": "run_0123456789ab",
    "type": "run",
    "t_ms": 0.0,
    "status": "running"
  },
  {
    "seq": 1,
    "run_id": "run_0123456789ab",
    "type": "node",
    "t_ms": 10.0,
    "node_id": "source",
    "status": "running",
    "progress": {
      "current": 0,
      "total": 5,
      "unit": {
        "es": "filas",
        "en": "rows"
      },
      "phase": {
        "es": "Leyendo datos",
        "en": "Reading data"
      }
    }
  },
  {
    "seq": 2,
    "run_id": "run_0123456789ab",
    "type": "node",
    "t_ms": 25.0,
    "node_id": "source",
    "status": "success",
    "duration_ms": 15.0,
    "summary": {
      "es": "5 filas cargadas.",
      "en": "5 rows loaded."
    },
    "log_line": {
      "t_ms": 25.0,
      "text": {
        "es": "Lectura terminada.",
        "en": "Read completed."
      }
    },
    "refs": {
      "table": {
        "path": "nodes/source/output.parquet",
        "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "size": 2048,
        "kind": "dataframe",
        "port": "df"
      }
    },
    "output_preview": {
      "columns": [
        "texto",
        "clase"
      ],
      "rows": [
        [
          "Una turbina eficiente",
          1
        ],
        [
          "Datos incompletos",
          0
        ],
        [
          "El modelo converge",
          1
        ],
        [
          "Falta el archivo",
          0
        ],
        [
          "Buen resultado",
          1
        ]
      ]
    }
  },
  {
    "seq": 3,
    "run_id": "run_0123456789ab",
    "type": "node",
    "t_ms": 26.0,
    "node_id": "cached_source",
    "status": "cached",
    "duration_ms": 1.0,
    "cached_from": {
      "run_id": "run_abcdef012345",
      "node_id": "source"
    },
    "refs": {
      "table": {
        "path": "nodes/source/output.parquet",
        "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "size": 2048,
        "kind": "dataframe",
        "port": "df"
      }
    },
    "output_preview": {
      "columns": [
        "texto",
        "clase"
      ],
      "rows": [
        [
          "Una turbina eficiente",
          1
        ],
        [
          "Datos incompletos",
          0
        ],
        [
          "El modelo converge",
          1
        ],
        [
          "Falta el archivo",
          0
        ],
        [
          "Buen resultado",
          1
        ]
      ]
    }
  },
  {
    "seq": 4,
    "run_id": "run_0123456789ab",
    "type": "node",
    "t_ms": 27.0,
    "node_id": "train",
    "status": "waiting",
    "waiting_on": "embeddings"
  },
  {
    "seq": 5,
    "run_id": "run_0123456789ab",
    "type": "node",
    "t_ms": 30.0,
    "node_id": "embeddings",
    "status": "error",
    "duration_ms": 3.0,
    "error": {
      "code": "EMBEDDINGS_FILE_MISSING",
      "message_es": "No se encuentra el archivo de embeddings elegido.",
      "message_en": "The selected embeddings file cannot be found.",
      "fix_steps_es": [
        "Elige otro archivo o súbelo desde tu equipo.",
        "Comprueba la ruta del archivo."
      ],
      "fix_steps_en": [
        "Choose another file or upload it from your computer.",
        "Check the file path."
      ],
      "detail": "FileNotFoundError: glove.6B.100d.txt",
      "file": "glove.6B.100d.txt"
    }
  },
  {
    "seq": 6,
    "run_id": "run_0123456789ab",
    "type": "node",
    "t_ms": 31.0,
    "node_id": "train",
    "status": "skipped",
    "summary": {
      "es": "Omitido porque falló embeddings.",
      "en": "Skipped because embeddings failed."
    }
  },
  {
    "seq": 7,
    "run_id": "run_0123456789ab",
    "type": "node",
    "t_ms": 35.0,
    "node_id": "independent",
    "status": "success",
    "duration_ms": 8.0,
    "summary": {
      "es": "Rama independiente terminada.",
      "en": "Independent branch finished."
    }
  },
  {
    "seq": 8,
    "run_id": "run_0123456789ab",
    "type": "run",
    "t_ms": 36.0,
    "status": "error"
  }
];

export const mockManifests: Record<string, RunManifest> = {
  "ok": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "success",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "success",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "cached",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "success",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "withBeta": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "success",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [
      "train"
    ],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "success",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "cached",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "success",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "withDemo": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "success",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": true,
    "demo_nodes": [
      "replay"
    ],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "success",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "cached",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "success",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "datasetChanged": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "success",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 120000000,
      "copied": false,
      "copy_path": null,
      "reproducible": "changed"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "success",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "cached",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "success",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "datasetMissing": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "success",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 120000000,
      "copied": false,
      "copy_path": null,
      "reproducible": "missing"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "success",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "cached",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "success",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "largeDataset": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "success",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 120000000,
      "copied": false,
      "copy_path": null,
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "success",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "cached",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "success",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "withError": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "error",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [
      "train"
    ],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "success",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "cached",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "embeddings",
        "kind": "loadEmbeddings",
        "status": "error",
        "duration_ms": 3.0,
        "error": {
          "code": "EMBEDDINGS_FILE_MISSING",
          "message_es": "No se encuentra el archivo de embeddings elegido.",
          "message_en": "The selected embeddings file cannot be found.",
          "fix_steps_es": [
            "Elige otro archivo o súbelo desde tu equipo.",
            "Comprueba la ruta del archivo."
          ],
          "fix_steps_en": [
            "Choose another file or upload it from your computer.",
            "Check the file path."
          ],
          "detail": "FileNotFoundError: glove.6B.100d.txt",
          "file": "glove.6B.100d.txt"
        }
      },
      {
        "node_id": "train",
        "kind": "trainingLoop",
        "status": "skipped",
        "summary": {
          "es": "Faltan embeddings.",
          "en": "Embeddings missing."
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "success",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "queued": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "queued",
    "started_at": "2026-10-20T18:00:00Z",
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "queued",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "queued",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "queued",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "running": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "running",
    "started_at": "2026-10-20T18:00:00Z",
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "running",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "running",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "running",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "stopped": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "stopped",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "stopped",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "stopped",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "stopped",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  },
  "interrupted": {
    "run_id": "run_0123456789ab",
    "run_number": 1,
    "started_by": "usuario",
    "pipeline_id": "pl_0123456789ab",
    "draft": true,
    "base_version": 0,
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "status": "interrupted",
    "started_at": "2026-10-20T18:00:00Z",
    "finished_at": "2026-10-20T18:00:01Z",
    "duration_ms": 36.0,
    "seed": 71,
    "app_version": "2.1.0",
    "engine_version": "11.5.1",
    "torch_version": "2.13.0",
    "con_nodos_demo": false,
    "demo_nodes": [],
    "beta_nodes": [],
    "dataset": {
      "path": "/synthetic/workspace/session.parquet",
      "filename": "frases.csv",
      "sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "size": 2048,
      "copied": true,
      "copy_path": "inputs/session.parquet",
      "reproducible": "yes"
    },
    "nodes": [
      {
        "node_id": "source",
        "kind": "dataSource",
        "label": "Datos",
        "status": "stopped",
        "duration_ms": 15.0,
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "cached_source",
        "kind": "dataSource",
        "status": "stopped",
        "duration_ms": 1.0,
        "cached_from": {
          "run_id": "run_abcdef012345",
          "node_id": "source"
        },
        "refs": {
          "table": {
            "path": "nodes/source/output.parquet",
            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size": 2048,
            "kind": "dataframe",
            "port": "df"
          }
        },
        "output_preview": {
          "columns": [
            "texto",
            "clase"
          ],
          "rows": [
            [
              "Una turbina eficiente",
              1
            ],
            [
              "Datos incompletos",
              0
            ],
            [
              "El modelo converge",
              1
            ],
            [
              "Falta el archivo",
              0
            ],
            [
              "Buen resultado",
              1
            ]
          ]
        }
      },
      {
        "node_id": "independent",
        "kind": "filterRows",
        "status": "stopped",
        "duration_ms": 8.0
      }
    ],
    "effective_params": {
      "source": {},
      "train": {
        "epochs": 3
      }
    },
    "candidate_only": false,
    "version": null,
    "committed_revision": null
  }
};

export const mockVersions: VersionEntry[] = [
  {
    "version": 1,
    "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "origin": "usuario",
    "imported": true,
    "created_at": "2026-10-20T18:00:00Z",
    "name": "Clasificador de texto",
    "parent": null
  },
  {
    "version": 2,
    "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "origin": "quo",
    "parent": 1,
    "created_at": "2026-10-20T18:00:00Z",
    "name": "Clasificador de texto"
  },
  {
    "version": 3,
    "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "origin": "usuario",
    "parent": 2,
    "restored_from": 1,
    "created_at": "2026-10-20T18:00:00Z",
    "name": "Clasificador de texto"
  },
  {
    "version": 4,
    "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "graph_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "origin": "mcp:claude-desktop",
    "parent": 3,
    "created_at": "2026-10-20T18:00:00Z",
    "name": "Clasificador de texto"
  }
];

export const mockConflict: ConflictPayload = {
  "conflict": "version",
  "base_version": 2,
  "current_version": 4,
  "origin": "mcp:claude-desktop",
  "diff_sections": [
    {
      "id": "nodes",
      "status": "added",
      "diff": "--- v2/nodes\n+++ v4/nodes\n@@ -0,0 +1 @@\n+{\"id\":\"vocab\",\"kind\":\"buildVocab\"}\n",
      "added": 1,
      "removed": 0,
      "fullContent": "[{\"id\":\"vocab\",\"kind\":\"buildVocab\"}]"
    },
    {
      "id": "edges",
      "status": "added",
      "diff": "--- v2/edges\n+++ v4/edges\n@@ -0,0 +1 @@\n+source:df -> vocab:df\n",
      "added": 1,
      "removed": 0,
      "fullContent": "source:df -> vocab:df"
    },
    {
      "id": "params",
      "status": "changed",
      "diff": "--- v2/params\n+++ v4/params\n@@ -1 +1 @@\n-{\"min_freq\":2}\n+{\"min_freq\":3}\n",
      "added": 1,
      "removed": 1,
      "fullContent": "{\"min_freq\":3}"
    }
  ]
};

export const mockTemplates: TemplateSpec[] = [
  {
    "id": "text_classification_nn",
    "category": "text",
    "title": {
      "es": "Clasificar texto con red neuronal",
      "en": "Classify text with a neural network"
    },
    "description": {
      "es": "Entrena una red neuronal con tus frases.",
      "en": "Train a neural network with your sentences."
    },
    "needs": {
      "es": "Una tabla con texto y etiquetas.",
      "en": "A table with text and labels."
    },
    "nodes": [
      {
        "id": "source",
        "kind": "dataSource",
        "params": {},
        "position": {
          "x": 0.0,
          "y": 0.0
        },
        "label": "Datos"
      },
      {
        "id": "vocab",
        "kind": "buildVocab",
        "params": {
          "column": "texto",
          "min_freq": 2
        },
        "position": {
          "x": 240.0,
          "y": 0.0
        }
      },
      {
        "id": "pad",
        "kind": "padSequences",
        "params": {
          "max_length": 32
        },
        "position": {
          "x": 480.0,
          "y": 0.0
        }
      },
      {
        "id": "train",
        "kind": "trainNeuralNetwork",
        "params": {
          "epochs": 3
        },
        "position": {
          "x": 720.0,
          "y": 0.0
        }
      }
    ],
    "edges": [
      {
        "id": "source-vocab",
        "source": "source",
        "sourceHandle": "df",
        "target": "vocab",
        "targetHandle": "df"
      },
      {
        "id": "vocab-pad",
        "source": "vocab",
        "sourceHandle": "vocab",
        "target": "pad",
        "targetHandle": "vocab"
      },
      {
        "id": "source-pad",
        "source": "source",
        "sourceHandle": "df",
        "target": "pad",
        "targetHandle": "data"
      },
      {
        "id": "pad-train",
        "source": "pad",
        "sourceHandle": "df",
        "target": "train",
        "targetHandle": "df"
      },
      {
        "id": "vocab-train",
        "source": "vocab",
        "sourceHandle": "vocab",
        "target": "train",
        "targetHandle": "vocab"
      }
    ],
    "estimated_duration_s": 30.0,
    "sample_dataset": {
      "id": "frases_es",
      "filename": "frases.csv",
      "rows": 120
    },
    "is_new": true
  }
];

export const mockPipelineList: PipelineListItem[] = [
  {
    "doc_id": "pl_0123456789ab",
    "name": "Clasificador de texto",
    "project": {
      "remote_id": 7,
      "name": "Ejemplo NLP"
    },
    "version": 4,
    "updated_at": "2026-10-20T18:00:00Z",
    "last_origins": [
      "mcp:claude-desktop",
      "usuario",
      "quo",
      "usuario"
    ],
    "last_run": {
      "run_id": "run_0123456789ab",
      "status": "error",
      "failed_node": "embeddings",
      "duration_ms": 36.0,
      "con_nodos_demo": false
    },
    "legacy_remote_id": 21
  }
];

export const mockSchema: SchemaResponse = {
  "nodes": {
    "source": {
      "status": "known",
      "columns": [
        {
          "name": "texto",
          "dtype": "string",
          "created_by": "source"
        },
        {
          "name": "clase",
          "dtype": "int64"
        }
      ]
    },
    "custom": {
      "status": "unknown",
      "columns": [],
      "reason": {
        "es": "Python personalizado necesita ejecutarse.",
        "en": "Custom Python must run first."
      },
      "unknown_until": "custom"
    }
  }
};

export const mockOpenDocument: OpenDocument = {
  "doc_id": "pl_0123456789ab",
  "name": "Clasificador de texto",
  "project": {
    "remote_id": 7,
    "name": "Ejemplo NLP"
  },
  "base_version": 4,
  "head_version": 4,
  "revision": 8,
  "graph": {
    "nodes": [
      {
        "id": "source",
        "kind": "dataSource",
        "params": {},
        "position": {
          "x": 0.0,
          "y": 0.0
        },
        "label": "Datos"
      },
      {
        "id": "vocab",
        "kind": "buildVocab",
        "params": {
          "column": "texto",
          "min_freq": 2
        },
        "position": {
          "x": 240.0,
          "y": 0.0
        }
      }
    ],
    "edges": [
      {
        "id": "source-vocab",
        "source": "source",
        "sourceHandle": "df",
        "target": "vocab",
        "targetHandle": "df"
      }
    ]
  },
  "dirty": true,
  "touched_by_turn": {
    "turn_id": "turn-quo-01",
    "node_ids": [
      "vocab"
    ],
    "edge_ids": [
      "source-vocab"
    ]
  },
  "selected_node_ids": [
    "vocab"
  ],
  "created_at": "2026-10-20T18:00:00Z",
  "updated_at": "2026-10-20T18:00:00Z",
  "remote_id": 21
};
