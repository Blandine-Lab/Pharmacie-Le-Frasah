import { useEffect, useState, useCallback } from 'react';
import db from '../db';

const PRIMARY = '#065f46';
const ACCENT = '#10b981';

const Fournisseurs = () => {
  const [sellers, setSellers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncState, setSyncState] = useState('idle'); // idle | syncing | ok | error

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await db.sellers.toArray();
      setSellers(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => {
    setSyncState('syncing');
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/sellers`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const remote = json.data || [];
      await db.sellers.clear();
      await db.sellers.bulkPut(remote.map(s => ({ ...s, _synced: true })));
      await load();
      setSyncState('ok');
    } catch (e) {
      console.error('[Fournisseurs] refresh échoué:', e);
      setSyncState('error');
    }
  };

  return (
    <div style={{ padding: '2rem', maxWidth: '1200px', margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
        <h1 style={{ color: PRIMARY, margin: 0 }}>🏭 Fournisseurs</h1>
        <button
          onClick={refresh}
          disabled={syncState === 'syncing'}
          style={{
            background: syncState === 'error' ? '#ef4444' : ACCENT,
            color: 'white', border: 'none', padding: '0.5rem 1rem',
            borderRadius: '0.5rem', cursor: 'pointer', fontWeight: 600,
          }}
        >
          {syncState === 'syncing' ? '⏳ Sync…' :
           syncState === 'error'   ? '❌ Réessayer' :
           syncState === 'ok'      ? '✅ À jour' : '🔄 Actualiser'}
        </button>
      </div>
      <p style={{ color: '#6b7280', marginBottom: '2rem' }}>
        Liste de vos partenaires. Ajoutez-en via l'Administration.
      </p>

      {loading ? (
        <p style={{ color: '#6b7280' }}>Chargement…</p>
      ) : sellers.length === 0 ? (
        <p style={{ color: '#6b7280' }}>Aucun fournisseur enregistré.</p>
      ) : (
        <div style={{ background: 'white', borderRadius: '1rem', padding: '1rem', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f3f4f6', textAlign: 'left' }}>
                <th style={{ padding: '0.75rem' }}>Nom</th>
                <th style={{ padding: '0.75rem' }}>Contact</th>
                <th style={{ padding: '0.75rem' }}>Téléphone</th>
                <th style={{ padding: '0.75rem' }}>Email</th>
              </tr>
            </thead>
            <tbody>
              {sellers.map(s => (
                <tr key={s.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <td style={{ padding: '0.75rem', fontWeight: 'bold' }}>{s.name}</td>
                  <td style={{ padding: '0.75rem' }}>{s.contact_person || '-'}</td>
                  <td style={{ padding: '0.75rem' }}>{s.phone || '-'}</td>
                  <td style={{ padding: '0.75rem' }}>{s.email || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
export default Fournisseurs;