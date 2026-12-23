/* Print sheet: turns the chart on screen into a boxed, titled item for the QGIS print layout or a PDF. */
(function () {
  const F = Fmt, MM = 96 / 25.4, NS = 'http://www.w3.org/2000/svg';
  const FILLS = { blanco: ['Blanco', '#ffffff'], marfil: ['Marfil', '#faf6ec'], niebla: ['Niebla', '#eef2f5'], noche: ['Noche', '#10151c'], abisal: ['Abisal', '#071a1f'], nada: ['Sin fondo', null], otro: ['Otro color', null] };
  const PAGES = { 'A4:h': ['Nueva composición, A4 horizontal', 297, 210], 'A4:v': ['Nueva composición, A4 vertical', 210, 297], 'A3:h': ['Nueva composición, A3 horizontal', 420, 297], 'A3:v': ['Nueva composición, A3 vertical', 297, 420] };

  /* Theme for paper: follows the chosen background so that text and lines always contrast with it. */
  function look(fill, ramp) {
    const bg = fill || '#ffffff', [r, g, b] = Theme.hex(bg), dark = r * 0.3 + g * 0.59 + b * 0.11 < 120, T = Theme.make(dark ? 'noche' : 'papel', ramp), step = k => Theme.mix(bg, T.ink, k);
    return Object.assign(T, { bg, panel: step(0.05), raise: step(0.1), line: step(dark ? 0.15 : 0.13), mute: step(dark ? 0.62 : 0.68) });
  }

  /* QGIS draws SVG with Qt, which ignores CSS classes, text baselines, outlines behind text and filters. */
  function forQt(svg, font, bg) {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml'), root = doc.documentElement; if (doc.querySelector('parsererror')) throw new Error('SVG no válido');
    doc.querySelectorAll('style,filter').forEach(e => e.remove()); doc.querySelectorAll('[class]').forEach(e => e.removeAttribute('class')); doc.querySelectorAll('[filter]').forEach(e => e.removeAttribute('filter')); doc.querySelectorAll('[clip-path]').forEach(e => e.removeAttribute('clip-path')); doc.querySelectorAll('clipPath').forEach(e => e.remove());
    for (const e of doc.querySelectorAll('path,rect,polygon,polyline,circle,line')) {
      const at = k => e.getAttribute(k), stroke = at('stroke'); if (stroke && (!/^(#|rgb|url)/.test(stroke) || at('stroke-opacity') === '0')) e.removeAttribute('stroke');
      if (at('fill') === 'none' && !e.hasAttribute('stroke')) { e.remove(); continue; } // invisible hit areas
      if (/^url/.test(at('fill') || '') && at('fill-opacity')) { // Qt drops the opacity of gradient fills: give the shape its own, paler gradient.
        const id = at('fill').slice(5, -1), k = at('fill-opacity'), pale = `${id}-${String(k).replace('.', '_')}`; if (!doc.getElementById(pale)) { const g = doc.getElementById(id); if (g) { const c = g.cloneNode(true); c.id = pale; c.querySelectorAll('stop').forEach(q => q.setAttribute('stop-opacity', (parseFloat(q.getAttribute('stop-opacity') || 1)) * k)); g.after(c); } }
        e.setAttribute('fill', `url(#${pale})`); e.removeAttribute('fill-opacity');
      }
    }
    // Translucent gradient stops are blended with the background, which prints the same everywhere.
    doc.querySelectorAll('stop[stop-opacity]').forEach(e => { const c = (e.getAttribute('stop-color').match(/[\d.]+/g) || []).map(Number); if (!/^rgb/.test(e.getAttribute('stop-color'))) c.splice(0, 9, ...Theme.hex(e.getAttribute('stop-color'))); const a = +e.getAttribute('stop-opacity'), b = Theme.hex(bg); e.setAttribute('stop-color', '#' + c.slice(0, 3).map((v, i) => Math.round(b[i] + (v - b[i]) * a).toString(16).padStart(2, '0')).join('')); e.removeAttribute('stop-opacity'); });
    for (const t of doc.querySelectorAll('text')) {
      const s = t.style, size = parseFloat(s.fontSize || t.getAttribute('font-size')) || 12, bold = parseInt(s.fontWeight || t.getAttribute('font-weight'), 10) >= 600; t.removeAttribute('style');
      t.setAttribute('font-family', font); t.setAttribute('font-size', size); if (bold) t.setAttribute('font-weight', '700');
      if (t.getAttribute('dominant-baseline') === 'central') t.setAttribute('y', (parseFloat(t.getAttribute('y')) || 0) + size * 0.35); t.removeAttribute('dominant-baseline');
      if (t.getAttribute('paint-order')) { t.removeAttribute('paint-order'); const halo = t.cloneNode(true); t.removeAttribute('stroke'); t.removeAttribute('stroke-width'); t.parentNode.insertBefore(halo, t); }
    }
    root.setAttribute('xmlns', NS); return new XMLSerializer().serializeToString(doc);
  }
  const url = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const b64 = text => { let s = ''; const u = new TextEncoder().encode(text); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const raster = (svg, W, H, k) => new Promise((ok, no) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/png')); }; im.onerror = () => no(new Error('No se ha podido convertir el dibujo')); im.src = url(svg); });

  window.PrintSheet = app => {
    const host = document.getElementById('print'), { el } = app; let info = { layouts: [], items: [], fonts: [] }, o = null, texts = null, pic = null, turn = 0, timer = null, view = null, sizeTouched = false, wanted = null;
    const saved = () => { try { return JSON.parse(localStorage.getItem('geografilia-print')) || {}; } catch (e) { return {}; } };
    const remember = () => { try { localStorage.setItem('geografilia-print', JSON.stringify(Object.assign({}, o, { target: null, w: 0, h: 0 }))); } catch (e) { /* storage disabled */ } };
    const fill = () => (o.fill === 'otro' ? o.color : FILLS[o.fill][1]);
    const item = () => (o.target.startsWith('item:') ? info.items.find(q => q.id === o.target.slice(5)) : null);

    function suggest() {
      const p = PAGES[o.target]; if (item()) { [o.w, o.h] = item().size; return; } if (sizeTouched) return;
      if (!p) [o.w, o.h] = [150, 100]; else if (!o.map) [o.w, o.h] = [p[1] - 20, p[1] > p[2] ? p[2] - 20 : Math.round(p[1] * 0.72)]; else if (p[1] > p[2]) [o.w, o.h] = [Math.round(p[1] * 0.47), p[2] - 20]; else [o.w, o.h] = [p[1] - 20, Math.round(p[2] * 0.42)];
    }
    function open(list) {
      info = list; if (!app.drawn()) return app.toast('Primero dibuja un gráfico.');
      const font = ['Segoe UI', 'Arial', 'Helvetica', 'Liberation Sans', 'DejaVu Sans'].find(f => info.fonts.includes(f)) || info.fonts[0] || 'sans-serif';
      o = Object.assign({ map: true, fill: 'blanco', color: '#f3e9d8', frame: true, line: '#9aa5b1', width: 0.3, radius: 2, pad: 5, font, text: 1, quality: 'auto' }, saved()); if (!info.fonts.includes(o.font)) o.font = font;
      o.target = wanted && info.layouts.includes(wanted) ? 'layout:' + wanted : 'A4:h'; wanted = null; sizeTouched = false; suggest();
      texts = app.texts(); pic = null; form(); host.hidden = false; soon(0);
    }
    function close() { if (host.hidden) return; host.hidden = true; host.textContent = ''; clearTimeout(timer); turn++; app.resume(); }

    const row = (label, ...kids) => el('div', { className: 'f-row' }, el('div', { className: 'lab', textContent: label }), ...kids);
    const change = (redo = true) => { remember(); soon(redo ? 160 : 0, redo); };
    function choose(key, list, after) { const s = el('select', { onchange() { o[key] = s.value; if (after) after(); change(); } }, ...list.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = o[key]; return s; }
    function range(label, key, min, max, step, unit, redo = true) { const out = el('output', { textContent: F.n(o[key]) + unit }), pc = () => `${((o[key] - min) / (max - min)) * 100}%`, r = el('input', { type: 'range', min, max, step, value: o[key], ariaLabel: label, oninput() { o[key] = +r.value; out.textContent = F.n(o[key]) + unit; r.style.setProperty('--p', pc()); change(redo); } }); r.style.setProperty('--p', pc()); return el('div', { className: 'f-row' }, el('div', { className: 'lab' }, label, out), r); }
    const toggle = (label, key, after) => el('label', { className: 'toggle' }, el('span', { textContent: label }), el('input', { type: 'checkbox', checked: o[key], onchange(e) { o[key] = e.target.checked; if (after) after(); change(); form(); } }));
    const colour = (key, label) => el('input', { type: 'color', value: o[key], ariaLabel: label, title: label, oninput(e) { o[key] = e.target.value; change(); } });
    const number = (key, label) => el('input', { type: 'number', min: 30, max: 1200, step: 1, value: Math.round(o[key]), ariaLabel: label, title: label, disabled: !!item(), onchange(e) { o[key] = Math.max(30, Math.min(1200, +e.target.value || 100)); e.target.value = o[key]; sizeTouched = true; change(); } });
    const write = (key, label, tag = 'input') => { const t = el(tag, { value: texts[key], placeholder: label, ariaLabel: label, oninput() { texts[key] = t.value; change(); } }); if (tag === 'textarea') t.rows = 2; return t; };

    /* Pointing at a chart already placed brings back its texts and its look, as they are now in QGIS. */
    function aim(v) { o.target = v; const q = item(); if (q) { texts = { title: q.title, sub: q.sub, foot: q.foot }; Object.assign(o, q.options || {}, { target: v }); } sizeTouched = false; suggest(); form(); change(); }

    function form() {
      const top = host.querySelector('.opts'), scroll = top ? top.scrollTop : 0, opts = el('div', { className: 'opts' }), isNew = !!PAGES[o.target]; host.textContent = ''; view = el('div', { className: 'paper' });
      const target = el('select', { onchange: () => aim(target.value) }); const groups = [['Composición nueva', Object.entries(PAGES).map(([k, p]) => [k, p[0]])], ['Añadir a', info.layouts.map(n => ['layout:' + n, n])], ['Actualizar un gráfico ya puesto', info.items.map(q => ['item:' + q.id, `${q.title || 'Sin título'} (${q.layout})`])]];
      for (const [name, list] of groups) if (list.length) { const g = el('optgroup', { label: name }); g.append(...list.map(([v, t]) => el('option', { value: v, textContent: t }))); target.append(g); } target.value = o.target; target.ariaLabel = 'Destino';
      opts.append(el('h2', { textContent: 'Llevar a la composición' }), row('Destino', target)); if (isNew) opts.append(toggle('Poner también el mapa', 'map', suggest));
      if (item()) opts.append(el('p', { className: 'about', textContent: 'Conserva la posición, el tamaño y el estilo de letra que tenga ahora en la composición.' })); else opts.append(row('Ancho y alto, en mm', el('div', { className: 'pair' }, number('w', 'Ancho en mm'), number('h', 'Alto en mm'))));
      opts.append(el('hr'), row('Textos', el('div', { className: 'texts' }, write('title', 'Título', 'textarea'), write('sub', 'Subtítulo'), write('foot', 'Pie: fuente, autoría, notas…', 'textarea'))), row('Letra', choose('font', info.fonts.map(f => [f, f]))), range('Tamaño de letra', 'text', 0.6, 1.8, 0.05, '×'), el('hr'));
      const sw = el('div', { className: 'fills' }); for (const [k, [name, hex]] of Object.entries(FILLS)) { const i = el('i'); i.style.background = k === 'otro' ? o.color : hex || 'repeating-conic-gradient(#c9d0d7 0 25%,#fff 0 50%) 0 0/10px 10px'; sw.append(el('button', { type: 'button', className: o.fill === k ? 'on' : '', onclick() { o.fill = k; form(); change(); } }, i, name)); } opts.append(row('Fondo', sw)); if (o.fill === 'otro') opts.append(row('Color del fondo', colour('color', 'Color del fondo')));
      opts.append(toggle('Marco', 'frame')); if (o.frame) opts.append(row('Color del marco', colour('line', 'Color del marco')), range('Grosor', 'width', 0.1, 2, 0.1, ' mm', false)); opts.append(range('Esquinas redondeadas', 'radius', 0, 12, 0.5, ' mm', false), range('Margen interior', 'pad', 0, 15, 0.5, ' mm'), el('hr'));
      opts.append(app.is3D() ? el('p', { className: 'about', textContent: 'Las escenas 3D se imprimen como imagen de alta resolución, desde el punto de vista que tengas en pantalla.' }) : row('Calidad', choose('quality', [['auto', 'Vectorial, nítida a cualquier tamaño'], ['300', 'Imagen a 300 ppp'], ['600', 'Imagen a 600 ppp']])));
      const main = el('button', { type: 'submit', className: 'main', textContent: item() ? 'Actualizar' : 'Poner en la composición' }), pdf = el('button', { type: 'button', textContent: 'Guardar PDF', onclick: () => send('pdf') });
      host.append(el('div', { className: 'desk' }, view), el('div', { className: 'panel' }, opts, el('div', { className: 'go' }, main, pdf, el('button', { type: 'button', textContent: 'Cancelar', onclick: close })))); opts.scrollTop = scroll; host.onsubmit = e => { e.preventDefault(); send('layout'); }; paper();
    }

    /* The preview is laid out in real millimetres and points, and then scaled to fit: what it measures is what QGIS receives. */
    const PT = { title: 17, sub: 9.5, foot: 7.5 };
    function paper() {
      const T = look(fill(), app.ramp()), box = el('div', { className: 'box' }), s = box.style, mm = v => v * MM + 'px'; Object.assign(s, { width: mm(o.w), height: mm(o.h), padding: mm(o.pad), background: fill() || 'transparent', borderRadius: mm(o.radius), boxShadow: o.frame ? `inset 0 0 0 ${mm(o.width)} ${o.line}` : 'none', fontFamily: `"${o.font}"`, color: T.ink });
      for (const k of ['title', 'sub', 'chart', 'foot']) { if (k === 'chart') { const c = el('div', { className: 'pic' }); if (pic) { const im = el('img', { src: pic.src, alt: '' }); c.append(im); } box.append(c); continue; } if (!texts[k].trim()) continue; const e = el('div', { className: k, textContent: texts[k] }); e.style.fontSize = PT[k] * o.text + 'pt'; if (k !== 'title') e.style.color = T.mute; box.append(e); }
      const desk = view.parentNode; view.textContent = ''; view.append(box); const k = Math.min((desk.clientWidth - 56) / (o.w * MM), (desk.clientHeight - 56) / (o.h * MM)); view.style.width = o.w * MM * k + 'px'; view.style.height = o.h * MM * k + 'px'; s.scale = k; return { T, box, k };
    }
    function measure() { const { T, box, k } = paper(), b = box.getBoundingClientRect(), r = {}; for (const e of box.children) { const q = e.getBoundingClientRect(), f = 1 / (k * MM); r[e.className] = { x: (q.left - b.left) * f, y: (q.top - b.top) * f, w: q.width * f, h: q.height * f }; } return { T, r }; }
    function soon(ms, redo = true) { clearTimeout(timer); if (!redo) { paper(); return; } timer = setTimeout(() => { make().catch(e => { console.error(e); app.toast('No se ha podido preparar el gráfico: ' + e.message); }); }, ms); }
    async function make() {
      const me = ++turn, { T, r } = measure(), q = item(), size = q ? { w: q.pic[0], h: q.pic[1] } : r.pic, scale = o.text; if (size.w < 15 || size.h < 15) { pic = null; paper(); return null; }
      const W = (size.w * MM) / scale, H = (size.h * MM) / scale; let out;
      if (app.is3D()) out = { kind: 'png', src: app.shot3D(T, W, H, o.font) }; else { const svg = forQt(app.shot2D(T, W, H, o.font), o.font, T.bg); out = o.quality === 'auto' ? { kind: 'svg', src: url(svg), data: b64(svg) } : { kind: 'png', src: await raster(svg, W, H, Math.min(9000 / Math.max(W, H), (+o.quality / 96) * scale)) }; }
      if (me !== turn || host.hidden) return null; if (out.kind === 'png') out.data = out.src.split(',')[1]; pic = out; paper(); return out;
    }
    async function send(where) {
      clearTimeout(timer); let out; try { out = await make(); } catch (e) { console.error(e); return app.toast('No se ha podido preparar el gráfico: ' + e.message); } if (!out) return app.toast('El recuadro es demasiado pequeño para el gráfico.');
      const { T, r } = measure(), q = item(), [page, turned] = o.target.split(':');
      const spec = { size: [o.w, o.h], fill: fill(), frame: o.frame ? { color: o.line, width: o.width } : null, radius: o.radius, picture: Object.assign({ kind: out.kind }, r.pic), texts: ['title', 'sub', 'foot'].filter(k => r[k]).map(k => Object.assign({ role: k, text: texts[k].trim(), font: o.font, pt: PT[k] * o.text, bold: k === 'title', color: k === 'title' ? T.ink : T.mute }, r[k])), values: texts, colors: { title: T.ink, sub: T.mute, foot: T.mute }, page: PAGES[o.target] ? { size: page, landscape: turned === 'h' } : null, layout: o.target.startsWith('layout:') ? o.target.slice(7) : null, update: q ? q.id : null, map: !!(PAGES[o.target] && o.map), options: { fill: o.fill, color: o.color, frame: o.frame, line: o.line, width: o.width, radius: o.radius, pad: o.pad, font: o.font, text: o.text, quality: o.quality } };
      remember(); if (where === 'pdf') app.qgis().savePdf(JSON.stringify(spec), out.data); else { app.qgis().compose(JSON.stringify(spec), out.data); close(); }
    }
    addEventListener('keydown', e => { if (e.key === 'Escape' && !host.hidden) { e.stopPropagation(); close(); } }); addEventListener('resize', () => { if (!host.hidden) paper(); });
    return { open, close, want: n => { wanted = n; }, get state() { return { open: !host.hidden, o, texts, ready: !!pic }; }, set(k, v) { if (k === 'target') return aim(v); if (k in texts) texts[k] = v; else o[k] = v; if (k === 'w' || k === 'h') sizeTouched = true; form(); change(); }, send, forQt, look };
  };
})();
