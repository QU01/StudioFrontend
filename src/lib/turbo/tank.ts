"use client";

// tank.ts — the water tank behind the landing screen.
//
// Three machine renders suspended at different depths, refracted PER PIXEL: the fragment
// shader samples each texture displaced by the gradient of the SAME height field that
// paints the caustics on the surface. One field, two consumers — if they were two
// different fields the light would fall where the water doesn't bend, and the eye notices
// without knowing why.
//
// Refracting in the fragment shader, rather than displacing vertices, is what lets every
// machine be a plain rectangle: the ripple is continuous across its whole surface instead
// of stepping from triangle to triangle.
//
// NO THREE.JS HERE, and that is deliberate. The scene is three textured quads and a
// full-screen pass; a scene graph, a material system and a loader would buy nothing, and
// the landing is the first thing that paints on every launch — it has to be cheap. The
// field viewer keeps three r185 because it genuinely needs geometry.
//
// Framework-free on purpose too: the component mounts it in an effect and disposes it,
// the same shape `FieldViewer3D` uses.

import { readToken } from "./tokens";

export interface TankPart {
  /** URL of the cutout, grey + alpha. The colour comes from the tokens, not the file. */
  src: string;
  /** Where it hangs, in world units. */
  x: number;
  y: number;
  z: number;
  /** Height in world units; the width follows the image's aspect. */
  h: number;
  /** Resting tilt, radians. */
  rot: number;
  /** Phase offset so the pieces don't bob in unison. */
  bob: number;
  /** Opacity — the far ones sit back. */
  dim: number;
  /** Index into `onHover`'s labels, or -1 for scenery. */
  tag: number;
}

export interface TankOptions {
  parts: TankPart[];
  /** Called with the on-screen position of a hovered part, or null when none is. */
  onHover?: (tag: number, at: { x: number; y: number } | null, amount: number) => void;
  /** Draw one frame and stop. Set from `prefers-reduced-motion`. */
  still?: boolean;
}

export interface TankHandle {
  dispose(): void;
}

type GL = WebGLRenderingContext | WebGL2RenderingContext;

