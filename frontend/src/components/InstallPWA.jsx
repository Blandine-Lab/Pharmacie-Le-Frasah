// frontend/src/components/InstallPWA.jsx — VERSION PAR PHARMACIE
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function InstallPWA() {
  const { tenant } = useAuth();
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showBanner, setShowBanner] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  const pharmacyName = tenant?.nom || 'e-Pharma';
  const pharmacyLogo = tenant?.logo_url || '/logo.jpeg';

  // 1. MANIFEST DYNAMIQUE = icône de SA pharmacie
  useEffect(() => {
    const manifest = {
      name: pharmacyName,
      short_name: pharmacyName,
      description: `Application ${pharmacyName} - e-Pharma RDC`,
      start_url: window.location.pathname || '/',
      display: 'standalone',
      background_color: '#065f46',
      theme_color: '#065f46',
      icons: [
        { src: pharmacyLogo, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: pharmacyLogo, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: pharmacyLogo, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: pharmacyLogo, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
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
    appleIcon.href = pharmacyLogo;

    return () => URL.revokeObjectURL(manifestURL);
  }, [pharmacyName, pharmacyLogo]);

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
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', () => {
      setIsInstalled(true);
      setShowBanner(false);
    });
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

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
      padding: '14px', display: 'flex', alignItems: 'center', gap: '12px',
      maxWidth: '480px', margin: '0 auto',
    }}>
      <img src={pharmacyLogo} alt={pharmacyName} style={{ width: '52px', height: '52px', borderRadius: '12px', objectFit: 'cover', flexShrink: 0 }} />
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: '800', fontSize: '14px', color: '#111' }}>Installer {pharmacyName}</div>
        {isIOS ? (
          <div style={{ fontSize: '12px', color: '#555', lineHeight: '1.4' }}>
            Appuie sur <b>Partager ⬆️</b> puis <b>« Sur l'écran d'accueil »</b>
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: '#555' }}>Accès direct, comme une vraie application.</div>
        )}
      </div>
      <button onClick={handleClose} style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: '#999' }}>✕</button>
      {!isIOS && (
        <button onClick={handleInstall} style={{ background: '#065f46', color: 'white', border: 'none', borderRadius: '10px', padding: '10px 16px', fontWeight: '700', cursor: 'pointer', whiteSpace: 'nowrap' }}>
          Installer
        </button>
      )}
    </div>
  );
}