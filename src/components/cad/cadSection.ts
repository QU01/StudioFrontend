// Vista de sección del visor CAD: plano de corte (clipping de three.js) y TAPAS rellenas.
//
// Las tapas usan el truco clásico del stencil (ejemplo `webgl_clipping_stencil` de three.js):
// por cada sólido se pintan sus caras traseras sumando 1 y las delanteras restando 1, sin
// color ni profundidad; donde el contador queda ≠ 0 el rayo entra al sólido justo en el
// plano, y ahí se dibuja un plano del color del material. Un grupo por sólido (hasta
// `MAX_CAP_GROUPS`) para que cada corte tenga el color de SU material; por encima, una sola
// tapa neutra para todo. Requiere un renderer con `stencil: true` y `localClippingEnabled`.

import * as THREE from "three";

export type SectionAxis = "x" | "y" | "z";

export interface CadSection {
  axis: SectionAxis;
  /** Posición del plano como fracción de la caja de la malla en ese eje (0–1). */
  t: number;
  /** false ⇒ se conserva la parte con coordenada ≤ plano (se quita el lado +eje). */
  flip: boolean;
  /** Tapas rellenas en el corte. */
  caps: boolean;
}

export const DEFAULT_SECTION: CadSection = { axis: "x", t: 0.5, flip: false, caps: true };

/** Por encima de este número de sólidos visibles, una sola tapa neutra. */
export const MAX_CAP_GROUPS = 48;

const AXIS_INDEX: Record<SectionAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

/** Coordenada del plano (mm) para la sección dada sobre la caja `box`. */
export function sectionCoordinate(section: CadSection, box: THREE.Box3): number {
  const k = AXIS_INDEX[section.axis];
  const lo = box.min.getComponent(k);
  const hi = box.max.getComponent(k);
  return lo + Math.max(0, Math.min(1, section.t)) * (hi - lo);
}

/**
 * Plano de corte de three.js: se CONSERVA el semiespacio con distancia ≥ 0. Sin `flip`, la
 * normal apunta a −eje y se queda la parte con coordenada ≤ plano.
 */
export function sectionPlane(section: CadSection, box: THREE.Box3): THREE.Plane {
  const pos = sectionCoordinate(section, box);
  const normal = new THREE.Vector3();
  normal.setComponent(AXIS_INDEX[section.axis], section.flip ? 1 : -1);
  return new THREE.Plane(normal, section.flip ? -pos : pos);
}

/** Triángulos de cada sólido (rangos del mesh_index) copiados a una geometría propia. */
export interface CapSource {
  /** Posiciones (no indexadas) del sólido; null ⇒ usar la geometría completa de la malla. */
  positions: Float32Array | null;
  color: THREE.Color;
}

interface FaceRange {
  tri_start: number;
  tri_end: number;
  solid?: number | null;
}

/**
 * Agrupa los triángulos de la malla por sólido visible. Devuelve una entrada por sólido (con
 * su color, oscurecido para distinguir la cara de corte) o, si hay demasiados sólidos o no
 * hay inventario, una única fuente con todos los triángulos visibles.
 */
export function capSources(
  positions: Float32Array,
  index: readonly FaceRange[] | null,
  colorOf: (solid: number | null) => THREE.Color,
  hidden: ReadonlySet<number>,
): CapSource[] {
  const darken = (c: THREE.Color) => c.clone().multiplyScalar(0.82);
  const solids = new Map<number, FaceRange[]>();
  let orphan = false;
  if (index) {
    for (const e of index) {
      const s = typeof e.solid === "number" ? e.solid : null;
      if (s === null) {
        orphan = true;
        continue;
      }
      if (hidden.has(s)) continue;
      const list = solids.get(s);
      if (list) list.push(e);
      else solids.set(s, [e]);
    }
  }
  const copy = (ranges: FaceRange[]): Float32Array => {
    let n = 0;
    for (const r of ranges) n += Math.max(0, r.tri_end - r.tri_start);
    const out = new Float32Array(n * 9);
    let o = 0;
    for (const r of ranges) {
      const a = r.tri_start * 9;
      const b = Math.min(r.tri_end * 9, positions.length);
      if (b > a) {
        out.set(positions.subarray(a, b), o);
        o += b - a;
      }
    }
    return o === out.length ? out : out.slice(0, o);
  };
  if (!index || solids.size === 0) {
    return [{ positions: null, color: darken(colorOf(null)) }];
  }
  if (solids.size > MAX_CAP_GROUPS || orphan) {
    // Una sola tapa: todos los triángulos visibles (los huérfanos —caras sueltas— incluidos).
    const visible = index.filter((e) => typeof e.solid !== "number" || !hidden.has(e.solid));
    return [{ positions: hidden.size > 0 ? copy(visible) : null, color: darken(colorOf(null)) }];
  }
  return [...solids.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([solid, ranges]) => ({ positions: copy(ranges), color: darken(colorOf(solid)) }));
}

