// datumOverlay — ejes y puntos de referencia (`cad.datums` del worker) pintados en el visor CAD.
//
// Los ejes son segmentos discontinuos (la discontinuidad, no el color, dice que es geometría de
// construcción) y los puntos, un punto de tamaño fijo en pantalla. Color del token de los planos de
// construcción (`--cad-plane-stroke`). Las coordenadas son las que evaluó el worker: el cliente no
// recalcula ningún eje. La geometría del segmento sale de `lib/cadTransform.axisSegment` (pura).

import { useEffect } from "react";
import * as THREE from "three";

import { axisSegment, type CadDatum } from "@/lib/cadTransform";

/**
 * Mantiene en la escena el grupo de ejes y puntos (el visor renderiza en bucle, no hace falta pedir
 * un fotograma). `box` = caja de la malla cargada (da la escala); `visible` sigue al conmutador de
 * planos de trabajo del visor.
 */
export function useDatumOverlay(
  getScene: () => THREE.Scene | null,
  datums: readonly CadDatum[],
  box: readonly [readonly number[], readonly number[]] | null | undefined,
  visible: boolean,
  active: boolean,
): void {
  useEffect(() => {
    const scene = getScene();
    if (!scene || datums.length === 0) return;
    const size = box ? Math.hypot(box[1][0] - box[0][0], box[1][1] - box[0][1], box[1][2] - box[0][2]) : 100;
    const group = buildDatumGroup(datums, size);
    group.visible = visible;
    scene.add(group);
    return () => disposeDatumGroup(group);
  }, [getScene, datums, box, visible, active]);
}

const TOKEN = "--cad-plane-stroke";
const FALLBACK = "deepskyblue";

function readToken(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Grupo con un objeto por eje o punto (`name` = `step_id`). `sceneSize` fija la longitud mínima de un eje. */
export function buildDatumGroup(datums: readonly CadDatum[], sceneSize: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "datums";
  const color = new THREE.Color(readToken(TOKEN, FALLBACK));
  const dash = Math.max(sceneSize, 1) / 60;
  for (const d of datums) {
    if (d.kind === "axis") {
      const seg = axisSegment(d, sceneSize);
      if (!seg) continue;
      const geometry = new THREE.BufferGeometry().setFromPoints(seg.map((p) => new THREE.Vector3(...p)));
      const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({
        color, dashSize: dash * 2, gapSize: dash, transparent: true, opacity: 0.9, depthTest: false,
      }));
      line.computeLineDistances();
      line.name = d.step_id;
      line.renderOrder = 3;
      group.add(line);
    } else {
      const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...d.origin)]);
      const point = new THREE.Points(geometry, new THREE.PointsMaterial({
        color, size: 9, sizeAttenuation: false, transparent: true, opacity: 0.95, depthTest: false,
      }));
      point.name = d.step_id;
      point.renderOrder = 3;
      group.add(point);
    }
  }
  return group;
}

export function disposeDatumGroup(group: THREE.Group | null): void {
  group?.traverse((obj) => {
    if (obj instanceof THREE.Line || obj instanceof THREE.Points) {
      obj.geometry.dispose();
      const mat = obj.material;
      (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
    }
  });
  group?.removeFromParent();
}
