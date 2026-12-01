// The hero: a poster on a wall. Designs are lit by the wall's own light, and the sheet peels like paper does.
import * as THREE from 'three';

const inv3 = (m) => new THREE.Matrix3().copy(m).invert();
function homography(q, ratio) { // banner units (x 0..1, y 0..1/ratio) to photo pixels
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  return new THREE.Matrix3().set(x1 - x0 + g * x1, (x3 - x0 + h * x3) * ratio, x0, y1 - y0 + g * y1, (y3 - y0 + h * y3) * ratio, y0, g, h * ratio, 1);
}

const VERT = /* glsl */ `
  uniform mat3 A; uniform vec3 N; uniform vec4 fit; uniform vec2 foldP, foldD; uniform float R, curl, ratio;
  uniform vec2 foc; uniform float f, layer;
  varying vec2 vUv; varying float vT, vD;
  void main() {
    vec2 b = vec2(uv.x, (1. - uv.y) / ratio); vUv = uv; float z = 0.; vT = 0.; vD = dot(b - foldP, foldD);
    if (curl > .5 && vD > 0.) {
      float t = vD / R; b -= foldD * vD;
      if (t < 3.14159) { b += foldD * R * sin(t); z = R * (1. - cos(t)); vT = t; } else { b -= foldD * (vD - 3.14159 * R); z = 2. * R; vT = 3.14159; }
    }
    vec3 Q = A * vec3(b, 1.) + N * z; vec2 px = f * Q.xy / Q.z + foc; vec2 n = (px * fit.xy + fit.zw); float w = Q.z;
    gl_Position = vec4(n * w, (-z * .4 - layer * .01) * w, w);
  }`;
const FRAG = /* glsl */ `
  uniform sampler2D map, light; uniform float curl, R, lift; uniform vec2 foldD; varying vec2 vUv; varying float vT, vD;
  void main() {
    float L = texture2D(light, vUv).r * 1.6; vec3 c = texture2D(map, vUv).rgb;
    if (curl > .5) {
      if (vT > 1.5708) { vec3 b = mix(vec3(.86, .84, .92), c, .07); float k = sin(vT); c = b * (.72 + .28 * smoothstep(1.57, 3.14, vT)) + .06 * pow(k, 6.); gl_FragColor = vec4(c, 1.); }
      else { float s = cos(vT); c = (c * .95 + .012) * mix(1., L, s * s); c *= .62 + .38 * s; c += .22 * pow(max(0., sin(vT * 2. - .35)), 18.) * step(.001, vT); gl_FragColor = vec4(c, 1.); }
    } else {
      c = (c * .95 + .012) * L;
      float sh = smoothstep(-R * 3.2, 0., vD) * .0 + smoothstep(R * 5., 0., vD) * step(0., vD) * .55 + smoothstep(-.01, 0., vD) * 0.; c *= 1. - sh * lift;
      gl_FragColor = vec4(c, 1.);
    }
    #include <colorspace_fragment>
  }`;

