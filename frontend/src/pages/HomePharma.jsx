import { useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const modules = [
  { id: 1, name: 'Tableau de bord', image: '/Tableau de bord.jpg', path: 'dashboard' },
  { id: 2, name: 'Ventes & Caisse', image: '/Ventes de médicaments.jpg', path: 'caisse' },
  { id: 3, name: 'Stock & Inventaire', image: '/stock.jpg', path: 'stocks' },
  { id: 4, name: 'Entrées de stock', image: '/Entrées de médicaments.jpg', path: 'entrees' },
  { id: 5, name: 'Sorties de stock', image: '/sortie.jpg', path: 'sorties' },
  { id: 6, name: 'Fournisseurs & Grossistes', image: '/fournisseur.jpg', path: 'fournisseurs' },
  { id: 7, name: 'Vendeurs Détaillants & Tarifs', image: '/pharmacie employer.jpg', path: 'vendeurs' },
  { id: 8, name: 'Clients', image: '/gestion de patien cleints.jpg', path: 'clients' },
  { id: 9, name: 'Facturation & Rapports', image: '/Rapports.jpg', path: 'rapports' },
  { id: 10, name: 'Commandes Fournisseurs', image: '/commande fournisseurs.jpg', path: 'commandes' },
  { id: 11, name: 'Alertes Rupture & Péremption', image: '/alerte.jpg', path: 'alertes-stock' },
  { id: 12, name: 'Mouvements de stock', image: '/Journal des mouvements.jpg', path: 'mouvements' },
  { id: 13, name: 'Ordonnances', image: '/ordonances.jpg', path: 'ordonnances' },
  { id: 14, name: 'Inventaire', image: '/inventaire.jpg', path: 'inventaire' },
  { id: 15, name: 'Utilisateurs', image: '/gestion utilisateur.jpg', path: 'utilisateurs' },
  { id: 16, name: 'Paramètres Pharmacie', image: '/parametres.jpg', path: 'parametres' },
  { id: 17, name: 'Sauvegarde', image: '/sauvegarde.jpg', path: 'sauvegarde' }
];

const HomePharma = () => {
  const navigate = useNavigate();
  const { user, pharmacie, hopital, tenantSlug } = useAuth();
  const currentPharma = pharmacie || hopital;
  const logoUrl = currentPharma?.logo_url || '/logo.jpeg';
  const nomPharmacie = currentPharma?.nom || currentPharma?.name || 'Pharmacie Le Frasah';
  const couleur = currentPharma?.couleur || '#059669';

  if (user?.is_super_admin === true || user?.role === 'super_admin') {
    return <Navigate to="/super-admin" replace />;
  }

  return (
    <div style={{ padding: '2rem', background: 'linear-gradient(135deg, #f0fdf4 0%, #e6f7ee 100%)', minHeight: '100vh' }}>
      <div style={{ textAlign: 'center', marginBottom: '3rem' }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <img src={logoUrl} alt={`Logo ${nomPharmacie}`} style={{ height: '80px', width: 'auto' }} onError={(e) => { e.target.style.display = 'none'; }} />
          <div>
            <h1 style={{ fontSize: '2.2rem', fontWeight: 'bold', margin: 0, background: `linear-gradient(135deg, #065f46, ${couleur})`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>{nomPharmacie}</h1>
            <p style={{ color: '#4b5563', marginTop: '0.25rem' }}>e-Pharma — Système intégré de gestion de pharmacie</p>
          </div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1.8rem', maxWidth: '1200px', margin: '0 auto' }}>
        {modules.map((mod) => (
          <div key={mod.id} onClick={() => navigate(mod.path)} style={{ backgroundColor: 'white', borderRadius: '1rem', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)', overflow: 'hidden', cursor: 'pointer' }}>
            <img src={encodeURI(mod.image)} alt={mod.name} style={{ width: '100%', height: '160px', objectFit: 'cover' }} onError={(e) => { e.target.style.display = 'none'; }} />
            <div style={{ padding: '1.2rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#065f46', fontWeight: '600' }}>{mod.name}</h3>
              <p style={{ margin: '0.5rem 0 0', color: couleur, fontWeight: '500' }}>Accéder →</p>
            </div>
          </div>
        ))}
      </div>
      <div style={{ maxWidth: '1200px', margin: '3rem auto 0', textAlign: 'center', padding: '1.2rem 1.5rem', background: 'white', borderRadius: '0.8rem', border: '1px solid #e5e7eb', color: '#374151', fontSize: '0.95rem', lineHeight: 1.6 }}>
        <p style={{ margin: 0, fontWeight: 600, color: '#065f46' }}>💬 Besoin d'aide ? Contactez le service technique GlobalMind</p>
        <p style={{ margin: '0.4rem 0 0', fontSize: '0.9rem', color: '#6b7280' }}>Assistance disponible <strong>24h/24 et 7j/7</strong> directement dans le chat.</p>
      </div>
      <footer style={{ textAlign: 'center', marginTop: '2rem', color: '#6b7280', fontSize: '0.9rem' }}>© 2026 {nomPharmacie} - e-Pharma by GlobalMind - Tous droits réservés</footer>
    </div>
  );
};

export default HomePharma;