// Chart.js helpers themed from CSS variables. Chart.js is loaded as a global.
const live = new Set();

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function palette() {
  return {
    primary: cssVar('--c-primary'),
    primarySoft: cssVar('--c-primary-soft'),
    accent: cssVar('--c-accent'),
    good: cssVar('--c-good'),
    warn: cssVar('--c-warn'),
    bad: cssVar('--c-bad'),
    text: cssVar('--c-text-2'),
    grid: cssVar('--c-border'),
    series: [1, 2, 3, 4, 5, 6, 7, 8].map(i => cssVar(`--c-s${i}`)),
  };
}

export function destroyCharts() {
  for (const c of live) c.destroy();
  live.clear();
}

/** Create a chart in a <canvas>. Returns the Chart instance or null if Chart.js is missing. */
export function chart(canvas, config) {
  if (!window.Chart || !canvas) return null;
  const p = palette();
  const Chart = window.Chart;
  Chart.defaults.color = p.text;
  Chart.defaults.borderColor = p.grid;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const merged = {
    ...config,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: reduce ? false : { duration: 450 },
      plugins: { legend: { labels: { boxWidth: 12, boxHeight: 12, usePointStyle: true } }, ...(config.options?.plugins || {}) },
      ...config.options,
    },
  };
  merged.options.plugins = { legend: { labels: { boxWidth: 12, boxHeight: 12, usePointStyle: true } }, ...(config.options?.plugins || {}) };
  const c = new Chart(canvas, merged);
  live.add(c);
  return c;
}

/** Horizontal reference line (e.g. 8-hour day) drawn by a tiny inline plugin. */
export function refLinePlugin(value, label, color) {
  return {
    id: 'refline',
    afterDatasetsDraw(ch) {
      const y = ch.scales.y; const x = ch.scales.x;
      if (!y || value === null) return;
      const py = y.getPixelForValue(value);
      const ctx = ch.ctx;
      ctx.save();
      ctx.strokeStyle = color; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x.left, py); ctx.lineTo(x.right, py); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = color; ctx.font = '11px sans-serif';
      ctx.fillText(label, x.right - ctx.measureText(label).width - 4, py - 4);
      ctx.restore();
    },
  };
}

export function hoursTooltip() {
  return { callbacks: { label: ctx => `${ctx.dataset.label ? ctx.dataset.label + ': ' : ''}${ctx.parsed.y ?? ctx.parsed.x ?? ctx.parsed} h` } };
}
