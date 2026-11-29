// frontend/src/pages/SuperAdmin.jsx
import { useState, useEffect } from 'react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';

const emptyForm = {
  nom: '',
  slug: '',
  adresse: '',
  telephone: '',
  email: '',
  site_web: '',
  description: '',
  devise: 'FC',
  admin_name: '',
  admin_email: '',
  admin_password: '',
  logo_data: null,   // data URL base64 ou null
  logo_url: '',      // URL existante (édition uniquement)
};

export default function SuperAdmin() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Garde auth
  useEffect(() => {
    if (user && user.role !== 'super_admin') navigate('/login');
  }, [user, navigate]);

  const fetchTenants = async () => {
    try {
      const res = await api.get('/tenants');
      if (res.data.success) setTenants(res.data.data);
    } catch (e) {
      console.error(e);
      setMessage('❌ Erreur chargement pharmacies');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { fetchTenants(); }, []);

  // ─── Auto-slug depuis le nom ───
  const handleNomChange = (e) => {
    const nom = e.target.value;
    const slug = nom.toLowerCase()
      .replace(/pharmacie|pharma|hopital|hôpital|clinique/gi, '')
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    setForm(prev => ({
      ...prev,
      nom,
      slug: editingId ? prev.slug : slug, // ne pas écraser le slug en édition
      admin_email: (!editingId && !prev.admin_email && slug) ? `admin@${slug}` : prev.admin_email,
    }));
  };

  // ─── Logo : conversion fichier → base64 ───
  const handleLogoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setMessage('❌ Le logo doit faire moins de 2 Mo');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setMessage('❌ Format image requis (png, jpg, svg…)');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setForm(prev => ({ ...prev, logo_data: reader.result }));
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = () => {
    setForm(prev => ({ ...prev, logo_data: null, logo_url: '' }));
  };

  // ─── Soumission (création OU édition) ───
  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage('');
    setBusy(true);

    try {
      if (editingId) {
        // ── ÉDITION ──
        const payload = {
          nom: form.nom,
          adresse: form.adresse,
          telephone: form.telephone,
          email: form.email,
          site_web: form.site_web,
          description: form.description,
          devise: form.devise,
        };

        // Logo : nouveau fichier, suppression, ou inchangé
        if (form.logo_data) {
          payload.logo_url = form.logo_data;         // nouveau → upload
        } else if (!form.logo_url) {
          payload.logo_url = '';                     // suppression explicite
        }
        // sinon : ne pas envoyer → backend ne touche pas au logo

        const res = await api.put(`/tenants/${editingId}`, payload);
        if (res.data.success) {
          setMessage(`✅ Pharmacie "${form.nom}" mise à jour`);
          resetForm();
          fetchTenants();
        }
      } else {
        // ── CRÉATION ──
        if (!form.nom || !form.slug || !form.admin_email || !form.admin_password) {
          setMessage('❌ Nom, slug, email admin et mot de passe sont obligatoires');
          setBusy(false);
          return;
        }
        if (!form.admin_email.includes(`@${form.slug}`)) {
          setMessage(`❌ L'email admin doit être @${form.slug} . Ex : admin@${form.slug}`);
          setBusy(false);
          return;
        }
        const payload = {
          nom: form.nom,
          slug: form.slug,
          adresse: form.adresse,
          telephone: form.telephone,
          email: form.email,
          site_web: form.site_web,
          description: form.description,
          devise: form.devise,
          admin_name: form.admin_name,
          admin_email: form.admin_email,
          admin_password: form.admin_password,
          logo_url: form.logo_data || null,
        };
        const res = await api.post('/tenants', payload);
        if (res.data.success) {
          setMessage(`✅ Pharmacie "${form.nom}" créée ! Admin : ${form.admin_email}`);
          resetForm();
          fetchTenants();
        }
      }
    } catch (err) {
      setMessage('❌ ' + (err.response?.data?.error || 'Erreur inconnue'));
    } finally {
      setBusy(false);
    }
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
  };

  const handleEdit = (t) => {
    setForm({
      nom: t.nom || '',
      slug: t.slug || '',
      adresse: t.adresse || '',
      telephone: t.telephone || '',
      email: t.email || '',
      site_web: t.site_web || '',
      description: t.description || '',
      devise: t.devise || 'FC',
      admin_name: '',
      admin_email: '',
      admin_password: '',
      logo_data: null,
      logo_url: t.logo_url || '',
    });
    setEditingId(t.id);
    setShowForm(true);
    setMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleStatus = async (t) => {
    const newStatut = t.statut === 'actif' ? 'suspendu' : 'actif';
    if (!window.confirm(`Passer "${t.nom}" en "${newStatut}" ?`)) return;
    try {
      await api.put(`/tenants/${t.id}`, { statut: newStatut });
      fetchTenants();
    } catch (e) {
      setMessage('❌ ' + (e.response?.data?.error || 'Erreur'));
    }
  };

  const handleDelete = async (t) => {
    const ok = window.confirm(
      `⚠️ Supprimer DÉFINITIVEMENT la pharmacie "${t.nom}" (@${t.slug}) ?\n\n` +
      `Les données ne seront peut-être pas récupérables.`
    );
    if (!ok) return;
    try {
      await api.delete(`/tenants/${t.id}`);
      setMessage(`✅ Pharmacie "${t.nom}" supprimée`);
      fetchTenants();
    } catch (e) {
      setMessage('❌ ' + (e.response?.data?.error || 'Erreur suppression'));
    }
  };

  if (loading) return <div style={{ padding: 32 }}>⏳ Chargement...</div>;

  // Aperçu logo : priorité au nouveau (base64), sinon URL existante
  const logoPreview = form.logo_data || form.logo_url || null;

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', padding: 32, fontFamily: 'system-ui' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>

        {/* ── En-tête ── */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0 }}>👑 Super Admin</h1>
            <p style={{ color: '#666', margin: '4px 0 0' }}>
              Connecté : {user?.email} | {tenants.length} pharmacie(s)
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {!showForm && (
              <button
                onClick={() => { resetForm(); setShowForm(true); }}
                style={{ background: '#16a34a', color: 'white', padding: '10px 18px', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 'bold' }}
              >
                + Nouvelle Pharmacie
              </button>
            )}
            <button onClick={logout} style={{ background: '#e5e7eb', padding: '10px 18px', border: 'none', borderRadius: 8, cursor: 'pointer' }}>
              Déconnexion
            </button>
          </div>
        </div>

        {message && (
          <div style={{ background: message.includes('✅') ? '#dcfce7' : '#fee2e2', padding: 12, borderRadius: 8, marginBottom: 16 }}>
            {message}
          </div>
        )}

        {/* ── Formulaire création / édition ── */}
        {showForm && (
          <form onSubmit={handleSubmit} style={{ background: 'white', padding: 24, borderRadius: 12, marginBottom: 24, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ margin: 0 }}>
                {editingId ? `✏️ Modifier "${form.nom}"` : '➕ Nouvelle Pharmacie'}
              </h2>
              <button type="button" onClick={resetForm} style={{ background: 'transparent', border: 'none', fontSize: 20, cursor: 'pointer', color: '#888' }}>
                ✕
              </button>
            </div>

            {/* Logo */}
            <div style={{ display: 'flex', gap: 20, alignItems: 'center', marginBottom: 20, padding: 16, background: '#f9fafb', borderRadius: 8 }}>
              <div style={{
                width: 90, height: 90, borderRadius: 12, background: 'white',
                border: '2px dashed #d1d5db', display: 'flex', alignItems: 'center',
                justifyContent: 'center', overflow: 'hidden', flexShrink: 0,
              }}>
                {logoPreview ? (
                  <img src={logoPreview} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                ) : (
                  <span style={{ fontSize: 32, color: '#9ca3af' }}>🏥</span>
                )}
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Logo de la pharmacie</label>
                <input type="file" accept="image/*" onChange={handleLogoChange} style={{ fontSize: 13 }} />
                <small style={{ color: '#888', display: 'block', marginTop: 4 }}>
                  PNG, JPG, SVG — max 2 Mo
                </small>
                {logoPreview && (
                  <button type="button" onClick={removeLogo} style={{ marginTop: 8, background: '#fee2e2', color: '#dc2626', border: 'none', padding: '6px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                    🗑 Retirer le logo
                  </button>
                )}
              </div>
            </div>

            {/* Champs principaux */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <label style={labelStyle}>Nom de la pharmacie *</label>
                <input value={form.nom} onChange={handleNomChange} placeholder="Pharmacie Le Frasah" style={inputStyle} required />
              </div>
              <div>
                <label style={labelStyle}>Slug (identifiant) *</label>
                <input
                  value={form.slug}
                  onChange={e => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                  placeholder="frasah"
                  style={inputStyle}
                  disabled={!!editingId}
                  required
                />
                <small style={{ color: '#888' }}>URL : /{form.slug || '...'}/dashboard</small>
              </div>

              <div>
                <label style={labelStyle}>Adresse</label>
                <input value={form.adresse} onChange={e => setForm({ ...form, adresse: e.target.value })} placeholder="Kinshasa, RDC" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Téléphone</label>
                <input value={form.telephone} onChange={e => setForm({ ...form, telephone: e.target.value })} placeholder="+243 ..." style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Email pharmacie</label>
                <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="contact@frasah.com" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Site web</label>
                <input value={form.site_web} onChange={e => setForm({ ...form, site_web: e.target.value })} placeholder="https://…" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Devise</label>
                <select value={form.devise} onChange={e => setForm({ ...form, devise: e.target.value })} style={inputStyle}>
                  <option value="FC">FC (Franc congolais)</option>
                  <option value="USD">USD (Dollar)</option>
                  <option value="EUR">EUR (Euro)</option>
                  <option value="XOF">XOF (CFA)</option>
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={labelStyle}>Description</label>
                <textarea
                  value={form.description}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  placeholder="Pharmacie de quartier, ouverte 24/7…"
                  style={{ ...inputStyle, minHeight: 60, fontFamily: 'inherit' }}
                />
              </div>
            </div>

            {/* Admin (création uniquement) */}
            {!editingId && (
              <>
                <h3 style={{ marginTop: 24, marginBottom: 12, color: '#065f46' }}>👤 Administrateur principal</h3>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
                  <div>
                    <label style={labelStyle}>Nom de l'admin *</label>
                    <input value={form.admin_name} onChange={e => setForm({ ...form, admin_name: e.target.value })} placeholder="Jean Kabila" style={inputStyle} required />
                  </div>
                  <div>
                    <label style={labelStyle}>Email admin *</label>
                    <input value={form.admin_email} onChange={e => setForm({ ...form, admin_email: e.target.value.toLowerCase() })} placeholder="admin@frasah" style={inputStyle} required />
                    <small style={{ color: form.admin_email.includes(`@${form.slug}`) ? 'green' : 'red' }}>
                      {form.slug ? `Doit être @${form.slug}` : ''}
                    </small>
                  </div>
                  <div>
                    <label style={labelStyle}>Mot de passe *</label>
                    <input type="password" value={form.admin_password} onChange={e => setForm({ ...form, admin_password: e.target.value })} placeholder="••••••••" style={inputStyle} required />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              style={{
                marginTop: 24, background: busy ? '#94a3b8' : '#16a34a', color: 'white',
                padding: '12px 24px', border: 'none', borderRadius: 8,
                fontWeight: 'bold', cursor: busy ? 'wait' : 'pointer',
              }}
            >
              {busy ? '⏳ Enregistrement...' : (editingId ? '💾 Enregistrer les modifications' : '✅ Créer la pharmacie')}
            </button>
          </form>
        )}

        {/* ── Tableau ── */}
        <div style={{ background: 'white', borderRadius: 12, overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f1f5f9', textAlign: 'left' }}>
                <th style={{ padding: 12 }}>Logo</th>
                <th style={{ padding: 12 }}>Pharmacie</th>
                <th style={{ padding: 12 }}>Slug</th>
                <th style={{ padding: 12 }}>Contact</th>
                <th style={{ padding: 12 }}>Statut</th>
                <th style={{ padding: 12 }}>Créée le</th>
                <th style={{ padding: 12 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tenants.map(t => (
                <tr key={t.id} style={{ borderTop: '1px solid #eee' }}>
                  <td style={{ padding: 12 }}>
                    <div style={{
                      width: 44, height: 44, borderRadius: 8, overflow: 'hidden',
                      background: '#f3f4f6', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {t.logo_url ? (
                        <img src={t.logo_url} alt={t.nom} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      ) : (
                        <span style={{ fontSize: 20, color: '#9ca3af' }}>🏥</span>
                      )}
                    </div>
                  </td>
                  <td style={{ padding: 12, fontWeight: 600 }}>
                    {t.nom}
                    {t.description && (
                      <div style={{ fontSize: 11, color: '#888', fontWeight: 'normal', marginTop: 2 }}>
                        {t.description.slice(0, 50)}{t.description.length > 50 ? '…' : ''}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: 12 }}><code>@{t.slug}</code></td>
                  <td style={{ padding: 12, fontSize: 12, color: '#666' }}>
                    {t.telephone && <div>📞 {t.telephone}</div>}
                    {t.email && <div>✉️ {t.email}</div>}
                  </td>
                  <td style={{ padding: 12 }}>
                    <span style={{
                      background: t.statut === 'actif' ? '#dcfce7' : '#fee2e2',
                      padding: '4px 10px', borderRadius: 20, fontSize: 12,
                      color: t.statut === 'actif' ? '#065f46' : '#991b1b',
                    }}>
                      {t.statut}
                    </span>
                  </td>
                  <td style={{ padding: 12, fontSize: 12 }}>{new Date(t.created_at).toLocaleDateString('fr-FR')}</td>
                  <td style={{ padding: 12 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button onClick={() => handleEdit(t)} style={btnSmall('#dbeafe', '#1e40af')} title="Modifier">✏️</button>
                      <button onClick={() => handleToggleStatus(t)} style={btnSmall('#fef3c7', '#92400e')} title={t.statut === 'actif' ? 'Suspendre' : 'Activer'}>
                        {t.statut === 'actif' ? '⏸' : '▶️'}
                      </button>
                      <button onClick={() => handleDelete(t)} style={btnSmall('#fee2e2', '#991b1b')} title="Supprimer">🗑</button>
                    </div>
                  </td>
                </tr>
              ))}
              {tenants.length === 0 && (
                <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#888' }}>Aucune pharmacie. Crée la première !</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <p style={{ color: '#888', fontSize: 13, marginTop: 16 }}>
          Règle : un user de Frasah se connecte avec <b>nom@frasah</b>. Un user d'Elizabeth avec <b>nom@elizabeth</b>.
        </p>
      </div>
    </div>
  );
}

const inputStyle = {
  width: '100%',
  padding: 10,
  border: '1px solid #ddd',
  borderRadius: 8,
  fontSize: 14,
  boxSizing: 'border-box',
};
const labelStyle = {
  display: 'block',
  fontWeight: 600,
  marginBottom: 4,
  fontSize: 13,
};
const btnSmall = (bg, color) => ({
  background: bg,
  color,
  border: 'none',
  padding: '6px 10px',
  borderRadius: 6,
  cursor: 'pointer',
  fontSize: 14,
});