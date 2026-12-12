(function (global) {
  'use strict';

  const { getAqiCategory, POLLUTANT_META } = global.AeroPulseData;
  const { getHealthAdvisories, PROFILE_OFFSETS } = global.AeroPulseHealth;

  function summarizeForecast(hourly) {
    if (!hourly || !hourly.length) return 'No 24h forecast points are available.';
    const aqis = hourly.map((h) => h.aqi);
    const min = Math.min(...aqis);
    const max = Math.max(...aqis);
    const minSlot = hourly[aqis.indexOf(min)];
    const maxSlot = hourly[aqis.indexOf(max)];
    const next6 = hourly[Math.min(6, hourly.length - 1)];
    const trend = next6.aqi - hourly[0].aqi;
    const trendText =
      Math.abs(trend) <= 6
        ? 'steady over the next 6 hours'
        : trend > 0
          ? `trending upward (+${trend} AQI in 6h)`
          : `improving (${trend} AQI in 6h)`;

    return `Over the next 24h, AQI ranges from ${min} (${minSlot.hourLabel}) to ${max} (${maxSlot.hourLabel}), ${trendText}.`;
  }

  function buildLocalResponse(question, ctx) {
    const q = (question || '').toLowerCase();
    const r = ctx.currentReading;
    if (!r) {
      return 'Telemetry is still loading—give me a moment to fetch city air quality data.';
    }

    const cat = getAqiCategory(r.usAqi);
    const prof = PROFILE_OFFSETS[ctx.profile] || PROFILE_OFFSETS.general;
    const advisories = getHealthAdvisories(r, ctx.profile);

    // Check if user asks about a specific watchlist city by name
    const mentioned = (ctx.watchlistReadings || []).find((item) =>
      q.includes(item.city.name.toLowerCase())
    );
    if (mentioned && mentioned.city.id !== r.city.id && !q.includes('compare')) {
      const mCat = getAqiCategory(mentioned.usAqi);
      return (
        `${mentioned.city.name} is currently at ${mentioned.usAqi} US AQI (${mCat.label}).\n` +
        `• Dominant pollutant: ${mentioned.dominant} (PM2.5: ${mentioned.pollutants.pm25} µg/m³, NO₂: ${mentioned.pollutants.no2} µg/m³)\n` +
        `• Cleanest 24h window: ${mentioned.bestWindow}\n` +
        `Click ${mentioned.city.name} in the watchlist table or map to switch the full dashboard to it.`
      );
    }

    // 1. Compare cities
    if (q.includes('compare') || q.includes('watchlist') || q.includes('cleanest') || q.includes('worst') || q.includes('cities')) {
      const list = [...(ctx.watchlistReadings || [r])].sort((a, b) => a.usAqi - b.usAqi);
      const lines = list.map((item, idx) => {
        const flag = item.usAqi >= ctx.alertThreshold ? ' [ALERT]' : '';
        return `${idx + 1}. ${item.city.name}: ${item.usAqi} AQI (${getAqiCategory(item.usAqi).short}, PM2.5 ${item.pollutants.pm25} µg/m³)${flag}`;
      });
      const clean = list[0];
      const high = list[list.length - 1];
      return (
        `Watchlist comparison (cleanest to highest pollution):\n` +
        `${lines.join('\n')}\n\n` +
        `Cleanest air right now is ${clean.city.name} (${clean.usAqi} AQI), while ${high.city.name} has the heaviest load (${high.usAqi} AQI).`
      );
    }

    // 2. Running / exercise / workout
    if (q.includes('run') || q.includes('jog') || q.includes('exercis') || q.includes('cycl') || q.includes('workout') || q.includes('walk')) {
      const ex = advisories[0];
      return (
        `For ${r.city.name} (${r.usAqi} AQI — ${cat.label}) under the "${prof.label}" profile:\n` +
        `• Status: ${ex.badge}\n` +
        `• Guidance: ${ex.text}\n` +
        `• Best outdoor window today: ${r.bestWindow}.`
      );
    }

    // 3. Windows / ventilation / indoor
    if (q.includes('window') || q.includes('ventilat') || q.includes('indoor') || q.includes('purifier') || q.includes('air out')) {
      const vent = advisories[2];
      return (
        `Ventilation advice for ${r.city.name} (PM2.5: ${r.pollutants.pm25} µg/m³, AQI ${r.usAqi}):\n` +
        `• Recommendation: ${vent.badge}\n` +
        `• Details: ${vent.text}\n` +
        `• ${summarizeForecast(r.hourly)}`
      );
    }

    // 4. Mask / asthma / sensitive / protection
    if (q.includes('mask') || q.includes('n95') || q.includes('asthma') || q.includes('child') || q.includes('elder') || q.includes('safe')) {
      const mask = advisories[3];
      return (
        `Health & protection summary for ${r.city.name} (${r.usAqi} AQI, dominant ${r.dominant}):\n` +
        `• Mask guidance: ${mask.badge} — ${mask.text}\n` +
        `• Activity note (${prof.label}): ${advisories[0].text}`
      );
    }

    // 5. Main pollutant / driving air quality / why
    if (q.includes('pollutant') || q.includes('driv') || q.includes('why') || q.includes('pm2') || q.includes('no2') || q.includes('ozone') || q.includes('who')) {
      const ratios = Object.keys(POLLUTANT_META).map((k) => {
        const meta = POLLUTANT_META[k];
        const val = r.pollutants[k] || 0;
        return { label: meta.label, val, guideline: meta.guideline, ratio: val / meta.guideline };
      }).sort((a, b) => b.ratio - a.ratio);

      const top = ratios[0];
      const driverHint =
        top.label === 'PM2.5' || top.label === 'PM10'
          ? 'Fine/coarse particulates typically come from vehicle exhaust, regional smoke, construction dust, or stagnant inversion layers.'
          : top.label === 'NO₂'
            ? 'Nitrogen dioxide is strongly tied to urban road traffic and diesel combustion corridors.'
            : top.label === 'O₃'
              ? 'Ground-level ozone forms when sunlight reacts with traffic/industrial VOCs and NOx, usually peaking mid-afternoon.'
              : 'Gaseous combustion emissions are currently leading the local index.';

      return (
        `In ${r.city.name}, the primary driver right now is ${r.dominant} (${top.val} µg/m³, ${top.ratio.toFixed(1)}× the WHO ${top.guideline} µg/m³ guideline).\n` +
        `• Top readings: PM2.5 ${r.pollutants.pm25} | PM10 ${r.pollutants.pm10} | NO₂ ${r.pollutants.no2} | O₃ ${r.pollutants.o3} µg/m³\n` +
        `• Urban context: ${driverHint}`
      );
    }

    // 6. Forecast / later / tomorrow / trend
    if (q.includes('forecast') || q.includes('later') || q.includes('trend') || q.includes('today') || q.includes('tonight') || q.includes('best time')) {
      return (
        `24-hour outlook for ${r.city.name} (currently ${r.usAqi} AQI):\n` +
        `• ${summarizeForecast(r.hourly)}\n` +
        `• Cleanest 2-hour window: ${r.bestWindow}.`
      );
    }

    // Default holistic brief
    return (
      `${r.city.name} is currently at ${r.usAqi} US AQI (${cat.label}), led by ${r.dominant}.\n` +
      `• Outdoor exercise (${prof.label}): ${advisories[0].badge} — ${advisories[0].text}\n` +
      `• Cleanest window: ${r.bestWindow}\n` +
      `• ${summarizeForecast(r.hourly)}\n\n` +
      `Ask me about running, opening windows, masks, pollutant breakdown, or comparing watchlist cities!`
    );
  }

  async function askGeminiIfConfigured(question, ctx) {
    const key = (ctx.geminiApiKey || '').trim();
    if (!key) return null;

    const r = ctx.currentReading;
    const telemetrySnapshot = {
      city: r?.city?.name,
      region: r?.city?.region,
      usAqi: r?.usAqi,
      euAqi: r?.euAqi,
      dominant: r?.dominant,
      pollutants_ug_m3: r?.pollutants,
      bestWindow: r?.bestWindow,
      next12hAqi: (r?.hourly || []).slice(0, 12).map((h) => ({ time: h.hourLabel, aqi: h.aqi, pm25: h.pm25 })),
      userProfile: ctx.profile,
      alertThreshold: ctx.alertThreshold,
      watchlist: (ctx.watchlistReadings || []).map((w) => ({ city: w.city.name, aqi: w.usAqi, dominant: w.dominant }))
    };

    const prompt =
      `You are AeroPulse, an Urban Air Quality Assistant. Answer concisely (3-5 bullet points or short paragraphs) using ONLY the live telemetry below and established public-health guidance (EPA AQI / WHO).\n` +
      `Live telemetry JSON:\n${JSON.stringify(telemetrySnapshot)}\n\n` +
      `User question: ${question}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 420 }
      })
    });

    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}`);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return text || null;
  }

  async function generateReply(question, ctx) {
    if (ctx.geminiApiKey && ctx.geminiApiKey.trim()) {
      try {
        const llmText = await askGeminiIfConfigured(question, ctx);
        if (llmText) return { text: llmText, engine: 'gemini' };
      } catch {
        const local = buildLocalResponse(question, ctx);
        return {
          text: `${local}\n\n(Note: Gemini API call failed or was unreachable, so I answered using the built-in telemetry engine.)`,
          engine: 'local'
        };
      }
    }
    return { text: buildLocalResponse(question, ctx), engine: 'local' };
  }

  global.AeroPulseAssistant = {
    generateReply
  };
})(window);
