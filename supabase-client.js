/* ==========================================================================
   iPariksha — Supabase Public Client & Live Table Sync
   Uses ONLY the public Supabase URL and public publishable key.
   ========================================================================== */

(function () {
  'use strict';

  const CONFIG_KEY = 'ipariksha_live_config_v5';
  const PENDING_OAUTH_KEY = 'ipariksha_pending_oauth_batch_v5';

  // Public Supabase project configuration (no secret/service_role keys)
  const DEFAULT_PUBLIC_SUPABASE = {
    supabaseUrl: 'https://bfvzbhonatmlomemyxfz.supabase.co',
    supabaseAnonKey: 'sb_publishable_Jo0KI5_yjtikJPe1GoshkA_XSAh4bXf'
  };

  function loadConfig() {
    try {
      const sess = sessionStorage.getItem(CONFIG_KEY);
      if (sess) return JSON.parse(sess);
      const local = localStorage.getItem(CONFIG_KEY);
      if (local) return JSON.parse(local);
    } catch (_) {}
    return DEFAULT_PUBLIC_SUPABASE;
  }

  function saveConfig(cfg, remember) {
    try {
      sessionStorage.removeItem(CONFIG_KEY);
      localStorage.removeItem(CONFIG_KEY);
      if (cfg === null) {
        localStorage.setItem(CONFIG_KEY, JSON.stringify({ disabled: true }));
        return;
      }
      const serialized = JSON.stringify(cfg);
      if (remember) localStorage.setItem(CONFIG_KEY, serialized);
      else sessionStorage.setItem(CONFIG_KEY, serialized);
    } catch (_) {}
  }

  function isEnabled() {
    const cfg = loadConfig();
    return Boolean(cfg && !cfg.disabled && cfg.supabaseUrl && cfg.supabaseAnonKey);
  }

  async function request(path, options = {}) {
    const cfg = loadConfig();
    if (!cfg || cfg.disabled || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      throw new Error('Supabase connection is disabled.');
    }
    const base = cfg.supabaseUrl.replace(/\/+$/, '');
    const headers = {
      apikey: cfg.supabaseAnonKey,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    const res = await fetch(`${base}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error_description || data.message || data.msg || `HTTP ${res.status}`);
      err.code = data.code;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function checkSchemaReady() {
    try {
      await request('/rest/v1/classrooms?select=id&limit=1');
      return true;
    } catch (_) {
      return false;
    }
  }

  async function fetchClassrooms() {
    return request('/rest/v1/classrooms?select=id,location,batch_name,brand_tag,theme_preset,chat_cooldown_sec,force_chat_open&order=created_at.asc');
  }

  async function verifyBatchAccess(classroomId, batchCode, batchPassword) {
    return request('/rest/v1/rpc/verify_batch_access', {
      method: 'POST',
      body: JSON.stringify({
        p_classroom_id: classroomId || null,
        p_batch_code: batchCode || null,
        p_batch_password: batchPassword
      })
    });
  }

  async function verifyUniqueTeacherPasscode(passcode) {
    const rows = await request('/rest/v1/rpc/verify_unique_teacher_passcode', {
      method: 'POST',
      body: JSON.stringify({ p_passcode: passcode })
    });
    return Array.isArray(rows) ? rows[0] || null : null;
  }

  async function fetchDeveloperProfile() {
    const rows = await request('/rest/v1/developer_profile?id=eq.1&select=*');
    return Array.isArray(rows) ? rows[0] || null : null;
  }

  async function upsertDeveloperProfile(dev) {
    return request('/rest/v1/developer_profile?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        id: 1,
        full_name: dev.full_name,
        headline: dev.headline,
        bio: dev.bio,
        avatar_url: dev.avatar_url || null,
        links_json: dev.links || [],
        updated_at: new Date().toISOString()
      })
    });
  }

  async function updateUserAvatar(userId, role, avatarUrl, accessToken) {
    if (role === 'student' && accessToken) {
      return request(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ avatar_url: avatarUrl || null })
      });
    }
    return null;
  }

  async function updateUserProfile(userId, role, fields, accessToken) {
    if (role === 'student' && accessToken) {
      return request(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(fields)
      });
    }
    return null;
  }

  function rpc(fnName, params = {}, accessToken = null) {
    const headers = accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
    return request(`/rest/v1/rpc/${fnName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });
  }

  async function upsertStudentProfile(profileRow, accessToken) {
    return request('/rest/v1/profiles?on_conflict=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Prefer: 'resolution=merge-duplicates,return=representation'
      },
      body: JSON.stringify(profileRow)
    });
  }

  async function signInWithEmail(email, password) {
    return request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  }

  async function signUpWithEmail(email, password, metadata) {
    return request('/auth/v1/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, data: metadata || {} })
    });
  }

  function startOAuth(provider) {
    const cfg = loadConfig();
    if (!cfg || cfg.disabled || !cfg.supabaseUrl) return;
    const base = cfg.supabaseUrl.replace(/\/+$/, '');
    const redirectTo = encodeURIComponent(window.location.origin + window.location.pathname);
    window.location.href = `${base}/auth/v1/authorize?provider=${encodeURIComponent(provider)}&redirect_to=${redirectTo}`;
  }

  window.iParikshaSupabase = {
    PENDING_OAUTH_KEY,
    loadConfig,
    saveConfig,
    isEnabled,
    request,
    rpc,
    checkSchemaReady,
    fetchClassrooms,
    verifyBatchAccess,
    verifyUniqueTeacherPasscode,
    fetchDeveloperProfile,
    upsertDeveloperProfile,
    updateUserAvatar,
    updateUserProfile,
    upsertStudentProfile,
    signInWithEmail,
    signUpWithEmail,
    startOAuth
  };
})();
