import * as THREE from "three";
import { PALETTES, srgbToLinear, type ResolvedScale } from "./cfdScale";

/** Interpola el escalar en la GPU y aplica después la LUT, igual que la leyenda.
 * Interpolar RGB produciría colores ajenos a la escala y borraría los niveles discretos.
 */
export function surfaceFieldMaterial() {
  const lut = new THREE.DataTexture(new Float32Array(256 * 4), 256, 1, THREE.RGBAFormat, THREE.FloatType);
  lut.minFilter = lut.magFilter = THREE.NearestFilter;
  const uniforms = {
    cfdLut: { value: lut },
    cfdRange: { value: new THREE.Vector2(0, 1) },
    cfdCenter: { value: 0 },
    cfdDiverging: { value: false },
    cfdTransform: { value: 0 },
    cfdThreshold: { value: 1 },
    cfdLevels: { value: 0 },
    cfdInvert: { value: false },
    cfdScaleValid: { value: false },
    cfdNan: { value: new THREE.Color() },
    cfdBelow: { value: new THREE.Color() },
    cfdAbove: { value: new THREE.Color() },
  };
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  material.customProgramCacheKey = () => "cfd-surface-scalar-v1";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `attribute float cfdValue;
attribute float cfdValid;
varying float vCfdValue;
varying float vCfdValid;
${shader.vertexShader}`.replace("#include <begin_vertex>", `#include <begin_vertex>
vCfdValue = cfdValue;
vCfdValid = cfdValid;`);
    shader.fragmentShader = `uniform sampler2D cfdLut;
uniform vec2 cfdRange;
uniform float cfdCenter;
uniform bool cfdDiverging;
uniform int cfdTransform;
uniform float cfdThreshold;
uniform float cfdLevels;
uniform bool cfdInvert;
uniform bool cfdScaleValid;
uniform vec3 cfdNan;
uniform vec3 cfdBelow;
uniform vec3 cfdAbove;
varying float vCfdValue;
varying float vCfdValid;
float cfdForward(float v) {
  if (cfdTransform == 1) return log(v) / log(10.0);
  if (cfdTransform == 2) return sign(v) * log(1.0 + abs(v) / cfdThreshold) / log(10.0);
  return v;
}
vec3 cfdColor() {
  if (!cfdScaleValid) return vec3(0.26, 0.29, 0.32);
  if (vCfdValid < 0.5) return cfdNan;
  float v = vCfdValue;
  if (v < cfdRange.x) return cfdBelow;
  if (v > cfdRange.y) return cfdAbove;
  float lo = cfdForward(cfdRange.x), hi = cfdForward(cfdRange.y), fv = cfdForward(v);
  float t;
  if (cfdDiverging) {
    float center = cfdForward(cfdCenter);
    t = fv <= center ? 0.5 * (fv - lo) / (center - lo) : 0.5 + 0.5 * (fv - center) / (hi - center);
  } else {
    t = (fv - lo) / (hi - lo);
  }
  t = clamp(t, 0.0, 1.0);
  if (cfdLevels > 0.0) t = min(cfdLevels - 1.0, floor(t * cfdLevels)) / max(1.0, cfdLevels - 1.0);
  if (cfdInvert) t = 1.0 - t;
  return texture2D(cfdLut, vec2((floor(t * 255.0 + 0.5) + 0.5) / 256.0, 0.5)).rgb;
}
${shader.fragmentShader}`.replace("#include <color_fragment>", "diffuseColor.rgb = cfdColor();");
  };
  material.addEventListener("dispose", () => lut.dispose());
  const update = (scale: ResolvedScale) => {
    const s = scale.spec;
    uniforms.cfdScaleValid.value = !!scale.range;
    uniforms.cfdRange.value.set(...(scale.range ?? [0, 1]));
    uniforms.cfdCenter.value = s.center ?? 0;
    uniforms.cfdDiverging.value = !!scale.range && s.center !== null && s.center > scale.range[0] && s.center < scale.range[1] && PALETTES[s.palette].kind === "diverging";
    uniforms.cfdTransform.value = s.transform === "log" ? 1 : s.transform === "symlog" ? 2 : 0;
    uniforms.cfdThreshold.value = s.symlog_threshold ?? 1;
    uniforms.cfdLevels.value = s.levels;
    uniforms.cfdInvert.value = s.invert;
    uniforms.cfdNan.value.set(s.nan_color);
    uniforms.cfdBelow.value.set(s.below_color);
    uniforms.cfdAbove.value.set(s.above_color);
    const data = lut.image.data as Float32Array;
    for (let i = 0; i < 256; i++) {
      for (let j = 0; j < 3; j++) data[4 * i + j] = srgbToLinear(scale.lut[3 * i + j] / 255);
      data[4 * i + 3] = 1;
    }
    lut.needsUpdate = true;
  };
  return { material, update };
}
