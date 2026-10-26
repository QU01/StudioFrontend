import * as THREE from "three";
import type { DiagnosticEntity, DiagnosticGeometry } from "./cfdDiagnostics";

function actor(data: DiagnosticGeometry, color: string, opacity: number): THREE.Group {
  const points: number[] = [];
  for (const face of data.faces) for (let j = 1; j < face.length - 1; j++) {
    for (const n of [face[0], face[j], face[j + 1]]) points.push(...data.points[n]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, opacity, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false }));
  mesh.renderOrder = 20;
  group.add(mesh);
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color, depthTest: false }));
  lines.renderOrder = 21;
  group.add(lines);
  return group;
}
export function diagnosticGeometry(entity: DiagnosticEntity): THREE.Group {
  const group = new THREE.Group();
  group.add(actor(entity.neighbour_geometry, "#5CC8E8", 0.12), actor(entity.geometry, "#EF4444", 0.4));
  return group;
}
