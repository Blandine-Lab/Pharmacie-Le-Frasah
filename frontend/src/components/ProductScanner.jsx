import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';

const PRIMARY = '#065f46';
const ACCENT = '#10b981';
const DANGER = '#dc2626';

const ProductScanner = ({ onProductFound, onClose }) => {
  const [error, setError] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState(null);
  const [feedback, setFeedback] = useState(null); // { ok, text }
  const [manualCode, setManualCode] = useState('');
  const [showManual, setShowManual] = useState(false);

  const scannerRef = useRef(null);
  const lastScanRef = useRef(null);     // ✅ ref → pas de closure périmée
  const mountedRef = useRef(true);
  const startingRef = useRef(false);    // ✅ garde anti-double démarrage (StrictMode)

  const SCANNER_ID = 'qr-scanner-container';

  useEffect(() => {
    mountedRef.current = true;
    startScanner();
    return () => {
      mountedRef.current = false;
      stopScanner();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startScanner = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    try {
      setError(null);
      setScanning(true);

      // Attendre le DOM (utile en StrictMode + HMR)
      await new Promise(r => setTimeout(r, 250));
      if (!mountedRef.current) return;

      // Nettoyage défensif si un scanner précédent existe encore
      if (scannerRef.current) {
        try { await scannerRef.current.stop(); } catch {}
        try { scannerRef.current.clear(); } catch {}
        scannerRef.current = null;
      }

      const scanner = new Html5Qrcode(SCANNER_ID);
      scannerRef.current = scanner;

      const config = {
        fps: 15,
        // qrbox calculé : 70 % du côté le plus court → bien plus permissif
        qrbox: (vw, vh) => {
          const size = Math.floor(Math.min(vw, vh) * 0.7);
          return { width: size, height: size };
        },
        // Détecteur natif (Chrome Android) = plus rapide, plus fiable
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      };

      await scanner.start(
        { facingMode: 'environment' },
        config,
        (decodedText) => {
          if (!mountedRef.current) return;
          handleScanSuccess(decodedText);
        },
        () => {}
      );
    } catch (err) {
      console.error('[Scanner] Erreur démarrage:', err);
      if (mountedRef.current) {
        const msg = String(err?.message || err);
        setError(
          msg.includes('already') ? 'Scanner déjà en cours. Fermez et réessayez.'
          : 'Impossible d\'accéder à la caméra. Vérifiez les permissions (HTTPS/localhost requis).'
        );
        setScanning(false);
      }
    } finally {
      startingRef.current = false;
    }
  };

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        const state = scannerRef.current.getState();
        if (state === 2 || state === 3) await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch (err) {
        console.warn('[Scanner] Erreur arrêt:', err);
      }
      scannerRef.current = null;
    }
    setScanning(false);
  };

  const handleScanSuccess = async (decodedText) => {
    const code = String(decodedText ?? '').trim();
    console.log('[Scanner] ✅ Décodé:', JSON.stringify(code));

    // ✅ Dédoublonnage via ref (pas de closure périmée)
    if (lastScanRef.current === code) return;
    lastScanRef.current = code;
    setTimeout(() => { lastScanRef.current = null; }, 2000);

    setLastScan(code);
    if (navigator.vibrate) navigator.vibrate(100);

    // ✅ Récupère le résultat du parent
    let result = { ok: true };
    try {
      result = (await onProductFound(code)) ?? { ok: true };
    } catch (e) {
      result = { ok: false, text: String(e?.message || e) };
    }
    console.log('[Scanner] Résultat parent:', result);
    if (mountedRef.current) setFeedback(result);
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const code = manualCode.trim();
    if (!code) return;
    handleScanSuccess(code);
    setManualCode('');
  };

  const handleClose = async () => {
    await stopScanner();
    onClose();
  };

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
      background: 'rgba(0,0,0,0.85)', display: 'flex', justifyContent: 'center',
      alignItems: 'center', zIndex: 3000, padding: '1rem',
    }}>
      <div style={{ background: 'white', borderRadius: '1rem', padding: '1.5rem', maxWidth: '520px', width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0, color: PRIMARY, fontSize: '1.3rem' }}>📷 Scanner un produit</h2>
          <button onClick={handleClose} style={{ background: '#f3f4f6', border: 'none', width: '36px', height: '36px', borderRadius: '50%', cursor: 'pointer', fontSize: '1.2rem' }}>✕</button>
        </div>

        {/* ✅ Feedback DANS le modal, pas seulement dans le parent */}
        {feedback && (
          <div style={{
            marginBottom: '0.75rem', padding: '0.6rem 0.8rem', borderRadius: '0.5rem', fontSize: '0.9rem',
            background: feedback.ok ? '#d1fae5' : '#fecaca',
            color: feedback.ok ? PRIMARY : '#991b1b',
            border: `1px solid ${feedback.ok ? ACCENT : DANGER}`,
          }}>
            {feedback.ok ? `✅ ${feedback.text || 'Produit ajouté'}` : `❌ ${feedback.text || feedback.message || 'Erreur'}`}
          </div>
        )}

        {error ? (
          <div style={{ background: '#fef2f2', padding: '1rem', borderRadius: '0.5rem', color: DANGER, fontSize: '0.85rem' }}>
            <strong>⚠️ Erreur caméra</strong>
            <p style={{ margin: '0.5rem 0' }}>{error}</p>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#6b7280' }}>
              💡 La caméra ne marche qu'en HTTPS ou sur <code>localhost</code>.
            </p>
            <button onClick={startScanner} style={{ marginTop: '0.5rem', background: PRIMARY, color: 'white', border: 'none', padding: '0.4rem 1rem', borderRadius: '0.3rem', cursor: 'pointer' }}>
              🔄 Réessayer
            </button>
          </div>
        ) : (
          <>
            <div id={SCANNER_ID} style={{ width: '100%', borderRadius: '0.75rem', overflow: 'hidden', background: '#000', minHeight: '280px' }} />
            {scanning && (
              <p style={{ textAlign: 'center', marginTop: '1rem', color: '#6b7280', fontSize: '0.9rem' }}>
                Placez le QR code devant la caméra...
              </p>
            )}
            {lastScan && (
              <p style={{ textAlign: 'center', marginTop: '0.5rem', color: ACCENT, fontSize: '0.85rem', fontFamily: 'monospace' }}>
                Décodé : {lastScan}
              </p>
            )}
          </>
        )}

        {/* ✅ Saisie manuelle (fallback si caméra KO) */}
        <div style={{ marginTop: '0.75rem', textAlign: 'center' }}>
          <button type="button" onClick={() => setShowManual(v => !v)} style={{ background: 'transparent', border: 'none', color: PRIMARY, cursor: 'pointer', fontSize: '0.85rem', textDecoration: 'underline' }}>
            {showManual ? '▲ Masquer la saisie manuelle' : '⌨️ Saisir le code manuellement'}
          </button>
        </div>
        {showManual && (
          <form onSubmit={handleManualSubmit} style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
            <input
              type="text" value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="MED-XXXXXX"
              autoFocus
              style={{ flex: 1, padding: '0.5rem', borderRadius: '0.4rem', border: '1px solid #d1d5db', fontFamily: 'monospace' }}
            />
            <button type="submit" style={{ background: PRIMARY, color: 'white', border: 'none', padding: '0.5rem 1rem', borderRadius: '0.4rem', cursor: 'pointer' }}>
              Valider
            </button>
          </form>
        )}

        <button onClick={handleClose} style={{ width: '100%', marginTop: '1rem', padding: '0.75rem', background: '#9ca3af', color: 'white', border: 'none', borderRadius: '0.5rem', cursor: 'pointer', fontSize: '1rem' }}>
          Annuler
        </button>
      </div>
    </div>
  );
};

export default ProductScanner;