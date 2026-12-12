(function (global) {
  'use strict';

  const PRESET_CITIES = [
    { id: 'delhi', name: 'New Delhi', region: 'India', lat: 28.6139, lon: 77.2090, baselineAqi: 176 },
    { id: 'london', name: 'London', region: 'United Kingdom', lat: 51.5074, lon: -0.1278, baselineAqi: 38 },
    { id: 'tokyo', name: 'Tokyo', region: 'Japan', lat: 35.6762, lon: 139.6503, baselineAqi: 42 },
    { id: 'newyork', name: 'New York', region: 'United States', lat: 40.7128, lon: -74.0060, baselineAqi: 54 },
    { id: 'bengaluru', name: 'Bengaluru', region: 'India', lat: 12.9716, lon: 77.5946, baselineAqi: 72 },
    { id: 'losangeles', name: 'Los Angeles', region: 'United States', lat: 34.0522, lon: -118.2437, baselineAqi: 84 },
    { id: 'beijing', name: 'Beijing', region: 'China', lat: 39.9042, lon: 116.4074, baselineAqi: 112 },
    { id: 'paris', name: 'Paris', region: 'France', lat: 48.8566, lon: 2.3522, baselineAqi: 46 },
    { id: 'singapore', name: 'Singapore', region: 'Singapore', lat: 1.3521, lon: 103.8198, baselineAqi: 48 },
    { id: 'saopaulo', name: 'São Paulo', region: 'Brazil', lat: -23.5505, lon: -46.6333, baselineAqi: 66 },
    { id: 'nairobi', name: 'Nairobi', region: 'Kenya', lat: -1.2921, lon: 36.8219, baselineAqi: 58 },
    { id: 'mexicocity', name: 'Mexico City', region: 'Mexico', lat: 19.4326, lon: -99.1332, baselineAqi: 108 }
  ];

  const DEFAULT_WATCHLIST_IDS = ['delhi', 'london', 'tokyo', 'newyork', 'bengaluru', 'losangeles'];

  const POLLUTANT_META = {
    pm25: { key: 'pm25', label: 'PM2.5', fullName: 'Fine Particulate Matter', guideline: 15, unit: 'µg/m³' },
    pm10: { key: 'pm10', label: 'PM10', fullName: 'Coarse Particulate Matter', guideline: 45, unit: 'µg/m³' },
    no2: { key: 'no2', label: 'NO₂', fullName: 'Nitrogen Dioxide', guideline: 25, unit: 'µg/m³' },
    o3: { key: 'o3', label: 'O₃', fullName: 'Ground-Level Ozone', guideline: 100, unit: 'µg/m³' },
    so2: { key: 'so2', label: 'SO₂', fullName: 'Sulfur Dioxide', guideline: 40, unit: 'µg/m³' },
    co: { key: 'co', label: 'CO', fullName: 'Carbon Monoxide', guideline: 4000, unit: 'µg/m³' }
  };

  function getAqiCategory(aqi) {
    const val = Number(aqi) || 0;
    if (val <= 50) {
      return {
        label: 'Good',
        short: 'Good',
        color: '#22c55e',
        bg: 'rgba(34, 197, 94, 0.16)',
        textColor: '#4ade80',
        summary: 'Air quality is crisp and poses little or no health risk for urban activities.'
      };
    }
    if (val <= 100) {
      return {
        label: 'Moderate',
        short: 'Moderate',
        color: '#eab308',
        bg: 'rgba(234, 179, 8, 0.16)',
        textColor: '#facc15',
        summary: 'Acceptable air quality overall, though unusually sensitive individuals may notice mild symptoms.'
      };
    }
    if (val <= 150) {
      return {
        label: 'Unhealthy for Sensitive',
        short: 'Sensitive',
        color: '#f97316',
        bg: 'rgba(249, 115, 22, 0.18)',
        textColor: '#fb923c',
        summary: 'Sensitive groups (asthma, children, older adults) should reduce prolonged outdoor exertion.'
      };
    }
    if (val <= 200) {
      return {
        label: 'Unhealthy',
        short: 'Unhealthy',
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.18)',
        textColor: '#f87171',
        summary: 'Everyone may begin to experience respiratory irritation; shift intense exercise indoors.'
      };
    }
    if (val <= 300) {
      return {
        label: 'Very Unhealthy',
        short: 'Very Unhealthy',
        color: '#a855f7',
        bg: 'rgba(168, 85, 247, 0.18)',
        textColor: '#c084fc',
        summary: 'Health alert: elevated pollution affects the general population. Limit outdoor exposure.'
      };
    }
    return {
      label: 'Hazardous',
      short: 'Hazardous',
      color: '#be123c',
      bg: 'rgba(190, 18, 60, 0.22)',
      textColor: '#fb7185',
      summary: 'Emergency air conditions. Stay indoors with filtered air and wear an N95/FFP2 respirator outdoors.'
    };
  }

  function computeDominantPollutant(pollutants) {
    let bestKey = 'pm25';
    let bestRatio = -1;
    Object.keys(POLLUTANT_META).forEach((k) => {
      const val = Number(pollutants[k]) || 0;
      const ratio = val / POLLUTANT_META[k].guideline;
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestKey = k;
      }
    });
    return POLLUTANT_META[bestKey].label;
  }

  function seededWave(seedNum, hourIndex) {
    const x = Math.sin(seedNum * 12.9898 + hourIndex * 0.45) * 43758.5453;
    return x - Math.floor(x);
  }

  function buildMockCityReading(city) {
    const base = city.baselineAqi || 62;
    const now = new Date();
    const seed = Math.abs(Math.round((city.lat + 90) * 10 + (city.lon + 180) * 7));
    const currentHour = now.getHours();

    // Realistic diurnal pattern: morning & evening commute peaks, cleaner early afternoon / late night
    const diurnalFactor = (h) => {
      const morningPeak = Math.exp(-Math.pow((h - 8) / 2.6, 2)) * 0.22;
      const eveningPeak = Math.exp(-Math.pow((h - 20) / 3.0, 2)) * 0.26;
      const afternoonDip = -Math.exp(-Math.pow((h - 14) / 2.5, 2)) * 0.14;
      return 1 + morningPeak + eveningPeak + afternoonDip;
    };

    const hourly = [];
    for (let i = 0; i < 24; i++) {
      const dt = new Date(now.getTime() + i * 3600 * 1000);
      const h = dt.getHours();
      const jitter = (seededWave(seed, h) - 0.5) * 0.14;
      const aqi = Math.max(12, Math.round(base * (diurnalFactor(h) + jitter)));
      const pm25 = +(Math.max(3, aqi * 0.34 + (seededWave(seed + 1, h) - 0.5) * 4)).toFixed(1);
      const pm10 = +(Math.max(pm25 * 1.35, aqi * 0.62)).toFixed(1);
      const no2 = +(Math.max(6, aqi * 0.38 * (h >= 7 && h <= 21 ? 1.25 : 0.8))).toFixed(1);
      const o3 = +(Math.max(18, 42 + (h >= 11 && h <= 17 ? 42 : 8) + seededWave(seed + 2, h) * 18)).toFixed(1);
      hourly.push({
        time: dt.toISOString(),
        hourLabel: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
        aqi,
        pm25,
        pm10,
        no2,
        o3
      });
    }

    const currentSlot = hourly[0];
    const pollutants = {
      pm25: currentSlot.pm25,
      pm10: currentSlot.pm10,
      no2: currentSlot.no2,
      o3: currentSlot.o3,
      so2: +(Math.max(2, currentSlot.aqi * 0.11)).toFixed(1),
      co: +(Math.max(160, currentSlot.aqi * 5.8)).toFixed(0)
    };

    return {
      city,
      source: 'simulated',
      updatedAt: now.toISOString(),
      usAqi: currentSlot.aqi,
      euAqi: Math.max(10, Math.round(currentSlot.aqi * 0.72)),
      pollutants,
      dominant: computeDominantPollutant(pollutants),
      hourly,
      bestWindow: findBestWindow(hourly),
      localHour: currentHour
    };
  }

  function findBestWindow(hourly) {
    if (!hourly || !hourly.length) return '--';
    let minIdx = 0;
    let minAqi = Infinity;
    hourly.slice(0, 24).forEach((pt, idx) => {
      if (pt.aqi < minAqi) {
        minAqi = pt.aqi;
        minIdx = idx;
      }
    });
    const best = hourly[minIdx];
    const endHour = hourly[Math.min(minIdx + 2, hourly.length - 1)];
    return `${best.hourLabel}–${endHour.hourLabel} (${best.aqi} AQI)`;
  }

  global.AeroPulseData = {
    PRESET_CITIES,
    DEFAULT_WATCHLIST_IDS,
    POLLUTANT_META,
    getAqiCategory,
    computeDominantPollutant,
    buildMockCityReading,
    findBestWindow
  };
})(window);