/** Is there a usable WebGL context at all? Called from an effect, never during render. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

// The height field, shared verbatim by both programs.
const FIELD = `
uniform float uTime;
uniform vec2 uMouse;
uniform vec4 uDrops[6];
float wave(vec2 p) {
  float h = 0.0;
  h += sin(p.x * 3.1 + uTime * 0.55) * 0.34;
  h += sin(p.y * 4.3 - uTime * 0.42) * 0.26;
  h += sin((p.x + p.y) * 5.9 + uTime * 0.83) * 0.16;
  h += sin((p.x - p.y * 1.7) * 8.4 - uTime * 1.15) * 0.09;
  float d = length(p - uMouse);
  h += 0.34 * sin(d * 15.0 - uTime * 3.2) * exp(-d * 2.4);
  for (int i = 0; i < 6; i++) {
    vec4 dr = uDrops[i];
    if (dr.w > 0.001) {
      float age = uTime - dr.z;
      float dd = length(p - dr.xy);
      h += dr.w * sin(dd * 26.0 - age * 7.5) * exp(-dd * 4.2) * exp(-age * 1.5);
    }
  }
  return h * 0.62;
}
vec2 slope(vec2 p) {
  float e = 0.012;
  return vec2(wave(p + vec2(e, 0.0)) - wave(p - vec2(e, 0.0)),
              wave(p + vec2(0.0, e)) - wave(p - vec2(0.0, e))) / (2.0 * e);
}`;

const PART_VS = `
precision highp float;
attribute vec2 aCorner;
uniform mat4 uVP;
uniform vec3 uPos;
uniform vec2 uSize;
uniform float uRot;
uniform vec3 uEye;
varying vec2 vUV;
varying vec2 vNDC;
varying float vDepth;
void main() {
  float c = cos(uRot), s = sin(uRot);
  vec2 r = vec2(aCorner.x * c - aCorner.y * s, aCorner.x * s + aCorner.y * c);
  // The planes face the camera: depth comes from fog and size, not foreshortening.
  // Foreshortening an already-foreshortened render would just flatten it.
  vec3 world = uPos + vec3(r.x * uSize.x, r.y * uSize.y, 0.0);
  vUV = aCorner + 0.5;
  vDepth = length(world - uEye);
  vec4 clip = uVP * vec4(world, 1.0);
  vNDC = clip.xy / clip.w;
  gl_Position = clip;
}`;

const PART_FS = `
precision highp float;
varying vec2 vUV;
varying vec2 vNDC;
varying float vDepth;
uniform sampler2D uTex;
uniform vec3 uTint;
uniform vec3 uSteelLo;
uniform vec3 uSteelHi;
uniform float uLift;
uniform float uDim;
uniform float uAspect;
${FIELD}
void main() {
  vec2 g = slope(vNDC * vec2(uAspect, 1.0) * 1.35);
  // Refraction grows with distance: what sits at the back of the tank moves more,
  // the same way it does through more water.
  float amt = (0.008 + 0.0013 * vDepth) * (1.0 + uLift * 0.35);
  vec2 uv = vUV - g * amt;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
  vec4 t = texture2D(uTex, uv);
  if (t.a < 0.006) discard;
  // The render travels in grey: the colour is applied HERE, from the brand tokens, so
  // the part belongs to the tank instead of being a cutout pasted on top.
  float lum = pow(t.r, 0.86);
  vec3 steel = mix(uSteelLo, uSteelHi, lum);
  steel += uTint * lum * 0.20;
  steel += uTint * uLift * (0.30 + 0.45 * lum);
  float fog = 1.0 - exp(-max(vDepth - 7.0, 0.0) * 0.105);
  vec3 col = mix(steel, uTint * 0.32, clamp(fog, 0.0, 0.88));
  gl_FragColor = vec4(col, t.a * uDim);
}`;

const SURF_VS = `
precision highp float;
attribute vec2 aXY;
varying vec2 vP;
void main() { vP = aXY; gl_Position = vec4(aXY, 0.0, 1.0); }`;

// Caustics, sheen and the halo that follows the pointer. Drawn ADDITIVELY, so it can only
// add light — it never muddies the brand background.
const SURF_FS = `
precision highp float;
varying vec2 vP;
uniform vec3 uTint;
uniform vec3 uSpark;
uniform float uAspect;
${FIELD}
void main() {
  vec2 p = vP * vec2(uAspect, 1.0) * 1.35;
  vec2 g = slope(p);
  float ridge = 1.0 - clamp(length(g) * 0.55, 0.0, 1.0);
  float caustic = pow(ridge, 5.5) * 0.80;
  float sheen = pow(clamp(0.5 + 0.5 * g.y, 0.0, 1.0), 3.0) * 0.09;
  float halo = exp(-length(p - uMouse) * 2.0) * 0.20;
  float band = smoothstep(0.9, -0.2, vP.y) * 0.55 + 0.45;
  gl_FragColor = vec4((uTint * (caustic + sheen) + uSpark * halo) * band, 1.0);
}`;

function hexToRgb(css: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(css.trim());
  if (!m) return [0.23, 0.57, 0.77];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const mulMat = (a: Float32Array, b: Float32Array) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
};

const perspective = (fovy: number, aspect: number, near: number, far: number) => {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
};

const lookAt = (eye: number[], at: number[], up: number[]) => {
  let zx = eye[0] - at[0], zy = eye[1] - at[1], zz = eye[2] - at[2];
  let l = Math.hypot(zx, zy, zz) || 1;
  zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1;
  xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1,
  ]);
};

const project = (m: Float32Array, p: number[]) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15],
];

/**
 * Start the tank on `canvas`. Throws if there is no WebGL — the caller checks first with
 * `webglAvailable()` and paints the screen without it.
 */
