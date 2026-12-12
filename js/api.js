(function (global) {
  'use strict';

  const { computeDominantPollutant, buildMockCityReading, findBestWindow, PRESET_CITIES } = global.AeroPulseData;

  const CACHE_TTL_MS = 5 * 60 * 1000;
  const readingCache = new Map();

  async function fetchWithTimeout(url, timeoutMs = 6500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function formatHourLabel(isoString) {
    // Open-Meteo returns local timestamps like "2026-12-05T19:00"
    const match = String(isoString).match(/T(\d{2}:\d{2})/);
    if (match) return match[1];
    const d = new Date(isoString);
    return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function normalizeOpenMeteoResponse(city, json) {
    const cur = json.current || {};
    const hr = json.hourly || {};
    const times = hr.time || [];

    // Find the hourly index closest to current time
    const curTimeStr = cur.time || '';
    let startIdx = times.findIndex((t) => t >= curTimeStr);
    if (startIdx < 0) startIdx = 0;

    const hourly = [];
    for (let i = startIdx; i < Math.min(times.length, startIdx + 24); i++) {
      hourly.push({
        time: times[i],
        hourLabel: formatHourLabel(times[i]),
        aqi: Math.round(Number(hr.us_aqi?.[i] ?? cur.us_aqi ?? 50)),
        pm25: +(Number(hr.pm2_5?.[i] ?? cur.pm2_5 ?? 12)).toFixed(1),
        pm10: +(Number(hr.pm10?.[i] ?? cur.pm10 ?? 22)).toFixed(1),
        no2: +(Number(hr.nitrogen_dioxide?.[i] ?? cur.nitrogen_dioxide ?? 18)).toFixed(1),
        o3: +(Number(hr.ozone?.[i] ?? cur.ozone ?? 45)).toFixed(1)
      });
    }

    const pollutants = {
      pm25: +(Number(cur.pm2_5 ?? hourly[0]?.pm25 ?? 12)).toFixed(1),
      pm10: +(Number(cur.pm10 ?? hourly[0]?.pm10 ?? 22)).toFixed(1),
      no2: +(Number(cur.nitrogen_dioxide ?? hourly[0]?.no2 ?? 18)).toFixed(1),
      o3: +(Number(cur.ozone ?? hourly[0]?.o3 ?? 45)).toFixed(1),
      so2: +(Number(cur.sulphur_dioxide ?? 4)).toFixed(1),
      co: Math.round(Number(cur.carbon_monoxide ?? 260))
    };

    const usAqi = Math.round(Number(cur.us_aqi ?? hourly[0]?.aqi ?? 50));
    const euAqi = Math.round(Number(cur.european_aqi ?? usAqi * 0.72));

    return {
      city,
      source: 'live',
      updatedAt: new Date().toISOString(),
      usAqi,
      euAqi,
      pollutants,
      dominant: computeDominantPollutant(pollutants),
      hourly,
      bestWindow: findBestWindow(hourly)
    };
  }

  async function fetchCityAirQuality(city, { forceRefresh = false } = {}) {
    const cacheKey = `${city.id}:${city.lat.toFixed(2)},${city.lon.toFixed(2)}`;
    const cached = readingCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.data;
    }

    const url =
      `https://air-quality-api.open-meteo.com/v1/air-quality` +
      `?latitude=${encodeURIComponent(city.lat)}` +
      `&longitude=${encodeURIComponent(city.lon)}` +
      `&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone` +
      `&hourly=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone` +
      `&timezone=auto&forecast_days=2`;

    try {
      const json = await fetchWithTimeout(url);
      const reading = normalizeOpenMeteoResponse(city, json);
      readingCache.set(cacheKey, { ts: Date.now(), data: reading });
      return reading;
    } catch (err) {
      const fallback = buildMockCityReading(city);
      readingCache.set(cacheKey, { ts: Date.now(), data: fallback });
      return fallback;
    }
  }

  async function searchCities(query) {
    const q = (query || '').trim();
    if (!q) return [];

    const localMatches = PRESET_CITIES.filter(
      (c) => c.name.toLowerCase().includes(q.toLowerCase()) || c.region.toLowerCase().includes(q.toLowerCase())
    );

    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
      const data = await fetchWithTimeout(url, 4500);
      const remote = (data.results || []).map((r) => ({
        id: `geo-${r.id || `${r.latitude.toFixed(2)}-${r.longitude.toFixed(2)}`}`,
        name: r.name,
        region: [r.admin1, r.country].filter(Boolean).join(', '),
        lat: r.latitude,
        lon: r.longitude,
        baselineAqi: 58
      }));

      // Deduplicate by name + close coordinates
      const merged = [...remote];
      localMatches.forEach((loc) => {
        const exists = merged.some(
          (m) => m.name.toLowerCase() === loc.name.toLowerCase() && Math.abs(m.lat - loc.lat) < 0.5
        );
        if (!exists) merged.unshift(loc);
      });
      return merged.slice(0, 7);
    } catch {
      return localMatches;
    }
  }

  async function reverseLocateCity(lat, lon) {
    // Open-Meteo doesn't provide reverse geocoding directly without Nominatim;
    // try OpenStreetMap Nominatim with graceful fallback to coordinates label.
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
      const data = await fetchWithTimeout(url, 4500);
      const addr = data.address || {};
      const cityName = addr.city || addr.town || addr.village || addr.suburb || 'Current Location';
      const region = [addr.state, addr.country].filter(Boolean).join(', ') || 'GPS Location';
      return {
        id: `gps-${lat.toFixed(2)}-${lon.toFixed(2)}`,
        name: cityName,
        region,
        lat,
        lon,
        baselineAqi: 55
      };
    } catch {
      return {
        id: `gps-${lat.toFixed(2)}-${lon.toFixed(2)}`,
        name: 'Current Location',
        region: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
        lat,
        lon,
        baselineAqi: 55
      };
    }
  }

  global.AeroPulseAPI = {
    fetchCityAirQuality,
    searchCities,
    reverseLocateCity
  };
})(window);
