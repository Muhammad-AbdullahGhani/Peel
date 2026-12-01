// The 3D stage: the photo is a wall, the poster a sheet of vinyl that peels off it and opens into layers.
import * as THREE from 'three';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => x * x * x * (x * (x * 6 - 15) + 10);
const lerp = (a, b, k) => a + (b - a) * k;
const NX = 56, NY = 40;

// Maps the unit square onto four photo corners, in true perspective.
function homography(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]; };
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    this.loader = new THREE.TextureLoader();
    this.peel = 0; this.open = 0; this.dim = 0; this.yaw = 0; this.pitch = 0; this.tYaw = 0; this.tPitch = 0; this.spread = 0.35;
    this.layers = new Map(); this.tweens = []; this.live = false; this.inset = 0; this.boxes = true; this.selected = null; this.hover = null;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.ray = new THREE.Raycaster();
    addEventListener('resize', () => this.size());
    const loop = (t) => { requestAnimationFrame(loop); if (this.live) this.frame(t / 1000); };
    requestAnimationFrame(loop);
  }

  async tex(url) {
    const t = await this.loader.loadAsync(url);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  dispose() {
    this.backTex?.dispose(); this.backTex = null;
    this.scene.traverse((o) => { o.geometry?.dispose(); const m = o.material; if (m) { (m.map || m.uniforms?.map?.value)?.dispose?.(); m.dispose(); } });
    this.scene.clear(); this.layers.clear(); this.tweens = [];
  }

  async load(photo, p, items) {
    this.dispose();
    this.photo = photo; this.p = p;
    const [tp, tw, tf, tb] = await Promise.all([this.tex(photo.url), this.tex(p.wall), this.tex(p.flat), this.tex(p.base)]);
    this.W = (10 * photo.w) / photo.h; this.H = 10;
    this.wallM = new THREE.ShaderMaterial({
      uniforms: { a: { value: tp }, map: { value: tw }, mixK: { value: 0 }, dim: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D a, map; uniform float mixK, dim; varying vec2 vUv;
        void main(){ vec3 c = mix(texture2D(a, vUv).rgb, texture2D(map, vUv).rgb, mixK); float l = dot(c, vec3(.3, .59, .11)); c = mix(c, vec3(l) * vec3(.46, .42, .58) * .17, dim); gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        }`,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(this.W, this.H), this.wallM));
    this.toWorld = (x, y) => [(x / photo.w - 0.5) * this.W, (0.5 - y / photo.h) * this.H];
    this.hom = homography(p.quad);

    // Vinyl sheet
    this.geo = new THREE.PlaneGeometry(1, 1, NX, NY);
    this.sheetM = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, uniforms: { map: { value: tf }, lift: { value: 0 }, alpha: { value: 1 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN, vP; void main(){ vUv = uv; vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D map; uniform float lift, alpha; varying vec2 vUv; varying vec3 vN, vP;
        void main(){ vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec3 l = normalize(vec3(-.35, .55, 1.)); float d = dot(n, l) / dot(vec3(0., 0., 1.), l);
          vec3 c = gl_FrontFacing ? texture2D(map, vUv).rgb : vec3(.84, .83, .88); float sh = mix(1., clamp(.3 + .7 * d, .18, 1.35), lift);
          vec3 h = normalize(l + normalize(cameraPosition - vP)); float sp = pow(max(dot(n, h), 0.), 42.) * .3 * lift; gl_FragColor = vec4(c * sh + sp, alpha);
        #include <colorspace_fragment>
        }`,
    });
    this.sheet = new THREE.Mesh(this.geo, this.sheetM); this.sheet.frustumCulled = false; this.sheet.renderOrder = 2;
    this.shadowGeo = this.geo.clone();
    this.shadowM = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { k: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform float k; varying vec2 vUv; void main(){ vec2 e = min(vUv, 1. - vUv) * 9.; float a = smoothstep(0., 1., min(e.x, 1.)) * smoothstep(0., 1., min(e.y, 1.)); gl_FragColor = vec4(0., .02, .02, a * k); }',
    });
    this.shadow = new THREE.Mesh(this.shadowGeo, this.shadowM); this.shadow.frustumCulled = false; this.shadow.renderOrder = 1;
    this.scene.add(this.shadow, this.sheet);

    // Opened poster
    this.group = new THREE.Group(); this.group.visible = false; this.scene.add(this.group);
    this.unit = 1 / p.h;
    this.baseMesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w * this.unit, 1), new THREE.MeshBasicMaterial({ map: tb, side: THREE.DoubleSide }));
    this.backMesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w * this.unit * 1.0, 1.0), new THREE.MeshBasicMaterial({ color: 0x9b9a94 }));
    this.backMesh.position.z = -0.004; this.backMesh.rotation.y = Math.PI;
    this.baseTex = tb; this.group.add(this.baseMesh, this.backMesh);
    this.handle = new THREE.Mesh(new THREE.CircleGeometry(0.5, 28), new THREE.MeshBasicMaterial({ color: 0x9b7bff, depthTest: false, transparent: true })); this.handle.renderOrder = 9; this.handle.visible = false; this.group.add(this.handle);
    await Promise.all(items.map((it) => this.addLayer(it)));
    this.size(); this.peel = this.open = this.dim = 0; this.yaw = this.pitch = this.tYaw = this.tPitch = 0;
    this.live = true; this.pose(); this.frame(0);
  }

  async addLayer(it) {
    const L = { it, kind: it.kind, n: this.layers.size };
    const mk = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, alphaTest: 0.01 });
    L.cutTex = it.cut ? await this.tex(it.cut) : null;
    L.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mk(L.cutTex));
    L.shadow = new THREE.Mesh(L.mesh.geometry, new THREE.MeshBasicMaterial({ map: L.cutTex, color: 0, transparent: true, depthWrite: false, opacity: 0.3 }));
    L.frame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map((v) => new THREE.Vector3(...v, 0))), new THREE.LineBasicMaterial({ color: 0x9b7bff, transparent: true }));
    L.frame.visible = false; L.mesh.userData.id = it.id; L.mesh.renderOrder = 6; L.shadow.renderOrder = 5; L.frame.renderOrder = 8;
    this.group.add(L.shadow, L.mesh, L.frame); this.layers.set(it.id, L);
    this.refresh(it);
  }

  removeLayer(id) {
    const L = this.layers.get(id); if (!L) return;
    this.group.remove(L.mesh, L.shadow, L.frame); L.mesh.material.dispose(); L.shadow.material.dispose(); L.canvasTex?.dispose(); L.cutTex?.dispose(); L.shTex?.dispose();
    this.layers.delete(id);
  }

  // Show the original cut-out until the item changes, then live type.
  refresh(it, draw) {
    const L = this.layers.get(it.id); if (!L) return;
    L.it = it;
    if ((it.kind === 'text' || it.kind === 'object') && it.changed && draw) {
      const [x, y, w, h] = it.box, pad = Math.round(h * 0.35) + 6, s = Math.min(1, 1400 / (w + pad * 2));
      const c = (L.canvas ||= document.createElement('canvas')), cw = Math.max(2, Math.round((w + pad * 2) * s)), ch = Math.max(2, Math.round((h + pad * 2) * s));
      const resized = c.width !== cw || c.height !== ch; c.width = cw; c.height = ch;
      const g = c.getContext('2d'); g.setTransform(s, 0, 0, s, (pad - x) * s, (pad - y) * s); draw(g, it);
      if (!L.canvasTex || resized) { L.canvasTex?.dispose(); L.canvasTex = new THREE.CanvasTexture(c); L.canvasTex.colorSpace = THREE.SRGBColorSpace; L.canvasTex.anisotropy = 8; }
      L.canvasTex.needsUpdate = true; L.area = [x - pad, y - pad, w + pad * 2, h + pad * 2]; this.map(L, L.canvasTex);
    } else { L.area = it.area; this.map(L, L.cutTex); }
    L.mesh.visible = L.shadow.visible = !it.hidden && !!(it.changed ? it.text?.trim() || it.kind !== 'text' : L.cutTex);
  }
  map(L, t) {
    if (L.mesh.material.map !== t) { L.mesh.material.map = t; L.mesh.material.needsUpdate = true; }
    // A soft shadow: the same shape, shrunk and blurred, with clear margin so the blur has room.
    const c = (L.shCanvas ||= document.createElement('canvas')), im = t?.image; if (!im?.width) return;
    const s = Math.min(1, 320 / Math.max(im.width, im.height)), w = Math.max(8, Math.round(im.width * s)), h = Math.max(8, Math.round(im.height * s)), b = Math.max(2, Math.min(w, h) * 0.06);
    L.pad = Math.ceil(b * 3); const cw = w + 2 * L.pad, ch = h + 2 * L.pad, resized = c.width !== cw || c.height !== ch; c.width = cw; c.height = ch;
    const g = c.getContext('2d'); g.filter = `blur(${b}px)`; g.drawImage(im, L.pad, L.pad, w, h); L.grow = [cw / w, ch / h];
    if (!L.shTex || resized) { L.shTex?.dispose(); L.shTex = new THREE.CanvasTexture(c); L.shadow.material.map = L.shTex; L.shadow.material.needsUpdate = true; }
    L.shTex.needsUpdate = true;
  }

  async setBase(url) { const t = await this.tex(url); this.baseTex.dispose(); this.baseTex = t; if (!this.backTex) this.baseMesh.material.map = t; }
  // A replacement background, or null for the original one.
  setBack(canvas) {
    this.backTex?.dispose(); this.backTex = null;
    if (canvas) { this.backTex = new THREE.CanvasTexture(canvas); this.backTex.colorSpace = THREE.SRGBColorSpace; this.backTex.anisotropy = 8; }
    this.baseMesh.material.map = this.backTex || this.baseTex; this.baseMesh.material.needsUpdate = true;
  }
  onHandle(e) { if (!this.handle?.visible) return false; this.group.updateMatrixWorld(true); const v = this.handle.getWorldPosition(new THREE.Vector3()).project(this.cam), b = this.canvas.getBoundingClientRect(); return Math.hypot(b.left + ((v.x + 1) / 2) * b.width - e.clientX, b.top + ((1 - v.y) / 2) * b.height - e.clientY) < (e.pointerType === 'touch' ? 26 : 15); }
  async setFlat(url) { const t = await this.tex(url); this.sheetM.uniforms.map.value.dispose(); this.sheetM.uniforms.map.value = t; }
  async setPhoto(url) { const t = await this.tex(url); this.wallM.uniforms.a.value.dispose(); this.wallM.uniforms.a.value = t; }

  size() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || !this.photo) return;
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    const t = Math.tan((15 * Math.PI) / 180), m = 1.06;
    this.dist = Math.max((this.H / 2) * m / t, (this.W / 2) * m / t / this.cam.aspect);
    this.cam.position.set(0, 0, this.dist); this.cam.updateProjectionMatrix();
    // Floating size: fill the view at the height where the sheet hovers.
    this.lift = this.dist * 0.3;
    const vh = 2 * (this.dist - this.lift) * t, vw = vh * this.cam.aspect, ar = this.p.w / this.p.h;
    this.fh = Math.min(vh * 0.8, (vw * 0.86) / ar); this.fw = this.fh * ar;
    this.pose();
  }

  // Sheet shape for the current peel amount: corner lifts first, the rest follows in a rolling wave.
  pose() {
    if (!this.geo) return;
    const pos = this.geo.attributes.position, sp = this.shadowGeo.attributes.position, p = this.peel, wave = 0.75;
    for (let j = 0, i = 0; j <= NY; j++) for (let k = 0; k <= NX; k++, i++) {
      const u = k / NX, v = j / NY, [px, py] = this.hom(u, v), [ax, ay] = this.toWorld(px, py);
      const d = (1 - u) * 0.62 + v * 0.38, local = clamp((p * (1 + wave) - d * wave) / 1), e = ease(local);
      const bx = (u - 0.5) * this.fw, by = (0.5 - v) * this.fh, arc = Math.sin(Math.PI * local);
      pos.setXYZ(i, lerp(ax, bx, e) - arc * this.fw * 0.1, lerp(ay, by, e) - arc * this.fh * 0.05, 0.002 + e * this.lift + arc * this.fh * 0.22 + Math.sin(local * 9 + u * 5) * arc * this.fh * 0.015);
      sp.setXYZ(i, pos.getX(i) + pos.getZ(i) * 0.14, pos.getY(i) - pos.getZ(i) * 0.16, 0.001);
    }
    pos.needsUpdate = sp.needsUpdate = true; this.geo.computeVertexNormals();
  }

  tween(key, to, dur, delay = 0) {
    if (this.reduced) { dur = 0.01; delay = 0; }
    this.tweens = this.tweens.filter((t) => t.key !== key);
    return new Promise((done) => this.tweens.push({ key, to, dur, delay, at: null, done }));
  }

  frame(now) {
    for (const t of [...this.tweens]) {
      t.at ??= now + t.delay;
      if (now < t.at) continue;
      t.from ??= this[t.key];
      const k = clamp((now - t.at) / t.dur); this[t.key] = lerp(t.from, t.to, ease(k));
      if (t.key === 'peel') this.pose();
      if (k >= 1) { this.tweens = this.tweens.filter((x) => x !== t); t.done(); }
    }
    this.yaw += (this.tYaw - this.yaw) * 0.12; this.pitch += (this.tPitch - this.pitch) * 0.12;
    const opened = this.peel >= 0.999;
    this.wallM.uniforms.mixK.value = this.peel > 0.0005 ? 1 : 0; this.wallM.uniforms.dim.value = this.dim;
    this.sheetM.uniforms.lift.value = clamp(this.peel * 14) * clamp((1 - this.peel) * 14); this.sheet.visible = !opened && this.peel > 0.0005;
    this.shadowM.uniforms.k.value = 0.42 * clamp(this.peel * 5) * (1 - this.dim * 0.4); this.shadow.visible = this.peel > 0.0005;
    this.group.visible = opened;
    if (opened) {
      const s = this.fh; this.group.scale.setScalar(s); this.group.position.set(0, 0, this.lift); this.group.rotation.set(this.pitch, this.yaw, 0);
      this.handle.visible = false;
      for (const L of this.layers.values()) {
        const [x, y, w, h] = L.area, U = this.unit, gap = this.open * this.spread * (L.kind === 'text' ? 0.34 : L.kind === 'object' ? (L.it.front ? 0.42 : 0.25) : 0.17) + 0.0015 * (L.kind === 'text' ? 2 : 1);
        const mx = (x + w / 2 - this.p.w / 2) * U, my = (this.p.h / 2 - y - h / 2) * U;
        L.mesh.renderOrder = L.it.front ? 7 : L.kind === 'text' ? 6 : 5.6;
        L.mesh.position.set(mx, my, gap); L.mesh.scale.set(w * U, h * U, 1);
        L.shadow.position.set(mx + gap * 0.08, my - gap * 0.1, 0.001); L.shadow.scale.set(w * U * (L.grow?.[0] || 1), h * U * (L.grow?.[1] || 1), 1); L.shadow.material.opacity = 0.42 * clamp(this.open * 2) * clamp(this.spread * 4);
        const on = L.it.id === this.selected, hov = L.it.id === this.hover, b = L.it.changed ? L.it.box : L.area;
        const read = this.boxes && L.kind === 'text'; L.frame.visible = (on || hov || read) && !L.it.hidden; L.frame.material.opacity = on ? 1 : hov ? 0.8 : 0.42; L.frame.material.color.setHex(on || hov || !read ? 0x9b7bff : L.it.changed ? 0x9b7bff : L.it.sure === false ? 0xffb28c : 0xc9b6ff);
        L.frame.position.set((b[0] + b[2] / 2 - this.p.w / 2) * U, (this.p.h / 2 - b[1] - b[3] / 2) * U, gap + 0.0008); L.frame.scale.set(b[2] * U, b[3] * U, 1);
        if (on && !L.it.hidden && L.kind !== 'shape' && L.it.box) { this.handle.visible = true; this.handle.position.set((L.it.box[0] + L.it.box[2] - this.p.w / 2) * U, (this.p.h / 2 - L.it.box[1] - L.it.box[3]) * U, gap + 0.002); const z = (this.p.w > this.p.h ? 0.045 : 0.026); this.handle.scale.setScalar(z); }
      }
    }
    this.r.render(this.scene, this.cam);
  }

  async peelOff() {
    this.tween('dim', 1, 1.8, 0.3);
    await this.tween('peel', 1, 2.6, 0.15);
    // Burst the layers apart, hold, then settle to a working distance.
    this.tYaw = -0.62; this.tPitch = 0.2;
    await this.tween('open', 3.1, 1.0);
    await this.tween('open', 1, 1.1, 0.5);
  }
  async settle() { this.tYaw = -0.2; this.tPitch = 0.06; }
  face(flat) { this.tYaw = flat ? 0 : -0.2; this.tPitch = flat ? 0 : 0.06; }

  async close() { this.tYaw = this.tPitch = 0; await Promise.all([this.tween('open', 0, 0.7), new Promise((r) => setTimeout(r, this.reduced ? 10 : 750))]); this.yaw = this.pitch = 0; }
  async putBack() { this.tween('dim', 0, 1.7, 0.5); await this.tween('peel', 0, 2.3); }

  ndc(e) { const b = this.canvas.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); }
  // Which item is under the pointer? Smallest wins, so small print over a big headline stays reachable.
  pick(e) {
    if (!this.group?.visible) return null;
    this.group.updateMatrixWorld(true); this.ray.setFromCamera(this.ndc(e), this.cam);
    const hits = this.ray.intersectObjects([...this.layers.values()].filter((L) => L.mesh.visible).map((L) => L.mesh));
    hits.sort((a, b) => a.object.scale.x * a.object.scale.y - b.object.scale.x * b.object.scale.y);
    return hits[0]?.object.userData.id ?? null;
  }
  // Pointer position in poster pixels, on the plane of the given item (or the background).
  at(e, id) {
    const L = id && this.layers.get(id), z = L ? L.mesh.position.z : 0;
    this.group.updateMatrixWorld(true); this.ray.setFromCamera(this.ndc(e), this.cam);
    const o = this.group.worldToLocal(this.ray.ray.origin.clone()), t = this.group.worldToLocal(this.ray.ray.origin.clone().add(this.ray.ray.direction)), d = t.sub(o);
    if (Math.abs(d.z) < 1e-6) return null;
    const k = (z - o.z) / d.z;
    return [(o.x + d.x * k) / this.unit + this.p.w / 2, this.p.h / 2 - (o.y + d.y * k) / this.unit];
  }
  // Poster pixels to screen pixels, for the marking rectangle.
  screen(x, y) {
    this.group.updateMatrixWorld(true);
    const v = this.group.localToWorld(new THREE.Vector3((x - this.p.w / 2) * this.unit, (this.p.h / 2 - y) * this.unit, 0)).project(this.cam), b = this.canvas.getBoundingClientRect();
    return [b.left + ((v.x + 1) / 2) * b.width, b.top + ((1 - v.y) / 2) * b.height];
  }
}
