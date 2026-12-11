// cadIcons (CV-1; CV-0-CATALOGO-COMANDOS §2.2, CV-0-CONTRATO-VISUAL §1) — el juego de iconos del
// CAD, indexado por el `icon` que manda el schema. Trazos copiados del lienzo aprobado
// (`lienzo/*.dc.html`): viewBox 24, sin relleno; el componente `CadIcon` fija el grosor (1,5 a
// 20 px en la cinta, 1,6 a 14 px en filas). Los iconos que el lienzo no dibuja llevan un trazo
// sencillo del mismo estilo. Un `icon` desconocido devuelve null y el componente pinta el genérico.
//
// Puro (sólo datos): sin React ni DOM.

export interface IconShape {
  tag: "path" | "circle" | "ellipse";
  d?: string;
  cx?: number;
  cy?: number;
  r?: number;
  rx?: number;
  ry?: number;
  dashed?: boolean;
}

const p = (d: string): IconShape => ({ tag: "path", d });
const c = (cx: number, cy: number, r: number, dashed = false): IconShape => ({ tag: "circle", cx, cy, r, dashed });

export const CAD_ICONS: Readonly<Record<string, readonly IconShape[]>> = {
  // ── Sólido (lienzo Main) ──
  sketch: [p("M4 5h11v11H4zM13 21l7-7M17 11l3 3")],
  extrude: [p("M5 14l7 3 7-3M5 14v4l7 3 7-3v-4M12 11V3M9 6l3-3 3 3")],
  "extrude-cut": [p("M5 14l7 3 7-3M5 14v4l7 3 7-3v-4M12 3v8M9 8l3 3 3-3")],
  revolve: [p("M8 4v16M8 6c6 0 9 2 9 6s-3 6-9 6M14 2l3 3-3 3")],
  sweep: [p("M4 19c5 0 4-13 11-13h5M17 3l3 3-3 3")],
  // Barrido por hélice: espiras de un muelle y los extremos de su eje.
  "sweep-helix": [p("M6 20c4 0 12-2 12-4s-12-1-12-4 12-1 12-4-12-2-12-4M12 1v2M12 21v2")],
  loft: [p("M5 19h14M9 5h6M5 19L9 5M19 19L15 5")],
  fillet: [p("M5 4v9a6 6 0 0 0 6 6h9")],
  chamfer: [p("M5 4v9l6 6h9")],
  shell: [p("M5 7l7-3 7 3v10l-7 3-7-3zM9 9.5l3-1.3 3 1.3v5l-3 1.3-3-1.3z")],
  hole: [{ tag: "ellipse", cx: 12, cy: 8, rx: 7, ry: 3 }, p("M5 8v7c0 1.7 3.1 3 7 3s7-1.3 7-3V8")],
  thread: [p("M8 4h8M8 20h8M8 4v16M16 4v16M8 7l8 2M8 11l8 2M8 15l8 2")],
  "move-face": [p("M4 8l8-4 8 4-8 4zM12 12v8M9 17l3 3 3-3")],
  "pattern-linear": [p("M3 9h4v6H3zM10 9h4v6h-4zM17 9h4v6h-4z")],
  "pattern-circular": [c(12, 4.5, 1.7), c(19, 9.5, 1.7), c(16.5, 18, 1.7), c(7.5, 18, 1.7), c(5, 9.5, 1.7)],
  mirror: [p("M12 3v18M9 7l-5 5 5 5zM15 7l5 5-5 5z")],
  // CV-5: variantes de extrusión y operaciones nuevas (trazos sencillos del mismo estilo).
  "extrude-through": [p("M5 14l7 3 7-3M5 14v4l7 3 7-3v-4M12 2v20M9 19l3 3 3-3")],
  "extrude-to-face": [p("M5 16l7 3 7-3M12 15V6M9 9l3-3 3 3M4 4h16")],
  "extrude-symmetric": [p("M5 12l7 3 7-3M12 3v18M9 6l3-3 3 3M9 18l3 3 3-3")],
  "extrude-thin": [p("M5 14l7 3 7-3M5 14v4l7 3 7-3v-4M7 14V5h10v9M9 14V7h6v7")],
  "mirror-features": [p("M12 3v18M4 9h4v6H4zM16 9h4v6h-4z")],
  split: [p("M4 7l8-4 8 4v10l-8 4-8-4zM2 12h20")],
  rib: [p("M4 19h16M4 19V8M20 19V8M12 19V9M10 19l2-10 2 10")],
  draft: [p("M6 20h12M8 20l2-16h4l2 16")],
  import: [p("M12 3v12M8 11l4 4 4-4M4 17v3h16v-3")],
  union: [c(9, 12, 5.5), c(15, 12, 5.5)],
  cut: [c(9, 12, 5.5), c(15, 12, 5.5, true)],
  intersect: [c(9, 12, 5.5, true), c(15, 12, 5.5, true), p("M12 7.4a5.5 5.5 0 0 1 0 9.2 5.5 5.5 0 0 1 0-9.2z")],
  script: [p("M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14")],
  code: [p("M8 7l-5 5 5 5M16 7l5 5-5 5")],
  quo: [p("M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z")],
  // ── Boceto (lienzo Boceto) ──
  line: [p("M6 18L18 6"), c(5, 19, 1.6), c(19, 5, 1.6)],
  rect: [p("M4 7h16v10H4z")],
  circle: [c(12, 12, 8), c(12, 12, 0.8)],
  arc: [p("M4 19A15 15 0 0 1 19 4")],
  slot: [p("M8 8h8a4 4 0 0 1 0 8H8a4 4 0 0 1 0-8z")],
  spline: [p("M3 16c4-12 7 8 11-4s5-4 7-2")],
  polygon: [p("M12 3l8 6-3 10H7L4 9z")],
  trim: [p("M4 6l16 12M4 18l6-4.5M14 10.5L20 6")],
  offset: [p("M4 4h16v16H4zM8.5 8.5h7v7h-7z")],
  "sketch-fillet": [p("M5 4v9a6 6 0 0 0 6 6h9")],
  dimension: [p("M4 6v12M20 6v12M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3")],
  coincident: [c(12, 12, 3), p("M3 12h6M15 12h6")],
  tangent: [c(11, 14, 6), p("M3 8h18")],
  parallel: [p("M6 20l6-16M12 20l6-16")],
  equal: [p("M5 9h14M5 15h14")],
  project: [p("M12 3v10M8 9l4 4 4-4M4 17l8 4 8-4")],
  // Curvas: perfil alar (borde de ataque redondo a la izquierda, de salida afilado) y un «+» de insertar.
  curves: [p("M2.5 10c1.4-3.6 7.6-4.6 18.5-1.2C12.5 11.6 5.2 12.6 2.5 10z"), p("M17 15v6M14 18h6")],
  finish: [p("M5 12l5 5 9-10")],
  cancel: [p("M6 6l12 12M18 6L6 18")],
  // ── Construir / árbol (lienzo Planos) ──
  plane: [p("M4 9l8-4 8 4-8 4z")],
  // CV-3: planos de construcción y estados de referencia.
  "plane-offset": [p("M4 14l8-4 8 4-8 4zM4 8l8-4 8 4-8 4"), p("M12 12V8")],
  "plane-three-points": [p("M4 12l8-4 8 4-8 4z"), c(6, 12, 1.4), c(12, 9, 1.4), c(18, 12, 1.4)],
  "plane-angle": [p("M4 16h16M4 16l10-10"), p("M9 16a5 5 0 0 0-1.5-3.5")],
  "link-broken": [p("M9 7H7a4 4 0 0 0 0 8h2M15 7h2a4 4 0 0 1 0 8h-2M11 5l-1-2M13 19l1 2")],
  check: [p("M5 12l5 5 9-10")],
  "plane-front": [p("M5 5h14v14H5z")],
  "plane-side": [p("M9 4l8 3v13l-8-3z")],
  axis: [p("M5 12h14")],
  point: [c(12, 12, 2.5)],
  // Ejes y puntos de referencia: por dos vértices, desde una arista o cara; punto sobre una entidad.
  "axis-two-points": [p("M3 18L21 6"), c(7.5, 15, 1.6), c(16.5, 9, 1.6)],
  "axis-entity": [p("M12 2v20"), { tag: "ellipse", cx: 12, cy: 7, rx: 6, ry: 2 }, p("M6 7v10c0 1.1 2.7 2 6 2s6-.9 6-2V7")],
  "point-entity": [p("M4 17l8-4 8 4-8 4z"), c(12, 9, 2.2), p("M12 11.2V17")],
  // Transformar el cuerpo: mover, mover entre dos puntos, copiar, girar y escalar.
  "move-body": [p("M5 8l5-2.5 5 2.5v6l-5 2.5L5 14zM15 11h6M18 8l3 3-3 3")],
  "move-points": [c(5, 17, 1.8), c(19, 7, 1.8), p("M6.6 15.8L17.4 8.2M13 7.5l4.4.7-.7 4.4")],
  "copy-body": [p("M4 10l5-2.5 5 2.5v6l-5 2.5L4 16z"), p("M10 6l5-2.5 5 2.5v6l-2 1")],
  "rotate-body": [p("M8 9l4-2 4 2v5l-4 2-4-2z"), p("M20 12a8 8 0 1 1-3-6.2M17 2v4h-4")],
  "scale-body": [p("M4 20V10h10v10z"), p("M10 4h10v10M14 10l6-6M16 4h4v4")],
  origin: [p("M12 20V7M12 20l-7-4M12 20l7-4")],
  bodies: [p("M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5")],
  eye: [p("M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"), c(12, 12, 2.5)],
  "eye-off": [p("M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM4 4l16 16")],
  lock: [p("M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z")],
  warning: [p("M12 4l9 16H3zM12 10v5M12 17.5v.5")],
  // ── Vista / navegación / aplicación ──
  orbit: [p("M20 12a8 8 0 1 1-3-6.2M17 2v4h-4")],
  pan: [p("M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3")],
  fit: [p("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5")],
  section: [p("M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 12l8 4.5 8-4.5")],
  measure: [p("M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2")],
  search: [c(11, 11, 6), p("M16 16l4 4")],
  undo: [p("M8 8l-4 4 4 4M4 12h11a4 4 0 0 1 0 8h-3")],
  redo: [p("M16 8l4 4-4 4M20 12H9a4 4 0 0 0 0 8h3")],
  back: [p("M14 6l-6 6 6 6")],
  "chevron-down": [p("M6 9l6 6 6-6")],
  "chevron-right": [p("M9 6l6 6-6 6")],
  "view-top": [p("M4 9l8-4 8 4-8 4z")],
  "view-front": [p("M5 5h14v14H5z")],
  "view-right": [p("M9 4l8 3v13l-8-3z")],
  "view-iso": [p("M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5")],
  "normal-to": [p("M5 5h14v14H5zM12 12v0M12 8v8M8 12h8")],
  projection: [p("M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10")],
  "display-shaded": [p("M5 7l7-3 7 3v10l-7 3-7-3z")],
  "display-edges": [p("M5 7l7-3 7 3v10l-7 3-7-3zM5 7l7 3 7-3M12 10v10")],
  "display-wire": [p("M5 7l7-3 7 3v10l-7 3-7-3zM5 7l7 3 7-3M12 10v10M5 17l7-3 7 3M12 4v10")],
  "display-hidden": [p("M5 7l7-3 7 3v10l-7 3-7-3zM5 7l7 3 7-3M12 10v10")],
  mouse: [p("M8 4h8v10a4 4 0 0 1-8 0zM12 4v5")],
  face: [p("M5 7l7-3 7 3-7 3z")],
  edge: [p("M5 19L19 5")],
  vertex: [c(12, 12, 3)],
  edit: [p("M4 20h4L19 9l-4-4L4 16zM13 7l4 4")],
  rename: [p("M4 7h10M4 12h7M4 17h7M15 19l5-5-2-2-5 5v2z")],
  suppress: [c(12, 12, 8), p("M6.5 6.5l11 11")],
  rollback: [p("M4 12h16M8 8l-4 4 4 4")],
  delete: [p("M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13")],
  export: [p("M12 4v11M8 11l4 4 4-4M5 20h14")],
  publish: [p("M12 20V9M8 13l4-4 4 4M5 4h14")],
  mixed: [p("M4 5h16v14H4zM12 5v14")],
  more: [c(6, 12, 1.2), c(12, 12, 1.2), c(18, 12, 1.2)],
  generic: [p("M5 5h14v14H5z")],
  // ── Nombres del catálogo de CV-2 (ui_commands.py) que el lienzo no dibuja ──
  "rollback-end": [p("M4 12h12M12 8l4 4-4 4M20 6v12")],
  "display-shaded-edges": [p("M5 7l7-3 7 3v10l-7 3-7-3zM5 7l7 3 7-3M12 10v10")],
  "display-wireframe": [p("M5 7l7-3 7 3v10l-7 3-7-3zM5 7l7 3 7-3M12 10v10M5 17l7-3 7 3M12 4v10")],
  "display-hidden-edges": [p("M5 7l7 3 7-3M12 10v10M5 7l7-3 7 3v10l-7 3-7-3z"), p("M5 17l3-1.3M10 14.8l2-.8")],
  "stage-design": [p("M4 20h4L19 9l-4-4L4 16z")],
  "stage-mesh": [p("M4 4h16v16H4zM4 12h16M12 4v16M4 4l16 16")],
  "stage-simulation": [p("M3 12h4l3-7 4 14 3-7h4")],
  grid: [p("M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16")],
  "select-faces": [p("M5 7l7-3 7 3-7 3z")],
  "select-edges": [p("M5 19L19 5")],
  "select-vertices": [c(12, 12, 3)],
  "select-bodies": [p("M12 3l8 4.5v9L12 21l-8-4.5v-9z")],
  "select-planes": [p("M4 9l8-4 8 4-8 4z")],
  "select-sketches": [p("M4 5h11v11H4z")],
  "select-other": [p("M5 5l6 14 2-6 6-2z")],
  repick: [p("M20 12a8 8 0 1 1-3-6.2M17 2v4h-4"), c(12, 12, 2)],
  mass: [p("M6 20h12l-2-11H8zM9 9a3 3 0 0 1 6 0")],
  solids: [p("M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5")],
  "refs-check": [p("M9 7H6a4 4 0 0 0 0 8h3M15 7h3a4 4 0 0 1 0 8h-3M8 11h8")],
  run: [p("M7 5l12 7-12 7z")],
  "mark-step": [p("M6 21V4h11l-2 4 2 4H6")],
  "new-param": [p("M4 5h16v14H4zM12 9v6M9 12h6")],
  "to-ops": [p("M5 4h7v5H5zM13 15h6v5h-6zM8 9v8.5h5")],
  construction: [p("M4 20L20 4"), p("M4 12h3M10 12h4M17 12h3")],
  horizontal: [p("M4 12h16")],
  vertical: [p("M12 4v16")],
  perpendicular: [p("M6 4v16M6 18h14")],
  concentric: [c(12, 12, 8), c(12, 12, 4)],
  symmetric: [p("M12 3v18M5 8l4 4-4 4M19 8l-4 4 4 4")],
  fix: [p("M12 3v10M8 13h8l-1 4H9zM12 17v4")],
  // CV-4: restricción de punto medio (punto sobre el centro de un segmento).
  midpoint: [p("M3 16h18M12 6v6"), c(12, 16, 2.5)],
  // ── Boceto, herramientas de BOCETO-EXTRA (trazo sencillo del mismo estilo) ──
  // Arco por centro: el centro y el radio hasta el inicio del arco.
  "arc-center": [p("M5 19L19 9M19 9A12 12 0 0 1 9 21"), c(5, 19, 1.6)],
  // Arco tangente: una recta que sigue en un arco sin esquina.
  "arc-tangent": [p("M3 18h8a7 7 0 0 0 7-7V4"), c(11, 18, 1.4)],
  // Rectángulo por centro: el rectángulo con su centro marcado.
  "rect-center": [p("M4 7h16v10H4z"), c(12, 12, 1.4), p("M12 9.5v-1M12 15.5v-1")],
  // Rectángulo por tres puntos: girado, con sus tres puntos.
  "rect-3pt": [p("M4 14l9-9 7 7-9 9z"), c(4, 14, 1.4), c(13, 5, 1.4), c(20, 12, 1.4)],
  ellipse: [{ tag: "ellipse", cx: 12, cy: 12, rx: 9, ry: 5 }, c(12, 12, 0.8)],
  // Extender: una recta que llega hasta una frontera (flecha).
  extend: [p("M20 4v16M3 12h11M11 9l3 3-3 3")],
  // Partir: una recta con un corte en medio.
  "sketch-split": [p("M3 12h7M14 12h7M10 8l4 8"), c(12, 12, 1.2)],
  // Chaflán de boceto: la esquina recortada en recta y el vértice de construcción.
  "sketch-chamfer": [p("M5 4v9l6 6h9"), { tag: "path", d: "M5 13v6h6", dashed: true }],
  // Patrones dentro del boceto: copias de un perfil (lineal) o alrededor de un centro (circular).
  "sketch-pattern-linear": [p("M3 15l3-6 3 6zM10.5 15l3-6 3 6zM18 15l3-6 3 6"), { tag: "path", d: "M3 19h18", dashed: true }],
  "sketch-pattern-circular": [p("M12 3l2 3h-4zM20 11l-1 3.5-2.5-2.5zM16 20h-3.5l1.5-3zM6 19.5l-1-3.5 3 .5zM4 10.5l3-1.5v3.5z"), c(12, 12, 1.2)],
  // Restricciones nuevas: colineal (dos tramos sobre una misma recta) y los enlaces de patrón.
  collinear: [p("M2 15L9 11M15 7.6L22 3.6"), { tag: "path", d: "M9 11l6-3.4", dashed: true }],
  pattern_linear: [p("M4 8h5v8H4zM15 8h5v8h-5z"), { tag: "path", d: "M9 12h6", dashed: true }],
  pattern_circular: [c(12, 12, 1.2), p("M6 6h4v4H6zM14 14h4v4h-4z"), { tag: "path", d: "M18 9a7 7 0 0 1-3 5", dashed: true }],
};

/** Formas del icono, o null si el juego no lo tiene (el componente pinta `generic` y avisa). */
export function iconShapes(name: string): readonly IconShape[] | null {
  return Object.prototype.hasOwnProperty.call(CAD_ICONS, name) ? CAD_ICONS[name] : null;
}
