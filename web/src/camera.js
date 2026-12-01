// Live camera with the poster's outline drawn over it while you aim. Frames go only to this app's own server.
const ease = (a, b, k) => a + (b - a) * k;

export class Camera {
  constructor(root, onShot) {
    this.root = root; this.video = root.querySelector('video'); this.cv = root.querySelector('canvas'); this.msg = root.querySelector('p'); this.onShot = onShot; this.stats = { frames: 0, hits: 0, ms: 0 };
    root.querySelector('.shut').addEventListener('click', () => this.close());
    root.querySelector('.snap').addEventListener('click', () => this.snap());
    root.querySelector('.flip').addEventListener('click', () => { this.facing = this.facing === 'environment' ? 'user' : 'environment'; this.start(); });
  }

  get can() { return !!navigator.mediaDevices?.getUserMedia; }

  async open() { this.facing = 'environment'; this.root.hidden = false; document.body.classList.add('shooting'); await this.start(); this.root.querySelector('.snap').focus(); }

  async start() {
    this.stop(); this.q = this.aim = null; this.misses = 0; this.msg.textContent = 'Starting the camera';
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: this.facing }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); } catch (e) {
      this.close(); throw new Error(e.name === 'NotAllowedError' ? 'The camera is blocked for this page. Allow it in the browser, or choose a photo.' : 'No camera could be opened. Choose a photo instead.');
    }
    this.video.srcObject = this.stream; await this.video.play(); this.run = {}; this.look(this.run); this.paint(this.run);
    navigator.mediaDevices.enumerateDevices().then((d) => { this.root.querySelector('.flip').hidden = d.filter((x) => x.kind === 'videoinput').length < 2; });
  }
  stop() { this.run = null; this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; }
  close() { this.stop(); this.root.hidden = true; document.body.classList.remove('shooting'); }

  // Detection loop: one frame at a time, so a slow computer simply updates less often.
  async look(run) {
    const c = document.createElement('canvas'), v = this.video;
    while (this.run === run) {
      if (!v.videoWidth || document.hidden) { await new Promise((r) => setTimeout(r, 120)); continue; }
      const k = 320 / Math.max(v.videoWidth, v.videoHeight); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      const t = performance.now();
      try {
        const fd = new FormData(); fd.append('file', await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8)), 'f.jpg');
        const r = await (await fetch('/api/preview', { method: 'POST', body: fd })).json(); if (this.run !== run) return;
        this.stats.frames++; this.stats.ms = performance.now() - t;
        if (r.quad) { this.misses = 0; this.stats.hits++; this.aim = r.quad.map(([x, y]) => [x / r.w, y / r.h]); this.sure = r.score > 0.82; } else if (++this.misses > 2) this.aim = null;
        this.msg.textContent = !this.aim ? 'Point at a poster or billboard' : this.sure ? 'Got it. Take the photo.' : 'Maybe. Get closer, with all four edges in view.';
      } catch { this.msg.textContent = 'The app’s server is not answering'; await new Promise((r) => setTimeout(r, 900)); }
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  paint(run) {
    if (this.run !== run) return;
    requestAnimationFrame(() => this.paint(run));
    const v = this.video, b = this.cv.getBoundingClientRect(), d = Math.min(devicePixelRatio, 2); if (!v.videoWidth || !b.width) return;
    if (this.cv.width !== Math.round(b.width * d)) { this.cv.width = Math.round(b.width * d); this.cv.height = Math.round(b.height * d); }
    const g = this.cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, b.width, b.height);
    if (!this.aim) { this.q = null; return; }
    this.q = this.q ? this.q.map((p, i) => [ease(p[0], this.aim[i][0], 0.22), ease(p[1], this.aim[i][1], 0.22)]) : this.aim.map((p) => [...p]);
    const s = Math.min(b.width / v.videoWidth, b.height / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s, P = this.q.map(([x, y]) => [(b.width - w) / 2 + x * w, (b.height - h) / 2 + y * h]);
    g.beginPath(); g.rect(0, 0, b.width, b.height); P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fillStyle = '#08070c99'; g.fill('evenodd');
    g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.lineWidth = 4; g.strokeStyle = this.sure ? '#b79cff' : '#fff'; g.stroke();
    for (const p of P) { g.beginPath(); g.arc(...p, 9, 0, 7); g.fillStyle = this.sure ? '#b79cff' : '#fff'; g.fill(); }
  }

  async snap() {
    const v = this.video; if (!v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    const q = (this.sure ? this.aim : null)?.map(([x, y]) => [x * c.width, y * c.height]), blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.94)); this.close();
    this.onShot(new File([blob], 'camera.jpg', { type: 'image/jpeg' }), q);
  }
}