export class Wall {
  constructor(canvas, meta, { light, photo }) {
    this.c = canvas; this.m = meta; this.ratio = meta.ratio;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); this.scene = new THREE.Scene(); this.cam = new THREE.Camera();
    const H = homography(meta.quad, this.ratio), foc = new THREE.Vector2(meta.w / 2, meta.h / 2), f = meta.w * 1.1;
    const Ki = new THREE.Matrix3().set(1 / f, 0, -foc.x / f, 0, 1 / f, -foc.y / f, 0, 0, 1), A = new THREE.Matrix3().multiplyMatrices(Ki, H), e = A.elements;
    const r1 = new THREE.Vector3(e[0], e[1], e[2]), r2 = new THREE.Vector3(e[3], e[4], e[5]), n = new THREE.Vector3().crossVectors(r1, r2).normalize();
    if (n.z > 0) n.negate(); n.multiplyScalar(r1.length()); // out of the wall, towards us
    this.H = H; this.Hi = inv3(H);
    this.photo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { map: { value: photo }, fit: { value: new THREE.Vector4() }, size: { value: new THREE.Vector2(meta.w, meta.h) } }, vertexShader: 'uniform vec4 fit; uniform vec2 size; varying vec2 vUv; void main(){ vUv = uv; vec2 px = vec2(uv.x, 1. - uv.y) * size; gl_Position = vec4(px * fit.xy + fit.zw, 0., 1.); }', fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv);\n#include <colorspace_fragment>\n}' }));
    this.photo.frustumCulled = false; this.photo.renderOrder = 0;
    const mk = (curl, layer) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, curl ? 180 : 1, curl ? 90 : 1), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { A: { value: A }, N: { value: n }, fit: this.photo.material.uniforms.fit, foldP: { value: new THREE.Vector2(9, 9) }, foldD: { value: new THREE.Vector2(1, 0) }, R: { value: 0.05 }, curl: { value: curl ? 1 : 0 }, ratio: { value: this.ratio }, foc: { value: foc }, f: { value: f }, layer: { value: layer }, map: { value: null }, light: { value: light }, lift: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG })); m.frustumCulled = false; m.renderOrder = curl ? 2 : 1; return m; };
    this.under = mk(false, 0); this.top = mk(true, 1); this.scene.add(this.photo, this.under, this.top);
    this.pos = new THREE.Vector2(1, 0); this.vel = new THREE.Vector2(); this.goal = new THREE.Vector2(1, 0); this.corner = new THREE.Vector2(1, 0); this.k = 170; this.d = 20; this.dirty = true;
    this.size();
  }

  tex(canvas) { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
  set(topCanvas, underCanvas) { for (const [m, c] of [[this.top, topCanvas], [this.under, underCanvas]]) { const u = m.material.uniforms.map; if (u.value?.image === c) u.value.needsUpdate = true; else { u.value?.dispose(); u.value = this.tex(c); } } this.dirty = true; }
  touch() { this.top.material.uniforms.map.value.needsUpdate = true; this.dirty = true; }

  size() {
    const w = this.c.clientWidth, h = this.c.clientHeight; if (!w || !h) return;
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.setSize(w, h, false);
    const { m } = this, xs = m.quad.map((p) => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), bw = x1 - x0;
    // Wide: cover the card, keeping the poster's side of the wall. Narrow: frame the poster itself.
    const ys = m.quad.map((p) => p[1]), narrow = w < 821, s = narrow ? Math.max(h / m.h, (w * 0.9) / bw) : Math.max(h / m.h, w / m.w);
    const clamp = (v, size, room) => Math.min(0, Math.max(room - size, v)), ox = clamp(narrow ? w / 2 - ((x0 + x1) / 2) * s : (w - m.w * s) * 0.72, m.w * s, w), oy = clamp(h / 2 - ((Math.min(...ys) + Math.max(...ys)) / 2) * s, m.h * s, h);
    this.s = s; this.ox = ox; this.oy = oy;
    this.photo.material.uniforms.fit.value.set((2 * s) / w, (-2 * s) / h, (2 * ox) / w - 1, 1 - (2 * oy) / h); this.dirty = true;
  }
  toBanner(cx, cy) { const b = this.c.getBoundingClientRect(), v = new THREE.Vector3((cx - b.left - this.ox) / this.s, (cy - b.top - this.oy) / this.s, 1).applyMatrix3(this.Hi); return new THREE.Vector2(v.x / v.z, v.y / v.z); }
  toScreen(x, y) { const v = new THREE.Vector3(x, y, 1).applyMatrix3(this.H), b = this.c.getBoundingClientRect(); return [b.left + this.ox + (v.x / v.z) * this.s, b.top + this.oy + (v.y / v.z) * this.s]; }

  // Fold the sheet so its corner lands exactly where the pointer holds it.
  frame(dt) {
    const a = this.pos.clone().sub(this.goal), step = Math.min(dt, 1 / 30);
    if (this.held) { this.vel.copy(this.goal).sub(this.pos).divideScalar(Math.max(step, 0.008)).multiplyScalar(0.35); this.pos.lerp(this.goal, 1 - Math.exp(-step * 26)); } else { this.vel.addScaledVector(a, -this.k * step).multiplyScalar(Math.exp(-this.d * step)); this.pos.addScaledVector(this.vel, step); }
    const moving = a.length() > 0.0004 || this.vel.length() > 0.002; if (!moving && !this.dirty) return false;
    const v = this.corner.clone().sub(this.pos), dist = v.length(), u = this.top.material.uniforms, w = this.under.material.uniforms;
    if (dist < 0.002) u.foldP.value.set(9, 9); else {
      v.divideScalar(dist); const R = Math.min(0.055, 0.012 + dist * 0.09), D = (dist + Math.PI * R) / 2;
      u.R.value = w.R.value = R; u.foldD.value.copy(v); u.foldP.value.copy(this.corner).addScaledVector(v, -D); w.foldD.value.copy(v); w.foldP.value.copy(u.foldP.value); w.lift.value = Math.min(1, dist * 9);
    }
    this.r.render(this.scene, this.cam); this.dirty = moving; return true;
  }
}
