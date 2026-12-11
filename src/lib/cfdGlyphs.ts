import * as THREE from "three";
import type { GlyphData } from "./cfdAnalysis";

/** Two instanced draw calls, deterministic input order, physical length legend in the panel. */
export function glyphGeometry(data: GlyphData): THREE.Group {
  const group = new THREE.Group();
  const n = Math.min(data.points.length, data.vectors.length, 2000);
  const material = new THREE.MeshBasicMaterial({ color: "#5CC8E8" });
  const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), material, n);
  const tips = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), material.clone(), n);
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  const position = new THREE.Vector3(), direction = new THREE.Vector3(), axis = new THREE.Vector3(0, 1, 0);
  let used = 0;
  for (let i = 0; i < n; i++) {
    if (![...data.points[i], ...data.vectors[i]].every(Number.isFinite)) continue;
    direction.fromArray(data.vectors[i]);
    const length = direction.length() * data.length_per_unit;
    if (!(length > 0) || !Number.isFinite(length)) continue;
    direction.normalize(); rotation.setFromUnitVectors(axis, direction);
    position.fromArray(data.points[i]).addScaledVector(direction, .4 * length);
    matrix.compose(position, rotation, new THREE.Vector3(.012 * length, .8 * length, .012 * length));
    shafts.setMatrixAt(used, matrix);
    position.fromArray(data.points[i]).addScaledVector(direction, .9 * length);
    matrix.compose(position, rotation, new THREE.Vector3(.04 * length, .2 * length, .04 * length));
    tips.setMatrixAt(used++, matrix);
  }
  shafts.count = tips.count = used;
  shafts.instanceMatrix.needsUpdate = tips.instanceMatrix.needsUpdate = true;
  group.add(shafts, tips);
  return group;
}