const STENCIL_BASE: Partial<THREE.MeshBasicMaterialParameters> = {
  depthWrite: false,
  depthTest: false,
  colorWrite: false,
  stencilWrite: true,
  stencilFunc: THREE.AlwaysStencilFunc,
};

/**
 * Construye el grupo de la sección: por cada fuente, las dos pasadas de stencil y la tapa;
 * más el contorno del plano (rectángulo de la caja en el corte). `renderOrder` de 1 en
 * adelante: la malla principal debe ir DESPUÉS (`renderOrder` mayor) para ocultar las tapas
 * que quedan detrás de la pieza.
 */
export function buildSectionGroup(
  meshGeometry: THREE.BufferGeometry,
  sources: CapSource[],
  plane: THREE.Plane,
  box: THREE.Box3,
  section: CadSection,
  outlineColor: THREE.Color,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "cad-section";
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const extent = Math.max(size.length(), 1) * 2;
  const point = plane.coplanarPoint(new THREE.Vector3());
  // Centro de la tapa: el centro de la caja proyectado al plano (la tapa es «infinita»).
  const capCenter = plane.projectPoint(center, new THREE.Vector3());
  if (section.caps) {
    sources.forEach((src, i) => {
      let geom = meshGeometry;
      if (src.positions) {
        geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(src.positions, 3));
        geom.userData.ownedBySection = true;
      }
      const order = 1 + i * 3;
      const back = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({
        ...STENCIL_BASE,
        side: THREE.BackSide,
        clippingPlanes: [plane],
        stencilFail: THREE.IncrementWrapStencilOp,
        stencilZFail: THREE.IncrementWrapStencilOp,
        stencilZPass: THREE.IncrementWrapStencilOp,
      }));
      back.renderOrder = order;
      const front = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({
        ...STENCIL_BASE,
        side: THREE.FrontSide,
        clippingPlanes: [plane],
        stencilFail: THREE.DecrementWrapStencilOp,
        stencilZFail: THREE.DecrementWrapStencilOp,
        stencilZPass: THREE.DecrementWrapStencilOp,
      }));
      front.renderOrder = order;
      const cap = new THREE.Mesh(
        new THREE.PlaneGeometry(extent, extent),
        new THREE.MeshStandardMaterial({
          color: src.color,
          metalness: 0.2,
          roughness: 0.75,
          side: THREE.DoubleSide,
          stencilWrite: true,
          stencilRef: 0,
          stencilFunc: THREE.NotEqualStencilFunc,
          stencilFail: THREE.ReplaceStencilOp,
          stencilZFail: THREE.ReplaceStencilOp,
          stencilZPass: THREE.ReplaceStencilOp,
        }),
      );
      cap.position.copy(capCenter);
      cap.lookAt(capCenter.clone().add(plane.normal));
      cap.renderOrder = order + 1;
      // Cada tapa deja el stencil limpio para el sólido siguiente.
      cap.onAfterRender = (renderer) => renderer.clearStencil();
      cap.userData.ownedBySection = true;
      group.add(back, front, cap);
    });
  }
  // Contorno del corte: rectángulo de la caja de la malla en el plano (orientación del corte).
  const k = AXIS_INDEX[section.axis];
  const u = (k + 1) % 3;
  const v = (k + 2) % 3;
  const corners: number[] = [];
  const pad = Math.max(size.length() * 0.02, 0.5);
  const at = (cu: number, cv: number) => {
    const p = new THREE.Vector3();
    p.setComponent(k, point.getComponent(k));
    p.setComponent(u, cu);
    p.setComponent(v, cv);
    corners.push(p.x, p.y, p.z);
  };
  const u0 = box.min.getComponent(u) - pad;
  const u1 = box.max.getComponent(u) + pad;
  const v0 = box.min.getComponent(v) - pad;
  const v1 = box.max.getComponent(v) + pad;
  at(u0, v0);
  at(u1, v0);
  at(u1, v1);
  at(u0, v1);
  const outlineGeom = new THREE.BufferGeometry();
  outlineGeom.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
  const outline = new THREE.LineLoop(outlineGeom, new THREE.LineBasicMaterial({ color: outlineColor, transparent: true, opacity: 0.8 }));
  outline.userData.ownedBySection = true;
  group.add(outline);
  return group;
}

/** Libera lo que el grupo de sección creó (NO la geometría compartida con la malla). */
export function disposeSectionGroup(group: THREE.Group | null): void {
  if (!group) return;
  group.parent?.remove(group);
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      if (obj.geometry.userData.ownedBySection || obj.userData.ownedBySection) obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) (m as THREE.Material).dispose();
    }
  });
}
