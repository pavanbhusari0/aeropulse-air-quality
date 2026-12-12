(function (global) {
  'use strict';

  const {
    PRESET_CITIES,
    DEFAULT_WATCHLIST_IDS,
    POLLUTANT_META,
    getAqiCategory
  } = global.AeroPulseData;
  const { fetchCityAirQuality, searchCities, reverseLocateCity } = global.AeroPulseAPI;
  const { getHealthAdvisories } = global.AeroPulseHealth;
  const { renderForecastChart } = global.AeroPulseCharts;
  const { initMap, updateTileTheme, renderMarkers, focusCity } = global.AeroPulseMap;
  const { generateReply } = global.AeroPulseAssistant;
  const {
    initAuth,
    registerUser,
    loginUser,
    logoutUser,
    loadUserPreferences,
    saveUserPreferences,
    getDatabaseEngineName
  } = global.AeroPulseAuth;

  const STORAGE_KEY = 'aeropulse_state_v1';
  const GUEST_ACK_KEY = 'aeropulse_guest_ack_v1';

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getDefaultWatchlist() {
    return DEFAULT_WATCHLIST_IDS.map((id) => PRESET_CITIES.find((c) => c.id === id)).filter(Boolean);
  }

  const state = {
    currentUser: null,
    selectedCity: PRESET_CITIES[0],
    watchlistCities: getDefaultWatchlist(),
    readingsById: new Map(),
    profile: 'general',
    chartMetric: 'aqi',
    alertThreshold: 100,
    browserNotify: false,
    geminiApiKey: '',
    theme: 'dark',
    alertDismissedFor: null
  };

  function resetStateToDefaults(defaultProfile = 'general') {
    state.selectedCity = PRESET_CITIES[0];
    state.watchlistCities = getDefaultWatchlist();
    state.profile = defaultProfile || 'general';
    state.alertThreshold = 100;
    state.browserNotify = false;
    state.geminiApiKey = '';
    state.theme = 'dark';
    state.alertDismissedFor = null;
  }

  function applySavedPrefs(saved) {
    if (!saved) return;
    if (Array.isArray(saved.watchlistCities) && saved.watchlistCities.length) {
      state.watchlistCities = saved.watchlistCities;
    }
    if (saved.selectedCity) state.selectedCity = saved.selectedCity;
    if (saved.profile) state.profile = saved.profile;
    if (typeof saved.alertThreshold === 'number') state.alertThreshold = saved.alertThreshold;
    if (typeof saved.browserNotify === 'boolean') state.browserNotify = saved.browserNotify;
    if (typeof saved.geminiApiKey === 'string') state.geminiApiKey = saved.geminiApiKey;
    if (saved.theme === 'light' || saved.theme === 'dark') state.theme = saved.theme;
  }

  function getSerializablePrefs() {
    return {
      selectedCity: state.selectedCity,
      watchlistCities: state.watchlistCities,
      profile: state.profile,
      alertThreshold: state.alertThreshold,
      browserNotify: state.browserNotify,
      geminiApiKey: state.geminiApiKey,
      theme: state.theme
    };
  }

  async function loadPersistedState() {
    const defaultProfile = state.currentUser?.defaultProfile || 'general';
    resetStateToDefaults(defaultProfile);

    if (state.currentUser) {
      try {
        const userPrefs = await loadUserPreferences(state.currentUser.id);
        if (userPrefs) {
          applySavedPrefs(userPrefs);
        } else {
          await saveUserPreferences(state.currentUser.id, getSerializablePrefs());
        }
      } catch {
        // Ignore storage read errors
      }
      return;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      applySavedPrefs(JSON.parse(raw));
    } catch {
      // Ignore corrupt local storage
    }
  }

  function persistState() {
    const payload = getSerializablePrefs();
    if (state.currentUser) {
      saveUserPreferences(state.currentUser.id, payload).catch(() => {});
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  function applyTheme(theme, { skipPersist = false } = {}) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    updateTileTheme(theme);
    const icon = document.getElementById('theme-icon');
    if (icon) {
      icon.innerHTML =
        theme === 'light'
          ? '<circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72 1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'
          : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
    }
    if (!skipPersist) {
      persistState();
    }
  }

  function getUserInitials(name) {
    const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderAuthUI() {
    const signInBtn = document.getElementById('auth-open-btn');
    const menuWrap = document.getElementById('user-menu-wrap');
    const dropdown = document.getElementById('user-dropdown');
    if (!signInBtn || !menuWrap) return;

    if (state.currentUser) {
      signInBtn.classList.add('hidden');
      menuWrap.classList.remove('hidden');
      document.getElementById('user-avatar').textContent = getUserInitials(state.currentUser.name);
      document.getElementById('user-display-name').textContent = state.currentUser.name;
      document.getElementById('user-dropdown-name').textContent = state.currentUser.name;
      document.getElementById('user-dropdown-email').textContent = state.currentUser.email;
      document.getElementById('user-db-badge').textContent = getDatabaseEngineName();
    } else {
      signInBtn.classList.remove('hidden');
      menuWrap.classList.add('hidden');
      if (dropdown) dropdown.classList.add('hidden');
    }
  }

  function syncProfilePills() {
    document.querySelectorAll('#profile-pills .pill-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.profile === state.profile);
    });
  }

  function getSelectedReading() {
    return state.readingsById.get(state.selectedCity.id);
  }

  function getWatchlistReadings() {
    return state.watchlistCities.map((c) => state.readingsById.get(c.id)).filter(Boolean);
  }

  function updateSourcePill(reading) {
    const pill = document.getElementById('data-source-pill');
    const label = document.getElementById('data-source-label');
    if (!pill || !label || !reading) return;
    pill.classList.remove('live', 'fallback');
    if (reading.source === 'live') {
      pill.classList.add('live');
      label.textContent = 'Live • Open-Meteo';
    } else {
      pill.classList.add('fallback');
      label.textContent = 'Simulated Fallback';
    }
  }

  function renderHeroAndPollutants(reading) {
    if (!reading) return;
    const cat = getAqiCategory(reading.usAqi);

    document.getElementById('selected-city-name').textContent = reading.city.name;
    document.getElementById('selected-city-region').textContent = reading.city.region || 'Urban Station';
    const timeStr = new Date(reading.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    document.getElementById('selected-city-updated').textContent =
      `Updated ${timeStr} • ${reading.city.lat.toFixed(2)}°, ${reading.city.lon.toFixed(2)}°`;

    // Gauge animation
    const circumference = 2 * Math.PI * 74;
    const pct = Math.min(1, Math.max(0.04, reading.usAqi / 300));
    const progressEl = document.getElementById('gauge-progress');
    progressEl.style.strokeDasharray = `${circumference}`;
    progressEl.style.strokeDashoffset = `${circumference * (1 - pct)}`;
    progressEl.style.stroke = cat.color;

    document.getElementById('aqi-value').textContent = reading.usAqi;
    const catEl = document.getElementById('aqi-category');
    catEl.textContent = cat.label;
    catEl.style.background = cat.bg;
    catEl.style.color = cat.textColor;

    document.getElementById('aqi-summary-desc').textContent = cat.summary;
    document.getElementById('dominant-pollutant').textContent = reading.dominant;
    document.getElementById('eu-aqi-value').textContent = reading.euAqi;
    document.getElementById('best-window-value').textContent = reading.bestWindow;

    // Watchlist pin button
    const inWatchlist = state.watchlistCities.some((c) => c.id === reading.city.id);
    const pinBtn = document.getElementById('toggle-watchlist-btn');
    pinBtn.textContent = inWatchlist ? '★ In Watchlist' : '☆ Add to Watchlist';
    pinBtn.classList.toggle('active', inWatchlist);

    // Pollutant breakdown cards
    const grid = document.getElementById('pollutant-grid');
    grid.innerHTML = Object.keys(POLLUTANT_META)
      .map((key) => {
        const meta = POLLUTANT_META[key];
        const val = reading.pollutants[key] ?? 0;
        const ratio = val / meta.guideline;
        const barPct = Math.min(100, Math.round(ratio * 50)); // 2x WHO fills bar
        const barColor = ratio <= 1 ? '#22c55e' : ratio <= 2 ? '#eab308' : ratio <= 3.5 ? '#f97316' : '#ef4444';
        return `
          <div class="pollutant-item">
            <div class="pollutant-top">
              <span class="pollutant-name">${meta.label}</span>
              <span class="pollutant-val">${val} ${meta.unit}</span>
            </div>
            <div class="pollutant-bar-bg">
              <div class="pollutant-bar-fill" style="width:${barPct}%;background:${barColor};"></div>
            </div>
            <div class="pollutant-foot">
              <span>${meta.fullName}</span>
              <span>WHO: ${meta.guideline}</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderHealthSection(reading) {
    if (!reading) return;
    const tiles = getHealthAdvisories(reading, state.profile);
    const container = document.getElementById('health-advisory-grid');
    container.innerHTML = tiles
      .map(
        (t) => `
      <div class="health-tile">
        <div class="health-tile-head">
          <span class="health-tile-title">${t.title}</span>
          <span class="status-tag status-${t.status}">${t.badge}</span>
        </div>
        <p class="health-tile-body">${t.text}</p>
      </div>
    `
      )
      .join('');
  }

  function renderComparisonTable() {
    document.getElementById('threshold-display').textContent = state.alertThreshold;
    const tbody = document.getElementById('comparison-tbody');
    const readings = getWatchlistReadings().sort((a, b) => b.usAqi - a.usAqi);

    tbody.innerHTML = readings
      .map((r) => {
        const cat = getAqiCategory(r.usAqi);
        const isSelected = r.city.id === state.selectedCity.id;
        const isAlert = r.usAqi >= state.alertThreshold;
        return `
          <tr class="compare-row ${isSelected ? 'selected' : ''}" data-city-id="${r.city.id}">
            <td>
              <strong>${escapeHtml(r.city.name)}</strong>
              <div class="meta-text">${escapeHtml(r.city.region || '')}</div>
            </td>
            <td><span class="aqi-badge" style="background:${cat.bg};color:${cat.textColor};">${r.usAqi}</span></td>
            <td style="font-family:'JetBrains Mono',monospace;">${r.pollutants.pm25}</td>
            <td>${r.dominant}</td>
            <td>${isAlert ? '<span class="status-tag status-avoid">Alert</span>' : `<span class="status-tag status-good">${cat.short}</span>`}</td>
            <td>
              <button class="icon-btn remove-watch-btn" data-remove-id="${r.city.id}" title="Remove from watchlist" style="width:26px;height:26px;">✕</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.compare-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.remove-watch-btn')) return;
        const city = state.watchlistCities.find((c) => c.id === row.dataset.cityId);
        if (city) selectCity(city);
      });
    });

    tbody.querySelectorAll('.remove-watch-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.removeId;
        if (state.watchlistCities.length <= 1) return;
        state.watchlistCities = state.watchlistCities.filter((c) => c.id !== id);
        if (state.selectedCity.id === id) {
          state.selectedCity = state.watchlistCities[0];
        }
        persistState();
        renderAll();
      });
    });
  }

  function evaluateAlerts() {
    const banner = document.getElementById('alert-banner');
    const textEl = document.getElementById('alert-banner-text');
    const exceeded = getWatchlistReadings().filter((r) => r.usAqi >= state.alertThreshold);
    const selected = getSelectedReading();
    if (selected && selected.usAqi >= state.alertThreshold && !exceeded.some((e) => e.city.id === selected.city.id)) {
      exceeded.unshift(selected);
    }

    const signature = exceeded.map((e) => `${e.city.id}:${e.usAqi}`).join('|');
    if (!exceeded.length || state.alertDismissedFor === signature) {
      banner.classList.add('hidden');
      return;
    }

    const summary = exceeded.map((e) => `${e.city.name} (${e.usAqi} AQI)`).join(', ');
    textEl.textContent = `Threshold (${state.alertThreshold} AQI) exceeded in: ${summary}. Consider limiting outdoor exertion.`;
    banner.classList.remove('hidden');

    if (state.browserNotify && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('AeroPulse Pollution Alert', {
          body: `Threshold (${state.alertThreshold} AQI) exceeded in ${summary}.`
        });
      } catch {
        // Ignore notification failures
      }
    }
  }

  function renderAll() {
    syncProfilePills();
    renderAuthUI();
    const reading = getSelectedReading();
    updateSourcePill(reading);
    renderHeroAndPollutants(reading);
    renderHealthSection(reading);
    if (reading) {
      renderForecastChart(document.getElementById('forecast-chart-container'), reading.hourly, state.chartMetric);
    }
    renderComparisonTable();

    // Combine watchlist + selected for map markers
    const mapReadings = [...getWatchlistReadings()];
    if (reading && !mapReadings.some((r) => r.city.id === reading.city.id)) {
      mapReadings.push(reading);
    }
    renderMarkers(mapReadings, state.selectedCity.id);
    evaluateAlerts();

    const modeLabel = document.getElementById('assistant-mode-label');
    if (modeLabel) {
      modeLabel.textContent = state.geminiApiKey.trim()
        ? 'Gemini 2.5 Flash (Live Telemetry)'
        : 'Context-Aware Local Engine';
    }
  }

  async function selectCity(city, { forceRefresh = false } = {}) {
    state.selectedCity = city;
    persistState();
    focusCity(city);
    const reading = await fetchCityAirQuality(city, { forceRefresh });
    state.readingsById.set(city.id, reading);
    renderAll();
  }

  async function loadAllData({ forceRefresh = false } = {}) {
    const uniqueCities = [...state.watchlistCities];
    if (!uniqueCities.some((c) => c.id === state.selectedCity.id)) {
      uniqueCities.unshift(state.selectedCity);
    }

    await Promise.all(
      uniqueCities.map(async (city) => {
        const reading = await fetchCityAirQuality(city, { forceRefresh });
        state.readingsById.set(city.id, reading);
      })
    );
    renderAll();
  }

  function appendChatMessage(role, text) {
    const box = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = `chat-msg ${role}`;
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  async function handleChatSubmit(text) {
    const q = (text || '').trim();
    if (!q) return;
    appendChatMessage('user', q);

    const thinkingDiv = document.createElement('div');
    thinkingDiv.className = 'chat-msg bot';
    thinkingDiv.textContent = 'Analyzing live air quality telemetry...';
    const box = document.getElementById('chat-messages');
    box.appendChild(thinkingDiv);
    box.scrollTop = box.scrollHeight;

    const reply = await generateReply(q, {
      currentReading: getSelectedReading(),
      watchlistReadings: getWatchlistReadings(),
      profile: state.profile,
      alertThreshold: state.alertThreshold,
      geminiApiKey: state.geminiApiKey
    });

    thinkingDiv.textContent = reply.text;
    box.scrollTop = box.scrollHeight;
  }

  function setupEventListeners() {
    // Search autocomplete
    const searchInput = document.getElementById('city-search');
    const dropdown = document.getElementById('search-results');
    let searchTimer = null;

    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const val = searchInput.value.trim();
      if (!val) {
        dropdown.classList.add('hidden');
        return;
      }
      searchTimer = setTimeout(async () => {
        const matches = await searchCities(val);
        if (!matches.length) {
          dropdown.innerHTML = '<div class="search-item"><span class="meta-text">No matching cities found</span></div>';
        } else {
          dropdown.innerHTML = matches
            .map(
              (c, idx) => `
            <div class="search-item" data-idx="${idx}">
              <strong>${escapeHtml(c.name)}</strong>
              <span class="search-item-meta">${escapeHtml(c.region || `${c.lat.toFixed(1)}, ${c.lon.toFixed(1)}`)}</span>
            </div>
          `
            )
            .join('');

          dropdown.querySelectorAll('.search-item[data-idx]').forEach((el) => {
            el.addEventListener('click', () => {
              const chosen = matches[Number(el.dataset.idx)];
              searchInput.value = '';
              dropdown.classList.add('hidden');
              selectCity(chosen);
            });
          });
        }
        dropdown.classList.remove('hidden');
      }, 240);
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search-wrap')) {
        dropdown.classList.add('hidden');
      }
    });

    // Geolocation
    document.getElementById('geo-btn').addEventListener('click', () => {
      if (!navigator.geolocation) {
        appendChatMessage('bot', 'Geolocation is not supported by your browser.');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const city = await reverseLocateCity(pos.coords.latitude, pos.coords.longitude);
          selectCity(city);
        },
        () => {
          appendChatMessage('bot', 'Location permission was declined or unavailable. You can search any city above.');
        }
      );
    });

    // Refresh
    document.getElementById('refresh-btn').addEventListener('click', () => {
      loadAllData({ forceRefresh: true });
    });

    // Theme toggle
    document.getElementById('theme-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });

    // Watchlist toggle for selected city
    document.getElementById('toggle-watchlist-btn').addEventListener('click', () => {
      const idx = state.watchlistCities.findIndex((c) => c.id === state.selectedCity.id);
      if (idx >= 0) {
        if (state.watchlistCities.length > 1) {
          state.watchlistCities.splice(idx, 1);
        }
      } else {
        state.watchlistCities.unshift(state.selectedCity);
      }
      persistState();
      renderAll();
    });

    // Reset watchlist
    document.getElementById('reset-watchlist-btn').addEventListener('click', () => {
      state.watchlistCities = DEFAULT_WATCHLIST_IDS.map((id) => PRESET_CITIES.find((c) => c.id === id)).filter(Boolean);
      persistState();
      loadAllData();
    });

    // Sensitivity profile pills
    document.querySelectorAll('#profile-pills .pill-btn').forEach((btn) => {
      if (btn.dataset.profile === state.profile) btn.classList.add('active');
      else btn.classList.remove('active');

      btn.addEventListener('click', () => {
        document.querySelectorAll('#profile-pills .pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.profile = btn.dataset.profile;
        persistState();
        renderHealthSection(getSelectedReading());
      });
    });

    // Chart metric tabs
    document.querySelectorAll('#chart-metric-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#chart-metric-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.chartMetric = btn.dataset.metric;
        const r = getSelectedReading();
        if (r) {
          renderForecastChart(document.getElementById('forecast-chart-container'), r.hourly, state.chartMetric);
        }
      });
    });

    // Alert dismiss
    document.getElementById('dismiss-alert-btn').addEventListener('click', () => {
      const exceeded = getWatchlistReadings().filter((r) => r.usAqi >= state.alertThreshold);
      state.alertDismissedFor = exceeded.map((e) => `${e.city.id}:${e.usAqi}`).join('|');
      document.getElementById('alert-banner').classList.add('hidden');
    });

    // Settings modal
    const modal = document.getElementById('settings-modal');
    const threshInput = document.getElementById('alert-threshold-input');
    const threshVal = document.getElementById('alert-threshold-val');
    const notifyToggle = document.getElementById('browser-notify-toggle');
    const geminiInput = document.getElementById('gemini-key-input');

    document.getElementById('settings-btn').addEventListener('click', () => {
      threshInput.value = state.alertThreshold;
      threshVal.textContent = state.alertThreshold;
      notifyToggle.checked = state.browserNotify;
      geminiInput.value = state.geminiApiKey;
      modal.classList.remove('hidden');
    });

    threshInput.addEventListener('input', () => {
      threshVal.textContent = threshInput.value;
    });

    document.getElementById('close-settings-btn').addEventListener('click', () => {
      modal.classList.add('hidden');
    });

    document.getElementById('save-settings-btn').addEventListener('click', async () => {
      state.alertThreshold = Number(threshInput.value) || 100;
      state.browserNotify = notifyToggle.checked;
      state.geminiApiKey = geminiInput.value.trim();
      state.alertDismissedFor = null;
      if (state.browserNotify && 'Notification' in window && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {}
      }
      persistState();
      modal.classList.add('hidden');
      renderAll();
    });

    // Chat form & quick chips
    document.getElementById('chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('chat-input');
      const val = input.value;
      input.value = '';
      handleChatSubmit(val);
    });

    document.querySelectorAll('#quick-prompts .chip-btn').forEach((chip) => {
      chip.addEventListener('click', () => handleChatSubmit(chip.dataset.prompt));
    });

    document.getElementById('clear-chat-btn').addEventListener('click', () => {
      document.getElementById('chat-messages').innerHTML = '';
      appendChatMessage('bot', 'Chat cleared. Ask me anything about current AQI, cleanest windows, workouts, or city comparisons.');
    });

    // Auth Modal & User Account Menu
    const authModal = document.getElementById('auth-modal');
    const authError = document.getElementById('auth-error');
    const loginTab = document.getElementById('auth-tab-login');
    const registerTab = document.getElementById('auth-tab-register');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const userMenuBtn = document.getElementById('user-menu-btn');
    const userDropdown = document.getElementById('user-dropdown');

    function showAuthFeedback(msg, kind = 'error') {
      if (!msg) {
        authError.textContent = '';
        authError.classList.add('hidden');
        authError.classList.remove('error', 'success');
      } else {
        authError.textContent = msg;
        authError.classList.remove('hidden', 'error', 'success');
        authError.classList.add(kind);
      }
    }

    function setAuthTab(tab, { preserveFeedback = false } = {}) {
      const isLogin = tab === 'login';
      loginTab.classList.toggle('active', isLogin);
      loginTab.setAttribute('aria-selected', String(isLogin));
      registerTab.classList.toggle('active', !isLogin);
      registerTab.setAttribute('aria-selected', String(!isLogin));
      loginForm.classList.toggle('hidden', !isLogin);
      registerForm.classList.toggle('hidden', isLogin);
      if (!preserveFeedback) showAuthFeedback('');
    }

    function openAuthModal(tab = 'login') {
      setAuthTab(tab);
      authModal.classList.remove('hidden');
      if (userDropdown) userDropdown.classList.add('hidden');
    }

    function closeAuthModal({ markGuest = false } = {}) {
      authModal.classList.add('hidden');
      showAuthFeedback('');
      if (markGuest) {
        try {
          sessionStorage.setItem(GUEST_ACK_KEY, '1');
        } catch {}
      }
    }

    async function completeAuthTransition(user, greetingText) {
      state.currentUser = user;
      closeAuthModal();
      await loadPersistedState();
      applyTheme(state.theme, { skipPersist: true });
      focusCity(state.selectedCity);
      await loadAllData();
      if (greetingText) {
        appendChatMessage('bot', greetingText);
      }
    }

    document.getElementById('auth-open-btn').addEventListener('click', () => openAuthModal('login'));
    document.getElementById('close-auth-btn').addEventListener('click', () => closeAuthModal({ markGuest: true }));
    document.getElementById('guest-continue-btn').addEventListener('click', () => closeAuthModal({ markGuest: true }));
    document.getElementById('guest-continue-reg-btn').addEventListener('click', () => closeAuthModal({ markGuest: true }));

    loginTab.addEventListener('click', () => setAuthTab('login'));
    registerTab.addEventListener('click', () => setAuthTab('register'));

    document.getElementById('demo-fill-btn').addEventListener('click', async () => {
      document.getElementById('login-email').value = 'demo@aeropulse.app';
      document.getElementById('login-password').value = 'aeropulse123';
      document.getElementById('login-remember').checked = true;
      showAuthFeedback('');
      try {
        const user = await loginUser({
          email: 'demo@aeropulse.app',
          password: 'aeropulse123',
          remember: true
        });
        await completeAuthTransition(user, `Signed in as ${user.name}. Your personal watchlist and profile are synced with Supabase.`);
      } catch (err) {
        showAuthFeedback(err.message || 'Could not sign in with demo account.');
      }
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      showAuthFeedback('');
      const submitBtn = loginForm.querySelector('button[type="submit"]');
      const email = document.getElementById('login-email').value;
      const password = document.getElementById('login-password').value;
      const remember = document.getElementById('login-remember').checked;

      if (submitBtn) submitBtn.disabled = true;
      try {
        const user = await loginUser({ email, password, remember });
        loginForm.reset();
        document.getElementById('login-remember').checked = remember;
        await completeAuthTransition(user, `Welcome back, ${user.name}! Loaded your saved watchlist and alert preferences from Supabase.`);
      } catch (err) {
        showAuthFeedback(err.message || 'Sign in failed.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      showAuthFeedback('');
      const submitBtn = registerForm.querySelector('button[type="submit"]');
      const name = document.getElementById('reg-name').value;
      const email = document.getElementById('reg-email').value;
      const password = document.getElementById('reg-password').value;
      const confirm = document.getElementById('reg-confirm').value;
      const defaultProfile = document.getElementById('reg-profile').value;

      if (password !== confirm) {
        showAuthFeedback('Passwords do not match.');
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      try {
        const result = await registerUser({ name, email, password, defaultProfile, remember: true });
        registerForm.reset();
        if (result.confirmationRequired) {
          document.getElementById('login-email').value = result.email;
          setAuthTab('login', { preserveFeedback: true });
          showAuthFeedback(
            `Account created for ${result.email}! Please check your email inbox to confirm your address, then sign in.`,
            'success'
          );
        } else {
          await completeAuthTransition(
            result.user,
            `Account created for ${result.user.name}! Your watchlist, theme, and health profile are saved in ${getDatabaseEngineName()}.`
          );
        }
      } catch (err) {
        showAuthFeedback(err.message || 'Registration failed.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    userMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = !userDropdown.classList.contains('hidden');
      userDropdown.classList.toggle('hidden', isOpen);
      userMenuBtn.setAttribute('aria-expanded', String(!isOpen));
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#user-menu-wrap') && userDropdown) {
        userDropdown.classList.add('hidden');
        userMenuBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.getElementById('switch-account-btn').addEventListener('click', () => {
      openAuthModal('login');
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
      await logoutUser();
      await completeAuthTransition(null, 'You have signed out. Now browsing in guest mode.');
    });
  }

  async function init() {
    state.currentUser = await initAuth();
    await loadPersistedState();
    applyTheme(state.theme, { skipPersist: true });
    initMap((city) => selectCity(city));
    setupEventListeners();
    renderAuthUI();
    syncProfilePills();

    const greeting = state.currentUser
      ? `Welcome back to AeroPulse, ${state.currentUser.name}! Your saved watchlist and health profile are loaded.`
      : 'Welcome to AeroPulse! I track live city air quality, pollutant guidelines, and 24-hour forecasts. Sign in to save personal watchlists or continue as a guest.';
    appendChatMessage('bot', greeting);

    await loadAllData();

    let guestAck = false;
    try {
      guestAck = sessionStorage.getItem(GUEST_ACK_KEY) === '1';
    } catch {}
    if (!state.currentUser && !guestAck) {
      document.getElementById('auth-modal').classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
