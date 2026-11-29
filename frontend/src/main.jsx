import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { checkAndSync } from './services/syncService';

const getSlugFromUrl = () => {
  const path = window.location.pathname || '/';
  const segments = path.split('/').filter(Boolean);
  const first = segments[0];
  if (!first) return null;
  const reserved = ['login', 'super-admin', 'api', 'assets', 'static'];
  if (reserved.includes(first)) return null;
  if (!/^[a-z0-9-]+$/i.test(first)) return null;
  return first;
};

const Root = () => {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const currentPath = window.location.pathname || '/';

    // ===== NOUVEAU - DOUBLE LOGIN e-PHARMA =====
    // Sur le Portail (/) et sur le Login 2 (/login), on ne synchronise JAMAIS.
    // La sync ne doit démarrer que quand on est vraiment dans /:slug/...
    // Sinon le Portail afficherait les données de la dernière pharmacie connectée.
    if (currentPath === '/' || currentPath === '/login' || currentPath === '/login/') {
      console.log('⏭️ Portail / Login - pas de sync');
      setReady(true);
      return;
    }

    // ─── 1) Token : lecture session (nouveau + ancien format)
    let token = localStorage.getItem('token');
    let tenantId = localStorage.getItem('tenant_id');
    let tenantSlug = localStorage.getItem('tenant_slug');

    try {
      const userRaw = localStorage.getItem('user');
      if (userRaw) {
        const user = JSON.parse(userRaw);
        if (!token && user.token) token = user.token;
        if (!token && user.accessToken) token = user.accessToken;
        if (!tenantId && user.tenant_id) tenantId = user.tenant_id;
        if (!tenantId && user.hospital_id) tenantId = user.hospital_id;
        if (!tenantSlug && user.tenant_slug) tenantSlug = user.tenant_slug;
        if (!tenantSlug && user.hospital_slug) tenantSlug = user.hospital_slug;
        if (tenantId) localStorage.setItem('tenant_id', tenantId);
        if (tenantSlug) localStorage.setItem('tenant_slug', tenantSlug);
        if (token) localStorage.setItem('token', token);
      }
    } catch (e) {
      console.warn('user parse error', e);
    }

    // ─── 2) Fallback dev_admin
    if (!tenantId) {
      const dev = localStorage.getItem('dev_admin');
      if (dev) {
        try {
          const d = JSON.parse(dev);
          tenantId = d.hospital_id || d.tenant_id || tenantId;
          tenantSlug = d.hospital_slug || d.tenant_slug || tenantSlug;
        } catch {}
      }
    }

    // 🔑 3) PRIORITÉ À L'URL : si on est sur /:slug/..., c'est CE tenant qui compte
    const urlSlug = getSlugFromUrl();
    if (urlSlug && urlSlug !== tenantSlug) {
      console.log(`🔀 Sync initiale alignée sur l'URL : @${urlSlug} (localStorage avait @${tenantSlug})`);
      tenantSlug = urlSlug;
      tenantId = null;
      localStorage.setItem('tenant_slug', urlSlug);
      localStorage.removeItem('tenant_id');
    }

    // ─── 4) Pas de session → pas de sync
    if (!tenantId && !tenantSlug) {
      console.log('⏭️ Pas de session, pas de sync - on affiche Login');
      setReady(true);
      return;
    }

    console.log(`🔄 Sync pour la pharmacie @${tenantSlug || tenantId}...`);
    checkAndSync(tenantId, tenantSlug)
      .then(() => {
        console.log('✅ Synchronisation initiale terminée');
        setReady(true);
      })
      .catch((error) => {
        console.error('❌ Erreur lors de la synchronisation initiale:', error);
        setReady(true);
      });
  }, []);

  if (!ready) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <div style={{ fontSize: '1.5rem', color: '#3b82f6' }}>Chargement des données...</div>
      </div>
    );
  }

  return <App />;
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);