(function (global) {
  'use strict';

  const { getAqiCategory } = global.AeroPulseData;

  const METRIC_CONFIG = {
    aqi: { label: 'US AQI', unit: 'AQI', color: '#38bdf8', warnLine: 100 },
    pm25: { label: 'PM2.5', unit: 'µg/m³', color: '#f97316', warnLine: 15 },
    pm10: { label: 'PM10', unit: 'µg/m³', color: '#a855f7', warnLine: 45 },
    no2: { label: 'NO₂', unit: 'µg/m³', color: '#eab308', warnLine: 25 },
    o3: { label: 'O₃', unit: 'µg/m³', color: '#10b981', warnLine: 100 }
  };

  function renderForecastChart(container, hourly, metricKey = 'aqi') {
    if (!container) return;
    if (!hourly || !hourly.length) {
      container.innerHTML = '<p class="meta-text">No hourly forecast data available.</p>';
      return;
    }

    const cfg = METRIC_CONFIG[metricKey] || METRIC_CONFIG.aqi;
    const width = 760;
    const height = 230;
    const pad = { top: 20, right: 20, bottom: 34, left: 42 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const values = hourly.map((d) => Number(d[metricKey] ?? 0));
    const maxVal = Math.max(...values, cfg.warnLine * 1.15, 10);
    const minVal = 0;

    const xAt = (idx) => pad.left + (idx / Math.max(1, hourly.length - 1)) * plotW;
    const yAt = (val) => pad.top + plotH - ((val - minVal) / (maxVal - minVal)) * plotH;

    const points = hourly.map((d, i) => ({
      x: xAt(i),
      y: yAt(values[i]),
      val: values[i],
      label: d.hourLabel,
      aqi: d.aqi
    }));

    const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${(pad.top + plotH).toFixed(1)} L${points[0].x.toFixed(1)},${(pad.top + plotH).toFixed(1)} Z`;

    // Find cleanest point index
    let minIdx = 0;
    values.forEach((v, i) => {
      if (v < values[minIdx]) minIdx = i;
    });

    const warnY = yAt(cfg.warnLine);
    const gridTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const val = Math.round(minVal + (maxVal - minVal) * t);
      return { val, y: yAt(val) };
    });

    const svg = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="230" role="img" aria-label="24-hour ${cfg.label} forecast chart">
        <defs>
          <linearGradient id="chartAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${cfg.color}" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="${cfg.color}" stop-opacity="0.02"/>
          </linearGradient>
        </defs>

        ${gridTicks.map((g) => `
          <line x1="${pad.left}" y1="${g.y.toFixed(1)}" x2="${width - pad.right}" y2="${g.y.toFixed(1)}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="3,3" />
          <text x="${pad.left - 8}" y="${(g.y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="11" font-family="JetBrains Mono, monospace">${g.val}</text>
        `).join('')}

        ${warnY >= pad.top && warnY <= pad.top + plotH ? `
          <line x1="${pad.left}" y1="${warnY.toFixed(1)}" x2="${width - pad.right}" y2="${warnY.toFixed(1)}" stroke="#f59e0b" stroke-width="1.3" stroke-dasharray="5,4" />
          <text x="${width - pad.right - 4}" y="${(warnY - 5).toFixed(1)}" text-anchor="end" fill="#fbbf24" font-size="10.5" font-weight="600">Guideline (${cfg.warnLine})</text>
        ` : ''}

        <path d="${areaPath}" fill="url(#chartAreaGrad)" />
        <path d="${linePath}" fill="none" stroke="${cfg.color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Cleanest hour highlight -->
        <circle cx="${points[minIdx].x.toFixed(1)}" cy="${points[minIdx].y.toFixed(1)}" r="6" fill="#22c55e" stroke="#ffffff" stroke-width="2" />
        <text x="${points[minIdx].x.toFixed(1)}" y="${Math.max(pad.top + 10, points[minIdx].y - 11).toFixed(1)}" text-anchor="middle" fill="#4ade80" font-size="10.5" font-weight="700">
          Best: ${points[minIdx].label}
        </text>

        ${points.map((p, i) => {
          const catColor = metricKey === 'aqi' ? getAqiCategory(p.val).color : cfg.color;
          const showLabel = i % 3 === 0 || i === points.length - 1;
          return `
            ${showLabel ? `<text x="${p.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="#94a3b8" font-size="11">${p.label}</text>` : ''}
            <circle class="chart-hit-dot" data-idx="${i}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="${catColor}" opacity="0.88" />
            <circle class="chart-hover-target" data-idx="${i}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="12" fill="transparent" style="cursor:pointer;" />
          `;
        }).join('')}
      </svg>
      <div class="chart-tooltip hidden" id="chart-tooltip"></div>
    `;

    container.innerHTML = svg;
    const tooltip = container.querySelector('#chart-tooltip');
    const targets = container.querySelectorAll('.chart-hover-target');

    targets.forEach((el) => {
      el.addEventListener('mouseenter', () => {
        const idx = Number(el.dataset.idx);
        const pt = points[idx];
        tooltip.innerHTML = `<strong>${pt.label}</strong> • ${pt.val} ${cfg.unit}`;
        tooltip.classList.remove('hidden');
        const rect = container.getBoundingClientRect();
        const leftPct = (pt.x / width) * 100;
        const topPx = Math.max(8, (pt.y / height) * rect.height - 34);
        tooltip.style.left = `clamp(8px, calc(${leftPct}% - 44px), calc(100% - 130px))`;
        tooltip.style.top = `${topPx}px`;
      });
      el.addEventListener('mouseleave', () => {
        tooltip.classList.add('hidden');
      });
    });
  }

  global.AeroPulseCharts = {
    renderForecastChart,
    METRIC_CONFIG
  };
})(window);
