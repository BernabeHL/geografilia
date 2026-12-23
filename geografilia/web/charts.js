/* 2D chart catalogue. Each render(ctx) returns an ECharts option, or {error}, or {option, after}. */
(function () {
  const D = Data, F = Fmt, { alpha, mix } = Theme;
  const agg = { key: 'agg', label: 'Cálculo', type: 'select', def: 'sum', choices: Object.entries(D.AGG).map(([k, v]) => [k, v[0]]), needs: 'medida' };
  const top = (def, max = 60) => ({ key: 'top', label: 'Categorías', type: 'range', min: 3, max, step: 1, def });
  const S = (key, label, type, extra) => Object.assign({ key, label, type }, extra);
  const opt = extra => Object.assign({ optional: true }, extra);

  /* ---- shared pieces ---- */
  const base = c => ({
    backgroundColor: 'transparent',
    textStyle: { fontFamily: 'Archivo, Segoe UI, sans-serif', color: c.T.ink, fontSize: 12 },
    animationDuration: 1100, animationEasing: 'cubicOut', animationDurationUpdate: 700, animationEasingUpdate: 'cubicInOut',
    tooltip: { backgroundColor: c.T.raise, borderWidth: 0, padding: [9, 12], textStyle: { color: c.T.ink, fontSize: 12 }, extraCssText: 'border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.28);max-width:320px;white-space:normal', transitionDuration: 0.12 },
  });
  const axis = (c, extra) => Object.assign({
    axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { color: c.T.line, width: 1 } },
    axisLabel: { color: c.T.mute, fontSize: 11, hideOverlap: true, formatter: v => F.short(v) },
    nameTextStyle: { color: c.T.mute, fontSize: 12 }, nameLocation: 'middle', nameGap: 32,
  }, extra);
  const field = (c, k) => c.ds.cols[c.f[k]];
  const valueLabel = c => (c.f.medida ? `${D.AGG[c.o.agg][0]} de ${field(c, 'medida').label}` : 'Número de entidades');
  const tip = (title, rows) => `<b>${F.esc(title)}</b>` + rows.map(([k, v]) => `<div style="display:flex;justify-content:space-between;gap:18px;opacity:.9"><span>${F.esc(k)}</span><b>${F.esc(v)}</b></div>`).join('');
  const colour = (c, slot) => (slot < 7 ? c.T.cats[slot] : slot === 7 ? c.T.cats[7] : c.T.other);
  const grouped = (c, key, extra) => D.group(c.ds, c.idx, c.f[key], Object.assign({ measure: c.f.medida, agg: c.o.agg, top: c.o.top }, extra));
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const gradH = (T, x0, x1, a = 1) => ({ type: 'linear', x: x0, y: 0, x2: x1, y2: 0, global: true, colorStops: T.ramp.map((h, i) => ({ offset: i / (T.ramp.length - 1), color: alpha(h, a) })) });
  const legend = (c, items) => ({ show: true, top: 0, left: 'center', type: 'scroll', icon: 'circle', itemWidth: 9, itemHeight: 9, itemGap: 16, textStyle: { color: c.T.mute, fontSize: 12 }, pageTextStyle: { color: c.T.mute }, pageIconColor: c.T.mute, inactiveColor: c.T.line, data: items });
  const rampLegend = (c, lo, hi, text, extra) => Object.assign({ type: 'continuous', min: lo, max: hi > lo ? hi : lo + 1, calculable: false, orient: 'horizontal', right: 8, top: 0, itemWidth: 8, itemHeight: 130, inRange: { color: c.T.ramp }, text: [F.key(hi), F.key(lo)], textStyle: { color: c.T.mute, fontSize: 11 }, hoverLink: false, name: text }, extra);

  /* Groups with their sorted numeric values, used by every distribution chart. */
  function distributions(c, max) {
    const v = c.ds.num(c.f.valor), idx = c.idx.filter(i => v[i] === v[i]);
    const list = c.f.grupo ? D.group(c.ds, idx, c.f.grupo, { top: Math.min(c.o.top, max) }) : [{ name: field(c, 'valor').label, slot: 0, rows: Array.from(idx) }];
    for (const g of list) { g.rows.sort((a, b) => v[a] - v[b]); g.vals = Float64Array.from(g.rows, i => v[i]); g.med = D.quantile(g.vals, 0.5); }
    if (c.f.grupo && !c.ds.cat(c.f.grupo).ordered) list.sort((a, b) => (a.k === -2) - (b.k === -2) || b.med - a.med);
    let [lo, hi] = D.extent(v, idx);
    if (c.o.robusto) { const s = Float64Array.from(idx, i => v[i]).sort(); lo = D.quantile(s, 0.005); hi = D.quantile(s, 0.98); if (lo === hi) [lo, hi] = D.extent(v, idx); }
    return { list, v, idx, lo, hi };
  }
  const robusto = { key: 'robusto', label: 'Recortar extremos', type: 'toggle', def: true };

  const strays = n => (n ? `${F.n(n)} ${n === 1 ? 'entidad queda' : 'entidades quedan'} fuera por tener una fecha muy alejada del resto` : '');

  const charts = [];
  const add = d => charts.push(Object.assign({ opts: [] }, d));

  /* ============ DISTRIBUCIÓN ============ */
  add({
    id: 'cordillera', name: 'Cordillera', group: 'Distribución', icon: '<path d="M2 12c6 0 7-7 11-7s5 6 9 6 5-3 8-3 5 4 12 4M2 19c8 0 9-8 13-8s4 5 9 5 6-7 9-7 4 10 9 10M2 26c5 0 7-5 11-5s6-6 10-6 6 11 19 11"/>',
    about: 'Un perfil de montaña por categoría: dónde se acumulan los valores.',
    slots: [S('valor', 'Valor', 'num', { shape: true }), S('grupo', 'Una montaña por', 'cat', opt({ auto: true }))],
    opts: [top(14, 30), { key: 'alto', label: 'Altura', type: 'range', min: 1, max: 5, step: 0.1, def: 2.6 }, { key: 'suave', label: 'Suavizado', type: 'range', min: 0.3, max: 3, step: 0.1, def: 1 }, robusto],
    render(c) {
      const { list, lo, hi } = distributions(c, 30); if (!list.length) return { error: 'No hay valores que mostrar.' };
      const N = 220, pad = (hi - lo) * 0.04, a = lo - pad, b = hi + pad, step = (b - a) / (N - 1);
      let peak = 0;
      const curves = list.map(g => { const d = D.kde(g.vals, a, b, N, D.bandwidth(g.vals) * c.o.suave); for (const y of d) if (y > peak) peak = y; return d; });
      const left = Math.min(190, 24 + Math.max(...list.map(g => Math.min(24, g.name.length))) * 7), T = c.T;
      return {
        ...base(c),
        grid: { left, right: 30, top: Math.min(120, 26 + (c.H / list.length) * c.o.alto * 0.55), bottom: 50 },
        xAxis: axis(c, { type: 'value', min: a, max: b, name: field(c, 'valor').label, splitLine: { show: false }, axisLabel: { color: T.mute, fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: field(c, 'valor').brief } }),
        yAxis: { type: 'category', inverse: true, data: list.map(g => g.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: T.ink, fontSize: 12.5, formatter: s => clip(s, 24), verticalAlign: 'bottom', padding: [0, 6, 0, 0] } },
        tooltip: { ...base(c).tooltip, formatter: p => { const g = list[p.dataIndex]; return tip(g.name, [['Entidades', F.n(g.vals.length)], ['Mediana', field(c, 'valor').show(g.med)], ['Mitad central', `${field(c, 'valor').show(D.quantile(g.vals, 0.25))} – ${field(c, 'valor').show(D.quantile(g.vals, 0.75))}`], ['Máximo', field(c, 'valor').show(g.vals[g.vals.length - 1])]]); } },
        series: [{
          type: 'custom', data: list.map((g, i) => ({ value: [a, i], rows: g.rows })), clip: false,
          renderItem(p, api) {
            const i = p.dataIndex, band = api.size([0, 1])[1], [x0, yc] = api.coord([a, i]), x1 = api.coord([b, i])[0], y0 = yc + band * 0.32, h = band * c.o.alto;
            const line = curves[i].map((v, k) => [x0 + ((x1 - x0) * k) / (N - 1), y0 - (v / peak) * h]);
            const k = Math.max(0, Math.min(N - 1, Math.round((list[i].med - a) / step))), mx = line[k];
            return {
              type: 'group', x: 0, y: 0, enterFrom: { y: 60 }, transition: ['y'],
              children: [
                { type: 'polygon', z2: i * 3, shape: { points: [[x0, y0], ...line, [x1, y0]] }, style: { fill: T.bg }, silent: true },
                { type: 'polygon', z2: i * 3 + 1, shape: { points: [[x0, y0], ...line, [x1, y0]] }, style: { fill: gradH(T, x0, x1, T.dark ? 0.82 : 0.78), opacity: 1 }, enterFrom: { style: { opacity: 0 } }, emphasis: { style: { fill: gradH(T, x0, x1, 1) } } },
                { type: 'polyline', z2: i * 3 + 2, silent: true, shape: { points: line }, style: { stroke: T.dark ? alpha(T.ink, 0.85) : T.bg, lineWidth: 1.4, fill: 'none' } },
                { type: 'line', z2: i * 3 + 2, silent: true, shape: { x1: mx[0], y1: mx[1], x2: mx[0], y2: y0 }, style: { stroke: T.dark ? T.bg : T.ink, lineWidth: 1.2, opacity: 0.6 } },
              ],
            };
          },
        }],
      };
    },
  });

  add({
    id: 'lluvia', name: 'Lluvia', group: 'Distribución', icon: '<path d="M4 14c7 0 8-9 14-9s8 9 22 9z" class="f"/><path d="M10 19h22M17 17v4h9v-4z"/><circle cx="9" cy="26" r="1.3"/><circle cx="15" cy="27" r="1.3"/><circle cx="19" cy="25" r="1.3"/><circle cx="24" cy="27" r="1.3"/><circle cx="30" cy="25" r="1.3"/>',
    about: 'Nube de densidad, caja con mediana y las entidades cayendo debajo.',
    slots: [S('valor', 'Valor', 'num', { shape: true }), S('grupo', 'Una nube por', 'cat', opt({ auto: true }))], opts: [top(8, 12), robusto], usesSel: true,
    render(c) {
      const { list, v, lo, hi } = distributions(c, 12), T = c.T, N = 160; if (!list.length) return { error: 'No hay valores que mostrar.' };
      const pad = (hi - lo) * 0.03, a = lo - pad, b = hi + pad;
      const curves = list.map(g => { const d = D.kde(g.vals, a, b, N, D.bandwidth(g.vals)); const m = Math.max(...d); return d.map(y => y / m); });
      const left = Math.min(190, 30 + Math.max(...list.map(g => Math.min(24, g.name.length))) * 7), R = Math.max(1.4, Math.min(3.4, 40 / Math.sqrt(list[0].rows.length)));
      const drops = [];
      list.forEach((g, i) => D.sample(g.rows, 700).forEach(r => { if (v[r] >= a && v[r] <= b) drops.push({ value: [v[r], i], rows: [r], g: i }); }));
      return {
        ...base(c), grid: { left, right: 30, top: 16, bottom: 50 },
        xAxis: axis(c, { type: 'value', min: a, max: b, name: field(c, 'valor').label, axisLabel: { color: T.mute, fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: field(c, 'valor').brief } }),
        yAxis: { type: 'category', inverse: true, data: list.map(g => g.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: T.ink, fontSize: 12.5, formatter: s => clip(s, 24) } },
        tooltip: { ...base(c).tooltip, formatter: p => { const g = list[p.data.g]; return p.seriesIndex ? tip(g.name, [[field(c, 'valor').label, field(c, 'valor').show(p.value[0])]]) : tip(g.name, [['Entidades', F.n(g.vals.length)], ['Mediana', field(c, 'valor').show(g.med)], ['Mitad central', `${field(c, 'valor').show(D.quantile(g.vals, 0.25))} – ${field(c, 'valor').show(D.quantile(g.vals, 0.75))}`]]); } },
        series: [{
          type: 'custom', z: 3, data: list.map((g, i) => ({ value: [a, i], rows: g.rows, g: i })),
          renderItem(p, api) {
            const i = p.dataIndex, g = list[i], band = api.size([0, 1])[1], X = q => api.coord([q, i])[0], [x0, yc] = api.coord([a, i]), x1 = X(b), col = colour(c, g.slot), y0 = yc - band * 0.04, h = band * 0.4;
            const line = curves[i].map((y, k) => [x0 + ((x1 - x0) * k) / (N - 1), y0 - y * h]), q = [0.05, 0.25, 0.5, 0.75, 0.95].map(z => X(Math.max(a, Math.min(b, D.quantile(g.vals, z))))), yb = yc + band * 0.07, bh = Math.min(5, band * 0.04);
            return { type: 'group', children: [
              { type: 'polygon', shape: { points: [[x0, y0], ...line, [x1, y0]], smooth: 0.1 }, style: { fill: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: alpha(col, 0.95) }, { offset: 1, color: alpha(col, 0.28) }] }, opacity: 1 }, enterFrom: { style: { opacity: 0 } } },
              { type: 'line', shape: { x1: q[0], x2: q[4], y1: yb, y2: yb }, style: { stroke: T.mute, lineWidth: 1.2 }, silent: true },
              { type: 'rect', shape: { x: q[1], y: yb - bh, width: Math.max(2, q[3] - q[1]), height: bh * 2, r: bh }, style: { fill: col } },
              { type: 'circle', shape: { cx: q[2], cy: yb, r: bh + 1.5 }, style: { fill: T.bg, stroke: T.ink, lineWidth: 2 }, silent: true },
            ] };
          },
        }, {
          type: 'custom', data: drops, animationDelay: i => (i % 90) * 6,
          renderItem(p, api) {
            const d = drops[p.dataIndex], band = api.size([0, 1])[1], [x, yc] = api.coord([d.value[0], d.g]), on = !c.sel.size || c.sel.has(d.rows[0]);
            return { type: 'circle', x, y: yc + band * (0.17 + 0.24 * D.noise(d.rows[0])), enterFrom: { y: yc, style: { opacity: 0 } }, transition: ['x', 'y'], shape: { r: R }, style: { fill: colour(c, list[d.g].slot), opacity: on ? 0.62 : 0.08 }, emphasis: { style: { opacity: 1 } } };
          },
        }],
      };
    },
  });

  add({
    id: 'colmena', name: 'Colmena', group: 'Distribución', icon: [[21, 15], [16, 15], [26, 15], [18, 11], [23, 11], [18, 19], [23, 19], [11, 15], [31, 15], [21, 7], [21, 23], [6, 15], [37, 15], [13, 19], [28, 11]].map(p => `<circle class="f" cx="${p[0]}" cy="${p[1]}" r="1.9"/>`).join(''),
    about: 'Cada entidad es una burbuja que se hace sitio sin tapar a las demás.',
    slots: [S('valor', 'Valor', 'num', { shape: true }), S('grupo', 'Separar por', 'cat', opt({ auto: true })), S('tamano', 'Tamaño', 'num', opt())], opts: [top(7, 8), robusto], usesSel: true,
    render(c) {
      const { list, v, lo, hi } = distributions(c, 8), T = c.T; if (!list.length) return { error: 'No hay valores que mostrar.' };
      const left = c.f.grupo ? Math.min(170, 26 + Math.max(...list.map(g => Math.min(22, g.name.length))) * 7) : 30, W = c.W - left - 30, H = c.H - 66, band = H / list.length, pad = (hi - lo) * 0.03, a = lo - pad, b = hi + pad;
      const size = c.f.tamano && c.ds.num(c.f.tamano), sm = size ? D.robust(size, c.idx)[1] : 1, pts = [];
      let sampled = false;
      list.forEach((g, gi) => {
        const rows = D.sample(g.rows, Math.floor(3600 / list.length)); if (rows.length < g.rows.length) sampled = true;
        let r0 = Math.min(11, Math.max(1.6, Math.sqrt((W * band * 0.26) / rows.length / Math.PI)));
        for (let attempt = 0; attempt < 7; attempt++) {
          const placed = []; let far = 0, from = 0;
          for (const i of rows) {
            if (v[i] < a || v[i] > b) continue;
            const r = size ? r0 * (0.45 + 1.3 * Math.sqrt(Math.min(1, Math.max(0, size[i] || 0) / sm))) : r0, x = ((v[i] - a) / (b - a)) * W;
            while (from < placed.length && x - placed[from].x > r0 * 3.6) from++;
            const near = placed.slice(from).filter(q => x - q.x < r + q.r + 0.8), tries = [0];
            for (const q of near) { const dy = Math.sqrt(Math.max(0, (r + q.r + 0.8) ** 2 - (x - q.x) ** 2)) + 0.01; tries.push(q.y + dy, q.y - dy); }
            tries.sort((m, n) => Math.abs(m) - Math.abs(n));
            const y = tries.find(t => near.every(q => (x - q.x) ** 2 + (t - q.y) ** 2 >= (r + q.r + 0.6) ** 2)) ?? 0;
            placed.push({ x, y, r, i }); if (Math.abs(y) + r > far) far = Math.abs(y) + r;
          }
          if (far <= band * 0.48 || attempt === 6) { placed.forEach(q => pts.push({ value: [v[q.i], gi], y: q.y, r: q.r, rows: [q.i], g: gi })); break; }
          r0 *= Math.max(0.6, Math.sqrt((band * 0.48) / far));
        }
      });
      return {
        note: sampled ? 'Muestra representativa: hay demasiadas entidades para dibujarlas todas' : '',
        option: {
          ...base(c), grid: { left, right: 30, top: 14, bottom: 52 },
          xAxis: axis(c, { type: 'value', min: a, max: b, name: field(c, 'valor').label, axisLabel: { color: T.mute, fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: field(c, 'valor').brief } }),
          yAxis: { type: 'category', inverse: true, data: list.map(g => g.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: !!c.f.grupo, color: T.ink, fontSize: 12.5, formatter: s => clip(s, 22) } },
          tooltip: { ...base(c).tooltip, formatter: p => tip(c.name(pts[p.dataIndex].rows[0]), [[field(c, 'valor').label, field(c, 'valor').show(p.value[0])], ...(c.f.grupo ? [[field(c, 'grupo').label, list[pts[p.dataIndex].g].name]] : [])]) },
          series: [{
            type: 'custom', data: pts, animationDelay: i => (i % 200) * 3,
            renderItem(p, api) {
              const d = pts[p.dataIndex], [x, yc] = api.coord([d.value[0], d.g]), on = !c.sel.size || c.sel.has(d.rows[0]), t = (d.value[0] - a) / (b - a);
              return { type: 'circle', x, y: yc + d.y, enterFrom: { y: yc - 240 * (0.5 - D.noise(d.rows[0])), style: { opacity: 0 } }, transition: ['x', 'y'], shape: { r: d.r }, style: { fill: T.at(0.15 + 0.85 * t), opacity: on ? 0.95 : 0.12 }, emphasis: { style: { stroke: T.ink, lineWidth: 1.5 } } };
            },
          }],
        },
      };
    },
  });

  /* ============ RELACIÓN ============ */
  const corner = (c, h, w) => [{ left: 62, right: w + 24, top: h + 14, bottom: 56 }, { left: 62, right: w + 24, top: 26, height: h - 16 }, { right: 14, width: w - 4, top: h + 14, bottom: 56 }];
  add({
    id: 'constelacion', name: 'Constelación', group: 'Relación', icon: '<circle class="f" cx="9" cy="23" r="2"/><circle class="f" cx="15" cy="18" r="3"/><circle class="f" cx="23" cy="19" r="1.6"/><circle class="f" cx="26" cy="12" r="4"/><circle class="f" cx="35" cy="7" r="2.4"/><circle class="f" cx="19" cy="11" r="1.5"/><path d="M4 4v23h36"/>',
    about: 'Dispersión con brillo, tendencia y las distribuciones en los márgenes.',
    slots: [S('x', 'Horizontal', 'num', { shape: true }), S('y', 'Vertical', 'num', { shape: true, skip: ['x'] }), S('color', 'Color', 'any', opt({ auto: true })), S('tamano', 'Tamaño', 'num', opt())],
    opts: [{ key: 'trend', label: 'Línea de tendencia', type: 'toggle', def: true }, { key: 'log', label: 'Escala logarítmica', type: 'toggle', def: false }, robusto], usesSel: true,
    render(c) {
      const X = c.ds.num(c.f.x), Y = c.ds.num(c.f.y), T = c.T, full = c.idx.filter(i => X[i] === X[i] && Y[i] === Y[i] && (!c.o.log || (X[i] > 0 && Y[i] > 0)));
      const keep = a => D.trim(Float64Array.from(full, i => a[i]).sort()), kx = keep(X), ky = keep(Y), ok = c.o.robusto && !c.o.log ? full.filter(i => X[i] >= kx[0] && X[i] <= kx[1] && Y[i] >= ky[0] && Y[i] <= ky[1]) : full, far = full.length - ok.length;
      if (!ok.length) return { error: 'No hay parejas de valores que mostrar.' };
      const idx = D.sample(ok, 20000), size = c.f.tamano && c.ds.num(c.f.tamano), sm = size ? D.robust(size, idx)[1] : 1;
      const r0 = Math.max(3, Math.min(13, 260 / Math.sqrt(idx.length))), cf = c.f.color && field(c, 'color'), series = [], extra = {};
      const pt = i => ({ value: [X[i], Y[i]], rows: [i], symbolSize: size ? r0 * (0.5 + 2.2 * Math.sqrt(Math.min(1, Math.max(0, size[i] || 0) / sm))) : r0, itemStyle: c.sel.size && !c.sel.has(i) ? { opacity: 0.06 } : undefined });
      const mark = { type: 'scatter', animationDelay: i => (i % 300) * 2, emphasis: { scale: 1.6, itemStyle: { opacity: 1, borderColor: T.ink, borderWidth: 1.5 } } };
      if (cf && cf.type === 'num') {
        const C = c.ds.num(c.f.color), [lo, hi] = D.robust(C, idx);
        series.push({ ...mark, itemStyle: { opacity: 0.75 }, data: idx.map(i => { const d = pt(i); d.itemStyle = Object.assign({ color: T.at((C[i] - lo) / (hi - lo)) }, d.itemStyle); return d; }) });
        extra.visualMap = rampLegend(c, lo, hi, cf.label, { seriesIndex: 99, text: [cf.brief(hi), cf.brief(lo)] });
      } else if (cf) {
        for (const g of D.group(c.ds, idx, c.f.color, { top: 8 })) series.push({ ...mark, name: g.name, color: colour(c, g.slot), itemStyle: { color: colour(c, g.slot), opacity: 0.7 }, emphasis: { ...mark.emphasis, focus: 'series' }, data: g.rows.map(pt) });
        extra.legend = legend(c, series.map(s => s.name));
      } else series.push({ ...mark, itemStyle: { color: T.accent, opacity: 0.6 }, data: idx.map(pt) });
      const bins = (a, lg) => { const f = lg ? Math.log10 : v => v, s = ok.map(i => f(a[i])), [lo, hi] = D.extent(s, s.keys()), n = 44, h = new Array(n).fill(0); s.forEach(v => h[Math.min(n - 1, Math.floor(((v - lo) / (hi - lo)) * n))]++); return { h, lo, hi }; };
      const bx = bins(X, c.o.log), by = bins(Y, c.o.log), p = D.pearson(X, Y, full), type = c.o.log ? 'log' : 'value';
      const lim = b => { const e = c.o.log ? v => 10 ** v : v => v, m = (b.hi - b.lo) * 0.03; return [e(b.lo - m), e(b.hi + m)]; }, [x0, x1] = lim(bx), [y0, y1] = lim(by);
      if (c.o.trend && !c.o.log && isFinite(p.slope)) {
        const cross = [x0, x1, ...(p.slope ? [(y0 - p.icpt) / p.slope, (y1 - p.icpt) / p.slope] : [])].filter(x => x >= x0 && x <= x1 && p.icpt + p.slope * x >= y0 - 1e-9 * Math.abs(y0) && p.icpt + p.slope * x <= y1 + 1e-9 * Math.abs(y1)), pts = cross.length ? [Math.min(...cross), Math.max(...cross)].map(x => [x, p.icpt + p.slope * x]) : [];
        series.push({ type: 'line', data: pts, symbol: 'none', silent: true, z: 5, lineStyle: { color: T.ink, width: 1.6, type: [6, 5], opacity: 0.8 } });
      }
      const ghost = { show: false, type: 'category', boundaryGap: true }, bar = (h, i, horiz) => ({ type: 'bar', xAxisIndex: i, yAxisIndex: i, data: h, silent: true, barCategoryGap: 1, itemStyle: { borderRadius: horiz ? [0, 2, 2, 0] : [2, 2, 0, 0], color: { type: 'linear', x: 0, y: horiz ? 0 : 1, x2: horiz ? 1 : 0, y2: 0, colorStops: [{ offset: 0, color: alpha(T.accent, 0.25) }, { offset: 1, color: T.accent }] } } });
      return {
        note: [idx.length < ok.length && 'Muestra de 20 000 puntos', c.o.trend && isFinite(p.r) && `Correlación r = ${F.n(p.r)}`, far && `${F.n(far)} valores extremos fuera del encuadre`].filter(Boolean).join(' · '),
        option: {
          ...base(c), ...extra, grid: corner(c, 74, 74),
          xAxis: [axis(c, { type, min: x0, max: x1, name: field(c, 'x').label, axisLabel: { color: T.mute, fontSize: 11, showMinLabel: false, showMaxLabel: false, hideOverlap: true, formatter: field(c, 'x').brief } }), { ...ghost, gridIndex: 1 }, { show: false, type: 'value', gridIndex: 2 }],
          yAxis: [axis(c, { type, min: y0, max: y1, name: field(c, 'y').label, nameGap: 46, axisLabel: { color: T.mute, fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: field(c, 'y').brief } }), { show: false, type: 'value', gridIndex: 1 }, { ...ghost, gridIndex: 2 }],
          tooltip: { ...base(c).tooltip, formatter: q => (q.data.rows ? tip(c.name(q.data.rows[0]), [[field(c, 'x').label, field(c, 'x').show(q.value[0])], [field(c, 'y').label, field(c, 'y').show(q.value[1])], ...(size ? [[field(c, 'tamano').label, F.n(size[q.data.rows[0]])]] : [])]) : '') },
          series: [...series, bar(bx.h, 1), bar(by.h, 2, true)],
        },
      };
    },
  });

  add({
    id: 'panal', name: 'Panal', group: 'Relación', icon: [[14, 9], [22, 9], [30, 9], [18, 16], [26, 16], [22, 23], [10, 16]].map((p, i) => `<path ${i % 3 ? 'class="f"' : ''} d="M${p[0]} ${p[1] - 4.2}l3.6 2.100v4.200l-3.6 2.1-3.6-2.100v-4.200z"/>`).join(''),
    about: 'Para miles de puntos: el color cuenta cuántos caen en cada celda.',
    slots: [S('x', 'Horizontal', 'num', { shape: true }), S('y', 'Vertical', 'num', { shape: true, skip: ['x'] })], opts: [{ key: 'celda', label: 'Tamaño de celda', type: 'range', min: 6, max: 34, step: 1, def: 15 }, robusto],
    render(c) {
      const X = c.ds.num(c.f.x), Y = c.ds.num(c.f.y), T = c.T, ok = c.idx.filter(i => X[i] === X[i] && Y[i] === Y[i]); if (!ok.length) return { error: 'No hay parejas de valores que mostrar.' };
      const lim = a => { let [lo, hi] = c.o.robusto ? (s => [D.quantile(s, 0.003), D.quantile(s, 0.985)])(Float64Array.from(ok, i => a[i]).sort()) : D.extent(a, ok); if (lo === hi) [lo, hi] = D.extent(a, ok); return [lo, hi]; };
      const W = c.W - 62 - 24, H = c.H - 44 - 56, r = c.o.celda, wide = ([lo, hi], px) => { const m = ((hi - lo) * r * 1.1) / (px - 2.2 * r); return [lo - m, hi + m]; }, [x0, x1] = wide(lim(X), W), [y0, y1] = wide(lim(Y), H), // whole cells at the edges
         dx = r * Math.sqrt(3), dy = r * 1.5, cells = new Map();
      for (const i of ok) {
        const px = ((X[i] - x0) / (x1 - x0)) * W, py = ((Y[i] - y0) / (y1 - y0)) * H; if (px < 0 || px > W || py < 0 || py > H) continue;
        let q = Math.round(py / dy), s = Math.round(px / dx - (q & 1) / 2); const ry = py / dy - q;
        if (Math.abs(ry) * 3 > 1) { const rx = px / dx - (q & 1) / 2 - s, s2 = s + (rx < 0 ? -1 : 1) / 2, q2 = q + (ry < 0 ? -1 : 1), rx2 = px / dx - (q & 1) / 2 - s2, ry2 = py / dy - q2; if (rx * rx + ry * ry > rx2 * rx2 + ry2 * ry2) { s = s2 + (q & 1 ? 1 : -1) / 2; q = q2; } }
        const k = s + '|' + q; let h = cells.get(k); if (!h) cells.set(k, h = { x: (s + (q & 1) / 2) * dx, y: q * dy, rows: [] }); h.rows.push(i);
      }
      const list = [...cells.values()], max = Math.max(...list.map(h => h.rows.length)), t = n => Math.log1p(n) / Math.log1p(max);
      return {
        ...base(c), grid: { left: 62, right: 24, top: 44, bottom: 56 },
        visualMap: rampLegend(c, 1, max, '', { seriesIndex: 99 }),
        xAxis: axis(c, { type: 'value', min: x0, max: x1, name: field(c, 'x').label, splitLine: { show: false }, axisLabel: { color: T.mute, fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: field(c, 'x').brief } }), yAxis: axis(c, { type: 'value', min: y0, max: y1, name: field(c, 'y').label, nameGap: 46, splitLine: { show: false }, axisLabel: { color: T.mute, fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: field(c, 'y').brief } }),
        tooltip: { ...base(c).tooltip, formatter: p => tip(`${F.n(p.data.rows.length)} entidades`, [[field(c, 'x').label + ' ≈', field(c, 'x').show(p.value[0])], [field(c, 'y').label + ' ≈', field(c, 'y').show(p.value[1])]]) },
        series: [{
          type: 'custom', clip: true, data: list.map(h => ({ value: [x0 + (h.x / W) * (x1 - x0), y0 + (h.y / H) * (y1 - y0)], rows: h.rows })), animationDelay: i => list[i].x * 0.7,
          renderItem(p, api) { const [x, y] = api.coord([api.value(0), api.value(1)]), n = list[p.dataIndex].rows.length, R = r - 1;
            return { type: 'polygon', x, y, scaleX: 1, scaleY: 1, enterFrom: { scaleX: 0, scaleY: 0 }, shape: { points: [0, 1, 2, 3, 4, 5].map(k => [R * Math.sin((k * Math.PI) / 3), R * Math.cos((k * Math.PI) / 3)]) }, style: { fill: T.at(t(n)) }, emphasis: { style: { stroke: T.ink, lineWidth: 2 } } }; },
        }],
      };
    },
  });

  add({
    id: 'telar', name: 'Telar', group: 'Relación', icon: '<path d="M6 4v23M17 4v23M28 4v23M39 4v23"/><path d="M6 8c5 0 6 14 11 14s6-10 11-10 6 9 11 9M6 20c5 0 6-13 11-13s6 16 11 16 6-14 11-14M6 13c5 0 6 3 11 3s6-9 11-9 6 6 11 6" opacity=".6"/>',
    about: 'Muchas variables a la vez. Arrastra sobre un eje para filtrar y seleccionar en el mapa.',
    slots: [S('ejes', 'Ejes', 'num', { multi: true, min: 2, max: 9, take: 5 }), S('color', 'Color', 'any', opt({ auto: true }))], usesSel: true,
    render(c) {
      const T = c.T, keys = c.f.ejes, cols = keys.map(k => c.ds.cols[k]), full = c.idx.filter(i => cols.every(k => k.data[i] === k.data[i])), near = full.filter(i => cols.every(k => !k.time || (k.data[i] >= k.span[0] && k.data[i] <= k.span[1]))), idx = D.sample(near, 2500); if (!idx.length) return { error: 'Ninguna entidad tiene valor en todos los ejes elegidos.' };
      const cf = c.f.color && field(c, 'color'); let col = () => T.accent, extra = {}, sets = [{ name: '', rows: idx, color: null }];
      if (cf && cf.type === 'num') { const C = c.ds.num(c.f.color), [lo, hi] = D.robust(C, idx); col = i => T.at((C[i] - lo) / (hi - lo)); extra.visualMap = rampLegend(c, lo, hi, '', { seriesIndex: 99, text: [cf.brief(hi), cf.brief(lo)] }); } else if (cf) { sets = D.group(c.ds, idx, c.f.color, { top: 8 }).map(g => ({ name: g.name, rows: g.rows, color: colour(c, g.slot) })); extra.legend = legend(c, sets.map(s => s.name)); }
      const op = Math.max(0.07, Math.min(0.7, 9 / Math.sqrt(idx.length)));
      return {
        note: [near.length > 2500 && 'Muestra de 2500 entidades', strays(full.length - near.length)].filter(Boolean).join(' · '),
        option: {
          ...base(c), ...extra, animation: idx.length < 600, tooltip: { show: false },
          parallel: { left: 46, right: 60, top: 74, bottom: 34, parallelAxisDefault: { type: 'value', nameLocation: 'end', nameGap: 16, nameTextStyle: { color: T.ink, fontSize: 12, fontWeight: 600 }, axisLine: { lineStyle: { color: T.mute, width: 1 } }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { color: T.mute, fontSize: 10.5, formatter: F.short }, areaSelectStyle: { width: 18, borderColor: T.ink, color: T.ink, opacity: 0.22 } } },
          parallelAxis: cols.map((k, d) => ({ dim: d, name: clip(k.label, 18), min: k.time ? Math.floor(k.span[0]) : k.min, max: k.max === k.min ? k.min + 1 : k.time ? Math.ceil(k.span[1]) : k.max, axisLabel: { color: T.mute, fontSize: 10.5, formatter: k.brief } })),
          series: sets.map(s => ({ type: 'parallel', name: s.name, color: s.color || T.accent, smooth: 0.35, lineStyle: { width: 1.3, opacity: op, color: s.color || undefined }, inactiveOpacity: 0.02, activeOpacity: Math.min(1, op * 2.2), emphasis: { lineStyle: { width: 3, opacity: 1 } }, progressive: 800, data: s.rows.map(i => ({ value: cols.map(k => k.data[i]), rows: [i], lineStyle: Object.assign(s.color ? {} : { color: col(i) }, c.sel.size && !c.sel.has(i) ? { opacity: 0.02 } : null) })) })),
        },
        after(chart) {
          let t;
          // Filters every row, not only the sample that is drawn.
          const apply = () => {
            const cuts = []; chart.getModel().eachComponent('parallelAxis', (ax, d) => { if (ax.activeIntervals.length) cuts.push([cols[d].data, ax.activeIntervals.map(q => q.slice().sort((m, n) => m - n))]); });
            c.select(cuts.length ? c.idx.filter(i => cuts.every(([v, qs]) => qs.some(q => v[i] >= q[0] && v[i] <= q[1]))) : []);
          };
          chart.on('axisareaselected', () => { clearTimeout(t); t = setTimeout(apply, 220); }); return () => clearTimeout(t);
        },
      };
    },
  });

  add({
    id: 'correlacion', name: 'Afinidad', group: 'Relación', icon: '<circle class="f" cx="11" cy="7" r="4"/><circle class="f" cx="11" cy="16" r="2"/><circle class="f" cx="21" cy="16" r="4.2"/><circle class="f" cx="11" cy="25" r="3.2"/><circle class="f" cx="21" cy="25" r="1.5"/><circle class="f" cx="31" cy="25" r="3.8"/>',
    about: 'Qué variables se mueven juntas. Pulsa una pareja para verla en Constelación.',
    slots: [S('vars', 'Variables', 'num', { multi: true, min: 2, max: 14, take: 8 })],
    render(c) {
      const T = c.T, cols = c.f.vars.map(k => c.ds.cols[k]), n = cols.length, cells = [];
      for (let i = 1; i < n; i++) for (let j = 0; j < i; j++) { const r = D.pearson(cols[j].data, cols[i].data, c.idx).r; if (isFinite(r)) cells.push({ value: [j, i - 1, r], pair: [cols[j].key, cols[i].key], names: [cols[j].label, cols[i].label] }); }
      const mid = T.dark ? '#46505b' : '#d5dadf', pole = r => mix(mid, r > 0 ? T.cats[7] : T.cats[0], Math.min(1, Math.abs(r) * 1.15)), left = Math.min(180, 24 + Math.max(...cols.map(k => Math.min(22, k.label.length))) * 7);
      const side = Math.min((c.W - left - 40) / (n - 1), (c.H - 110) / (n - 1)), cat = (data, extra) => ({ type: 'category', data, axisLine: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { color: T.ink, fontSize: 12, interval: 0, formatter: s => clip(s, 22) }, ...extra });
      return {
        ...base(c), grid: { left: Math.max(left, (c.W - side * (n - 1) - left) / 2 + left / 2), top: Math.max(40, (c.H - side * (n - 1)) / 2 - 10), width: side * (n - 1), height: side * (n - 1) },
        visualMap: { type: 'continuous', min: -1, max: 1, seriesIndex: 99, orient: 'horizontal', right: 8, top: 0, itemWidth: 8, itemHeight: 130, inRange: { color: [T.cats[0], mid, T.cats[7]] }, text: ['juntas', 'opuestas'], textStyle: { color: T.mute, fontSize: 11 } },
        xAxis: cat(cols.slice(0, -1).map(k => k.label), { axisLabel: { color: T.ink, fontSize: 12, interval: 0, rotate: n > 5 ? 32 : 0, formatter: s => clip(s, 16) } }), yAxis: cat(cols.slice(1).map(k => k.label), { inverse: true }),
        tooltip: { ...base(c).tooltip, formatter: p => tip(p.data.names.join(' · '), [['Correlación r', F.n(p.value[2])]]) },
        series: [{ type: 'scatter', data: cells, symbolSize: v => side * (0.24 + 0.68 * Math.sqrt(Math.abs(v[2]))), itemStyle: { color: p => pole(p.value[2]) }, label: { show: side > 40, color: '#fff', textBorderColor: 'rgba(0,0,0,.35)', textBorderWidth: 2, fontSize: 11.5, fontWeight: 600, formatter: p => (Math.abs(p.value[2]) > 0.25 ? p.value[2].toFixed(2).replace('.', ',') : '') }, animationDelay: i => i * 22, animationEasing: 'elasticOut' }],
      };
    },
  });

  /* ============ FLUJO Y COMPOSICIÓN ============ */
  add({
    id: 'acordes', name: 'Acordes', group: 'Flujo y partes', icon: '<circle cx="21" cy="15" r="11.5"/><path class="f" d="M12 8c7 5 10 5 18 0l2 4c-8 4-14 4-22 0zM11 21c8-6 14-6 19 2l-4 3c-4-6-8-6-13-1z"/>',
    about: 'Cuánto comparten dos campos: cintas entre orígenes y destinos.',
    slots: [S('de', 'De', 'cat'), S('a', 'A', 'cat', { skip: ['de'] }), S('medida', 'Grosor', 'num', opt())], opts: [top(8, 14), agg],
    render(c) {
      const T = c.T, L = D.group(c.ds, c.idx, c.f.de, { top: c.o.top }), R = D.group(c.ds, c.idx, c.f.a, { top: c.o.top }), names = new Set(L.map(g => g.name)), shared = R.filter(g => names.has(g.name) && g.k >= 0).length > 1;
      const m = c.f.medida && c.ds.num(c.f.medida), left = new Map(), right = new Map(), links = new Map();
      L.forEach(g => g.rows.forEach(i => left.set(i, 'a:' + g.name))); R.forEach(g => g.rows.forEach(i => right.set(i, (shared ? 'a:' : 'b:') + g.name)));
      for (const i of c.idx) { const k = left.get(i) + '\u0001' + right.get(i); let l = links.get(k); if (!l) links.set(k, l = { rows: [], vals: [] }); l.rows.push(i); if (m && m[i] === m[i]) l.vals.push(m[i]); }
      const ids = [...new Set([...left.values(), ...right.values()])], nodes = L.map(g => ['a:' + g.name, g.slot]).concat(shared ? R.filter(g => !names.has(g.name)).map(g => ['a:' + g.name, 8]) : R.map(g => ['b:' + g.name, 90])).filter(n => ids.includes(n[0]));
      const data = nodes.map(([id, s]) => ({ name: id, itemStyle: { color: s === 90 ? T.mute : colour(c, s) } }));
      const list = [...links].map(([k, l]) => { const [s, t] = k.split('\u0001'); return { source: s, target: t, value: m ? Math.max(0, l.vals.length ? D.AGG[c.o.agg][1](l.vals) : 0) : l.rows.length, rows: l.rows }; }).filter(l => l.value > 0);
      return {
        ...base(c), tooltip: { ...base(c).tooltip, formatter: p => (p.dataType === 'edge' ? tip(`${p.data.source.slice(2)} → ${p.data.target.slice(2)}`, [[valueLabel(c), F.n(p.data.value)], ['Entidades', F.n(p.data.rows.length)]]) : tip(p.name.slice(2), [[valueLabel(c), F.n(p.value)]])) },
        series: [{ type: 'chord', radius: (R => [R - 11, R])(Math.max(60, Math.min(c.H * 0.43, c.W / 2 - 104))), center: ['50%', '51%'], padAngle: 2.5, minAngle: 2, data, links: list, label: { show: true, color: T.ink, fontSize: 12, distance: 8, formatter: p => clip(p.name.slice(2), 20) }, itemStyle: { borderRadius: 3 }, lineStyle: { color: 'source', opacity: T.dark ? 0.5 : 0.42 }, emphasis: { focus: 'adjacency', lineStyle: { opacity: 0.85 } }, blur: { lineStyle: { opacity: 0.05 }, itemStyle: { opacity: 0.25 } } }],
      };
    },
  });

  add({
    id: 'caudal', name: 'Caudal', group: 'Flujo y partes', icon: '<path class="f" d="M5 4c16 0 16 5 32 5v5c-16 0-16-3-32-3zM5 13c16 0 16 5 32 5v7c-16 0-16-6-32-6z"/><path d="M4 3v17M38 8v18"/>',
    about: 'Sankey: cómo se reparte el total de un campo al siguiente.',
    slots: [S('pasos', 'Etapas, en orden', 'cat', { multi: true, min: 2, max: 5, take: 3 }), S('medida', 'Grosor', 'num', opt())], opts: [top(8, 20), agg],
    render(c) {
      const T = c.T, m = c.f.medida && c.ds.num(c.f.medida), levels = c.f.pasos.map((k, l) => { const at = new Map(), gs = D.group(c.ds, c.idx, k, { top: c.o.top }); gs.forEach(g => g.rows.forEach(i => at.set(i, `${l}:${g.name}`))); return { gs, at }; });
      const links = [], op = m ? D.AGG[c.o.agg === 'sum' || !c.o.agg ? 'sum' : c.o.agg][1] : null;
      for (let l = 0; l + 1 < levels.length; l++) { const map = new Map(); for (const i of c.idx) { const k = levels[l].at.get(i) + '\u0001' + levels[l + 1].at.get(i); let e = map.get(k); if (!e) map.set(k, e = []); e.push(i); } for (const [k, rows] of map) { const [source, target] = k.split('\u0001'), vals = m ? rows.map(i => m[i]).filter(v => v === v) : 0, value = m ? (vals.length ? op(vals) : 0) : rows.length; if (value > 0) links.push({ source, target, value, rows }); } }
      if (!links.length) return { error: 'No hay flujos positivos que dibujar.' };
      return {
        ...base(c), tooltip: { ...base(c).tooltip, formatter: p => (p.dataType === 'edge' ? tip(`${p.data.source.slice(2)} → ${p.data.target.slice(2)}`, [[valueLabel(c), F.n(p.data.value)]]) : tip(p.name.slice(2), [[valueLabel(c), F.n(p.value)]])) },
        graphic: levels.map((_, l) => ({ type: 'text', top: 2, ...(l === levels.length - 1 ? { right: 12 } : { left: 12 + (l * (c.W - 40)) / (levels.length - 1) }), style: { text: clip(c.ds.cols[c.f.pasos[l]].label, 22), fill: T.mute, fontSize: 12, fontFamily: 'Archivo' } })),
        series: [{ type: 'sankey', left: 12, right: 12, top: 28, bottom: 14, nodeWidth: 9, nodeGap: 11, nodeAlign: 'justify', layoutIterations: 64, draggable: true,
          data: levels.flatMap((lv, l) => lv.gs.map(g => ({ name: `${l}:${g.name}`, rows: g.rows, itemStyle: { color: colour(c, l ? g.slot : g.slot), borderWidth: 0, borderRadius: 3 }, label: { position: l === levels.length - 1 ? 'left' : 'right' } }))),
          links, lineStyle: { color: 'gradient', opacity: T.dark ? 0.42 : 0.38, curveness: 0.52 }, label: { color: T.ink, fontSize: 12, textBorderColor: T.bg, textBorderWidth: 3, formatter: p => clip(p.name.slice(2), 24) }, emphasis: { focus: 'trajectory', lineStyle: { opacity: 0.75 } }, blur: { lineStyle: { opacity: 0.06 } } }],
      };
    },
  });

  /* Parents of the treemap paint their frame with borderColor: keep it a quiet shade of their own hue. */
  const frames = (list, T, d = 0) => list.map(n => ({ ...n, itemStyle: { ...n.itemStyle, borderColor: mix(n.itemStyle.color, T.dark ? T.bg : '#17202a', d ? 0.28 : 0.5) }, children: n.children && frames(n.children, T, d + 1) }));
  function tree(c) {
    const T = c.T, build = (idx, d, hue, k, n) => D.group(c.ds, idx, c.f.niveles[d], { measure: c.f.medida, agg: c.o.agg, top: d ? 10 : c.o.top }).filter(g => g.value > 0).map((g, i) => {
      const col = d === 0 ? colour(c, g.slot) : mix(hue, T.dark ? T.bg : '#ffffff', Math.min(0.55, 0.1 + 0.42 * (i / 9)));
      const node = { name: g.name, value: g.value, rows: g.rows, itemStyle: { color: col } };
      if (d + 1 < c.f.niveles.length) node.children = build(g.rows, d + 1, col);
      return node;
    });
    return build(c.idx, 0);
  }
  const treeTip = c => ({ ...base(c).tooltip, formatter: p => (p.data && p.data.rows ? tip((p.treePathInfo || []).slice(1).map(q => q.name).join(' › ') || p.name, [[valueLabel(c), F.n(p.value)], ['Entidades', F.n(p.data.rows.length)]]) : '') });
  const treeSlots = [S('niveles', 'Niveles, de dentro afuera', 'cat', { multi: true, min: 1, max: 4, take: 3 }), S('medida', 'Tamaño', 'num', opt({ auto: true }))];
  add({
    id: 'girasol', name: 'Girasol', group: 'Flujo y partes', icon: '<circle cx="21" cy="15" r="4"/><path class="f" d="M21 8a7 7 0 0 1 6.5 4.500l5-2A12.5 12.5 0 0 0 21 2.500zM28 16a7 7 0 0 1-5 5.800l1.6 5.400A12.5 12.5 0 0 0 33.5 16z"/><path d="M19 8a7 7 0 0 0-5 10l-4.8 2.500A12.5 12.5 0 0 1 19 2.600zM15.5 20a7 7 0 0 0 5 2v5.500a12.5 12.5 0 0 1-9.5-4.500z"/>',
    about: 'Jerarquía en anillos. Pulsa un sector para entrar; el centro para volver.',
    slots: treeSlots, opts: [top(8, 16), agg], morph: 'tree', keepClick: true,
    render: c => ({ ...base(c), tooltip: treeTip(c), series: [{ type: 'sunburst', id: 'tree', universalTransition: true, data: tree(c), radius: ['17%', '93%'], center: ['50%', '50%'], sort: 'desc', itemStyle: { borderRadius: 5, borderWidth: 2, borderColor: c.T.bg }, label: { color: '#fff', textBorderColor: 'rgba(0,0,0,.4)', textBorderWidth: 2, fontSize: 11.5, minAngle: 9, overflow: 'truncate', width: Math.min(c.W, c.H) * 0.11 }, emphasis: { focus: 'ancestor' }, blur: { itemStyle: { opacity: 0.25 }, label: { opacity: 0.3 } } }] }),
  });
  add({
    id: 'mosaico', name: 'Mosaico', group: 'Flujo y partes', icon: '<rect class="f" x="4" y="4" width="17" height="22" rx="2"/><rect x="23" y="4" width="16" height="11" rx="2"/><rect class="f" x="23" y="17" width="8" height="9" rx="2"/><rect x="33" y="17" width="6" height="9" rx="1.5"/>',
    about: 'La misma jerarquía en parcelas: el área es la cantidad.',
    slots: treeSlots, opts: [top(10, 24), agg], morph: 'tree', keepClick: true,
    render: c => ({ ...base(c), tooltip: treeTip(c), series: [{ type: 'treemap', id: 'tree', universalTransition: true, data: frames(tree(c), c.T), left: 0, right: 0, top: 0, bottom: 30, roam: false, breadcrumb: { bottom: 0, itemStyle: { color: c.T.raise, borderWidth: 0, textStyle: { color: c.T.ink } } }, itemStyle: { borderRadius: 5 }, label: { color: '#fff', fontSize: 12.5, fontWeight: 600, textBorderColor: 'rgba(0,0,0,.35)', textBorderWidth: 2, formatter: p => `${p.name}\n${F.short(p.value)}`, lineHeight: 17 }, labelLayout: p => { const n = p.text.split('\n'); if (n.length < 2) return {}; const need = Math.max(Math.min(9, n[0].length), n[1].length) * 6.2 + 4; return p.rect.width < need || p.rect.height < 36 ? { x: -9999, y: -9999 } : {}; }, upperLabel: { show: c.f.niveles.length > 1, height: 25, padding: [0, 7], color: '#fff', formatter: p => `${p.name}  ${F.short(p.value)}`, fontWeight: 600, textBorderColor: 'rgba(0,0,0,.35)', textBorderWidth: 2 }, levels: [{ itemStyle: { gapWidth: 5, borderWidth: 0, borderColor: c.T.bg }, upperLabel: { show: false } }, { itemStyle: { gapWidth: 3, borderWidth: 3, borderRadius: 7 } }, { itemStyle: { gapWidth: 2, borderWidth: 2 } }, { itemStyle: { gapWidth: 1, borderWidth: 1 } }] }] }),
  });

  /* ============ COMPARACIÓN ============ */
  add({
    id: 'corona', name: 'Corona', group: 'Comparación', icon: Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 6.283, r = 6 + (13 - i) * 0.6; return `<path d="M${21 + 5 * Math.sin(a)} ${15 - 5 * Math.cos(a)}L${21 + (5 + r * 0.8) * Math.sin(a)} ${15 - (5 + r * 0.8) * Math.cos(a)}" stroke-width="2.4"/>`; }).join(''),
    about: 'Un ranking que florece en círculo.',
    slots: [S('grupo', 'Categoría', 'cat'), S('medida', 'Medida', 'num', opt({ auto: true }))], opts: [top(28, 72), agg],
    render(c) {
      const T = c.T, list = grouped(c, 'grupo').filter(g => g.value > 0), max = Math.max(...list.map(g => g.value)), R = Math.min(c.W, c.H) / 2, many = list.length > 40;
      if (!list.length) return { error: 'No hay valores positivos que mostrar.' };
      return {
        ...base(c), tooltip: { ...base(c).tooltip, formatter: p => tip(list[p.dataIndex].name, [[valueLabel(c), F.n(list[p.dataIndex].value)], ['Entidades', F.n(list[p.dataIndex].rows.length)]]) },
        polar: { center: ['50%', '51%'], radius: ['24%', '72%'] }, angleAxis: { type: 'category', data: list.map(g => g.name), startAngle: 90, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false } }, radiusAxis: { min: 0, max, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false }, splitNumber: 3, splitLine: { lineStyle: { color: T.line } } },
        graphic: [{ type: 'text', left: 'center', top: 'middle', style: { text: F.short(list.reduce((a, g) => a + (c.o.agg === 'sum' || !c.f.medida ? g.value : 0), 0) || max), fill: T.ink, fontSize: R * 0.085, fontWeight: 700, fontFamily: 'Archivo', textAlign: 'center' } }],
        series: [{ type: 'bar', coordinateSystem: 'polar', barCategoryGap: '22%', data: list.map(g => ({ value: g.value, rows: g.rows })), itemStyle: { borderRadius: 4, color: { type: 'radial', x: c.W / 2, y: c.H * 0.51, r: R * 0.72, global: true, colorStops: T.ramp.map((h, i) => ({ offset: 0.33 + (0.67 * i) / (T.ramp.length - 1), color: h })) } }, emphasis: { itemStyle: { color: T.ink } }, animationDelay: i => i * 26, animationEasing: 'backOut' },
          { type: 'custom', coordinateSystem: 'polar', silent: true, z: 5, data: list.map((g, i) => [g.value, i]), renderItem(p, api) { const i = p.dataIndex, [x, y] = api.coord([list[i].value, i]), cx = c.W / 2, cy = c.H * 0.51, a = Math.atan2(y - cy, x - cx), left = Math.cos(a) < -1e-6, d = 8; return { type: 'text', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, rotation: left ? Math.PI - a : -a, style: { text: clip(list[i].name, 17), fill: T.ink, fontSize: many ? 9.5 : 11.5, fontFamily: 'Archivo', textAlign: left ? 'right' : 'left', textVerticalAlign: 'middle', opacity: 1 }, enterFrom: { style: { opacity: 0 } } }; } }],
      };
    },
  });
  add({
    id: 'piruleta', name: 'Ranking', group: 'Comparación', icon: '<path d="M4 6h30M4 13h23M4 20h15M4 27h8"/><circle class="f" cx="35" cy="6" r="3"/><circle class="f" cx="28" cy="13" r="3"/><circle class="f" cx="20" cy="20" r="3"/><circle class="f" cx="13" cy="27" r="3"/>',
    about: 'El orden, claro y sin adornos, con la media como referencia.',
    slots: [S('grupo', 'Categoría', 'cat'), S('medida', 'Medida', 'num', opt({ auto: true }))], opts: [top(16, 40), agg],
    render(c) {
      const T = c.T, list = grouped(c, 'grupo', { keepOrder: false }), real = list.filter(g => g.k !== -2), avg = D.AGG.mean[1](real.map(g => g.value)), left = Math.min(230, 28 + Math.max(...list.map(g => Math.min(28, g.name.length))) * 7.2), dot = Math.max(9, Math.min(20, (c.H / list.length) * 0.5));
      return {
        ...base(c), grid: { left, right: 76, top: 28, bottom: 14 }, tooltip: { ...base(c).tooltip, formatter: p => { const g = list[p.dataIndex]; return tip(g.name, [[valueLabel(c), F.n(g.value)], ['Entidades', F.n(g.rows.length)]]); } },
        xAxis: axis(c, { type: 'value', axisLabel: { show: false }, splitLine: { show: false } }), yAxis: { type: 'category', inverse: true, data: list.map(g => g.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: T.ink, fontSize: 12.5, interval: 0, formatter: s => clip(s, 28), margin: 14 } },
        series: [{ type: 'bar', barWidth: 3, data: list.map(g => ({ value: g.value, rows: g.rows })), itemStyle: { borderRadius: 2, color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: alpha(T.accent, 0.12) }, { offset: 1, color: T.accent }] } }, animationDelay: i => i * 40, markLine: { silent: true, symbol: 'none', animation: false, data: [{ xAxis: avg }], lineStyle: { color: T.mute, type: [3, 4], width: 1 }, label: { formatter: `media ${F.short(avg)}`, color: T.mute, fontSize: 11, position: 'start', distance: [0, 4] } } },
          { type: 'scatter', symbolSize: dot, z: 4, data: list.map((g, i) => ({ value: [g.value, i], rows: g.rows })), itemStyle: { color: p => (list[p.dataIndex].k === -2 ? T.other : T.hot), shadowBlur: T.dark ? 16 : 0, shadowColor: alpha(T.accent, 0.7) }, label: { show: true, position: 'right', distance: 9, color: T.ink, fontWeight: 600, fontSize: 12.5, formatter: p => F.short(p.value[0]) }, animationDelay: i => i * 40 + 250 }],
      };
    },
  });

  /* ============ TIEMPO ============ */
  const timeline = (c, k) => { const t = c.ds.num(c.f.tiempo), m = c.f.medida && c.ds.num(c.f.medida), { idx, out } = D.dated(c.ds, c.f.tiempo, c.idx); if (!idx.length) return null; const bins = D.timeBins(c.ds, c.f.tiempo, idx), gs = D.group(c.ds, idx, c.f.grupo, { measure: c.f.medida, top: k }); for (const g of gs) { g.at = new Float64Array(bins.labels.length); g.bin = bins.labels.map(() => []); for (const i of g.rows) { const b = bins.of(t[i]); g.at[b] += m ? m[i] || 0 : 1; g.bin[b].push(i); } } return { bins, gs, note: strays(out) }; };
  add({
    id: 'rio', name: 'Río', group: 'Tiempo', icon: '<path class="f" d="M3 12c8 0 9-5 17-5s11 4 19 2v4c-8 2-11-1-19-1s-9 4-17 4z"/><path d="M3 18c8 0 9-4 17-4s11 5 19 4M3 22c8 0 9-2 17-1s11 5 19 3"/>',
    about: 'Cómo crece y mengua cada categoría con los años.',
    slots: [S('tiempo', 'Tiempo', 'time'), S('grupo', 'Corrientes', 'cat', { skip: ['tiempo'] }), S('medida', 'Caudal', 'num', opt())], opts: [top(8, 9)],
    render(c) {
      const T = c.T, tl = timeline(c, c.o.top); if (!tl) return { error: 'No hay fechas que mostrar.' }; const { bins, gs } = tl, n = bins.labels.length; if (n < 3) return { error: 'Hacen falta al menos tres momentos distintos para dibujar un río.' };
      const smooth = a => { const w = n > 60 ? 2 : n > 24 ? 1 : 0; return Array.from(a, (_, i) => { let s = 0, k = 0; for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) { s += a[j]; k++; } return s / k; }); };
      const lay = gs.map(g => smooth(g.at)), order = []; gs.map((_, i) => i).forEach((i, k) => (k % 2 ? order.push(i) : order.unshift(i)));
      const tot = bins.labels.map((_, b) => lay.reduce((s, l) => s + l[b], 0)), max = Math.max(...tot), base0 = tot.map(t => (max - t) / 2), edge = [base0.slice()]; for (const i of order) edge.push(edge[edge.length - 1].map((y, b) => y + lay[i][b]));
      return { note: tl.note, option: {
        ...base(c), grid: { left: 24, right: 24, top: 44, bottom: 40 }, legend: { ...legend(c, gs.map(g => g.name)) },
        tooltip: { ...base(c).tooltip, trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: T.ink, width: 1, opacity: 0.6 } }, formatter: p => { const b = p[0].dataIndex; return tip(bins.labels[b], gs.map(g => [g.name, F.n(g.at[b])])); } },
        xAxis: { type: 'category', boundaryGap: false, data: bins.labels, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: T.mute, fontSize: 11.5, hideOverlap: true } }, yAxis: { type: 'value', show: false, min: 0, max },
        series: [{ type: 'line', stack: 's', data: base0, symbol: 'none', silent: true, lineStyle: { opacity: 0 }, smooth: 0.45, smoothMonotone: 'x' }, ...order.map(i => { const g = gs[i], col = colour(c, g.slot); return { type: 'line', stack: 's', name: g.name, data: lay[i], symbol: 'none', smooth: 0.45, smoothMonotone: 'x', color: col, lineStyle: { width: 1.5, color: T.bg }, areaStyle: { opacity: 0.92, color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: mix(col, T.bg, 0.4) }, { offset: 0.5, color: col }, { offset: 1, color: mix(col, T.dark ? '#ffffff' : T.bg, 0.16) }] } }, emphasis: { focus: 'series' }, blur: { areaStyle: { opacity: 0.12 } }, triggerLineEvent: true, rowsAll: g.rows }; })],
      } };
    },
  });
  add({
    id: 'carrera', name: 'Carrera', group: 'Tiempo', icon: '<path class="f" d="M4 4h30v5H4zM4 12h22v5H4zM4 20h13v5H4z"/><path d="M36 14l4 3-4 3z" class="f"/>',
    about: 'Las categorías compiten a lo largo del tiempo.',
    slots: [S('tiempo', 'Tiempo', 'time'), S('grupo', 'Corredores', 'cat', { skip: ['tiempo'] }), S('medida', 'Puntúa', 'num', opt())], opts: [top(10, 20), { key: 'acum', label: 'Acumular', type: 'toggle', def: true }, { key: 'dura', label: 'Duración (segundos)', type: 'range', min: 10, max: 120, step: 5, def: 30 }],
    render(c) {
      const T = c.T, tl = timeline(c, 60); if (!tl) return { error: 'No hay fechas que mostrar.' }; const { bins, gs } = tl, n = bins.labels.length, ms = Math.max(110, Math.min(2500, (c.o.dura * 1000) / n)); if (n < 2) return { error: 'Hace falta más de un momento en el tiempo.' };
      const val = gs.map(g => { let s = 0; return Array.from(g.at, v => (c.o.acum ? (s += v) : v)); }), left = Math.min(200, 26 + Math.max(...gs.map(g => Math.min(24, g.name.length))) * 7.2), frame = b => gs.map((g, i) => ({ value: val[i][b], rows: g.rows, itemStyle: { color: colour(c, g.slot) } }));
      const start = c.still ? n - 1 : 0;
      return {
        note: tl.note,
        option: {
          ...base(c), animationDuration: 0, animationDurationUpdate: ms, animationEasing: 'linear', animationEasingUpdate: 'linear', tooltip: { show: false }, grid: { left, right: 84, top: 26, bottom: 14 },
          xAxis: axis(c, { type: 'value', max: 'dataMax', position: 'top', splitNumber: 4, minInterval: c.f.medida ? 0 : 1 }), yAxis: { type: 'category', inverse: true, max: Math.min(gs.length, c.o.top) - 1, data: gs.map(g => g.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: T.ink, fontSize: 13, formatter: s => clip(s, 24) }, animationDuration: 280, animationDurationUpdate: 280 },
          graphic: [{ id: 'when', type: 'text', right: 26, bottom: 22, z: -1, style: { text: bins.labels[start], fill: alpha(T.ink, T.dark ? 0.2 : 0.16), fontSize: Math.min(c.W, c.H) * 0.17, fontWeight: 700, fontFamily: 'Archivo' } }],
          series: [{ type: 'bar', realtimeSort: true, barCategoryGap: '24%', data: frame(start), itemStyle: { borderRadius: [0, 5, 5, 0] }, label: { show: true, position: 'right', color: T.ink, fontWeight: 600, valueAnimation: true, formatter: p => F.short(p.value) } }],
        },
        after(chart) { if (c.still) return null; let b = 0, wait = 0; const id = setInterval(() => { if (document.hidden) return; if (b === n - 1) { if (++wait < 4) return; wait = 0; b = -1; } b++; chart.setOption({ graphic: [{ id: 'when', style: { text: bins.labels[b] } }], series: [{ data: frame(b) }] }); }, ms); return () => clearInterval(id); },
      };
    },
  });
  add({
    id: 'calendario', name: 'Calendario', group: 'Tiempo', icon: Array.from({ length: 32 }, (_, i) => `<rect class="${(i * 7) % 5 > 1 ? 'f' : ''}" x="${4 + (i % 8) * 4.5}" y="${5 + Math.floor(i / 8) * 5.3}" width="3.4" height="3.8" rx=".8"/>`).join(''),
    about: 'Un año entero, día a día: rachas, huecos y estaciones.',
    slots: [S('tiempo', 'Fecha', 'time', { only: 'date' }), S('medida', 'Intensidad', 'num', opt())], opts: [agg],
    render(c) {
      const T = c.T, t = c.ds.num(c.f.tiempo), m = c.f.medida && c.ds.num(c.f.medida), days = new Map(), years = new Set(), when = D.dated(c.ds, c.f.tiempo, c.idx);
      for (const i of when.idx) { const k = new Date(t[i]).toISOString().slice(0, 10); let d = days.get(k); if (!d) days.set(k, d = { rows: [], vals: [] }); d.rows.push(i); if (m && m[i] === m[i]) d.vals.push(m[i]); years.add(k.slice(0, 4)); }
      if (!days.size) return { error: 'No hay fechas que mostrar.' };
      const cell0 = Math.min((c.W - 90) / 54, 24), fit = Math.max(1, Math.min(years.size, Math.floor((c.H - 40) / 100))), ys = [...years].sort().slice(-fit), h = (c.H - 40) / ys.length, cell = Math.min(cell0, (h - 34) / 7), block = Math.min(h, cell * 7 + 62), y0 = Math.max(46, (c.H - block * ys.length) / 2 + 16);
      const data = [...days].filter(([k]) => ys.includes(k.slice(0, 4))).map(([k, d]) => ({ value: [k, m ? (d.vals.length ? D.AGG[c.o.agg][1](d.vals) : 0) : d.rows.length], rows: d.rows })), [lo, hi] = D.robust(data.map(d => d.value[1]), data.keys());
      return {
        note: [ys.length < years.size && `Se muestran los últimos ${ys.length} años de ${years.size}`, strays(when.out)].filter(Boolean).join(' · '),
        option: {
          ...base(c), tooltip: { ...base(c).tooltip, formatter: p => tip(F.day(Date.parse(p.value[0])), [[valueLabel(c), F.n(p.value[1])]]) }, visualMap: { ...rampLegend(c, lo, hi, ''), dimension: 1 },
          calendar: ys.map((y, i) => ({ range: y, top: y0 + i * block, left: (c.W - cell * 53) / 2 + 14, cellSize: [cell, cell], splitLine: { show: false }, itemStyle: { color: T.panel, borderColor: T.bg, borderWidth: Math.max(1.5, cell * 0.14) }, dayLabel: { firstDay: 1, color: T.mute, fontSize: 10, nameMap: ['', 'L', '', 'X', '', 'V', ''] }, monthLabel: { color: T.mute, fontSize: 11, nameMap: F.MONTHS }, yearLabel: { show: true, color: T.ink, fontSize: 15, fontWeight: 700, margin: 34 } })),
          series: ys.map((y, i) => ({ type: 'heatmap', coordinateSystem: 'calendar', calendarIndex: i, data: data.filter(d => d.value[0].startsWith(y)), itemStyle: { borderRadius: Math.max(1, cell * 0.2), borderColor: T.bg, borderWidth: Math.max(1.5, cell * 0.14) }, emphasis: { itemStyle: { borderColor: T.ink, borderWidth: 1.5 } } })),
        },
      };
    },
  });

  window.Charts = charts; window.ChartKit = { colour };
})();
