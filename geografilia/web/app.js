/* Application shell: state, controls, linking with QGIS and exports. */
(function () {
  const $ = id => document.getElementById(id), F = Fmt, EMBED = window.GEOGRAFILIA_EMBED;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ds = null, incoming = null, qgis = null, chart = null, gl = null, cleanup = null, polys = null, polyState = 'none', view = null, sel = new Set(), rendered = null, note = '', waiting = null;
  const S = Object.assign({ chart: 'enjambre', scope: 'todo', theme: 'noche', ramp: 'brasa', layout: 'mapa', f: {}, o: {}, title: {} }, EMBED ? EMBED.state : null);
  if (!EMBED) try { const p = JSON.parse(localStorage.getItem('geografilia')); if (p) { S.theme = p.theme; S.ramp = p.ramp; } } catch (e) { /* first run */ }
  let T = Theme.make(S.theme, S.ramp);
  const def = () => Charts.find(d => d.id === S.chart);

  /* ---- defaults ---- */
  function available(d) { if (!ds) return true; if (d.needs === 'polygon' && ds.geom !== 'polygon') return false; if (d.needs === 'geometry' && !ds.x) return false; return d.slots.every(s => s.optional || candidates(s).length >= (s.min || 1)); }
  const candidates = s => ds.fields(s.type, s.shape).filter(c => !s.only || c.type === s.only);
  function setup(d) {
    const f = S.f[d.id] || (S.f[d.id] = {}), o = S.o[d.id] || (S.o[d.id] = {});
    for (const q of d.opts) if (!(q.key in o)) o[q.key] = q.def;
    for (const s of d.slots) {
      if (s.key in f) continue; let list = candidates(s);
      if (s.multi) { const fine = list.filter(c => !c.id && c.key[0] !== '@' && c.distinct > 1), rich = fine.filter(c => c.type !== 'cat' || (c.filled >= 0.5 && c.main <= 0.95)), good = rich.length >= s.min ? rich : fine, keep = (s.type === 'cat' ? good.filter(c => c.type === 'cat' && c.distinct <= 40).sort((a, b) => a.distinct - b.distinct) : good); f[s.key] = (keep.length >= s.min ? keep : list).slice(0, s.take).map(c => c.key); continue; }
      const skip = (s.skip || []).map(k => f[k]); list = list.filter(c => !skip.includes(c.key)); if (s.key === 'medida') list = list.filter(c => c.additive); let pick = list[0]; if (s.key === 'color' && pick && pick.type === 'cat' && pick.filled < 0.3) pick = null;
      if (s.type === 'cat' && pick && (s.optional ? pick.distinct > 60 : false)) pick = null; if (s.type === 'cat' && s.skip && pick && pick.distinct > 60) pick = list.find(c => c.distinct <= 60) || pick;
      if (s.type === 'num' && s.optional && pick && (pick.id || (pick.time && !s.shape))) pick = null;
      f[s.key] = (!s.optional || s.auto) && pick ? pick.key : null;
    }
    return { f, o };
  }

  /* ---- rows in use ---- */
  function rows() {
    const all = Array.from({ length: ds.n }, (_, i) => i);
    if (S.scope === 'seleccion') return all.filter(i => sel.has(i));
    if (S.scope === 'vista' && view && ds.x) return all.filter(i => ds.x[i] >= view[0] && ds.x[i] <= view[2] && ds.y[i] >= view[1] && ds.y[i] <= view[3]);
    return all;
  }
  let nameKey = null;
  function findName() { const t = ds.order.map(k => ds.cols[k]).filter(c => c.type === 'cat' && c.distinct > 1); const named = t.find(c => /^(nom|name|nombre|municip|title|titulo|rotulo|label)/i.test(c.key)) || t.sort((a, b) => b.distinct - a.distinct)[0]; nameKey = named && named.distinct > ds.n * 0.3 ? named.key : null; }
  const text = (k, i) => { const c = ds.cols[k]; if (c.type === 'cat') return c.codes[i] < 0 ? Data.NONE : c.dict[c.codes[i]]; const v = c.data[i]; return v !== v ? Data.NONE : c.type === 'date' ? F.day(v) : c.show(v); };
  const name = i => (nameKey ? text(nameKey, i) : `Entidad ${ds.fids[i]}`);

  /* ---- drawing ---- */
  const autoTitle = (d, f) => { const t = rawTitle(d, f); return t[0].toUpperCase() + t.slice(1); };
  function rawTitle(d, f) {
    const L = k => ds.cols[k] && ds.cols[k].label.replace(/_/g, ' ').replace(/\banyo\b/i, 'año'), layer = ds.name.replace(/_/g, ' ').trim() || ds.name, low = s => (s && s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s), m = f.medida ? L(f.medida) : layer;
    switch (d.id) {
      case 'enjambre': return layer; case 'relieve': return `${L(f.altura)} en ${low(layer)}`; case 'torres': return f.medida ? `${m} en ${low(layer)}` : `Densidad de ${low(layer)}`;
      case 'cordillera': case 'lluvia': case 'colmena': return L(f.valor) + (f.grupo ? ` por ${low(L(f.grupo))}` : '');
      case 'constelacion': case 'panal': return `${L(f.x)} frente a ${low(L(f.y))}`; case 'telar': return `${f.ejes.length} variables, un solo tejido`; case 'correlacion': return 'Qué se mueve con qué';
      case 'acordes': return `De ${low(L(f.de))} a ${low(L(f.a))}`; case 'caudal': return f.pasos.map(L).join(' → '); case 'girasol': case 'mosaico': return `${m} por ${new Intl.ListFormat('es').format(f.niveles.map(k => low(L(k))))}`;
      case 'calendario': return `${m}, día a día`; case 'rio': case 'carrera': return `${m} por ${low(L(f.grupo))} en el tiempo`; default: return `${m} por ${low(L(f.grupo))}`;
    }
  }
  function context(d, frozen) {
    const { f, o } = setup(d), idx = rows(), host = d.gl ? $('scene') : $('chart');
    return { ds, idx, f, o, T, W: host.clientWidth, H: host.clientHeight, sel: S.scope === 'seleccion' ? new Set() : sel, still: frozen || still || calm, name, text, select };
  }
  function stop() { if (cleanup) { cleanup(); cleanup = null; } if (gl) { gl.dispose(); gl = null; } $('gltip').hidden = true; }
  const say = (title, msg) => { $('empty').innerHTML = `<b>${F.esc(title)}</b><span>${F.esc(msg)}</span>`; $('empty').hidden = false; };

  /* A chart that fails must never take the rest of the session with it. */
  function toLayout(name) { waiting = null; sheet.want(name); qgis.listLayouts(); }
  function draw() {
    try { paintChart(); if (rendered && waiting) toLayout(waiting); } catch (e) {
      console.error(e); try { wipe('Este gráfico no se ha podido dibujar', 'Prueba con otros campos. El detalle está en el registro de mensajes de QGIS, pestaña Geografilia.'); } catch (again) { chart = gl = null; }
    }
  }
  function paintChart() {
    if (!ds || !$('picker').hidden) return; const d = def(), { f } = setup(d); stop(); $('empty').hidden = true; $('foot').textContent = ''; $('legend').textContent = ''; note = ''; $('layouts').hidden = d.id !== 'enjambre';
    document.body.classList.toggle('gl', !!d.gl); $('scene').hidden = !d.gl; $('chart').hidden = !!d.gl; $('sub').textContent = '';
    const lack = !available(d) ? (d.needs === 'polygon' ? 'Relieve necesita una capa de polígonos. Con puntos o líneas prueba Torres.' : d.needs === 'geometry' ? 'Esta tabla no tiene geometría.' : `Esta capa no tiene campos para «${d.slots.find(s => !s.optional && candidates(s).length < (s.min || 1)).label}».`) : null;
    if (lack) { $('title').textContent = d.name; return wipe(d.name, lack); }
    if (d.slots.some(s => !s.optional && (s.multi ? f[s.key].length < s.min : !f[s.key]))) return wipe(d.name, 'Elige los campos en el panel de la izquierda.');
    $('title').textContent = S.title[d.id] || autoTitle(d, f); const c = context(d); subtitle(c);
    if (!c.idx.length) return wipe('Nada que dibujar', S.scope === 'seleccion' ? 'Selecciona entidades en el mapa de QGIS y aparecerán aquí.' : 'No hay entidades en la vista actual del mapa.');
    if (d.gl) {
      if (chart) { chart.dispose(); chart = null; }
      if (d.id === 'relieve') { if (polyState === 'none') { polyState = 'loading'; polys = []; qgis.loadPolygons(); } if (polyState === 'loading') { $('busy').hidden = false; return; } }
      const shaped = d.id === 'enjambre' && (ds.geom === 'line' || ds.geom === 'polygon'); if (shaped && polyState === 'none') { polyState = 'loading'; polys = []; qgis.loadPolygons(); }
      try { gl = d.scene($('scene'), c, polyState === 'ready' ? polys : null); } catch (e) { console.error(e); gl = null; return wipe('El 3D no está disponible', 'La tarjeta gráfica o su controlador no permiten WebGL en QGIS. Reinicia QGIS; si continúa, los gráficos 2D funcionan igual.'); } if (gl.error) { const m = gl.error; gl = null; return wipe('Nada que dibujar', m); }
      if (gl.go) { let miss = gl.go(S.layout); if (miss) { S.layout = 'mapa'; if (gl.go('mapa')) gl.go('espiral'); } layoutBar(); }
      glLegend(gl.legend, c); $('foot').textContent = gl.go ? 'Mayús + arrastrar selecciona en el mapa. Rueda para acercar.' : 'Arrastra para girar, rueda para acercar, Mayús + arrastrar para seleccionar en el mapa.'; rendered = d; return;
    }
    let out = d.render(c); if (out.error) return wipe('Nada que dibujar', out.error); if (!out.option) out = { option: out };
    if (chart && !(rendered && rendered.morph && rendered.morph === d.morph)) { chart.clear(); chart.dispose(); chart = null; }
    if (!chart) { chart = echarts.init($('chart'), null, { renderer: 'canvas' }); }
    if (calm) out.option.animation = false; chart.off('click'); chart.off('axisareaselected'); chart.setOption(out.option, true);
    chart.on('click', p => { if (d.id === 'correlacion' && p.data && p.data.pair) { S.f.constelacion = { x: p.data.pair[0], y: p.data.pair[1], color: null, tamano: null }; return go('constelacion'); } const r = p.data && p.data.rows || (p.componentType === 'series' && out.option.series[p.seriesIndex] && out.option.series[p.seriesIndex].rowsAll); if (r) select(r); });
    note = out.note || ''; if (out.after) cleanup = out.after(chart); $('foot').textContent = [out.note, d.id === 'telar' ? 'Arrastra en vertical sobre un eje para seleccionar.' : d.id === 'correlacion' ? '' : 'Pulsa un elemento para seleccionarlo en el mapa.'].filter(Boolean).join(' · '); rendered = d;
  }
  function wipe(t, m) { stop(); if (chart) { chart.dispose(); chart = null; } rendered = null; say(t, m); }
  function subtitle(c) { const parts = [`${F.n(c.idx.length)} ${c.idx.length === 1 ? 'entidad' : 'entidades'}`]; if (S.chart !== 'enjambre') parts.push(ds.name); if (S.scope === 'vista') parts.push('en la vista del mapa'); if (S.scope === 'seleccion') parts.push('seleccionadas'); if (c.f.medida) parts.push(`${Data.AGG[c.o.agg || 'sum'][0].toLowerCase()} de ${ds.cols[c.f.medida].label}`); if (ds.step > 1) parts.push(`muestra: 1 de cada ${ds.step} entidades de ${F.n(ds.total)}`); if (ds.meta.cut) parts.push('solo las primeras 150 000 entidades'); $('sub').textContent = parts.join(' · '); }
  function glLegend(k, c) {
    const L = $('legend'); L.textContent = ''; if (!k || k.type === 'none') return;
    if (k.type === 'ramp') { L.innerHTML = `<span>${F.esc(k.label)}</span><span>${(k.fmt || F.key)(k.lo)}</span><span class="ramp" style="background:linear-gradient(90deg,${T.ramp.join(',')});align-self:center"></span><span>${(k.fmt || F.key)(k.hi)}</span>`; return; }
    for (const [n, h, r] of k.items) { const b = document.createElement('button'); b.innerHTML = `<i style="background:${h}"></i>${F.esc(n)}`; b.title = `Seleccionar ${n} en el mapa`; b.onclick = () => select(r); L.append(b); }
  }
  function layoutBar() {
    const L = $('layouts'); L.textContent = '';
    for (const [k, label] of gl.layouts) { const b = document.createElement('button'); b.textContent = label; b.className = k === S.layout ? 'on' : ''; b.onclick = () => { const miss = gl.go(k); if (miss) return toast(miss); S.layout = k; [...L.children].forEach(x => x.classList.toggle('on', x === b)); }; L.append(b); }
  }

  /* ---- side panel ---- */
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  let schema = null;
  /* Choosing the fields to read: first thing for a new layer, and later from the side panel. */
  function pick() {
    const P = $('picker'), chosen = new Set(schema.chosen.length ? schema.chosen : schema.fields.map(c => c.key)), KIND = { num: 'número', cat: 'texto', date: 'fecha' };
    const close = () => { P.hidden = true; document.body.classList.remove('picking'); }, list = el('div', { className: 'list' }), count = el('span'), go = el('button', { className: 'main', type: 'submit', textContent: 'Crear gráficos' });
    const boxes = schema.fields.map(c => { const b = el('input', { type: 'checkbox', checked: chosen.has(c.key), onchange: tally }), row = el('label', { title: `${c.key} · ${c.native}` }, b, el('span', { textContent: c.label }), el('small', { textContent: KIND[c.type] })); list.append(row); return { c, b, row }; });
    function tally() { const n = boxes.filter(q => q.b.checked).length; count.textContent = `${n} de ${boxes.length} campos`; go.disabled = !n; }
    const all = on => { boxes.forEach(q => { if (!q.row.hidden) q.b.checked = on; }); tally(); };
    const find = el('input', { type: 'search', placeholder: 'Buscar campo', oninput() { const t = find.value.toLowerCase(); boxes.forEach(q => { q.row.hidden = !(q.c.label + ' ' + q.c.key).toLowerCase().includes(t); }); } }); find.ariaLabel = 'Buscar campo';
    const foot = el('div', { className: 'go' }, go, count); if (ds && ds.id === schema.id) foot.append(el('button', { type: 'button', textContent: 'Cancelar', onclick: close }));
    P.textContent = ''; P.append(el('h2', { textContent: '¿Con qué campos trabajamos?' }), el('p', { className: 'src', textContent: `${schema.name} · ${schema.source}${schema.n >= 0 ? ` · ${F.n(schema.n)} entidades` : ''}` }), el('div', { className: 'tools' }, find, el('button', { type: 'button', textContent: 'Todos', onclick: () => all(true) }), el('button', { type: 'button', textContent: 'Ninguno', onclick: () => all(false) })), list, foot);
    P.onsubmit = e => { e.preventDefault(); schema.chosen = boxes.filter(q => q.b.checked).map(q => q.c.key); close(); read(); }; tally(); $('busy').hidden = true; $('empty').hidden = true; $('gltip').hidden = true; P.hidden = false; document.body.classList.add('picking');
  }
  function read() { stop(); $('busy').hidden = false; qgis.read(JSON.stringify(schema.chosen)); }
  let later; const soon = () => { clearTimeout(later); later = setTimeout(draw, 130); };
  function panel() {
    const P = $('controls'), d = def(); P.textContent = ''; P.append(el('h2', { textContent: d.name }), el('p', { className: 'about', textContent: d.about })); if (ds && schema && !EMBED) P.append(el('button', { id: 'fields', title: 'Elegir los campos que se leen de la capa', onclick: pick }, 'Campos de la capa', el('span', { textContent: `${schema.chosen.length} de ${schema.fields.length}` }))); if (!ds || !available(d)) return look(P);
    const { f, o } = setup(d);
    d.slots.forEach(s => {
      const list = candidates(s), id = 's-' + s.key;
      if (s.multi) {
        const row = el('div', { className: 'f-row' }, el('div', { className: 'lab', textContent: s.label })), box = el('div', { className: 'picked' });
        f[s.key].forEach((k, i) => { const up = el('button', { textContent: '↑', title: 'Subir', disabled: !i, onclick() { const a = f[s.key]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; panel(); soon(); } }), no = el('button', { textContent: '✕', title: 'Quitar', disabled: f[s.key].length <= s.min, onclick() { f[s.key].splice(i, 1); panel(); soon(); } }); box.append(el('div', {}, el('span', { textContent: ds.cols[k].label, title: ds.cols[k].label }), up, no)); }); row.append(box);
        const rest = list.filter(c => !f[s.key].includes(c.key)); if (rest.length && f[s.key].length < s.max) { const q = el('select', { onchange() { f[s.key].push(q.value); panel(); soon(); } }, el('option', { textContent: 'Añadir…', value: '' }), ...rest.map(c => el('option', { value: c.key, textContent: c.label }))); q.ariaLabel = 'Añadir a ' + s.label; row.append(q); } P.append(row); return;
      }
      const none = s.key === 'medida' || s.key === 'tamano' ? (s.key === 'tamano' ? 'Igual para todas' : 'Número de entidades') : 'Ninguno', q = el('select', { id, onchange() { f[s.key] = q.value || null; if (s.key === 'medida' && 'agg' in o && f.medida) { const add = ds.cols[f.medida].additive; if (!add && o.agg === 'sum') o.agg = 'mean'; else if (add && o.agg === 'mean') o.agg = 'sum'; } panel(); soon(); } }, ...(s.optional ? [el('option', { value: '', textContent: none })] : []), ...list.map(c => el('option', { value: c.key, textContent: c.label }))); q.value = f[s.key] || ''; P.append(el('div', { className: 'f-row' }, el('label', { htmlFor: id, textContent: s.label }), q));
    });
    if (d.opts.length) P.append(el('hr'));
    d.opts.forEach(q => {
      if (q.needs && !f[q.needs]) return; const id = 'o-' + q.key;
      if (q.type === 'toggle') { P.append(el('label', { className: 'toggle' }, el('span', { textContent: q.label }), el('input', { type: 'checkbox', checked: o[q.key], onchange(e) { o[q.key] = e.target.checked; if (q.key === 'girar' && gl) gl.spin(o.girar); else soon(); } }))); return; }
      if (q.type === 'select') { const e = el('select', { id, onchange() { o[q.key] = e.value; soon(); } }, ...q.choices.map(c => el('option', { value: c[0], textContent: c[1] }))); e.value = o[q.key]; P.append(el('div', { className: 'f-row' }, el('label', { htmlFor: id, textContent: q.label }), e)); return; }
      const out = el('output', { textContent: F.n(o[q.key]) }), pc = v => `${((v - q.min) / (q.max - q.min)) * 100}%`, r = el('input', { id, type: 'range', min: q.min, max: q.max, step: q.step, value: o[q.key], oninput() { o[q.key] = +r.value; out.textContent = F.n(o[q.key]); r.style.setProperty('--p', pc(+r.value)); soon(); } }); r.style.setProperty('--p', pc(o[q.key])); P.append(el('div', { className: 'f-row' }, el('label', { htmlFor: id }, q.label, out), r));
    });
    look(P);
  }
  function look(P) {
    P.append(el('hr'), el('div', { className: 'lab f-row', textContent: 'Ambiente' }));
    const th = el('div', { className: 'themes' }), ra = el('div', { className: 'ramps' }), css = (e, b) => { e.style.background = b; return e; };
    for (const [k, t] of Object.entries(Theme.themes)) th.append(el('button', { className: S.theme === k ? 'on' : '', onclick() { S.theme = k; paint(); } }, css(el('i'), `linear-gradient(90deg,${t.bg} 50%,${t.raise} 50%)`), t.label));
    for (const [k, r] of Object.entries(Theme.ramps)) ra.append(el('button', { className: S.ramp === k ? 'on' : '', onclick() { S.ramp = k; paint(); } }, css(el('i'), `linear-gradient(90deg,${r.stops.join(',')})`), r.label)); P.append(th, ra);
  }
  function paint() {
    T = Theme.make(S.theme, S.ramp); const s = document.documentElement.style; for (const k of ['bg', 'panel', 'raise', 'ink', 'mute', 'line', 'accent']) s.setProperty('--' + k, T[k]);
    const [r, g, b] = Theme.hex(T.accent); s.setProperty('--on', r * 0.3 + g * 0.59 + b * 0.11 > 140 ? '#14100c' : '#ffffff'); s.colorScheme = T.dark ? 'dark' : 'light'; try { localStorage.setItem('geografilia', JSON.stringify({ theme: S.theme, ramp: S.ramp })); } catch (e) { /* storage disabled */ } panel(); draw();
  }
  function strip() {
    const N = $('strip'); N.textContent = ''; const groups = [...new Set(Charts.map(d => d.group))];
    for (const g of groups) { const p = el('p'); for (const d of Charts.filter(x => x.group === g)) { const b = el('button', { title: d.about, onclick: () => go(d.id) }); b.dataset.id = d.id; b.innerHTML = `<svg viewBox="0 0 42 30" aria-hidden="true">${d.icon}</svg>${d.name}`; p.append(b); } N.append(el('div', {}, el('h3', { textContent: g }), p)); } mark();
    N.addEventListener('wheel', e => { if (!e.deltaX) { N.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  }
  function mark() { document.querySelectorAll('#strip button').forEach(b => { const on = b.dataset.id === S.chart; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.classList.toggle('off', !available(Charts.find(d => d.id === b.dataset.id))); if (on) { const N = $('strip'), q = b.offsetLeft; if (q < N.scrollLeft || q + 90 > N.scrollLeft + N.clientWidth) N.scrollLeft = q - 120; } }); }
  function go(id) { S.chart = id; mark(); panel(); draw(); }

  /* ---- linking ---- */
  function select(list) { if (EMBED) { if (S.scope === 'todo') { sel = new Set(list); afterSelection(); } return; } qgis.select(JSON.stringify(Array.from(list, i => ds.fids[i]))); }
  function afterSelection() {
    $('chip').hidden = !sel.size || !!EMBED; $('chipText').textContent = `${F.n(sel.size)} ${sel.size === 1 ? 'seleccionada' : 'seleccionadas'}`;
    if (S.scope === 'seleccion') return soon(); const d = def(); if (!d.usesSel) return; if (gl) return gl.select(sel);
    if (d.id === 'telar') return; if (chart) { const c = context(d); let out = d.render(c); out = out.option || out; if (!out.error) { out.animationDuration = 0; out.animationDurationUpdate = 0; chart.setOption(out, true); } }
  }
  function scope(v) { S.scope = v; document.querySelectorAll('#scope button').forEach(b => { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', b.dataset.v === v); }); draw(); }
  let toastT; function toast(m) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 4200); }

  /* ---- exports ---- */
  function wrap(g, s, w) { const out = []; let l = ''; for (const q of s.split(' ')) { if (l && g.measureText(l + ' ' + q).width > w) { out.push(l); l = q; } else l = l ? l + ' ' + q : q; } out.push(l); return out; }
  function legendItems(k) { return k && k.type === 'cats' ? k.items : []; }
  function png() {
    const k = 3, d = def(), host = d.gl ? $('scene') : $('chart'), W = host.clientWidth, H = host.clientHeight, body = gl ? gl.snapshot(k) : chart.renderToCanvas({ pixelRatio: k, backgroundColor: T.bg });
    const c = document.createElement('canvas'), g = c.getContext('2d'), pad = 36, side = d.gl ? 0 : pad; c.width = (W + side * 2) * k; g.font = '750 30px Archivo'; g.fontStretch = 'expanded'; const lines = wrap(g, $('title').textContent, W + side * 2 - pad * 2), top = pad + lines.length * 35 + 30, key = gl && gl.legend && gl.legend.type !== 'none' ? 28 : 0; c.height = (d.gl ? H + 12 : top + key + H + 44) * k; g.scale(k, k);
    g.fillStyle = T.bg; g.fillRect(0, 0, c.width, c.height); if (d.gl) g.drawImage(body, 0, 0, W, H); g.fillStyle = T.ink; g.font = '750 30px Archivo'; g.fontStretch = 'expanded'; g.textBaseline = 'top'; lines.forEach((l, i) => g.fillText(l, pad, pad - 6 + i * 35)); g.fontStretch = 'normal'; g.font = '400 14px Archivo'; g.fillStyle = T.mute; g.fillText($('sub').textContent, pad, pad + lines.length * 35);
    if (key) { let x = pad; const y = top + 6; g.font = '500 12.5px Archivo'; if (gl.legend.type === 'ramp') { const t = `${gl.legend.label}   ${(gl.legend.fmt || F.key)(gl.legend.lo)} `; g.fillText(t, x, y); x += g.measureText(t).width + 4; const q = g.createLinearGradient(x, 0, x + 160, 0); T.ramp.forEach((h, i) => q.addColorStop(i / (T.ramp.length - 1), h)); g.fillStyle = q; g.fillRect(x, y + 3, 160, 7); g.fillStyle = T.mute; g.fillText((gl.legend.fmt || F.key)(gl.legend.hi), x + 168, y); } else for (const [n, h] of legendItems(gl.legend)) { g.fillStyle = h; g.beginPath(); g.arc(x + 5, y + 7, 4.5, 0, 7); g.fill(); g.fillStyle = T.mute; g.fillText(n, x + 15, y); x += g.measureText(n).width + 32; } }
    if (!d.gl) g.drawImage(body, side, top, W, H); return c.toDataURL('image/png').split(',')[1];
  }
  function svg() {
    const d = def(), W = $('chart').clientWidth, H = $('chart').clientHeight, e = echarts.init(null, null, { renderer: 'svg', ssr: true, width: W, height: H }); let o = d.render(context(d, true)); o = o.option || o; o.animation = false; e.setOption(o); const inner = e.renderToSVGString(); e.dispose();
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W + 72}" height="${H + 124}" viewBox="0 0 ${W + 72} ${H + 124}"><rect width="100%" height="100%" fill="${T.bg}"/><text x="36" y="56" font-family="Archivo, Segoe UI, sans-serif" font-size="29" font-weight="700" fill="${T.ink}">${F.esc($('title').textContent)}</text><text x="36" y="79" font-family="Archivo, Segoe UI, sans-serif" font-size="14" fill="${T.mute}">${F.esc($('sub').textContent)}</text><g transform="translate(36 96)">${inner.replace(/^<svg/, '<svg overflow="visible"')}</g></svg>`;
  }
  async function html() {
    // Only the columns in use travel with the file; the rest of the layer stays home.
    const d = def(), { f } = setup(d), used = new Set(Object.values(f).flat().filter(Boolean)); if (nameKey) used.add(nameKey);
    const read = async u => (await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('GET', u); x.onload = () => ok(x.responseText); x.onerror = () => no(new Error(u)); x.send(); }));
    const blob = await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('GET', 'lib/archivo.woff2'); x.responseType = 'arraybuffer'; x.onload = () => ok(x.response); x.onerror = () => no(new Error('font')); x.send(); }); let bin = ''; new Uint8Array(blob).forEach(b => { bin += String.fromCharCode(b); });
    const js = s => JSON.stringify(s).replace(/</g, '\\u003c'), state = { chart: S.chart, scope: 'todo', theme: S.theme, ramp: S.ramp, layout: S.layout, f: { [d.id]: f }, o: { [d.id]: S.o[d.id] }, title: { [d.id]: $('title').textContent } }, keepRows = S.scope === 'todo' ? null : Array.from(rows());
    const data = { state, keep: keepRows, meta: ds.meta, cols: ds.raw.filter(r => used.has(r.key)), polys: d.id === 'relieve' || (d.id === 'enjambre' && polyState === 'ready') ? polys : null };
    let page = await read('index.html'); const css = (await read('app.css')).replace('lib/archivo.woff2', 'data:font/woff2;base64,' + btoa(bin)); page = page.replace('<link rel="stylesheet" href="app.css">', () => `<style>${css}</style>`).replace(/<script src="qrc:[^>]*><\/script>/, () => `<script>window.GEOGRAFILIA_EMBED=${js(data)}</script>`).replace(/<title>.*<\/title>/, () => `<title>${F.esc($('title').textContent)}</title>`);
    for (const m of [...page.matchAll(/<script src="([^"]+)"><\/script>/g)]) { const code = (await read(m[1])).replace(/<\/script/gi, '<\\/script'); page = page.replace(m[0], () => `<script>${code}</script>`); } return page;
  }
  async function exportAs(kind) {
    $('export').open = false; if (kind === 'print') return rendered ? qgis.listLayouts() : toast('Primero dibuja un gráfico.'); if (!rendered) return toast('Primero dibuja un gráfico.'); if (kind === 'svg' && def().gl) return toast('Las escenas 3D no son vectoriales. Exporta PNG o página interactiva.');
    const file = $('title').textContent.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'grafico';
    try { qgis.save(kind, file, kind === 'png' ? png() : kind === 'svg' ? svg() : await html()); } catch (e) { console.error(e); toast('No se ha podido exportar: ' + e.message); }
  }

  /* ---- print sheet ---- */
  function shot2D(theme, W, H, font) {
    const d = def(), at = h => { let q = d.render(Object.assign(context(d, true), { T: theme, W, H: h, sel: new Set() })); return q.option || q; }; let q = at(H), top = 0, key = '';
    if (q.legend) { // On paper there is no paging: every category is listed, in as many rows as needed.
      const of = n => (q.series.find(z => z.name === n) || {}).color, r = keyRows(document.createElement('canvas').getContext('2d'), q.legend.data.map(n => [n, of(n)]), W, font), used = r.rows * 18 + 4; top = Math.max(0, used - 24); q = at(H - top); delete q.legend;
      key = r.at.map(([n, h, x, y]) => `<circle cx="${x + 4.5}" cy="${y + 8}" r="4.5" fill="${h}"/><text x="${x + 14}" y="${y + 12.2}" font-size="12" fill="${theme.mute}">${F.esc(n)}</text>`).join('');
    }
    q.animation = false; for (const z of q.series) if (z.type === 'treemap') { z.breadcrumb = { show: false }; z.bottom = 0; }
    const e = echarts.init(null, null, { renderer: 'svg', ssr: true, width: W, height: H - top }); e.setOption(q); const inner = e.renderToSVGString().replace(/^<svg[^>]*>|<\/svg>$/g, ''); e.dispose();
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${key}<g transform="translate(0 ${top})">${inner}</g></svg>`;
  }
  /* Legend entries flowing in rows of the given width. */
  function keyRows(g, items, W, font) { g.font = `12px "${font}"`; let x = 0, row = 0; const at = items.map(([n, h]) => { const w = g.measureText(n).width + 14; if (x && x + w > W) { x = 0; row++; } const p = [n, h, x, row * 18]; x += w + 16; return p; }); return { at, rows: row + 1 }; }
  let still = false, held = null;
  const aimAt = (g, k) => { const { controls, camera } = g.stage, v = held.cam.clone().sub(held.aim).multiplyScalar(k).add(held.aim); controls.autoRotate = false; camera.position.copy(v); controls.target.copy(held.aim); controls.update(); g.stage.dirty = true; };
  /* The scene is built again off screen, at paper size and from the same point of view. The visible one waits until resume(). */
  function shot3D(theme, W, H, font) {
    const d = def(), box = el('div'); if (gl) held = { cam: gl.stage.camera.position.clone(), aim: gl.stage.controls.target.clone(), wide: gl.stage.W / gl.stage.H }; stop();
    Object.assign(box.style, { position: 'fixed', left: '-20000px', top: 0, width: W + 'px', height: H + 'px', fontFamily: `"${font}"` }); for (const k of ['ink', 'mute', 'bg']) box.style.setProperty('--' + k, theme[k]); document.body.append(box);
    try {
      const g = d.scene(box, Object.assign(context(d, true), { T: theme, W, H, sel: new Set() }), polyState === 'ready' ? polys : null); if (g.error) throw new Error(g.error); if (g.go) g.go(S.layout); aimAt(g, Math.max(1, held.wide / (W / H)));
      const k = Math.min(3.75, 4096 / Math.max(W, H)), room = g.legend.type === 'cats' ? keyRows(document.createElement('canvas').getContext('2d'), g.legend.items, W, font).rows * 18 + 6 : g.legend.type === 'ramp' ? 24 : 0; g.stage.frameContent(theme.bg, room, g.snapshot); const im = g.snapshot(k), x = im.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0); drawKey(x, g.legend, theme, 0, 2, W, font); g.dispose(); return im.toDataURL('image/png');
    } finally { box.remove(); }
  }
  function resume() { if (!held) return; if (!gl) { still = true; try { draw(); } finally { still = false; } if (gl) { aimAt(gl, 1); gl.spin(setup(def()).o.girar); } } held = null; }
  /* Legend painted on a canvas, wrapping inside the given width. */
  function drawKey(g, k, theme, x0, y0, W, font) {
    if (!k || k.type === 'none') return; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `12px "${font}"`; let x = x0; const y = y0 + 8;
    if (k.type === 'ramp') { const f = k.fmt || F.key, a = `${k.label}   ${f(k.lo)}`; g.fillStyle = theme.mute; g.fillText(a, x, y); x += g.measureText(a).width + 8; const q = g.createLinearGradient(x, 0, x + 130, 0); theme.ramp.forEach((h, i) => q.addColorStop(i / (theme.ramp.length - 1), h)); g.fillStyle = q; g.fillRect(x, y - 3.5, 130, 7); g.fillStyle = theme.mute; g.fillText(f(k.hi), x + 138, y); return; }
    for (const [n, h, dx, dy] of keyRows(g, k.items, W, font).at) { g.fillStyle = h; g.beginPath(); g.arc(x0 + dx + 4.5, y + dy, 4.5, 0, 7); g.fill(); g.fillStyle = theme.mute; g.fillText(n, x0 + dx + 14, y + dy); }
  }
  const sheet = PrintSheet({ el, toast, resume, shot2D, shot3D, is3D: () => !!def().gl, drawn: () => !!rendered, ramp: () => S.ramp, qgis: () => qgis, texts: () => ({ title: $('title').textContent, sub: $('sub').textContent, foot: note }) });

  /* ---- wiring ---- */
  let lastId = null;
  /* Same layer read again: keep what the user had chosen, minus the fields that are gone. */
  function sanitize() {
    for (const f of Object.values(S.f)) for (const k of Object.keys(f)) { if (Array.isArray(f[k])) { const kept = f[k].filter(q => ds.cols[q]); if (kept.length < f[k].length) delete f[k]; } else if (f[k] && !ds.cols[f[k]]) delete f[k]; }
  }
  function useDataset(d) { ds = d; sel = new Set(); polys = EMBED ? EMBED.polys : null; polyState = polys ? 'ready' : 'none'; if (!EMBED) { if (d.id === lastId) sanitize(); else { S.f = {}; S.title = {}; } } lastId = d.id; findName(); $('busy').hidden = true; if (!available(def())) S.chart = Charts.find(available).id; if (S.layout === 'mapa' && !ds.x) S.layout = 'espiral'; mark(); panel(); draw(); }
  function start(q) {
    qgis = q;
    q.layersChanged.connect(s => {
      const { layers, active } = JSON.parse(s), L = $('layer'), cur = ds && ds.id; L.textContent = ''; for (const l of layers) L.append(el('option', { value: l.id, textContent: l.name }));
      if (!layers.length) { ds = null; $('busy').hidden = true; $('title').textContent = 'Geografilia'; $('sub').textContent = ''; L.append(el('option', { textContent: 'Sin capas' })); return wipe('Añade una capa vectorial', 'En cuanto haya una capa con datos en el proyecto, aparecerá aquí convertida en gráfico.'); }
      if (cur && layers.some(l => l.id === cur)) { L.value = cur; return; } L.value = layers.some(l => l.id === active) ? active : layers[0].id; load(L.value);
    });
    q.fieldsReady.connect(s => { schema = JSON.parse(s); if (!schema.fields.length) { ds = null; $('busy').hidden = true; panel(); return wipe('Sin campos que dibujar', 'Esta capa no tiene campos numéricos, de texto ni de fecha.'); } if (schema.chosen.length) read(); else pick(); });
    q.layerEdited.connect(() => { if (ds && $('picker').hidden) load(ds.id); });
    q.datasetStarted.connect(s => { incoming = new Data.Dataset(JSON.parse(s)); }); q.columnReady.connect(s => incoming.add(JSON.parse(s))); q.datasetReady.connect(() => { const d = incoming; incoming = null; if (d.n) useDataset(d); else { ds = null; $('busy').hidden = true; wipe('Capa vacía', 'Esta capa no tiene entidades.'); } });
    q.layoutsReady.connect(s => sheet.open(JSON.parse(s))); q.composeIn.connect(n => { if (rendered) return toLayout(n); waiting = n; setTimeout(() => { if (waiting) toast('Dibuja un gráfico y se abrirá la hoja de impresión.'); }, 2500); });
    q.polygonsReady.connect((s, end) => { polys = (polys || []).concat(JSON.parse(s)); if (end) { polyState = 'ready'; $('busy').hidden = true; if (S.chart === 'relieve') draw(); else if (gl && gl.shapes) gl.shapes(polys); } });
    q.selectionChanged.connect(s => { if (!ds) return; sel = new Set(JSON.parse(s).map(f => ds.rowOf.get(f)).filter(i => i !== undefined)); afterSelection(); });
    q.extentChanged.connect(s => { view = JSON.parse(s); if (S.scope === 'vista') soon(); }); q.problem.connect(m => { $('busy').hidden = true; toast(m); }); q.ready();
  }
  function load(id) { sheet.close(); stop(); $('picker').hidden = true; document.body.classList.remove('picking'); $('busy').hidden = false; $('empty').hidden = true; qgis.load(id); }
  $('layer').onchange = e => load(e.target.value); $('reload').onclick = () => ds && load(ds.id); $('scope').onclick = e => e.target.dataset.v && scope(e.target.dataset.v); $('clear').onclick = () => select([]); $('zoom').onclick = () => qgis.zoomToSelection();
  $('export').onclick = e => { const b = e.target.closest('[data-x]'); if (b) exportAs(b.dataset.x); }; document.addEventListener('pointerdown', e => { if (!$('export').contains(e.target)) $('export').open = false; });
  $('title').oninput = () => { S.title[S.chart] = $('title').textContent.trim(); }; $('title').onblur = () => { if (ds && !$('title').textContent.trim()) { delete S.title[S.chart]; $('title').textContent = autoTitle(def(), setup(def()).f); } }; $('title').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } };
  const clean = on => { document.body.classList.toggle('clean', on); if (on) toast('Pulsa Esc para volver a los controles.'); }; $('show').onclick = () => clean(true); addEventListener('keydown', e => { if (e.key === 'Escape' && !EMBED) clean(false); });
  let size = ''; new ResizeObserver(() => { const box = document.querySelector('main'), s = box.clientWidth + 'x' + box.clientHeight; if (s === size) return; size = s; if (gl) gl.resize(); else soon(); }).observe(document.querySelector('main'));
  window.GeografiliaApp = { sheet, shot: (k, ...a) => (k === '2' ? shot2D(...a) : shot3D(...a)), S, go, scope, png, svg, html, select, layout: k => { S.layout = k; if (gl && gl.go) { const m = gl.go(k); layoutBar(); return m; } }, get state() { return { n: ds && ds.n, sel: sel.size, chart: S.chart, drawn: rendered && rendered.id, empty: $('empty').hidden ? null : $('empty').textContent, busy: !$('busy').hidden, f: S.f[S.chart] }; } };

  document.fonts.load('700 20px Archivo').finally(() => {
    strip(); paint(); scope(S.scope);
    if (EMBED) { document.body.classList.add('clean'); $('title').contentEditable = 'false'; const m = EMBED.meta, d = new Data.Dataset(m); EMBED.cols.forEach(c => d.add(c)); if (EMBED.keep) { const base = rows; const keep = EMBED.keep; rows = () => (S.scope === 'todo' ? keep : base()); } useDataset(d); return; }
    $('busy').hidden = false; if (window.GEOGRAFILIA_DEMO) return start(window.GEOGRAFILIA_DEMO); if (window.qt) new QWebChannel(qt.webChannelTransport, ch => start(ch.objects.qgis)); else { $('busy').hidden = true; say('Ábreme desde QGIS', 'Esta página necesita los datos que le envía el complemento.'); }
  });
})();
