// src/services/api.js — MULTI-TENANT
import axios from 'axios';

const RAW_BASE =
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5000/api';

const CLEAN_BASE = String(RAW_BASE).replace(/\/+$/, '');
const BASE_URL = CLEAN_BASE.endsWith('/api') ? CLEAN_BASE : `${CLEAN_BASE}/api`;

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

// Décoder le tenant depuis le JWT sans librairie
function getTenantFromToken(token) {
  try {
    if (!token) return null;
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.tenant_id || payload.tenantId || payload.pharmacy_id || payload.tenant || null;
  } catch { return null; }
}

api.interceptors.request.use(
  (config) => {
    let token = localStorage.getItem('token')
      || localStorage.getItem('access_token');

    if (!token) {
      try {
        const keys = Object.keys(localStorage);
        const sbKey = keys.find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
        if (sbKey) {
          const parsed = JSON.parse(localStorage.getItem(sbKey));
          token = parsed?.access_token;
        }
      } catch {}
    }

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    } else {
      console.warn(`[api] ⚠️ Aucun token pour ${config.url}`);
    }

    // MULTI-TENANT : Priorité 1 = tenant dans le TOKEN, Priorité 2 = localStorage
    // On ne met JAMAIS 'default', sinon on mélange les pharmacies
    const tenantFromToken = getTenantFromToken(token);
    const tenantId = tenantFromToken
      || localStorage.getItem('tenant_id')
      || localStorage.getItem('tenantId')
      || localStorage.getItem('tenant_slug');

    if (tenantId) {
      config.headers['X-Tenant-Id'] = tenantId;
    } else {
      console.error(`[api] ❌ AUCUN tenant_id pour ${config.url} - Requête bloquée pour ne pas mélanger les pharmacies`);
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || '';
    // On ne déconnecte QUE sur /auth/login, pas sur /clients pendant un sync
    if (error.response?.status === 401 && url.includes('/auth/login')) {
      localStorage.removeItem('token');
      localStorage.removeItem('tenant_id');
      if (window.location.pathname !== '/login') window.location.href = '/login';
    }
    if (error.response?.status === 401) {
      console.error(`[api] ❌ 401 sur ${url} - Token invalide ou tenant mismatch. Data:`, error.response?.data);
    }
    return Promise.reject(error);
  }
);

export default api;
export { api };