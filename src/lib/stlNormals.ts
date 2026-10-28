import { BufferAttribute, type BufferGeometry, Vector3 } from "three";

/**
 * Smooth a non-indexed STL without moving/reordering its vertices (CAD picking uses
 * the original triangle offsets). computeVertexNormals alone leaves every STL facet
 * flat because STL repeats vertices. Share normals at identical positions, but keep
 * creases of 45° or more sharp. Exact keys avoid welding nearby thin surfaces and
 * work in any STL unit; corner angles avoid bias from long, uneven CAD triangles.
 */
export function computeStlNormals(geometry: BufferGeometry): void {
  const position = geometry.getAttribute("position");
  const count = position.count;
  const faceNormals = new Float64Array(count);
  const angles = new Float64Array(count);
  const neighbors = new Map<string, number[]>();
  const keyAt = (i: number) => `${position.getX(i)},${position.getY(i)},${position.getZ(i)}`;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const ab = new Vector3(), ac = new Vector3(), normal = new Vector3();

  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    normal.crossVectors(ab, ac);
    const crossLength = normal.length();
    // Degenerate facets contribute neither a direction nor a corner angle.
    if (crossLength === 0) continue;
    normal.divideScalar(crossLength).toArray(faceNormals, i);
    angles[i] = Math.atan2(crossLength, ab.dot(ac));
    ab.subVectors(a, b);
    ac.subVectors(c, b);
    angles[i + 1] = Math.atan2(crossLength, ab.dot(ac));
    ab.subVectors(a, c);
    ac.subVectors(b, c);
    angles[i + 2] = Math.atan2(crossLength, ab.dot(ac));
    for (let k = i; k < i + 3; k++) {
      const key = keyAt(k);
      const bucket = neighbors.get(key);
      if (bucket) bucket.push(k);
      else neighbors.set(key, [k]);
    }
  }

  const normals = new Float32Array(count * 3);
  const creaseDot = Math.cos(Math.PI / 4);
  for (let i = 0; i < count; i++) {
    if (angles[i] === 0) continue;
    const face = i - (i % 3);
    a.fromArray(faceNormals, face);
    normal.set(0, 0, 0);
    for (const corner of neighbors.get(keyAt(i))!) {
      b.fromArray(faceNormals, corner - (corner % 3));
      if (a.dot(b) > creaseDot) normal.addScaledVector(b, angles[corner]);
    }
    normal.normalize().toArray(normals, i * 3);
  }
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
}
