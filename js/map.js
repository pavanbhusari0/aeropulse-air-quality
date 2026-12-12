(function (global) {
  'use strict';

  const { getAqiCategory } = global.AeroPulseData;

  const TILE_PROVIDERS = [
    {
      name: 'OpenStreetMap',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenStreetMap contributors'
    },
    {
      name: 'Esri World Map',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      attribution: '&copy; Esri &amp; contributors'
    }
  ];

  let leafletMap = null;
  let leafletLayer = null;
  let tileLayer = null;
  let onCitySelectCallback = null;
  let hasFittedInitialBounds = false;
  let providerIndex = 0;
  let tileErrors = 0;
  let tileLoadedCount = 0;
  let watchdogTimer = null;
  let lastReadings = [];
  let lastSelectedId = null;
  let forcedVectorMode = false;

  function setBadgeLabel(text) {
    const badge = document.getElementById('map-mode-badge');
    if (badge) badge.textContent = text;
  }

  function clearWatchdog() {
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  }

  function switchToSvgFallback() {
    clearWatchdog();
    const leafletEl = document.getElementById('leaflet-map');
    const fallbackEl = document.getElementById('svg-fallback-map');
    if (leafletEl) leafletEl.classList.add('hidden');
    if (fallbackEl) fallbackEl.classList.remove('hidden');
    setBadgeLabel(typeof global.L !== 'undefined' ? 'Vector Map (Switch)' : 'Offline World Map');
    if (lastReadings.length) {
      renderSvgFallbackMap(lastReadings, lastSelectedId);
    }
  }

  function switchToLeafletMode() {
    const leafletEl = document.getElementById('leaflet-map');
    const fallbackEl = document.getElementById('svg-fallback-map');
    if (!leafletMap || !leafletEl) return;
    if (fallbackEl) fallbackEl.classList.add('hidden');
    leafletEl.classList.remove('hidden');
    setBadgeLabel('Interactive Map');
    setTimeout(() => {
      if (leafletMap) leafletMap.invalidateSize();
    }, 60);
    if (lastReadings.length) {
      renderMarkers(lastReadings, lastSelectedId);
    }
  }

  function loadTileProvider(idx) {
    if (!leafletMap || typeof global.L === 'undefined') return;
    clearWatchdog();

    if (idx >= TILE_PROVIDERS.length) {
      switchToSvgFallback();
      return;
    }

    providerIndex = idx;
    tileErrors = 0;
    tileLoadedCount = 0;

    if (tileLayer) {
      leafletMap.removeLayer(tileLayer);
    }

    const provider = TILE_PROVIDERS[providerIndex];
    tileLayer = global.L.tileLayer(provider.url, {
      attribution: provider.attribution,
      maxZoom: 18
    });

    tileLayer.on('tileload', () => {
      tileLoadedCount += 1;
      clearWatchdog();
    });

    tileLayer.on('tileerror', () => {
      tileErrors += 1;
      if (tileErrors >= 2 && tileLoadedCount === 0) {
        loadTileProvider(providerIndex + 1);
      }
    });

    tileLayer.addTo(leafletMap);

    // If no tile finishes within 3.5s (e.g. blocked or stalled), try next provider or vector fallback
    watchdogTimer = setTimeout(() => {
      if (tileLoadedCount === 0 && !forcedVectorMode) {
        loadTileProvider(providerIndex + 1);
      }
    }, 3500);
  }

  function initMap(onSelect) {
    onCitySelectCallback = onSelect;
    const leafletEl = document.getElementById('leaflet-map');
    const badge = document.getElementById('map-mode-badge');

    if (badge) {
      badge.addEventListener('click', () => {
        if (!leafletMap) return;
        forcedVectorMode = !forcedVectorMode;
        if (forcedVectorMode) {
          switchToSvgFallback();
        } else {
          providerIndex = 0;
          switchToLeafletMode();
          loadTileProvider(0);
        }
      });
    }

    window.addEventListener('resize', () => {
      if (leafletMap && !forcedVectorMode) {
        leafletMap.invalidateSize();
      }
    });

    if (typeof global.L !== 'undefined' && leafletEl) {
      try {
        leafletMap = global.L.map(leafletEl, {
          zoomControl: true,
          worldCopyJump: true,
          minZoom: 1
        }).setView([22, 10], 2);

        loadTileProvider(0);
        leafletLayer = global.L.layerGroup().addTo(leafletMap);
        setBadgeLabel('Interactive Map');
        setTimeout(() => {
          if (leafletMap) leafletMap.invalidateSize();
        }, 180);
        return;
      } catch {
        // Fall through to SVG fallback
      }
    }

    switchToSvgFallback();
  }

  function updateTileTheme() {
    // Theme styling is handled via CSS filter on .leaflet-tile-pane
  }

  function renderMarkers(readings, selectedCityId) {
    lastReadings = readings || [];
    lastSelectedId = selectedCityId;
    const leafletEl = document.getElementById('leaflet-map');

    if (
      !forcedVectorMode &&
      leafletMap &&
      leafletLayer &&
      leafletEl &&
      !leafletEl.classList.contains('hidden') &&
      typeof global.L !== 'undefined'
    ) {
      leafletMap.invalidateSize();
      leafletLayer.clearLayers();
      const bounds = [];

      lastReadings.forEach((r) => {
        const cat = getAqiCategory(r.usAqi);
        const isSelected = r.city.id === selectedCityId;
        const size = isSelected ? 36 : 28;
        const icon = global.L.divIcon({
          className: '',
          html: `<div class="aqi-map-marker" style="width:${size}px;height:${size}px;background:${cat.color};${isSelected ? 'transform:scale(1.12);box-shadow:0 0 0 4px rgba(56,189,248,0.45);' : ''}">${r.usAqi}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2]
        });

        const marker = global.L.marker([r.city.lat, r.city.lon], { icon });
        marker.bindTooltip(`${r.city.name}: ${r.usAqi} AQI (${cat.short})`, { direction: 'top' });
        marker.on('click', () => {
          if (onCitySelectCallback) onCitySelectCallback(r.city);
        });
        marker.addTo(leafletLayer);
        bounds.push([r.city.lat, r.city.lon]);
      });

      if (!hasFittedInitialBounds && bounds.length > 1) {
        hasFittedInitialBounds = true;
        leafletMap.fitBounds(bounds, { padding: [26, 26], maxZoom: 3 });
      }
      return;
    }

    renderSvgFallbackMap(lastReadings, selectedCityId);
  }

  function focusCity(city) {
    if (leafletMap && city && !forcedVectorMode) {
      leafletMap.flyTo([city.lat, city.lon], 5, { duration: 0.7 });
    }
  }

  function renderSvgFallbackMap(readings, selectedCityId) {
    const fallbackEl = document.getElementById('svg-fallback-map');
    if (!fallbackEl) return;

    const w = 720;
    const h = 340;
    const projectX = (lon) => ((lon + 180) / 360) * w;
    const projectY = (lat) => ((90 - lat) / 180) * h;

    const gridLines = [];
    for (let x = 60; x < w; x += 60) {
      gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="rgba(148,163,184,0.14)" />`);
    }
    for (let y = 42.5; y < h; y += 42.5) {
      gridLines.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="rgba(148,163,184,0.14)" />`);
    }

    fallbackEl.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style="display:block;background:radial-gradient(circle at 50% 45%, rgba(56,189,248,0.12), rgba(15,23,42,0.5) 75%);">
        ${gridLines.join('')}
        <!-- Continents -->
        <g fill="rgba(100,116,139,0.28)" stroke="rgba(148,163,184,0.42)" stroke-width="1.2" stroke-linejoin="round">
          <!-- North America -->
          <path d="M58,52 L138,44 L225,52 L242,76 L208,108 L185,138 L156,154 L138,142 L114,122 L84,98 Z"/>
          <!-- South America -->
          <path d="M188,170 L238,186 L264,220 L246,268 L216,308 L196,294 L190,238 L178,196 Z"/>
          <!-- Europe -->
          <path d="M326,56 L396,46 L418,68 L404,96 L362,106 L328,96 L320,76 Z"/>
          <!-- Africa -->
          <path d="M328,118 L398,118 L434,148 L442,186 L410,256 L378,266 L354,228 L342,182 L318,154 Z"/>
          <!-- Asia -->
          <path d="M408,52 L548,44 L636,68 L628,106 L588,136 L556,158 L516,162 L478,156 L444,132 L416,104 Z"/>
          <!-- Australia -->
          <path d="M558,214 L628,216 L646,254 L616,278 L566,268 Z"/>
        </g>
        ${(readings || []).map((r) => {
          const x = projectX(r.city.lon);
          const y = projectY(r.city.lat);
          const cat = getAqiCategory(r.usAqi);
          const isSelected = r.city.id === selectedCityId;
          const safeName = String(r.city.name).replace(/[&<>]/g, '');
          return `
            <g class="svg-city-pin" data-city-id="${r.city.id}" style="cursor:pointer;">
              ${isSelected ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="19" fill="none" stroke="#38bdf8" stroke-width="2.5" opacity="0.9"/>` : ''}
              <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isSelected ? 14 : 11}" fill="${cat.color}" stroke="#ffffff" stroke-width="2"/>
              <text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-size="9.5" font-weight="800" font-family="JetBrains Mono, monospace">${r.usAqi}</text>
              <text x="${x.toFixed(1)}" y="${(y + 24).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="9" font-weight="600">${safeName}</text>
              <title>${safeName}: ${r.usAqi} AQI</title>
            </g>
          `;
        }).join('')}
      </svg>
    `;

    fallbackEl.querySelectorAll('.svg-city-pin').forEach((pin) => {
      pin.addEventListener('click', () => {
        const id = pin.dataset.cityId;
        const match = (readings || []).find((r) => r.city.id === id);
        if (match && onCitySelectCallback) {
          onCitySelectCallback(match.city);
        }
      });
    });
  }

  global.AeroPulseMap = {
    initMap,
    updateTileTheme,
    renderMarkers,
    focusCity
  };
})(window);
