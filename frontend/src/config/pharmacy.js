import api from '../services/api';

const DEFAULTS = {
  name: 'Ma Pharmacie',
  slogan: 'Votre santé, notre priorité',
  address: '',
  phone: '',
  email: '',
  logo: '/logo.jpeg',
  footer: 'Merci de votre confiance !',
  devise: 'FC',
};

let cache = null;
let cacheTenantId = null;

function currentTenantId() {
  try {
    const raw = localStorage.getItem('user') || localStorage.getItem('auth_user');
    if (raw) {
      const u = JSON.parse(raw);
      return u?.tenant_id || u?.tenant?.id || 'default';
    }
  } catch {}
  return localStorage.getItem('tenant_id') || 'default';
}

const storageKey = (tid) => `pharmacy_config_${tid}`;

export function getPharmacyConfig() {
  const tid = currentTenantId();
  if (cache && cacheTenantId === tid) return cache;
  try {
    const stored = localStorage.getItem(storageKey(tid));
    if (stored) {
      cache = { ...DEFAULTS, ...JSON.parse(stored) };
      cacheTenantId = tid;
      return cache;
    }
  } catch (e) { console.warn('[pharmacy]', e); }
  cache = { ...DEFAULTS };
  cacheTenantId = tid;
  return cache;
}

export async function refreshPharmacyConfig() {
  try {
    const res = await api.get('/tenant/me');
    if (res.data?.success && res.data.data) {
      const d = res.data.data;
      const config = {
        name:    d.pharmacy_name || d.nom || DEFAULTS.name,
        slogan:  d.slogan || DEFAULTS.slogan,
        address: d.adresse || '',
        phone:   d.telephone || '',
        email:   d.email || '',
        logo:    d.logo_url || DEFAULTS.logo,
        footer:  d.footer || DEFAULTS.footer,
        devise:  d.currency || d.devise || DEFAULTS.devise,
      };
      const tid = currentTenantId();
      localStorage.setItem(storageKey(tid), JSON.stringify(config));
      cache = config;
      cacheTenantId = tid;
      window.dispatchEvent(new Event('pharmacy-config-changed'));
      return config;
    }
  } catch (e) {
    console.warn('[pharmacy] refresh:', e.message);
  }
  return getPharmacyConfig();
}