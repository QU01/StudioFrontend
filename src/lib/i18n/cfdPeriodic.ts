import type { Widen } from "./en";

export const cfdPeriodicEn = {
  title: "Rotational periodicity", add: "Add pair", remove: "Remove pair", zoneA: "Zone A", zoneB: "Zone B", choose: "Choose a zone",
  axis: "Periodic axis", origin: "Periodic origin", pitch: "Signed pitch A → B", blades: "Passages N", tag: "rotational periodic",
  help: "One passage of N identical blades. The right-hand angle about the declared axis maps A onto B. Both mesh boundaries must match face by face after that rotation; the review checks all nodes, areas and normals.",
  loads: "Loads and coefficients refer to the modelled passage. They are not automatically multiplied by N to represent the full rotor.",
  mesh: "Use two named selections for the passage sides. Conformal pairs only: partial coverage and unmatched faces are rejected.",
  meshing: "Gmsh copies the surface mesh from A to B under the declared rotation. Internal STEP/BREP domains only.",
  noInflation: "Periodic surface constraints are not yet combined with inflation layers; layers stay disabled while a pair is declared.",
  summary: "{id}: {a} → {b} · {angle}° · N = {n}",
  matched: "{n} face pairs · full coverage", defect: "Rotated flux defect: {value}",
  pairingGap: "Relative node gap: {value}",
  issue: {
    fluent: "Rotational periodicity is supported by Quasar; the Fluent bridge does not carry this pair contract.",
    id: "Periodic pair {id}: use a unique identifier starting with a letter.", axis: "Periodic pair {id}: the axis must be finite and nonzero.",
    origin: "Periodic pair {id}: the origin needs three finite coordinates.", pitch: "Periodic pair {id}: use ±360/N degrees with integer N between 2 and 10000.",
    tolerance: "Periodic pair {id}: relative tolerance must be positive and at most 0.001.",
    zones: "Periodic pair {id}: choose two different mesh zones, each used by only one pair.",
    conflict: "Periodic pair {id}: its zones cannot also be walls with a frame, reference surfaces or rotor load surfaces.",
    undeclared: "The mesh has periodic zones: declare each pair before reviewing.",
  },
};

export const cfdPeriodicEs: Widen<typeof cfdPeriodicEn> = {
  title: "Periodicidad rotacional", add: "Añadir par", remove: "Quitar par", zoneA: "Zona A", zoneB: "Zona B", choose: "Elegir zona",
  axis: "Eje periódico", origin: "Origen periódico", pitch: "Paso con signo A → B", blades: "Pasajes N", tag: "periódica rotacional",
  help: "Un pasaje de N palas idénticas. El ángulo por la regla de la mano derecha alrededor del eje declarado lleva A a B. Las dos fronteras de la malla deben coincidir cara a cara tras ese giro; la revisión comprueba todos los nodos, áreas y normales.",
  loads: "Las cargas y coeficientes corresponden al pasaje modelado. No se multiplican automáticamente por N para representar el rotor completo.",
  mesh: "Usa dos selecciones con nombre para los lados del pasaje. Sólo pares conformes: se rechazan cobertura parcial y caras sin pareja.",
  meshing: "Gmsh copia la malla de superficie de A a B con la rotación declarada. Sólo dominio interno con STEP/BREP.",
  noInflation: "Las restricciones de superficie periódica todavía no se combinan con capas de inflación; quedan desactivadas mientras haya un par declarado.",
  summary: "{id}: {a} → {b} · {angle}° · N = {n}",
  matched: "{n} parejas de caras · cobertura completa", defect: "Defecto de flujo rotado: {value}",
  pairingGap: "Separación relativa de nodos: {value}",
  issue: {
    fluent: "Quasar admite la periodicidad rotacional; el puente Fluent no transporta este contrato de pares.",
    id: "Par periódico {id}: usa un identificador único que empiece por una letra.", axis: "Par periódico {id}: el eje debe ser finito y no nulo.",
    origin: "Par periódico {id}: el origen necesita tres coordenadas finitas.", pitch: "Par periódico {id}: usa ±360/N grados con N entero entre 2 y 10000.",
    tolerance: "Par periódico {id}: la tolerancia relativa debe ser positiva y como máximo 0,001.",
    zones: "Par periódico {id}: elige dos zonas distintas de la malla, cada una usada por un solo par.",
    conflict: "Par periódico {id}: sus zonas no pueden ser también paredes con marco, superficies de referencia o de cargas del rotor.",
    undeclared: "La malla tiene zonas periódicas: declara cada par antes de revisar.",
  },
};
