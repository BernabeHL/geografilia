/* Columnar dataset, field profiling, aggregation and small statistics. */
(function () {
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
  const NONE = 'Sin dato', OTHER = 'Otros';
  const ID_NAME = /^(@|f?id$|fid|gid|objectid|ogc_fid|pk$|cod|c_|cp$|natcode|ine)|(_id|id_|_cod|code)$/i;

  // Quantities that make no sense added up: speeds, temperatures, percentages, heights…
  const INTENSIVE = /(^|_)(vel\w*|speed|maxspeed|temp\w*|ph|pres\w*|alt|altitud|altura|cota\w*|elev\w*|diam\w*|dn|pend\w*|slope|ratio|porc\w*|pct|perc\w*|tasa\w*|dens\w*|indice\w*|index|medi[ao]|mean|avg|edad\w*|age|lat|latitud\w*|lon|lng|grado\w*|nivel\w*|anch\w*|width|height|carriles|lanes|coef\w*|prob\w*|orden|x|y)(_|$)|%|\//i;
  const YEAR_NAME = /(^|_)(a(ny|n|nn|ni)?o\w*|any|year|yr)(_|$)/i, BULK = /(^|_)(sup\w*|area|const\w*|altura|height|plantas|pob\w*|hab\w*|total|valor|importe)(_|$)/i;
  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  class Dataset {
    constructor(meta) {
      Object.assign(this, { id: meta.id, name: meta.name, geom: meta.geom, n: meta.n, total: meta.total, step: meta.step });
      this.meta = meta;
      this.fids = new Float64Array(bytes(meta.fids));
      this.x = meta.x ? new Float64Array(bytes(meta.x)) : null;
      this.y = meta.y ? new Float64Array(bytes(meta.y)) : null;
      this.rowOf = new Map(); this.fids.forEach((f, i) => this.rowOf.set(f, i));
      this.cols = Object.create(null); this.order = []; this.raw = []; this.cats = new Map();
    }
    add(raw) {
      this.raw.push(raw);
      const c = { key: raw.key, label: raw.label, type: raw.type };
      if (raw.type === 'cat') {
        c.codes = new Int32Array(bytes(raw.codes)); 
        // Names such as "__proto__" or "constructor" would corrupt the plain objects used by chart libraries.
        // Control characters, common in old databases, are illegal in SVG.
        c.dict = raw.dict.map(v => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '\ufffd')).map(v => (v in Object.prototype ? v + '\u200b' : v));
        const probe = c.dict.slice(0, 50);
        if (probe.length && probe.every(v => /^\d{4}-\d\d-\d\d([T ]|$)/.test(v))) {
          const ms = c.dict.map(v => Date.parse(v.slice(0, 10) + 'T00:00:00Z'));
          c.type = 'date'; c.data = Float64Array.from(c.codes, k => (k < 0 ? NaN : ms[k]));
        }
      } else c.data = new Float64Array(bytes(raw.data));
      this.profile(c); this.cols[c.key] = c; this.order.push(c.key);
    }
    profile(c) {
      if (c.type === 'cat') { 
        const freq = new Float64Array(c.dict.length); let valid = 0; for (const k of c.codes) if (k >= 0) { freq[k]++; valid++; }
        Object.assign(c, { distinct: c.dict.length, valid, filled: valid / Math.max(1, this.n), main: valid ? Math.max(...sample(freq, 5000)) / valid : 1 });
        c.id = c.distinct > 0.9 * this.n && this.n > 12; return;
      }
      let lo = Infinity, hi = -Infinity, ints = true, valid = 0; const seen = new Set();
      for (const v of c.data) { if (v !== v) continue; valid++; if (v < lo) lo = v; if (v > hi) hi = v; if (ints && v % 1) ints = false; if (seen.size < 5000) seen.add(v); }
      const s = Float64Array.from(c.data).filter(v => v === v).sort(), iqr = quantile(s, 0.75) - quantile(s, 0.25);
      // Long tails draw badly as distributions, so such fields are suggested last there.
      Object.assign(c, { min: lo, max: hi, ints, valid, distinct: seen.size, tail: iqr ? Math.min(5, (hi - lo) / iqr / 4) : 5 });
      c.id = c.type === 'num' && ints && (ID_NAME.test(c.key) || (seen.size === valid && valid > 20 && hi - lo === valid - 1));
      // Real layers hold a few impossible years (13, 9999…): judge by the bulk of the values.
      const key = plain(c.key), year = q => { const v = quantile(s, q); return v >= 1700 && v <= 2200; };
      c.time = c.type === 'date' || (ints && seen.size > 1 && ((year(0.01) && year(0.99)) || (YEAR_NAME.test(key) && year(0.25) && year(0.75))));
      c.span = trim(s); c.additive = c.type === 'num' && !c.id && !c.time && lo >= 0 && !INTENSIVE.test(key); c.bulk = BULK.test(key);
      const asYear = c.time && c.type === 'num' && (v => (v === v && v !== null ? String(Math.round(v)) : '–'));
      c.show = asYear || (c.type === 'date' ? Fmt.day : Fmt.n); c.brief = asYear || (c.type === 'date' ? Fmt.day : Fmt.short);
    }
    /* Fields a slot accepts, best guess first. */
    fields(type, shape) {
      const all = this.order.map(k => this.cols[k]).filter(c => c.type === 'cat' ? c.distinct > 0 : c.valid > 0);
      const score = {
        num: c => (c.type !== 'num' || c.distinct < 2 ? -1 : c.id ? 1 : c.time ? (shape ? 10 : 2) : c.key[0] === '@' ? 3 : c.distinct < 6 ? 4 : c.bulk && !shape ? 11 : 10),
        cat: c => (c.distinct < 1 ? -1 : c.type === 'cat' ? (c.distinct < 2 ? 1 : c.filled < 0.5 ? 4 : c.main > 0.95 ? 5 : c.distinct <= 14 ? 12 : c.distinct <= 40 ? 9 : c.id ? 2 : 5) : c.type === 'date' ? 3 : c.id ? 0 : c.distinct <= 12 ? 6 : 1),
        time: c => (c.type === 'date' ? 10 : c.time ? 8 : -1),
        any: c => (c.type === 'cat' ? (c.distinct > 14 || c.distinct < 2 ? 3 : c.filled < 0.5 ? 4 : c.main > 0.95 ? 5 : 12) : c.type === 'num' && !c.id ? 8 : 1),
      }[type];
      if (shape) { const bias = c => score(c) - (c.type === 'num' && score(c) >= 10 && !c.time ? c.tail : 0); return all.map((c, i) => [score(c), bias(c), i, c]).filter(r => r[0] >= 0).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(r => r[3]); }
      return all.map((c, i) => [score(c), i, c]).filter(r => r[0] >= 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(r => r[2]);
    }
    num(key) { return this.cols[key].data; }
    /* Any field as categories: numbers are kept if few, otherwise cut into ranges; dates go by year or month. */
    cat(key) {
      if (this.cats.has(key)) return this.cats.get(key);
      const c = this.cols[key]; let codes, names, ordered = false;
      if (c.type === 'cat') { codes = c.codes; names = c.dict; }
      else {
        ordered = true;
        const label = c.type === 'date'
          ? (() => { const y = new Date(c.min).getUTCFullYear() !== new Date(c.max).getUTCFullYear();
              return v => { const d = new Date(v); return y ? [d.getUTCFullYear(), String(d.getUTCFullYear())] : [d.getUTCMonth(), Fmt.MONTHS[d.getUTCMonth()]]; }; })()
          : c.distinct <= 30 ? v => [v, String(v).replace('.', ',')]
            : (() => { const [lo, hi] = c.time ? c.span : [c.min, c.max], w = (hi - lo) / 6, open = c.min < lo, late = c.max > hi; return v => { const b = Math.max(0, Math.min(5, Math.floor((v - lo) / w))); return [b, open && !b ? `hasta ${c.brief(lo + w)}` : late && b === 5 ? `desde ${c.brief(lo + 5 * w)}` : `${c.brief(lo + b * w)} – ${c.brief(lo + (b + 1) * w)}`]; }; })();
        const found = new Map(); const keys = new Array(c.data.length);
        c.data.forEach((v, i) => { if (v !== v) { keys[i] = null; return; } const [k, t] = label(v); keys[i] = k; found.set(k, t); });
        const sorted = [...found.keys()].sort((a, b) => a - b), pos = new Map(sorted.map((k, i) => [k, i]));
        names = sorted.map(k => found.get(k)); codes = Int32Array.from(keys, k => (k === null ? -1 : pos.get(k)));
      }
      // Ranking over the whole layer keeps the colour of a category stable while filtering.
      const freq = new Float64Array(names.length); for (const k of codes) if (k >= 0) freq[k]++;
      const rank = names.map((_, i) => i); if (!ordered) rank.sort((a, b) => freq[b] - freq[a]);
      const slot = new Int32Array(names.length); rank.forEach((k, i) => { slot[k] = i; });
      const out = { codes, names, slot, ordered, label: c.label };
      this.cats.set(key, out); return out;
    }
  }

  const quantile = (s, q) => { if (!s.length) return NaN; const p = (s.length - 1) * q, i = Math.floor(p); return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (p - i); };
  /* Limits that keep the bulk of sorted values and leave out only far outliers. */
  const trim = s => { if (!s.length) return [0, 1]; const a = quantile(s, 0.01), b = quantile(s, 0.99), w = (b - a) / 2, r = [Math.max(s[0], a - w), Math.min(s[s.length - 1], b + w)]; return r[0] < r[1] ? r : [s[0], s[s.length - 1]]; };
  const AGG = {
    sum: ['Suma', a => { let s = 0; for (const v of a) s += v; return s; }],
    mean: ['Media', a => AGG.sum[1](a) / a.length],
    median: ['Mediana', a => quantile(Float64Array.from(a).sort(), 0.5)],
    max: ['Máximo', a => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; }],
  };
  /* rows grouped by category → [{name, slot, rows, value}] with the tail folded into "Otros". */
  function group(ds, idx, key, { measure, agg = 'sum', top = 12, keepOrder = false } = {}) {
    const c = ds.cat(key), m = measure && ds.num(measure), buckets = new Map();
    for (const i of idx) { const k = c.codes[i]; let b = buckets.get(k); if (!b) buckets.set(k, b = { k, rows: [], vals: [] }); b.rows.push(i); if (m && m[i] === m[i]) b.vals.push(m[i]); }
    const close = b => { b.value = m ? (b.vals.length ? AGG[agg][1](b.vals) : 0) : b.rows.length; return b; };
    let list = [...buckets.values()].map(b => close(Object.assign(b, { name: b.k < 0 ? NONE : c.names[b.k], slot: b.k < 0 ? 99 : c.slot[b.k] })));
    const byValue = (a, b) => b.value - a.value;
    list.sort(byValue);
    if (list.length > top) {
      const tail = list.slice(top - 1), o = { k: -2, name: `${OTHER} (${tail.length})`, slot: 99, rows: [], vals: [] };
      for (const t of tail) { for (const r of t.rows) o.rows.push(r); for (const v of t.vals) o.vals.push(v); }
      list = list.slice(0, top - 1).concat(close(o));
    }
    if (keepOrder && c.ordered) list.sort((a, b) => a.slot - b.slot);
    return list;
  }
  const extent = (a, idx) => { let lo = Infinity, hi = -Infinity; for (const i of idx) { const v = a[i]; if (v < lo) lo = v; if (v > hi) hi = v; } return lo === hi ? [lo - 0.5, hi + 0.5] : lo > hi ? [0, 1] : [lo, hi]; };
  /* Robust upper/lower limits so one outlier does not flatten a colour scale. */
  const robust = (a, idx) => { const s = Float64Array.from(idx, i => a[i]).filter(v => v === v).sort(); if (!s.length) return [0, 1]; const r = [quantile(s, 0.02), quantile(s, 0.98)]; return r[0] === r[1] ? [s[0], s[s.length - 1] === s[0] ? s[0] + 1 : s[s.length - 1]] : r; };
  function kde(vals, lo, hi, n, bw) {
    const h = new Float64Array(n), w = (hi - lo) / (n - 1), sig = Math.max(0.6, bw / w), R = Math.ceil(sig * 3.5);
    for (const v of vals) { const p = (v - lo) / w, i = Math.floor(p); if (i >= 0 && i < n) { h[i] += 1 - (p - i); if (i + 1 < n) h[i + 1] += p - i; } }
    const g = Array.from({ length: R + 1 }, (_, i) => Math.exp(-0.5 * (i / sig) ** 2)), norm = vals.length * w * (g[0] + 2 * g.slice(1).reduce((a, b) => a + b, 0)) || 1;
    return Array.from({ length: n }, (_, i) => { let s = h[i] * g[0]; for (let k = 1; k <= R; k++) s += g[k] * ((h[i - k] || 0) + (h[i + k] || 0)); return s / norm; });
  }
  const bandwidth = s => { const n = s.length; if (n < 2) return 1; const m = AGG.mean[1](s), sd = Math.sqrt(s.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1)), iqr = (quantile(s, 0.75) - quantile(s, 0.25)) / 1.34; return 0.9 * (Math.min(sd, iqr || sd) || 1) * n ** -0.2; };
  function pearson(a, b, idx) {
    let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (const i of idx) { const p = a[i], q = b[i]; if (p !== p || q !== q) continue; n++; sa += p; sb += q; }
    const ma = sa / n, mb = sb / n;
    for (const i of idx) { const p = a[i], q = b[i]; if (p !== p || q !== q) continue; aa += (p - ma) ** 2; bb += (q - mb) ** 2; ab += (p - ma) * (q - mb); }
    return { r: ab / Math.sqrt(aa * bb), slope: ab / aa, icpt: mb - (ab / aa) * ma, n };
  }
  /* Rows with a believable date, and how many were left out for being far from all the others. */
  function dated(ds, key, idx) { const c = ds.cols[key], [lo, hi] = c.span, all = idx.filter(i => c.data[i] === c.data[i]), ok = all.filter(i => c.data[i] >= lo && c.data[i] <= hi); return ok.length ? { idx: ok, out: all.length - ok.length } : { idx: all, out: 0 }; }
  /* Time axis bins shared by river, race. */
  function timeBins(ds, key, idx) {
    const c = ds.cols[key]; let [lo, hi] = extent(c.data, idx);
    if (c.type !== 'date') { lo = Math.ceil(lo); hi = Math.floor(hi); const n = hi - lo + 1; return { labels: Array.from({ length: n }, (_, i) => String(lo + i)), of: v => v - lo, unit: 'año' }; }
    const days = (hi - lo) / 864e5, a = new Date(lo), y0 = a.getUTCFullYear(), m0 = a.getUTCMonth(), b = new Date(hi);
    if (days > 365 * 7) return { labels: Array.from({ length: b.getUTCFullYear() - y0 + 1 }, (_, i) => String(y0 + i)), of: v => new Date(v).getUTCFullYear() - y0, unit: 'año' };
    if (days > 70) return { labels: Array.from({ length: (b.getUTCFullYear() - y0) * 12 + b.getUTCMonth() - m0 + 1 }, (_, i) => `${Fmt.MONTHS[(m0 + i) % 12]} ${y0 + Math.floor((m0 + i) / 12)}`), of: v => { const d = new Date(v); return (d.getUTCFullYear() - y0) * 12 + d.getUTCMonth() - m0; }, unit: 'mes' };
    const d0 = Math.floor(lo / 864e5); return { labels: Array.from({ length: Math.floor(hi / 864e5) - d0 + 1 }, (_, i) => Fmt.day((d0 + i) * 864e5)), of: v => Math.floor(v / 864e5) - d0, unit: 'día' };
  }
  /* Deterministic sample, so a chart does not flicker between redraws. */
  function sample(idx, max) { if (idx.length <= max) return idx; const s = idx.length / max; return Array.from({ length: max }, (_, i) => idx[Math.floor((i + 0.5) * s)]); }
  const noise = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

  window.Data = { Dataset, AGG, group, extent, robust, trim, dated, quantile, kde, bandwidth, pearson, timeBins, sample, noise, NONE, OTHER };
})();
