// Draggable corners over the photo, with a magnifier and arrow-key nudging.
export class Corners {
  constructor(root) {
    this.root = root; this.img = root.querySelector('img'); this.svg = root.querySelector('svg'); this.loupe = root.querySelector('canvas');
    this.handles = [...root.querySelectorAll('button')];
    const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
    this.handles.forEach((h, i) => {
      h.setAttribute('aria-label', `${names[i]} corner`);
      h.addEventListener('pointerdown', (e) => { h.setPointerCapture(e.pointerId); this.drag = i; e.preventDefault(); h.focus(); this.draw(); });
      h.addEventListener('pointermove', (e) => { if (this.drag === i) this.move(i, e.clientX, e.clientY); });
      const end = () => { this.drag = null; this.draw(); };
      h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
      h.addEventListener('keydown', (e) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
        e.preventDefault(); const s = e.shiftKey ? 10 : 1; this.q[i] = this.fit(this.q[i][0] + d[0] * s, this.q[i][1] + d[1] * s); this.draw();
      });
    });
    // The whole box moves when dragged from inside; a side moves when dragged by its bar.
    this.svg.addEventListener('pointerdown', (e) => {
      const t = e.target.dataset.part; if (!t) return;
      e.preventDefault(); this.svg.setPointerCapture(e.pointerId); this.pan = { t, x: e.clientX, y: e.clientY, q: this.q.map((p) => [...p]) };
    });
    this.svg.addEventListener('pointermove', (e) => {
      const m = this.pan; if (!m) return; const b = this.img.getBoundingClientRect(), k = this.photo.w / b.width; let dx = (e.clientX - m.x) * k, dy = (e.clientY - m.y) * k; const I = m.t === 'all' ? [0, 1, 2, 3] : [+m.t, (+m.t + 1) % 4];
      for (const i of I) { dx = Math.min(Math.max(dx, -m.q[i][0]), this.photo.w - 1 - m.q[i][0]); dy = Math.min(Math.max(dy, -m.q[i][1]), this.photo.h - 1 - m.q[i][1]); }
      if (m.t !== 'all') { const a = m.q[I[0]], c = m.q[I[1]], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, n = [-(c[1] - a[1]) / l, (c[0] - a[0]) / l], d = dx * n[0] + dy * n[1]; dx = n[0] * d; dy = n[1] * d; }
      this.q = m.q.map((p, i) => (I.includes(i) ? this.fit(p[0] + dx, p[1] + dy) : p)); this.draw();
    });
    for (const n of ['pointerup', 'pointercancel']) this.svg.addEventListener(n, () => { this.pan = null; });
    addEventListener('resize', () => this.draw());
    this.img.addEventListener('load', () => this.draw());
  }

  set(photo, q) { this.photo = photo; this.q = q.map((p) => [...p]); if (!this.img.src.endsWith(photo.url)) this.img.src = photo.url; this.draw(); }
  fit(x, y) { return [Math.min(this.photo.w - 1, Math.max(0, x)), Math.min(this.photo.h - 1, Math.max(0, y))]; }

  move(i, cx, cy) {
    const b = this.img.getBoundingClientRect();
    this.q[i] = this.fit(((cx - b.left) / b.width) * this.photo.w, ((cy - b.top) / b.height) * this.photo.h);
    this.draw();
  }

  valid() {
    const turns = this.q.map((p, i) => { const a = this.q[(i + 1) % 4], b = this.q[(i + 2) % 4]; return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]); });
    return turns.every((t) => t > 0);
  }

  draw() {
    if (!this.q || !this.img.clientWidth) return;
    const b = this.img.getBoundingClientRect(), r = this.root.getBoundingClientRect(), s = b.width / this.photo.w;
    const P = this.q.map(([x, y]) => [b.left - r.left + x * s, b.top - r.top + y * s]);
    this.svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    const pts = P.map((p) => p.join(',')).join(' '), ok = this.valid();
    this.svg.innerHTML = `<path class="shade" fill-rule="evenodd" d="M${b.left - r.left},${b.top - r.top}h${b.width}v${b.height}h${-b.width}z M${P.map((p) => p.join(',')).join('L')}z"/><polygon data-part="all" class="${ok ? '' : 'bad'}" points="${pts}"/>${P.map((p, i) => { const n = P[(i + 1) % 4], mx = (p[0] + n[0]) / 2, my = (p[1] + n[1]) / 2, l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, ux = ((n[0] - p[0]) / l) * 17, uy = ((n[1] - p[1]) / l) * 17; return `<line class="bar" x1="${mx - ux}" y1="${my - uy}" x2="${mx + ux}" y2="${my + uy}"/><line class="grab" data-part="${i}" x1="${mx - ux * 1.5}" y1="${my - uy * 1.5}" x2="${mx + ux * 1.5}" y2="${my + uy * 1.5}"/>`; }).join('')}`;
    this.handles.forEach((h, i) => { h.style.transform = `translate(${P[i][0]}px, ${P[i][1]}px)`; });
    this.root.classList.toggle('bad', !ok); this.onchange?.(ok);
    this.loupe.hidden = this.drag == null;
    if (this.drag != null) {
      const [x, y] = this.q[this.drag], n = 150, z = Math.max(22, this.photo.w / 24), k = this.img.naturalWidth / this.photo.w, g = this.loupe.getContext('2d');
      this.loupe.width = this.loupe.height = n; g.fillStyle = '#131218'; g.fillRect(0, 0, n, n);
      g.drawImage(this.img, (x - z) * k, (y - z) * k, 2 * z * k, 2 * z * k, 0, 0, n, n);
      g.strokeStyle = '#c9b6ff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(n / 2, 0); g.lineTo(n / 2, n); g.moveTo(0, n / 2); g.lineTo(n, n / 2); g.stroke();
      const [hx, hy] = P[this.drag]; this.loupe.style.transform = `translate(${Math.min(r.width - n - 8, Math.max(8, hx + (hx > r.width / 2 ? -n - 30 : 30)))}px, ${Math.min(r.height - n - 8, Math.max(8, hy - n / 2))}px)`;
    }
  }
}
