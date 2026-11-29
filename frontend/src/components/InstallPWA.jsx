// frontend/src/components/InstallPWA.jsx — VERSION PAR PHARMACIE + CHOIX PAR LOGO — CORRIGÉ
import { useEffect, useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../utils/supabaseClient';

export default function InstallPWA() {
  const { tenant } = useAuth();
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showBanner, setShowBanner] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  const [pharmacies, setPharmacies] = useState([]);
  const [selected, setSelected] = useState(() => {
    try {
      const saved = localStorage.getItem('selected_pharmacy');
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });

  const prevManifestUrl = useRef(null);

  // Si l'utilisateur est déjà connecté à une pharmacie, elle devient la sélectionnée
  useEffect(() => {
    if (tenant?.id && !selected) {
      const t = { id: tenant.id, nom: tenant.nom, slug: tenant.slug, logo_url: tenant.logo_url };
      setSelected(t);
    }
  }, [tenant]); // eslint-disable-line

  // Si pas encore de pharmacie choisie, on charge TOUTES les pharmacies du système
  useEffect(() => {
    if (selected || tenant?.id) return;
    const loadPharmacies = async () => {
      const { data, error } = await supabase
        .from('tenants')
        .select('id, nom, slug, logo_url')
        .order('nom');
      if (!error && data) setPharmacies(data);
    };
    loadPharmacies();
  }, [selected, tenant]);

  // La pharmacie active = sélection manuelle OU pharmacie connectée
  const activePharmacy = selected || tenant;
  const pharmacyName = activePharmacy?.nom || 'e-Pharma';
  const pharmacyLogoRaw = activePharmacy?.logo_url || '/logo.jpeg';

  // Helper : transforme n'importe quel logo en URL ABSOLUE
  const toAbsoluteUrl = (url) => {
    if (!url) return `${window.location.origin}/logo.jpeg`;
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) return url;
    if (url.startsWith('/')) return `${window.location.origin}${url}`;
    return `${window.location.origin}/${url}`;
  };

  // 1. MANIFEST DYNAMIQUE = icône de SA pharmacie — CORRIGÉ
  useEffect(() => {
    if (!activePharmacy) return;

    const origin = window.location.origin;
    const absLogo = toAbsoluteUrl(pharmacyLogoRaw);
    const absStartUrl = activePharmacy?.slug
      ? `${origin}/${activePharmacy.slug}`
      : `${origin}/`;

    const manifest = {
      name: pharmacyName,
      short_name: pharmacyName,
      description: `Application ${pharmacyName} - e-Pharma RDC`,
      id: absStartUrl,
      start_url: absStartUrl,
      scope: `${origin}/`,
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#065f46',
      theme_color: '#065f46',
      icons: [
        { src: absLogo, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: absLogo, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: absLogo, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: absLogo, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ]
    };

    const blob = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
    const manifestURL = URL.createObjectURL(blob);

    let link = document.querySelector('link[rel="manifest"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'manifest';
      document.head.appendChild(link);
    }
    link.href = manifestURL;

    let appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
    if (!appleIcon) {
      appleIcon = document.createElement('link');
      appleIcon.rel = 'apple-touch-icon';
      document.head.appendChild(appleIcon);
    }
    appleIcon.href = absLogo;

    // ✅ On ne revoke QUE l'ancien manifest, jamais le nouveau
    // C'était ça qui causait "URL is invalid"
    if (prevManifestUrl.current) {
      URL.revokeObjectURL(prevManifestUrl.current);
    }
    prevManifestUrl.current = manifestURL;

    // Pas de cleanup qui revoke le manifest actuel
  }, [pharmacyName, pharmacyLogoRaw, activePharmacy]); // eslint-disable-line

  // 2. Déjà installé ?
  useEffect(() => {
    if (window.matchMedia('(display-mode: standalone)').matches) {
      setIsInstalled(true);
      return;
    }
    const isIosDevice = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
    setIsIOS(isIosDevice);
    if (isIosDevice) {
      const dismissed = localStorage.getItem('pwa-ios-dismissed');
      if (!dismissed) setShowBanner(true);
    }
  }, []);

  // 3. Événement d'installation Android / PC
  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      const dismissed = localStorage.getItem('pwa-dismissed');
      if (!dismissed || Date.now() - parseInt(dismissed) > 24 * 60 * 60 * 1000) {
        setShowBanner(true);
      }
    };
    const installedHandler = () => {
      setIsInstalled(true);
      setShowBanner(false);
    };
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', installedHandler);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
    };
  }, []);

  // 4. Si on est sur /elizabeth mais qu'aucune pharmacie n'est choisie, on montre le bandeau pour choisir
  useEffect(() => {
    if (!activePharmacy && !showBanner) {
      const slug = window.location.pathname.split('/').filter(Boolean)[0];
      // Si on est sur la page d'accueil / portail, on montre le choix des logos après 1.5s
      if (!slug || slug === 'portal' || slug === 'login') {
        const t = setTimeout(() => setShowBanner(true), 1500);
        return () => clearTimeout(t);
      }
    }
  }, [activePharmacy]); // eslint-disable-line

  const choosePharmacy = (pharma) => {
    setSelected(pharma);
    localStorage.setItem('selected_pharmacy', JSON.stringify(pharma));
    localStorage.setItem('pharmacy_slug', pharma.slug);
    localStorage.setItem('tenant_id', pharma.id);
    localStorage.removeItem('pwa-dismissed');
  };

  const changePharmacy = () => {
    setSelected(null);
    localStorage.removeItem('selected_pharmacy');
    localStorage.removeItem('pharmacy_slug');
    localStorage.removeItem('tenant_id');
    setShowBanner(true);
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome !== 'accepted') {
      localStorage.setItem('pwa-dismissed', Date.now().toString());
    }
    setShowBanner(false);
    setDeferredPrompt(null);
  };

  const handleClose = () => {
    setShowBanner(false);
    localStorage.setItem('pwa-dismissed', Date.now().toString());
    localStorage.setItem('pwa-ios-dismissed', '1');
  };

  if (isInstalled || !showBanner) return null;

  return (
    <div style={{
      position: 'fixed', bottom: '16px', left: '16px', right: '16px', zIndex: 9999,
      background: 'white', borderRadius: '16px', boxShadow: '0 10px 30px rgba(0,0,0,0.25)',
      padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px',
      maxWidth: '480px', margin: '0 auto',
    }}>
      {/* ÉTAPE 1 : PAS ENCORE DE PHARMACIE -> ON PROPOSE TOUS LES LOGOS */}
      {!activePharmacy ? (
        <div style={{ position: 'relative' }}>
          <div style={{ fontWeight: '800', fontSize: '14px', textAlign: 'center', marginBottom: '8px' }}>
            Choisis ta pharmacie pour installer son application
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
            {pharmacies.length === 0 && (
              <div style={{ fontSize: '12px', color: '#666' }}>Chargement des pharmacies...</div>
            )}
            {pharmacies.map((p) => (
              <button
                key={p.id}
                onClick={() => choosePharmacy(p)}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', background: '#f9fafb', border: '2px solid #e5e7eb', borderRadius: '12px', padding: '10px', cursor: 'pointer', minWidth: '88px' }}
              >
                <img src={toAbsoluteUrl(p.logo_url)} alt={p.nom} style={{ width: '48px', height: '48px', borderRadius: '50%', objectFit: 'cover' }} onError={(e) => { e.currentTarget.src = '/logo.jpeg'; }} />
                <span style={{ fontSize: '11px', fontWeight: '700', textAlign: 'center', lineHeight: '1.2' }}>{p.nom}</span>
              </button>
            ))}
          </div>
          <button onClick={handleClose} style={{ position: 'absolute', top: '-4px', right: '0px', background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: '#999' }}>✕</button>
        </div>
      ) : (
        /* ÉTAPE 2 : PHARMACIE CHOISIE -> BOUTON INSTALLER AVEC SON LOGO */
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <img src={toAbsoluteUrl(pharmacyLogoRaw)} alt={pharmacyName} style={{ width: '52px', height: '52px', borderRadius: '12px', objectFit: 'cover', flexShrink: 0 }} onError={(e) => { e.currentTarget.src = '/logo.jpeg'; }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: '800', fontSize: '14px', color: '#111' }}>Installer {pharmacyName}</div>
            {isIOS ? (
              <div style={{ fontSize: '12px', color: '#555', lineHeight: '1.4' }}>
                Appuie sur <b>Partager ⬆️</b> puis <b>« Sur l'écran d'accueil »</b>
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: '#555' }}>Accès direct, comme une vraie application.</div>
            )}
            <button onClick={changePharmacy} style={{ background: 'none', border: 'none', color: '#065f46', fontSize: '12px', cursor: 'pointer', padding: 0, marginTop: '2px', fontWeight: '700' }}>
              ↩ Changer de pharmacie
            </button>
          </div>
          <button onClick={handleClose} style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: '#999' }}>✕</button>
          {!isIOS && (
            <button onClick={handleInstall} style={{ background: '#065f46', color: 'white', border: 'none', borderRadius: '10px', padding: '10px 16px', fontWeight: '700', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              Installer
            </button>
          )}
        </div>
      )}
    </div>
  );
}