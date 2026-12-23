/* Themes, colour ramps and number formatting. */
(function () {
  const dark = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
  const light = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const themes = {
    noche: { label: 'Noche', dark: true, bg: '#10151c', panel: '#171e27', raise: '#212a35', ink: '#eef2f6', mute: '#93a0ae', line: '#2a3440', other: '#5d6975', cats: dark },
    abisal: { label: 'Abisal', dark: true, bg: '#071a1f', panel: '#0d252b', raise: '#15333a', ink: '#e9f5f3', mute: '#86a5a6', line: '#1c3c43', other: '#547175', cats: dark },
    papel: { label: 'Papel', dark: false, bg: '#ffffff', panel: '#f3f5f7', raise: '#e6eaee', ink: '#17202a', mute: '#5d6a77', line: '#dde2e7', other: '#a3adb7', cats: light },
  };
  // Dark end first. On light themes the ramp is flipped so that "more" is always further from the background.
  const ramps = {
    brasa: { label: 'Brasa', stops: ['#64203a', '#9a2b3f', '#cc402e', '#e96f24', '#f7ab42', '#fde7ab'] },
    hielo: { label: 'Hielo', stops: ['#174a90', '#1b64be', '#338ced', '#6aabf1', '#a5cdf8', '#e0eeff'] },
    liquen: { label: 'Liquen', stops: ['#125653', '#10695f', '#1c8f79', '#51b58e', '#97d9a5', '#e4f7c4'] },
    ciruela: { label: 'Ciruela', stops: ['#4d2673', '#672d84', '#9c4490', '#cc658d', '#ed978f', '#fcd8bd'] },
  };
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => { const p = hex(a), q = hex(b); return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const alpha = (h, a) => `rgba(${hex(h).join(',')},${a})`;

  function make(themeKey, rampKey) {
    const t = themes[themeKey] || themes.noche;
    const s = (ramps[rampKey] || ramps.brasa).stops;
    const ramp = t.dark ? s : s.slice(0, 5).reverse();
    const at = v => {
      const x = Math.max(0, Math.min(1, isFinite(v) ? v : 0)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x));
      return mix(ramp[i], ramp[i + 1], x - i);
    };
    return Object.assign({ key: themeKey, ramp, at, accent: at(0.62), hot: at(0.85) }, t);
  }

  const nf = (d, extra) => new Intl.NumberFormat('es-ES', Object.assign({ maximumFractionDigits: d, useGrouping: true }, extra));
  const compact = nf(1, { notation: 'compact' });
  const fmt = v => {
    if (v == null || !isFinite(v)) return '–';
    const a = Math.abs(v);
    return nf(a >= 100 || a === 0 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3).format(v);
  };
  const short = v => (Math.abs(v) >= 1e4 ? compact.format(v) : fmt(v));
  const key = v => short(Math.abs(v) >= 10 ? Math.round(v) : v); // legend limits: no spurious decimals
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const day = ms => { const d = new Date(ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  window.Theme = { themes, ramps, make, mix, alpha, hex };
  window.Fmt = { n: fmt, short, key, day, esc, MONTHS };
})();
