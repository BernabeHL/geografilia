/* WebGL scenes: swarm of particles and extruded relief. Rendered on demand, never when idle. */
(function () {
  const D = Data, F = Fmt;
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const rgb = h => new THREE.Color(h);

  /* Renderers are reused for the whole session: inside QGIS every WebGL context shares one GPU
     context with the page, so destroying one of them would take the others down. */
  const pool = {};
  function rendererFor(bloom) {
    const k = bloom ? 'bloom' : 'plain';
    return pool[k] || (pool[k] = new THREE.WebGLRenderer({ antialias: !bloom, powerPreference: 'high-performance' }));
  }

  class Stage {
    constructor(host, T, { bloom = 0, shadows = false } = {}) {
      this.host = host; this.T = T; this.W = host.clientWidth; this.H = host.clientHeight; this.dead = false; this.dirty = true; this.tweens = [];
      const r = this.renderer = rendererFor(bloom); this.off = new AbortController(); r.toneMapping = THREE.NoToneMapping; r.toneMappingExposure = 1; r.shadowMap.enabled = false; r.domElement.style.cursor = '';
      r.setPixelRatio(Math.min(2, devicePixelRatio)); r.setSize(this.W, this.H); host.appendChild(r.domElement);
      if (shadows) { r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; }
      this.scene = new THREE.Scene(); this.scene.background = rgb(T.bg);
      this.camera = new THREE.PerspectiveCamera(36, this.W / this.H, 0.05, 60);
      this.controls = new THREE.OrbitControls(this.camera, r.domElement); Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, maxDistance: 14, minDistance: 0.4, autoRotateSpeed: 0.7, zoomToCursor: true });
      this.controls.addEventListener('change', () => { this.dirty = true; }); this.controls.addEventListener('start', () => { this.touched = true; });
      if (bloom) {
        const target = new THREE.WebGLRenderTarget(this.W, this.H, { type: THREE.HalfFloatType, samples: 4 });
        this.composer = new THREE.EffectComposer(r, target); this.composer.addPass(new THREE.RenderPass(this.scene, this.camera));
        this.composer.addPass(new THREE.UnrealBloomPass(new THREE.Vector2(this.W, this.H), bloom, 0.4, 0.12)); this.composer.addPass(new THREE.OutputPass());
      }
      this.labels = document.createElement('div'); this.labels.className = 'gl-labels'; host.appendChild(this.labels); this.anchors = [];
      const loop = now => { if (this.dead) return; this.raf = requestAnimationFrame(loop); this.step(now); }; this.raf = requestAnimationFrame(loop);
    }
    step(now) {
      if (document.hidden) return;
      const ended = []; this.tweens = this.tweens.filter(t => { if (t.start == null) t.start = now; const p = Math.min(1, (now - t.start) / t.ms); t.fn(p); this.dirty = true; if (p === 1 && t.done) ended.push(t.done); return p < 1; }); ended.forEach(f => f()); // a finished tween may start another
      this.controls.update(); if (this.controls.autoRotate) this.dirty = true;
      if (this.dirty) { this.dirty = false; this.draw(); }
    }
    draw() { if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); this.placeLabels(); }
    tween(ms, fn, done) { this.tweens.push({ ms, fn, done }); }
    view(pos, target, ms = 1500, wide = 1.45) {
      const p0 = this.camera.position.clone(), t0 = this.controls.target.clone(), p1 = new THREE.Vector3(...pos), t1 = new THREE.Vector3(...target), k = Math.max(1, wide / (this.W / this.H)); p1.sub(t1).multiplyScalar(k).add(t1);
      if (!ms) { this.camera.position.copy(p1); this.controls.target.copy(t1); this.controls.update(); this.dirty = true; return; }
      this.tween(ms, p => { const e = ease(p); this.camera.position.lerpVectors(p0, p1, e); this.controls.target.lerpVectors(t0, t1, e); });
    }
    setAnchors(list) { this.labels.textContent = ''; this.anchors = list.map(a => { const el = document.createElement('span'); el.className = a.cls || ''; el.textContent = a.text; this.labels.appendChild(el); return { p: new THREE.Vector3(...a.at), el, align: a.align || 'center', big: a.big }; }); this.dirty = true; }
    placeLabels() {
      const v = new THREE.Vector3(), used = [];
      for (const a of this.anchors) {
        v.copy(a.p).project(this.camera); const x = (v.x + 1) * this.W / 2, y = (1 - v.y) * this.H / 2, w = a.w || (a.w = a.el.offsetWidth), h = 18, l0 = a.align === 'right' ? x - w : a.align === 'left' ? x : x - w / 2, l = x > 0 && x < this.W ? Math.max(2, Math.min(this.W - w - 2, l0)) : l0;
        const hit = v.z > 1 || used.some(u => l < u[0] + u[2] + 6 && l + w + 6 > u[0] && y < u[1] + h && y + h > u[1]);
        a.shown = !hit; a.sx = l; a.sy = y; a.el.style.opacity = hit ? 0 : 1; a.el.style.transform = `translate(${l}px,${y - h / 2}px)`; if (!hit) used.push([l, y, w]);
      }
    }
    /* Paper has no margins to spare: crop the view to what is drawn, leaving `top` pixels for the legend. */
    frameContent(bg, top, snap) {
      const quiet = this.anchors; this.anchors = []; const k = 0.5, im = snap(k); this.anchors = quiet; const w = im.width, h = im.height, px = im.getContext('2d').getImageData(0, 0, w, h).data, b = Theme.hex(bg); let x0 = w, x1 = 0, y0 = h, y1 = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = (y * w + x) * 4; if (Math.abs(px[j] - b[0]) + Math.abs(px[j + 1] - b[1]) + Math.abs(px[j + 2] - b[2]) > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } if (x1 <= x0 || y1 <= y0) return;
      const W = this.W, H = this.H, text = quiet.length ? 26 : 0, cw = (x1 - x0) / k, ch = (y1 - y0) / k, zoom = Math.max(1, Math.min(6, (W * 0.94 - text * 2) / cw, (H - top - 12 - text * 2) / ch)), fw = W / zoom, fh = H / zoom, cx = (x0 + x1) / 2 / k, cy = (y0 + y1) / 2 / k - top / 2 / zoom;
      this.zoom = zoom; this.camera.setViewOffset(W, H, cx - fw / 2, cy - fh / 2, fw, fh); this.camera.updateProjectionMatrix();
    }
    resize() { this.W = this.host.clientWidth; this.H = this.host.clientHeight; if (!this.W || !this.H) return; this.renderer.setSize(this.W, this.H); if (this.composer) this.composer.setSize(this.W, this.H); this.camera.aspect = this.W / this.H; this.camera.updateProjectionMatrix(); this.dirty = true; }
    snapshot(scale) {
      const r = this.renderer, old = r.getPixelRatio(); r.setPixelRatio(scale); if (this.composer) { this.composer.setPixelRatio(scale); }
      this.draw(); const c = document.createElement('canvas'); c.width = r.domElement.width; c.height = r.domElement.height; const g = c.getContext('2d'); g.drawImage(r.domElement, 0, 0);
      g.scale(scale, scale); g.textBaseline = 'middle'; g.lineJoin = 'round';
      for (const a of this.anchors) if (a.shown) { const s = getComputedStyle(a.el); g.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; g.strokeStyle = this.T.bg; g.lineWidth = 3; g.fillStyle = s.color; g.strokeText(a.el.textContent, a.sx, a.sy); g.fillText(a.el.textContent, a.sx, a.sy); }
      r.setPixelRatio(old); if (this.composer) this.composer.setPixelRatio(old); this.dirty = true; return c;
    }
    dispose() { this.dead = true; cancelAnimationFrame(this.raf); this.controls.dispose(); this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); if (this.composer) this.composer.dispose(); this.off.abort(); this.renderer.renderLists.dispose(); this.host.textContent = ''; }
  }

  /* Map frame: layer coordinates → a 2-unit wide plane centred on the origin. */
  function frame(ds, idx) {
    const ok = idx.filter(i => ds.x[i] === ds.x[i]), [x0, x1] = D.extent(ds.x, ok), [y0, y1] = D.extent(ds.y, ok), s = 2 / Math.max(x1 - x0, (y1 - y0) * 1.35), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return { X: x => (x - cx) * s, Y: y => (y - cy) * s, s, w: (x1 - x0) * s, h: (y1 - y0) * s, ok };
  }

  /* ================= ENJAMBRE ================= */
  const LAYOUTS = [['mapa', 'Mapa'], ['columnas', 'Columnas'], ['montana', 'Montaña'], ['islas', 'Islas'], ['espiral', 'Espiral'], ['dispersion', 'Cruce'], ['cubo', 'Nube 3D']];
  const GOLD = Math.PI * (3 - Math.sqrt(5));
  function layout(kind, c) {
    const { ds, f } = c, idx = c.idx, P = new Float32Array(ds.n * 3).fill(NaN), A = [], put = (i, x, y, z = 0) => { P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; };
    const v = f.valor && ds.num(f.valor), w = f.valor2 && ds.num(f.valor2), u = f.valor3 && ds.num(f.valor3);
    let cam = [[0, 0.13, 3.5], [0, 0.13, 0]], miss = null;
    const scale = (a, lo, hi) => x => lo + (Math.max(0, Math.min(1, (x - a[0]) / (a[1] - a[0])))) * (hi - lo), ticks = (a, n) => Array.from({ length: n }, (_, k) => a[0] + ((a[1] - a[0]) * k) / (n - 1));
    if (kind === 'mapa') { if (!ds.x) miss = 'La capa no tiene geometría.'; else { const m = frame(ds, idx); for (const i of m.ok) put(i, m.X(ds.x[i]), m.Y(ds.y[i])); } }
    else if (kind === 'columnas' || kind === 'islas') {
      if (!f.grupo) miss = 'Elige un campo en «Agrupar por».'; else {
        const g = D.group(ds, idx, f.grupo, { top: kind === 'islas' ? 16 : 14, keepOrder: true });
        if (kind === 'columnas') {
          const gap = 2.3 / g.length, colW = gap * 0.72, max = Math.max(...g.map(q => q.rows.length)), step = Math.min(0.05, Math.max(0.0035, Math.sqrt((colW * 1.35) / max))), per = Math.max(1, Math.floor(colW / step));
          g.forEach((q, k) => { const cx = -1.15 + gap * (k + 0.5); q.rows.forEach((i, j) => put(i, cx + ((j % per) - (per - 1) / 2) * step, -0.72 + Math.floor(j / per) * step)); A.push({ text: q.name, at: [cx, -0.8, 0] }, { text: F.n(q.rows.length), at: [cx, -0.72 + Math.ceil(q.rows.length / per) * step + 0.05, 0], cls: 'strong' }); });
        } else {
          const total = idx.length, k = 0.86 / Math.sqrt(total), circles = g.map(q => ({ q, r: k * Math.sqrt(q.rows.length) + 0.05 })).sort((a, b) => b.r - a.r), placed = [];
          for (const o of circles) { if (!placed.length) { o.x = o.y = 0; placed.push(o); continue; } let best = null; for (const p of placed) for (let a = 0; a < 48; a++) { const t = (a / 48) * 6.2832, x = p.x + (p.r + o.r) * Math.cos(t), y = p.y + (p.r + o.r) * Math.sin(t), dd = Math.hypot(x * 0.72, y); if ((!best || dd < best.d) && placed.every(z => Math.hypot(z.x - x, z.y - y) >= z.r + o.r - 1e-6)) best = { x, y, d: dd }; } o.x = best.x; o.y = best.y; placed.push(o); }
          const lim = Math.max(...placed.map(o => Math.max((Math.abs(o.x) + o.r) / 1.3, (Math.abs(o.y) + o.r) / 0.88))), z = 1 / Math.max(0.6, lim);
          for (const o of placed) { o.q.rows.forEach((i, j) => { const r = k * Math.sqrt(j + 0.5), a = j * GOLD; put(i, (o.x + r * Math.cos(a)) * z, (o.y + r * Math.sin(a)) * z); }); A.push({ text: `${o.q.name} · ${F.n(o.q.rows.length)}`, at: [o.x * z, (o.y + o.r - 0.01) * z, 0], cls: 'strong' }); }
        }
      }
    } else if (!v) miss = 'Elige un campo numérico en «Valor».';
    else if (kind === 'montana') {
      const ok = idx.filter(i => v[i] === v[i]), full = D.extent(v, ok), e = D.robust(v, ok), cut = e[1] - e[0] < 0.4 * (full[1] - full[0]), [lo, hi] = cut ? e : full, n = 90, bins = Array.from({ length: n }, () => []); for (const i of ok) bins[Math.max(0, Math.min(n - 1, Math.floor(((v[i] - lo) / (hi - lo)) * n)))].push(i);
      const max = Math.max(...bins.map(b => b.length)), cw = 2.4 / n, step = Math.min(0.03, Math.max(0.0028, Math.sqrt((cw * 1.35) / max))), per = Math.max(1, Math.floor(cw / step)); bins.forEach((b, k) => b.forEach((i, j) => put(i, -1.2 + cw * (k + 0.5) + ((j % per) - (per - 1) / 2) * step, -0.68 + Math.floor(j / per) * step)));
      ticks([lo, hi], 7).forEach((t, k) => A.push({ text: (cut && k === 0 ? '≤ ' : cut && k === 6 ? '≥ ' : '') + ds.cols[f.valor].brief(t), at: [-1.2 + (2.4 * k) / 6, -0.75, 0] })); A.push({ text: ds.cols[f.valor].label, at: [0, -0.86, 0], cls: 'strong' });
    } else if (kind === 'espiral') { const ok = Array.from(idx.filter(i => v[i] === v[i])).sort((a, b) => v[b] - v[a]), k = 0.82 / Math.sqrt(ok.length); ok.forEach((i, j) => put(i, k * Math.sqrt(j + 0.5) * Math.cos(j * GOLD), k * Math.sqrt(j + 0.5) * Math.sin(j * GOLD), 0)); A.push({ text: `de más ${ds.cols[f.valor].label} (centro) a menos (borde)`, at: [0, -0.89, 0], cls: 'strong' }); }
    else if (!w) miss = 'Elige un campo en «Segundo valor».';
    else {
      const three = kind === 'cubo'; if (three && !u) miss = 'Elige un campo en «Tercer valor».'; else {
        const ok = idx.filter(i => v[i] === v[i] && w[i] === w[i] && (!three || u[i] === u[i])), ev = D.robust(v, ok), ew = D.robust(w, ok), H = three ? 0.75 : 1.2, V = three ? 0.75 : 0.75, sx = scale(ev, -H, H), sy = scale(ew, -V, V), eu = three && D.robust(u, ok), sz = three && scale(eu, -0.75, 0.75);
        for (const i of ok) put(i, sx(v[i]), sy(w[i]), three ? sz(u[i]) : 0);
        const z = three ? 0.75 : 0; ticks(ev, 5).forEach(t => A.push({ text: ds.cols[f.valor].brief(t), at: [sx(t), -V - 0.08, z] })); ticks(ew, 5).forEach(t => A.push({ text: ds.cols[f.valor2].brief(t), at: [-H - 0.05, sy(t), z], align: 'right' }));
        A.push({ text: ds.cols[f.valor].label, at: [0, -V - 0.19, z], cls: 'strong' }, { text: ds.cols[f.valor2].label, at: [-H, V + 0.1, z], cls: 'strong' }); if (three) { A.push({ text: ds.cols[f.valor3].label, at: [0.92, -V, 0], cls: 'strong', align: 'left' }); cam = [[2.3, 1.3, 2.85], [0, 0.06, 0]]; }
      }
    }
    return { P, A, cam, miss, box: kind === 'cubo' };
  }

  /* Streets and buildings with their own outline: screen-space ribbons, plus a soft fill for polygons. */
  function outlines(c, m, key, polys, closed) {
    const { ds, T } = c, live = new Set(c.idx), seg = [], own = [], tri = [], triOwn = [], has = new Float32Array(ds.n);
    for (const p of polys) {
      const i = ds.rowOf.get(p.fid); if (i === undefined || !live.has(i)) continue;
      for (const part of p.parts) {
        const rings = part.map(r => r.map(q => new THREE.Vector2(m.X(q[0]), m.Y(q[1]))));
        for (const r of rings) for (let k = 0; k + 1 < r.length; k++) { seg.push(r[k].x, r[k].y, r[k + 1].x, r[k + 1].y); own.push(i); has[i] = 1; }
        if (!closed || !rings.length || rings[0].length < 4) continue; rings.forEach(r => r.pop()); const all = rings.flat();
        for (const t of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1).filter(r => r.length > 2))) for (const k of t) if (all[k]) { tri.push(all[k].x, all[k].y, 0); triOwn.push(i); }
      }
    }
    const S = new Float32Array(seg), sc = new Float32Array(own.length * 3), group = new THREE.Group(), u = { o: { value: 0 }, px: { value: new THREE.Vector2(1, 1) }, w: { value: 1 } };
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setAttribute('ab', new THREE.InstancedBufferAttribute(S, 4)); const aC = new THREE.InstancedBufferAttribute(sc, 3); g.setAttribute('aCol', aC); g.instanceCount = own.length;
    const out = T.dark ? '' : '\n#include <colorspace_fragment>\n', flat = { transparent: true, depthTest: false, depthWrite: false, uniforms: u, fragmentShader: `varying vec4 vC; void main(){ if(vC.a<.004) discard; gl_FragColor=vC; ${out} }` };
    const lines = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...flat, side: THREE.DoubleSide, vertexShader: `attribute vec4 ab; attribute vec3 aCol; uniform float o,w; uniform vec2 px; varying vec4 vC;
      void main(){ mat4 M=projectionMatrix*modelViewMatrix; vec4 a=M*vec4(ab.xy,0.,1.), b=M*vec4(ab.zw,0.,1.); vec2 d=(b.xy/b.w-a.xy/a.w)*px; float l=length(d); d=l>1e-6?d/l:vec2(1.,0.); vec4 p=mix(a,b,position.x);
      p.xy+=(vec2(-d.y,d.x)*position.y+d*(position.x*2.-1.)*.5)*w/px*p.w; vC=vec4(aCol,o); gl_Position=p; }` })); lines.frustumCulled = false; lines.renderOrder = 2;
    let fill = null, fC = null; if (tri.length) { const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3)); fC = new THREE.BufferAttribute(new Float32Array(tri.length), 3); fg.setAttribute('aCol', fC); fill = new THREE.Mesh(fg, new THREE.ShaderMaterial({ ...flat, side: THREE.DoubleSide, vertexShader: 'attribute vec3 aCol; uniform float o; varying vec4 vC; void main(){ vC=vec4(aCol,o*.62); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }' })); fill.frustumCulled = false; fill.renderOrder = 1; group.add(fill); } group.add(lines);
    const bg = rgb(T.bg), paint = sel => { const memo = new Map(), col = i => { let q = memo.get(i); if (!q) { q = rgb(key.color(i)); if (sel.size && !sel.has(i)) q.lerp(bg, 0.86); memo.set(i, q); } return q; }; own.forEach((i, k) => { const q = col(i); sc[k * 3] = q.r; sc[k * 3 + 1] = q.g; sc[k * 3 + 2] = q.b; }); aC.needsUpdate = true; if (fC) { triOwn.forEach((i, k) => { const q = col(i); fC.array[k * 3] = q.r; fC.array[k * 3 + 1] = q.g; fC.array[k * 3 + 2] = q.b; }); fC.needsUpdate = true; } };
    /* Row under a map position: inside a polygon, or nearest line within reach. */
    const at = (x, y, reach) => { let best = -1, bd = reach * reach, odd = false; for (let k = 0; k < own.length; k++) { const j = k * 4, ax = S[j], ay = S[j + 1], bx = S[j + 2], by = S[j + 3]; if (closed && (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd; const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), d = (ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2; if (d < bd) { bd = d; best = own[k]; } if (own[k] !== own[k + 1]) { if (odd) return own[k]; } } return best; };
    return { group, u, has, paint, at };
  }

  function swarm(host, c, polys) {
    // Additive light looks best with few particles; when they overlap it would burn every hue to white.
    const { ds, T } = c, n = ds.n, live = c.idx.length, dense = live > 3000, st = new Stage(host, T, { bloom: T.dark ? (dense ? 0.16 : 0.42) : 0 });
    const base = Math.max(0.005, Math.min(0.04, 1.5 / Math.sqrt(live)));
    const from = new Float32Array(n * 3), to = new Float32Array(n * 3), show0 = new Float32Array(n), show1 = new Float32Array(n), col = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n);
    const sz = c.f.tamano && ds.num(c.f.tamano), sm = sz ? D.robust(sz, c.idx)[1] : 1; const key = legendOf(c);
    for (let i = 0; i < n; i++) { seed[i] = D.noise(i); size[i] = sz ? 0.5 + 1.9 * Math.sqrt(Math.max(0, Math.min(1, (sz[i] || 0) / sm))) : 1; const q = rgb(key.color(i)); col.set([q.r, q.g, q.b], i * 3); }
    const geo = new THREE.BufferGeometry(), attr = (k, a, s) => { const b = new THREE.BufferAttribute(a, s); geo.setAttribute(k, b); return b; }; const aFrom = attr('position', from, 3), aTo = attr('aTo', to, 3), aS0 = attr('aS0', show0, 1), aS1 = attr('aS1', show1, 1); attr('aCol', col, 3); attr('aSize', size, 1); attr('aSeed', seed, 1); const aShape = attr('aShape', new Float32Array(n), 1), aSel = attr('aSel', new Float32Array(n).fill(1), 1);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: T.dark && !dense ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { t: { value: 0 }, k: { value: base }, h: { value: st.H * st.renderer.getPixelRatio() }, glow: { value: T.dark ? 1 : 0 }, away: { value: 0 } },
      vertexShader: `attribute vec3 aTo,aCol; attribute float aS0,aS1,aSize,aSeed,aSel,aShape; uniform float t,k,h,away; varying vec3 vC; varying float vA; varying float vPx;
        void main(){ float p=clamp((t-aSeed*.4)/.6,0.,1.); p=p<.5?4.*p*p*p:1.-pow(-2.*p+2.,3.)/2.; float w=sin(p*3.14159); vec3 q=mix(position,aTo,p);
        float a=aSeed*40.+p*5.; q+=w*vec3(cos(a),sin(a*1.3),sin(a)*1.6)*(.06+.16*aSeed); vC=aCol; vA=mix(aS0,aS1,p)*aSel*(1.-aShape*away); vec4 m=modelViewMatrix*vec4(q,1.); gl_Position=projectionMatrix*m;
        float px=k*aSize*h/(-m.z*.65); vPx=px; gl_PointSize=vA<.004?0.:max(1.5,px)*(1.+.5*w); }`,
      fragmentShader: `varying vec3 vC; varying float vA; varying float vPx; uniform float glow; void main(){ float d=length(gl_PointCoord-.5)*2.; float e=min(.5,2.5/max(vPx,1.)); float a=1.-smoothstep(1.-e,1.,d); if(a<.01) discard; vec3 c=mix(vC,vC*(1.12-.35*d),glow); gl_FragColor=vec4(c,a*vA*mix(.86,.8,glow)); ${T.dark ? '' : '\n#include <colorspace_fragment>\n'} }`,
    });
    const cloud = new THREE.Points(geo, mat); cloud.frustumCulled = false; st.scene.add(cloud);
    const boxLines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.5, 1.5, 1.5)), new THREE.LineBasicMaterial({ color: T.mute, transparent: true, opacity: 0 })); st.scene.add(boxLines);
    let cur = null, first = true, real = null, mode = null;
    /* On the map, particles give way to the real streets or buildings; elsewhere they come back. */
    const reveal = (on, ms) => { if (!real) return; const a = real.u.o.value, b = on ? 1 : 0, set = q => { real.u.o.value = mat.uniforms.away.value = a + (b - a) * q; real.group.visible = real.u.o.value > 0.003; }; if (c.still || !ms) set(1); else st.tween(ms, set); st.dirty = true; };
    const pixels = () => { if (!real) return; const q = st.renderer.getPixelRatio(), wide = ds.geom === 'line' ? Math.max(1.1, Math.min(3, 110 / Math.sqrt(live))) : 0.9; real.u.px.value.set(st.W / 2, st.H / 2); real.u.w.value = Math.max(wide, 1 / q) / 2 + 0.2; };
    function shapes(list) { if (real || !list || !list.length || st.dead) return; real = outlines(c, frame(ds, c.idx), key, list, ds.geom === 'polygon'); aShape.array.set(real.has); aShape.needsUpdate = true; real.paint(new Set(sel)); st.scene.add(real.group); pixels(); real.group.visible = false; if (mode === 'mapa') { if (c.still || !st.tweens.length) reveal(true, 900); } }
    function go(kind) {
      const L = layout(kind, c); if (L.miss) return L.miss;
      if (!first) { from.set(to); show0.set(show1); }
      for (let i = 0; i < n; i++) { const has = L.P[i * 3] === L.P[i * 3]; show1[i] = has ? 1 : 0; if (has) { to[i * 3] = L.P[i * 3]; to[i * 3 + 1] = L.P[i * 3 + 1]; to[i * 3 + 2] = L.P[i * 3 + 2]; } }
      if (first) for (let i = 0; i < n; i++) { const a = seed[i] * 6.2832 * 7, r = 2.4 + 1.8 * D.noise(i + 9); from[i * 3] = Math.cos(a) * r; from[i * 3 + 1] = Math.sin(a) * r; from[i * 3 + 2] = (D.noise(i + 5) - 0.5) * 3; show0[i] = 0; }
      aFrom.needsUpdate = aTo.needsUpdate = aS0.needsUpdate = aS1.needsUpdate = true; mat.uniforms.t.value = 0; st.setAnchors([]); cur = L; st.tweens = []; mode = kind;
      const still = c.still; if (still) { mat.uniforms.t.value = 1; st.setAnchors(L.A); } else st.tween(2300, p => { mat.uniforms.t.value = p; }, () => { st.setAnchors(L.A); if (kind === 'mapa') reveal(true, 900); });
      if (kind !== 'mapa') reveal(false, 500); else if (still) reveal(true, 0);
      st.controls.enableRotate = kind === 'cubo' || kind === 'mapa' || kind === 'espiral'; st.controls.mouseButtons.LEFT = st.controls.enableRotate ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN; st.controls.autoRotate = L.box && c.o.girar && !still;
      st.view(L.cam[0], L.cam[1], first || still ? 0 : 1700); const o0 = boxLines.material.opacity, o1 = L.box ? 0.35 : 0; if (still) boxLines.material.opacity = o1; else st.tween(1200, p => { boxLines.material.opacity = o0 + (o1 - o0) * p; }); first = false; return null;
    }
    const v3 = new THREE.Vector3(), screen = i => { v3.set(to[i * 3], to[i * 3 + 1], to[i * 3 + 2]).project(st.camera); return [(v3.x + 1) * st.W / 2, (1 - v3.y) * st.H / 2]; };
    const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3(), ground = (x, y) => { ray.setFromCamera(new THREE.Vector2((x / st.W) * 2 - 1, 1 - (y / st.H) * 2), st.camera); return ray.ray.intersectPlane(plane, hit) && [hit.x, hit.y]; };
    const pick = (x, y) => { if (real && real.u.o.value > 0.5) { const a = ground(x, y), b = ground(x + 7, y), i = a && b ? real.at(a[0], a[1], Math.hypot(b[0] - a[0], b[1] - a[1])) : -1; if (i >= 0) return i; } let best = -1, bd = 144; for (const i of c.idx) { if (!show1[i] || (aShape.array[i] && mat.uniforms.away.value > 0.5)) continue; const s = screen(i), d = (s[0] - x) ** 2 + (s[1] - y) ** 2; if (d < bd) { bd = d; best = i; } } return best; };
    interact(st, c, { pick, box: (a, b, x, y) => Array.from(c.idx).filter(i => { if (!show1[i]) return false; const s = screen(i); return s[0] >= a && s[0] <= x && s[1] >= b && s[1] <= y; }), rows: i => [i], tip: i => [c.name(i), [c.f.valor, c.f.grupo, c.f.color].filter((k, p, a) => k && a.indexOf(k) === p).map(k => [ds.cols[k].label, c.text(k, i)])] });
    let sel = c.sel;
    const api = { stage: st, legend: key, go, shapes, layouts: LAYOUTS, select(now) { sel = now; if (real) real.paint(sel); for (let i = 0; i < n; i++) aSel.array[i] = !sel.size || sel.has(i) ? 1 : 0.07; aSel.needsUpdate = true; st.dirty = true; }, resize() { st.resize(); pixels(); mat.uniforms.h.value = st.H * st.renderer.getPixelRatio(); }, snapshot(s) { mat.uniforms.h.value = st.H * s * Math.sqrt(st.zoom || 1); const k = st.snapshot(s); mat.uniforms.h.value = st.H * st.renderer.getPixelRatio(); return k; }, spin(on) { st.controls.autoRotate = on && !!(cur && cur.box); }, dispose: () => st.dispose() };
    api.select(c.sel); shapes(polys); return api;
  }

  /* Colour of a row + what the legend must say about it. */
  function legendOf(c) {
    const { ds, T, f } = c, k = f.color, col = k && ds.cols[k]; if (!col) return { type: 'none', color: () => T.accent };
    if (col.type === 'num') { const a = ds.num(k), [lo, hi] = D.robust(a, c.idx); return { type: 'ramp', label: col.label, lo, hi, fmt: col.time ? col.brief : null, color: i => (a[i] === a[i] ? T.at((a[i] - lo) / (hi - lo)) : T.other) }; }
    const gs = D.group(ds, c.idx, k, { top: 8 }), at = new Map(); for (const g of gs) { const h = ChartKit.colour(c, g.slot); for (const i of g.rows) at.set(i, h); } return { type: 'cats', label: col.label, items: gs.map(g => [g.name, ChartKit.colour(c, g.slot), g.rows]), color: i => at.get(i) || T.other };
  }

  function interact(st, c, h) {
    const el = st.renderer.domElement, tipEl = document.getElementById('gltip'), band = document.getElementById('band'); let down = null, last = 0; const signal = st.off.signal;
    const local = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    el.addEventListener('pointerdown', e => { down = { p: local(e), shift: e.shiftKey, moved: false }; if (e.shiftKey) { st.controls.enabled = false; } tipEl.hidden = true; }, { capture: true, signal });
    el.addEventListener('pointermove', e => {
      const p = local(e);
      if (down) { if (Math.hypot(p[0] - down.p[0], p[1] - down.p[1]) > 4) down.moved = true; if (down.shift) { const b = el.getBoundingClientRect(); Object.assign(band.style, { left: b.left + Math.min(p[0], down.p[0]) + 'px', top: b.top + Math.min(p[1], down.p[1]) + 'px', width: Math.abs(p[0] - down.p[0]) + 'px', height: Math.abs(p[1] - down.p[1]) + 'px' }); band.hidden = false; } return; }
      const now = performance.now(); if (now - last < 45 || st.tweens.length) return; last = now; const i = h.pick(p[0], p[1]); if (h.hover) h.hover(i); el.style.cursor = i >= 0 ? 'pointer' : '';
      if (i < 0) { tipEl.hidden = true; return; } const [t, rows] = h.tip(i); tipEl.innerHTML = `<b>${F.esc(t)}</b>` + rows.map(r => `<div><span>${F.esc(r[0])}</span><b>${F.esc(r[1])}</b></div>`).join(''); tipEl.hidden = false; const w = tipEl.offsetWidth; tipEl.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px'; tipEl.style.top = Math.min(innerHeight - tipEl.offsetHeight - 8, e.clientY + 14) + 'px';
    }, { signal });
    el.addEventListener('pointerleave', () => { tipEl.hidden = true; }, { signal });
    el.addEventListener('pointerup', e => { if (!down) return; const p = local(e), d = down; down = null; st.controls.enabled = true; band.hidden = true; if (d.shift && d.moved) c.select(h.box(Math.min(p[0], d.p[0]), Math.min(p[1], d.p[1]), Math.max(p[0], d.p[0]), Math.max(p[1], d.p[1]))); else if (!d.moved) { const i = h.pick(p[0], p[1]); if (i >= 0) c.select(h.rows(i)); } }, { signal });
  }

  /* ================= RELIEVE / TORRES ================= */
  function prisms(host, c, items, opt) {
    const { T } = c, st = new Stage(host, T, { shadows: true }), r = st.renderer; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = T.dark ? 1.05 : 1;
    if (!r.studio) { const pm = new THREE.PMREMGenerator(r); r.studio = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture; pm.dispose(); } st.scene.environment = r.studio; st.scene.environmentIntensity = T.dark ? 0.42 : 0.62; r.shadowMap.autoUpdate = false; // the light never moves: shadows change only while heights do
    const sun = new THREE.DirectionalLight('#fff1dd', T.dark ? 2.5 : 2.2); sun.position.set(-1.9, 2.5, 1.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 0.1, far: 8 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004; sun.shadow.radius = 4; st.scene.add(sun);
    const rim = new THREE.DirectionalLight(T.dark ? '#7fb4ff' : '#dce9ff', T.dark ? 1.1 : 0.5); rim.position.set(2, 1, -2.2); st.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: T.dark ? 0.5 : 0.17 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; floor.receiveShadow = true; st.scene.add(floor);
    const pos = [], nor = [], color = [], own = [], up = [], edge = [], edgeOwn = [], inset = 0;
    const tri = (o, a, b, d, n, ua, ub, ud) => { pos.push(a[0], 0, -a[1], b[0], 0, -b[1], d[0], 0, -d[1]); for (let k = 0; k < 3; k++) { nor.push(...n); own.push(o); } up.push(ua, ub, ud); };
    items.forEach((it, o) => {
      for (const part of it.parts) {
        const rings = part.map(q => { const a = q.map(p => new THREE.Vector2(p[0], p[1])); if (a.length > 1 && a[0].distanceTo(a[a.length - 1]) < 1e-9) a.pop(); return a; }).filter(a => a.length > 2); if (!rings.length) continue;
        if (THREE.ShapeUtils.isClockWise(rings[0])) rings[0].reverse(); const holes = rings.slice(1); holes.forEach(a => { if (!THREE.ShapeUtils.isClockWise(a)) a.reverse(); });
        const all = rings.flat().map(p => [p.x, p.y]); for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(rings[0], holes)) tri(o, all[a], all[b], all[d], [0, 1, 0], 1, 1, 1);
        for (const ring of rings) for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); if (l < 1e-9) continue; const n = [dy / l, 0, dx / l], A = [a.x, a.y], B = [b.x, b.y]; tri(o, A, B, B, n, 0, 0, 1); tri(o, A, B, A, n, 0, 1, 1); edge.push(a.x, 0, -a.y, b.x, 0, -b.y); edgeOwn.push(o, o); }
      }
    });
    const N = own.length, geo = new THREE.BufferGeometry(), aP = new THREE.BufferAttribute(new Float32Array(pos), 3), aC = new THREE.BufferAttribute(new Float32Array(N * 3), 3); geo.setAttribute('position', aP); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3)); geo.setAttribute('color', aC);
    const mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.02, clearcoat: 0.35, clearcoatRoughness: 0.4 })); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; st.scene.add(mesh);
    const eg = new THREE.BufferGeometry(), eP = new THREE.BufferAttribute(new Float32Array(edge), 3); eg.setAttribute('position', eP); const lines = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: T.dark ? 0.26 : 0.55 })); lines.frustumCulled = false; st.scene.add(lines);
    const paint = (sel, hov = -1) => { const cs = items.map((it, o) => { const q = rgb(it.color); if (sel.size && !it.rows.some(i => sel.has(i))) q.lerp(rgb(T.dark ? '#2b3540' : '#e3e7eb'), 0.86); if (o === hov) q.lerp(rgb('#ffffff'), 0.35); return q; }), low = T.dark ? 0.45 : 0.8; for (let k = 0; k < N; k++) { const q = cs[own[k]], s = up[k] ? 1 : low; aC.array[k * 3] = q.r * s; aC.array[k * 3 + 1] = q.g * s; aC.array[k * 3 + 2] = q.b * s; } aC.needsUpdate = true; st.dirty = true; };
    const D0 = items.map(it => Math.min(0.45, Math.hypot(it.at[0] + 1, it.at[1] + 0.6) * 0.17)), rise = p => { const hs = items.map((it, o) => { const q = Math.max(0, Math.min(1, (p - D0[o]) / 0.55)); return Math.max(0.004, it.h * (1 - (1 - q) ** 3 * Math.cos(q * 4.2))); }); for (let k = 0; k < N; k++) aP.array[k * 3 + 1] = up[k] ? hs[own[k]] : 0; for (let k = 0; k < edgeOwn.length; k++) eP.array[k * 3 + 1] = hs[edgeOwn[k]] + 0.0012; aP.needsUpdate = eP.needsUpdate = r.shadowMap.needsUpdate = true; };
    const tops = items.map((it, o) => o).sort((a, b) => items[b].h - items[a].h).slice(0, c.o.etiquetas); const anchors = tops.map(o => ({ text: `${items[o].name} · ${(opt.brief || F.short)(items[o].value)}`, at: [items[o].at[0], items[o].h + 0.045, -items[o].at[1]], cls: 'strong' }));
    paint(c.sel); st.view([0.3, 1.86, 2.2], [0, 0.22, 0], 0, 1.75); st.controls.maxPolarAngle = 1.5;
    if (c.still) { rise(1); st.setAnchors(anchors); } else { rise(0); st.camera.position.multiplyScalar(1.25); st.tween(2100, rise, () => { st.setAnchors(anchors); st.controls.autoRotate = c.o.girar; }); st.view([0.3, 1.86, 2.2], [0, 0.22, 0], 2100, 1.75); }
    const ray = new THREE.Raycaster(), pick = (x, y) => { ray.setFromCamera(new THREE.Vector2((x / st.W) * 2 - 1, 1 - (y / st.H) * 2), st.camera); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5); const q = ray.intersectObject(mesh, false)[0]; return q ? own[q.face.a] : -1; }; let hov = -1, sel = c.sel;
    const v3 = new THREE.Vector3();
    interact(st, c, { pick, hover(o) { if (o !== hov) { hov = o; paint(sel, o); } }, rows: o => items[o].rows, box: (a, b, x, y) => items.flatMap(it => { v3.set(it.at[0], it.h, -it.at[1]).project(st.camera); const X = (v3.x + 1) * st.W / 2, Y = (1 - v3.y) * st.H / 2; return X >= a && X <= x && Y >= b && Y <= y ? it.rows : []; }), tip: o => [items[o].name, items[o].tip] });
    return { stage: st, legend: opt.legend, select(s) { sel = s; paint(s, hov); }, resize: () => st.resize(), snapshot: s => st.snapshot(s), spin(on) { st.controls.autoRotate = on; }, dispose: () => st.dispose() };
  }

  function relief(host, c, polys) {
    const { ds, f, T } = c, v = ds.num(f.altura), live = new Set(c.idx), use = polys.map(p => [ds.rowOf.get(p.fid), p]).filter(([i]) => i !== undefined && live.has(i)); if (!use.length) return { error: 'No hay polígonos que levantar con el filtro actual.' };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [, p] of use) for (const part of p.parts) for (const [x, y] of part[0]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const s = 2 / Math.max(x1 - x0, (y1 - y0) * 1.25), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, [lo, hi] = [Math.min(0, D.robust(v, c.idx)[0]), D.robust(v, c.idx)[1]], key = legendOf({ ...c, f: { color: f.color || f.altura } });
    const tall = 0.5 * Math.max(0.4, Math.min(1, Math.sqrt(900 / use.length))); // thousands of small footprints would become needles
    const items = use.map(([i, p]) => ({ parts: p.parts.map(a => a.map(q => q.map(([x, y]) => [(x - cx) * s, (y - cy) * s]))), at: [(ds.x[i] - cx) * s, (ds.y[i] - cy) * s], h: 0.006 + c.o.escala * tall * Math.max(0, Math.min(1.25, ((v[i] === v[i] ? v[i] : lo) - lo) / (hi - lo))), color: key.color(i), rows: [i], name: c.name(i), value: v[i], tip: [[ds.cols[f.altura].label, ds.cols[f.altura].show(v[i])], ...(f.color && f.color !== f.altura ? [[ds.cols[f.color].label, c.text(f.color, i)]] : [])] }));
    return prisms(host, c, items, { legend: key, brief: ds.cols[f.altura].brief });
  }

  function towers(host, c) {
    const { ds, f, T } = c, m = frame(ds, c.idx), v = f.medida && ds.num(f.medida), r = 0.055 * c.o.celda, dx = r * Math.sqrt(3), dy = r * 1.5, cells = new Map(); if (!m.ok.length) return { error: 'No hay entidades con geometría.' };
    for (const i of m.ok) { const px = m.X(ds.x[i]), py = m.Y(ds.y[i]); let best = null; const q0 = Math.floor(py / dy); for (let q = q0; q <= q0 + 1; q++) { const o = q & 1 ? 0.5 : 0, s = Math.round(px / dx - o), X = (s + o) * dx, Y = q * dy, d = (X - px) ** 2 + (Y - py) ** 2; if (!best || d < best.d) best = { d, X, Y, k: s + '|' + q }; } let h = cells.get(best.k); if (!h) cells.set(best.k, h = { at: [best.X, best.Y], rows: [], vals: [] }); h.rows.push(i); if (v && v[i] === v[i]) h.vals.push(v[i]); }
    const list = [...cells.values()]; list.forEach(h => { h.value = v ? (h.vals.length ? D.AGG[c.o.agg][1](h.vals) : 0) : h.rows.length; }); const vals = list.map(h => h.value), max = Math.max(...vals), hi = D.robust(vals, vals.keys())[1], label = v ? `${D.AGG[c.o.agg][0]} de ${ds.cols[f.medida].label}` : 'Entidades'; if (!(max > 0)) return { error: 'La medida elegida no tiene valores positivos.' };
    const items = list.map(h => ({ parts: [[Array.from({ length: 6 }, (_, k) => [h.at[0] + r * 0.93 * Math.sin((k * Math.PI) / 3), h.at[1] + r * 0.93 * Math.cos((k * Math.PI) / 3)])]], at: h.at, h: 0.012 + c.o.escala * 0.42 * Math.max(0, h.value / max), color: T.at(Math.max(0, h.value / hi)), rows: h.rows, name: `${F.n(h.rows.length)} entidades`, value: h.value, tip: [[label, F.n(h.value)]] }));
    const out = prisms(host, c, items, { legend: { type: 'ramp', label, lo: 0, hi } });
    return out;
  }

  const S = (key, label, type, extra) => Object.assign({ key, label, type }, extra), R = (key, label, min, max, step, def) => ({ key, label, type: 'range', min, max, step, def }), spin = { key: 'girar', label: 'Girar despacio', type: 'toggle', def: true };
  const defs = [
    { id: 'enjambre', name: 'Enjambre', group: 'Escenas 3D', gl: true, usesSel: true, icon: Array.from({ length: 34 }, (_, i) => { const r = 2.35 * Math.sqrt(i + 0.5), a = i * GOLD; return `<circle class="f" cx="${(21 + r * Math.cos(a) * 1.15).toFixed(1)}" cy="${(15 + r * Math.sin(a) * 0.93).toFixed(1)}" r="${i % 4 ? 0.9 : 1.4}"/>`; }).join(''), about: 'Cada entidad es una partícula que vuela del mapa al gráfico.', slots: [S('grupo', 'Agrupar por', 'cat', { optional: true, auto: true }), S('valor', 'Valor', 'num', { shape: true, optional: true, auto: true }), S('valor2', 'Segundo valor', 'num', { shape: true, optional: true, auto: true, skip: ['valor'] }), S('valor3', 'Tercer valor', 'num', { shape: true, optional: true, auto: true, skip: ['valor', 'valor2'] }), S('color', 'Color', 'any', { optional: true, auto: true }), S('tamano', 'Tamaño', 'num', { optional: true })], opts: [spin], scene: swarm },
    { id: 'relieve', name: 'Relieve', group: 'Escenas 3D', gl: true, usesSel: true, needs: 'polygon', icon: '<path class="f" d="M5 18l10-4 9 4-10 5z"/><path d="M5 18v5l9 5v-5M24 18v5l-10 5"/><path class="f" d="M17 9l10-4 10 4-10 4z"/><path d="M17 9v5M37 9v13l-13 5M27 13v12"/>', about: 'Tus polígonos se levantan según su valor, con luz y sombra.', slots: [S('altura', 'Altura', 'num'), S('color', 'Color', 'any', { optional: true })], opts: [R('escala', 'Exageración', 0.2, 2.5, 0.1, 1), R('etiquetas', 'Etiquetas', 0, 20, 1, 6), spin], scene: relief },
    { id: 'torres', name: 'Torres', group: 'Escenas 3D', gl: true, usesSel: true, needs: 'geometry', icon: '<path class="f" d="M7 17l4-2 4 2-4 2zM18 7l4-2 4 2-4 2zM28 13l4-2 4 2-4 2z"/><path d="M7 17v7l4 2 4-2v-7M11 19v7M18 7v17l4 2 4-2V7M22 9v17M28 13v11l4 2 4-2V13M32 15v11"/>', about: 'Agrupa las entidades en hexágonos que crecen sobre el mapa.', slots: [S('medida', 'Altura', 'num', { optional: true })], opts: [R('celda', 'Tamaño de celda', 0.4, 2.5, 0.1, 1), R('escala', 'Exageración', 0.2, 2.5, 0.1, 1), { key: 'agg', label: 'Cálculo', type: 'select', def: 'sum', choices: Object.entries(D.AGG).map(([k, a]) => [k, a[0]]), needs: 'medida' }, R('etiquetas', 'Etiquetas', 0, 12, 1, 0), spin], scene: towers },
  ];
  Charts.unshift(...defs);
})();
