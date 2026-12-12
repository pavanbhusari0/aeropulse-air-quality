(function (global) {
  'use strict';

  const SUPABASE_URL = 'https://lokdkophjmdjwxvkxgwe.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_qd19IHDYMyg8Rcqa7z5gAw_4g0U6Bxf';
  const REMEMBER_PREF_KEY = 'aeropulse_remember_session_v1';

  let supabaseClient = null;

  function shouldRememberSession() {
    try {
      return localStorage.getItem(REMEMBER_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  }

  function setRememberPreference(remember) {
    try {
      localStorage.setItem(REMEMBER_PREF_KEY, remember ? '1' : '0');
    } catch {}
  }

  const adaptiveStorage = {
    getItem(key) {
      try {
        return sessionStorage.getItem(key) ?? localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        if (shouldRememberSession()) {
          localStorage.setItem(key, value);
          sessionStorage.removeItem(key);
        } else {
          sessionStorage.setItem(key, value);
          localStorage.removeItem(key);
        }
      } catch {}
    },
    removeItem(key) {
      try {
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
      } catch {}
    }
  };

  function getClient() {
    if (supabaseClient) return supabaseClient;
    if (!global.supabase || typeof global.supabase.createClient !== 'function') {
      throw new Error('Supabase client library failed to load. Please check your internet connection.');
    }
    supabaseClient = global.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: adaptiveStorage
      }
    });
    return supabaseClient;
  }

  function mapAuthUser(authUser, profileRow) {
    if (!authUser) return null;
    const meta = authUser.user_metadata || {};
    return {
      id: authUser.id,
      name: profileRow?.display_name || meta.display_name || authUser.email?.split('@')[0] || 'User',
      email: profileRow?.email || authUser.email || '',
      defaultProfile: profileRow?.default_profile || meta.default_profile || 'general',
      createdAt: profileRow?.created_at || authUser.created_at
    };
  }

  async function ensureProfileRecord(authUser) {
    if (!authUser) return null;
    const client = getClient();

    const { data: existing, error: selectErr } = await client
      .from('profiles')
      .select('id, display_name, email, default_profile, created_at')
      .eq('id', authUser.id)
      .maybeSingle();

    if (!selectErr && existing) {
      return existing;
    }

    const meta = authUser.user_metadata || {};
    const displayName = String(meta.display_name || authUser.email?.split('@')[0] || 'User').trim();
    const safeName = displayName.length >= 2 ? displayName : 'AeroPulse User';
    const allowedProfiles = ['general', 'athlete', 'sensitive', 'family'];
    const defaultProfile = allowedProfiles.includes(meta.default_profile) ? meta.default_profile : 'general';

    const { data: inserted, error: upsertErr } = await client
      .from('profiles')
      .upsert(
        {
          id: authUser.id,
          display_name: safeName,
          email: authUser.email || '',
          default_profile: defaultProfile
        },
        { onConflict: 'id' }
      )
      .select('id, display_name, email, default_profile, created_at')
      .single();

    if (upsertErr) {
      return {
        id: authUser.id,
        display_name: safeName,
        email: authUser.email || '',
        default_profile: defaultProfile,
        created_at: authUser.created_at
      };
    }
    return inserted;
  }

  async function initAuth() {
    try {
      getClient();
      return await getCurrentUser();
    } catch {
      return null;
    }
  }

  async function getCurrentUser() {
    const client = getClient();
    const { data: sessionData, error: sessionErr } = await client.auth.getSession();
    if (sessionErr || !sessionData?.session) return null;

    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData?.user) return null;

    const profileRow = await ensureProfileRecord(userData.user);
    return mapAuthUser(userData.user, profileRow);
  }

  async function registerUser({ name, email, password, defaultProfile = 'general', remember = true }) {
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');

    if (cleanName.length < 2) {
      throw new Error('Please enter your display name (at least 2 characters).');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (cleanPassword.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }

    setRememberPreference(remember);
    const client = getClient();
    const redirectTo = global.location && global.location.origin && global.location.origin !== 'null'
      ? global.location.origin
      : undefined;

    const { data, error } = await client.auth.signUp({
      email: cleanEmail,
      password: cleanPassword,
      options: {
        data: {
          display_name: cleanName,
          default_profile: defaultProfile
        },
        ...(redirectTo ? { emailRedirectTo: redirectTo } : {})
      }
    });

    if (error) {
      throw new Error(error.message || 'Could not create account.');
    }

    // When email confirmation is required, Supabase returns user without an active session
    if (!data?.session) {
      return {
        user: null,
        confirmationRequired: true,
        email: cleanEmail
      };
    }

    const profileRow = await ensureProfileRecord(data.user);
    return {
      user: mapAuthUser(data.user, profileRow),
      confirmationRequired: false,
      email: cleanEmail
    };
  }

  async function loginUser({ email, password, remember = true }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');

    if (!cleanEmail || !cleanPassword) {
      throw new Error('Please enter both email and password.');
    }

    setRememberPreference(remember);
    const client = getClient();
    const { data, error } = await client.auth.signInWithPassword({
      email: cleanEmail,
      password: cleanPassword
    });

    if (error) {
      throw new Error(error.message || 'Invalid email or password.');
    }

    const profileRow = await ensureProfileRecord(data.user);
    return mapAuthUser(data.user, profileRow);
  }

  async function logoutUser() {
    const client = getClient();
    await client.auth.signOut();
  }

  async function loadUserPreferences(userId) {
    if (!userId) return null;
    const client = getClient();
    const { data, error } = await client
      .from('user_preferences')
      .select('selected_city, watchlist_cities, profile, alert_threshold, browser_notify, gemini_api_key, theme, updated_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) return null;

    return {
      selectedCity: data.selected_city || null,
      watchlistCities: Array.isArray(data.watchlist_cities) ? data.watchlist_cities : [],
      profile: data.profile || 'general',
      alertThreshold: typeof data.alert_threshold === 'number' ? data.alert_threshold : 100,
      browserNotify: Boolean(data.browser_notify),
      geminiApiKey: data.gemini_api_key || '',
      theme: data.theme === 'light' ? 'light' : 'dark',
      updatedAt: data.updated_at
    };
  }

  async function saveUserPreferences(userId, prefs) {
    if (!userId) return null;
    const client = getClient();
    const row = {
      user_id: userId,
      selected_city: prefs.selectedCity || null,
      watchlist_cities: Array.isArray(prefs.watchlistCities) ? prefs.watchlistCities : [],
      profile: prefs.profile || 'general',
      alert_threshold: Number(prefs.alertThreshold) || 100,
      browser_notify: Boolean(prefs.browserNotify),
      gemini_api_key: String(prefs.geminiApiKey || ''),
      theme: prefs.theme === 'light' ? 'light' : 'dark'
    };

    const { data, error } = await client
      .from('user_preferences')
      .upsert(row, { onConflict: 'user_id' })
      .select()
      .single();

    if (error) {
      throw new Error(error.message || 'Failed to save preferences to Supabase.');
    }
    return data;
  }

  function getDatabaseEngineName() {
    return 'Supabase PostgreSQL';
  }

  global.AeroPulseAuth = {
    initAuth,
    getCurrentUser,
    registerUser,
    loginUser,
    logoutUser,
    loadUserPreferences,
    saveUserPreferences,
    getDatabaseEngineName
  };
})(window);
