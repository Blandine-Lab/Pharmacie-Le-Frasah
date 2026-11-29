// frontend/src/components/Layout.jsx
import { Outlet, useParams, Navigate } from 'react-router-dom';
import Navbar from './Navbar';
import { useAuth } from '../context/AuthContext';

const Layout = () => {
  const { tenant, user } = useAuth();
  const { slug } = useParams();

  // Sécurité en plus : si l'URL ne correspond pas à la pharmacie du user, on ne rend rien
  // ProtectedRoute gère déjà la redirection, ici c'est juste pour éviter un flash
  if (user && user.role !== 'super_admin') {
    const userSlug = user.tenant?.slug || user.tenant_slug;
    if (userSlug && slug && userSlug !== slug) {
      return <Navigate to={`/${userSlug}/dashboard`} replace />;
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f4f6f9' }}>
      <Navbar />

      {/* 🔥 Bandeau pharmacie : on sait toujours dans quelle pharmacie on est */}
      {tenant && (
        <div style={{
          background: '#16a34a',
          color: 'white',
          padding: '8px 2rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 13,
          flexWrap: 'wrap',
          gap: 8
        }}>
          <span style={{ fontWeight: 'bold' }}>
            🏥 {tenant.nom} <span style={{ opacity: 0.8, fontWeight: 'normal' }}>— @{tenant.slug}</span>
          </span>
          <span style={{ opacity: 0.9 }}>
            👤 {user?.full_name || user?.email} • {user?.role}
          </span>
        </div>
      )}

      <main style={{ padding: '1rem 2rem' }}>
        <Outlet />
      </main>
    </div>
  );
};

export default Layout;