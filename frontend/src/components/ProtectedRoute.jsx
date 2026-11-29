// frontend/src/components/ProtectedRoute.jsx
import { Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const ProtectedRoute = ({ children, requiredRole }) => {
  const { isAuthenticated, loading, hasPermission, user } = useAuth();
  const { slug } = useParams();

  if (loading) {
    return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '80vh' }}>
      <div style={{ fontSize: '1.5rem', color: '#3b82f6' }}>Chargement...</div>
    </div>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // 🔥 1. ROUTE SUPER ADMIN : /super-admin
  if (requiredRole === 'super_admin') {
    if (user?.role !== 'super_admin') {
      // Un user normal qui essaie d'aller sur /super-admin -> renvoyé dans sa pharmacie
      const userSlug = user?.tenant?.slug || user?.tenant_slug;
      return <Navigate to={userSlug ? `/${userSlug}/dashboard` : '/login'} replace />;
    }
    return children;
  }

  // 🔥 2. ROUTES PHARMACIE : /:slug/...
  // On vérifie que le slug dans l'URL = la pharmacie du user
  if (slug) {
    // Super admin qui essaie d'entrer dans une pharmacie directement -> renvoyé sur son espace
    if (user?.role === 'super_admin') {
      return <Navigate to="/super-admin" replace />;
    }

    const userSlug = user?.tenant?.slug || user?.tenant_slug;

    // Le user n'a pas de pharmacie -> login
    if (!userSlug) {
      return <Navigate to="/login" replace />;
    }

    // Il essaie d'entrer dans UNE AUTRE pharmacie en tapant l'URL à la main
    // Ex : jean@frasah qui tape /globalmind/stocks
    if (userSlug !== slug) {
      return <Navigate to={`/${userSlug}/dashboard`} replace />;
    }
  }

  // 🔥 3. PERMISSION CLASSIQUE
  if (requiredRole && !hasPermission(requiredRole)) {
    // Avant tu avais /api/dashboard qui n'existait pas, maintenant on renvoie sur le dashboard de SA pharmacie
    const userSlug = user?.tenant?.slug || user?.tenant_slug || slug;
    return <Navigate to={userSlug ? `/${userSlug}/dashboard` : '/login'} replace />;
  }

  return children;
};

export default ProtectedRoute;