export function createTank(canvas: HTMLCanvasElement, opts: TankOptions): TankHandle {
  const gl = (canvas.getContext("webgl2", { antialias: true, alpha: false }) ||
    canvas.getContext("webgl", { antialias: true, alpha: false })) as GL | null;
  if (!gl) throw new Error("no WebGL");

  const compile = (src: string, type: number) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || "shader");
    }
    return s;
  };
  const link = (vs: string, fs: string) => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(vs, gl.VERTEX_SHADER));
    gl.attachShader(p, compile(fs, gl.FRAGMENT_SHADER));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || "link");
    }
    return p;
  };

  const progPart = link(PART_VS, PART_FS);
  const progSurf = link(SURF_VS, SURF_FS);

  const uni = (p: WebGLProgram, names: string[]) => {
    const o: Record<string, WebGLUniformLocation | null> = {};
    names.forEach((n) => { o[n] = gl.getUniformLocation(p, n); });
    return o;
  };
  const uP = uni(progPart, ["uVP", "uPos", "uSize", "uRot", "uEye", "uTex", "uTint",
    "uSteelLo", "uSteelHi", "uLift", "uDim", "uAspect", "uTime", "uMouse", "uDrops"]);
  const uS = uni(progSurf, ["uTint", "uSpark", "uAspect", "uTime", "uMouse", "uDrops"]);
  const aCorner = gl.getAttribLocation(progPart, "aCorner");
  const aXY = gl.getAttribLocation(progSurf, "aXY");

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -0.5, -0.5, 0.5, -0.5, 0.5, 0.5,
    -0.5, -0.5, 0.5, 0.5, -0.5, 0.5,
  ]), gl.STATIC_DRAW);

  const fullTri = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, fullTri);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  // Every colour is READ FROM THE TOKENS, never written as hex. The tint is the midpoint
  // between --cyan and --electric-dim: deep water sits between the two, and deriving it
  // means a brand change carries here as well.
  const cyan = hexToRgb(readToken("--cyan", "#5CC8E8"));
  const dim = hexToRgb(readToken("--electric-dim", "#1A5BA0"));
  const tint = new Float32Array([
    (cyan[0] + dim[0]) / 2, (cyan[1] + dim[1]) / 2, (cyan[2] + dim[2]) / 2,
  ]);
  const spark = new Float32Array(hexToRgb(readToken("--cyan-glow", "#00E5FF")));
  const bg = hexToRgb(readToken("--surface-0", "#0A0E14"));
  const surf2 = hexToRgb(readToken("--surface-2", "#1A2332"));
  const ink = hexToRgb(readToken("--ink-primary", "#F5F7FA"));

  // One texture per distinct image, however many parts reuse it: the far copies are the
  // same render seen smaller and dimmer, and uploading it twice would cost real memory
  // for nothing.
  const textures: { tex: WebGLTexture; aspect: number }[] = [];
  const uniqueSrc = Array.from(new Set(opts.parts.map((p) => p.src)));
  const bySrc = new Map<string, number>();
  uniqueSrc.forEach((src, i) => bySrc.set(src, i));
  const loaded: HTMLImageElement[] = uniqueSrc.map((src) => {
    const img = new Image();
    img.src = src;
    return img;
  });

  const makeTexture = (img: HTMLImageElement) => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    // The cutouts are NPOT, which in WebGL 1 forces CLAMP_TO_EDGE and no mipmaps. The
    // clamp also stops the refraction from dragging the far edge of the image into view.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { tex, aspect: img.naturalWidth / Math.max(1, img.naturalHeight) };
  };

  const drops = new Float32Array(24);
  const mouse = [0, 0];
  const target = [0, 0];
  const lift = opts.parts.map(() => 0);
  let dropAt = -10;
  let dropIdx = 0;
  let raf = 0;
  let dead = false;
  let aspect = 1;
  const t0 = performance.now() / 1000;

  const onMove = (ev: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = ((ev.clientX - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((ev.clientY - r.top) / r.height) * 2;
    target[0] = nx * aspect * 1.35;
    target[1] = ny * 1.35;
    const now = performance.now() / 1000 - t0;
    // A fresh drop only every 110 ms: without that brake a fast sweep fills all six
    // slots with the same instant and the ripple flattens out.
    if (now - dropAt > 0.11) {
      dropAt = now;
      dropIdx = (dropIdx + 1) % 6;
      const i = dropIdx * 4;
      drops[i] = target[0];
      drops[i + 1] = target[1];
      drops[i + 2] = now;
      drops[i + 3] = 0.55;
    }
  };
  const onLeave = () => {
    target[0] = 0;
    target[1] = 0;
  };

  if (!opts.still) {
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mouseleave", onLeave);
  }

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    aspect = canvas.clientHeight ? canvas.clientWidth / canvas.clientHeight : 1;
  };

  // Textures are only created once every image has decoded. Uploading a half-loaded one
  // gives a black rectangle with no warning at all.
  const ensureTextures = () => {
    if (textures.length === loaded.length) return true;
    if (!loaded.every((i) => i.complete && i.naturalWidth)) return false;
    loaded.forEach((i) => textures.push(makeTexture(i)));
    return true;
  };

  const order = opts.parts.map((_, i) => i).sort((a, b) => opts.parts[a].z - opts.parts[b].z);

  const frame = () => {
    if (dead) return;
    resize();
    const t = opts.still ? 6.0 : performance.now() / 1000 - t0;

    mouse[0] += (target[0] - mouse[0]) * 0.09;
    mouse[1] += (target[1] - mouse[1]) * 0.09;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    const eye = [mouse[0] * 0.55, 0.55 + mouse[1] * 0.28, 12.6];
    const vp = mulMat(
      perspective((40 * Math.PI) / 180, aspect, 0.1, 90),
      lookAt(eye, [0, -0.35, 0], [0, 1, 0]),
    );

    if (ensureTextures()) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(progPart);
      gl.uniformMatrix4fv(uP.uVP, false, vp);
      gl.uniform3fv(uP.uEye, new Float32Array(eye));
      gl.uniform3fv(uP.uTint, tint);
      gl.uniform3fv(uP.uSteelLo, new Float32Array([surf2[0] * 0.5, surf2[1] * 0.5, surf2[2] * 0.5]));
      gl.uniform3fv(uP.uSteelHi, new Float32Array(ink));
      gl.uniform1f(uP.uTime, t);
      gl.uniform2fv(uP.uMouse, new Float32Array(mouse));
      gl.uniform4fv(uP.uDrops, drops);
      gl.uniform1f(uP.uAspect, aspect);
      gl.uniform1i(uP.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(aCorner);
      gl.vertexAttribPointer(aCorner, 2, gl.FLOAT, false, 0, 0);

      // Back to front: with alpha blending and no depth buffer, the ORDER is the algorithm.
      for (const i of order) {
        const it = opts.parts[i];
        const tex = textures[bySrc.get(it.src) ?? 0];
        // The parts don't spin: they are foreshortened renders, and turning one in its own
        // plane would give it away as a sticker. They float — rise, fall and rock a couple
        // of degrees — which is how something suspended in water actually moves.
        const bob = opts.still ? 0 : Math.sin(t * 0.30 + it.bob) * 0.12;
        const sway = it.rot + (opts.still ? 0 : Math.sin(t * 0.21 + it.bob * 1.7) * 0.021);
        const pos = [it.x, it.y + bob, it.z];

        let amount = 0;
        if (it.tag >= 0) {
          const c = project(vp, pos);
          if (c[3] > 0.001) {
            const sx = c[0] / c[3];
            const sy = c[1] / c[3];
            // The hit box is the piece's REAL extent on screen, measured by projecting
            // its own corner — not a fixed radius around its centre. A magic radius is
            // wrong in two directions at once: too small for the big stator ring, too
            // large for the one sunk at the back, and it drifts every time the camera
            // or the layout moves.
            const e = project(vp, [pos[0] + (it.h * tex.aspect) / 2, pos[1] + it.h / 2, pos[2]]);
            const halfW = Math.abs(e[0] / e[3] - sx);
            const halfH = Math.abs(e[1] / e[3] - sy);
            const dx = mouse[0] / (aspect * 1.35) - sx;
            const dy = mouse[1] / 1.35 - sy;
            const near = Math.abs(dx) < halfW * 0.9 && Math.abs(dy) < halfH * 0.9 ? 1 : 0;
            lift[i] += (near - lift[i]) * 0.12;
            amount = lift[i];
            opts.onHover?.(it.tag, { x: sx * 0.5 + 0.5, y: 0.5 - sy * 0.5 }, amount);
          }
        }

        const h = it.h * (1 + amount * 0.035);
        gl.bindTexture(gl.TEXTURE_2D, tex.tex);
        gl.uniform3fv(uP.uPos, new Float32Array(pos));
        gl.uniform2f(uP.uSize, h * tex.aspect, h);
        gl.uniform1f(uP.uRot, sway);
        gl.uniform1f(uP.uLift, amount);
        gl.uniform1f(uP.uDim, it.dim);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(progSurf);
    gl.uniform1f(uS.uTime, t);
    gl.uniform2fv(uS.uMouse, new Float32Array(mouse));
    gl.uniform4fv(uS.uDrops, drops);
    gl.uniform3fv(uS.uTint, tint);
    gl.uniform3fv(uS.uSpark, spark);
    gl.uniform1f(uS.uAspect, aspect);
    gl.bindBuffer(gl.ARRAY_BUFFER, fullTri);
    gl.enableVertexAttribArray(aXY);
    gl.vertexAttribPointer(aXY, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);

    // With reduced motion the tank still has to APPEAR, so frames keep coming until the
    // textures land — then it stops for good on a still image.
    if (opts.still) {
      if (!ensureTextures()) raf = requestAnimationFrame(frame);
      return;
    }
    raf = requestAnimationFrame(frame);
  };

  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mouseleave", onLeave);
      textures.forEach((t) => gl.deleteTexture(t.tex));
      gl.deleteBuffer(quad);
      gl.deleteBuffer(fullTri);
      gl.deleteProgram(progPart);
      gl.deleteProgram(progSurf);
      const lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
    },
  };
}
