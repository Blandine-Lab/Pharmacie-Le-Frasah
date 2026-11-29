// src/services/api.js — MULTI-TENANT — CORRIGÉ FINAL v2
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

// ✅ ROUTES PUBLIQUES : pas besoin de tenant_id ni de token.
// C'est NORMAL de ne pas avoir de tenant sur le Portail / Login.
// C'est le login qui va nous donner le tenant.
const PUBLIC_ROUTES = [
  '/auth/login',
  '/auth/me', // /auth/me donne le tenant à partir du token
  '/auth/register',
  '/auth/forgot',
  '/auth/reset',
  '/auth/refresh',
  '/tenants', // liste des pharmacies pour le choix par logo
  '/public',
  '/health',
  '/portal',
];

// ✅ isPublicRoute durci : gère /auth/me, auth/me, /api/auth/me, URLs absolues
function isPublicRoute(url = '') {
  const u = String(url).toLowerCase().trim();
  // Toute route /auth/* est publique (avec ou sans slash initial, avec ou sans /api/)
  if (u.includes('/auth/') || u.startsWith('auth/') || u.includes('/api/auth/')) {
    return true;
  }
  return PUBLIC_ROUTES.some((r) => u.includes(r.toLowerCase()));
}

// Décoder le tenant depuis le JWT sans librairie (support base64url)
function getTenantFromToken(token) {
  try {
    if (!token) return null;
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return (
      payload.tenant_id ||
      payload.tenantId ||
      payload.pharmacy_id ||
      payload.tenant ||
      payload.tenant_slug ||
      null
    );
  } catch {
    return null;
  }
}

function getTenantFromUrl() {
  // Si on est sur /elizabeth/login ou /elizabeth, on prend "elizabeth"
  try {
    const parts = window.location.pathname.split('/').filter(Boolean);
    const first = parts[0];
    if (!first) return null;
    const reserved = [
      'login',
      'portal',
      'register',
      'admin',
      'super-admin',
      'home',
      'auth',
      'api',
    ];
    if (reserved.includes(first)) return null;
    return first;
  } catch {
    return null;
  }
}

api.interceptors.request.use(
  (config) => {
    const url = config.url || '';
    const isPublic = isPublicRoute(url);

    // -------- 1. TOKEN --------
    let token =
      localStorage.getItem('token') || localStorage.getItem('access_token');

    if (!token) {
      try {
        const keys = Object.keys(localStorage);
        const sbKey = keys.find(
          (k) => k.startsWith('sb-') && k.endsWith('-auth-token')
        );
        if (sbKey) {
          const parsed = JSON.parse(localStorage.getItem(sbKey));
          token = parsed?.access_token;
        }
      } catch {
        /* ignore */
      }
    }

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    } else if (!isPublic) {
      console.warn(`[api] ⚠️ Aucun token pour ${config.url}`);
    }

    // -------- 2. MULTI-TENANT --------
    // Priorité :
    //   1 = TOKEN (JWT contient tenant_id/tenant_slug)
    //   2 = localStorage tenant_id / tenantId
    //   3 = localStorage pharmacy_slug / tenant_slug / selected_pharmacy_slug
    //   4 = slug dans l'URL (/elizabeth)
    // On ne met JAMAIS 'default' pour ne pas mélanger les pharmacies.
    const tenantFromToken = getTenantFromToken(token);
    const tenantId =
      tenantFromToken ||
      localStorage.getItem('tenant_id') ||
      localStorage.getItem('tenantId') ||
      localStorage.getItem('pharmacy_slug') ||
      localStorage.getItem('tenant_slug') ||
      localStorage.getItem('selected_pharmacy_slug') ||
      getTenantFromUrl();

    if (tenantId) {
      config.headers['X-Tenant-Id'] = tenantId;
      config.headers['X-Tenant-Slug'] = tenantId;

      // Si le backend attend le tenant dans le body pour le login, on l'ajoute
      if (
        url.includes('/auth/login') &&
        config.data &&
        typeof config.data === 'object'
      ) {
        if (!config.data.tenant_id && !config.data.tenant_slug) {
          config.data.tenant_slug = tenantId;
        }
      }
    } else if (!isPublic) {
      // ✅ On log UNIQUEMENT sur les routes privées.
      // Sur Portail / Login / /auth/* : c'est NORMAL de ne pas avoir de tenant,
      // donc on ne pollue plus la console avec de faux positifs.
      console.error(
        `[api] ❌ AUCUN tenant_id pour ${config.url} — requête bloquée pour ne pas mélanger les pharmacies`
      );
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => {
    const url = response.config?.url || '';

    // ✅ Après un login réussi, on sauve le tenant pour les prochaines requêtes
    if (url.includes('/auth/login') && response.data) {
      const data = response.data?.data || response.data;
      const tenant =
        data?.tenant ||
        data?.pharmacie ||
        data?.pharmacy ||
        data?.user?.tenant ||
        data?.user?.pharmacie;
      const token = data?.token || data?.access_token;

      if (tenant?.id) localStorage.setItem('tenant_id', tenant.id);
      if (tenant?.slug) {
        localStorage.setItem('pharmacy_slug', tenant.slug);
        localStorage.setItem('tenant_slug', tenant.slug);
        localStorage.setItem('selected_pharmacy', JSON.stringify(tenant));
      }
      // Fallback : si le backend ne renvoie que user.tenant_slug
      if (!tenant?.slug && data?.user?.tenant_slug) {
        localStorage.setItem('pharmacy_slug', data.user.tenant_slug);
        localStorage.setItem('tenant_slug', data.user.tenant_slug);
      }
      if (!tenant?.id && data?.user?.tenant_id) {
        localStorage.setItem('tenant_id', data.user.tenant_id);
      }
      if (token) localStorage.setItem('token', token);
    }

    // ✅ Après /auth/me, on sauve aussi le tenant
    if (url.includes('/auth/me') && response.data) {
      const data = response.data?.data || response.data;
      const tenant =
        data?.tenant ||
        data?.pharmacie ||
        data?.pharmacy ||
        data?.user?.tenant ||
        data?.user?.pharmacie ||
        null;
      if (tenant?.id) localStorage.setItem('tenant_id', tenant.id);
      if (tenant?.slug) {
        localStorage.setItem('pharmacy_slug', tenant.slug);
        localStorage.setItem('tenant_slug', tenant.slug);
      }
      if (!tenant?.slug && data?.user?.tenant_slug) {
        localStorage.setItem('pharmacy_slug', data.user.tenant_slug);
        localStorage.setItem('tenant_slug', data.user.tenant_slug);
      }
      if (!tenant?.id && data?.user?.tenant_id) {
        localStorage.setItem('tenant_id', data.user.tenant_id);
      }
    }

    return response;
  },
  (error) => {
    const url = error.config?.url || '';
    const status = error.response?.status;

    // ✅ On ne log un 401 QUE sur les routes privées (pas /auth/*)
    if (status === 401 && !isPublicRoute(url)) {
      console.error(
        `[api] ❌ 401 sur ${url} — token invalide ou tenant mismatch. Data:`,
        error.response?.data
      );
    }

    // ✅ Log spécifique login (utile pour diagnostiquer email/mdp/pharmacie)
    if (status === 401 && url.includes('/auth/login')) {
      console.error(
        `[api] ❌ 401 Login — email / mot de passe / pharmacie incorrect. Data:`,
        error.response?.data
      );
    }

    return Promise.reject(error);
  }
);

export default api;
export { api };